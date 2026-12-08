/**
 * Servicio de lectura del Kardex por producto (solo lectura).
 *
 * Lee el libro inmutable `stock_movements` del servidor (LAN PGlite o Supabase)
 * bajo demanda — únicamente cuando el usuario abre el historial (baranda G12).
 * Si el equipo trabaja sin sincronización o sin conexión, arma un respaldo local
 * a partir de `bodega_sales_v1`.
 */
import { getDeviceClient } from '../nube/nubeSupabase';
import { isNubeSyncActive } from '../nube/localWriteHook';
import { storageService } from '../utils/storageService';
import { round3 } from '../utils/dinero';
import { calculateItemStockDeduction, isGranelProduct } from '../utils/granel';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const KARDEX_REASONS = {
    VENTA: {
        label: 'Venta',
        badgeClass: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200/70 dark:border-sky-800/60',
    },
    COMPRA: {
        label: 'Compra',
        badgeClass: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/60',
    },
    AJUSTE: {
        label: 'Ajuste',
        badgeClass: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/60',
    },
    CONTEO: {
        label: 'Conteo',
        badgeClass: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200/70 dark:border-indigo-800/60',
    },
    ANULACION: {
        label: 'Anulación',
        badgeClass: 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border-violet-200/70 dark:border-violet-800/60',
    },
    INICIAL: {
        label: 'Inicial',
        badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700',
    },
};

function normalizeQty(value, isGranel) {
    const n = Number(value) || 0;
    return isGranel ? round3(n) : Math.trunc(round3(n));
}

/**
 * Calcula `balanceAfter` y `balanceBefore` caminando hacia atrás desde `currentStock`.
 * Espera `movementsDesc` ordenado del más reciente al más antiguo.
 */
export function computeRunningBalances(movementsDesc, currentStock, isGranel = false) {
    let running = normalizeQty(currentStock, isGranel);
    return (Array.isArray(movementsDesc) ? movementsDesc : []).map((m) => {
        const delta = normalizeQty(m.qty, isGranel);
        const balanceAfter = running;
        const balanceBefore = normalizeQty(running - delta, isGranel);
        running = balanceBefore;
        return {
            ...m,
            qty: delta,
            balanceBefore,
            balanceAfter,
        };
    });
}

/**
 * Respaldo local (sin conexión o sin servidor LAN/Nube): extrae movimientos del
 * historial local `bodega_sales_v1`.
 */
export function buildLocalProductKardex(salesList, product) {
    if (!product) return [];
    const targetId = String(product.id ?? '');
    const isGranel = isGranelProduct(product);
    const raw = [];

    for (const sale of (Array.isArray(salesList) ? salesList : [])) {
        if (!sale || !Array.isArray(sale.items)) continue;
        const matchingItems = sale.items.filter((i) => {
            const itemId = String(i?._originalId ?? i?.id ?? '');
            return targetId && itemId === targetId;
        });
        if (matchingItems.length === 0) continue;

        const tipo = String(sale.tipo || 'VENTA').toUpperCase();
        if (tipo === 'GASTO_INTERNO' && sale.isAutoconsumo !== true) continue;
        const totalQty = matchingItems.reduce((acc, item) => {
            const q = tipo === 'AJUSTE_ENTRADA' || tipo === 'AJUSTE_SALIDA' || tipo === 'GASTO_INTERNO'
                ? Math.abs(Number(item?.qty) || 0)
                : calculateItemStockDeduction(item);
            return isGranel ? round3(acc + q) : acc + q;
        }, 0);
        if (!(totalQty > 0)) continue;

        const baseTs = sale.timestamp || new Date().toISOString();
        const actorName = (sale.actor && sale.actor !== 'Sin sesión' ? sale.actor : null) || sale.vendedor || sale.sellerName || sale.userName || null;
        const cajaLabel = sale.cajaLetter ? `Caja ${sale.cajaLetter}` : null;
        const saleRef = sale.saleNumber ? `#${sale.saleNumber}` : null;

        if (tipo === 'GASTO_INTERNO') {
            raw.push({
                id: `${sale.id}_auto`,
                timestamp: baseTs,
                reason: 'AJUSTE',
                qty: -totalQty,
                reference: saleRef,
                note: sale.description ? `Autoconsumo: ${sale.description}` : 'Retiro por Autoconsumo',
                actorName,
                cajaLabel,
            });
            if (String(sale.status || '').toLowerCase() === 'anulada') {
                raw.push({
                    id: `${sale.id}_auto_void`,
                    timestamp: sale.voidedAt || baseTs,
                    reason: 'ANULACION',
                    qty: totalQty,
                    reference: saleRef,
                    note: sale.description ? `Anulación autoconsumo: ${sale.description}` : 'Anulación de autoconsumo',
                    actorName: sale.voidedBy || actorName,
                    cajaLabel,
                });
            }
        } else if (tipo === 'AJUSTE_ENTRADA') {
            raw.push({
                id: `${sale.id}_in`,
                timestamp: baseTs,
                reason: sale.reason && KARDEX_REASONS[sale.reason] ? sale.reason : 'AJUSTE',
                qty: totalQty,
                reference: saleRef,
                note: sale.note || 'Ajuste de entrada en inventario',
                actorName,
                cajaLabel,
            });
        } else if (tipo === 'AJUSTE_SALIDA') {
            raw.push({
                id: `${sale.id}_out`,
                timestamp: baseTs,
                reason: sale.reason && KARDEX_REASONS[sale.reason] ? sale.reason : 'AJUSTE',
                qty: -totalQty,
                reference: saleRef,
                note: sale.note || 'Ajuste de salida en inventario',
                actorName,
                cajaLabel,
            });
        } else {
            raw.push({
                id: `${sale.id}_sale`,
                timestamp: baseTs,
                reason: 'VENTA',
                qty: -totalQty,
                reference: saleRef,
                note: sale.customerName || sale.clienteName || null,
                actorName,
                cajaLabel,
            });
            if (String(sale.status || '').toLowerCase() === 'anulada') {
                raw.push({
                    id: `${sale.id}_void`,
                    timestamp: sale.voidedAt || baseTs,
                    reason: 'ANULACION',
                    qty: totalQty,
                    reference: saleRef,
                    note: sale.voidReason || 'Venta anulada',
                    actorName: sale.voidedBy || actorName,
                    cajaLabel,
                });
            }
        }
    }

    raw.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
    return computeRunningBalances(raw, Number(product.stock ?? 0) || 0, isGranel);
}

