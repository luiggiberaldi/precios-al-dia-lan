import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useProductSorting } from '../src/hooks/useProductSorting';
import { useProductFiltering } from '../src/hooks/useProductFiltering';
import { applyProductFormEdit } from '../src/utils/productProcessor';

describe('Ordenamiento y persistencia de Inventario', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('arranca en orden alfabético A–Z y guarda la preferencia elegida', () => {
        const { result, unmount } = renderHook(() => useProductSorting());
        expect(result.current.sortField).toBe('name');
        expect(result.current.sortDir).toBe('asc');

        act(() => {
            result.current.handleSort('updatedAt', () => {});
        });
        expect(result.current.sortField).toBe('updatedAt');
        expect(result.current.sortDir).toBe('desc');
        unmount();

        const { result: reloaded } = renderHook(() => useProductSorting());
        expect(reloaded.current.sortField).toBe('updatedAt');
        expect(reloaded.current.sortDir).toBe('desc');
    });

    it('ordena por updatedAt y createdAt descendente con desempate A–Z', () => {
        const products = [
            { id: '1', name: 'Zanahoria', priceUsdt: 1, stock: 5, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' },
            { id: '2', name: 'Arroz', priceUsdt: 2, stock: 5, createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-05T10:00:00Z' },
            { id: '3', name: 'Café', priceUsdt: 3, stock: 5, createdAt: '2026-12-03T10:00:00Z', updatedAt: '2026-12-03T10:00:00Z' },
        ];

        const { result: byUpdated } = renderHook(() => useProductFiltering(products, '', 'todos', 'updatedAt', 'desc', 50));
        expect(byUpdated.current.filteredProducts.map(p => p.id)).toEqual(['2', '3', '1']);

        const { result: byCreated } = renderHook(() => useProductFiltering(products, '', 'todos', 'createdAt', 'desc', 50));
        expect(byCreated.current.filteredProducts.map(p => p.id)).toEqual(['3', '2', '1']);

        const { result: byName } = renderHook(() => useProductFiltering(products, '', 'todos', 'name', 'asc', 50));
        expect(byName.current.filteredProducts.map(p => p.id)).toEqual(['2', '3', '1']);
    });

    it('applyProductFormEdit registra updatedAt automáticamente', () => {
        const before = { id: 'p1', name: 'Harina', priceUsd: 1.5, stock: 10 };
        const edited = applyProductFormEdit(before, { name: 'Harina PAN', priceUsd: 1.6 }, { stockTouched: false });
        expect(typeof edited.updatedAt).toBe('string');
        expect(Number.isFinite(Date.parse(edited.updatedAt))).toBe(true);
        expect(edited.stock).toBe(10);
    });
});
