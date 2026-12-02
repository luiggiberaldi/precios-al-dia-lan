/**
 * A-07 (auditoría 2026-11-30): el permiso de vender sin stock lo decide la configuración del
 * negocio guardada en el servidor (`settings/pdn_business_config_v1.allow_negative_stock`),
 * no el parámetro `p_allow_negative` que manda la caja (migración 028).
 */
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';

const cleanups = [];
afterEach(async () => {
    while (cleanups.length) await cleanups.pop()().catch(() => {});
});

describe('A-07 · stock negativo decidido por el servidor', () => {
    it('ignora p_allow_negative de la caja y obedece la configuración del negocio', async () => {
        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());
        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'neg@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, { businessName: 'Bodega Neg', sedeName: 'Centro', ownerName: 'D', ownerPin: '142536' });
        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja A', role: 'caja' });
        const dueno = (await svc.listMembers(caja)).find((m) => m.role === 'dueno');
        const sess = await svc.loginWithPin(caja, dueno.id, '142536');

        const sell = () => caja.rpc('process_checkout', {
            p_session: sess.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'sin-stock', qty: 1 }], total_usd: 1 },
            p_offline: false,
            p_allow_negative: true,
        });

        const denied = await sell();
        expect(denied.error?.message).toMatch(/Sin stock suficiente/);

        const push = await caja.rpc('push_records_v2', {
            p_session: sess.token,
            p_collection: 'settings',
            p_records: [{ id: 'pdn_business_config_v1', data: { allow_negative_stock: 'true' }, base_version: 0 }],
        });
        expect(push.error).toBeNull();

        const allowed = await sell();
        expect(allowed.error).toBeNull();
        const row = Array.isArray(allowed.data) ? allowed.data[0] : allowed.data;
        expect(row.shortages).toHaveLength(1);
    }, 60_000);
});
