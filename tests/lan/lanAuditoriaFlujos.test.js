/**
 * Correcciones de la auditoría flujo por flujo del 2026-11-30
 * (docs/auditorias/AUDITORIA-FLUJOS-2026-11-30.md): A-01, A-02, A-03, A-04, A-05, A-06, A-09, A-10.
 * A-07 (stock negativo decidido por el servidor) se prueba en lanAuditoriaStockNegativo.test.js.
 */
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer, selectDiskBackupsToDelete } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { createSaleSubmitter, LAST_ONLINE_KEY } from '../../src/nube/stockService';
import { verifyOfflinePin } from '../../src/lan/offlinePassport';

const cleanups = [];

afterEach(async () => {
    while (cleanups.length) {
        await cleanups.pop()().catch(() => {});
    }
});

async function startServer() {
    const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
    cleanups.push(() => srv.close());
    return srv;
}

async function setupBusiness(srv, email = 'audit@bodega.local') {
    const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
    const signup = await svc.ownerSignUp(owner, email, 'ClaveSegura123');
    const accountId = await svc.createAccount(owner, {
        businessName: 'Bodega Auditoría',
        sedeName: 'Principal',
        ownerName: 'Dueño',
        ownerPin: '142536',
    });
    return { owner, signup, accountId };
}

function signToken(payload, privPem) {
    const payloadStr = JSON.stringify(payload);
    const sig = crypto.createSign('RSA-SHA256').update(payloadStr, 'utf8').sign(privPem, 'base64');
    return `${Buffer.from(payloadStr, 'utf8').toString('base64')}.${sig}`;
}

function memStore() {
    const m = new Map();
    return {
        m,
        getItem: async (k) => (m.has(k) ? m.get(k) : null),
        setItem: async (k, v) => { m.set(k, v); },
    };
}

