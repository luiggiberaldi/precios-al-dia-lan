/**
 * smartStockAlerts — Motor de alertas inteligentes de stock basado en rotación real.
 *
 * Evita la fatiga de alertas causada por inventarios viejos/desactualizados con
 * cientos de productos inactivos en stock 0. Solo alerta productos que realmente
 * tuvieron ventas en la ventana reciente (por defecto 30 días), priorizados por
 * impacto en ventas (rotación ABC) y cobertura en días.
 *
 * @module utils/smartStockAlerts
 */
import { isLowStockProduct } from './granel.js';
import { round2 } from './dinero.js';

export const DEFAULT_ROTATION_DAYS = 30;
export const DEFAULT_COVERAGE_DAYS = 3;
export const MIN_QTY_FOR_COVERAGE_ALERT = 2;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VALID_SALE_TYPES = new Set(['VENTA', 'VENTA_FIADA', 'VENTA_CASHEA']);

function normalizeName(name) {
    return String(name || '').trim().toLowerCase();
}

function parseTimestampMs(ts) {
    if (!ts) return NaN;
    if (typeof ts === 'number') return Number.isFinite(ts) ? ts : NaN;
    const ms = new Date(ts).getTime();
    return Number.isFinite(ms) ? ms : NaN;
}

/**
 * Calcula las alertas de stock sin ruido (solo productos con rotación real).
 *
 * @param {Array} products - Catálogo actual de productos.
 * @param {Array} sales - Historial de ventas/movimientos.
 * @param {Object} [options]
 * @param {number} [options.windowDays=30] - Ventana de rotación en días.
 * @param {number} [options.coverageDaysThreshold=3] - Umbral de cobertura (días de stock restantes).
 * @param {number} [options.nowMs=Date.now()] - Timestamp de referencia (inyectable para tests).
 * @returns {{
 *   outOfStockProducts: Array,
 *   lowStockProducts: Array,
 *   hasRecentSales: boolean,
 *   dormantOutOfStockCount: number,
 *   windowDays: number,
 * }}
 */
