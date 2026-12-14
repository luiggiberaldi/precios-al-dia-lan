import { describe, it, expect, vi } from 'vitest';
import { createLicenseHeartbeatManager } from '../desktop/server/licenseHeartbeat.mjs';

describe('licenseHeartbeat (latido silencioso de licencias LAN)', () => {
    function makeDeps({ metaToken = null, fetchResult, fetchThrows = false } = {}) {
        const applied = [];
        const syncedClocks = [];
        const broadcasted = [];
        const lanDb = {
            getServerSummary: vi.fn(async () => ({ hasAccount: true, accountId: '87ca5a22-2a32-436e-9adc-cc63449c3c4f' })),
            getMeta: vi.fn(async () => (metaToken ? { token: metaToken } : null)),
            syncServerClock: vi.fn(async (ms) => { syncedClocks.push(ms); return { effectiveNowMs: ms }; }),
            applyOfflineLicenseToken: vi.fn(async (_user, token, _pub, opts) => {
                applied.push({ token, opts });
                const status = opts?.allowExpired ? 'suspended' : 'active';
                return { account_id: '87ca5a22-2a32-436e-9adc-cc63449c3c4f', status, max_cajas: 5, max_sedes: 1, expires_at: null };
            }),
        };
        const fetchImpl = vi.fn(async () => {
            if (fetchThrows) throw new Error('ECONNREFUSED');
            return { ok: true, status: 200, json: async () => fetchResult };
        });
        const broadcastEvents = vi.fn((evts) => broadcasted.push(...evts));
        return { lanDb, fetchImpl, broadcastEvents, applied, syncedClocks, broadcasted };
    }

    it('aplica suspensión remota, sincroniza reloj oficial y difunde evento SSE', async () => {
        const serverNowMs = 1797205000000;
        const deps = makeDeps({
            metaToken: 'PDL1.old-active-token',
            fetchResult: {
                ok: true,
                serverNowMs,
                found: true,
                status: 'suspended',
                token: 'PDL1.new-suspended-token',
            },
        });
        const mgr = createLicenseHeartbeatManager({
            lanDb: deps.lanDb,
            broadcastEvents: deps.broadcastEvents,
            fetchImpl: deps.fetchImpl,
            stationUrl: 'https://estacion.test',
        });

        const res = await mgr.checkNow();
        expect(res.ok).toBe(true);
        expect(res.updated).toBe(true);
        expect(deps.syncedClocks).toEqual([serverNowMs]);
        expect(deps.applied).toHaveLength(1);
        expect(deps.applied[0]).toEqual({
            token: 'PDL1.new-suspended-token',
            opts: { allowLocalAdmin: true, allowExpired: true, reasonOverride: null, fromHeartbeat: true },
        });
        expect(deps.broadcasted).toHaveLength(1);
        expect(deps.broadcasted[0].table).toBe('account_licenses');
        expect(deps.broadcasted[0].new.status).toBe('suspended');
    });

    it('no re-aplica ni emite SSE si el token firmado no cambió', async () => {
        const deps = makeDeps({
            metaToken: 'PDL1.same-token',
            fetchResult: {
                ok: true,
                serverNowMs: 1797205000000,
                found: true,
                status: 'active',
                token: 'PDL1.same-token',
            },
        });
        const mgr = createLicenseHeartbeatManager({
            lanDb: deps.lanDb,
            broadcastEvents: deps.broadcastEvents,
            fetchImpl: deps.fetchImpl,
        });

        const res = await mgr.checkNow();
        expect(res.ok).toBe(true);
        expect(res.updated).toBe(false);
        expect(deps.applied).toHaveLength(0);
        expect(deps.broadcasted).toHaveLength(0);
    });

    it('si no hay internet falla en silencio y NUNCA bloquea ni toca la licencia local', async () => {
        const deps = makeDeps({ fetchThrows: true });
        const mgr = createLicenseHeartbeatManager({
            lanDb: deps.lanDb,
            broadcastEvents: deps.broadcastEvents,
            fetchImpl: deps.fetchImpl,
        });

        const res = await mgr.checkNow();
        expect(res.ok).toBe(false);
        expect(res.offline).toBe(true);
        expect(deps.applied).toHaveLength(0);
        expect(deps.broadcasted).toHaveLength(0);
    });

    it('re-aplica el token si coincide con el guardado pero el estado local sigue suspendido', async () => {
        const deps = makeDeps({
            metaToken: 'PDL1.active-token',
            fetchResult: {
                ok: true,
                serverNowMs: 1797205000000,
                found: true,
                status: 'active',
                token: 'PDL1.active-token',
            },
        });
        deps.lanDb.getCurrentLicense = vi.fn(async () => ({
            account_id: '87ca5a22-2a32-436e-9adc-cc63449c3c4f',
            status: 'suspended',
            max_cajas: 5,
            max_sedes: 1,
            expires_at: null,
        }));
        const mgr = createLicenseHeartbeatManager({
            lanDb: deps.lanDb,
            broadcastEvents: deps.broadcastEvents,
            fetchImpl: deps.fetchImpl,
        });

        const res = await mgr.checkNow();
        expect(res.ok).toBe(true);
        expect(res.updated).toBe(true);
        expect(res.license?.status).toBe('active');
        expect(deps.applied).toHaveLength(1);
        expect(deps.broadcasted).toHaveLength(1);
    });

    it('propaga reason (tos / payment) y re-aplica cuando cambia el motivo de suspensión', async () => {
        const deps = makeDeps({
            metaToken: 'PDL1.suspended-token',
            fetchResult: {
                ok: true,
                serverNowMs: 1797206000000,
                found: true,
                status: 'suspended',
                reason: 'tos',
                token: 'PDL1.suspended-token',
            },
        });
        deps.lanDb.getMeta = vi.fn(async () => ({ token: 'PDL1.suspended-token', reason: 'payment' }));
        const mgr = createLicenseHeartbeatManager({
            lanDb: deps.lanDb,
            broadcastEvents: deps.broadcastEvents,
            fetchImpl: deps.fetchImpl,
        });

        const res = await mgr.checkNow();
        expect(res.ok).toBe(true);
        expect(res.updated).toBe(true);
        expect(deps.applied).toHaveLength(1);
        expect(deps.applied[0].opts.reasonOverride).toBe('tos');
    });
});
