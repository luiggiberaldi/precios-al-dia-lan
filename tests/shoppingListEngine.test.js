import { describe, expect, it } from 'vitest';
import {
    buildWhatsAppShoppingText,
    computeShoppingTotals,
    computeSmartShoppingList,
    formatUnitsAsPackages,
} from '../src/utils/shoppingListEngine';

describe('shoppingListEngine — Lista de Compra Inteligente', () => {
    const sampleProducts = [
        {
            id: 'harina',
            name: 'Harina PAN 1kg',
            priceUsd: 1.5,
            costUsd: 1.1,
            unit: 'unidad',
            unitsPerPackage: 20,
            lowStockAlert: 5,
            totalStock: 0,
        },
        {
            id: 'arroz',
            name: 'Arroz Primor 1kg',
            priceUsd: 1.8,
            costUsd: 1.3,
            unit: 'unidad',
            unitsPerPackage: 24,
            lowStockAlert: 5,
            totalStock: 10,
        },
        {
            id: 'aceite',
            name: 'Aceite 1L',
            priceUsd: 3.2,
            costUsd: 2.5,
            unit: 'unidad',
            unitsPerPackage: 12,
            lowStockAlert: 4,
            totalStock: 60,
        },
        {
            id: 'viejo',
            name: 'Producto Dormido Viejo',
            priceUsd: 2.0,
            costUsd: 1.0,
            unit: 'unidad',
            unitsPerPackage: 1,
            lowStockAlert: 5,
            totalStock: 0,
        },
    ];

    it('prioriza urgentes por rotación real, aparta productos dormidos en 0 y sugiere en bultos', () => {
        const res = computeSmartShoppingList({
            products: sampleProducts,
            rotationByProductId: {
                harina: { sold30d: 90, salesCount: 40 }, // 3/día -> 7 días = 21 -> redondea a 2 bultos (40)
                arroz: { sold30d: 90, salesCount: 35 },  // 3/día -> quedan 10 -> ~3.3 días -> soon (comprar pronto)
                aceite: { sold30d: 30, salesCount: 15 }, // 1/día -> quedan 60 -> 60 días -> NO entra en lista
            },
            targetDays: 7,
        });

        expect(res.rotationSource).toBe('server_30d');
        expect(res.items.map((i) => i.id)).toEqual(['harina', 'arroz']);
        expect(res.items[0].urgency).toBe('urgent');
        expect(res.items[0].suggestedUnits).toBe(40); // 2 bultos de 20
        expect(res.items[1].urgency).toBe('soon');
        expect(res.dormantOutOfStock.map((d) => d.id)).toEqual(['viejo']);
    });

    it('calcula totales en USD y Bs con precisión y arma mensaje limpio de WhatsApp', () => {
        const items = [
            { id: 'harina', name: 'Harina PAN 1kg', urgency: 'urgent', unitsPerPackage: 20, unit: 'unidad', orderQty: 40, unitCostUsd: 1.1 },
            { id: 'sal', name: 'Sal 1kg', urgency: 'soon', unitsPerPackage: 1, unit: 'unidad', orderQty: 5, unitCostUsd: 0.6 },
        ];
        const totals = computeShoppingTotals(items, 100);
        expect(totals.totalUsd).toBe(47);
        expect(totals.totalBs).toBe(4700);

        expect(formatUnitsAsPackages(40, 20, 'ud')).toBe('2 bultos (40 ud)');

        const text = buildWhatsAppShoppingText(items, { targetDays: 7, bcvRate: 100, accountName: 'Bodega Central' });
        expect(text).toContain('Bodega Central');
        expect(text).toContain('Harina PAN 1kg — 2 bultos (40 ud) [URGENTE]');
        expect(text).toContain('Sal 1kg — 5 ud');
        expect(text).toContain('$47,00');
    });

    it('excluye productos lentos con más de 7 días de cobertura aunque estén bajo el mínimo fijo', () => {
        const res = computeSmartShoppingList({
            products: [
                { id: 'lento', name: 'Mayonesa Lenta', priceUsd: 3, costUsd: 2, unit: 'unidad', unitsPerPackage: 1, lowStockAlert: 5, totalStock: 5 },
                { id: 'rapido', name: 'Arroz Rápido', priceUsd: 2, costUsd: 1.5, unit: 'unidad', unitsPerPackage: 1, lowStockAlert: 5, totalStock: 4 },
            ],
            rotationByProductId: {
                lento: { sold30d: 2, salesCount: 2 },   // 0.067/día -> 5 ud alcanzan para 75 días -> NO debe salir
                rapido: { sold30d: 30, salesCount: 15 }, // 1/día -> 4 ud alcanzan para 4 días -> SÍ debe salir
            },
            targetDays: 7,
        });
        expect(res.items.map((i) => i.id)).toEqual(['rapido']);
    });

    it('funciona como respaldo por mínimos si aún no hay historial de ventas', () => {
        const res = computeSmartShoppingList({
            products: sampleProducts,
            rotationByProductId: null,
            recentSales: [],
            targetDays: 7,
        });
        expect(res.rotationSource).toBe('threshold_only');
        expect(res.items.map((i) => i.id)).toContain('harina');
        expect(res.items.map((i) => i.id)).toContain('viejo');
    });
});
