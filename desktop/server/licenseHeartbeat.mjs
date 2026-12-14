// Latido silencioso de licencia (Heartbeat) contra la Estación Precios al Día.
//
// Regla de oro offline-first:
// - Si NO hay internet o la Estación no responde, NUNCA bloquea ni interrumpe ventas.
// - Si SÍ hay internet, sincroniza la hora oficial del servidor (`serverNowMs`) contra
//   manipulación de reloj y aplica automáticamente el último token RSA firmado
//   (suspensiones, reactivaciones y renovaciones sin mandar archivo .pdalic).

const DEFAULT_STATION_URL = 'https://estacion-precios-al-dia.preciosaldiaoficial.workers.dev';
const DEFAULT_INITIAL_DELAY_MS = 8_000;
const DEFAULT_INTERVAL_MS = 5 * 60_000; // 5 minutos
const DEFAULT_TIMEOUT_MS = 12_000;

export function createLicenseHeartbeatManager({
    lanDb,
    broadcastEvents = null,
    stationUrl = process.env.LAN_STATION_URL || DEFAULT_STATION_URL,
    fetchImpl = globalThis.fetch,
    initialDelayMs = DEFAULT_INITIAL_DELAY_MS,
    intervalMs = DEFAULT_INTERVAL_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    publicKeyJwk = undefined,
} = {}) {
    let initialTimer = null;
    let intervalTimer = null;
    let inFlight = null;
    let stopped = false;

    const cleanBaseUrl = String(stationUrl || DEFAULT_STATION_URL).replace(/\/+$/, '');

    async function checkNow() {
        if (stopped || !lanDb || typeof fetchImpl !== 'function') {
            return { ok: false, skipped: 'unavailable' };
        }
        if (inFlight) return inFlight;

        inFlight = (async () => {
            try {
                const summary = await lanDb.getServerSummary();
                const accountId = summary?.accountId;
                if (!summary?.hasAccount || !accountId) {
                    return { ok: true, skipped: 'no_account' };
                }

                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), timeoutMs);
                let res;
                try {
                    const lanId = String(summary?.lanId || lanDb.lanId || '').trim();
                    const lanParam = lanId ? `&lanId=${encodeURIComponent(lanId)}` : '';
                    const url = `${cleanBaseUrl}/api/license/latest?accountId=${encodeURIComponent(accountId)}${lanParam}`;
                    res = await fetchImpl(url, {
                        method: 'GET',
                        headers: { Accept: 'application/json' },
                        signal: controller.signal,
                    });
                } finally {
                    clearTimeout(timer);
                }

                if (!res?.ok) {
                    return { ok: false, offline: false, status: res?.status || 0 };
                }

                const data = await res.json().catch(() => null);
                if (!data || data.ok !== true) {
                    return { ok: false, error: data?.error || 'Respuesta inválida de la Estación.' };
                }

                // Avanzar marca de agua temporal con la hora oficial del servidor
                if (Number.isFinite(Number(data.serverNowMs)) && lanDb.syncServerClock) {
                    await lanDb.syncServerClock(Number(data.serverNowMs));
                }

                if (!data.found || !data.token) {
                    return {
                        ok: true,
                        found: false,
                        updated: false,
                        serverNowMs: data.serverNowMs ?? null,
                    };
                }

                const incomingToken = String(data.token).trim();
                const incomingReason = typeof (data.reason ?? data.suspensionReason ?? data.suspension_reason) === 'string'
                    ? String(data.reason ?? data.suspensionReason ?? data.suspension_reason).trim().slice(0, 120) || null
                    : null;
                const prevMeta = await lanDb.getMeta?.('license_signed_token').catch(() => null);
                const prevToken = String(prevMeta?.token || '').trim();
                const prevReason = typeof prevMeta?.reason === 'string' ? prevMeta.reason.trim() || null : null;

                if (prevToken && prevToken === incomingToken && prevReason === incomingReason) {
                    const currentLicense = await lanDb.getCurrentLicense?.().catch(() => null);
                    const statusMatches = !currentLicense || !data.status || currentLicense.status === data.status;
                    if (statusMatches) {
                        return {
                            ok: true,
                            found: true,
                            updated: false,
                            status: data.status || currentLicense?.status || null,
                            license: currentLicense || null,
                            serverNowMs: data.serverNowMs ?? null,
                        };
                    }
                }

                const allowExpired = data.status === 'suspended';
                const license = await lanDb.applyOfflineLicenseToken(
                    null,
                    incomingToken,
                    publicKeyJwk,
                    { allowLocalAdmin: true, allowExpired, reasonOverride: incomingReason, fromHeartbeat: true },
                );

                if (license?.account_id && typeof broadcastEvents === 'function') {
                    broadcastEvents([{
                        table: 'account_licenses',
                        account_id: license.account_id,
                        new: license,
                    }]);
                }

                return {
                    ok: true,
                    found: true,
                    updated: true,
                    license,
                    serverNowMs: data.serverNowMs ?? null,
                };
            } catch (err) {
                return {
                    ok: false,
                    offline: true,
                    error: err?.message || 'Sin conexión con la Estación.',
                };
            } finally {
                inFlight = null;
            }
        })();

        return inFlight;
    }

    function start() {
        if (stopped) return;
        stop();
        stopped = false;
        initialTimer = setTimeout(() => {
            initialTimer = null;
            checkNow().catch(() => {});
        }, initialDelayMs);
        initialTimer.unref?.();

        intervalTimer = setInterval(() => {
            checkNow().catch(() => {});
        }, intervalMs);
        intervalTimer.unref?.();
    }

    function stop() {
        stopped = true;
        if (initialTimer) {
            clearTimeout(initialTimer);
            initialTimer = null;
        }
        if (intervalTimer) {
            clearInterval(intervalTimer);
            intervalTimer = null;
        }
    }

    return { start, stop, checkNow };
}
