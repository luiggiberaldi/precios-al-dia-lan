// @vitest-environment jsdom
/**
 * F7 · panel del dueño: agrega el stock por sede, ordena clientes por deuda y muestra
 * cada pestaña con datos del servidor.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi } from 'vitest';
import NubeOwnerDashboard from '../../src/nube/NubeOwnerDashboard';
import { loadStock, loadCustomers, normalizeSupervisorImage, normalizeClosureRecords } from '../../src/nube/ownerDashboard';
import SupervisorLanProductModal from '../../src/nube/supervisor/SupervisorLanProductModal';
import SupervisorClosuresPanel from '../../src/nube/supervisor/SupervisorClosuresPanel';
import SupervisorTodayPanel from '../../src/nube/supervisor/SupervisorTodayPanel';

/** Cliente mínimo que responde por tabla. */
function fakeClient(tables) {
    const q = (rows) => {
        const chain = { select: () => chain, eq: () => chain, is: () => chain, order: () => chain, limit: () => chain, then: (res) => res({ data: rows, error: null }) };
        return chain;
    };
    return { from: (t) => q(tables[t] || []), rpc: async () => ({ data: tables.rpc || [], error: null }) };
}

describe('F7 · datos del panel del dueño', () => {
    it('stock por sede y total, con nombres', async () => {
        const client = fakeClient({
            stock_levels: [{ product_id: 'p1', sede_id: 's1', qty: '5' }, { product_id: 'p1', sede_id: 's2', qty: '-1' }],
            account_records: [{ id: 'p1', name: 'Harina' }],
            sedes: [{ id: 's1', name: 'Centro' }, { id: 's2', name: 'Norte' }],
        });
        expect(await loadStock(client)).toEqual({
            products: [{ productId: 'p1', name: 'Harina', total: 4, sedes: { Centro: 5, Norte: -1 } }],
            sedes: ['Centro', 'Norte'],
        });
    });

    it('clientes con saldo, primero los que más deben', async () => {
        const client = fakeClient({
            customer_balances: [{ customer_id: 'a', balance_usd: '2' }, { customer_id: 'b', balance_usd: '-10' }, { customer_id: 'c', balance_usd: '0' }],
            account_records: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Beto' }],
        });
        expect(await loadCustomers(client)).toEqual([{ id: 'b', name: 'Beto', balance: -10 }, { id: 'a', name: 'Ana', balance: 2 }]);
    });
});

