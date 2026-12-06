import { isLowStockProduct } from './granel';
import { round0 } from './dinero.js';

export const INVENTORY_STOCK_FILTERS = Object.freeze({
    NEGATIVE: 'stock-negativo',
    OUT: 'sin-stock',
    LOW: 'bajo-stock',
});

/** Si un producto tiene stock positivo y más de 30 días de cobertura proyectada, no se alarma en amarillo. */
export const LOW_STOCK_SAFE_DAYS = 30;

export function computeDaysRemaining(product, salesVelocityMap) {
    const vel = salesVelocityMap?.[product?.id];
    const stock = Number(product?.stock ?? 0);
    if (vel > 0 && stock > 0) {
        return round0(stock / vel);
    }
    return null;
}

/**
 * Clasifica el estado de stock para la pestaña Inventario sin alterar `isLowStockProduct`
 * (que otros módulos como Supervisor y alertas inteligentes siguen usando).
 *
 * @returns {'negative' | 'out' | 'low' | 'ok'}
 */
export function getInventoryStockStatus(product, daysRemaining = null) {
    const stock = Number(product?.stock ?? 0);
    if (!Number.isFinite(stock)) return 'ok';
    if (stock < 0) return 'negative';
    if (stock === 0) return 'out';
    if (isLowStockProduct(product)) {
        if (daysRemaining !== null && daysRemaining !== undefined && daysRemaining > LOW_STOCK_SAFE_DAYS) {
            return 'ok';
        }
        return 'low';
    }
    return 'ok';
}

export function countInventoryStockBuckets(products, salesVelocityMap = null) {
    let negativeCount = 0;
    let outOfStockCount = 0;
    let lowStockCount = 0;

    if (!Array.isArray(products)) {
        return { negativeCount, outOfStockCount, lowStockCount };
    }

    for (const p of products) {
        const status = getInventoryStockStatus(p, computeDaysRemaining(p, salesVelocityMap));
        if (status === 'negative') negativeCount += 1;
        else if (status === 'out') outOfStockCount += 1;
        else if (status === 'low') lowStockCount += 1;
    }

    return { negativeCount, outOfStockCount, lowStockCount };
}
