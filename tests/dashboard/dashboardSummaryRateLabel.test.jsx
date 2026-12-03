import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardSummary from '../../src/views/dashboard/DashboardSummary';

vi.mock('../../src/components/SyncStatus', () => ({
    default: () => null,
}));

describe('DashboardSummary › etiqueta BCV en el chip de tasa', () => {
    let container;
    let root;

    const renderSummary = (rateMode) =>
        act(async () => {
            root.render(
                createElement(DashboardSummary, {
                    isScrolled: false,
                    logoSrc: '/logo.png',
                    logoIsCustom: false,
                    canEditRate: true,
                    bcvRate: 1084,
                    rateMode,
                    timeString: '3:36 PM',
                    formattedDate: 'JUE, 3 DIC',
                    copEnabled: false,
                    tasaCop: 0,
                })
            );
        });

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

    it('muestra "BCV" cuando rateMode es "bcv"', async () => {
        await renderSummary('bcv');
        const chip = container.querySelector('[data-testid="header-bcv-chip"]');
        expect(chip.textContent).toContain('BCV');
        expect(chip.textContent).toContain('1.084,00 Bs');
    });

    it('muestra "BCV" cuando rateMode es "euro"', async () => {
        await renderSummary('euro');
        const chip = container.querySelector('[data-testid="header-bcv-chip"]');
        expect(chip.textContent).toContain('BCV');
        expect(chip.textContent).toContain('1.084,00 Bs');
    });

    it('oculta "BCV" y muestra solo el monto cuando rateMode es "usdt"', async () => {
        await renderSummary('usdt');
        const chip = container.querySelector('[data-testid="header-bcv-chip"]');
        expect(chip.textContent).not.toContain('BCV');
        expect(chip.textContent).toContain('1.084,00 Bs');
    });

    it('oculta "BCV" y muestra solo el monto cuando rateMode es "manual"', async () => {
        await renderSummary('manual');
        const chip = container.querySelector('[data-testid="header-bcv-chip"]');
        expect(chip.textContent).not.toContain('BCV');
        expect(chip.textContent).toContain('1.084,00 Bs');
    });
});
