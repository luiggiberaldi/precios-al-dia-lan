import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSalesKeyboard } from '../src/hooks/useSalesKeyboard';
import KeyboardHelpModal from '../src/components/Sales/KeyboardHelpModal';

const press = (key, opts = {}) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
};

describe('useSalesKeyboard › mapa completo F2–F10 + ?', () => {
    const setup = (overrides = {}) => {
        const searchInput = document.createElement('input');
        document.body.appendChild(searchInput);
        const callbacks = {
            setCartSelectedIndex: vi.fn(),
            setShowClearCartConfirm: vi.fn(),
            setShowCheckout: vi.fn(),
            updateQty: vi.fn(),
            removeFromCart: vi.fn(),
            onOpenCustomAmount: vi.fn(),
            onOpenDiscount: vi.fn(),
            onHoldCart: vi.fn(),
            onOpenHolds: vi.fn(),
            onOpenLastReceipt: vi.fn(),
            onToggleKeyboardHelp: vi.fn(),
        };
        const cartRef = { current: [{ id: 'p1', name: 'Arroz', qty: 1 }] };
        const hook = renderHook(
            (props) => useSalesKeyboard(props),
            {
                initialProps: {
                    isActive: true,
                    todayAperturaData: { id: 'ap1' },
                    showCheckout: false,
                    showReceipt: null,
                    hierarchyPending: null,
                    weightPending: null,
                    showClearCartConfirm: false,
                    showCustomAmountModal: false,
                    showRateConfig: false,
                    showKeyboardHelp: false,
                    showDiscountModal: false,
                    searchInputRef: { current: searchInput },
                    cartRef,
                    cartSelectedIndex: -1,
                    ...callbacks,
                    ...overrides,
                },
            }
        );
        return { hook, searchInput, callbacks, cartRef };
    };

    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('dispara F3 (Monto Libre), F4 (Vaciar), F6 (Descuento), F7 (Estacionar), F8 (En espera), F9 (Cobrar), F10 (Último ticket) y ? (Ayuda)', () => {
        const { callbacks, hook } = setup();

        press('F3');
        expect(callbacks.onOpenCustomAmount).toHaveBeenCalledTimes(1);

        press('F4');
        expect(callbacks.setShowClearCartConfirm).toHaveBeenCalledWith(true);

        press('F6');
        expect(callbacks.onOpenDiscount).toHaveBeenCalledTimes(1);

        press('F7');
        expect(callbacks.onHoldCart).toHaveBeenCalledTimes(1);

        press('F8');
        expect(callbacks.onOpenHolds).toHaveBeenCalledTimes(1);

        press('F9');
        expect(callbacks.setShowCheckout).toHaveBeenCalledWith(true);

        press('F10');
        expect(callbacks.onOpenLastReceipt).toHaveBeenCalledTimes(1);

        press('?');
        expect(callbacks.onToggleKeyboardHelp).toHaveBeenCalledWith(true);

        hook.unmount();
    });

    it('cierra el modal de ayuda con Esc o ? cuando showKeyboardHelp está activo', () => {
        const { callbacks, hook } = setup({ showKeyboardHelp: true });
        press('Escape');
        expect(callbacks.onToggleKeyboardHelp).toHaveBeenCalledWith(false);
        press('?');
        expect(callbacks.onToggleKeyboardHelp).toHaveBeenCalledTimes(2);
        expect(callbacks.onToggleKeyboardHelp).toHaveBeenLastCalledWith(false);
        // Mientras está abierto, otros atajos quedan bloqueados
        press('F9');
        expect(callbacks.setShowCheckout).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('ignora combinaciones con Ctrl/Alt/Meta (zoom Ctrl +/- y Alt+F4) y bloquea cuando hasBlockingModal está activo', () => {
        const { callbacks, hook } = setup();
        press('+', { ctrlKey: true });
        press('-', { ctrlKey: true });
        press('F4', { altKey: true });
        expect(callbacks.updateQty).not.toHaveBeenCalled();
        expect(callbacks.setShowClearCartConfirm).not.toHaveBeenCalled();
        hook.unmount();

        const blocked = setup({ hasBlockingModal: true });
        press('F9');
        press('F7');
        expect(blocked.callbacks.setShowCheckout).not.toHaveBeenCalled();
        expect(blocked.callbacks.onHoldCart).not.toHaveBeenCalled();
        blocked.hook.unmount();
    });

    it('solo Delete (Supr) elimina de la cesta; Backspace no borra por accidente y Enter en un botón no roba foco', () => {
        const { callbacks, searchInput, hook } = setup();
        press('Backspace');
        expect(callbacks.removeFromCart).not.toHaveBeenCalled();

        press('Delete');
        expect(callbacks.removeFromCart).toHaveBeenCalledWith('p1');

        const btn = document.createElement('button');
        document.body.appendChild(btn);
        btn.focus();
        const focusSpy = vi.spyOn(searchInput, 'focus');
        press('Enter');
        expect(focusSpy).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('no dispara ? ni navegación de cesta cuando el foco está en un textarea', () => {
        const { callbacks, hook } = setup();
        const ta = document.createElement('textarea');
        document.body.appendChild(ta);
        ta.focus();

        press('?');
        press('+');
        expect(callbacks.onToggleKeyboardHelp).not.toHaveBeenCalled();
        expect(callbacks.updateQty).not.toHaveBeenCalled();
        hook.unmount();
    });
});

describe('KeyboardHelpModal', () => {
    let container;
    let root;

    beforeEach(() => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
    });

    it('muestra los 3 grupos de atajos y se cierra al pulsar Esc', async () => {
        const onClose = vi.fn();
        await act(async () => {
            root.render(createElement(KeyboardHelpModal, { isOpen: true, onClose }));
        });

        const text = container.textContent;
        expect(text).toContain('Venta rápida');
        expect(text).toContain('Cesta');
        expect(text).toContain('Turno y ayuda');
        expect(text).toContain('F3');
        expect(text).toContain('F7');
        expect(text).toContain('F10');

        await act(async () => {
            press('Escape');
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
