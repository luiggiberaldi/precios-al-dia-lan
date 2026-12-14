/**
 * Cliente LAN compatible con la interfaz de Supabase que consume `src/nube/`.
 *
 * Traduce `.auth`, `.from()`, `.rpc()` y `.channel()` a peticiones HTTP + SSE
 * contra el servidor de la Caja Principal en la red del negocio.
 */
import {
    LAN_PROTOCOL_VERSION,
    getElectronLanApi,
    getLanServerId,
    normalizeLanUrl,
    setLanServerId,
    setLanServerUrl,
} from './lanConfig';

function createTokenStore(storageKey, persistSession) {
    let mem = null;
    return {
        read() {
            if (!persistSession) return mem;
            try {
                const raw = globalThis.localStorage?.getItem(storageKey);
                return raw ? JSON.parse(raw) : mem;
            } catch {
                return mem;
            }
        },
        write(session) {
            mem = session || null;
            if (!persistSession) return;
            try {
                if (session) globalThis.localStorage?.setItem(storageKey, JSON.stringify(session));
                else globalThis.localStorage?.removeItem(storageKey);
            } catch {
                /* sin localStorage */
            }
        },
    };
}

function matchesFilter(filter, row) {
    if (!filter || !row) return true;
    const eqIdx = filter.indexOf('=eq.');
    if (eqIdx <= 0) return true;
    const col = filter.slice(0, eqIdx);
    const val = filter.slice(eqIdx + 4);
    return String(row[col] ?? '') === String(val);
}

class LanQueryBuilder {
    constructor(client, table) {
        this.client = client;
        this.spec = {
            table,
            select: '*',
            filters: [],
            orders: [],
            limit: null,
            range: null,
        };
    }

    select(cols = '*') {
        this.spec.select = cols;
        return this;
    }
    eq(col, val) {
        this.spec.filters.push({ op: 'eq', col, val });
        return this;
    }
    neq(col, val) {
        this.spec.filters.push({ op: 'neq', col, val });
        return this;
    }
    gt(col, val) {
        this.spec.filters.push({ op: 'gt', col, val });
        return this;
    }
    gte(col, val) {
        this.spec.filters.push({ op: 'gte', col, val });
        return this;
    }
    lt(col, val) {
        this.spec.filters.push({ op: 'lt', col, val });
        return this;
    }
    lte(col, val) {
        this.spec.filters.push({ op: 'lte', col, val });
        return this;
    }
    is(col, val) {
        this.spec.filters.push({ op: 'is', col, val });
        return this;
    }
    in(col, val) {
        this.spec.filters.push({ op: 'in', col, val });
        return this;
    }
    order(col, { ascending = true } = {}) {
        this.spec.orders.push({ col, ascending });
        return this;
    }
    limit(n) {
        this.spec.limit = Number(n);
        return this;
    }
    range(from, to) {
        this.spec.range = { from: Number(from), to: Number(to) };
        return this;
    }
    then(resolve, reject) {
        return this.client._query(this.spec).then(resolve, reject);
    }
}

/**
 * Detecta si el reloj de esta PC está desajustado frente a la Caja Principal
 * (p. ej. pila de BIOS agotada), lo que afecta el permiso offline de 72 h y reportes.
 */
export function detectClockSkew(serverTimeIso, localNowMs = Date.now(), thresholdMs = 10 * 60_000) {
    const srvMs = Date.parse(serverTimeIso || '');
    if (!Number.isFinite(srvMs) || !Number.isFinite(localNowMs)) {
        return { skewed: false, diffMinutes: 0 };
    }
    const diffMs = Math.abs(localNowMs - srvMs);
    return {
        skewed: diffMs > thresholdMs,
        diffMinutes: Math.round(diffMs / 60_000),
    };
}

export async function probeLanServer(rawUrl, fetchImpl = globalThis.fetch, { timeoutMs = 8000 } = {}) {
    const baseUrl = normalizeLanUrl(rawUrl);
    if (!baseUrl) throw new Error('Escribe la dirección de la Caja Principal.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
        res = await fetchImpl(`${baseUrl}/lan/health`, { method: 'GET', signal: controller.signal });
    } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted) {
            throw new Error('La Caja Principal tardó demasiado en responder (timeout).');
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'No respondió una Caja Principal de Precios al Día.');
    }
    if (data.protocolVersion !== LAN_PROTOCOL_VERSION) {
        throw new Error(`Versión incompatible (servidor v${data.protocolVersion}, caja v${LAN_PROTOCOL_VERSION}). Actualiza los equipos.`);
    }
    return { ...data, baseUrl };
}

