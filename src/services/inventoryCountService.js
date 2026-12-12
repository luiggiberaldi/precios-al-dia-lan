/**
 * inventoryCountService.js — Lógica y persistencia del módulo de Conteo de Mercancía.
 *
 * Soporta:
 *   - Conteo libre (empleado o jefe busca/escanea artículos y anota lo contado).
 *   - Conteo asignado (el jefe arma una lista por categoría o artículos puntuales para que el empleado cuente).
 *   - Modo ciego (`blind`, sin ver stock del sistema) o visible (`visible`).
 *   - Revisión del jefe: compara esperado vs contado, muestra diferencias en unidades y $, y al aprobar aplica `CONTEO`.
 *   - Persistencia en `bodega_inventory_counts_v1` sincronizada entre cajas LAN y visible en la PWA Supervisor.
 */
import { mulR, round2, subR, sumR } from '../utils/dinero';
import { isGranelProduct, normalizeStockValue } from '../utils/granel';
import { storageService } from '../utils/storageService';
import { withLock } from '../utils/withLock';

export const INVENTORY_COUNTS_KEY = 'bodega_inventory_counts_v1';
export const MAX_STORED_COUNTS = 100;

export const COUNT_STATUS = Object.freeze({
    ASSIGNED: 'assigned',
    PENDING_REVIEW: 'pending_review',
    APPROVED: 'approved',
    REJECTED: 'rejected',
});

const roundQty = (n, isGranel = false) => {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    return isGranel ? Math.round(num * 1000) / 1000 : Math.round(num);
};

export function summarizeCountItems(items = []) {
    let totalItems = 0;
    let countedItems = 0;
    let matchingItems = 0;
    let shortageItems = 0;
    let surplusItems = 0;
    let netDiffUnits = 0;
    let netDiffCostUsd = 0;
    let netDiffRetailUsd = 0;

    for (const item of items) {
        totalItems += 1;
        if (item.countedQty === null || item.countedQty === undefined || item.countedQty === '') continue;
        countedItems += 1;
        const diff = Number(item.diffQty) || 0;
        if (Math.abs(diff) < 0.0005) {
            matchingItems += 1;
        } else if (diff < 0) {
            shortageItems += 1;
        } else {
            surplusItems += 1;
        }
        netDiffUnits = Math.round((netDiffUnits + diff) * 1000) / 1000;
        netDiffCostUsd = sumR(netDiffCostUsd, Number(item.diffCostUsd) || 0);
        netDiffRetailUsd = sumR(netDiffRetailUsd, Number(item.diffRetailUsd) || 0);
    }

    return {
        totalItems,
        countedItems,
        matchingItems,
        shortageItems,
        surplusItems,
        netDiffUnits,
        netDiffCostUsd: round2(netDiffCostUsd),
        netDiffRetailUsd: round2(netDiffRetailUsd),
    };
}

export function buildCountItem(product, countedQty = null) {
    const granel = isGranelProduct(product);
    const expected = normalizeStockValue(product?.stock ?? 0, granel);
    const unitPriceUsd = round2(Number(product?.priceUsd ?? product?.priceUsdt ?? 0) || 0);
    const costUsd = round2(Number(product?.costUsd ?? product?.costPrice ?? 0) || 0);
    const hasCount = countedQty !== null && countedQty !== undefined && countedQty !== '';
    const counted = hasCount ? Math.max(0, roundQty(countedQty, granel)) : null;
    const diffQty = hasCount ? roundQty(subR(counted, expected), granel) : 0;
    const diffCostUsd = hasCount ? round2(mulR(diffQty, costUsd)) : 0;
    const diffRetailUsd = hasCount ? round2(mulR(diffQty, unitPriceUsd)) : 0;

    return {
        productId: String(product?.id || ''),
        name: String(product?.name || 'Producto'),
        barcode: String(product?.barcode || ''),
        category: String(product?.category || ''),
        isGranel: granel,
        unitPriceUsd,
        costUsd,
        expectedQty: expected,
        countedQty: counted,
        diffQty,
        diffCostUsd,
        diffRetailUsd,
    };
}

function actorFromUser(user) {
    if (!user) return { id: null, name: 'Usuario', role: 'DUENO' };
    return {
        id: user.id ?? user.memberId ?? null,
        name: String(user.nombre || user.name || user.display_name || 'Usuario'),
        role: String(user.rol || user.role || 'CAJERO'),
    };
}

