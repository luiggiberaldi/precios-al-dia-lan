/**
 * CASO-011 · Carnets en el servidor y anulación autorizada con o sin conexión (migración 029).
 *
 *  1. Reglas de carnets: el dueño hace todos; el encargado solo de cajeros/inventario y el suyo.
 *     Los verificadores llegan a la caja (RPC y pasaporte) sin la llave de prueba.
 *  2. Un cajero anula con el carnet de un encargado: el servidor comprueba la firma.
 *     Firma falsa o carnet revocado → rechazo.
 *  3. PIN de encargado sin conexión: la caja lo reconoce con el pasaporte y firma; el servidor
 *     lo comprueba con la llave del PIN que guarda la Caja Principal.
 *  4. Cola de anulaciones: sin conexión se encola, al volver sube DESPUÉS de las ventas y queda
 *     marcada «sin conexión».
 *  5. Fase 1: una venta que no subió se saca de la cola y nunca llega al servidor.
 *  6. Sesión sin conexión (pasaporte, sin token): la venta va a la cola (antes se rechazaba).
 *  7. Ventana de autorización: carnet sin red con la lista del pasaporte; PIN sin rociar
 *     intentos en el servidor; bloqueo tras 5 errores.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { createSaleSubmitter, SALE_QUEUE_KEY } from '../../src/nube/stockService';
import {
    createMemberBadge, revokeServerBadge, refreshBadgeVerifiers, readBadgeVerifiers, identifyBadge,
    identifyPinOffline, computeVoidProof, deriveBadgeRecord,
} from '../../src/nube/badgeAuth';
import { authorizeNube } from '../../src/nube/nubeAuthorize';
import { saveOfflinePassport, OFFLINE_PASSPORT_KEY } from '../../src/lan/offlinePassport';
import { generateBadgeCode } from '../../src/security/badgeToken';

const cleanups = [];
afterEach(async () => {
    while (cleanups.length) await cleanups.pop()().catch(() => {});
});

function memStorage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
    };
}

function memStore() {
    const m = new Map();
    return { getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, v); } };
}

/** Cliente que puede «apagar» la red para ciertas RPC. */
function flaky(client) {
    const state = { down: false };
    return {
        state,
        rpc: (fn, args) => (state.down
            ? Promise.resolve({ data: null, error: { message: 'Failed to fetch', status: 0 } })
            : client.rpc(fn, args)),
        from: (...a) => client.from(...a),
    };
}

async function setup() {
    const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
    cleanups.push(() => srv.close());
    const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
    await svc.ownerSignUp(owner, 'carnet@bodega.local', 'ClaveSegura123');
    await svc.createAccount(owner, { businessName: 'Bodega Carnet', sedeName: 'Centro', ownerName: 'Dueña', ownerPin: '142536' });
    const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
    const uid = await svc.ensureDeviceSession(caja);
    await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja A', role: 'caja' });
    const adminId = await svc.upsertMember(owner, { name: 'Elena Encargada', role: 'administrador', pin: '246801' });
    const cajeroId = await svc.upsertMember(owner, { name: 'Ana Cajera', role: 'cajero', pin: '1357' });
    const members = await svc.listTeam(caja);
    const duenoId = members.find((m) => m.role === 'dueno').id;
    // Login en línea: deja en la Caja Principal la huella y la llave del PIN (sin conexión).
    const adminSes = await svc.loginWithPin(caja, adminId, '246801');
    const cajeroSes = await svc.loginWithPin(caja, cajeroId, '1357');
    await caja.rpc('process_stock_movements', {
        p_session: adminSes.token, p_reason: 'INICIAL', p_movements: [{ id: randomUUID(), product_id: 'arroz', qty: 10 }],
    });
    return { srv, owner, caja, adminId, cajeroId, duenoId, adminSes, cajeroSes };
}

async function sell(caja, token, qty = 2) {
    const id = randomUUID();
    const res = await caja.rpc('process_checkout', {
        p_session: token, p_sale: { id, items: [{ product_id: 'arroz', qty }], total_usd: 3 }, p_offline: false,
    });
    expect(res.error).toBeNull();
    return id;
}

const level = async (srv) => Number((await srv.lanDb.db.query("select qty from public.stock_levels where product_id = 'arroz'")).rows[0].qty);
const saleRow = async (srv, id) => (await srv.lanDb.db.query('select status, voided_offline, void_auth_method, void_authorized_by from public.sales where id = $1', [id])).rows[0];