describe('Auditoría 2026-11-30 · seguridad LAN', () => {
    it('A-01: el código de vinculación bloquea tras 5 fallos y anula los códigos vivos tras 20 fallos', async () => {
        const srv = await startServer();
        await setupBusiness(srv);
        const { code } = await srv.lanDb.createPairingCode();
        const wrong = code === '100000' ? '100001' : '100000';

        for (let i = 0; i < 5; i += 1) {
            await expect(srv.lanDb.claimPairingCode(wrong, { clientKey: 'intruso' })).rejects.toThrow(/no encontrado/);
        }
        // Bloqueado aunque ahora pruebe el código correcto.
        await expect(srv.lanDb.claimPairingCode(code, { clientKey: 'intruso' })).rejects.toThrow(/Demasiados intentos/);

        // Fallos repartidos entre muchos equipos: al llegar a 20 en total se anulan los códigos vivos.
        for (let i = 0; i < 15; i += 1) {
            await srv.lanDb.claimPairingCode(wrong, { clientKey: `equipo-${i}` }).catch(() => {});
        }
        await expect(srv.lanDb.claimPairingCode(code, { clientKey: 'caja-legitima' })).rejects.toThrow(/ya fue utilizado|anularon/);
    }, 60_000);

    it('A-01/A-02: el canje entrega una sesión de vinculación que vence y anula los otros códigos vivos', async () => {
        const srv = await startServer();
        await setupBusiness(srv);
        const a = await srv.lanDb.createPairingCode();
        const b = await srv.lanDb.createPairingCode();
        const claimed = await srv.lanDb.claimPairingCode(a.code, { clientKey: 'caja-b' });
        expect(claimed.token).toBeTruthy();
        expect(await srv.lanDb.getSessionByToken(claimed.token)).not.toBeNull();
        await expect(srv.lanDb.claimPairingCode(b.code, { clientKey: 'caja-c' })).rejects.toThrow(/ya fue utilizado/);

        // Al vencer, la sesión deja de valer y se borra.
        await srv.lanDb.db.query("update lan_auth.sessions set expires_at = now() - interval '1 second' where token = $1", [claimed.token]);
        expect(await srv.lanDb.getSessionByToken(claimed.token)).toBeNull();
        const left = await srv.lanDb.db.query('select 1 from lan_auth.sessions where token = $1', [claimed.token]);
        expect(left.rows).toHaveLength(0);
    }, 60_000);

    it('A-02: la sesión del dueño vence sin uso y se renueva con el uso; la del equipo no vence', async () => {
        const srv = await startServer();
        const { signup } = await setupBusiness(srv);
        const ownerToken = (await srv.lanDb.signInOwner('audit@bodega.local', 'ClaveSegura123')).token;
        const row = (await srv.lanDb.db.query('select kind, expires_at from lan_auth.sessions where token = $1', [ownerToken])).rows[0];
        expect(row.kind).toBe('owner');
        expect(row.expires_at).not.toBeNull();

        // Le quedan 10 minutos: al usarla se renueva a ~30.
        await srv.lanDb.db.query("update lan_auth.sessions set expires_at = now() + interval '10 minutes' where token = $1", [ownerToken]);
        expect(await srv.lanDb.getSessionByToken(ownerToken)).not.toBeNull();
        const renewed = (await srv.lanDb.db.query(
            "select expires_at > now() + interval '25 minutes' as ok from lan_auth.sessions where token = $1", [ownerToken],
        )).rows[0];
        expect(renewed.ok).toBe(true);

        // Vencida: ya no vale.
        await srv.lanDb.db.query("update lan_auth.sessions set expires_at = now() - interval '1 minute' where token = $1", [ownerToken]);
        expect(await srv.lanDb.getSessionByToken(ownerToken)).toBeNull();
        expect(signup.user.id).toBeTruthy();

        const dev = await srv.lanDb.createDeviceSession();
        const devRow = (await srv.lanDb.db.query('select expires_at from lan_auth.sessions where token = $1', [dev.token])).rows[0];
        expect(devRow.expires_at).toBeNull();
        expect(await srv.lanDb.getSessionByToken(dev.token)).not.toBeNull();
    }, 60_000);

    it('A-03: el pasaporte no trae la huella del PIN del dueño y las nuevas huellas usan 20.000 vueltas', async () => {
        const srv = await startServer();
        const { owner } = await setupBusiness(srv);
        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja A', role: 'caja' });
        const cajeroId = await svc.upsertMember(owner, { name: 'Ana', role: 'cajero', pin: '4321' });

        const passport = await caja.lan.fetchOfflinePassport();
        const dueno = passport.members.find((m) => m.role === 'dueno');
        expect(dueno).toBeTruthy();
        expect(passport.verifiers[dueno.id]).toBeUndefined();
        expect(passport.verifiers[cajeroId]).toMatchObject({ iterations: 20000 });

        const storage = new Map();
        const fakeStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) };
        expect(verifyOfflinePin(passport, cajeroId, '4321', { storage: fakeStorage }).valid).toBe(true);
        const ownerTry = verifyOfflinePin(passport, dueno.id, '142536', { storage: fakeStorage });
        expect(ownerTry.valid).toBe(false);
        expect(ownerTry.error).toMatch(/Caja Principal/);
    }, 60_000);

    it('A-04: la licencia debe ser de este negocio y traer vencimiento', async () => {
        const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pubJwk = publicKey.export({ format: 'jwk' });
        const privPem = privateKey.export({ format: 'pem', type: 'pkcs8' });
        const srv = await startServer();
        const { signup, accountId } = await setupBusiness(srv);
        const exp = new Date(Date.now() + 30 * 86_400_000).toISOString();
        const apply = (payload) => srv.lanDb.applyOfflineLicenseToken(signup.user, signToken(payload, privPem), pubJwk);

        await expect(apply({ maxCajas: 9, expiresAt: exp })).rejects.toThrow(/para qué negocio/);
        await expect(apply({ accountId: crypto.randomUUID(), maxCajas: 9, expiresAt: exp })).rejects.toThrow(/otro negocio/);
        await expect(apply({ lanId: 'LAN-OTRO', maxCajas: 9, expiresAt: exp })).rejects.toThrow(/otra Caja Principal/);
        await expect(apply({ accountId, maxCajas: 9 })).rejects.toThrow(/fecha de vencimiento/);

        const ok = await apply({ accountId, maxCajas: 9, expiresAt: exp });
        expect(ok.max_cajas).toBe(9);
        const byLan = await apply({ lanId: srv.lanDb.lanId, maxCajas: 7, perpetual: true });
        expect(byLan.max_cajas).toBe(7);
        expect(byLan.expires_at).toBeNull();
    }, 60_000);

    it('A-10: el token en la dirección solo vale para /lan/events', async () => {
        const srv = await startServer();
        const { owner } = await setupBusiness(srv);
        const dev = await srv.lanDb.createDeviceSession();
        await svc.registerDevice(owner, { deviceUserId: dev.user.id, label: 'Caja A', role: 'caja' });
        const { token } = dev;

        const viaQuery = await fetch(`${srv.baseUrl}/lan/device/offline-passport?token=${token}`);
        expect(viaQuery.status).toBe(401);
        const viaHeader = await fetch(`${srv.baseUrl}/lan/device/offline-passport`, { headers: { Authorization: `Bearer ${token}` } });
        expect(viaHeader.status).toBe(200);

        const ctrl = new AbortController();
        const events = await fetch(`${srv.baseUrl}/lan/events?token=${token}`, { signal: ctrl.signal });
        expect(events.status).toBe(200);
        ctrl.abort();
    }, 60_000);
});

