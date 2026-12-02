/**
 * CASO-012 · Paquetes de rol: variantes con nombre de un rol con permisos extra o quitados.
 *  1. Regla en la caja (`can`): excepción > paquete (si el rol coincide) > matriz del rol.
 *     El dueño siempre puede todo. Borrar un paquete devuelve a los empleados a su rol.
 *  2. La misma regla en el servidor (030): un cajero con paquete «anula» anula con su sesión;
 *     sin paquete, no. Un paquete que quita «anular» a un encargado también se respeta.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { can } from '../../src/security/permissions';
import {
    saveRolePack, deleteRolePack, assignMemberPack, getMemberPack, listRolePacks, readRbacConfig,
    setMemberPermissionOverride, RBAC_CONFIG_KEY,
} from '../../src/security/rbacConfig';

const cleanups = [];
afterEach(async () => {
    while (cleanups.length) await cleanups.pop()().catch(() => {});
});
beforeEach(() => localStorage.removeItem(RBAC_CONFIG_KEY));

describe('CASO-012 · paquetes de rol en la caja', () => {
    it('el paquete da permisos extra solo a quien lo tiene y si su rol coincide', () => {
        const pack = saveRolePack({ name: 'Cajero de confianza', baseRole: 'CAJERO', allow: ['sales.void'] });
        expect(listRolePacks('CAJERO').map((p) => p.name)).toEqual(['Cajero de confianza']);
        const ana = { id: 'm-ana', rol: 'CAJERO' };
        const luis = { id: 'm-luis', rol: 'CAJERO' };
        expect(can(ana, 'sales.void')).toBe(false);
        assignMemberPack('m-ana', pack.id);
        expect(can(ana, 'sales.void')).toBe(true);
        expect(can(luis, 'sales.void')).toBe(false);
        // Si Ana pasa a encargada, el paquete de cajero ya no se le aplica.
        expect(getMemberPack('m-ana', 'ENCARGADO')).toBeNull();
        // Una excepción del empleado gana sobre el paquete.
        setMemberPermissionOverride('m-ana', 'sales.void', false, true);
        expect(can(ana, 'sales.void')).toBe(false);
    });

    it('paquete que quita permisos; el dueño siempre puede todo; borrar devuelve al rol', () => {
        const p = saveRolePack({ name: 'Encargado sin anular', baseRole: 'ENCARGADO', deny: ['sales.void'] });
        assignMemberPack('m-eli', p.id);
        expect(can({ id: 'm-eli', rol: 'ENCARGADO' }, 'sales.void')).toBe(false);
        expect(can({ id: 'm-eli', rol: 'ENCARGADO' }, 'sales.discount')).toBe(true);
        assignMemberPack('m-dueno', p.id);
        expect(can({ id: 'm-dueno', rol: 'DUENO' }, 'sales.void')).toBe(true);
        deleteRolePack(p.id);
        expect(can({ id: 'm-eli', rol: 'ENCARGADO' }, 'sales.void')).toBe(true);
        expect(readRbacConfig().memberPacks).toEqual({});
    });

    it('valida nombre, rol base y nombres repetidos', () => {
        expect(() => saveRolePack({ name: ' ', baseRole: 'CAJERO' })).toThrow(/nombre/);
        expect(() => saveRolePack({ name: 'X', baseRole: 'DUENO' })).toThrow(/Rol base/);
        saveRolePack({ name: 'Turno noche', baseRole: 'CAJERO', allow: ['sales.discount'] });
        expect(() => saveRolePack({ name: 'turno NOCHE', baseRole: 'CAJERO' })).toThrow(/Ya hay/);
    });
});

describe('CASO-012 · paquetes de rol en el servidor (030)', () => {
    it('un cajero con paquete «anular» anula con su sesión; sin paquete no; un paquete que quita también se respeta', async () => {
        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());
        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'packs@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, { businessName: 'Bodega Packs', sedeName: 'Centro', ownerName: 'D', ownerPin: '142536' });
        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja A', role: 'caja' });
        const adminId = await svc.upsertMember(owner, { name: 'Eli', role: 'administrador', pin: '246801' });
        const anaId = await svc.upsertMember(owner, { name: 'Ana', role: 'cajero', pin: '1357' });
        const luisId = await svc.upsertMember(owner, { name: 'Luis', role: 'cajero', pin: '2468' });
        const admin = await svc.loginWithPin(caja, adminId, '246801');
        const ana = await svc.loginWithPin(caja, anaId, '1357');
        const luis = await svc.loginWithPin(caja, luisId, '2468');
        await caja.rpc('process_stock_movements', { p_session: admin.token, p_reason: 'INICIAL', p_movements: [{ id: randomUUID(), product_id: 'p', qty: 10 }] });
        const sell = async (tok) => {
            const id = randomUUID();
            const r = await caja.rpc('process_checkout', { p_session: tok, p_sale: { id, items: [{ product_id: 'p', qty: 1 }], total_usd: 1 }, p_offline: false });
            expect(r.error).toBeNull();
            return id;
        };

        // La configuración viaja como en la caja: texto JSON dentro de pdn_business_config_v1.
        const pushConfig = async (cfg, base) => {
            const r = await caja.rpc('push_records_v2', {
                p_session: admin.token, p_collection: 'settings',
                p_records: [{ id: 'pdn_business_config_v1', data: { pda_rbac_config_v1: JSON.stringify(cfg) }, base_version: base }],
            });
            expect(r.error).toBeNull();
            return r.data[0].version;
        };
        const s1 = await sell(ana.token);
        const before = await caja.rpc('process_void', { p_session: ana.token, p_sale_id: s1, p_reason: 'x' });
        expect(before.error?.message).toMatch(/No tienes permiso/);

        const cfg = {
            rolePermissions: {}, memberOverrides: {}, memberBadges: {}, allowQuickAuth: true,
            rolePacks: {
                pk1: { id: 'pk1', name: 'Cajero de confianza', baseRole: 'CAJERO', allow: ['sales.void'], deny: [] },
                pk2: { id: 'pk2', name: 'Encargado sin anular', baseRole: 'ENCARGADO', allow: [], deny: ['sales.void'] },
            },
            memberPacks: { [anaId]: 'pk1' },
        };
        const v1 = await pushConfig(cfg, 0);
        const ok = await caja.rpc('process_void', { p_session: ana.token, p_sale_id: s1, p_reason: 'devolución' });
        expect(ok.error).toBeNull();

        const s2 = await sell(luis.token);
        const luisTry = await caja.rpc('process_void', { p_session: luis.token, p_sale_id: s2, p_reason: 'x' });
        expect(luisTry.error?.message).toMatch(/No tienes permiso/);

        // Paquete que le quita «anular» a la encargada.
        await pushConfig({ ...cfg, memberPacks: { [anaId]: 'pk1', [adminId]: 'pk2' } }, v1);
        const eliTry = await caja.rpc('process_void', { p_session: admin.token, p_sale_id: s2, p_reason: 'x' });
        expect(eliTry.error?.message).toMatch(/No tienes permiso/);

        // El dueño (correo) siempre puede.
        const byOwner = await owner.rpc('process_void', { p_session: null, p_sale_id: s2, p_reason: 'dueño' });
        expect(byOwner.error).toBeNull();
    }, 60_000);
});
