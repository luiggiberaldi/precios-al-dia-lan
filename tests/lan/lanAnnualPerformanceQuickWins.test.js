import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createCloudBridge } from '../../desktop/server/cloudBridge.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import { createCloudSupervisorClient } from '../../src/lan/cloudSupervisorClient';
import * as svc from '../../src/nube/accountService';

const cleanups = [];

afterEach(async () => {
    while (cleanups.length) {
        const fn = cleanups.pop();
        await fn?.().catch?.(() => {});
    }
});

describe('CASO-019 — Victorias rápidas de rendimiento a 1 año', () => {
    it('numera ventas en O(1) con caja_letter_counters, respalda en .json.gz, restaura comprimido y corre mantenimiento PGlite', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-perf-1y-'));
        cleanups.push(async () => fs.rmSync(tmpRoot, { recursive: true, force: true }));
        const backupsDir = path.join(tmpRoot, 'backups');

        const srv = await createLanServer({
            port: 0,
            host: '127.0.0.1',
            backupsDir,
            enableDiscovery: false,
        });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'perf@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, {
            businessName: 'Bodega Rápida',
            sedeName: 'Principal',
            ownerName: 'Luigi',
            ownerPin: '123456',
        });

        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false, localAdminSecret: srv.localAdminSecret });
        const uidA = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, {
            deviceUserId: uidA,
            label: 'Caja A',
            role: 'caja',
            sedeId: null,
        });
        const stA = await svc.getDeviceStatus(caja, uidA);
        const members = await svc.listMembers(caja);
        const ownerMember = members.find((m) => m.role === 'dueno');
        const sess = await svc.loginWithPin(caja, ownerMember.id, '123456');

        const initStock = await caja.rpc('process_stock_movements', {
            p_session: sess.token,
            p_reason: 'INICIAL',
            p_movements: [{ id: randomUUID(), product_id: 'prod-1', qty: 50 }],
        });
        expect(initStock.error).toBeNull();

        // 1) Ventas consecutivas usan caja_letter_counters en O(1)
        const sale1 = await caja.rpc('process_checkout', {
            p_session: sess.token,
            p_sale: {
                id: randomUUID(),
                total_usd: 5,
                total_bs: 200,
                rate: 40,
                items: [{ product_id: 'prod-1', qty: 1 }],
                device_at: new Date().toISOString(),
            },
        });
        expect(sale1.error).toBeNull();
        expect(sale1.data[0].number).toBe('#A-00001');

        const sale2 = await caja.rpc('process_checkout', {
            p_session: sess.token,
            p_sale: {
                id: randomUUID(),
                total_usd: 10,
                total_bs: 400,
                rate: 40,
                items: [{ product_id: 'prod-1', qty: 2 }],
                device_at: new Date().toISOString(),
            },
        });
        expect(sale2.error).toBeNull();
        expect(sale2.data[0].number).toBe('#A-00002');

        // 2) cash_day_summary optimizado por rango de fechas devuelve las 2 ventas de hoy ($15)
        const summary = await owner.rpc('cash_day_summary', { p_day: null, p_tz: 'America/Caracas' });
        expect(summary.error).toBeNull();
        const cajaRow = summary.data.find((r) => r.device_id === stA.device.id);
        expect(cajaRow).toBeTruthy();
        expect(Number(cajaRow.ventas)).toBe(2);
        expect(Number(cajaRow.ventas_usd)).toBe(15);
        expect(cajaRow.ultima_actividad).toBeTruthy();

        // 3) Respaldo en disco sale comprimido (.json.gz) con magic bytes gzip
        const backupPath = await srv.saveDiskBackupNow();
        expect(backupPath.endsWith('.json.gz')).toBe(true);
        const rawGz = fs.readFileSync(backupPath);
        expect(rawGz[0]).toBe(0x1f);
        expect(rawGz[1]).toBe(0x8b);
        const parsed = JSON.parse(zlib.gunzipSync(rawGz).toString('utf8'));
        expect(parsed.tables.sales).toHaveLength(2);
        expect(parsed.tables.caja_letter_counters).toHaveLength(1);
        expect(parsed.tables.caja_letter_counters[0].last_number).toBe(2);

        // 4) Restaurar un respaldo .json.gz en un servidor nuevo funciona y conserva el contador
        const srv2 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv2.close());
        const restoreRes = await fetch(`${srv2.baseUrl}/lan/backup/restore`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Encoding': 'gzip',
            },
            body: rawGz,
        });
        expect(restoreRes.status).toBe(200);
        const restoreJson = await restoreRes.json();
        expect(restoreJson.ok).toBe(true);

        // 5) Mantenimiento automático PGlite corre y se salta si ya corrió hace menos de 7 días
        const m1 = await srv.lanDb.runMaintenance({ force: true });
        expect(m1.ran).toBe(true);
        const m2 = await srv.lanDb.runMaintenance();
        expect(m2.skipped).toBe(true);
    }, 60_000);

    it('cloudBridge evita re-subir snapshots idénticos y cloudSupervisorClient reutiliza snapshot con not_modified', async () => {
        const pushCalls = [];
        const fakeLanDb = {
            getMeta: vi.fn().mockResolvedValue({
                enabled: true,
                cloudUrl: 'https://cloud.supabase.co',
                cloudAnonKey: 'anon',
                accountId: 'acc-1',
                supervisorCode: 'SUP-123456',
                masterSecret: 'secret',
            }),
            setMeta: vi.fn().mockResolvedValue(undefined),
            buildSupervisorSnapshot: vi.fn(async () => ({
                accountId: 'acc-1',
                accountName: 'Bodega',
                generatedAt: new Date().toISOString(),
                products: [{ id: 'p1', name: 'Harina' }],
            })),
        };
        const bridge = createCloudBridge({
            lanDb: fakeLanDb,
            heartbeatMs: 1,
            rpcCaller: async (fn, args) => {
                if (fn === 'lan_bridge_push_snapshot') pushCalls.push(args);
                return [];
            },
        });
        await bridge.initFromDb();
        await bridge.syncOnce();
        expect(pushCalls).toHaveLength(1);

        // Segundo ciclo con heartbeat vencido pero mismo contenido: NO vuelve a subir
        await new Promise((r) => setTimeout(r, 10));
        await bridge.syncOnce();
        expect(pushCalls).toHaveLength(1);
        bridge.stop();

        // Cliente Supervisor Web usando lan_supervisor_get_snapshot_if_changed con not_modified = true
        const calls = [];
        const sup = createCloudSupervisorClient({
            url: 'https://cloud.supabase.co',
            key: 'anon',
            sessionToken: 'sess-1',
            rpcCaller: async (fn, args) => {
                calls.push({ fn, args });
                if (fn === 'lan_supervisor_get_snapshot') {
                    return [{
                        account_id: 'acc-1',
                        account_name: 'Bodega',
                        pushed_at: '2026-12-06T20:00:00.000Z',
                        snapshot: {
                            products: [{ id: 'p1', version: 1, data: { name: 'Harina', priceUsd: 1.5 } }],
                            sedes: [{ id: 's1', name: 'Principal' }],
                            stockLevels: [{ product_id: 'p1', sede_id: 's1', qty: 10 }],
                        },
                        recent_commands: [],
                    }];
                }
                if (fn === 'lan_supervisor_get_snapshot_if_changed') {
                    return [{
                        account_id: 'acc-1',
                        account_name: 'Bodega',
                        pushed_at: '2026-12-06T20:00:00.000Z',
                        not_modified: true,
                        snapshot: null,
                        recent_commands: [],
                    }];
                }
                return [];
            },
        });

        const first = await sup.loaders.loadSupervisorProducts();
        expect(first.products).toHaveLength(1);
        expect(calls[0].fn).toBe('lan_supervisor_get_snapshot');

        const second = await sup.loaders.loadSupervisorProducts(null, null, { force: true });
        expect(second.products).toHaveLength(1);
        expect(second.products[0].name).toBe('Harina');
        expect(calls[1].fn).toBe('lan_supervisor_get_snapshot_if_changed');
        expect(calls[1].args.p_since).toBe('2026-12-06T20:00:00.000Z');
    });
});
