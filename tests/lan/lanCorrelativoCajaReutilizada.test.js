import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { formatCajaCorrelative, formatSaleCode, saleNubeNumber } from '../../src/utils/saleHistoryInfo';

const cleanups = [];

afterEach(async () => {
    while (cleanups.length) {
        const fn = cleanups.pop();
        await fn().catch(() => {});
    }
});

describe('ERR-035 · correlativo sin choque al reconectar Caja 2 y código unificado C1/C2', () => {
    it('al expulsar y reconectar Caja 2 (reutilizando letra B), sigue en #B-00003 sin duplicar sales_account_id_number_key', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-err035-'));
        cleanups.push(async () => fs.rmSync(tmpRoot, { recursive: true, force: true }));

        const srv = await createLanServer({
            port: 0,
            host: '127.0.0.1',
            enableDiscovery: false,
            dataDir: path.join(tmpRoot, 'db'),
            imagesDir: path.join(tmpRoot, 'images'),
            backupsDir: path.join(tmpRoot, 'backups'),
        });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'dueno@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, {
            businessName: 'Bodega Prueba',
            sedeName: 'Principal',
            ownerName: 'Luigi',
            ownerPin: '142536',
        });

        // Registrar Caja 1 (A) y Caja 2 (B)
        const cajaA = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uidA = await svc.ensureDeviceSession(cajaA);
        await svc.registerDevice(owner, { deviceUserId: uidA, label: 'Caja 1', role: 'caja', sedeId: null });
        const devA = (await svc.getDeviceStatus(cajaA, uidA)).device;
        expect(devA.caja_letter).toBe('A');

        const cajaB1 = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uidB1 = await svc.ensureDeviceSession(cajaB1);
        await svc.registerDevice(owner, { deviceUserId: uidB1, label: 'Caja 2', role: 'caja', sedeId: devA.sede_id });
        const devB1 = (await svc.getDeviceStatus(cajaB1, uidB1)).device;
        expect(devB1.caja_letter).toBe('B');

        const members = await svc.listMembers(cajaA);
        const dueno = members.find((m) => m.role === 'dueno');
        const sessA = await svc.loginWithPin(cajaA, dueno.id, '142536');
        const sessB1 = await svc.loginWithPin(cajaB1, dueno.id, '142536');

        // Cargar stock inicial
        const init = await cajaA.rpc('process_stock_movements', {
            p_session: sessA.token,
            p_reason: 'INICIAL',
            p_movements: [{ id: randomUUID(), product_id: 'prod-1', qty: 50 }],
            p_reference: 'init-err035',
        });
        expect(init.error).toBeNull();

        // Caja 2 vende #B-00001 y #B-00002
        const s1 = await cajaB1.rpc('process_checkout', {
            p_session: sessB1.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'prod-1', qty: 1 }], total_usd: 2, total_bs: 1870, rate: 935 },
            p_offline: false,
        });
        expect(s1.error).toBeNull();
        expect(s1.data[0].number).toBe('#B-00001');

        const s2 = await cajaB1.rpc('process_checkout', {
            p_session: sessB1.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'prod-1', qty: 1 }], total_usd: 2, total_bs: 1870, rate: 935 },
            p_offline: false,
        });
        expect(s2.error).toBeNull();
        expect(s2.data[0].number).toBe('#B-00002');

        // Dueño expulsa Caja 2 y vincula de nuevo una laptop como Caja 2 (reutiliza letra 'B' con nuevo device_id)
        await svc.revokeDevice(owner, devB1.id);

        const cajaB2 = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uidB2 = await svc.ensureDeviceSession(cajaB2);
        await svc.registerDevice(owner, { deviceUserId: uidB2, label: 'Caja 2 Laptop', role: 'caja', sedeId: devA.sede_id });
        const devB2 = (await svc.getDeviceStatus(cajaB2, uidB2)).device;
        expect(devB2.caja_letter).toBe('B');
        expect(devB2.id).not.toBe(devB1.id);

        const sessB2 = await svc.loginWithPin(cajaB2, dueno.id, '142536');

        // Antes de ERR-035 esto fallaba con: duplicate key value violates unique constraint "sales_account_id_number_key"
        const s3 = await cajaB2.rpc('process_checkout', {
            p_session: sessB2.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'prod-1', qty: 1 }], total_usd: 2, total_bs: 1870, rate: 935 },
            p_offline: false,
        });
        expect(s3.error).toBeNull();
        expect(s3.data[0].number).toBe('#B-00003');

        // También si device_counters queda atrasado (ej. respaldo), sigue avanzando sin chocar
        await srv.lanDb.db.query('update public.device_counters set last_number = 0 where device_id = $1', [devB2.id]);
        const s4 = await cajaB2.rpc('process_checkout', {
            p_session: sessB2.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'prod-1', qty: 1 }], total_usd: 2, total_bs: 1870, rate: 935 },
            p_offline: false,
        });
        expect(s4.error).toBeNull();
        expect(s4.data[0].number).toBe('#B-00004');
    }, 60_000);

    it('formatea el código unificado C1-00035 / C2-00012 y cae al número local solo si no hay correlativo oficial', () => {
        expect(formatCajaCorrelative('#A-00035')).toBe('C1-00035');
        expect(formatCajaCorrelative('#B-00012')).toBe('C2-00012');
        expect(formatCajaCorrelative('C-00001')).toBe('C3-00001');
        expect(saleNubeNumber({ nube: { number: '#B-00003' } })).toBe('C2-00003');
        expect(formatSaleCode({ saleNumber: 78, nube: { number: '#A-00035' } })).toBe('C1-00035');
        expect(formatSaleCode({ saleNumber: 78 })).toBe('#0000078');
        expect(formatSaleCode({ id: 'abcdef123456' })).toBe('#ABCDEF');
    });
});
