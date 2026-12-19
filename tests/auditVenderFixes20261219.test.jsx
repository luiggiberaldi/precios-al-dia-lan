/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import HoldsModal from '../src/components/Sales/HoldsModal';
import DiscountModal from '../src/components/Sales/DiscountModal';
import TransactionSummary from '../src/components/Sales/CheckoutModalPOS/components/TransactionSummary';
import SearchBar from '../src/components/Sales/SearchBar';
import QuickCreateProductModal from '../src/components/Sales/QuickCreateProductModal';
import CustomAmountModal from '../src/components/Sales/CustomAmountModal';
import AporteCajaModal from '../src/components/Sales/AporteCajaModal';
import { FinancialEngine } from '../src/core/FinancialEngine';

afterEach(() => {
    cleanup();
});

describe('Auditoría Vender v2.3.64 — Regresión P0/P1/P2', () => {
    it('P0: HoldsModal muestra total neto con descuento (no bruto) y cierra con Escape', () => {
        const onClose = vi.fn();
        const ticket = {
            id: 'hold-1',
            createdAt: '2026-12-19T15:00:00.000Z',
            nota: 'Prueba espera',
            tasaSnapshot: 947.4028,
            cliente: { id: 'c1', nombre: 'Jose' },
            discount: { type: 'percentage', value: 10 },
            items: [
                { id: 'galleta__mid', _originalId: 'galleta', name: 'Galleta Maria Ital (Paquete)', qty: 2, priceUsd: 4.5 },
                { id: 'custom_123', name: 'Venta Libre', qty: 1, priceUsd: 1.0 },
            ],
        };

        render(
            <HoldsModal
                tickets={[ticket]}
                onRecuperar={vi.fn()}
                onEliminar={vi.fn()}
                onClose={onClose}
                effectiveRate={947.4028}
            />
        );

        // Bruto tachado $10.00, neto $9.00 y badge -10%
        expect(screen.getByText('$10.00')).toBeTruthy();
        expect(screen.getByText('$9.00')).toBeTruthy();
        expect(screen.getByText('-10%')).toBeTruthy();

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('P1: DiscountModal iguala Bs al centavo con FinancialEngine, avisa topes y acota descuento fijo al subtotal', () => {
        const rate = 947.4028;
        const cart = [{ id: 'g1', priceUsd: 4.5, qty: 2 }];
        const engineTotals = FinancialEngine.buildCartTotals(cart, { type: 'percentage', value: 10 }, rate);
        const onApply = vi.fn();
        const onClose = vi.fn();

        render(
            <DiscountModal
                currentDiscount={{ type: 'percentage', value: 10 }}
                onApply={onApply}
                onClose={onClose}
                cartSubtotalUsd={engineTotals.subtotalUsd}
                cartSubtotalBs={engineTotals.subtotalBs}
                effectiveRate={rate}
                tasaCop={0}
                copEnabled={false}
                copPrimary={false}
            />
        );

        // Paridad exacta de Bs 7.673,97 (cero diferencia de 0,01)
        expect(engineTotals.totalBs).toBe(7673.97);
        expect(screen.getByText(/7\.673,97/)).toBeTruthy();

        // 150% -> avisa tope máximo 100%
        const input = screen.getByRole('spinbutton');
        fireEvent.change(input, { target: { value: '150' } });
        expect(input.value).toBe('100');
        expect(screen.getByText(/Tope máximo: 100%/i)).toBeTruthy();

        // Monto fijo $10 sobre subtotal $9 -> avisa y guarda acotado a $9
        fireEvent.click(screen.getByText(/Monto \(USD\)/i));
        fireEvent.change(input, { target: { value: '10' } });
        expect(screen.getByText(/tope del subtotal/i)).toBeTruthy();
        fireEvent.click(screen.getByText('Aplicar'));
        expect(onApply).toHaveBeenCalledWith({ type: 'fixed', value: 9 });

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('P1: TransactionSummary en crédito sin pagos muestra exactamente el mismo Bs en Total y Queda debiendo', () => {
        render(
            <TransactionSummary
                totalUSD={8.10}
                totalBS={7673.97}
                tasaSegura={947.4028}
                modo="credito"
                totalPagadoUSD={0}
                faltaPorPagar={8.10}
                faltaPorPagarBS={7673.97}
                cambioUSD={0}
                deudaCliente={8.10}
            />
        );

        const matches = screen.getAllByText(/7\.673,97/);
        expect(matches.length).toBeGreaterThanOrEqual(2);
    });

    it('P2: SearchBar no flashea Crear producto mientras isSearchPending es true', () => {
        const { rerender } = render(
            <SearchBar
                searchTerm="galleta"
                onSearchChange={vi.fn()}
                onKeyDown={vi.fn()}
                searchResults={[]}
                isSearchPending={true}
                selectedIndex={0}
                setSelectedIndex={vi.fn()}
                effectiveRate={947.4028}
                addToCart={vi.fn()}
                onQuickCreateProduct={vi.fn()}
            />
        );

        expect(screen.queryByTestId('pos-search-quick-create')).toBeNull();

        rerender(
            <SearchBar
                searchTerm="galleta"
                onSearchChange={vi.fn()}
                onKeyDown={vi.fn()}
                searchResults={[]}
                isSearchPending={false}
                selectedIndex={0}
                setSelectedIndex={vi.fn()}
                effectiveRate={947.4028}
                addToCart={vi.fn()}
                onQuickCreateProduct={vi.fn()}
            />
        );

        expect(screen.getByTestId('pos-search-quick-create')).toBeTruthy();
    });

    it('P2: QuickCreateProductModal advierte duplicados por nombre y cierra con Escape', () => {
        const onClose = vi.fn();
        render(
            <QuickCreateProductModal
                isOpen={true}
                initialQuery="Galleta Maria"
                products={[{ id: 'p1', name: 'Galleta María Ital 150g', priceUsd: 1 }]}
                setProducts={vi.fn()}
                effectiveRate={947.4028}
                onCreated={vi.fn()}
                onClose={onClose}
            />
        );

        expect(screen.getByText(/Galleta María Ital 150g/)).toBeTruthy();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('P2: CustomAmountModal envía concepto opcional y cierra con Escape', () => {
        const onConfirm = vi.fn();
        const onClose = vi.fn();
        render(
            <CustomAmountModal
                onClose={onClose}
                onConfirm={onConfirm}
                effectiveRate={947.4028}
            />
        );

        fireEvent.click(screen.getByText('USD'));
        fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '2.5' } });
        fireEvent.change(screen.getByLabelText(/Concepto/i), { target: { value: 'Recarga Movistar' } });
        fireEvent.click(screen.getByText('Agregar a la Venta'));

        expect(onConfirm).toHaveBeenCalledWith(2.5, 'USD', 'Recarga Movistar');

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('P2: AporteCajaModal deshabilita botón con monto 0 o sin motivo y cierra con Escape', () => {
        const onClose = vi.fn();
        render(
            <AporteCajaModal
                isOpen={true}
                onClose={onClose}
                onConfirm={vi.fn()}
                copEnabled={false}
                copPrimary={false}
            />
        );

        const submitBtn = screen.getByRole('button', { name: /Registrar Aporte/i });
        expect(submitBtn.disabled).toBe(true);

        const numberInputs = screen.getAllByPlaceholderText('0.00');
        fireEvent.change(numberInputs[0], { target: { value: '10' } });
        expect(submitBtn.disabled).toBe(true); // aún falta motivo

        fireEvent.change(screen.getByPlaceholderText(/cambio de monedas/i), { target: { value: 'Sencillo' } });
        expect(submitBtn.disabled).toBe(false);

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
