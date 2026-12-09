// @vitest-environment jsdom
/**
 * Inventario: el − / + de la tarjeta acumula un cambio pendiente; solo «Confirmar»
 * guarda, una sola vez y con la diferencia.
 */
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/components/SmartImage', () => ({ default: () => null }));
const toast = vi.fn();
vi.mock('../src/components/Toast', () => ({ showToast: (...a) => toast(...a) }));

import ProductCard from '../src/components/Products/ProductCard';

const base = { id: 'p1', name: 'Harina', priceUsdt: 1, stock: 14, unit: 'unidad', category: 'otros' };

function renderCard(props = {}) {
    const onAdjustStock = props.onAdjustStock || vi.fn(async () => {});
    const utils = render(
        <ProductCard product={{ ...base, ...(props.product || {}) }} effectiveRate={40} streetRate={0} categories={[]}
            onAdjustStock={onAdjustStock} onSetDirectStock={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onPrint={vi.fn()} />,
    );
    return { ...utils, onAdjustStock };
}
const plus = () => fireEvent.click(screen.getByLabelText(/Sumar 1/));
const minus = () => fireEvent.click(screen.getByLabelText(/Restar 1/));
const pending = () => screen.queryByTestId('stock-pending');

describe('ProductCard · cambio de stock pendiente', () => {
    beforeEach(() => { localStorage.clear(); toast.mockClear(); });
    afterEach(() => cleanup());

    it('los toques se acumulan sin guardar y muestran «14 → 19 (+5)»', () => {
        const { onAdjustStock } = renderCard();
        for (let i = 0; i < 5; i++) plus();
        expect(onAdjustStock).not.toHaveBeenCalled();
        expect(pending().textContent).toContain('14 → 19 (+5)');
        minus(); minus();
        expect(pending().textContent).toContain('14 → 17 (+3)');
    });

    it('cancelar descarta el cambio sin guardar', () => {
        const { onAdjustStock } = renderCard();
        plus(); plus();
        fireEvent.click(screen.getByText('Cancelar'));
        expect(pending()).toBeNull();
        expect(onAdjustStock).not.toHaveBeenCalled();
    });

    it('confirmar guarda UNA vez con la diferencia', async () => {
        const { onAdjustStock } = renderCard();
        for (let i = 0; i < 5; i++) plus();
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });
        expect(onAdjustStock).toHaveBeenCalledTimes(1);
        expect(onAdjustStock).toHaveBeenCalledWith('p1', 5);
        expect(pending()).toBeNull();
    });

    it('volver a 0 oculta el cambio pendiente', () => {
        renderCard();
        plus(); minus();
        expect(pending()).toBeNull();
    });

    it('sin stock negativo no baja de 0', () => {
        renderCard({ product: { stock: 1 } });
        minus(); minus(); minus();
        expect(pending().textContent).toContain('1 → 0 (-1)');
    });

    it('granel respeta adjustStockValue (sin drift)', async () => {
        const { onAdjustStock } = renderCard({ product: { stock: 2.3, unit: 'kg' } });
        plus(); plus(); minus();
        expect(pending().textContent).toContain('2.3 → 3.3 (+1)');
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });
        expect(onAdjustStock).toHaveBeenCalledWith('p1', 1);
    });

    it('salir de la pantalla con un cambio pendiente lo descarta y avisa', () => {
        const { onAdjustStock, unmount } = renderCard();
        plus();
        unmount();
        expect(onAdjustStock).not.toHaveBeenCalled();
        expect(toast).toHaveBeenCalledWith(expect.stringMatching(/descartó el cambio de stock/), 'warning');
    });

    it('salir sin cambio pendiente no avisa', () => {
        const { unmount } = renderCard();
        unmount();
        expect(toast).not.toHaveBeenCalled();
    });

    it('al elegir un chip de motivo al sumar (Compra), envía reason y note', async () => {
        const { onAdjustStock } = renderCard();
        plus(); plus();
        fireEvent.click(screen.getByText('Compra'));
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });
        expect(onAdjustStock).toHaveBeenCalledWith('p1', 2, {
            reason: 'COMPRA',
            note: 'Compra / reposición',
        });
    });

    it('al elegir un chip de motivo al restar (Merma / daño), envía reason y note', async () => {
        const { onAdjustStock } = renderCard();
        minus();
        fireEvent.click(screen.getByText('Merma / daño'));
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });
        expect(onAdjustStock).toHaveBeenCalledWith('p1', -1, {
            reason: 'AJUSTE',
            note: 'Merma / producto dañado',
        });
    });

    it('producto simple no muestra selector de niveles', () => {
        renderCard();
        expect(screen.queryByTestId('stock-level-selector')).toBeNull();
    });

    it('producto multinivel permite ajustar stock por Bulto/Blíster, previsualiza su precio y registra contexto en la nota', async () => {
        const multiProduct = {
            id: 'p-multi',
            name: 'Refresco 2L',
            packagingMode: 'multilevel',
            packagingType: 'lote',
            unit: 'paquete',
            unitsPerPackage: 12,
            sellByUnit: true,
            priceUsd: 20,
            priceUsdt: 20,
            unitPriceUsd: 2,
            stock: 15,
            presentations: [
                { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, factorToBase: 1, sellable: true, priceUsd: 2 },
                { id: 'pack', level: 2, name: 'Bulto', containsQty: 12, factorToBase: 12, sellable: true, priceUsd: 20 },
            ],
        };
        const { onAdjustStock } = renderCard({ product: multiProduct });

        expect(screen.getByTestId('stock-level-selector')).toBeTruthy();

        // Cambiar a Bulto (×12)
        fireEvent.click(screen.getByTestId('stock-level-pill-pack'));
        expect(document.body.textContent).toContain('/ Bulto');

        // Sumar 2 bultos (+24 uds)
        const plusBulto = screen.getByLabelText(/Sumar 1 Bulto \(\+12\)/);
        fireEvent.click(plusBulto);
        fireEvent.click(plusBulto);
        expect(pending().textContent).toContain('15 → 39 (+2 Bultos · +24)');

        fireEvent.click(screen.getByText('Compra'));
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });

        expect(onAdjustStock).toHaveBeenCalledWith('p-multi', 24, {
            reason: 'COMPRA',
            note: 'Compra / reposición (+2 Bultos · +24)',
        });
    });

    it('al escribir un stock directo abre la barra de confirmación en vez de guardar silenciosamente', async () => {
        const onAdjustStock = vi.fn().mockResolvedValue(undefined);
        renderCard({ product: { stock: -10 }, onAdjustStock });

        // Tocar el número (-10) y escribir 20
        fireEvent.click(screen.getByTitle('Toca para editar el stock'));
        const input = screen.getByRole('spinbutton');
        fireEvent.change(input, { target: { value: '20' } });
        fireEvent.blur(input);

        // NO guarda directo ni llama a onAdjustStock antes de confirmar
        expect(onAdjustStock).not.toHaveBeenCalled();
        expect(pending().textContent).toContain('-10 → 20 (+30)');

        // Al pulsar Cancelar se descarta sin guardar
        fireEvent.click(screen.getByText('Cancelar'));
        expect(screen.queryByTestId('stock-pending')).toBeNull();
        expect(onAdjustStock).not.toHaveBeenCalled();

        // Volver a escribir 20, elegir motivo Compra y Confirmar
        fireEvent.click(screen.getByTitle('Toca para editar el stock'));
        const input2 = screen.getByRole('spinbutton');
        fireEvent.change(input2, { target: { value: '20' } });
        fireEvent.blur(input2);
        fireEvent.click(screen.getByText('Compra'));
        await act(async () => { fireEvent.click(screen.getByText('Confirmar')); });

        expect(onAdjustStock).toHaveBeenCalledTimes(1);
        expect(onAdjustStock).toHaveBeenCalledWith('p1', 30, {
            reason: 'COMPRA',
            note: 'Compra / reposición',
        });
    });
});
