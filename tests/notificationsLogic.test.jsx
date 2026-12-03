// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
    detectNewlyCrossedStock,
    getNotificationPrefs,
    saveNotificationPrefs,
    NOTIFICATION_PREFS_KEY,
} from '../src/utils/notificationPrefs';

const showToastMock = vi.fn();
vi.mock('../src/components/Toast', () => ({
    showToast: (...args) => showToastMock(...args),
}));

const authState = { usuarioActivo: null };
vi.mock('../src/hooks/store/useAuthStore', () => ({
    useAuthStore: { getState: () => authState },
}));

const { useNotifications } = await import('../src/hooks/useNotifications');

describe('notificationPrefs · detección Once-Crossed', () => {
    it('ignora productos que ya estaban en 0 antes de la venta (mata spam de 1248 agotados)', () => {
        const previous = [
            { id: '1', name: 'Margarina Vieja', stock: 0, lowStockAlert: 5 },
            { id: '2', name: 'Harina Pan', stock: 1, lowStockAlert: 5 },
            { id: '3', name: 'Arroz Primor', stock: 6, lowStockAlert: 5 },
        ];
        const updated = [
            { id: '1', name: 'Margarina Vieja', stock: 0, lowStockAlert: 5 },
            { id: '2', name: 'Harina Pan', stock: 0, lowStockAlert: 5 },
            { id: '3', name: 'Arroz Primor', stock: 4, lowStockAlert: 5 },
        ];
        const soldItems = [{ productId: '2', qty: 1 }, { productId: '3', qty: 2 }];

        const { newlyOut, newlyLow } = detectNewlyCrossedStock(previous, updated, soldItems);
        expect(newlyOut.map(p => p.id)).toEqual(['2']);
        expect(newlyLow.map(p => p.id)).toEqual(['3']);
    });

    it('no repite alerta de stock bajo si el producto ya estaba en stock bajo antes de la venta', () => {
        const previous = [{ id: '3', name: 'Arroz Primor', stock: 4, lowStockAlert: 5 }];
        const updated = [{ id: '3', name: 'Arroz Primor', stock: 3, lowStockAlert: 5 }];
        const { newlyOut, newlyLow } = detectNewlyCrossedStock(previous, updated, [{ productId: '3', qty: 1 }]);
        expect(newlyOut).toEqual([]);
        expect(newlyLow).toEqual([]);
    });
});

describe('useNotifications · canal inteligente y cero spam en caja', () => {
    let osNotificationSpy;

    beforeEach(() => {
        localStorage.removeItem(NOTIFICATION_PREFS_KEY);
        localStorage.removeItem('cierre_notified_date');
        showToastMock.mockReset();
        authState.usuarioActivo = null;
        osNotificationSpy = vi.fn();
        globalThis.Notification = Object.assign(osNotificationSpy, {
            permission: 'granted',
            requestPermission: vi.fn(async () => 'granted'),
        });
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => 'visible',
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('no dispara notificación de Windows al completar una venta (evita tapar COBRAR)', () => {
        const { result } = renderHook(() => useNotifications());
        result.current.notifySaleComplete({ saleNumber: 12, totalUsd: 5, totalBs: 5000 });
        expect(osNotificationSpy).not.toHaveBeenCalled();
        expect(showToastMock).not.toHaveBeenCalled();
    });

    it('con la app visible usa toast interno en vez de notificación de Windows cuando un producto vendido se agota', () => {
        const { result } = renderHook(() => useNotifications());
        result.current.notifyLowStock(
            [{ id: 'p1', name: 'Harina Pan', stock: 0, lowStockAlert: 5 }],
            {
                previousProducts: [{ id: 'p1', name: 'Harina Pan', stock: 1, lowStockAlert: 5 }],
                soldItems: [{ productId: 'p1', qty: 1 }],
            },
        );
        expect(osNotificationSpy).not.toHaveBeenCalled();
        expect(showToastMock).toHaveBeenCalledWith(expect.stringContaining('Harina Pan'), 'warning');
    });

    it('con la app minimizada/oculta sí envía notificación de Windows', () => {
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => 'hidden',
        });
        const { result } = renderHook(() => useNotifications());
        result.current.notifyLowStock(
            [{ id: 'p1', name: 'Harina Pan', stock: 0, lowStockAlert: 5 }],
            {
                previousProducts: [{ id: 'p1', name: 'Harina Pan', stock: 1, lowStockAlert: 5 }],
                soldItems: [{ productId: 'p1', qty: 1 }],
            },
        );
        expect(osNotificationSpy).toHaveBeenCalledTimes(1);
        expect(osNotificationSpy.mock.calls[0][0]).toContain('agotado');
    });

    it('oculta alertas de stock a un cajero cuando stockAlertsAdminOnly está activo', () => {
        authState.usuarioActivo = { id: 'u2', rol: 'CAJERO', permisos: [] };
        const { result } = renderHook(() => useNotifications());
        result.current.notifyLowStock(
            [{ id: 'p1', name: 'Harina Pan', stock: 0, lowStockAlert: 5 }],
            {
                previousProducts: [{ id: 'p1', name: 'Harina Pan', stock: 1, lowStockAlert: 5 }],
                soldItems: [{ productId: 'p1', qty: 1 }],
            },
        );
        expect(showToastMock).not.toHaveBeenCalled();
        expect(osNotificationSpy).not.toHaveBeenCalled();
    });

    it('guarda y lee preferencias de notificaciones correctamente', () => {
        expect(getNotificationPrefs().silenceOsWhenVisible).toBe(true);
        saveNotificationPrefs({ stockAlerts: false, cierreReminder: false });
        expect(getNotificationPrefs()).toMatchObject({
            stockAlerts: false,
            cierreReminder: false,
            silenceOsWhenVisible: true,
        });
    });
});
