/**
 * shoppingListEngine — Motor de Lista de Compra Inteligente para la PWA Supervisor.
 *
 * Combina la rotación real de los últimos 30 días (del servidor o de ventas recientes),
 * los días de cobertura restantes y el impacto en ventas (regla ABC) para sugerir
 * qué falta realmente, cuánto comprar (en bultos + unidades) y cuánto dinero estimado
 * se necesita en USD y Bs.
 */
import { mulR, round2, sumR } from './dinero';

export const DEFAULT_TARGET_DAYS = 7;
export const URGENT_COVERAGE_DAYS = 2;
export const SOON_COVERAGE_DAYS = 7;
export const ROTATION_WINDOW_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Entero techo para cantidades/días >= 0 (sin usar Math.ceil, reservado por ESLint). */
function ceilPosInt(n) {
    const num = Number(n) || 0;
    if (num <= 0) return 0;
    const t = Math.trunc(num);
    return num > t ? t + 1 : t;
}

/** Entero piso para cantidades >= 0. */
function floorPosInt(n) {
    const num = Number(n) || 0;
    return num <= 0 ? 0 : Math.trunc(num);
}

function formatUsdPlain(n) {
    return `$${round2(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatBsPlain(n) {
    return `${round2(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
}

/** Construye un mapa de rotación { productId -> { sold30d, salesCount, revenue30d } } desde ventas recientes (respaldo). */
export function buildRotationFromRecentSales(sales = [], products = [], nowMs = Date.now()) {
    const productById = new Map((Array.isArray(products) ? products : []).map((p) => [String(p.id), p]));
    const cutoff = nowMs - (ROTATION_WINDOW_DAYS * MS_PER_DAY);
    const out = {};
    let oldestMs = nowMs;

    for (const s of (Array.isArray(sales) ? sales : [])) {
        if (!s || String(s.status || '').toLowerCase() === 'anulada') continue;
        const ts = s.server_at ? new Date(s.server_at).getTime() : NaN;
        if (Number.isFinite(ts)) {
            if (ts < cutoff) continue;
            if (ts < oldestMs) oldestMs = ts;
        }
        const items = Array.isArray(s?.payload?.items) ? s.payload.items : [];
        for (const it of items) {
            if (!it || it.isCashAdvance || it.isCustomAmount || it.isVentaLibre) continue;
            const pid = String(it.productId || it.product_id || it.id || '').trim();
            if (!pid) continue;
            const qty = Number(it.qty ?? it.quantity ?? 0) || 0;
            if (qty <= 0) continue;
            const prod = productById.get(pid);
            const unitPrice = Number(it.priceUsd ?? it.price_usd ?? it.unitPrice ?? prod?.priceUsd ?? 0) || 0;
            if (!out[pid]) out[pid] = { sold30d: 0, salesCount: 0, revenue30d: 0 };
            out[pid].sold30d += qty;
            out[pid].salesCount += 1;
            out[pid].revenue30d += qty * unitPrice;
        }
    }

    // Días efectivos observados en la muestra (mín. 1, máx. 30) para no subestimar velocidad si solo hay 50 ventas recientes.
    const observedDays = Math.min(ROTATION_WINDOW_DAYS, Math.max(1, ceilPosInt((nowMs - oldestMs) / MS_PER_DAY)));
    return { map: out, windowDays: observedDays };
}

/** Traduce unidades a bultos + unidades sueltas cuando el producto tiene presentación mayor. */
export function formatUnitsAsPackages(units, unitsPerPackage = 1, unitLabel = 'ud') {
    const cleanUnits = Math.max(0, ceilPosInt(units));
    const perPkg = Math.max(1, Math.trunc(Number(unitsPerPackage) || 1));
    if (perPkg <= 1) {
        return `${cleanUnits} ${unitLabel}`;
    }
    const pkgs = floorPosInt(cleanUnits / perPkg);
    const rem = cleanUnits % perPkg;
    if (pkgs > 0 && rem > 0) {
        return `${pkgs} bulto${pkgs === 1 ? '' : 's'} + ${rem} ${unitLabel} (${cleanUnits} total)`;
    }
    if (pkgs > 0) {
        return `${pkgs} bulto${pkgs === 1 ? '' : 's'} (${cleanUnits} ${unitLabel})`;
    }
    return `${cleanUnits} ${unitLabel}`;
}

/**
 * Calcula la Lista de Compra Inteligente para la PWA Supervisor.
 *
 * @param {Object} params
 * @param {Array} params.products - Productos del catálogo Supervisor.
 * @param {Object} [params.rotationByProductId] - Mapa de rotación 30d del servidor `{ [id]: { sold30d, salesCount } }`.
 * @param {Array} [params.recentSales] - Ventas recientes (respaldo si el servidor aún no envía `rotationByProductId`).
 * @param {number} [params.targetDays=7] - Días de cobertura deseados (3, 7 o 15).
 * @returns {{
 *   items: Array,
 *   dormantOutOfStock: Array,
 *   hasRotationData: boolean,
 *   rotationSource: 'server_30d' | 'recent_sales' | 'threshold_only',
 *   urgentCount: number,
 *   soonCount: number,
 * }}
 */
export function computeSmartShoppingList({
    products = [],
    rotationByProductId = null,
    recentSales = [],
    targetDays = DEFAULT_TARGET_DAYS,
    nowMs = Date.now(),
} = {}) {
    const safeProducts = Array.isArray(products) ? products : [];
    const safeTargetDays = Math.max(1, Math.min(60, Number(targetDays) || DEFAULT_TARGET_DAYS));

    const hasServerRotation = rotationByProductId && typeof rotationByProductId === 'object' && Object.keys(rotationByProductId).length > 0;
    const fallback = hasServerRotation ? null : buildRotationFromRecentSales(recentSales, safeProducts, nowMs);
    const rotationMap = hasServerRotation ? rotationByProductId : (fallback?.map || {});
    const windowDays = hasServerRotation ? ROTATION_WINDOW_DAYS : (fallback?.windowDays || ROTATION_WINDOW_DAYS);
    const hasRotationData = Object.keys(rotationMap).length > 0;
    const rotationSource = hasServerRotation
        ? 'server_30d'
        : hasRotationData
            ? 'recent_sales'
            : 'threshold_only';

    const items = [];
    const dormantOutOfStock = [];

    for (const p of safeProducts) {
        if (!p || !p.id) continue;
        const stock = Number(p.totalStock ?? p.stock ?? 0) || 0;
        const lowAlert = Math.max(0, Number(p.lowStockAlert ?? 5) || 0);
        const unitsPerPackage = Math.max(1, Number(p.unitsPerPackage) || 1);
        const priceUsd = Number(p.priceUsd) || 0;
        const costUsd = Number(p.costUsd) || 0;
        const unitCostUsd = costUsd > 0 ? costUsd : priceUsd;
        const usesPriceFallback = costUsd <= 0 && priceUsd > 0;

        const rot = rotationMap[String(p.id)] || null;
        const soldQty = Number(rot?.sold30d ?? rot?.soldQty ?? 0) || 0;
        const dailyVelocity = soldQty > 0 ? soldQty / windowDays : 0;
        const revenueImpact = soldQty > 0 ? round2(soldQty * priceUsd) : 0;
        const coverageDays = dailyVelocity > 0
            ? (stock > 0 ? round2(stock / dailyVelocity) : 0)
            : null;

        // Producto en 0 sin ventas recientes cuando sí hay historial de rotación → apartar como "sin movimiento"
        if (hasRotationData && soldQty <= 0) {
            if (stock <= 0) {
                dormantOutOfStock.push({
                    id: p.id,
                    name: p.name,
                    category: p.category || 'otros',
                    stock,
                    unitsPerPackage,
                    unit: p.unit || 'unidad',
                    costUsd,
                    priceUsd,
                    image: p.image || null,
                });
            }
            continue;
        }

        const isOut = stock <= 0;
        const isLastUnit = stock > 0 && stock <= 1;
        const isBelowThreshold = lowAlert > 0 && stock <= lowAlert;
        const isUrgentByCoverage = coverageDays !== null && coverageDays < URGENT_COVERAGE_DAYS;
        const isSoonByCoverage = coverageDays !== null && coverageDays <= SOON_COVERAGE_DAYS;

        // Cuando ya conocemos la velocidad de venta (coverageDays !== null), evitamos falsos positivos
        // de artículos lentos con >7 días de mercancía (ej. quedan 5 ud pero alcanzan para 75 días).
        const shouldInclude = coverageDays !== null
            ? (isOut || isUrgentByCoverage || isSoonByCoverage || isLastUnit)
            : (isOut || isBelowThreshold);

        if (!shouldInclude) {
            continue;
        }

        const urgency = (isOut || isUrgentByCoverage) ? 'urgent' : 'soon';

        // Cantidad sugerida para cubrir `safeTargetDays` (respetando déficit actual si está en 0 o negativo).
        let rawNeeded = 0;
        if (dailyVelocity > 0) {
            rawNeeded = ceilPosInt((dailyVelocity * safeTargetDays) - Math.max(0, stock));
        } else {
            const baseTarget = Math.max(unitsPerPackage, lowAlert > 0 ? lowAlert * 2 : 6);
            rawNeeded = Math.max(1, ceilPosInt(baseTarget - Math.max(0, stock)));
        }
        const suggestedUnits = Math.max(1, rawNeeded);
        // Si se compra por bulto (>1 ud) y la sugerencia ya pasa de medio bulto, redondear al bulto entero superior.
        const suggestedUnitsRounded = unitsPerPackage > 1 && suggestedUnits >= ceilPosInt(unitsPerPackage / 2)
            ? ceilPosInt(suggestedUnits / unitsPerPackage) * unitsPerPackage
            : suggestedUnits;

        const estimatedCostUsd = unitCostUsd > 0 ? round2(mulR(suggestedUnitsRounded, unitCostUsd)) : 0;

        items.push({
            id: p.id,
            name: p.name,
            category: p.category || 'otros',
            unit: p.unit || 'unidad',
            unitsPerPackage,
            image: p.image || null,
            imagePath: p.raw?.image_path || null,
            stock,
            lowAlert,
            soldQty: round2(soldQty),
            dailyVelocity: round2(dailyVelocity),
            coverageDays,
            revenueImpact,
            urgency,
            suggestedUnits: suggestedUnitsRounded,
            unitCostUsd,
            usesPriceFallback,
            estimatedCostUsd,
        });
    }

    // Ordenar: 1) Urgente primero, 2) Menos días de cobertura, 3) Mayor impacto en ventas (ABC), 4) Alfabético.
    items.sort((a, b) => {
        if (a.urgency !== b.urgency) return a.urgency === 'urgent' ? -1 : 1;
        const covA = a.coverageDays ?? 999;
        const covB = b.coverageDays ?? 999;
        if (covA !== covB) return covA - covB;
        if (b.revenueImpact !== a.revenueImpact) return b.revenueImpact - a.revenueImpact;
        if (b.soldQty !== a.soldQty) return b.soldQty - a.soldQty;
        return String(a.name || '').localeCompare(String(b.name || ''));
    });

    dormantOutOfStock.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    const urgentCount = items.filter((i) => i.urgency === 'urgent').length;
    const soonCount = items.length - urgentCount;

    return {
        items,
        dormantOutOfStock,
        hasRotationData,
        rotationSource,
        urgentCount,
        soonCount,
    };
}

/** Suma el presupuesto estimado total (USD y Bs) de los artículos seleccionados. */
export function computeShoppingTotals(selectedItems = [], bcvRate = 0) {
    const totalUsd = round2(sumR(selectedItems.map((it) => {
        const qty = Math.max(0, Number(it.orderQty ?? it.suggestedUnits ?? 0) || 0);
        const unitCost = Number(it.unitCostUsd) || 0;
        return unitCost > 0 && qty > 0 ? mulR(qty, unitCost) : 0;
    })));
    const rate = Number(bcvRate) || 0;
    const totalBs = rate > 0 ? round2(mulR(totalUsd, rate)) : 0;
    return { totalUsd, totalBs };
}

/** Construye un mensaje limpio y listo para WhatsApp / portapapeles. */
export function buildWhatsAppShoppingText(selectedItems = [], {
    targetDays = DEFAULT_TARGET_DAYS,
    bcvRate = 0,
    accountName = '',
} = {}) {
    if (!Array.isArray(selectedItems) || selectedItems.length === 0) return '';
    const { totalUsd, totalBs } = computeShoppingTotals(selectedItems, bcvRate);
    const header = accountName
        ? `*Lista de compra · ${accountName}* (${targetDays} días)`
        : `*Lista de compra* (${targetDays} días)`;
    const lines = selectedItems.map((it) => {
        const qty = Math.max(1, ceilPosInt(it.orderQty ?? it.suggestedUnits ?? 1));
        const qtyText = formatUnitsAsPackages(qty, it.unitsPerPackage, it.unit === 'unidad' ? 'ud' : it.unit);
        const tag = it.urgency === 'urgent' ? ' [URGENTE]' : '';
        return `• ${it.name} — ${qtyText}${tag}`;
    });
    const footerParts = [`Total artículos: ${selectedItems.length}`];
    if (totalUsd > 0) {
        footerParts.push(`Estimado: ${formatUsdPlain(totalUsd)}${totalBs > 0 ? ` (${formatBsPlain(totalBs)})` : ''}`);
    }
    return `${header}\n\n${lines.join('\n')}\n\n${footerParts.join(' · ')}`;
}
