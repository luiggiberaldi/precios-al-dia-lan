import { useCallback, useRef } from 'react';
import { formatGranelDisplay, getGranelUnitMode, isGranelProduct } from '../utils/granel';
import { detectNewlyCrossedStock, getNotificationPrefs } from '../utils/notificationPrefs';
import { showToast } from '../components/Toast';
import { playSound } from '../utils/soundEngine';
import { useAuthStore } from './store/useAuthStore';
import { can as canPerm, PERMISSIONS } from '../security/permissions';

const getLocalISODate = (d = new Date()) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const fmtBs = (n) => new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
}).format(Number(n) || 0);

function isAppCurrentlyVisible() {
    if (typeof document === 'undefined') return true;
    return document.visibilityState === 'visible';
}

function canReceiveInventoryAlerts() {
    try {
        const state = useAuthStore.getState?.();
        const user = state?.usuarioActivo;
        // Sin login por usuario activo (modo estación única), el dueño opera directo.
        if (!user) return true;
        if (user.rol === 'ADMIN' || user.rol === 'DUENO' || user.role === 'ADMIN') return true;
        return Boolean(canPerm(user, PERMISSIONS.PRODUCTS_EDIT) || canPerm(user, PERMISSIONS.INVENTORY_ADJUST));
    } catch {
        return true;
    }
}

/**
 * Hook de notificaciones 3.0 — cero spam, solo eventos accionables y respeto al foco de caja.
 */
