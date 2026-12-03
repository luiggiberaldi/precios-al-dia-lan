/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    computeSmartStockAlerts,
    dispatchSmartStockNavigation,
    consumePendingSmartStockFilter,
    SMART_FILTER_EVENT,
} from '../../src/utils/smartStockAlerts';

const NOW = new Date('2026-12-03T15:00:00.000Z').getTime();
const daysAgo = (d) => new Date(NOW - d * 24 * 60 * 60 * 1000).toISOString();

describe('smartStockAlerts — arnés y guardarraíles', () => {
    beforeEach(() => {
        sessionStorage.clear();
    });

    it('negocio nuevo sin ventas recientes no dispara falsas alertas', () => {
        const products = [
            { id: 'p1', name: 'Harina PAN', stock: 0, lowStockAlert: 5 },
            { id: 'p2', name: 'Arroz', stock: 2, lowStockAlert: 5 },
        ];
        const res = computeSmartStockAlerts(products, [], { nowMs: NOW });
        expect(res.hasRecentSales).toBe(false);
        expect(res.outOfStockProducts).toEqual([]);
        expect(res.lowStockProducts).toEqual([]);
        expect(res.dormantOutOfStockCount).toBe(1);
    });

    it('filtra productos viejos/inactivos, ventas > 30 días y ventas anuladas', () => {
        const products = [
            { id: 'p_activo', name: 'Harina PAN', stock: 0, lowStockAlert: 5 },
            { id: 'p_viejo', name: 'Jabon Viejo 2024', stock: 0, lowStockAlert: 5 },
            { id: 'p_anulado', name: 'Refresco Anulado', stock: 0, lowStockAlert: 5 },
            { id: 'p_45d', name: 'Producto Hace 45d', stock: 0, lowStockAlert: 5 },
        ];
        const sales = [
            {
                id: 's1', tipo: 'VENTA', status: 'COMPLETADA', timestamp: daysAgo(2),
                items: [{ productId: 'p_activo', name: 'Harina PAN', qty: 10, priceUsd: 1.5 }],
            },
            {
                id: 's2', tipo: 'VENTA', status: 'ANULADA', timestamp: daysAgo(1),
                items: [{ productId: 'p_anulado', name: 'Refresco Anulado', qty: 5, priceUsd: 2 }],
            },
            {
                id: 's3', tipo: 'VENTA', status: 'COMPLETADA', timestamp: daysAgo(45),
                items: [{ productId: 'p_45d', name: 'Producto Hace 45d', qty: 20, priceUsd: 1 }],
            },
        ];

        const res = computeSmartStockAlerts(products, sales, { nowMs: NOW });
        expect(res.hasRecentSales).toBe(true);
        expect(res.outOfStockProducts.map((p) => p.id)).toEqual(['p_activo']);
        expect(res.dormantOutOfStockCount).toBe(3);
    });

    it('ordena sin stock por mayor rotación (ABC) y no corta artificialmente en 6', () => {
        const products = Array.from({ length: 8 }, (_, i) => ({
            id: `p${i + 1}`,
            name: `Prod ${i + 1}`,
            stock: 0,
            lowStockAlert: 5,
        }));
        const sales = products.map((p, i) => ({
            id: `s${i}`,
            tipo: 'VENTA',
            timestamp: daysAgo(3),
            items: [{ productId: p.id, name: p.name, qty: (i + 1) * 5, priceUsd: 1 }],
        }));

        const res = computeSmartStockAlerts(products, sales, { nowMs: NOW });
        expect(res.outOfStockProducts).toHaveLength(8);
        expect(res.outOfStockProducts[0].id).toBe('p8'); // 40 uds vendidas
        expect(res.outOfStockProducts[0]._rotation.soldQty).toBe(40);
        expect(res.outOfStockProducts[7].id).toBe('p1'); // 5 uds vendidas
    });

    it('detecta stock bajo por cobertura <= 3 días aunque supere el mínimo fijo, sin falsos positivos de baja rotación', () => {
        const products = [
            // Stock 8 (> min 5), pero vende 90 en 30d (3/día) -> cobertura 2.7 días <= 3 => ALERTA
            { id: 'p_rapido', name: 'Coca-Cola 2L', stock: 8, lowStockAlert: 5 },
            // Stock 3 (<= min 5), vendió 3 en 30d => ALERTA por umbral
            { id: 'p_umbral', name: 'Aceite 1L', stock: 3, lowStockAlert: 5 },
            // Stock 10, vendió solo 1 en 30d => NO debe alertar
            { id: 'p_sano', name: 'Sal 1kg', stock: 10, lowStockAlert: 5 },
        ];
        const sales = [
            {
                id: 's1', tipo: 'VENTA', timestamp: daysAgo(1),
                items: [
                    { productId: 'p_rapido', name: 'Coca-Cola 2L', qty: 90, priceUsd: 2 },
                    { productId: 'p_umbral', name: 'Aceite 1L', qty: 3, priceUsd: 3 },
                    { productId: 'p_sano', name: 'Sal 1kg', qty: 1, priceUsd: 1 },
                ],
            },
        ];

        const res = computeSmartStockAlerts(products, sales, { nowMs: NOW });
        expect(res.lowStockProducts.map((p) => p.id)).toEqual(['p_rapido', 'p_umbral']);
        expect(res.lowStockProducts[0]._rotation.reason).toBe('coverage');
        expect(res.lowStockProducts[0]._rotation.coverageDays).toBeLessThanOrEqual(3);
        expect(res.lowStockProducts[1]._rotation.reason).toBe('threshold');
    });

    it('ignora ítems de avance/venta libre, cantidades corruptas y fechas inválidas sin romper', () => {
        const products = [{ id: 'p1', name: 'Pan', stock: 0, lowStockAlert: 5 }];
        const sales = [
            { id: 'bad1', tipo: 'VENTA', timestamp: 'fecha-rota', items: [{ productId: 'p1', qty: 5 }] },
            {
                id: 'bad2', tipo: 'VENTA', timestamp: daysAgo(1),
                items: [
                    { productId: 'p1', qty: -3 },
                    { productId: 'p1', qty: NaN },
                    { productId: 'p1', qty: 5, isCashAdvance: true },
                    { productId: 'p1', qty: 5, isVentaLibre: true },
                ],
            },
            { id: 'gasto', tipo: 'GASTO', timestamp: daysAgo(1), items: [{ productId: 'p1', qty: 10 }] },
        ];

        const res = computeSmartStockAlerts(products, sales, { nowMs: NOW });
        expect(res.hasRecentSales).toBe(false);
        expect(res.outOfStockProducts).toEqual([]);
    });

    it('dispatchSmartStockNavigation persiste, emite evento y navega a catalogo', () => {
        const onNavigate = vi.fn();
        const eventSpy = vi.fn();
        window.addEventListener(SMART_FILTER_EVENT, eventSpy);

        dispatchSmartStockNavigation({
            mode: 'out',
            products: [{ id: 'p8' }, { id: 'p3' }],
            onNavigate,
        });

        expect(onNavigate).toHaveBeenCalledWith('catalogo');
        expect(eventSpy).toHaveBeenCalledTimes(1);

        const pending = consumePendingSmartStockFilter();
        expect(pending?.mode).toBe('out');
        expect(pending?.ids).toEqual(['p8', 'p3']);
        // Se consume una sola vez
        expect(consumePendingSmartStockFilter()).toBeNull();

        window.removeEventListener(SMART_FILTER_EVENT, eventSpy);
    });
});