async function readMemberNames(client) {
    try {
        const { data, error } = await client.from('account_members').select('id, display_name');
        if (error || !Array.isArray(data)) return {};
        return Object.fromEntries(data.filter((m) => m?.id && m?.display_name).map((m) => [m.id, m.display_name]));
    } catch {
        return {};
    }
}

async function readCajaLetters(client) {
    try {
        const { data, error } = await client.from('account_devices').select('id, caja_letter');
        if (error || !Array.isArray(data)) return {};
        return Object.fromEntries(data.filter((d) => d?.id && d?.caja_letter).map((d) => [d.id, d.caja_letter]));
    } catch {
        return {};
    }
}

async function readSaleNumbers(client, saleIds) {
    if (!Array.isArray(saleIds) || saleIds.length === 0) return {};
    try {
        const { data, error } = await client.from('sales').select('id, number').in('id', saleIds);
        if (error || !Array.isArray(data)) return {};
        return Object.fromEntries(data.filter((s) => s?.id && s?.number).map((s) => [s.id, s.number]));
    } catch {
        return {};
    }
}

function formatMovementReference(rawRef, saleNumbers) {
    if (!rawRef) return null;
    const text = String(rawRef).trim();
    if (!text) return null;
    if (saleNumbers[text]) return `#${saleNumbers[text]}`;
    if (UUID_RE.test(text)) return null;
    return text;
}

/**
 * Carga el Kardex de un producto.
 * @returns {Promise<{ source: 'server'|'local', movements: Array, hasMore: boolean, fallbackReason?: string }>}
 */
export async function loadProductKardex(product, { client = null, storage = storageService, limit = 100 } = {}) {
    if (!product?.id) {
        return { source: 'local', movements: [], hasMore: false };
    }

    const activeClient = client || (isNubeSyncActive() ? getDeviceClient() : null);
    const isGranel = isGranelProduct(product);
    const currentStock = Number(product.stock ?? 0) || 0;

    if (activeClient) {
        try {
            const [movRes, memberNames, cajaLetters] = await Promise.all([
                activeClient
                    .from('stock_movements')
                    .select('id, product_id, qty, reason, reference, device_id, member_id, device_at, server_at, note')
                    .eq('product_id', String(product.id))
                    .order('server_at', { ascending: false })
                    .limit(limit),
                readMemberNames(activeClient),
                readCajaLetters(activeClient),
            ]);

            if (movRes.error) {
                throw new Error(movRes.error.message || 'No se pudo consultar stock_movements');
            }

            const rows = Array.isArray(movRes.data) ? movRes.data : [];
            const uuidRefs = [...new Set(
                rows
                    .map((r) => (r?.reference ? String(r.reference).trim() : ''))
                    .filter((ref) => UUID_RE.test(ref)),
            )];
            const saleNumbers = await readSaleNumbers(activeClient, uuidRefs);

            const mapped = rows.map((row) => ({
                id: row.id,
                timestamp: row.server_at || row.device_at || null,
                reason: String(row.reason || 'AJUSTE').toUpperCase(),
                qty: Number(row.qty) || 0,
                reference: formatMovementReference(row.reference, saleNumbers),
                note: row.note || null,
                actorName: (row.member_id && memberNames[row.member_id]) || null,
                cajaLabel: (row.device_id && cajaLetters[row.device_id]) ? `Caja ${cajaLetters[row.device_id]}` : null,
            }));

            return {
                source: 'server',
                movements: computeRunningBalances(mapped, currentStock, isGranel),
                hasMore: rows.length >= limit,
            };
        } catch (err) {
            const allSales = await storage.getItem('bodega_sales_v1', []);
            return {
                source: 'local',
                movements: buildLocalProductKardex(allSales, product),
                hasMore: false,
                fallbackReason: err?.message || 'Sin conexión con la Caja Principal',
            };
        }
    }

    const allSales = await storage.getItem('bodega_sales_v1', []);
    return {
        source: 'local',
        movements: buildLocalProductKardex(allSales, product),
        hasMore: false,
    };
}