describe('F7 · pantalla del panel', () => {
    it('muestra hoy, ventas y diferencias', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        const loaders = {
            loadDaySummary: async () => [{ device_id: 'd1', caja_letter: 'A', sede_name: 'Centro', ventas: 3, ventas_usd: 30, cobros_usd: 0, egresos_usd: 2, caja_abierta: true }],
            loadRecentSales: async () => [{ id: 's1', number: '#A-00003', total_usd: 12, status: 'completada', offline: true, server_at: new Date().toISOString() }],
            loadDiscrepancies: async () => [{ id: 'x', name: 'Harina', sold_qty: '1', expected_qty: '0', created_at: new Date().toISOString() }],
        };
        await act(async () => { root.render(<NubeOwnerDashboard client={{}} accountName="Bodega Luz" memberName="Luis" onLogout={() => {}} loaders={loaders} />); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('Hoy en todas las cajas');
        expect(container.textContent).toContain('Siguen abiertas: Caja A');

        await act(async () => { container.querySelector('[data-testid="owner-tab-ventas"]').click(); await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('#A-00003 · sin internet');

        await act(async () => { container.querySelector('[data-testid="owner-tab-diferencias"]').click(); await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('Se vendieron 1 sin internet cuando había 0');
        act(() => root.unmount());
        container.remove();
    });

    it('normalizeSupervisorImage permite data:image livianas y descarta las demasiado pesadas o no-imagen', () => {
        const smallWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
        expect(normalizeSupervisorImage(smallWebp, { isCloud: true })).toBe(smallWebp);
        expect(normalizeSupervisorImage('data:text/plain;base64,SGVsbG8=', { isCloud: false })).toBeNull();
        const huge = `data:image/png;base64,${'A'.repeat(165_000)}`;
        expect(normalizeSupervisorImage(huge, { isCloud: true })).toBeNull();
    });

    it('SupervisorLanProductModal oculta AUTO-FOTO y preserva subir foto', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(
                <SupervisorLanProductModal
                    isOpen
                    products={[]}
                    categories={[]}
                    sedes={[]}
                    rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 100 } }}
                    onClose={() => {}}
                    onSave={() => {}}
                />,
            );
        });
        expect(container.textContent).toContain('Subir foto');
        expect(container.textContent.toUpperCase()).not.toContain('AUTO-FOTO');
        act(() => root.unmount());
        container.remove();
    });

    it('SupervisorClosuresPanel filtra por fecha y muestra arqueo y desglose al seleccionar un cierre', async () => {
        const nowIso = new Date().toISOString();
        const oldIso = new Date(Date.now() - 10 * 86_400_000).toISOString();
        const closures = normalizeClosureRecords([
            {
                id: 'c-hoy',
                data: {
                    tipo: 'REGISTRO_CIERRE',
                    cierreNumber: 12,
                    timestamp: nowIso,
                    deviceLabel: 'Caja A',
                    summary: {
                        todayTotalUsd: 120,
                        todayTotalBs: 12000,
                        todayProfit: 35,
                        cashier: { nombre: 'Ana' },
                        reconData: { expectedUsd: 50, expectedBs: 2000, cashUsd: 52, cashBs: 2000, diffUsd: 2, diffBs: 0 },
                        paymentBreakdown: [['efectivo_usd', { label: 'Efectivo $', totalUsd: 70, totalBs: 0, count: 4 }]],
                    },
                },
            },
            {
                id: 'c-viejo',
                data: {
                    tipo: 'REGISTRO_CIERRE',
                    cierreNumber: 8,
                    timestamp: oldIso,
                    summary: { todayTotalUsd: 40, todayTotalBs: 4000, cashier: 'Luis' },
                },
            },
        ]);

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => { root.render(<SupervisorClosuresPanel closures={closures} />); });
        expect(container.textContent).toContain('Cierre #12');
        expect(container.textContent).toContain('Cierre #8');
        expect(container.querySelector('[data-testid="supervisor-closure-recon"]')?.textContent).toContain('$52,00');
        expect(container.querySelector('[data-testid="supervisor-closure-payments"]')?.textContent).toContain('Efectivo $');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-closures-range-today"]').click();
        });
        expect(container.textContent).toContain('Cierre #12');
        expect(container.textContent).not.toContain('Cierre #8');
        act(() => root.unmount());
        container.remove();
    });

    it('SupervisorTodayPanel muestra top productos, cuentas por cobrar y permite inspeccionar venta reciente', async () => {
        const onInspectSale = vi.fn();
        const nowIso = new Date().toISOString();
        const sampleSale = {
            id: 'sale-today-1',
            number: '#A-00021',
            total_usd: 15,
            total_bs: 1500,
            rate: 100,
            status: 'completada',
            server_at: nowIso,
            payload: {
                items: [{ productId: 'p1', name: 'Harina PAN', qty: 3, priceUsd: 5 }],
                payments: [{ methodId: 'efectivo_usd', methodLabel: 'Efectivo $', amountUsd: 15 }],
            },
        };
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(
                <SupervisorTodayPanel
                    daySummary={[{ device_id: 'd1', caja_letter: 'A', ventas: 1, ventas_usd: 15, cobros_usd: 5, egresos_usd: 2, caja_abierta: true }]}
                    sales={[sampleSale]}
                    products={[{ id: 'p1', name: 'Harina PAN', totalStock: 10, priceUsd: 5, costUsd: 3 }]}
                    customers={[{ id: 'c1', name: 'Pedro', balance: -18 }]}
                    bcvRate={100}
                    onInspectSale={onInspectSale}
                />,
            );
        });
        expect(container.querySelector('[data-testid="supervisor-today-top-products"]')?.textContent).toContain('Harina PAN');
        expect(container.querySelector('[data-testid="supervisor-today-receivables"]')?.textContent).toContain('18,00');
        await act(async () => {
            container.querySelector('[data-testid="supervisor-today-sale-sale-today-1"]').click();
        });
        expect(onInspectSale).toHaveBeenCalledWith(sampleSale);
        act(() => root.unmount());
        container.remove();
    });
});