describe('Auditoría 2026-11-30 · operación', () => {
    it('A-06: conserva los 14 respaldos más nuevos y el último de cada día por 30 días', () => {
        const files = [];
        for (let d = 1; d <= 40; d += 1) {
            const day = new Date(Date.UTC(2026, 9, d)).toISOString().slice(0, 10);
            for (const h of ['08', '12', '18']) files.push(`respaldo-lan-${day}T${h}-00-00.json`);
        }
        const del = new Set(selectDiskBackupsToDelete(files));
        const kept = files.filter((f) => !del.has(f));
        // 14 recientes (de los 5 últimos días) + último de cada uno de los 30 días más nuevos, sin repetir.
        expect(kept).toContain(files[files.length - 1]);
        const days = new Set(kept.map((f) => f.slice(13, 23)));
        expect(days.size).toBe(30);
        expect(kept).toContain('respaldo-lan-2026-10-11T18-00-00.json');
        expect(kept).not.toContain('respaldo-lan-2026-10-10T18-00-00.json');
        expect(kept).not.toContain('respaldo-lan-2026-10-11T08-00-00.json');
        expect(selectDiskBackupsToDelete(files.slice(0, 5))).toEqual([]);
    });

    it('A-05: con la cola llena y la Caja Principal sin responder, la venta nueva no espera el tope de 8 s', async () => {
        let mode = 'fail';
        const client = {
            rpc: () => (mode === 'fail'
                ? Promise.resolve({ data: null, error: { message: 'Failed to fetch', status: 0 } })
                : new Promise(() => {})), // servidor colgado: no responde nunca
        };
        const store = memStore();
        const submitter = createSaleSubmitter({ client, getSession: () => 'ses', store, timeoutMs: 8000, replayBudgetMs: 100 });
        expect(await submitter.submit({ id: 'v1' })).toMatchObject({ ok: true, queued: true });

        mode = 'hang';
        const t0 = Date.now();
        const r2 = await submitter.submit({ id: 'v2' });
        expect(Date.now() - t0).toBeLessThan(2000);
        expect(r2).toMatchObject({ ok: true, queued: true });
        expect((await store.getItem('pdn_sale_queue_v1')).map((s) => s.id)).toEqual(['v1', 'v2']);
    });

    it('A-09: un equipo sin marca de última conexión empieza a contar las 72 h desde ahora', async () => {
        let t = Date.parse('2026-11-30T12:00:00Z');
        const client = { rpc: async () => ({ data: null, error: { message: 'Failed to fetch', status: 0 } }) };
        const store = memStore();
        const submitter = createSaleSubmitter({ client, getSession: () => 'ses', store, now: () => t });
        expect(await submitter.submit({ id: 'a' })).toMatchObject({ queued: true });
        expect(await store.getItem(LAST_ONLINE_KEY)).toBe(new Date(t).toISOString());
        t += 73 * 3_600_000;
        const late = await submitter.submit({ id: 'b' });
        expect(late.ok).toBe(false);
        expect(late.message).toMatch(/72 horas/);
    });
});