function toRangeIso(dateStr, endOfDay = false) {
    if (!dateStr) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
        const [y, m, d] = String(dateStr).split('-').map(Number);
        const dt = endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0);
        return dt.toISOString();
    }
    const ms = Date.parse(dateStr);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Respaldo local del Kardex General filtrado por rango de fechas [from, to].
 */
export function buildLocalGlobalKardex(salesList, products = [], { from = null, to = null } = {}) {
    const fromMs = from ? Date.parse(toRangeIso(from, false) || '') : null;
    const toMs = to ? Date.parse(toRangeIso(to, true) || '') : null;
    const productById = new Map((Array.isArray(products) ? products : []).map((p) => [String(p?.id ?? ''), p]));
    const raw = [];

    for (const sale of (Array.isArray(salesList) ? salesList : [])) {
        if (!sale || !Array.isArray(sale.items)) continue;
        const baseTs = sale.timestamp || null;
        const tsMs = baseTs ? Date.parse(baseTs) : NaN;
        if (fromMs !== null && Number.isFinite(tsMs) && tsMs < fromMs) continue;
        if (toMs !== null && Number.isFinite(tsMs) && tsMs > toMs) continue;

        const tipo = String(sale.tipo || 'VENTA').toUpperCase();
        if (tipo === 'GASTO_INTERNO' && sale.isAutoconsumo !== true) continue;
        const actorName = (sale.actor && sale.actor !== 'Sin sesión' ? sale.actor : null) || sale.vendedor || sale.sellerName || sale.userName || null;
        const cajaLabel = sale.cajaLetter ? `Caja ${sale.cajaLetter}` : null;
        const saleRef = sale.saleNumber ? `#${sale.saleNumber}` : null;

        for (let idx = 0; idx < sale.items.length; idx += 1) {
            const item = sale.items[idx];
            const productId = String(item?._originalId ?? item?.id ?? '');
            if (!productId || productId.startsWith('custom_')) continue;
            const prod = productById.get(productId) || null;
            const isGranel = prod ? isGranelProduct(prod) : Boolean(item?.isWeight);
            const productName = prod?.name || item?.name || productId;
            const qty = tipo === 'AJUSTE_ENTRADA' || tipo === 'AJUSTE_SALIDA' || tipo === 'GASTO_INTERNO'
                ? Math.abs(Number(item?.qty) || 0)
                : calculateItemStockDeduction(item);
            if (!(qty > 0)) continue;

            if (tipo === 'GASTO_INTERNO') {
                raw.push({
                    id: `${sale.id}_${idx}_auto`,
                    timestamp: baseTs,
                    productId,
                    productName,
                    isGranel,
                    reason: 'AJUSTE',
                    qty: -normalizeQty(qty, isGranel),
                    reference: saleRef,
                    note: sale.description ? `Autoconsumo: ${sale.description}` : 'Retiro por Autoconsumo',
                    actorName,
                    cajaLabel,
                });
                if (String(sale.status || '').toLowerCase() === 'anulada') {
                    raw.push({
                        id: `${sale.id}_${idx}_auto_void`,
                        timestamp: sale.voidedAt || baseTs,
                        productId,
                        productName,
                        isGranel,
                        reason: 'ANULACION',
                        qty: normalizeQty(qty, isGranel),
                        reference: saleRef,
                        note: sale.description ? `Anulación autoconsumo: ${sale.description}` : 'Anulación de autoconsumo',
                        actorName: sale.voidedBy || actorName,
                        cajaLabel,
                    });
                }
            } else if (tipo === 'AJUSTE_ENTRADA') {
                raw.push({
                    id: `${sale.id}_${idx}_in`,
                    timestamp: baseTs,
                    productId,
                    productName,
                    isGranel,
                    reason: sale.reason && KARDEX_REASONS[sale.reason] ? sale.reason : 'AJUSTE',
                    qty: normalizeQty(qty, isGranel),
                    reference: saleRef,
                    note: sale.note || 'Ajuste de entrada en inventario',
                    actorName,
                    cajaLabel,
                });
            } else if (tipo === 'AJUSTE_SALIDA') {
                raw.push({
                    id: `${sale.id}_${idx}_out`,
                    timestamp: baseTs,
                    productId,
                    productName,
                    isGranel,
                    reason: sale.reason && KARDEX_REASONS[sale.reason] ? sale.reason : 'AJUSTE',
                    qty: -normalizeQty(qty, isGranel),
                    reference: saleRef,
                    note: sale.note || 'Ajuste de salida en inventario',
                    actorName,
                    cajaLabel,
                });
            } else {
                raw.push({
                    id: `${sale.id}_${idx}_sale`,
                    timestamp: baseTs,
                    productId,
                    productName,
                    isGranel,
                    reason: 'VENTA',
                    qty: -normalizeQty(qty, isGranel),
                    reference: saleRef,
                    note: sale.customerName || sale.clienteName || null,
                    actorName,
                    cajaLabel,
                });
                if (String(sale.status || '').toLowerCase() === 'anulada') {
                    raw.push({
                        id: `${sale.id}_${idx}_void`,
                        timestamp: sale.voidedAt || baseTs,
                        productId,
                        productName,
                        isGranel,
                        reason: 'ANULACION',
                        qty: normalizeQty(qty, isGranel),
                        reference: saleRef,
                        note: sale.voidReason || 'Venta anulada',
                        actorName: sale.voidedBy || actorName,
                        cajaLabel,
                    });
                }
            }
        }
    }

    raw.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
    return raw;
}

