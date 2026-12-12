// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import ProductsTable from '../../src/components/Products/ProductsTable';

const sampleProducts = [
    { id: '1', name: 'Arroz Negativo 1kg', priceUsdt: 1.5, costUsd: 1.0, stock: -2, lowStockAlert: 5 },
    { id: '2', name: 'Harina Agotada 1kg', priceUsdt: 1.2, costUsd: 0.9, stock: 0, lowStockAlert: 5 },
    { id: '3', name: 'Sal Baja 1kg', priceUsdt: 1.0, costUsd: 0.7, stock: 3, lowStockAlert: 5 },
];

describe('ProductsTable', () => {
    let container;
    let root;

    afterEach(() => {
        if (root) act(() => root.unmount());
        if (container) container.remove();
        root = null;
        container = null;
    });

    const mount = (props = {}) => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        act(() => {
            root.render(
                <ProductsTable
                    products={sampleProducts}
                    categories={[]}
                    effectiveRate={100}
                    selectedIds={new Set()}
                    {...props}
                />,
            );
        });
    };

    it('muestra filas con badges Negativo, Agotado y Bajo', () => {
        mount({ canViewCost: true });
        expect(container.textContent).toContain('Arroz Negativo 1kg');
        expect(container.textContent).toContain('Negativo');
        expect(container.textContent).toContain('Agotado');
        expect(container.textContent).toContain('Bajo');
        expect(container.textContent).toContain('Costo / Margen');
    });

    it('oculta la columna Costo / Margen cuando canViewCost es false', () => {
        mount({ canViewCost: false });
        expect(container.textContent).not.toContain('Costo / Margen');
    });

    it('oculta las columnas Estado y Existencia cuando canViewStock es false', () => {
        mount({ canViewStock: false });
        expect(container.textContent).not.toContain('Estado');
        expect(container.textContent).not.toContain('Existencia');
        expect(container.textContent).not.toContain('uds');
        expect(container.textContent).not.toContain('Agotado');
        expect(container.textContent).not.toContain('Bajo');
    });

    it('dispara onSortColumn al tocar cabeceras ordenables', () => {
        const onSortColumn = vi.fn();
        mount({ onSortColumn });
        const buttons = Array.from(container.querySelectorAll('thead button'));
        const stockBtn = buttons.find((b) => b.textContent?.includes('Existencia'));
        expect(stockBtn).toBeTruthy();
        act(() => stockBtn.click());
        expect(onSortColumn).toHaveBeenCalledWith('stock');
    });
});