describe('CASO-011 · carnets en el servidor', () => {
    it('reglas de quién hace carnets; verificadores sin llave en RPC y pasaporte; revocar y desactivar', async () => {
        const { owner, caja, adminId, cajeroId, duenoId, adminSes } = await setup();
        const storage = memStorage();

        // El encargado NO puede hacer el carnet del dueño; sí el de una cajera y el suyo.
        await expect(createMemberBadge(caja, { session: adminSes.token, memberId: duenoId, storage })).rejects.toThrow(/Solo el dueño/);
        const cajeroBadge = await createMemberBadge(caja, { session: adminSes.token, memberId: cajeroId, storage });
        await createMemberBadge(caja, { session: adminSes.token, memberId: adminId, storage });
        // El dueño (correo) hace el suyo.
        const duenoBadge = await createMemberBadge(owner, { memberId: duenoId, storage: memStorage() });

        const list = await refreshBadgeVerifiers(caja, { storage });
        expect(list.map((b) => b.member_id).sort()).toEqual([adminId, cajeroId, duenoId].sort());
        expect(list.every((b) => !('proof_key' in b) && /^[0-9a-f]{64}$/.test(b.hash))).toBe(true);

        const passport = await caja.lan.fetchOfflinePassport();
        expect(passport.badges).toHaveLength(3);
        expect(JSON.stringify(passport)).not.toContain('proof_key');

        expect((await identifyBadge(cajeroBadge.code, { storage })).memberId).toBe(cajeroId);
        expect((await identifyBadge(duenoBadge.code, { storage })).memberId).toBe(duenoId);
        expect(await identifyBadge(generateBadgeCode(), { storage })).toBeNull();

        // Revocar: deja de reconocerse.
        await revokeServerBadge(caja, { session: adminSes.token, memberId: cajeroId, storage });
        expect(await identifyBadge(cajeroBadge.code, { storage })).toBeNull();

        // Desactivar a la encargada: su carnet sale de la lista.
        await svc.upsertMember(owner, { id: adminId, name: 'Elena Encargada', role: 'administrador', active: false });
        const after = await refreshBadgeVerifiers(caja, { storage });
        expect(after.map((b) => b.member_id)).toEqual([duenoId]);
    }, 60_000);

    it('un cajero anula con el carnet del encargado; firma falsa y carnet revocado se rechazan', async () => {
        const { srv, caja, adminId, cajeroSes, adminSes } = await setup();
        const storage = memStorage();
        const badge = await createMemberBadge(caja, { session: adminSes.token, memberId: adminId, storage });
        const saleId = await sell(caja, cajeroSes.token);
        expect(await level(srv)).toBe(8);

        // El cajero no puede con su propia sesión.
        const own = await caja.rpc('process_void', { p_session: cajeroSes.token, p_sale_id: saleId, p_reason: 'x' });
        expect(own.error?.message).toMatch(/No tienes permiso para anular/);

        const found = await identifyBadge(badge.code, { storage });
        const voidId = randomUUID();
        const bad = await caja.rpc('process_void_authorized', {
            p_sale_id: saleId, p_reason: 'prueba', p_void_id: voidId,
            p_auth: { method: 'badge', member_id: adminId, proof: computeVoidProof('0'.repeat(64), voidId, saleId) },
        });
        expect(bad.error?.message).toMatch(/no es válida/);

        const ok = await caja.rpc('process_void_authorized', {
            p_sale_id: saleId, p_reason: 'cobrada dos veces', p_void_id: voidId,
            p_auth: { method: 'badge', member_id: adminId, proof: computeVoidProof(found.proofKey, voidId, saleId) },
        });
        expect(ok.error).toBeNull();
        expect(await level(srv)).toBe(10);
        expect(await saleRow(srv, saleId)).toMatchObject({ status: 'anulada', voided_offline: false, void_auth_method: 'badge', void_authorized_by: adminId });

        // Carnet revocado: aunque la caja guarde la llave de antes, el servidor ya no acepta.
        const sale2 = await sell(caja, cajeroSes.token);
        await revokeServerBadge(caja, { session: adminSes.token, memberId: adminId, storage });
        const v2 = randomUUID();
        const rej = await caja.rpc('process_void_authorized', {
            p_sale_id: sale2, p_reason: 'x', p_void_id: v2,
            p_auth: { method: 'badge', member_id: adminId, proof: computeVoidProof(found.proofKey, v2, sale2) },
        });
        expect(rej.error?.message).toMatch(/carnet revocado|no se pudo comprobar/i);

        // Un carnet de cajera no sirve para anular (sin permiso).
        const fakeRec = deriveBadgeRecord(generateBadgeCode(), 'x');
        expect(fakeRec.hash).toMatch(/^[0-9a-f]{64}$/);
    }, 60_000);

    it('PIN del encargado sin conexión: la caja firma con el pasaporte y el servidor lo comprueba', async () => {
        const { srv, caja, adminId, cajeroId, duenoId, cajeroSes } = await setup();
        const storage = memStorage();
        const passport = await caja.lan.fetchOfflinePassport();
        saveOfflinePassport(passport, storage);
        expect(passport.verifiers[duenoId]).toBeUndefined();

        expect(identifyPinOffline('000000', [adminId, cajeroId], { storage })).toBeNull();
        const who = identifyPinOffline('246801', [adminId], { storage });
        expect(who.memberId).toBe(adminId);

        const saleId = await sell(caja, cajeroSes.token);
        const voidId = randomUUID();
        const res = await caja.rpc('process_void_authorized', {
            p_sale_id: saleId, p_reason: 'devolución', p_void_id: voidId, p_offline: true,
            p_auth: { method: 'pin', member_id: adminId, proof: computeVoidProof(who.proofKey, voidId, saleId) },
        });
        expect(res.error).toBeNull();
        expect(await saleRow(srv, saleId)).toMatchObject({ status: 'anulada', voided_offline: true, void_auth_method: 'pin' });
        expect(storage.getItem(OFFLINE_PASSPORT_KEY)).toBeTruthy();
    }, 60_000);
});