/**
 * Carga el Kardex General de todos los productos para un rango de fechas (bajo demanda, G12).
 */
export async function loadGlobalKardex({
    from = null,
    to = null,
    products = [],
    client = null,
    storage = storageService,
    limit = 500,
} = {}) {
    const activeClient = client || (isNubeSyncActive() ? getDeviceClient() : null);
    const productById = new Map((Array.isArray(products) ? products : []).map((p) => [String(p?.id ?? ''), p]));

    if (activeClient) {
        try {
            const fromIso = toRangeIso(from, false);
            const toIso = toRangeIso(to, true);
            let query = activeClient
                .from('stock_movements')
                .select('id, product_id, qty, reason, reference, device_id, member_id, device_at, server_at, note');
            if (fromIso && typeof query.gte === 'function') query = query.gte('server_at', fromIso);
            if (toIso && typeof query.lte === 'function') query = query.lte('server_at', toIso);

            const [movRes, memberNames, cajaLetters] = await Promise.all([
                query.order('server_at', { ascending: false }).limit(limit),
                readMemberNames(activeClient),
                readCajaLetters(activeClient),
            ]);

            if (movRes.error) {
                throw new Error(movRes.error.message || 'No se pudo consultar stock_movements');
            }

            const rows = Array.isArray(movRes.data) ? movRes.data : [];
            const uuidRefs = [...new Set(
                rows
                    .map((r) => (r?.reference ? String(r.reference).trim() : ''))
                    .filter((ref) => UUID_RE.test(ref)),
            )];
            const saleNumbers = await readSaleNumbers(activeClient, uuidRefs);

            const movements = rows.map((row) => {
                const pid = String(row.product_id ?? '');
                const prod = productById.get(pid) || null;
                const isGranel = prod ? isGranelProduct(prod) : false;
                return {
                    id: row.id,
                    timestamp: row.server_at || row.device_at || null,
                    productId: pid,
                    productName: prod?.name || pid,
                    barcode: prod?.barcode || '',
                    isGranel,
                    reason: String(row.reason || 'AJUSTE').toUpperCase(),
                    qty: normalizeQty(row.qty, isGranel),
                    reference: formatMovementReference(row.reference, saleNumbers),
                    note: row.note || null,
                    actorName: (row.member_id && memberNames[row.member_id]) || null,
                    cajaLabel: (row.device_id && cajaLetters[row.device_id]) ? `Caja ${cajaLetters[row.device_id]}` : null,
                };
            });

            return {
                source: 'server',
                movements,
                hasMore: rows.length >= limit,
            };
        } catch (err) {
            const allSales = await storage.getItem('bodega_sales_v1', []);
            return {
                source: 'local',
                movements: buildLocalGlobalKardex(allSales, products, { from, to }),
                hasMore: false,
                fallbackReason: err?.message || 'Sin conexión con la Caja Principal',
            };
        }
    }

    const allSales = await storage.getItem('bodega_sales_v1', []);
    return {
        source: 'local',
        movements: buildLocalGlobalKardex(allSales, products, { from, to }),
        hasMore: false,
    };
}
