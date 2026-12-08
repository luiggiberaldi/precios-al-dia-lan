// @vitest-environment jsdom
/**
 * Pestaña «Ventas del día» (todas las cajas): solo dueño/administrador; el cajero ve solo
 * su turno. Lo de otras cajas es de solo lectura; lo de esta caja se puede anular.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../src/nube/useAllCajasSales', () => ({
    useAllCajasSales: () => ({ sales: [], loading: false, error: null, refresh: () => {} }),
}));

const { default: SalesHistory } = await import('../../src/components/Dashboard/SalesHistory.jsx');

let root;
let container;
async function render(props) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const noop = () => {};
    await act(async () => {
        root.render(<SalesHistory bcvRate={40} onVoidSale={noop} onShareWhatsApp={noop} onRecycleSale={noop}
            onRequestClientForTicket={noop} onOpenDeleteModal={noop} recentSales={[]} todaySales={[]} {...props} />);
    });
}
const tab = () => container.querySelector('[data-testid="history-tab-dia"]');

afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
});

const daySales = [
    { id: 'b1', tipo: 'VENTA', status: 'COMPLETADA', totalUsd: 4, timestamp: '2026-11-17T11:00:00Z', items: [], _deviceId: 'dev-tel', _cajaName: 'Caja 2 teléfono' },
    { id: 'a1', tipo: 'VENTA', status: 'COMPLETADA', totalUsd: 10, timestamp: '2026-11-17T10:00:00Z', items: [], _cajaName: 'Caja 1' },
];

describe('Historial · Ventas del día de todas las cajas', () => {
    it('el cajero no la ve aunque le lleguen datos (solo su turno)', async () => {
        await render({ isAdmin: false, daySales });
        expect(tab()).toBeNull();
    });

    it('sin datos de todas las cajas (Bodega o cajero) no aparece', async () => {
        await render({ isAdmin: true, daySales: null });
        expect(tab()).toBeNull();
    });

    it('el administrador ve las ventas de hoy de todas las cajas con su nombre (sin gastos internos ni pestaña duplicada)', async () => {
        const daySalesWithExpense = [
            ...daySales,
            { id: 'g1', tipo: 'GASTO_INTERNO', status: 'ANULADA', totalUsd: -10, timestamp: '2026-11-17T09:00:00Z', _cajaName: 'Caja 1' },
        ];
        await render({ isAdmin: true, daySales: daySalesWithExpense, daySalesStatus: { loading: false, error: null, refresh: () => {} } });
        expect(tab().textContent).toMatch(/Hoy\s*2/);
        expect(container.querySelector('[data-testid="history-tab-cajas"]')).toBeNull();
        await act(async () => { tab().click(); });
        const names = [...container.querySelectorAll('[data-testid="caja-name-badge"]')].map((b) => b.textContent);
        expect(names).toEqual(['Caja 2 teléfono', 'Caja 1']);
        expect(container.querySelector('[data-testid="history-dia-status"]').textContent).toMatch(/todas las cajas/);
        expect(container.textContent).not.toContain('-10.00');
    });

    it('solo se anula lo de esta caja', async () => {
        await render({ isAdmin: true, daySales });
        await act(async () => { tab().click(); });
        const rows = () => [...container.querySelectorAll('[data-testid="caja-name-badge"]')];
        const anularAfterExpand = async (i) => {
            const clickable = rows()[i].closest('[class*="cursor-pointer"]') || rows()[i].closest('div');
            await act(async () => { clickable.click(); });
            return [...container.querySelectorAll('button')].some((b) => /Anular/.test(b.textContent));
        };
        expect(await anularAfterExpand(0)).toBe(false); // otra caja
        expect(await anularAfterExpand(1)).toBe(true);  // esta caja
    });

    it('filtra por chips rápidos (Fiadas/Anuladas) y muestra subtotal filtrado en $ y Bs', async () => {
        const mixed = [
            { id: 'v1', tipo: 'VENTA', status: 'COMPLETADA', totalUsd: 10, totalBs: 400, timestamp: '2026-11-17T10:00:00Z', vendedor: 'luigi', _cajaName: 'Caja 1', items: [] },
            { id: 'f1', tipo: 'VENTA_FIADA', status: 'COMPLETADA', totalUsd: 15, totalBs: 600, timestamp: '2026-11-17T11:00:00Z', vendedor: 'ana', _cajaName: 'Caja 2', items: [] },
            { id: 'x1', tipo: 'VENTA', status: 'ANULADA', totalUsd: 5, totalBs: 200, timestamp: '2026-11-17T12:00:00Z', vendedor: 'luigi', _cajaName: 'Caja 1', items: [] },
        ];
        await render({ isAdmin: true, daySales: mixed });
        const fiadasChip = container.querySelector('[data-testid="history-chip-fiadas"]');
        expect(fiadasChip).not.toBeNull();
        expect(container.querySelector('[data-testid="history-chip-anuladas"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="history-caja-select"]')).not.toBeNull();

        await act(async () => { fiadasChip.click(); });
        const summary = container.querySelector('[data-testid="sales-history-filtered-summary"]');
        expect(summary).not.toBeNull();
        expect(summary.textContent).toContain('1 resultado');
        expect(summary.textContent).toContain('$15.00');
    });
});