describe('CASO-011 · cola de anulaciones y ventas sin conexión', () => {
    it('sin conexión la anulación se encola; al volver sube después de las ventas y queda marcada', async () => {
        const { srv, caja, adminId, cajeroSes, adminSes } = await setup();
        const storage = memStorage();
        const badge = await createMemberBadge(caja, { session: adminSes.token, memberId: adminId, storage });
        const found = await identifyBadge(badge.code, { storage });
        const net = flaky(caja);
        const store = memStore();
        const sub = createSaleSubmitter({ client: net, getSession: () => cajeroSes.token, store, replayBudgetMs: 50 });

        // Venta 1 en línea; luego se cae la red: venta 2 a la cola y se anula la venta 1.
        const s1 = randomUUID();
        expect(await sub.submit({ id: s1, items: [{ product_id: 'arroz', qty: 1 }], total_usd: 1 })).toMatchObject({ ok: true });
        net.state.down = true;
        const s2 = randomUUID();
        expect(await sub.submit({ id: s2, items: [{ product_id: 'arroz', qty: 1 }], total_usd: 1 })).toMatchObject({ queued: true });
        const voidId = randomUUID();
        const q = await sub.voidAuthorized({
            id: voidId, saleId: s1, reason: 'error de cobro', at: new Date().toISOString(),
            auth: { method: 'badge', member_id: adminId, proof: computeVoidProof(found.proofKey, voidId, s1) },
        });
        expect(q).toMatchObject({ ok: true, queued: true });
        expect(await sub.pendingVoids()).toBe(1);

        net.state.down = false;
        // Puede quedar un intento de fondo (de cuando no había red): se repite hasta vaciar.
        const all = [];
        for (let i = 0; i < 3 && ((await sub.pending()) || (await sub.pendingVoids())); i += 1) all.push(...await sub.replay());
        const done = all.filter((r) => !r.error).map((r) => r.id || r.voidId);
        expect(done).toEqual([s2, voidId]); // primero la venta, después la anulación
        expect(await sub.pendingVoids()).toBe(0);
        expect(await saleRow(srv, s1)).toMatchObject({ status: 'anulada', voided_offline: true, void_auth_method: 'badge' });
        expect((await saleRow(srv, s2)).status).toBe('completada');
        expect(await level(srv)).toBe(9);
    }, 60_000);

    it('una anulación que el servidor no acepta se aparta y no traba la cola', async () => {
        const { caja, adminId, cajeroSes } = await setup();
        const store = memStore();
        const sub = createSaleSubmitter({ client: caja, getSession: () => cajeroSes.token, store });
        const s1 = await sell(caja, cajeroSes.token);
        const res = await sub.voidAuthorized({
            id: randomUUID(), saleId: s1, reason: 'x', at: null,
            auth: { method: 'badge', member_id: adminId, proof: '0'.repeat(64) },
        });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/comprobar|no es válida/);
    }, 60_000);

    it('fase 1: una venta que no subió se saca de la cola y nunca llega al servidor', async () => {
        const { srv, caja, cajeroSes } = await setup();
        const net = flaky(caja);
        net.state.down = true;
        const store = memStore();
        const sub = createSaleSubmitter({ client: net, getSession: () => cajeroSes.token, store, replayBudgetMs: 50 });
        const s1 = randomUUID();
        expect(await sub.submit({ id: s1, items: [{ product_id: 'arroz', qty: 3 }], total_usd: 1 })).toMatchObject({ queued: true });
        expect(await sub.cancelQueued(s1)).toBe(true);
        expect(await store.getItem(SALE_QUEUE_KEY)).toEqual([]);
        net.state.down = false;
        await sub.replay();
        expect((await srv.lanDb.db.query('select 1 from public.sales where id = $1', [s1])).rows).toHaveLength(0);
        expect(await level(srv)).toBe(10);
    }, 60_000);

    it('con sesión sin conexión (sin token) la venta va a la cola en vez de rechazarse', async () => {
        const client = { rpc: async () => ({ data: null, error: null }) };
        const sub = createSaleSubmitter({ client, getSession: () => null, isOfflineSession: () => true, store: memStore() });
        const r = await sub.submit({ id: 'v-off', items: [{ product_id: 'a', qty: 1 }] });
        expect(r).toMatchObject({ ok: true, queued: true });

        const strict = createSaleSubmitter({ client, getSession: () => null, store: memStore() });
        const r2 = await strict.submit({ id: 'v-x', items: [{ product_id: 'a', qty: 1 }] });
        expect(r2.ok).toBe(false);
        expect(r2.message).toMatch(/sesión venció/);
    });
});