export function useNotifications() {
    const permissionRef = useRef(
        typeof window !== 'undefined' && 'Notification' in window
            ? Notification.permission
            : 'denied'
    );

    const requestPermission = useCallback(async () => {
        if (!('Notification' in window)) return false;
        if (Notification.permission === 'granted') {
            permissionRef.current = 'granted';
            return true;
        }
        const result = await Notification.requestPermission();
        permissionRef.current = result;
        return result === 'granted';
    }, []);

    const sendOs = useCallback((title, body, tag) => {
        if (typeof window === 'undefined' || !('Notification' in window)) return;
        if (permissionRef.current !== 'granted' && Notification.permission !== 'granted') return;
        try {
            new Notification(title, {
                body,
                icon: '/logo.png',
                badge: '/logo.png',
                tag,
                silent: false,
            });
        } catch (e) {
            if (import.meta.env?.DEV) {
                console.warn('[useNotifications] sendOs falló (probable SW-only env):', e);
            }
        }
    }, []);

    const dispatchAlert = useCallback(({ title, body, tag, toastType = 'warning', toastText = null }) => {
        const prefs = getNotificationPrefs();
        if (isAppCurrentlyVisible() && prefs.silenceOsWhenVisible) {
            showToast(toastText || `${title}: ${body}`, toastType);
            return;
        }
        sendOs(title, body, tag);
    }, [sendOs]);

    // ── 1. Stock recién agotado / bajo (regla Once-Crossed solo en productos vendidos) ──
    const notifyLowStock = useCallback((updatedProducts, options = {}) => {
        const prefs = getNotificationPrefs();
        if (!prefs.stockAlerts) return;
        if (prefs.stockAlertsAdminOnly && !canReceiveInventoryAlerts()) return;

        const { previousProducts, soldItems } = options || {};
        // Si no vienen previousProducts + soldItems, nunca escaneamos el catálogo entero
        // (evita el viejo bug de "1248 Productos Agotados" tras cada venta).
        if (!Array.isArray(previousProducts) || !Array.isArray(soldItems) || soldItems.length === 0) {
            return;
        }

        const { newlyOut, newlyLow } = detectNewlyCrossedStock(previousProducts, updatedProducts, soldItems);
        if (newlyOut.length === 0 && newlyLow.length === 0) return;

        playSound('warning');

        const stockText = (p) => isGranelProduct(p)
            ? formatGranelDisplay(p.stock, p, getGranelUnitMode())
            : `${Number(p.stock) || 0} ${(Number(p.stock) || 0) === 1 ? 'unidad' : 'unidades'}`;

        if (newlyOut.length === 1) {
            const p = newlyOut[0];
            dispatchAlert({
                title: 'Producto recién agotado',
                body: `${p.name} se quedó sin mercancía tras esta venta.`,
                tag: `agotado-${p.id}`,
                toastType: 'warning',
                toastText: `Se agotó ${p.name} (sin mercancía)`,
            });
        } else if (newlyOut.length > 1) {
            const names = newlyOut.slice(0, 3).map(p => p.name).join(', ');
            const extra = newlyOut.length > 3 ? ` y ${newlyOut.length - 3} más` : '';
            dispatchAlert({
                title: `${newlyOut.length} productos recién agotados`,
                body: `${names}${extra}`,
                tag: 'agotado-batch',
                toastType: 'warning',
                toastText: `Se agotaron ${newlyOut.length} productos: ${names}${extra}`,
            });
        }

        if (newlyLow.length === 1) {
            const p = newlyLow[0];
            dispatchAlert({
                title: 'Poca mercancía',
                body: `${p.name} bajó a ${stockText(p)}.`,
                tag: `low-stock-${p.id}`,
                toastType: 'info',
                toastText: `Poca mercancía: ${p.name} (${stockText(p)})`,
            });
        } else if (newlyLow.length > 1) {
            const names = newlyLow.slice(0, 3).map(p => `${p.name} (${stockText(p)})`).join(', ');
            const extra = newlyLow.length > 3 ? ` y ${newlyLow.length - 3} más` : '';
            dispatchAlert({
                title: `${newlyLow.length} productos con poca mercancía`,
                body: `${names}${extra}`,
                tag: 'low-stock-batch',
                toastType: 'info',
                toastText: `Poca mercancía en ${newlyLow.length} productos: ${names}${extra}`,
            });
        }
    }, [dispatchAlert]);

    // ── 2. Venta completada ──────────────────────────────────────────────────
    // La caja ya confirma cada venta en pantalla (toast + sonido + SaleSuccessOverlay).
    // No se dispara notificación de Windows para evitar tapar el botón COBRAR y generar fatiga.
    const notifySaleComplete = useCallback(() => {}, []);

    // ── 3. Cierre de caja (7pm+) con resumen real ────────────────────────────
    const notifyCierrePendiente = useCallback(({ salesCount, totalUsd, totalBs, totalDeudas, deudasCount } = {}) => {
        const prefs = getNotificationPrefs();
        if (!prefs.cierreReminder) return;
        if (!salesCount || salesCount === 0) return;

        const now = new Date();
        if (now.getHours() < 19) return;

        const todayStr = getLocalISODate(now);
        try {
            if (globalThis.localStorage?.getItem('cierre_notified_date') === todayStr) return;
            globalThis.localStorage?.setItem('cierre_notified_date', todayStr);
        } catch {
            // Continuar si storage no está disponible
        }

        const deudaLine = totalDeudas > 0
            ? ` · $${Number(totalDeudas).toFixed(2)} en ${deudasCount || ''} fiada${(deudasCount || 1) !== 1 ? 's' : ''}`
            : '';

        dispatchAlert({
            title: `Cierre de Caja — ${salesCount} venta${salesCount !== 1 ? 's' : ''}`,
            body: `$${Number(totalUsd || 0).toFixed(2)} · Bs ${fmtBs(totalBs)}${deudaLine}`,
            tag: 'cierre-pendiente',
            toastType: 'info',
            toastText: `Recuerda cerrar caja: ${salesCount} venta${salesCount !== 1 ? 's' : ''} ($${Number(totalUsd || 0).toFixed(2)})`,
        });
    }, [dispatchAlert]);

    return {
        requestPermission,
        notifyLowStock,
        notifySaleComplete,
        notifyCierrePendiente,
    };
}
