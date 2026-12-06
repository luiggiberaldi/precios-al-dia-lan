import { describe, it, expect } from 'vitest';
import {
    getInventoryStockStatus,
    computeDaysRemaining,
    countInventoryStockBuckets,
} from '../../src/utils/inventoryStockStatus';

describe('inventoryStockStatus', () => {
    it('clasifica stock negativo, agotado en 0, bajo stock y normal', () => {
        expect(getInventoryStockStatus({ id: '1', stock: -2, lowStockAlert: 5 })).toBe('negative');
        expect(getInventoryStockStatus({ id: '2', stock: -15, lowStockAlert: 5 })).toBe('negative');
        expect(getInventoryStockStatus({ id: '3', stock: 0, lowStockAlert: 5 })).toBe('out');
        expect(getInventoryStockStatus({ id: '4', stock: 3, lowStockAlert: 5 })).toBe('low');
        expect(getInventoryStockStatus({ id: '5', stock: 18, lowStockAlert: 5 })).toBe('ok');
    });

    it('no alarma en amarillo un producto con stock positivo y >30 días de cobertura', () => {
        const product = { id: 'margarina', stock: 5, lowStockAlert: 5 };
        expect(getInventoryStockStatus(product, 70)).toBe('ok');
        expect(getInventoryStockStatus(product, 30)).toBe('low');
        expect(getInventoryStockStatus(product, 7)).toBe('low');
        expect(getInventoryStockStatus(product, null)).toBe('low');
    });

    it('calcula días restantes solo cuando hay stock positivo y velocidad > 0', () => {
        const velocity = { a: 0.5, b: 0, c: 2 };
        expect(computeDaysRemaining({ id: 'a', stock: 5 }, velocity)).toBe(10);
        expect(computeDaysRemaining({ id: 'b', stock: 5 }, velocity)).toBeNull();
        expect(computeDaysRemaining({ id: 'c', stock: 0 }, velocity)).toBeNull();
        expect(computeDaysRemaining({ id: 'c', stock: -4 }, velocity)).toBeNull();
    });

    it('cuenta correctamente los 3 grupos sin mezclar negativos, agotados ni cubiertos >30d', () => {
        const products = [
            { id: 'neg1', stock: -2, lowStockAlert: 5 },
            { id: 'neg2', stock: -15, lowStockAlert: 5 },
            { id: 'out1', stock: 0, lowStockAlert: 5 },
            { id: 'low1', stock: 4, lowStockAlert: 5 },
            { id: 'slow', stock: 5, lowStockAlert: 5 },
            { id: 'ok1', stock: 20, lowStockAlert: 5 },
        ];
        // 'slow' vende 0.05/día => 100 días de cobertura => no cuenta como bajo stock
        const velocity = { slow: 0.05, low1: 2 };
        expect(countInventoryStockBuckets(products, velocity)).toEqual({
            negativeCount: 2,
            outOfStockCount: 1,
            lowStockCount: 1,
        });
    });
});
