import { isLowStockProduct } from './granel';

export const NOTIFICATION_PREFS_KEY = 'pda_notification_prefs_v1';

export const DEFAULT_NOTIFICATION_PREFS = Object.freeze({
    stockAlerts: true,
    stockAlertsAdminOnly: true,
    cierreReminder: true,
    silenceOsWhenVisible: true,
});

export function getNotificationPrefs() {
    try {
        const raw = globalThis.localStorage?.getItem(NOTIFICATION_PREFS_KEY);
        if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
        const parsed = JSON.parse(raw);
        return {
            stockAlerts: typeof parsed?.stockAlerts === 'boolean' ? parsed.stockAlerts : DEFAULT_NOTIFICATION_PREFS.stockAlerts,
            stockAlertsAdminOnly: typeof parsed?.stockAlertsAdminOnly === 'boolean' ? parsed.stockAlertsAdminOnly : DEFAULT_NOTIFICATION_PREFS.stockAlertsAdminOnly,
            cierreReminder: typeof parsed?.cierreReminder === 'boolean' ? parsed.cierreReminder : DEFAULT_NOTIFICATION_PREFS.cierreReminder,
            silenceOsWhenVisible: typeof parsed?.silenceOsWhenVisible === 'boolean' ? parsed.silenceOsWhenVisible : DEFAULT_NOTIFICATION_PREFS.silenceOsWhenVisible,
        };
    } catch {
        return { ...DEFAULT_NOTIFICATION_PREFS };
    }
}

export function saveNotificationPrefs(partial = {}) {
    const next = { ...getNotificationPrefs(), ...partial };
    try {
        globalThis.localStorage?.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(next));
    } catch {
        // Ignorar errores de cuota en storage privado
    }
    return next;
}

/**
 * Regla "Once-Crossed": detecta ÚNICAMENTE los productos vendidos en esta transacción
 * que acaban de cruzar de tener stock a agotarse (<= 0) o de stock normal a stock bajo.
 * Nunca escanea ni alerta por productos inactivos que ya estaban en 0 antes de la venta.
 */
export function detectNewlyCrossedStock(previousProducts = [], updatedProducts = [], soldItems = []) {
    if (!Array.isArray(updatedProducts) || updatedProducts.length === 0) {
        return { newlyOut: [], newlyLow: [] };
    }
    if (!Array.isArray(soldItems) || soldItems.length === 0) {
        return { newlyOut: [], newlyLow: [] };
    }

    const soldIds = new Set(
        soldItems
            .map((item) => item?.productId ?? item?.id)
            .filter((id) => id !== undefined && id !== null && id !== '')
            .map((id) => String(id))
    );
    if (soldIds.size === 0) return { newlyOut: [], newlyLow: [] };

    const prevById = new Map(
        (Array.isArray(previousProducts) ? previousProducts : [])
            .map((p) => [String(p?.id), p])
    );

    const newlyOut = [];
    const newlyLow = [];

    for (const after of updatedProducts) {
        if (!after || !soldIds.has(String(after.id))) continue;
        const before = prevById.get(String(after.id));
        if (!before) continue;

        const prevStock = Number(before.stock) || 0;
        const nextStock = Number(after.stock) || 0;

        if (prevStock > 0 && nextStock <= 0) {
            newlyOut.push(after);
        } else if (nextStock > 0 && isLowStockProduct(after) && !isLowStockProduct(before)) {
            newlyLow.push(after);
        }
    }

    return { newlyOut, newlyLow };
}
