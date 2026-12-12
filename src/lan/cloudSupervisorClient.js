/**
 * Cliente remoto de Modo Supervisor por Internet (Android, iOS y Windows fuera del local).
 *
 * Lee los resúmenes subidos por la Caja Principal (`lan_supervisor_get_snapshot`) y envía
 * cambios mediante `lan_supervisor_enqueue`. Expone la misma interfaz `loaders` de
 * `NubeOwnerDashboard` para reutilizar 100% la interfaz.
 */
import { safeUuid } from '../utils/safeUuid';
import { round2, round4 } from '../utils/dinero';
import { RATE_KEY, unwrapRateRecord, wrapRateRecord } from '../nube/rateSync';
import {
    normalizeClosureRecords,
    normalizeSupplierOverview,
    normalizeSupervisorImage,
    extractCategoriesList,
} from '../nube/ownerDashboard';

export const CLOUD_SUPERVISOR_SESSION_KEY = 'pdn_lan_cloud_supervisor_v1';
export const CLOUD_SUPERVISOR_LAST_CODE_KEY = 'pdn_lan_cloud_last_code_v1';
export const DEFAULT_CLOUD_SUPERVISOR_WEB_URL = 'https://preciosaldia-lan-supervisor.preciosaldiaoficial.workers.dev';

const OPTIMISTIC_TTL_MS = 120_000;
const CONFIRMATION_TTL_MS = 8_000;

function extractAffectedProductIds(action, payload = {}) {
    if (action === 'save_product' || action === 'delete_product') {
        return payload?.id ? [String(payload.id)] : [];
    }
    if (action === 'adjust_stock' && Array.isArray(payload?.movements)) {
        return [...new Set(payload.movements.map((m) => m?.product_id).filter(Boolean).map(String))];
    }
    return [];
}