function defaultCountTitle(now = new Date()) {
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return `Conteo ${dd}/${mm} ${hh}:${min}`;
}

export function isSameLocalDay(iso, refDate = new Date()) {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    return d.getFullYear() === refDate.getFullYear()
        && d.getMonth() === refDate.getMonth()
        && d.getDate() === refDate.getDate();
}

export function createCountRecord({
    id = null,
    title = '',
    status = COUNT_STATUS.PENDING_REVIEW,
    mode = 'blind',
    reusable = true,
    sourceListId = null,
    products = [],
    countedMap = {},
    user = null,
    assignedBy = null,
    note = '',
    now = new Date(),
} = {}) {
    const nowIso = now.toISOString();
    const actor = actorFromUser(user);
    const items = products.map((p) => {
        const raw = Object.prototype.hasOwnProperty.call(countedMap, p.id) ? countedMap[p.id] : null;
        return buildCountItem(p, raw);
    });
    const summary = summarizeCountItems(items);
    const isSubmitted = status === COUNT_STATUS.PENDING_REVIEW || status === COUNT_STATUS.APPROVED;
    const isAssigned = status === COUNT_STATUS.ASSIGNED;

    return {
        id: id || `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: String(title || '').trim() || defaultCountTitle(now),
        status,
        mode: mode === 'visible' ? 'visible' : 'blind',
        reusable: isAssigned ? Boolean(reusable) : false,
        sourceListId: sourceListId || null,
        createdBy: actor,
        assignedBy: assignedBy ? actorFromUser(assignedBy) : (isAssigned ? actor : null),
        countedBy: isSubmitted ? actor : null,
        reviewedBy: status === COUNT_STATUS.APPROVED ? actor : null,
        createdAt: nowIso,
        submittedAt: isSubmitted ? nowIso : null,
        reviewedAt: status === COUNT_STATUS.APPROVED ? nowIso : null,
        lastCountedAt: null,
        lastCountedBy: null,
        lastCountId: null,
        lastCountStatus: null,
        countRuns: 0,
        note: String(note || '').trim(),
        reviewNote: '',
        items,
        summary,
    };
}

export function submitAssignedCount(existingRecord, { productsById = new Map(), countedMap = {}, user = null, mode = 'blind', note = '' } = {}) {
    const nowIso = new Date().toISOString();
    const actor = actorFromUser(user);
    const isReusable = existingRecord?.reusable !== false;
    const items = (existingRecord?.items || []).map((orig) => {
        const liveProduct = productsById.get(orig.productId) || {
            id: orig.productId,
            name: orig.name,
            barcode: orig.barcode,
            category: orig.category,
            isWeight: orig.isGranel,
            priceUsd: orig.unitPriceUsd,
            costUsd: orig.costUsd,
            stock: orig.expectedQty,
        };
        const raw = Object.prototype.hasOwnProperty.call(countedMap, orig.productId)
            ? countedMap[orig.productId]
            : null;
        return buildCountItem(liveProduct, raw);
    });

    return {
        ...existingRecord,
        id: isReusable ? `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` : existingRecord.id,
        status: COUNT_STATUS.PENDING_REVIEW,
        reusable: false,
        sourceListId: isReusable ? existingRecord.id : (existingRecord.sourceListId || null),
        mode: mode === 'visible' ? 'visible' : 'blind',
        countedBy: actor,
        createdAt: isReusable ? nowIso : existingRecord.createdAt,
        submittedAt: nowIso,
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: '',
        note: String(note || existingRecord?.note || '').trim(),
        items,
        summary: summarizeCountItems(items),
    };
}

export function markAssignedListCounted(existingList, submissionRecord) {
    if (!existingList || existingList.status !== COUNT_STATUS.ASSIGNED) return existingList;
    return {
        ...existingList,
        reusable: true,
        lastCountedAt: submissionRecord?.submittedAt || new Date().toISOString(),
        lastCountedBy: submissionRecord?.countedBy || null,
        lastCountId: submissionRecord?.id || null,
        lastCountStatus: submissionRecord?.status || COUNT_STATUS.PENDING_REVIEW,
        countRuns: (Number(existingList.countRuns) || 0) + 1,
    };
}

export function reviewCountRecord(existingRecord, { decision, user = null, reviewNote = '' } = {}) {
    const nextStatus = decision === 'approve' ? COUNT_STATUS.APPROVED : COUNT_STATUS.REJECTED;
    return {
        ...existingRecord,
        status: nextStatus,
        reviewedBy: actorFromUser(user),
        reviewedAt: new Date().toISOString(),
        reviewNote: String(reviewNote || '').trim(),
    };
}

/**
 * Calcula los ajustes reales al aprobar un conteo usando la regla de diferencia (Delta Approach):
 * si hubo ventas o movimientos entre el momento del conteo y la aprobación del jefe,
 * aplica la diferencia encontrada (`diffQty`) sobre la existencia actual en vez de sobrescribir
 * con el número viejo y borrar ventas recientes.
 */
export function computeApprovalAdjustments(countRecord, productsById = new Map(), { allowNegative = false } = {}) {
    const items = Array.isArray(countRecord?.items) ? countRecord.items : [];
    const adjustments = [];
    let movedItemsCount = 0;

    for (const it of items) {
        if (it?.countedQty === null || it?.countedQty === undefined || it?.countedQty === '') continue;
        const granel = Boolean(it.isGranel);
        const productId = String(it.productId || '');
        const liveProduct = productsById instanceof Map
            ? productsById.get(productId)
            : productsById?.[productId];
        const expectedAtCount = normalizeStockValue(it.expectedQty ?? 0, granel);
        const liveStock = liveProduct
            ? normalizeStockValue(liveProduct.stock ?? 0, granel)
            : expectedAtCount;
        const movedSinceCount = roundQty(subR(liveStock, expectedAtCount), granel);
        const hasMoved = Math.abs(movedSinceCount) >= 0.0005;
        if (hasMoved) movedItemsCount += 1;

        const diffQty = roundQty(Number(it.diffQty) || 0, granel);
        const rawFinal = roundQty(sumR(liveStock, diffQty), granel);
        const finalStock = allowNegative ? rawFinal : Math.max(0, rawFinal);

        adjustments.push({
            productId,
            name: String(it.name || liveProduct?.name || 'Producto'),
            isGranel: granel,
            expectedAtCount,
            countedQty: normalizeStockValue(it.countedQty, granel),
            diffQty,
            liveStock,
            movedSinceCount,
            hasMoved,
            finalStock,
        });
    }

    return {
        adjustments,
        movedItemsCount,
        hasLiveDrift: movedItemsCount > 0,
    };
}

export async function readInventoryCounts(storage = storageService) {
    const list = await storage.getItem(INVENTORY_COUNTS_KEY, []);
    if (!Array.isArray(list)) return [];
    return [...list].sort((a, b) => String(b?.createdAt || '').localeCompare(String(a?.createdAt || '')));
}

export async function upsertInventoryCount(record, storage = storageService) {
    return withLock('pos_write_lock', async () => {
        const current = await readInventoryCounts(storage);
        const filtered = current.filter((r) => r && r.id !== record.id);
        const next = [record, ...filtered].slice(0, MAX_STORED_COUNTS);
        await storage.setItem(INVENTORY_COUNTS_KEY, next);
        return next;
    });
}

export async function upsertInventoryCountsBatch(records = [], storage = storageService) {
    return withLock('pos_write_lock', async () => {
        const valid = (Array.isArray(records) ? records : []).filter((r) => r && r.id);
        if (!valid.length) return readInventoryCounts(storage);
        const ids = new Set(valid.map((r) => r.id));
        const current = await readInventoryCounts(storage);
        const filtered = current.filter((r) => r && !ids.has(r.id));
        const next = [...valid, ...filtered].slice(0, MAX_STORED_COUNTS);
        await storage.setItem(INVENTORY_COUNTS_KEY, next);
        return next;
    });
}

export async function renameInventoryCount(countId, nextTitle, storage = storageService) {
    const clean = String(nextTitle || '').trim();
    if (!clean) throw new Error('Escribe un nombre válido para la lista');
    return withLock('pos_write_lock', async () => {
        const current = await readInventoryCounts(storage);
        const next = current.map((r) => (r && r.id === countId ? { ...r, title: clean } : r));
        await storage.setItem(INVENTORY_COUNTS_KEY, next);
        return next;
    });
}

export async function deleteInventoryCount(countId, storage = storageService) {
    return withLock('pos_write_lock', async () => {
        const current = await readInventoryCounts(storage);
        const next = current.filter((r) => r && r.id !== countId);
        await storage.setItem(INVENTORY_COUNTS_KEY, next);
        return next;
    });
}