export function createLanClient({
    baseUrl,
    getBaseUrl = null,
    storageKey = 'pdn-lan-auth',
    persistSession = true,
    fetchImpl = globalThis.fetch,
    requestTimeoutMs = 15_000,
    sseIdleTimeoutMs = 45_000,
    localAdminSecret = null,
    discoverServers = null,
    getLanId = null,
    onServerUrlChanged = null,
    rediscoverThreshold = 3,
} = {}) {
    const store = createTokenStore(storageKey, persistSession);
    const activeChannels = new Set();
    let streamAbort = null;
    let streamAbortReason = null;
    let streamRunning = false;
    let streamConnected = false;
    let lastStreamActivityAt = 0;
    let overrideUrl = null;
    let consecutiveNetFailures = 0;
    let rediscoveringPromise = null;

    const resolveUrl = () => normalizeLanUrl(
        overrideUrl || (typeof getBaseUrl === 'function' ? getBaseUrl() : baseUrl),
    );

    const resolveExpectedLanId = () => (
        typeof getLanId === 'function' ? getLanId() : (persistSession ? getLanServerId() : null)
    );

    async function verifySessionOwnership(baseUrlToCheck, cachedSession) {
        if (!cachedSession?.token || !cachedSession?.user?.id) return false;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        try {
            const res = await fetchImpl(`${baseUrlToCheck}/lan/auth/session`, {
                method: 'GET',
                headers: { Authorization: `Bearer ${cachedSession.token}` },
                signal: controller.signal,
            });
            if (!res.ok) return false;
            const json = await res.json().catch(() => null);
            return Boolean(
                json?.session?.user?.id
                && String(json.session.user.id) === String(cachedSession.user.id),
            );
        } catch {
            return false;
        } finally {
            clearTimeout(timer);
        }
    }

    async function tryRediscoverLanServer() {
        if (rediscoveringPromise) return rediscoveringPromise;
        const discoverFn = typeof discoverServers === 'function'
            ? discoverServers
            : getElectronLanApi()?.discoverServers;
        if (typeof discoverFn !== 'function') return null;

        const expectedLanId = resolveExpectedLanId();
        const cachedSession = store.read();
        const canVerifyByToken = Boolean(cachedSession?.token && cachedSession?.user?.id);
        if (!expectedLanId && !canVerifyByToken) return null;

        rediscoveringPromise = (async () => {
            try {
                const found = await discoverFn();
                if (!Array.isArray(found) || !found.length) return null;

                const currentRoot = resolveUrl();
                const extractCandidates = (entry) => {
                    const raw = [
                        entry?.url,
                        ...(Array.isArray(entry?.urls) ? entry.urls : []),
                        entry?.primaryUrl,
                        entry?.baseUrl,
                    ].filter(Boolean);
                    const seen = new Set();
                    const out = [];
                    for (const item of raw) {
                        const norm = normalizeLanUrl(item);
                        if (!norm || norm === currentRoot || seen.has(norm)) continue;
                        seen.add(norm);
                        out.push(norm);
                    }
                    return out;
                };

                const commitRediscovered = (probe) => {
                    overrideUrl = probe.baseUrl;
                    consecutiveNetFailures = 0;
                    if (probe?.lanId && persistSession) {
                        setLanServerId(probe.lanId);
                    }
                    if (typeof onServerUrlChanged === 'function') {
                        onServerUrlChanged(probe.baseUrl, probe);
                    } else if (persistSession) {
                        setLanServerUrl(probe.baseUrl, 'client');
                        getElectronLanApi()?.setClientMode?.({ serverUrl: probe.baseUrl })?.catch?.(() => {});
                    }
                    if (streamAbort) {
                        streamAbortReason = 'rediscover';
                        streamAbort.abort();
                    }
                    return probe.baseUrl;
                };

                if (expectedLanId) {
                    const match = found.find((s) => s && s.lanId && String(s.lanId) === String(expectedLanId));
                    if (!match) return null;
                    for (const norm of extractCandidates(match)) {
                        try {
                            const probe = await probeLanServer(norm, fetchImpl, { timeoutMs: 4000 });
                            if (probe?.lanId && String(probe.lanId) === String(expectedLanId)) {
                                return commitRediscovered(probe);
                            }
                        } catch {
                            /* probar siguiente IP candidata */
                        }
                    }
                    return null;
                }

                // Compatibilidad con cajas emparejadas antes de persistir lanId:
                // solo migramos si el servidor descubierto valida el token de sesión del equipo.
                for (const entry of found) {
                    for (const norm of extractCandidates(entry)) {
                        try {
                            const probe = await probeLanServer(norm, fetchImpl, { timeoutMs: 4000 });
                            if (await verifySessionOwnership(probe.baseUrl, cachedSession)) {
                                return commitRediscovered(probe);
                            }
                        } catch {
                            /* probar siguiente IP candidata */
                        }
                    }
                }
                return null;
            } catch {
                return null;
            } finally {
                rediscoveringPromise = null;
            }
        })();
        return rediscoveringPromise;
    }

    function emitSessionExpired(path) {
        if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pdn_lan_session_expired', { detail: { path } }));
        }
    }

    async function requestJson(path, { method = 'POST', body = undefined, useAuth = true, timeoutMs = requestTimeoutMs } = {}) {
        const root = resolveUrl();
        if (!root) {
            return { ok: false, status: 0, data: null, error: { message: 'Failed to fetch: servidor LAN no configurado', status: 0 } };
        }
        const session = useAuth ? store.read() : null;
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (session?.token) headers.Authorization = `Bearer ${session.token}`;
        const localSecret = localAdminSecret
            || (typeof globalThis !== 'undefined' ? globalThis.__PDN_LAN_LOCAL_SECRET__ : null);
        if (localSecret && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(root)) {
            headers['X-PDN-Local-Secret'] = localSecret;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetchImpl(`${root}${path}`, {
                method,
                headers,
                body: body !== undefined ? JSON.stringify(body) : undefined,
                signal: controller.signal,
            });
            const json = await res.json().catch(() => ({}));
            consecutiveNetFailures = 0;
            if (path === '/lan/health' && json?.lanId && persistSession) {
                setLanServerId(json.lanId);
            }
            if (!res.ok) {
                if (res.status === 401) emitSessionExpired(path);
                return {
                    ok: false,
                    status: res.status,
                    data: null,
                    error: { message: json?.error || `HTTP ${res.status}`, status: res.status, code: json?.code || null },
                };
            }
            return { ok: true, status: res.status, data: json, error: null };
        } catch (err) {
            const isTimeout = err?.name === 'AbortError' || controller.signal.aborted;
            consecutiveNetFailures += 1;
            if (consecutiveNetFailures >= rediscoverThreshold) {
                await tryRediscoverLanServer();
            }
            return {
                ok: false,
                status: 0,
                data: null,
                error: {
                    message: isTimeout
                        ? 'Failed to fetch: timeout del servidor LAN'
                        : `Failed to fetch: ${err?.message || 'sin conexión LAN'}`,
                    status: 0,
                },
            };
        } finally {
            clearTimeout(timer);
        }
    }

    function notifyAllChannels(status) {
        for (const ch of activeChannels) {
            ch._notifyStatus(status);
        }
    }

    function dispatchDbEvent(ev) {
        for (const ch of activeChannels) {
            ch._dispatch(ev);
        }
    }

    function stopStream() {
        if (streamAbort) {
            streamAbortReason = 'stop';
            streamAbort.abort();
            streamAbort = null;
        }
        streamRunning = false;
        streamConnected = false;
    }

    async function ensureStream() {
        if (streamRunning || !activeChannels.size) return;
        const root = resolveUrl();
        const session = store.read();
        if (!root || !session?.token) {
            queueMicrotask(() => notifyAllChannels('CHANNEL_ERROR'));
            return;
        }
        streamRunning = true;
        streamConnected = false;
        streamAbortReason = null;
        const controller = new AbortController();
        streamAbort = controller;
        let timedOut = false;
        let idleTimer = null;

        const resetWatchdog = () => {
            lastStreamActivityAt = Date.now();
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
                timedOut = true;
                streamAbortReason = 'timeout';
                controller.abort();
            }, sseIdleTimeoutMs);
        };
        resetWatchdog();

        try {
            const res = await fetchImpl(`${root}/lan/events`, {
                method: 'GET',
                cache: 'no-store',
                headers: { Authorization: `Bearer ${session.token}` },
                signal: controller.signal,
            });
            if (res.status === 401) {
                emitSessionExpired('/lan/events');
            }
            if (!res.ok || !res.body) {
                throw new Error(`HTTP ${res.status}`);
            }
            resetWatchdog();
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                resetWatchdog(); // cualquier chunk (incluyendo : keepalive) renueva el watchdog
                buffer += decoder.decode(value, { stream: true });
                let idx;
                while ((idx = buffer.indexOf('\n\n')) !== -1) {
                    const block = buffer.slice(0, idx);
                    buffer = buffer.slice(idx + 2);
                    const lines = block.split('\n');
                    let eventName = 'message';
                    const dataLines = [];
                    for (const rawLine of lines) {
                        const line = rawLine.replace(/\r$/, '');
                        if (!line || line.startsWith(':')) continue;
                        if (line.startsWith('event:')) eventName = line.slice(6).trim();
                        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
                    }
                    if (!dataLines.length) continue;
                    const payloadStr = dataLines.join('\n');
                    if (eventName === 'connected') {
                        streamConnected = true;
                        notifyAllChannels('SUBSCRIBED');
                    } else if (eventName === 'db_change') {
                        try {
                            dispatchDbEvent(JSON.parse(payloadStr));
                        } catch {
                            /* ignorar evento mal formado */
                        }
                    }
                }
            }
            const reason = streamAbortReason;
            if (!controller.signal.aborted || timedOut || reason === 'rediscover') {
                if (streamAbort === controller) {
                    streamAbort = null;
                    streamRunning = false;
                    streamConnected = false;
                }
                notifyAllChannels((timedOut || reason === 'rediscover') ? 'CHANNEL_ERROR' : 'CLOSED');
            }
        } catch {
            const reason = streamAbortReason;
            if (!controller.signal.aborted || timedOut || reason === 'rediscover') {
                if (streamAbort === controller) {
                    streamAbort = null;
                    streamRunning = false;
                    streamConnected = false;
                }
                notifyAllChannels('CHANNEL_ERROR');
            }
        } finally {
            clearTimeout(idleTimer);
            idleTimer = null;
            if (streamAbort === controller) {
                streamAbort = null;
                streamRunning = false;
                streamConnected = false;
            }
        }
    }

    const client = {
        auth: {
            async getSession() {
                const cached = store.read();
                if (!cached?.token || !cached?.user?.id) {
                    return { data: { session: null }, error: null };
                }
                // Verificación best-effort: si la red LAN está caída momentáneamente,
                // devolvemos la sesión en caché para no romper el arranque offline.
                const res = await requestJson('/lan/auth/session', { method: 'GET' });
                if (res.ok && res.data) {
                    if (!res.data.session) {
                        store.write(null);
                        return { data: { session: null }, error: null };
                    }
                    store.write(res.data.session);
                    return { data: { session: { user: res.data.session.user } }, error: null };
                }
                return { data: { session: { user: cached.user } }, error: null };
            },

            async signInAnonymously() {
                const res = await requestJson('/lan/auth/device', { method: 'POST', body: {}, useAuth: false });
                if (!res.ok) return { data: {}, error: res.error };
                store.write({ token: res.data.token, user: res.data.user });
                return { data: { user: res.data.user, session: { user: res.data.user } }, error: null };
            },

            async signUp({ email, password }) {
                const res = await requestJson('/lan/auth/owner/signup', {
                    method: 'POST',
                    body: { email, password },
                    useAuth: false,
                });
                if (!res.ok) return { data: {}, error: res.error };
                store.write({ token: res.data.token, user: res.data.user });
                return { data: { user: res.data.user, session: { user: res.data.user } }, error: null };
            },

            async signInWithPassword({ email, password }) {
                const res = await requestJson('/lan/auth/owner/signin', {
                    method: 'POST',
                    body: { email, password },
                    useAuth: false,
                });
                if (!res.ok) return { data: {}, error: res.error };
                store.write({ token: res.data.token, user: res.data.user });
                return { data: { user: res.data.user, session: { user: res.data.user } }, error: null };
            },

            async updateUser({ password }) {
                const res = await requestJson('/lan/auth/owner/password', {
                    method: 'POST',
                    body: { password },
                });
                if (!res.ok) return { data: {}, error: res.error };
                const cached = store.read();
                return { data: { user: cached?.user || { email: res.data.email } }, error: null };
            },

            async signOut() {
                stopStream();
                await requestJson('/lan/auth/owner/signout', { method: 'POST', body: {} });
                store.write(null);
                return { error: null };
            },
        },

        from(table) {
            return new LanQueryBuilder(client, table);
        },

        async _query(spec) {
            const res = await requestJson('/lan/query', { method: 'POST', body: spec });
            if (!res.ok) return { data: null, error: res.error };
            return { data: res.data?.data ?? null, error: res.data?.error ?? null };
        },

        async rpc(fn, args = {}) {
            const res = await requestJson(`/lan/rpc/${encodeURIComponent(fn)}`, {
                method: 'POST',
                body: args || {},
            });
            if (!res.ok) return { data: null, error: res.error };
            return { data: res.data?.data ?? null, error: res.data?.error ?? null };
        },

        channel(name) {
            const listeners = [];
            let statusCb = null;
            let unsubscribed = false;
            const ch = {
                name,
                on(type, opts, cb) {
                    if (type === 'postgres_changes' && typeof cb === 'function') {
                        listeners.push({ opts: opts || {}, cb });
                    }
                    return ch;
                },
                subscribe(cb) {
                    statusCb = typeof cb === 'function' ? cb : null;
                    unsubscribed = false;
                    activeChannels.add(ch);
                    if (streamConnected) {
                        queueMicrotask(() => {
                            if (!unsubscribed) statusCb?.('SUBSCRIBED');
                        });
                    } else {
                        ensureStream();
                    }
                    return ch;
                },
                _notifyStatus(status) {
                    if (!unsubscribed) statusCb?.(status);
                },
                _dispatch(ev) {
                    if (unsubscribed || !ev) return;
                    for (const { opts, cb } of listeners) {
                        if (opts.table && opts.table !== ev.table) continue;
                        if (opts.filter && !matchesFilter(opts.filter, ev.new)) continue;
                        cb({
                            eventType: 'UPDATE',
                            schema: 'public',
                            table: ev.table,
                            new: ev.new,
                            old: {},
                        });
                    }
                },
                _dispose() {
                    unsubscribed = true;
                    activeChannels.delete(ch);
                    if (!activeChannels.size) stopStream();
                },
            };
            return ch;
        },

        async removeChannel(ch) {
            ch?._dispose?.();
        },

        lan: {
            getBaseUrl: resolveUrl,
            getToken: () => store.read()?.token || null,
            async health() {
                try {
                    const info = await probeLanServer(resolveUrl(), fetchImpl, { timeoutMs: requestTimeoutMs });
                    consecutiveNetFailures = 0;
                    if (info?.lanId && persistSession) setLanServerId(info.lanId);
                    return info;
                } catch (err) {
                    consecutiveNetFailures += 1;
                    if (consecutiveNetFailures >= rediscoverThreshold) {
                        await tryRediscoverLanServer();
                    }
                    throw err;
                }
            },
            async generatePairingCode(accountId = null) {
                const res = await requestJson('/lan/pairing/code', { method: 'POST', body: { accountId } });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo crear el código');
                return res.data;
            },
            async claimPairingCode(code) {
                const res = await requestJson('/lan/pairing/claim', { method: 'POST', body: { code }, useAuth: false });
                if (!res.ok) throw new Error(res.error?.message || 'Código inválido');
                store.write({ token: res.data.token, user: res.data.user });
                return res.data;
            },
            async bootstrapLocalOwner() {
                const res = await requestJson('/lan/auth/local-owner', { method: 'POST', body: {}, useAuth: false });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo iniciar la configuración local.');
                store.write({ token: res.data.token, user: res.data.user });
                return res.data;
            },
            async ownerPinSignIn(pin) {
                const res = await requestJson('/lan/auth/owner-pin', { method: 'POST', body: { pin }, useAuth: false });
                if (!res.ok) throw new Error(res.error?.message || 'PIN incorrecto.');
                store.write({ token: res.data.token, user: res.data.user });
                return res.data;
            },
            async resetLocalOwnerPin(pin, masterKey) {
                const res = await requestJson('/lan/auth/local-reset-pin', {
                    method: 'POST',
                    body: { pin, masterKey },
                    useAuth: false,
                });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo restablecer el PIN.');
                store.write({ token: res.data.token, user: res.data.user });
                return res.data;
            },
            async loginWithMasterKey({ masterKey, newPin = null, persistOwnerToken = false } = {}) {
                const res = await requestJson('/lan/auth/master-key-login', {
                    method: 'POST',
                    body: { masterKey, newPin },
                    useAuth: true,
                });
                if (!res.ok) throw new Error(res.error?.message || 'Clave Maestra incorrecta.');
                if (persistOwnerToken && res.data?.token && res.data?.user) {
                    store.write({ token: res.data.token, user: res.data.user });
                }
                return res.data;
            },
            async getMasterKeyStatus() {
                const res = await requestJson('/lan/auth/master-key-status', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo consultar la Clave Maestra.');
                return res.data;
            },
            async setMasterKey({ newMasterKey, currentMasterKey = null, memberSessionToken = null } = {}) {
                const res = await requestJson('/lan/auth/master-key', {
                    method: 'POST',
                    body: { newMasterKey, currentMasterKey, memberSessionToken },
                });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo guardar la Clave Maestra.');
                return res.data;
            },
            async rebindDevice({ deviceId, deviceUserId }) {
                const res = await requestJson('/lan/devices/rebind', {
                    method: 'POST',
                    body: { deviceId, deviceUserId },
                });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo reconectar este equipo.');
                return res.data?.device ?? null;
            },
            async getLiveDevices() {
                const res = await requestJson('/lan/devices/live', { method: 'GET', timeoutMs: 5000 });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo consultar el estado en vivo de las cajas.');
                return res.data;
            },
            async uploadImage(dataUri, id) {
                const res = await requestJson('/lan/images', { method: 'POST', body: { dataUri, id } });
                if (!res.ok || !res.data?.path) return null;
                return `${resolveUrl()}${res.data.path}`;
            },
            async exportSnapshot() {
                const res = await requestJson('/lan/backup/snapshot', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo exportar el respaldo');
                return res.data;
            },
            async restoreSnapshot(snapshot) {
                const res = await requestJson('/lan/backup/restore', { method: 'POST', body: snapshot });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo restaurar el respaldo');
                return res.data;
            },
            async fetchOfflinePassport() {
                const res = await requestJson('/lan/device/offline-passport', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo obtener el pasaporte offline');
                return res.data;
            },
            async applyLicense(licenseToken) {
                const res = await requestJson('/lan/license/apply', { method: 'POST', body: { licenseToken } });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo activar la licencia');
                return res.data;
            },
            async checkLicenseNow() {
                const res = await requestJson('/lan/license/check', { method: 'POST' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo comprobar la licencia');
                return res.data;
            },
            async getPromoStatus() {
                const res = await requestJson('/lan/promo/status', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo consultar el estado promocional');
                return res.data;
            },
            async redeemPromoCode(promoCode) {
                const res = await requestJson('/lan/promo/redeem', { method: 'POST', body: { promoCode } });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo canjear el código promocional');
                return res.data;
            },
            async getDailyCloudBackupStatus() {
                const res = await requestJson('/lan/daily-backup/status', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo consultar la copia diaria en la nube');
                return res.data?.status || null;
            },
            async runDailyCloudBackupNow() {
                const res = await requestJson('/lan/daily-backup/run', { method: 'POST', body: {} });
                if (!res.ok) throw new Error(res.error?.message || res.data?.error || 'No se pudo subir la copia ahora');
                return res.data;
            },
            async getBridgeStatus() {
                const res = await requestJson('/lan/bridge/status', { method: 'GET' });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo consultar el puente');
                return res.data;
            },
            async setupBridge(opts) {
                const res = await requestJson('/lan/bridge/setup', { method: 'POST', body: opts });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo activar el puente');
                return res.data;
            },
            async disableBridge() {
                const res = await requestJson('/lan/bridge/disable', { method: 'POST', body: {} });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo apagar el puente');
                return res.data;
            },
            async syncBridgeNow() {
                const res = await requestJson('/lan/bridge/sync', { method: 'POST', body: {} });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo sincronizar ahora');
                return res.data;
            },
            async listPrinters() {
                const res = await requestJson('/lan/printers', { method: 'GET', timeoutMs: 5000 });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudieron consultar las impresoras LAN');
                return res.data;
            },
            async printTicketHtml({ html, deviceName = '', paperWidth = '58' } = {}) {
                const res = await requestJson('/lan/print', {
                    method: 'POST',
                    body: { html, deviceName, paperWidth },
                    timeoutMs: 18_000,
                });
                if (!res.ok) throw new Error(res.error?.message || 'No se pudo imprimir en la Caja Principal');
                return res.data;
            },
        },
    };

    const resumeStreamOnWake = () => {
        if (!activeChannels.size) return;
        const stale = !streamConnected || (Date.now() - lastStreamActivityAt) > 12_000;
        if (!stale) return;
        if (streamAbort) {
            streamAbortReason = 'rediscover';
            streamAbort.abort();
        } else {
            ensureStream();
        }
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('online', resumeStreamOnWake);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') resumeStreamOnWake();
        });
    }

    return client;
}
