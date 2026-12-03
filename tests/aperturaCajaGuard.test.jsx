import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AperturaCajaModal from '../src/components/Dashboard/AperturaCajaModal';
import { analyzeAperturaAmounts, sanitizeNonNegativeAmount } from '../src/utils/aperturaGuard';

describe('aperturaGuard › analyzeAperturaAmounts', () => {
    it('permite apertura normal sin exigir confirmación adicional', () => {
        const res = analyzeAperturaAmounts({ openingUsd: 15, openingBs: 2000, effectiveRate: 400 });
        expect(res.needsConfirmation).toBe(false);
        expect(res.suggestedAction).toBeNull();
        expect(res.usdInBs).toBe(6000);
        expect(res.bsInUsd).toBe(5);
    });

    it('detecta 1500 en dólares sin bolívares y sugiere mover a Bs', () => {
        const res = analyzeAperturaAmounts({ openingUsd: 1500, openingBs: 0, effectiveRate: 400 });
        expect(res.needsConfirmation).toBe(true);
        expect(res.usdHigh).toBe(true);
        expect(res.likelySwapped).toBe(false);
        expect(res.suggestedAction).toBe('move_usd_to_bs');
        expect(res.usdInBs).toBe(600000);
    });

    it('detecta campos intercambiados ($2000 y Bs 15) y sugiere intercambiar', () => {
        const res = analyzeAperturaAmounts({ openingUsd: 2000, openingBs: 15, effectiveRate: 400 });
        expect(res.needsConfirmation).toBe(true);
        expect(res.likelySwapped).toBe(true);
        expect(res.suggestedAction).toBe('swap_usd_bs');
    });

    it('detecta intercambio moderado ($150 y Bs 15)', () => {
        const res = analyzeAperturaAmounts({ openingUsd: 150, openingBs: 15, effectiveRate: 400 });
        expect(res.needsConfirmation).toBe(true);
        expect(res.likelySwapped).toBe(true);
        expect(res.suggestedAction).toBe('swap_usd_bs');
    });

    it('detecta monto en bolívares inusualmente alto por ceros de más', () => {
        const res = analyzeAperturaAmounts({ openingUsd: 15, openingBs: 250000, effectiveRate: 400 });
        expect(res.needsConfirmation).toBe(true);
        expect(res.bsHigh).toBe(true);
        expect(res.suggestedAction).toBeNull();
    });

    it('sanitiza valores negativos o inválidos a 0', () => {
        expect(sanitizeNonNegativeAmount(-50)).toBe(0);
        expect(sanitizeNonNegativeAmount('')).toBe(0);
        expect(sanitizeNonNegativeAmount('abc')).toBe(0);
        expect(sanitizeNonNegativeAmount('15.5')).toBe(15.5);
    });
});

describe('AperturaCajaModal › prevención de error de moneda', () => {
    let container;
    let root;
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    const renderModal = (props = {}) =>
        act(async () => {
            root.render(
                createElement(AperturaCajaModal, {
                    isOpen: true,
                    onClose,
                    onConfirm,
                    copEnabled: false,
                    copPrimary: false,
                    effectiveRate: 400,
                    ...props,
                })
            );
        });

    const setInput = async (input, value) =>
        act(async () => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });

    const click = async (el) =>
        act(async () => {
            el.click();
        });

    const getInputs = () => container.querySelectorAll('input[type="number"]');
    const findButtonByText = (text) =>
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes(text));

    beforeEach(async () => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        onConfirm.mockReset();
        onConfirm.mockResolvedValue(undefined);
        onClose.mockReset();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        await renderModal();
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
    });

    it('abre directamente en 1 clic cuando los montos son normales ($15 y Bs 2000)', async () => {
        const [usdInput, bsInput] = getInputs();
        await setInput(usdInput, '15');
        await setInput(bsInput, '2000');

        expect(container.querySelector('[data-testid="apertura-warning-banner"]')).toBeNull();
        expect(container.querySelector('[data-testid="apertura-usd-equiv"]').textContent).toContain('6.000,00');

        await click(findButtonByText('Aperturar Caja'));
        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(onConfirm).toHaveBeenCalledWith({ openingUsd: 15, openingBs: 2000 });
    });

    it('al escribir 1500 en $, avisa, permite mover a Bs en 1 clic y luego abre correctamente', async () => {
        const [usdInput] = getInputs();
        await setInput(usdInput, '1500');

        const banner = container.querySelector('[data-testid="apertura-warning-banner"]');
        expect(banner).not.toBeNull();
        expect(banner.textContent).toContain('$1,500.00');

        // Primer clic en botón principal NO abre la caja: pasa a pantalla de verificación
        await click(findButtonByText('Revisar y Abrir'));
        expect(onConfirm).not.toHaveBeenCalled();
        expect(container.querySelector('[data-testid="apertura-confirm-step"]')).not.toBeNull();

        // Clic en corrección rápida mueve 1500 a Bs y limpia $
        const fixBtn = container.querySelector('[data-testid="apertura-quick-fix"]');
        expect(fixBtn.textContent).toContain('Mover 1500 a Bolívares');
        await click(fixBtn);

        expect(container.querySelector('[data-testid="apertura-confirm-step"]')).toBeNull();
        const [usdAfter, bsAfter] = getInputs();
        expect(usdAfter.value).toBe('');
        expect(bsAfter.value).toBe('1500');

        // Ahora abre directo con Bs 1500 y $0
        await click(findButtonByText('Aperturar Caja'));
        expect(onConfirm).toHaveBeenCalledWith({ openingUsd: 0, openingBs: 1500 });
    });

    it('permite intercambiar $ y Bs cuando se escriben al revés ($2000 y Bs 15)', async () => {
        const [usdInput, bsInput] = getInputs();
        await setInput(usdInput, '2000');
        await setInput(bsInput, '15');

        const fixBtn = container.querySelector('[data-testid="apertura-quick-fix"]');
        expect(fixBtn.textContent).toContain('Intercambiar $ y Bs');
        await click(fixBtn);

        const [usdAfter, bsAfter] = getInputs();
        expect(usdAfter.value).toBe('15');
        expect(bsAfter.value).toBe('2000');
    });

    it('permite confirmar explícitamente si el usuario realmente desea abrir con $1500', async () => {
        const [usdInput] = getInputs();
        await setInput(usdInput, '1500');

        await click(findButtonByText('Revisar y Abrir'));
        expect(onConfirm).not.toHaveBeenCalled();

        await click(container.querySelector('[data-testid="apertura-confirm-submit"]'));
        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(onConfirm).toHaveBeenCalledWith({ openingUsd: 1500, openingBs: 0 });
    });
});
