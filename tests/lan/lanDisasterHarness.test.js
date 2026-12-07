/**
 * Arnés de Pruebas de Choque Multicaja (Desastres Reales):
 *   1. Corte eléctrico / base PGlite dañada -> auto-rescate desde último respaldo `.json.gz`
 *   2. Puerto ocupado (`EADDRINUSE`) -> mensaje humano sin tocar la carpeta de base de datos
 *   3. Semáforo en vivo (`GET /lan/devices/live`) -> refleja cajas conectadas por SSE
 *   4. Cambio de IP (DHCP) con venta en cola -> redescubre por `lanId` y sube venta sin duplicar
 *   5. Reloj desajustado (`detectClockSkew`) -> detecta PC con hora atrasada/adelantada >10 min
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import {
    formatMasterStartupError,
    startMasterWithRecovery,
} from '../../desktop/server/lanRecovery.mjs';
import { createLanClient, detectClockSkew } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { createSaleSubmitter } from '../../src/nube/stockService';
import { safeUuid } from '../../src/utils/safeUuid';

const cleanups = [];

afterEach(async () => {
    while (cleanups.length) {
        await cleanups.pop()().catch(() => {});
    }
});

function makeMemStore() {
    const map = new Map();
    return {
        getItem: async (k) => (map.has(k) ? map.get(k) : null),
        setItem: async (k, v) => { map.set(k, v); },
    };
}

describe('Arnés de pruebas de choque multicaja', () => {
    it('1. Auto-rescate tras base dañada: aparta la carpeta corrupta y restaura el último respaldo .json.gz', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-disaster-recovery-'));
        cleanups.push(async () => fs.rmSync(tmpRoot, { recursive: true, force: true }));
        const dataDir = path.join(tmpRoot, 'pdn-lan-db');
        const backupsDir = path.join(tmpRoot, 'pdn-lan-backups');

        // Crear negocio real y guardar respaldo en disco
        const srv1 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false, dataDir, backupsDir });
        const owner = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false, localAdminSecret: srv1.localAdminSecret });
        await svc.ownerSignUp(owner, 'rescate@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, {
            businessName: 'Abasto Rescate',
            sedeName: 'Principal',
            ownerName: 'Luigi',
            ownerPin: '142536',
        });
        const backupFile = await srv1.saveDiskBackupNow();
        expect(backupFile).toMatch(/\.json\.gz$/);
        await srv1.close();

        // Simular fallo al abrir PGlite corrupto en el primer intento; el segundo intento levanta limpio
        let attempts = 0;
        const { server: srv2, recovered, quarantineDir } = await startMasterWithRecovery({
            dataDir,
            backupsDir,
            port: 0,
            log: { warn: () => {} },
            startServer: async () => {
                attempts += 1;
                if (attempts === 1) {
                    throw new Error('PGlite WAL corrupted after sudden power loss');
                }
                return createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false, dataDir, backupsDir });
            },
        });
        cleanups.push(() => srv2.close());

        expect(recovered).toBe(true);
        expect(quarantineDir).toBeTruthy();
        expect(fs.existsSync(quarantineDir)).toBe(true);

        const summary = await srv2.lanDb.getServerSummary();
        expect(summary.hasAccount).toBe(true);
        expect(summary.businessName).toBe('Abasto Rescate');
    }, 30_000);

    it('2. Puerto ocupado (EADDRINUSE): devuelve mensaje claro en español y NO toca la carpeta de datos', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-disaster-port-'));
        cleanups.push(async () => fs.rmSync(tmpRoot, { recursive: true, force: true }));
        const dataDir = path.join(tmpRoot, 'pdn-lan-db');
        fs.mkdirSync(dataDir, { recursive: true });

        const errMsg = formatMasterStartupError({ code: 'EADDRINUSE' }, 47800);
        expect(errMsg).toContain('puerto 47800');
        expect(errMsg).toContain('Cierra ventanas duplicadas');

        await expect(startMasterWithRecovery({
            dataDir,
            backupsDir: path.join(tmpRoot, 'backups'),
            port: 47800,
            startServer: async () => {
                throw Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' });
            },
        })).rejects.toThrow(/puerto 47800/);
        expect(fs.existsSync(dataDir)).toBe(true);
    });

    it('3. Semáforo en vivo (/lan/devices/live): reporta caja conectada por SSE y la retira al desconectar', async () => {
        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false, localAdminSecret: srv.localAdminSecret });
        await svc.ownerSignUp(owner, 'live@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, { businessName: 'Abasto Live', sedeName: 'Principal', ownerName: 'Luigi', ownerPin: '142536' });

        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja 2', role: 'caja' });
        const st = await svc.getDeviceStatus(caja, uid);

        // Antes de abrir SSE: no aparece en vivo
        const before = await owner.lan.getLiveDevices();
        expect(before.liveDeviceIds).not.toContain(st.device.id);

        // Abrir canal SSE desde Caja 2
        const ch = caja.channel('live-test');
        await new Promise((resolve) => {
            ch.subscribe((status) => { if (status === 'SUBSCRIBED') resolve(); });
        });

        const during = await owner.lan.getLiveDevices();
        expect(during.liveDeviceIds).toContain(st.device.id);

        // Cerrar canal SSE y comprobar que desaparece
        await caja.removeChannel(ch);
        await new Promise((r) => setTimeout(r, 80));
        const after = await owner.lan.getLiveDevices();
        expect(after.liveDeviceIds).not.toContain(st.device.id);
    }, 30_000);

    it('4. Cambio de IP/puerto (DHCP) con venta en cola: redescubre por lanId y sube venta sin duplicar', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-disaster-dhcp-'));
        cleanups.push(async () => fs.rmSync(tmpRoot, { recursive: true, force: true }));
        const dataDir = path.join(tmpRoot, 'db');

        const srv1 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false, dataDir });
        const owner1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false, localAdminSecret: srv1.localAdminSecret });
        await svc.ownerSignUp(owner1, 'dhcp@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner1, { businessName: 'Abasto DHCP', sedeName: 'Principal', ownerName: 'Luigi', ownerPin: '142536' });
        const health1 = await owner1.lan.health();

        let newUrl = null;
        const caja = createLanClient({
            baseUrl: srv1.baseUrl,
            persistSession: false,
            rediscoverThreshold: 1,
            getLanId: () => health1.lanId,
            discoverServers: async () => (newUrl ? [{ lanId: health1.lanId, url: newUrl }] : []),
        });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner1, { deviceUserId: uid, label: 'Caja 1', role: 'caja' });
        const members = await svc.listMembers(caja);
        const ownerMember = members.find((m) => m.role === 'dueno');
        const session = await svc.loginWithPin(caja, ownerMember.id, '142536');

        // Apagar servidor viejo y levantarlo en otro puerto (simulando cambio de IP del router)
        await srv1.close();
        const srv2 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false, dataDir });
        cleanups.push(() => srv2.close());
        newUrl = srv2.baseUrl;

        const submitter = createSaleSubmitter({
            client: caja,
            getSession: () => session.token,
            store: makeMemStore(),
            allowNegative: () => true,
        });

        const saleId = safeUuid();
        const salePayload = {
            id: saleId,
            items: [],
            total_usd: 15,
            total_bs: 1500,
            rate: 100,
            device_at: new Date().toISOString(),
            payload: { localId: 'loc-1', payments: [] },
        };

        // Primer intento falla contra el puerto viejo → encola la venta y dispara rediscovery
        const first = await submitter.submit(salePayload);
        expect(first.ok).toBe(true);
        expect(first.queued).toBe(true);

        // Al reintentar, el cliente ya apunta al servidor nuevo y sube la venta una sola vez
        const replayed = await submitter.replay();
        expect(replayed.length).toBe(1);
        expect(replayed[0].id).toBe(saleId);
        expect(await submitter.pending()).toBe(0);
    }, 30_000);

    it('5. Reloj desajustado (detectClockSkew): avisa con >10 min de diferencia y tolera desfases normales', () => {
        const base = Date.parse('2026-12-07T20:00:00.000Z');
        expect(detectClockSkew('2026-12-07T20:00:00.000Z', base + 3 * 60_000)).toEqual({ skewed: false, diffMinutes: 3 });
        expect(detectClockSkew('2026-12-07T20:00:00.000Z', base + 25 * 60_000)).toEqual({ skewed: true, diffMinutes: 25 });
        expect(detectClockSkew('2026-12-07T20:00:00.000Z', Date.parse('2020-01-01T00:00:00.000Z')).skewed).toBe(true);
    });
});
