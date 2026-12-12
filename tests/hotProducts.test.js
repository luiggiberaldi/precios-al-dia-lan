import { describe, it, expect, beforeEach } from 'vitest';
import {
    bumpHot,
    readHotCounts,
    sortByHot,
    topHotProducts,
    sortProductsBySalesAndName,
    topSellingProducts,
} from '../src/utils/hotProducts';

const P = [
    { id: 'a', name: 'A', stock: 5 },
    { id: 'b', name: 'B', stock: 5 },
    { id: 'c', name: 'C', stock: 0 },
];

describe('más vendidos', () => {
    beforeEach(() => localStorage.removeItem('pos_hot_counts'));
    it('sin ventas conserva el orden', () => expect(sortByHot(P).map(p => p.id)).toEqual(['a', 'b', 'c']));
    it('los más agregados van primero', () => {
        bumpHot('b'); bumpHot('b'); bumpHot('c');
        expect(readHotCounts()).toEqual({ b: 2, c: 1 });
        expect(sortByHot(P).map(p => p.id)).toEqual(['b', 'c', 'a']);
    });
    it('frecuentes: solo con ventas y con stock', () => {
        bumpHot('b'); bumpHot('c');
        expect(topHotProducts(P).map(p => p.id)).toEqual(['b']);
    });
    it('sin ventas no hay frecuentes', () => expect(topHotProducts(P)).toEqual([]));

    it('sortProductsBySalesAndName ordena igual sin importar el orden del array original', () => {
        const listPc = [
            { id: '1', name: 'Zanahoria', stock: 5 },
            { id: '2', name: 'Arroz', stock: 5 },
            { id: '3', name: 'Harina PAN', stock: 5 },
        ];
        const listPhone = [
            { id: '3', name: 'Harina PAN', stock: 5 },
            { id: '1', name: 'Zanahoria', stock: 5 },
            { id: '2', name: 'Arroz', stock: 5 },
        ];
        const velocityMap = { '3': 4.5 }; // Harina PAN es la más vendida en tienda

        expect(sortProductsBySalesAndName(listPc, { velocityMap }).map(p => p.id)).toEqual(['3', '2', '1']);
        expect(sortProductsBySalesAndName(listPhone, { velocityMap }).map(p => p.id)).toEqual(['3', '2', '1']);
    });

    it('topSellingProducts combina velocidad real de ventas y clics frecuentes con stock > 0', () => {
        const items = [
            { id: '1', name: 'Refresco', stock: 0 },
            { id: '2', name: 'Café', stock: 4 },
            { id: '3', name: 'Queso', stock: 2 },
            { id: '4', name: 'Sal', stock: 10 },
        ];
        bumpHot('2');
        const result = topSellingProducts(items, 6, { velocityMap: { '1': 10, '3': 2.5 } });
        expect(result.map(p => p.id)).toEqual(['3', '2']);
    });
});
