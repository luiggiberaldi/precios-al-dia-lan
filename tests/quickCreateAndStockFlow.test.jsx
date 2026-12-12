import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StockZeroConfirmModal from '../src/components/Products/StockZeroConfirmModal';
import QuickStockRescueModal from '../src/components/Sales/QuickStockRescueModal';
import QuickCreateProductModal from '../src/components/Sales/QuickCreateProductModal';
import ProductFormQuick from '../src/components/Products/ProductFormQuick';
import SearchBar from '../src/components/Sales/SearchBar';

vi.mock('../src/utils/catalogLock', () => ({
    persistCatalogLocked: vi.fn(async ({ local }) => local),
}));

vi.mock('../src/components/Toast', () => ({
    showToast: vi.fn(),
}));

vi.mock('../src/context/ProductContext', () => ({
    useProductContext: () => ({ products: [], setCategories: vi.fn() }),
}));

describe('Flujo acelerado: stock 0, vista compacta y crear-y-vender', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.clearAllMocks();
    });

    it('StockZeroConfirmModal permite poner stock y guardar en 1 paso o guardar en 0', () => {
        const onConfirmWithStock = vi.fn();
        const onConfirmZero = vi.fn();
        const onCancel = vi.fn();

        render(
            <StockZeroConfirmModal
                isOpen={true}
                productName="Harina PAN 1kg"
                onConfirmWithStock={onConfirmWithStock}
                onConfirmZero={onConfirmZero}
                onCancel={onCancel}
            />,
        );

        const input = screen.getByTestId('stock-zero-quick-input');
        fireEvent.change(input, { target: { value: '12' } });
        fireEvent.click(screen.getByTestId('stock-zero-apply-btn'));
        expect(onConfirmWithStock).toHaveBeenCalledWith(12);

        fireEvent.click(screen.getByTestId('stock-zero-keep-btn'));
        expect(onConfirmZero).toHaveBeenCalledTimes(1);
    });

    it('QuickStockRescueModal suma existencias y confirma para agregar al carrito', () => {
        const product = { id: 'p-1', name: 'Refresco 2L', stock: 0, packagingType: 'suelto' };
        const onConfirm = vi.fn();

        render(
            <QuickStockRescueModal
                product={product}
                onConfirm={onConfirm}
                onClose={vi.fn()}
            />,
        );

        const input = screen.getByTestId('quick-stock-rescue-input');
        expect(input.value).toBe('1');
        fireEvent.change(input, { target: { value: '6' } });
        fireEvent.click(screen.getByTestId('quick-stock-rescue-submit'));

        expect(onConfirm).toHaveBeenCalledWith(product, 6);
    });

    it('QuickCreateProductModal prellena nombre, crea producto y llama onCreated', async () => {
        const setProducts = vi.fn();
        const onCreated = vi.fn();

        render(
            <QuickCreateProductModal
                isOpen={true}
                initialQuery="Malta 250ml"
                products={[]}
                setProducts={setProducts}
                effectiveRate={50}
                onCreated={onCreated}
                onClose={vi.fn()}
            />,
        );

        expect(screen.getByTestId('quick-create-name').value).toBe('Malta 250ml');
        fireEvent.change(screen.getByTestId('quick-create-price'), { target: { value: '1.5' } });
        fireEvent.change(screen.getByTestId('quick-create-stock'), { target: { value: '10' } });
        fireEvent.click(screen.getByTestId('quick-create-submit'));

        await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
        const created = onCreated.mock.calls[0][0];
        expect(created.name).toBe('Malta 250ml');
        expect(created.priceUsdt).toBe(1.5);
        expect(created.stock).toBe(10);
        expect(setProducts).toHaveBeenCalledTimes(1);
    });

    it('QuickCreateProductModal detecta código de barras en initialQuery', () => {
        render(
            <QuickCreateProductModal
                isOpen={true}
                initialQuery="7591234567890"
                products={[]}
                setProducts={vi.fn()}
                effectiveRate={50}
                onCreated={vi.fn()}
                onClose={vi.fn()}
            />,
        );

        expect(screen.getByTestId('quick-create-name').value).toBe('');
        expect(screen.getByText(/Código: 7591234567890/)).toBeTruthy();
    });

    it('ProductFormQuick abre compacto al crear y expandido al editar', () => {
        const baseProps = {
            name: '',
            setName: vi.fn(),
            barcode: '',
            setBarcode: vi.fn(),
            category: 'otros',
            setCategory: vi.fn(),
            priceUsd: '',
            handlePriceUsdChange: vi.fn(),
            priceBs: '',
            handlePriceBsChange: vi.fn(),
            priceCop: '',
            handlePriceCopChange: vi.fn(),
            costUsd: '',
            handleCostUsdChange: vi.fn(),
            costBs: '',
            handleCostBsChange: vi.fn(),
            costCop: '',
            handleCostCopChange: vi.fn(),
            costFactor: '0',
            handleCostFactorChange: vi.fn(),
            stock: '',
            setStock: vi.fn(),
            lowStockAlert: '5',
            setLowStockAlert: vi.fn(),
            effectiveRate: 50,
            categories: [{ id: 'otros', label: 'Otros' }],
        };

        const { rerender } = render(<ProductFormQuick {...baseProps} editingId={null} />);
        expect(screen.getByTestId('product-quick-essentials')).toBeTruthy();
        expect(screen.getByTestId('product-more-options-toggle')).toBeTruthy();

        fireEvent.click(screen.getByTestId('product-more-options-toggle'));
        expect(screen.getByTestId('product-less-options-toggle')).toBeTruthy();

        rerender(<ProductFormQuick {...baseProps} editingId="prod-123" />);
        expect(screen.queryByTestId('product-quick-essentials')).toBeNull();
        expect(screen.getByTestId('product-barcode-camera-btn')).toBeTruthy();
        expect(screen.getByTestId('mobile-accordion-packaging').getAttribute('aria-expanded')).toBe('false');
        expect(screen.getByTestId('mobile-accordion-pricing').getAttribute('aria-expanded')).toBe('true');
        expect(screen.getByTestId('mobile-accordion-stock').getAttribute('aria-expanded')).toBe('true');

        fireEvent.click(screen.getByTestId('mobile-accordion-packaging'));
        expect(screen.getByTestId('mobile-accordion-packaging').getAttribute('aria-expanded')).toBe('true');
    });

    it('los botones +1/+5/+10/+24 de vista compacta suman al valor actual en vez de reemplazarlo', () => {
        const setStock = vi.fn();
        const baseProps = {
            name: 'Harina',
            setName: vi.fn(),
            barcode: '',
            setBarcode: vi.fn(),
            category: 'otros',
            setCategory: vi.fn(),
            priceUsd: '1.50',
            handlePriceUsdChange: vi.fn(),
            priceBs: '',
            handlePriceBsChange: vi.fn(),
            priceCop: '',
            handlePriceCopChange: vi.fn(),
            costUsd: '',
            handleCostUsdChange: vi.fn(),
            costBs: '',
            handleCostBsChange: vi.fn(),
            costCop: '',
            handleCostCopChange: vi.fn(),
            costFactor: '0',
            handleCostFactorChange: vi.fn(),
            stock: '10',
            setStock,
            lowStockAlert: '5',
            setLowStockAlert: vi.fn(),
            effectiveRate: 50,
            categories: [{ id: 'otros', label: 'Otros' }],
        };

        render(<ProductFormQuick {...baseProps} editingId={null} />);
        expect(screen.getByText('Existencia Inicial (Unidades)')).toBeTruthy();
        expect(screen.getByText('Así se verá en Caja')).toBeTruthy();
        fireEvent.click(screen.getByTestId('quick-stock-add-5'));
        expect(setStock).toHaveBeenCalledWith('15');
    });

    it('SearchBar muestra botón de crear rápido solo si el rol tiene permiso (onQuickCreateProduct)', () => {
        const baseSearchProps = {
            searchTerm: 'Galleta Oreo',
            onSearchChange: vi.fn(),
            onKeyDown: vi.fn(),
            searchResults: [],
            selectedIndex: 0,
            setSelectedIndex: vi.fn(),
            effectiveRate: 50,
            addToCart: vi.fn(),
        };

        const onQuickCreateProduct = vi.fn();
        const { rerender } = render(
            <SearchBar {...baseSearchProps} onQuickCreateProduct={onQuickCreateProduct} />,
        );
        const btn = screen.getByTestId('pos-search-quick-create');
        fireEvent.click(btn);
        expect(onQuickCreateProduct).toHaveBeenCalledWith('Galleta Oreo');

        // Sin permiso (ej. Cajero): no debe mostrarse
        rerender(<SearchBar {...baseSearchProps} onQuickCreateProduct={null} />);
        expect(screen.queryByTestId('pos-search-quick-create')).toBeNull();
    });
});