export function computeSmartStockAlerts(
    products = [],
    sales = [],
    {
        windowDays = DEFAULT_ROTATION_DAYS,
        coverageDaysThreshold = DEFAULT_COVERAGE_DAYS,
        nowMs = Date.now(),
    } = {},
) {
    const safeWindowDays = Math.max(1, Number(windowDays) || DEFAULT_ROTATION_DAYS);
    const safeCoverageThreshold = Math.max(0, Number(coverageDaysThreshold) || DEFAULT_COVERAGE_DAYS);
    const safeProducts = Array.isArray(products) ? products : [];
    const safeSales = Array.isArray(sales) ? sales : [];

    const cutoffMs = nowMs - (safeWindowDays * MS_PER_DAY);
    const maxFutureMs = nowMs + MS_PER_DAY;

    // Índice de rotación por ID y respaldo por nombre normalizado
    const statsById = new Map();
    const statsByName = new Map();
    let hasRecentSales = false;

    const addStat = (map, key, qty, revenueUsd) => {
        if (!key) return;
        const prev = map.get(key) || { soldQty: 0, salesCount: 0, revenueUsd: 0 };
        prev.soldQty += qty;
        prev.salesCount += 1;
        prev.revenueUsd += revenueUsd;
        map.set(key, prev);
    };

    for (const sale of safeSales) {
        if (!sale || sale.status === 'ANULADA') continue;
        if (!VALID_SALE_TYPES.has(sale.tipo)) continue;
        const tsMs = parseTimestampMs(sale.timestamp);
        if (!Number.isFinite(tsMs) || tsMs < cutoffMs || tsMs > maxFutureMs) continue;

        const items = Array.isArray(sale.items) ? sale.items : [];
        if (items.length === 0) continue;

        let saleHadValidItem = false;
        for (const item of items) {
            if (!item || item.isCashAdvance || item.isCustomAmount || item.isVentaLibre) continue;
            const qty = Number(item.qty);
            if (!Number.isFinite(qty) || qty <= 0) continue;

            const priceUsd = Number(item.priceUsd);
            const rev = Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd * qty : 0;

            const pid = item.productId != null ? String(item.productId) : (item.id != null ? String(item.id) : '');
            const normName = normalizeName(item.name);
            if (!pid && !normName) continue;

            saleHadValidItem = true;
            if (pid) addStat(statsById, pid, qty, rev);
            if (normName) addStat(statsByName, normName, qty, rev);
        }

        if (saleHadValidItem) hasRecentSales = true;
    }

    // Guardrail: negocio nuevo sin ventas en la ventana -> cero falsas alarmas
    if (!hasRecentSales) {
        const dormantOutOfStockCount = safeProducts.filter((p) => (Number(p?.stock) || 0) <= 0).length;
        return {
            outOfStockProducts: [],
            lowStockProducts: [],
            hasRecentSales: false,
            dormantOutOfStockCount,
            windowDays: safeWindowDays,
        };
    }

    const outOfStockProducts = [];
    const lowStockProducts = [];
    let dormantOutOfStockCount = 0;

    for (const product of safeProducts) {
        if (!product) continue;
        const stock = Number(product.stock ?? 0);
        if (!Number.isFinite(stock)) continue;

        const pid = product.id != null ? String(product.id) : '';
        const normName = normalizeName(product.name);
        const rot = (pid && statsById.get(pid)) || (normName && statsByName.get(normName)) || null;

        if (!rot || rot.soldQty <= 0) {
            if (stock <= 0) dormantOutOfStockCount += 1;
            continue;
        }

        const dailyVelocity = rot.soldQty / safeWindowDays;
        const coverageDays = dailyVelocity > 0 && stock > 0
            ? round2(stock / dailyVelocity)
            : 0;

        if (stock <= 0) {
            outOfStockProducts.push({
                ...product,
                _rotation: {
                    soldQty: round2(rot.soldQty),
                    salesCount: rot.salesCount,
                    revenueUsd: round2(rot.revenueUsd),
                    dailyVelocity: round2(dailyVelocity),
                    coverageDays: 0,
                    reason: 'out_of_stock',
                },
            });
            continue;
        }

        const hitsThreshold = isLowStockProduct(product);
        const hitsCoverage = safeCoverageThreshold > 0
            && rot.soldQty >= MIN_QTY_FOR_COVERAGE_ALERT
            && coverageDays <= safeCoverageThreshold;

        if (hitsThreshold || hitsCoverage) {
            lowStockProducts.push({
                ...product,
                _rotation: {
                    soldQty: round2(rot.soldQty),
                    salesCount: rot.salesCount,
                    revenueUsd: round2(rot.revenueUsd),
                    dailyVelocity: round2(dailyVelocity),
                    coverageDays,
                    reason: hitsCoverage && !hitsThreshold ? 'coverage' : 'threshold',
                },
            });
        }
    }

    // Priorizar por impacto real en ventas (mayor rotación / ingreso primero)
    outOfStockProducts.sort((a, b) =>
        (b._rotation.soldQty - a._rotation.soldQty)
        || (b._rotation.revenueUsd - a._rotation.revenueUsd)
        || String(a.name || '').localeCompare(String(b.name || '')),
    );

    // Stock bajo: primero los que se agotan en menos días de cobertura, luego mayor rotación
    lowStockProducts.sort((a, b) =>
        (a._rotation.coverageDays - b._rotation.coverageDays)
        || (b._rotation.soldQty - a._rotation.soldQty)
        || String(a.name || '').localeCompare(String(b.name || '')),
    );

    return {
        outOfStockProducts,
        lowStockProducts,
        hasRecentSales: true,
        dormantOutOfStockCount,
        windowDays: safeWindowDays,
    };
}

/**
 * Señal ligera para abrir el Catálogo pre-filtrado en los productos urgentes.
 */
export const SMART_FILTER_EVENT = 'pdn:products-smart-filter';
export const SMART_FILTER_STORAGE_KEY = 'pdn_pending_products_smart_filter';

export function dispatchSmartStockNavigation({ mode, products = [], onNavigate }) {
    const ids = products.map((p) => String(p.id)).filter(Boolean);
    const payload = {
        mode, // 'out' | 'low'
        ids,
        createdAt: Date.now(),
    };
    try {
        globalThis.sessionStorage?.setItem(SMART_FILTER_STORAGE_KEY, JSON.stringify(payload));
    } catch { /* ignore */ }
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
            window.dispatchEvent(new CustomEvent(SMART_FILTER_EVENT, { detail: payload }));
        }
    } catch { /* ignore */ }
    onNavigate?.('catalogo');
}

export function consumePendingSmartStockFilter(maxAgeMs = 15_000) {
    try {
        const raw = globalThis.sessionStorage?.getItem(SMART_FILTER_STORAGE_KEY);
        if (!raw) return null;
        globalThis.sessionStorage?.removeItem(SMART_FILTER_STORAGE_KEY);
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.ids) || parsed.ids.length === 0) return null;
        if (parsed.createdAt && (Date.now() - Number(parsed.createdAt)) > maxAgeMs) return null;
        return parsed;
    } catch {
        return null;
    }
}