/** Aplica mutaciones pendientes optimistas sobre el snapshot sin mutar el objeto recibido. */
export function applyOptimisticOverlay(snapshot = {}, pendingOps = []) {
    if (!Array.isArray(pendingOps) || pendingOps.length === 0) return snapshot || {};
    const base = snapshot && typeof snapshot === 'object' ? snapshot : {};
    let next = { ...base };

    for (const op of pendingOps) {
        const action = op?.action;
        const payload = op?.payload || {};

        if (action === 'save_product' && payload.id) {
            const prods = Array.isArray(next.products) ? [...next.products] : [];
            const idx = prods.findIndex((p) => p?.id === payload.id);
            if (idx >= 0) {
                prods[idx] = {
                    ...prods[idx],
                    data: { ...(prods[idx]?.data || {}), ...(payload.data || {}) },
                };
            } else {
                prods.push({ id: payload.id, data: payload.data || {}, version: null });
            }
            next = { ...next, products: prods };

            const initStock = Number(payload.initialStock);
            if (idx < 0 && Number.isFinite(initStock) && initStock > 0) {
                const levels = Array.isArray(next.stockLevels) ? [...next.stockLevels] : [];
                const targetSede = payload.sedeId || next.sedes?.[0]?.id || 'default';
                levels.push({ product_id: payload.id, sede_id: targetSede, qty: initStock });
                next = { ...next, stockLevels: levels };
            }
        } else if (action === 'delete_product' && payload.id) {
            const prods = (Array.isArray(next.products) ? next.products : []).filter((p) => p?.id !== payload.id);
            next = { ...next, products: prods };
        } else if (action === 'adjust_stock' && Array.isArray(payload.movements)) {
            const levels = Array.isArray(next.stockLevels) ? next.stockLevels.map((l) => ({ ...l })) : [];
            const defaultSede = payload.sedeId || next.sedes?.[0]?.id || 'default';
            for (const mv of payload.movements) {
                if (!mv?.product_id) continue;
                const mvQty = Number(mv.qty) || 0;
                const idx = levels.findIndex((l) => (
                    l.product_id === mv.product_id
                    && (payload.sedeId ? l.sede_id === payload.sedeId : (l.sede_id === defaultSede || true))
                ));
                if (idx >= 0) {
                    const prevQty = Number(levels[idx].qty) || 0;
                    levels[idx].qty = payload.reason === 'CONTEO' ? mvQty : round4(prevQty + mvQty);
                } else {
                    levels.push({
                        product_id: mv.product_id,
                        sede_id: defaultSede,
                        qty: payload.reason === 'CONTEO' ? mvQty : round4(mvQty),
                    });
                }
            }
            next = { ...next, stockLevels: levels };
        } else if (action === 'update_rate' && payload.data) {
            next = {
                ...next,
                rateRecord: { ...(next.rateRecord || {}), data: payload.data },
            };
        } else if (action === 'void_sale' && payload.saleId) {
            const sales = (Array.isArray(next.sales) ? next.sales : []).map((s) => (
                s?.id === payload.saleId
                    ? { ...s, status: 'anulada', void_reason: payload.reason || s.void_reason }
                    : s
            ));
            next = { ...next, sales };
        } else if (action === 'customer_payment' && Array.isArray(payload.movements)) {
            const balances = Array.isArray(next.customerBalances)
                ? next.customerBalances.map((b) => ({ ...b }))
                : [];
            for (const mv of payload.movements) {
                if (!mv?.customer_id) continue;
                const delta = (mv.direction === 'DEBIT' ? -1 : 1) * (Number(mv.amount_usd) || 0);
                const idx = balances.findIndex((b) => b.customer_id === mv.customer_id);
                if (idx >= 0) {
                    balances[idx].balance_usd = round2((Number(balances[idx].balance_usd) || 0) + delta);
                } else {
                    balances.push({ customer_id: mv.customer_id, balance_usd: round2(delta) });
                }
            }
            next = { ...next, customerBalances: balances };
        } else if (action === 'resolve_discrepancy' && payload.discrepancyId) {
            const discrepancies = (Array.isArray(next.discrepancies) ? next.discrepancies : [])
                .filter((d) => d?.id !== payload.discrepancyId);
            next = { ...next, discrepancies };
        } else if (action === 'review_inventory_count' && payload.countId) {
            const nextStatus = payload.decision === 'approve' ? 'approved' : 'rejected';
            const nowIso = new Date().toISOString();
            const counts = (Array.isArray(next.inventoryCounts) ? next.inventoryCounts : []).map((c) => {
                if (c?.id === payload.countId) {
                    return {
                        ...c,
                        status: nextStatus,
                        reviewedAt: nowIso,
                        reviewNote: String(payload.reviewNote || '').trim(),
                    };
                }
                if (c?.status === 'assigned' && c?.lastCountId === payload.countId) {
                    return { ...c, lastCountStatus: nextStatus };
                }
                return c;
            });
            next = { ...next, inventoryCounts: counts };
        }
    }

    return next;
}

export function readLastCloudSupervisorCode() {
    try {
        return String(globalThis.localStorage?.getItem(CLOUD_SUPERVISOR_LAST_CODE_KEY) || '').trim().toUpperCase();
    } catch {
        return '';
    }
}

export function saveLastCloudSupervisorCode(code) {
    try {
        const clean = String(code || '').trim().toUpperCase();
        if (clean) globalThis.localStorage?.setItem(CLOUD_SUPERVISOR_LAST_CODE_KEY, clean);
        else globalThis.localStorage?.removeItem(CLOUD_SUPERVISOR_LAST_CODE_KEY);
    } catch {
        /* sin almacenamiento */
    }
}

export function getLanCloudBridgeConfig(env = import.meta.env) {
    const url = String(env?.VITE_LAN_CLOUD_URL || env?.VITE_SUPABASE_CLOUD_URL || '').trim().replace(/\/+$/, '');
    const key = String(env?.VITE_LAN_CLOUD_KEY || env?.VITE_SUPABASE_CLOUD_ANON_KEY || '').trim();
    const webUrl = String(env?.VITE_LAN_SUPERVISOR_WEB_URL || DEFAULT_CLOUD_SUPERVISOR_WEB_URL || '').trim().replace(/\/+$/, '');
    return { url, key, webUrl, available: Boolean(url && key && !url.includes('.invalid')) };
}

