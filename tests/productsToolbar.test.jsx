// @vitest-environment jsdom
import React, { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ProductsToolbar from '../src/components/Products/ProductsToolbar';

vi.mock('../src/context/ProductContext', () => ({
    useProductContext: () => ({
        inventoryFinancials: {
            totalRetailUsd: 40715.34,
            totalCostUsd: 25000,
            totalProfitUsd: 15715.34,
            marginPct: 38.6,
            markupPct: 62.9,
        },
        effectiveRate: 50,
        copEnabled: false,
        tasaCop: 0,
    }),
}));

describe('ProductsToolbar · cabecera responsiva de Inventario', () => {
    afterEach(() => cleanup());

    it('separa la franja de alertas, formatea miles (1.252) y ofrece resumen en móvil', () => {
        const handleSetActiveCategory = vi.fn();
        render(
            <ProductsToolbar
                products={[{ id: '1', name: 'Harina', barcode: '123' }]}
                categories={[{ id: 'todos', label: 'Todos' }]}
                activeCategory="todos"
                searchTerm=""
                selectedIds={new Set()}
                negativeCount={4}
                outOfStockCount={1252}
                lowStockCount={413}
                sortField="name"
                sortDir="asc"
                onChangeSort={vi.fn()}
                viewMode="grid"
                onChangeViewMode={vi.fn()}
                isCajero={false}
                canViewCost={true}
                categoryScrollRef={createRef()}
                handleSetSearchTerm={vi.fn()}
                onScanCode={vi.fn()}
                handleSetActiveCategory={handleSetActiveCategory}
                setSelectedIds={vi.fn()}
                setIsModalOpen={vi.fn()}
                setIsBulkPriceOpen={vi.fn()}
                setIsDeleteAllModalOpen={vi.fn()}
                setIsCategoryManagerOpen={vi.fn()}
                setIsStockBatchOpen={vi.fn()}
                onOpenMovements={vi.fn()}
                duplicateGroupCount={32}
                onOpenDuplicateMerge={vi.fn()}
                triggerHaptic={vi.fn()}
            />,
        );

        const strip = screen.getByTestId('inventory-alerts-strip');
        expect(strip.textContent).toContain('4 negativos');
        expect(strip.textContent).toContain('1.252 agotados');
        expect(strip.textContent).toContain('413 por agotarse');
        expect(strip.textContent).toContain('Fusionar duplicados (32)');

        const mobileToggle = screen.getByTestId('inventory-mobile-alerts-toggle');
        expect(mobileToggle.getAttribute('aria-expanded')).toBe('false');
        expect(mobileToggle.textContent).toContain('Alertas del inventario (4)');
        expect(mobileToggle.textContent).toContain('4 urgentes');

        fireEvent.click(mobileToggle);
        expect(mobileToggle.getAttribute('aria-expanded')).toBe('true');

        // Abrir selector de orden y confirmar términos de mostrador
        fireEvent.click(screen.getByRole('button', { name: 'Ordenar productos' }));
        expect(screen.getByText('Últimos modificados')).toBeTruthy();
        expect(screen.getByText('Menor existencia')).toBeTruthy();
        expect(screen.getByText('Mayor existencia')).toBeTruthy();
    });
});