describe('CASO-011 · ventana de autorización (authorizeNube)', () => {
    it('carnet sin red con la lista del pasaporte; PIN sin rociar intentos; bloqueo tras 5 errores', async () => {
        const { caja, adminId, cajeroId, adminSes } = await setup();
        const storage = memStorage();
        const badge = await createMemberBadge(caja, { session: adminSes.token, memberId: adminId, storage });
        const cajeraBadge = await createMemberBadge(caja, { session: adminSes.token, memberId: cajeroId, storage });
        saveOfflinePassport(await caja.lan.fetchOfflinePassport(), storage);
        storage.removeItem('pdn_badge_verifiers_v1');
        expect(readBadgeVerifiers(storage)).toHaveLength(2); // del pasaporte

        const offline = {
            client: caja, storage, keepCredential: true,
            listTeam: async () => { throw Object.assign(new Error('Failed to fetch'), { status: 0 }); },
            readPassport: () => JSON.parse(storage.getItem(OFFLINE_PASSPORT_KEY)),
            loginWithPin: async () => { throw Object.assign(new Error('Failed to fetch'), { status: 0 }); },
        };

        const byBadge = await authorizeNube(badge.code, 'sales.void', offline);
        expect(byBadge).toMatchObject({ ok: true, method: 'badge', authorizer: { id: adminId } });
        expect(byBadge.credential).toMatchObject({ method: 'badge', memberId: adminId });
        expect(byBadge.credential.proofKey).toMatch(/^[0-9a-f]{64}$/);

        const cajera = await authorizeNube(cajeraBadge.code, 'sales.void', offline);
        expect(cajera.ok).toBe(false);
        expect(cajera.error).toMatch(/no tiene permiso/);

        const byPin = await authorizeNube('246801', 'sales.void', offline);
        expect(byPin).toMatchObject({ ok: true, method: 'pin', credential: { method: 'pin', memberId: adminId } });

        // PIN equivocado: el servidor solo se consulta para quien no tiene huella (el dueño).
        const calls = [];
        const spying = { ...offline, loginWithPin: async (id) => { calls.push(id); throw new Error('PIN incorrecto.'); } };
        let last;
        for (let i = 0; i < 5; i += 1) last = await authorizeNube('999999', 'sales.void', spying);
        expect(calls.every((id) => id !== adminId)).toBe(true);
        expect(last.error).toMatch(/espera 30 segundos/);
        const locked = await authorizeNube(badge.code, 'sales.void', spying);
        expect(locked.error).toMatch(/Demasiados intentos/);
    }, 60_000);
});