export function buildCloudSupervisorUrl(webUrl, supervisorCode = '', { install = false } = {}) {
    const cleanBase = String(webUrl || '').trim().replace(/\/+$/, '');
    if (!cleanBase) return '';
    const cleanCode = String(supervisorCode || '').trim().toUpperCase();
    const params = ['supervisor=cloud'];
    if (cleanCode) params.push(`code=${encodeURIComponent(cleanCode)}`);
    if (install) params.push('install=1');
    return `${cleanBase}/?${params.join('&')}`;
}

export function isPublicCloudWebHost(loc = typeof window !== 'undefined' ? window.location : null) {
    if (!loc || loc.protocol !== 'https:') return false;
    const h = String(loc.hostname || '').toLowerCase();
    if (!h) return false;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.local')) {
        return false;
    }
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return false;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return false;
    const m172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (m172) {
        const oct = Number(m172[1]);
        if (oct >= 16 && oct <= 31) return false;
    }
    return true;
}

export function readCloudSupervisorSession() {
    try {
        const raw = globalThis.localStorage?.getItem(CLOUD_SUPERVISOR_SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.token || !parsed?.accountId) return null;
        if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
            globalThis.localStorage?.removeItem(CLOUD_SUPERVISOR_SESSION_KEY);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function saveCloudSupervisorSession(session) {
    try {
        if (session) globalThis.localStorage?.setItem(CLOUD_SUPERVISOR_SESSION_KEY, JSON.stringify(session));
        else globalThis.localStorage?.removeItem(CLOUD_SUPERVISOR_SESSION_KEY);
    } catch {
        /* sin almacenamiento */
    }
}

export async function callCloudSupervisorRpc(url, key, fn, args = {}, fetchImpl = globalThis.fetch) {
    const cleanUrl = String(url || '').replace(/\/+$/, '');
    if (!cleanUrl || !key) throw new Error('El puente en la nube no está configurado.');
    const res = await fetchImpl(`${cleanUrl}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(args),
    });
    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = null;
    }
    if (!res.ok) {
        throw new Error(data?.message || data?.error || 'No se pudo conectar con el puente de supervisor.');
    }
    return data;
}

export function createCloudSupervisorClient({
    url,
    key,
    sessionToken = null,
    fetchImpl = globalThis.fetch,
    rpcCaller = null,
    snapshotCacheTtlMs = 0,
} = {}) {
    let token = sessionToken || readCloudSupervisorSession()?.token || null;
    let latestState = null;
    let lastRawSnapshot = null;
    let supportsIfChanged = true;
    let lastFetchedAt = 0;
    let inFlightRefresh = null;
    let pendingOptimistic = [];
    let recentlyConfirmed = [];
    let lastRollbackError = null;
    let lastOutcome = null;

    const invoke = (fn, args) => {
        if (typeof rpcCaller === 'function') return rpcCaller(fn, args);
        return callCloudSupervisorRpc(url, key, fn, args, fetchImpl);
    };

    const pruneRecentlyConfirmed = (now = Date.now()) => {
        recentlyConfirmed = recentlyConfirmed.filter((item) => (now - item.at) <= CONFIRMATION_TTL_MS);
    };

    async function refreshSnapshot() {
        if (!token) throw new Error('Sesión de supervisor remoto requerida.');
        if (inFlightRefresh) return inFlightRefresh;
        inFlightRefresh = (async () => {
            let rows;
            if (supportsIfChanged && latestState?.pushedAt && lastRawSnapshot) {
                try {
                    rows = await invoke('lan_supervisor_get_snapshot_if_changed', {
                        p_session: token,
                        p_since: latestState.pushedAt,
                    });
                    const probe = Array.isArray(rows) ? rows[0] : rows;
                    if (!probe) {
                        supportsIfChanged = false;
                        rows = await invoke('lan_supervisor_get_snapshot', { p_session: token });
                    }
                } catch (err) {
                    const msg = String(err?.message || '').toLowerCase();
                    const missingRpc = msg.includes('could not find')
                        || msg.includes('does not exist')
                        || msg.includes('404')
                        || msg.includes('lan_supervisor_get_snapshot_if_changed');
                    if (!missingRpc) throw err;
                    supportsIfChanged = false;
                    rows = await invoke('lan_supervisor_get_snapshot', { p_session: token });
                }
            } else {
                rows = await invoke('lan_supervisor_get_snapshot', { p_session: token });
            }
            const row = Array.isArray(rows) ? rows[0] : rows;
            if (!row) throw new Error('No se encontró información del negocio en la nube.');
            const recentCommands = Array.isArray(row.recent_commands) ? row.recent_commands : [];
            const cmdMap = new Map(recentCommands.map((c) => [c.id, c]));
            const now = Date.now();
            pruneRecentlyConfirmed(now);
            const remaining = [];
            for (const op of pendingOptimistic) {
                if (now - op.createdAt > OPTIMISTIC_TTL_MS) continue;
                const matched = cmdMap.get(op.commandId);
                if (matched?.status === 'error' || matched?.status === 'failed') {
                    const errMsg = matched.error || 'No se pudo aplicar el cambio en la Caja Principal.';
                    lastRollbackError = errMsg;
                    lastOutcome = { id: op.commandId, status: 'failed', message: errMsg };
                    for (const pid of (op.productIds || [])) {
                        recentlyConfirmed.push({
                            commandId: op.commandId,
                            productId: pid,
                            status: 'failed',
                            error: errMsg,
                            at: now,
                        });
                    }
                    continue;
                }
                const snapshotAdvanced = op.baselinePushedAt
                    ? Boolean(row.pushed_at && row.pushed_at !== op.baselinePushedAt)
                    : false;
                if ((matched?.status === 'done' || matched?.status === 'applied') && snapshotAdvanced) {
                    lastOutcome = {
                        id: op.commandId,
                        status: 'applied',
                        message: 'Confirmado: el cambio ya se aplicó en la Caja Principal.',
                    };
                    for (const pid of (op.productIds || [])) {
                        recentlyConfirmed.push({
                            commandId: op.commandId,
                            productId: pid,
                            status: 'applied',
                            error: null,
                            at: now,
                        });
                    }
                    continue;
                }
                remaining.push(op);
            }
            pendingOptimistic = remaining;

            const rawSnapshot = row.not_modified && lastRawSnapshot
                ? lastRawSnapshot
                : (row.snapshot || {});
            lastRawSnapshot = rawSnapshot;

            latestState = {
                accountId: row.account_id,
                accountName: row.account_name,
                pushedAt: row.pushed_at,
                snapshot: applyOptimisticOverlay(rawSnapshot, pendingOptimistic),
                recentCommands,
            };
            lastFetchedAt = Date.now();
            return latestState;
        })();
        try {
            return await inFlightRefresh;
        } finally {
            inFlightRefresh = null;
        }
    }

    async function ensureSnapshot({ force = false } = {}) {
        if (!force && latestState && (Date.now() - lastFetchedAt) < snapshotCacheTtlMs) {
            return latestState;
        }
        return refreshSnapshot();
    }

    async function login(supervisorCode, pin) {
        const rows = await invoke('lan_supervisor_login', {
            p_supervisor_code: String(supervisorCode || '').trim().toUpperCase(),
            p_pin: String(pin || '').trim(),
        });
        const row = Array.isArray(rows) ? rows[0] : rows;
        if (!row?.session_token) throw new Error('Código de negocio o PIN incorrecto.');
        token = row.session_token;
        const sess = {
            token: row.session_token,
            accountId: row.account_id,
            accountName: row.account_name,
            supervisorCode: String(supervisorCode || '').trim().toUpperCase(),
            expiresAt: row.expires_at,
            url,
        };
        saveCloudSupervisorSession(sess);
        return sess;
    }

    async function logout() {
        const activeToken = token;
        token = null;
        latestState = null;
        lastFetchedAt = 0;
        pendingOptimistic = [];
        recentlyConfirmed = [];
        lastRollbackError = null;
        lastOutcome = null;
        saveCloudSupervisorSession(null);
        if (activeToken) {
            await invoke('lan_supervisor_logout', { p_session: activeToken }).catch(() => {});
        }
    }

    async function enqueue(action, payload) {
        if (!token) throw new Error('Sesión de supervisor remoto vencida.');
        const commandId = safeUuid();
        const productIds = extractAffectedProductIds(action, payload);
        const rows = await invoke('lan_supervisor_enqueue', {
            p_session: token,
            p_id: commandId,
            p_action: action,
            p_payload: payload,
        });
        lastOutcome = null;
        pendingOptimistic = [
            ...pendingOptimistic,
            {
                commandId,
                action,
                payload,
                productIds,
                createdAt: Date.now(),
                baselinePushedAt: latestState?.pushedAt || null,
            },
        ];
        if (latestState?.snapshot) {
            latestState = {
                ...latestState,
                snapshot: applyOptimisticOverlay(latestState.snapshot, [{ commandId, action, payload }]),
            };
        }
        lastFetchedAt = 0;
        return Array.isArray(rows) ? rows[0] : rows;
    }

    const loaders = {
        async loadDaySummary(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            return st.snapshot?.daySummary || [];
        },
        async loadRecentSales(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            return st.snapshot?.sales || [];
        },
        async loadStock(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const levels = st.snapshot?.stockLevels || [];
            const sedes = st.snapshot?.sedes || [];
            const prods = st.snapshot?.products || [];
            const names = Object.fromEntries(prods.map((p) => [p.id, p.data?.name || p.id]));
            const sedeName = Object.fromEntries(sedes.map((s) => [s.id, s.name]));
            const byProduct = new Map();
            for (const l of levels) {
                if (!Object.prototype.hasOwnProperty.call(names, l.product_id)) continue;
                if (!byProduct.has(l.product_id)) {
                    const pname = names[l.product_id] || l.product_id;
                    byProduct.set(l.product_id, {
                        productId: l.product_id,
                        name: pname,
                        searchText: String(pname).toLowerCase(),
                        total: 0,
                        sedes: {},
                    });
                }
                const entry = byProduct.get(l.product_id);
                entry.sedes[sedeName[l.sede_id] || l.sede_id] = Number(l.qty) || 0;
                entry.total += Number(l.qty) || 0;
            }
            return {
                products: [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name)),
                sedes: sedes.map((s) => s.name),
            };
        },
        async loadCustomers(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const custs = st.snapshot?.customers || [];
            const balances = st.snapshot?.customerBalances || [];
            const balanceMap = new Map(balances.map((b) => [b.customer_id, Number(b.balance_usd) || 0]));
            return custs.map((c) => {
                const name = c.data?.name || c.id;
                const phone = c.data?.phone || '';
                return {
                    id: c.id,
                    name,
                    phone,
                    searchText: `${name} ${phone}`.toLowerCase(),
                    balance: balanceMap.get(c.id) ?? 0,
                };
            }).sort((a, b) => a.balance - b.balance || a.name.localeCompare(b.name));
        },
        async loadSupervisorProducts(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const prods = st.snapshot?.products || [];
            const levels = st.snapshot?.stockLevels || [];
            const sedes = st.snapshot?.sedes || [];
            const sedeMap = new Map(sedes.map((s) => [s.id, s.name]));
            const stockMap = new Map();
            for (const l of levels) {
                if (!stockMap.has(l.product_id)) stockMap.set(l.product_id, { total: 0, bySedeId: {}, bySedeName: {} });
                const entry = stockMap.get(l.product_id);
                const qty = Number(l.qty) || 0;
                entry.total += qty;
                entry.bySedeId[l.sede_id] = qty;
                entry.bySedeName[sedeMap.get(l.sede_id) || l.sede_id] = qty;
            }
            const products = prods.map((rec) => {
                const d = rec.data || {};
                const stockInfo = stockMap.get(rec.id) || { total: 0, bySedeId: {}, bySedeName: {} };
                const name = d.name || rec.id;
                const barcode = d.barcode || '';
                const category = d.category || 'otros';
                return {
                    id: rec.id,
                    name,
                    barcode,
                    priceUsd: Number(d.priceUsdt ?? d.priceUsd ?? 0) || 0,
                    costUsd: Number(d.costUsd ?? 0) || 0,
                    unit: d.unit || 'unidad',
                    category,
                    lowStockAlert: Number(d.lowStockAlert ?? d.minStock ?? 5),
                    unitsPerPackage: Number(d.unitsPerPackage) || 1,
                    image: normalizeSupervisorImage(d.image || d.imageUrl, { isCloud: true }),
                    version: rec.version,
                    raw: d,
                    searchText: `${name} ${barcode} ${category}`.toLowerCase(),
                    totalStock: stockInfo.total,
                    stockBySedeId: stockInfo.bySedeId,
                    stockBySedeName: stockInfo.bySedeName,
                };
            }).sort((a, b) => a.name.localeCompare(b.name));
            const rotationRows = Array.isArray(st.snapshot?.productRotation) ? st.snapshot.productRotation : [];
            const rotationByProductId = {};
            for (const r of rotationRows) {
                if (!r?.product_id) continue;
                rotationByProductId[String(r.product_id)] = {
                    sold30d: Number(r.sold_30d) || 0,
                    salesCount: Number(r.sales_count_30d) || 0,
                };
            }
            const categories = extractCategoriesList(st.snapshot?.categoriesRecord || null, products);
            return { products, sedes, categories, rotationByProductId };
        },
        async loadSupervisorClosures(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            return normalizeClosureRecords(st.snapshot?.closures || [], 40);
        },
        async loadSupervisorSuppliers(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            return normalizeSupplierOverview({
                supplierRecords: st.snapshot?.suppliers || [],
                balances: st.snapshot?.supplierBalances || [],
                purchaseRecords: st.snapshot?.purchases || [],
            });
        },
        async loadCurrentRate(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const rec = st.snapshot?.rateRecord || null;
            const d = unwrapRateRecord(rec?.data);
            return {
                rateMode: ['bcv', 'euro', 'usdt', 'manual'].includes(d.rateMode) ? d.rateMode : 'bcv',
                customRate: d.customRate ?? '',
                copEnabled: Boolean(d.copEnabled),
                autoCopEnabled: Boolean(d.autoCopEnabled),
                tasaCop: d.tasaCop ?? '',
                copPrimary: Boolean(d.copPrimary),
                version: rec?.version ?? null,
                updatedAt: rec?.updated_at ?? null,
                raw: d,
            };
        },
        async loadDiscrepancies(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const prods = Object.fromEntries((st.snapshot?.products || []).map((p) => [p.id, p.data?.name || p.id]));
            return (st.snapshot?.discrepancies || []).map((d) => ({ ...d, name: prods[d.product_id] || d.product_id }));
        },
        async saveSupervisorProduct(_client, _session, input) {
            const st = await ensureSnapshot();
            const existing = input.id ? (st.snapshot?.products || []).find((p) => p.id === input.id) : null;
            const productId = input.id || safeUuid();
            const numPrice = round4(Number(input.priceUsd));
            if (!String(input.name || '').trim()) throw new Error('Escribe el nombre del producto.');
            if (!Number.isFinite(numPrice) || numPrice < 0) throw new Error('Precio USD inválido.');
            const extra = input.fullPayload && typeof input.fullPayload === 'object' ? input.fullPayload : {};
            const hasExplicitImage = Object.prototype.hasOwnProperty.call(extra, 'image');
            const resolvedImagePath = hasExplicitImage
                ? (extra.image && !String(extra.image).startsWith('data:') ? (extra.image_path ?? existing?.data?.image_path ?? null) : null)
                : (existing?.data?.image_path ?? null);
            const nextData = {
                ...(existing?.data || {}),
                ...extra,
                id: productId,
                name: String(input.name).trim(),
                barcode: String(input.barcode ?? extra.barcode ?? '').trim(),
                priceUsdt: numPrice,
                priceUsd: numPrice,
                costUsd: round2(Number(input.costUsd) || 0),
                image_path: resolvedImagePath,
                unit: String(input.unit || extra.unit || existing?.data?.unit || 'unidad'),
                category: String(input.category || extra.category || existing?.data?.category || 'otros'),
                lowStockAlert: Math.max(0, Number(input.lowStockAlert ?? extra.lowStockAlert ?? existing?.data?.lowStockAlert ?? existing?.data?.minStock ?? 5) || 0),
                unitsPerPackage: Math.max(1, Number(input.unitsPerPackage ?? extra.unitsPerPackage ?? existing?.data?.unitsPerPackage ?? 1) || 1),
                updatedAt: new Date().toISOString(),
            };
            return enqueue('save_product', {
                id: productId,
                data: nextData,
                base_version: existing?.version ?? null,
                initialStock: !input.id ? Number(input.initialStock) || 0 : 0,
                initialMovementId: !input.id && Number(input.initialStock) > 0 ? safeUuid() : null,
                sedeId: input.sedeId || null,
            });
        },
        async deleteSupervisorProduct(_client, _session, product) {
            return enqueue('delete_product', {
                id: product.id,
                data: product.raw || { id: product.id },
                base_version: product.version ?? null,
            });
        },
        async adjustSupervisorStock(_client, _session, input) {
            const numQty = round4(Number(input.qty));
            if (!Number.isFinite(numQty)) throw new Error('Cantidad inválida.');
            return enqueue('adjust_stock', {
                reason: input.reason || 'AJUSTE',
                movements: [{
                    id: safeUuid(),
                    product_id: input.productId,
                    qty: numQty,
                    note: String(input.note || '').trim() || 'Ajuste desde Supervisor remoto',
                }],
                sedeId: input.sedeId || null,
            });
        },
        async adjustSupervisorStockBatch(_client, _session, input = {}) {
            const cleanReason = ['COMPRA', 'AJUSTE', 'CONTEO', 'INICIAL'].includes(input.reason) ? input.reason : 'AJUSTE';
            const cleanNote = String(input.note || '').trim() || `Lote desde Supervisor remoto (${cleanReason})`;
            const movements = (Array.isArray(input.items) ? input.items : [])
                .map((it) => {
                    const numQty = round4(Number(it?.qty));
                    if (!it?.productId || !Number.isFinite(numQty) || numQty === 0) return null;
                    return {
                        id: safeUuid(),
                        product_id: it.productId,
                        qty: numQty,
                        note: String(it.note || '').trim() || cleanNote,
                    };
                })
                .filter(Boolean);
            if (!movements.length) throw new Error('Agrega al menos un producto con cantidad válida.');
            return enqueue('adjust_stock', {
                reason: cleanReason,
                movements,
                sedeId: input.sedeId || null,
            });
        },
        async loadSupervisorControl(_client, opts = {}) {
            const st = await ensureSnapshot({ force: Boolean(opts?.force) });
            const prods = Object.fromEntries((st.snapshot?.products || []).map((p) => [p.id, p.data?.name || p.id]));
            const discrepancies = (st.snapshot?.discrepancies || []).map((d) => ({
                ...d,
                name: prods[d.product_id] || d.product_id,
            }));
            return {
                devices: st.snapshot?.devices || [],
                discrepancies,
                inventoryCounts: Array.isArray(st.snapshot?.inventoryCounts) ? st.snapshot.inventoryCounts : [],
                recentCommands: st.recentCommands || [],
                pushedAt: st.pushedAt || null,
            };
        },
        async updateSupervisorRate(_client, _session, draft) {
            const current = await loaders.loadCurrentRate();
            if (draft.rateMode === 'manual' && !(Number(draft.customRate) > 0)) {
                throw new Error('Ingresa una tasa manual mayor a 0.');
            }
            const nextData = {
                ...current.raw,
                id: RATE_KEY,
                rateMode: draft.rateMode,
                customRate: draft.rateMode === 'manual' ? String(draft.customRate).trim() : String(draft.customRate || current.customRate || ''),
                copEnabled: Boolean(draft.copEnabled),
                tasaCop: draft.copEnabled ? String(draft.tasaCop || current.tasaCop || '').trim() : String(current.tasaCop || ''),
                updatedAt: new Date().toISOString(),
            };
            return enqueue('update_rate', {
                data: wrapRateRecord(nextData),
                base_version: current.version ?? null,
            });
        },
        async voidSupervisorSale(_client, _session, { saleId, reason }) {
            if (!String(reason || '').trim()) throw new Error('Indica el motivo de la anulación.');
            return enqueue('void_sale', { saleId, reason: String(reason).trim() });
        },
        async recordSupervisorCustomerPayment(_client, _session, { customerId, amountUsd, note }) {
            const cleanAmount = round2(Number(amountUsd));
            if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) throw new Error('Monto inválido.');
            return enqueue('customer_payment', {
                movements: [{
                    id: safeUuid(),
                    customer_id: customerId,
                    type: 'ABONO_DEUDA',
                    direction: 'CREDIT',
                    amount_usd: cleanAmount,
                    reason: String(note || '').trim() || 'Abono desde Supervisor remoto',
                    device_at: new Date().toISOString(),
                }],
            });
        },
        async resolveSupervisorDiscrepancy(_client, _session, { discrepancyId, note }) {
            return enqueue('resolve_discrepancy', {
                discrepancyId,
                note: String(note || '').trim() || 'Revisado desde Supervisor remoto',
            });
        },
        async reviewSupervisorInventoryCount(_client, _session, { countId, decision, reviewNote }) {
            if (!countId) throw new Error('Conteo inválido.');
            return enqueue('review_inventory_count', {
                countId,
                decision: decision === 'approve' ? 'approve' : 'reject',
                reviewNote: String(reviewNote || '').trim(),
            });
        },
    };

    // Cliente ligero compatible con las comprobaciones `typeof client?.rpc === 'function'` de NubeOwnerDashboard
    const client = {
        isCloudSupervisor: true,
        consumeRollbackError() {
            const msg = lastRollbackError;
            lastRollbackError = null;
            return msg;
        },
        consumeOutcome() {
            const out = lastOutcome;
            lastOutcome = null;
            return out;
        },
        getSyncFeedback() {
            pruneRecentlyConfirmed();
            const productStates = {};
            for (const item of recentlyConfirmed) {
                if (!item.productId) continue;
                productStates[item.productId] = item.status === 'failed'
                    ? { key: 'failed', label: 'No se pudo aplicar', tone: 'error' }
                    : { key: 'applied', label: 'Aplicado en caja', tone: 'success' };
            }
            for (const op of pendingOptimistic) {
                for (const pid of (op.productIds || [])) {
                    productStates[pid] = {
                        key: 'pending',
                        label: 'Esperando a la caja',
                        tone: 'warning',
                    };
                }
            }
            return {
                pendingCount: pendingOptimistic.length,
                productStates,
                lastOutcome,
            };
        },
        async rpc() {
            return { data: null, error: null };
        },
    };

    return {
        client,
        loaders,
        login,
        logout,
        refreshSnapshot,
        enqueue,
        getSnapshotMeta: () => latestState,
    };
}
