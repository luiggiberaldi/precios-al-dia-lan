/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CategoryBar from '../src/components/Sales/CategoryBar';
import SearchBar from '../src/components/Sales/SearchBar';

const THREE_LEVEL_PRODUCT = {
    id: 'galleta-3',
    name: 'Galleta Maria Ital 150 Gr',
    category: 'viveres',
    priceUsdt: 40,
    unitPriceUsd: 0.75,
    unitsPerPackage: 100,
    stock: 200,
    presentations: [
        { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, factorToBase: 1, sellable: true, priceUsd: 0.75 },
        { id: 'mid', level: 2, name: 'Paquete', containsQty: 10, factorToBase: 10, sellable: true, priceUsd: 4.5 },
        { id: 'pack', level: 3, name: 'Caja', containsQty: 10, factorToBase: 100, sellable: true, priceUsd: 40 },
    ],
};

describe('Caja — producto con 3 presentaciones', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('CategoryBar muestra los 3 botones directos empezando por Unidad y precio en Bs /ud', () => {
        const addToCart = vi.fn();
        render(
            <CategoryBar
                selectedCategory="todos"
                setSelectedCategory={vi.fn()}
                filteredByCategory={[THREE_LEVEL_PRODUCT]}
                products={[THREE_LEVEL_PRODUCT]}
                addToCart={addToCart}
                effectiveRate={937.36}
            />
        );

        const unitBtn = screen.getByTestId('pos-level-btn-galleta-3-unit');
        const midBtn = screen.getByTestId('pos-level-btn-galleta-3-mid');
        const packBtn = screen.getByTestId('pos-level-btn-galleta-3-pack');

        expect(unitBtn.textContent).toContain('Unidad');
        expect(unitBtn.textContent).toContain('$0.75');
        expect(midBtn.textContent).toContain('Paq ×10');
        expect(midBtn.textContent).toContain('$4.50');
        expect(packBtn.textContent).toContain('Caja ×100');
        expect(packBtn.textContent).toContain('$40.00');
        expect(screen.getByText(/\/ud/)).toBeTruthy();

        fireEvent.click(midBtn);
        expect(addToCart).toHaveBeenCalledWith(THREE_LEVEL_PRODUCT, null, 'mid');
    });

    it('CategoryBar atenúa y deshabilita Paquete y Caja cuando solo quedan 5 unidades', () => {
        const addToCart = vi.fn();
        const lowStockProduct = { ...THREE_LEVEL_PRODUCT, stock: 5 };
        render(
            <CategoryBar
                selectedCategory="todos"
                setSelectedCategory={vi.fn()}
                filteredByCategory={[lowStockProduct]}
                products={[lowStockProduct]}
                addToCart={addToCart}
                effectiveRate={937.36}
            />
        );

        const unitBtn = screen.getByTestId('pos-level-btn-galleta-3-unit');
        const midBtn = screen.getByTestId('pos-level-btn-galleta-3-mid');
        const packBtn = screen.getByTestId('pos-level-btn-galleta-3-pack');

        expect(unitBtn.disabled).toBe(false);
        expect(midBtn.disabled).toBe(true);
        expect(packBtn.disabled).toBe(true);
    });

    it('SearchBar muestra Desde $0.75 en desplegable y selector centrado con atajos 1/2/3 y Esc', () => {
        const addToCart = vi.fn();
        const setHierarchyPending = vi.fn();
        const lowStockProduct = { ...THREE_LEVEL_PRODUCT, stock: 15 };

        render(
            <SearchBar
                searchTerm="galleta"
                onSearchChange={vi.fn()}
                onKeyDown={vi.fn()}
                searchResults={[lowStockProduct]}
                selectedIndex={0}
                setSelectedIndex={vi.fn()}
                effectiveRate={937.36}
                addToCart={addToCart}
                hierarchyPending={lowStockProduct}
                setHierarchyPending={setHierarchyPending}
            />
        );

        // Desplegable: muestra Desde $0.75 y los nombres de las 3 presentaciones
        expect(screen.getByText(/Desde/)).toBeTruthy();
        expect(screen.getByText('Unidad · Paquete · Caja')).toBeTruthy();

        // Modal centrado: Caja (×100) queda deshabilitada porque solo hay 15 uds
        expect(screen.getByTestId('hierarchy-picker-modal')).toBeTruthy();
        expect(screen.getByTestId('hierarchy-option-unit').disabled).toBe(false);
        expect(screen.getByTestId('hierarchy-option-mid').disabled).toBe(false);
        expect(screen.getByTestId('hierarchy-option-pack').disabled).toBe(true);

        // Atajo de teclado "2" agrega Paquete (mid)
        fireEvent.keyDown(window, { key: '2' });
        expect(addToCart).toHaveBeenCalledWith(lowStockProduct, null, 'mid');

        // Atajo de teclado "Escape" cierra el selector
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(setHierarchyPending).toHaveBeenCalledWith(null);
    });
});
