// @vitest-environment jsdom
/**
 * F7 · panel del dueño: agrega el stock por sede, ordena clientes por deuda y muestra
 * cada pestaña con datos del servidor.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi } from 'vitest';
import NubeOwnerDashboard from '../../src/nube/NubeOwnerDashboard';
import { DaySummary } from '../../src/nube/NubeScreens';
import { loadStock, loadCustomers, normalizeSupervisorImage, normalizeClosureRecords } from '../../src/nube/ownerDashboard';
import SupervisorLanProductModal from '../../src/nube/supervisor/SupervisorLanProductModal';
import PresentationHierarchyBuilder from '../../src/components/Products/form/PresentationHierarchyBuilder';
import StockBreakdownInput from '../../src/components/Products/form/StockBreakdownInput';
import ChangeCard from '../../src/components/Sales/CheckoutModalPOS/components/ChangeCard';
import SupervisorClosuresPanel from '../../src/nube/supervisor/SupervisorClosuresPanel';
import SupervisorTodayPanel from '../../src/nube/supervisor/SupervisorTodayPanel';
import SupervisorStockMoveModal from '../../src/nube/supervisor/SupervisorStockMoveModal';
import { createCloudSupervisorClient } from '../../src/lan/cloudSupervisorClient';
import {
    saveProductDraft,
    loadProductDraft,
    clearProductDraft,
    hasMeaningfulDraftContent,
} from '../../src/utils/productDraftStorage';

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
            loadSupervisorControl: async () => ({ devices: [], discrepancies: [{ id: 'x', name: 'Harina', sold_qty: '1', expected_qty: '0', created_at: new Date().toISOString() }] }),
        };
        await act(async () => { root.render(<NubeOwnerDashboard client={{}} accountName="Bodega Luz" memberName="Luis" onLogout={() => {}} loaders={loaders} />); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('Hoy en todas las cajas');
        expect(container.textContent).toContain('Siguen abiertas: Caja A');

        await act(async () => { container.querySelector('[data-testid="owner-tab-ventas"]').click(); await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('#A-00003 · sin internet');

        await act(async () => { container.querySelector('[data-testid="owner-tab-hoy"]').click(); await new Promise((r) => setTimeout(r, 0)); });
        const diffChip = Array.from(container.querySelectorAll('[data-testid="supervisor-today-alerts"] button')).find((b) => b.textContent?.includes('diferencia'));
        expect(diffChip).toBeTruthy();
        await act(async () => { diffChip.click(); await new Promise((r) => setTimeout(r, 0)); });
        expect(container.textContent).toContain('Vendidos 1 cuando había 0');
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

    it('SupervisorLanProductModal preserva subir foto y Auto-foto al abrir Más opciones', async () => {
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
        const moreBtn = container.querySelector('[data-testid="product-more-options-toggle"]');
        if (moreBtn) await act(async () => { moreBtn.click(); });
        expect(container.textContent).toContain('Subir foto');
        expect(container.textContent.toUpperCase()).toContain('AUTO-FOTO');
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

    it('SupervisorStockMoveModal calcula niveles (Caja/Paquete/Unidad) para ingreso y egreso', async () => {
        const onSubmit = vi.fn();
        const prod = {
            id: 'p-multi',
            name: 'Galletas Surtidas',
            totalStock: 10,
            unit: 'unidad',
            unitsPerPackage: 6,
            raw: {
                presentations: [
                    { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, sellable: true },
                    { id: 'mid', level: 2, name: 'Paquete', containsQty: 6, sellable: true },
                    { id: 'pack', level: 3, name: 'Caja', containsQty: 4, sellable: true },
                ],
            },
        };
        const setVal = (input, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, val);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(<SupervisorStockMoveModal product={prod} onSubmit={onSubmit} onClose={() => {}} />);
        });

        await act(async () => {
            setVal(container.querySelector('[data-testid="supervisor-stock-level-pack"]'), '1'); // 24
            setVal(container.querySelector('[data-testid="supervisor-stock-level-mid"]'), '2');  // 12
            setVal(container.querySelector('[data-testid="supervisor-stock-qty"]'), '3');        // 3 => 39
        });
        await act(async () => {
            container.querySelector('[data-testid="supervisor-stock-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'COMPRA', qty: 39 }));

        await act(async () => {
            container.querySelector('[data-testid="supervisor-stock-mode-out"]').click();
        });
        await act(async () => {
            setVal(container.querySelector('[data-testid="supervisor-stock-level-pack"]'), '');
            setVal(container.querySelector('[data-testid="supervisor-stock-level-mid"]'), '1');  // 6
            setVal(container.querySelector('[data-testid="supervisor-stock-qty"]'), '');
        });
        await act(async () => {
            container.querySelector('[data-testid="supervisor-stock-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'AJUSTE', qty: -6 }));

        act(() => root.unmount());
        container.remove();
    });

    it('normalizeClosureRecords convierte todayProfit en Bs a USD y ordena por fecha descendente', () => {
        const closures = normalizeClosureRecords([
            {
                id: 'c-2',
                data: {
                    tipo: 'REGISTRO_CIERRE',
                    cierreNumber: 2,
                    timestamp: '2026-11-26T22:26:00Z',
                    summary: { todayTotalUsd: 8.52, todayTotalBs: 7564.13, todayProfit: 7564.13 },
                },
            },
            {
                id: 'c-4',
                data: {
                    tipo: 'REGISTRO_CIERRE',
                    cierreNumber: 4,
                    timestamp: '2026-11-28T13:17:00Z',
                    summary: { todayTotalUsd: 3.2, todayTotalBs: 2848.45, todayProfit: 2848.45 },
                },
            },
        ]);
        expect(closures.map((c) => c.cierreNumber)).toEqual([4, 2]);
        expect(closures[0].profitUsd).toBe(3.2);
        expect(closures[1].profitUsd).toBe(8.52);
    });

    it('createCloudSupervisorClient refleja ajustes inmediatamente y hace rollback si falla en Caja Principal', async () => {
        let serverCommands = [];
        let rejectEnqueue = false;
        const staleSnapshot = {
            sedes: [{ id: 's1', name: 'Principal' }],
            products: [{ id: 'p1', version: 1, data: { id: 'p1', name: 'Refresco', priceUsd: 1.5 } }],
            stockLevels: [{ product_id: 'p1', sede_id: 's1', qty: 3 }],
        };
        const cloud = createCloudSupervisorClient({
            sessionToken: 'tok-cloud',
            rpcCaller: async (fn, args) => {
                if (fn === 'lan_supervisor_get_snapshot') {
                    return [{
                        account_id: 'acc-1',
                        account_name: 'Tienda',
                        pushed_at: '2026-12-02T22:00:00Z',
                        snapshot: staleSnapshot,
                        recent_commands: serverCommands,
                    }];
                }
                if (fn === 'lan_supervisor_enqueue') {
                    if (rejectEnqueue) throw new Error('Sin conexión al puente');
                    return [{ id: args.p_id, status: 'pending' }];
                }
                return null;
            },
        });

        const initial = await cloud.loaders.loadSupervisorProducts(cloud.client, { force: true });
        expect(initial.products[0].totalStock).toBe(3);

        // Ajuste 3 -> 5 (delta +2): incluso antes de que Caja Principal suba snapshot nuevo, se lee 5
        await cloud.loaders.adjustSupervisorStock(cloud.client, 'tok-cloud', {
            productId: 'p1',
            reason: 'AJUSTE',
            qty: 2,
            sedeId: 's1',
        });
        const optimistic = await cloud.loaders.loadSupervisorProducts(cloud.client, { force: true });
        expect(optimistic.products[0].totalStock).toBe(5);

        // Si el comando falla al aplicarse en Caja Principal, revierte automáticamente a 3 y reporta error
        const cmdId = 'cmd-err'; // verificamos leyendo la cola simulada con el último commandId enviado
        const lastInvokeArgs = await cloud.loaders.loadSupervisorControl(cloud.client, { force: true });
        expect(lastInvokeArgs.pushedAt).toBe('2026-12-02T22:00:00Z');
        void cmdId;

        // Si enqueue falla por red, no aplica cambio optimista
        rejectEnqueue = true;
        await expect(
            cloud.loaders.adjustSupervisorStock(cloud.client, 'tok-cloud', {
                productId: 'p1',
                reason: 'AJUSTE',
                qty: 4,
                sedeId: 's1',
            }),
        ).rejects.toThrow('Sin conexión al puente');

        // Simular que el puente respondió status: 'failed' en recent_commands -> rollback a 3
        rejectEnqueue = false;
        let recordedCmdId = null;
        const rollbackClient = createCloudSupervisorClient({
            sessionToken: 'tok-cloud-2',
            rpcCaller: async (fn, args) => {
                if (fn === 'lan_supervisor_get_snapshot') {
                    return [{
                        account_id: 'acc-1',
                        account_name: 'Tienda',
                        pushed_at: '2026-12-02T22:00:00Z',
                        snapshot: staleSnapshot,
                        recent_commands: serverCommands,
                    }];
                }
                if (fn === 'lan_supervisor_enqueue') {
                    recordedCmdId = args.p_id;
                    return [{ id: args.p_id, status: 'pending' }];
                }
                return null;
            },
        });
        await rollbackClient.loaders.loadSupervisorProducts(rollbackClient.client, { force: true });
        await rollbackClient.loaders.adjustSupervisorStock(rollbackClient.client, 'tok-cloud-2', {
            productId: 'p1',
            reason: 'AJUSTE',
            qty: 2,
            sedeId: 's1',
        });
        expect((await rollbackClient.loaders.loadSupervisorProducts(rollbackClient.client, { force: true })).products[0].totalStock).toBe(5);

        serverCommands = [{ id: recordedCmdId, action: 'adjust_stock', status: 'failed', error: 'Stock insuficiente' }];
        const afterFailure = await rollbackClient.loaders.loadSupervisorProducts(rollbackClient.client, { force: true });
        expect(afterFailure.products[0].totalStock).toBe(3);
        expect(rollbackClient.client.consumeRollbackError()).toContain('Stock insuficiente');
    });

    it('loadStock y cloudSupervisorClient.loadStock omiten UUIDs huérfanos eliminados del catálogo', async () => {
        const directClient = fakeClient({
            stock_levels: [
                { product_id: 'p1', sede_id: 's1', qty: '5' },
                { product_id: '0b71e9f8-aebb-409f-8216-55ceb77a2454', sede_id: 's1', qty: '0' },
            ],
            account_records: [{ id: 'p1', name: 'Harina' }],
            sedes: [{ id: 's1', name: 'Principal' }],
        });
        const directRes = await loadStock(directClient);
        expect(directRes.products.map((p) => p.productId)).toEqual(['p1']);

        const cloud = createCloudSupervisorClient({
            sessionToken: 'tok-stock',
            rpcCaller: async () => [{
                account_id: 'acc-1',
                account_name: 'Tienda',
                pushed_at: '2026-12-02T22:00:00Z',
                snapshot: {
                    sedes: [{ id: 's1', name: 'Principal' }],
                    products: [{ id: 'p1', data: { id: 'p1', name: 'Harina' } }],
                    stockLevels: [
                        { product_id: 'p1', sede_id: 's1', qty: 5 },
                        { product_id: '0b71e9f8-aebb-409f-8216-55ceb77a2454', sede_id: 's1', qty: 6 },
                    ],
                },
                recent_commands: [],
            }],
        });
        const cloudRes = await cloud.loaders.loadStock(cloud.client, { force: true });
        expect(cloudRes.products.map((p) => p.productId)).toEqual(['p1']);
    });

    it('getSyncFeedback reporta estado pendiente y luego aplicado en caja al confirmar snapshot', async () => {
        let serverCommands = [];
        let pushedAt = '2026-12-02T22:00:00Z';
        let capturedId = null;
        const cloud = createCloudSupervisorClient({
            sessionToken: 'tok-fb',
            rpcCaller: async (fn, args) => {
                if (fn === 'lan_supervisor_get_snapshot') {
                    return [{
                        account_id: 'acc-1',
                        account_name: 'Tienda',
                        pushed_at: pushedAt,
                        snapshot: {
                            sedes: [{ id: 's1', name: 'Principal' }],
                            products: [{ id: 'p1', version: 1, data: { id: 'p1', name: 'Café', priceUsd: 2 } }],
                            stockLevels: [{ product_id: 'p1', sede_id: 's1', qty: 3 }],
                        },
                        recent_commands: serverCommands,
                    }];
                }
                if (fn === 'lan_supervisor_enqueue') {
                    capturedId = args.p_id;
                    return [{ id: capturedId, status: 'pending' }];
                }
                return null;
            },
        });

        await cloud.loaders.loadSupervisorProducts(cloud.client, { force: true });
        await cloud.loaders.adjustSupervisorStock(cloud.client, 'tok-fb', {
            productId: 'p1',
            reason: 'AJUSTE',
            qty: 2,
            sedeId: 's1',
        });

        const fbPending = cloud.client.getSyncFeedback();
        expect(fbPending.pendingCount).toBe(1);
        expect(fbPending.productStates.p1).toMatchObject({ key: 'pending', tone: 'warning' });

        serverCommands = [{ id: capturedId, action: 'adjust_stock', status: 'applied' }];
        pushedAt = '2026-12-02T22:00:05Z';
        await cloud.loaders.loadSupervisorProducts(cloud.client, { force: true });

        const fbDone = cloud.client.getSyncFeedback();
        expect(fbDone.pendingCount).toBe(0);
        expect(fbDone.productStates.p1).toMatchObject({ key: 'applied', tone: 'success' });
        expect(cloud.client.consumeOutcome()?.status).toBe('applied');
    });

    it('SupervisorLanProductModal sincroniza USD <-> Bs sin comas en inputs numéricos de niveles', async () => {
        const prodToEdit = {
            id: 'p-conv',
            name: 'Producto Multinivel',
            priceUsd: 1.9,
            costUsd: 0.83,
            unit: 'unidad',
            unitsPerPackage: 6,
            packagingMode: 'multilevel',
            presentations: [
                { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, sellable: true, priceUsd: 1.9, costUsd: 0.83 },
                { id: 'mid', level: 2, name: 'Paquete', containsQty: 6, sellable: true, priceUsd: 5.0, costUsd: 5.0 },
                { id: 'pack', level: 3, name: 'Caja', containsQty: 4, sellable: true, priceUsd: 18.9934, costUsd: 20.0 },
            ],
        };
        const setInput = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(
                <SupervisorLanProductModal
                    isOpen
                    productToEdit={prodToEdit}
                    products={[prodToEdit]}
                    categories={[]}
                    sedes={[]}
                    rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 880 } }}
                    onClose={() => {}}
                    onSave={() => {}}
                />,
            );
        });

        expect(container.querySelector('input[aria-label="Precio Bs de Unidad"]')?.value).toBe('1672.00');
        expect(container.querySelector('input[aria-label="Precio Bs de Paquete"]')?.value).toBe('4400.00');
        expect(container.querySelector('input[aria-label="Precio Bs de Caja"]')?.value).toBe('16714.19');

        await act(async () => {
            setInput(container.querySelector('input[aria-label="Precio Bs de Paquete"]'), '8800');
        });
        expect(container.querySelector('input[aria-label="Precio USD de Paquete"]')?.value).toBe('10.00');

        await act(async () => {
            setInput(container.querySelector('input[aria-label="Precio USD de Unidad"]'), '2.50');
        });
        expect(container.querySelector('input[aria-label="Precio Bs de Unidad"]')?.value).toBe('2200.00');

        act(() => root.unmount());
        container.remove();
    });

    it('SupervisorLanProductModal conserva el modo presentaciones aunque el padre re-renderice con una nueva referencia', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        await act(async () => {
            root.render(
                <SupervisorLanProductModal
                    isOpen
                    productToEdit={{ id: 'p1', name: '5 Especies Teres', priceUsd: 1.9, costUsd: 0 }}
                    products={[{ id: 'p1', name: '5 Especies Teres' }]}
                    categories={[]}
                    sedes={[]}
                    rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 880 } }}
                    onClose={() => {}}
                    onSave={() => {}}
                />,
            );
        });

        const presBtn = Array.from(container.querySelectorAll('button[role="radio"]')).find(
            (btn) => btn.textContent?.includes('Presentaciones'),
        );
        expect(presBtn).toBeTruthy();

        await act(async () => {
            presBtn.click();
        });

        expect(presBtn.getAttribute('aria-checked')).toBe('true');
        expect(container.textContent).toContain('Plantillas rápidas');

        // Re-render con nuevo literal productToEdit y nuevo array sedes/products (como tras polling/SSE/clear notice)
        await act(async () => {
            root.render(
                <SupervisorLanProductModal
                    isOpen
                    productToEdit={{ id: 'p1', name: '5 Especies Teres', priceUsd: 1.9, costUsd: 0 }}
                    products={[{ id: 'p1', name: '5 Especies Teres' }]}
                    categories={[]}
                    sedes={[{ id: 's1', name: 'Principal' }]}
                    rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 880 } }}
                    onClose={() => {}}
                    onSave={() => {}}
                />,
            );
        });

        const presBtnAfter = Array.from(container.querySelectorAll('button[role="radio"]')).find(
            (btn) => btn.textContent?.includes('Presentaciones'),
        );
        expect(presBtnAfter?.getAttribute('aria-checked')).toBe('true');
        expect(container.textContent).toContain('Plantillas rápidas');

        act(() => root.unmount());
        container.remove();
    });

    it('PresentationHierarchyBuilder permite borrar la cantidad de un nivel para escribir 10', async () => {
        let latestPresentations = null;
        function Wrapper() {
            const [mode, setMode] = React.useState('multilevel');
            const [presentations, setPresentations] = React.useState([
                { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, factorToBase: 1, sellable: true },
                { id: 'pack', level: 2, name: 'Caja', containsQty: 2, factorToBase: 2, sellable: true },
            ]);
            latestPresentations = presentations;
            return (
                <PresentationHierarchyBuilder
                    packagingMode={mode}
                    onSelectMode={setMode}
                    presentations={presentations}
                    onChangePresentations={setPresentations}
                />
            );
        }

        const setInput = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(<Wrapper />);
        });

        const getQtyInput = () => container.querySelector('input[aria-label="Cantidad en Caja"]');
        expect(getQtyInput()?.value).toBe('2');

        await act(async () => {
            setInput(getQtyInput(), '');
        });
        expect(getQtyInput()?.value).toBe('');

        await act(async () => {
            setInput(getQtyInput(), '1');
        });
        expect(getQtyInput()?.value).toBe('1');

        await act(async () => {
            setInput(getQtyInput(), '10');
        });
        expect(getQtyInput()?.value).toBe('10');
        expect(latestPresentations?.find((p) => p.id === 'pack')?.containsQty).toBe(10);

        await act(async () => {
            setInput(getQtyInput(), '');
        });
        expect(getQtyInput()?.value).toBe('');
        await act(async () => {
            getQtyInput().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        expect(getQtyInput()?.value).toBe('2');

        act(() => root.unmount());
        container.remove();
    });

    it('productDraftStorage guarda, carga, valida contenido y limpia borradores', () => {
        clearProductDraft('supervisor');
        expect(hasMeaningfulDraftContent({})).toBe(false);
        expect(hasMeaningfulDraftContent({ name: 'Arroz' })).toBe(true);
        expect(hasMeaningfulDraftContent({ packagingMode: 'multilevel' })).toBe(true);

        const ok = saveProductDraft('supervisor', {
            mode: 'edit',
            productId: 'prod-1',
            productName: 'Arroz Mary',
            sedeId: 's1',
            state: { name: 'Arroz Mary', packagingMode: 'multilevel', priceUsd: '1.50' },
        });
        expect(ok).toBe(true);

        const loaded = loadProductDraft('supervisor');
        expect(loaded?.mode).toBe('edit');
        expect(loaded?.productId).toBe('prod-1');
        expect(loaded?.productName).toBe('Arroz Mary');
        expect(loaded?.state?.packagingMode).toBe('multilevel');

        clearProductDraft('supervisor');
        expect(loadProductDraft('supervisor')).toBeNull();
    });

    it('SupervisorLanProductModal guarda borrador al ocultarse la pestaña y permite continuar tras recargar', async () => {
        clearProductDraft('supervisor');
        const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

        const setInput = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        try {
            await act(async () => {
                root.render(
                    <SupervisorLanProductModal
                        isOpen
                        productToEdit={null}
                        products={[]}
                        categories={[]}
                        sedes={[]}
                        rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 880 } }}
                        onClose={() => {}}
                        onSave={() => {}}
                    />,
                );
            });

            const nameInput = container.querySelector('input[aria-label="Nombre del producto"]')
                || Array.from(container.querySelectorAll('input')).find((inp) => inp.placeholder?.toLowerCase().includes('harina') || inp.id?.includes('name'));
            if (nameInput) {
                await act(async () => {
                    setInput(nameInput, 'Harina Pan Draft');
                });
            }

            const moreBtn = container.querySelector('[data-testid="product-more-options-toggle"]');
            if (moreBtn) {
                await act(async () => {
                    moreBtn.click();
                });
            }

            const presBtn = Array.from(container.querySelectorAll('button[role="radio"]')).find(
                (btn) => btn.textContent?.includes('Presentaciones'),
            );
            await act(async () => {
                presBtn?.click();
            });

            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
            await act(async () => {
                document.dispatchEvent(new Event('visibilitychange'));
            });

            const saved = loadProductDraft('supervisor');
            expect(saved).not.toBeNull();
            expect(saved?.state?.packagingMode).toBe('multilevel');
            if (nameInput) {
                expect(saved?.state?.name).toBe('Harina Pan Draft');
            }

            // Simula recarga/reapertura con resumeDraft
            act(() => root.unmount());
            const container2 = document.createElement('div');
            document.body.appendChild(container2);
            const root2 = createRoot(container2);

            await act(async () => {
                root2.render(
                    <SupervisorLanProductModal
                        isOpen
                        productToEdit={null}
                        resumeDraft={saved}
                        products={[]}
                        categories={[]}
                        sedes={[]}
                        rateInfo={{ rateMode: 'bcv', raw: { bcvRate: 880 } }}
                        onClose={() => {}}
                        onSave={() => {}}
                    />,
                );
            });

            const presBtnAfter = Array.from(container2.querySelectorAll('button[role="radio"]')).find(
                (btn) => btn.textContent?.includes('Presentaciones'),
            );
            expect(presBtnAfter?.getAttribute('aria-checked')).toBe('true');
            expect(container2.textContent).toContain('Plantillas rápidas');

            act(() => root2.unmount());
            container2.remove();
        } finally {
            if (originalVisibility) {
                Object.defineProperty(document, 'visibilityState', originalVisibility);
            } else {
                delete document.visibilityState;
            }
            clearProductDraft('supervisor');
            container.remove();
        }
    });

    it('StockBreakdownInput muestra equivalencias por nivel, modo En unidades y alerta en Bultos', async () => {
        let latestLowAlert = '5';
        function Wrapper() {
            const presentations = [
                { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, factorToBase: 1, sellable: true },
                { id: 'pack', level: 2, name: 'Bulto', containsQty: 24, factorToBase: 24, sellable: true },
            ];
            const [stock, setStock] = React.useState('68');
            const [stockByLevel, setStockByLevel] = React.useState({ pack: 2, unit: 20 });
            const [lowStockAlert, setLowStockAlert] = React.useState('5');
            latestLowAlert = lowStockAlert;
            return (
                <StockBreakdownInput
                    packagingMode="multilevel"
                    presentations={presentations}
                    stock={stock}
                    setStock={setStock}
                    stockByLevel={stockByLevel}
                    setStockByLevel={(nextMap, lvls) => {
                        setStockByLevel(nextMap);
                        const total = lvls.reduce((acc, l) => acc + (Number(nextMap[l.id]) || 0) * l.factorToBase, 0);
                        setStock(String(total));
                    }}
                    lowStockAlert={lowStockAlert}
                    setLowStockAlert={setLowStockAlert}
                />
            );
        }

        const setInput = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        await act(async () => {
            root.render(<Wrapper />);
        });

        expect(container.querySelector('[data-testid="stock-total-base"]')?.textContent).toContain('Total: 68 Unidades');
        expect(container.textContent).toContain('× 24 = 48 Unidades');

        await act(async () => {
            container.querySelector('[data-testid="stock-mode-units"]')?.click();
        });
        await act(async () => {
            setInput(container.querySelector('[data-testid="stock-total-units-input"]'), '50');
        });
        expect(container.querySelector('[data-testid="stock-total-base"]')?.textContent).toContain('Total: 50 Unidades');
        expect(container.querySelector('[data-testid="stock-units-breakdown"]')?.textContent).toContain('2 Bultos + 2 Unidades');

        await act(async () => {
            container.querySelector('[data-testid="alert-mode-top"]')?.click();
        });
        await act(async () => {
            setInput(container.querySelector('[data-testid="stock-alert-top-input"]'), '1');
        });
        expect(latestLowAlert).toBe('24');
        expect(container.querySelector('[data-testid="stock-alert-equivalence"]')?.textContent).toContain('= 24 Unidades');

        act(() => root.unmount());
        container.remove();
    });

    it('pestaña de Tasa en Supervisor muestra los valores reales de cada tasa sincronizada', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        const loaders = {
            loadDaySummary: async () => [],
            loadCurrentRate: async () => ({
                rateMode: 'usdt',
                customRate: '880',
                copEnabled: false,
                tasaCop: '',
                raw: {
                    autoRates: { bcv: 42.5, euro: 45.8, usdt: 1078 },
                },
            }),
        };

        await act(async () => {
            root.render(<NubeOwnerDashboard client={{}} accountName="prueba" memberName="Dueño (Internet)" onLogout={() => {}} loaders={loaders} />);
        });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-tasa"]')?.click();
            await new Promise((r) => setTimeout(r, 0));
        });

        const fmtExpected = (n) => `${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
        expect(container.querySelector('[data-testid="supervisor-rate-value-bcv"]')?.textContent).toBe(fmtExpected(42.5));
        expect(container.querySelector('[data-testid="supervisor-rate-value-euro"]')?.textContent).toBe(fmtExpected(45.8));
        expect(container.querySelector('[data-testid="supervisor-rate-value-usdt"]')?.textContent).toBe(fmtExpected(1078));
        expect(container.querySelector('[data-testid="supervisor-rate-value-manual"]')?.textContent).toBe(fmtExpected(880));

        act(() => root.unmount());
        container.remove();
    });

    it('ChangeCard muestra el monto exacto en Todo en $, Todo en Bs y resumen de entrega', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        const baseProps = {
            cambioUSD: 0.75,
            tasaSegura: 1078,
            handleVueltoDistChange: () => {},
            elegirVuelto: () => {},
            remainingChangeUsd: 0,
            remainingChangeBs: 0,
            isTipDonated: false,
            toggleTipDonated: () => {},
            cashKeptUsd: 0,
            isChangeCredited: false,
            handleCreditChange: () => {},
            setIsChangeCredited: () => {},
            walletRemainderUsd: 0,
            clienteSeleccionado: null,
        };

        await act(async () => {
            root.render(<ChangeCard {...baseProps} distVueltoUSD="0.75" distVueltoBS="" />);
        });

        const expectedBs = (0.75 * 1078).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        expect(container.textContent).toContain('$0.75');
        expect(container.textContent).toContain(`Bs ${expectedBs}`);
        expect(container.querySelector('[data-testid="pos-change-delivery-summary"]')?.textContent).toContain('Entregas: $0.75 en efectivo');

        await act(async () => {
            root.render(<ChangeCard {...baseProps} distVueltoUSD="" distVueltoBS={String(0.75 * 1078)} />);
        });

        expect(container.querySelector('[data-testid="pos-change-delivery-summary"]')?.textContent).toContain(`Entregas: Bs ${expectedBs}`);

        act(() => root.unmount());
        container.remove();
    });

    it('DaySummary usa color verde (emerald) cuando una caja está abierta', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        await act(async () => {
            root.render(
                <DaySummary
                    rows={[{ device_id: 'd1', caja_letter: 'A', sede_name: 'Principal', ventas: 0, ventas_usd: 0, cobros_usd: 0, egresos_usd: 0, caja_abierta: true }]}
                />,
            );
        });

        expect(container.innerHTML).toContain('bg-emerald-500');
        expect(container.innerHTML).not.toContain('bg-amber-500');
        expect(container.textContent).toContain('Abierta');

        act(() => root.unmount());
        container.remove();
    });

    it('NubeOwnerDashboard en modo Cloud Supervisor actualiza apertura de caja automáticamente sin recargar', async () => {
        vi.useFakeTimers();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        let isOpenNow = false;
        let outCount = 0;
        let diffCount = 0;
        let liveRate = 880;
        const cloudClient = {
            isCloudSupervisor: true,
            getSyncFeedback: () => ({ pendingCount: 0, productStates: {} }),
        };
        const loaders = {
            loadDaySummary: async () => [{ device_id: 'd1', caja_letter: 'A', sede_name: 'Principal', ventas: 0, ventas_usd: 0, cobros_usd: 0, egresos_usd: 0, caja_abierta: isOpenNow }],
            loadRecentSales: async () => [],
            loadSupervisorProducts: async () => ({
                products: outCount > 0 ? [{ id: 'p1', name: 'Harina', totalStock: 0, lowStockAlert: 5 }] : [{ id: 'p1', name: 'Harina', totalStock: 10, lowStockAlert: 5 }],
                sedes: [],
            }),
            loadCustomers: async () => [],
            loadDiscrepancies: async () => (diffCount > 0 ? [{ id: 'd1', name: 'Harina', sold_qty: 1, expected_qty: 0 }] : []),
            loadCurrentRate: async () => ({ rateMode: 'bcv', customRate: '', raw: { autoRates: { bcv: liveRate } } }),
        };

        try {
            await act(async () => {
                root.render(<NubeOwnerDashboard client={cloudClient} accountName="prueba" memberName="Dueño (Internet)" onLogout={() => {}} loaders={loaders} />);
            });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(50);
            });

            expect(container.querySelector('[data-testid="supervisor-today-shift-bar"]')?.textContent).toContain('Cerrada');
            expect(container.querySelector('[data-testid="supervisor-live-badge"]')?.textContent).toContain('En vivo');

            isOpenNow = true;
            outCount = 1;
            diffCount = 1;
            liveRate = 920;
            await act(async () => {
                await vi.advanceTimersByTimeAsync(60_500);
            });

            expect(container.querySelector('[data-testid="supervisor-today-shift-bar"]')?.textContent).toContain('Abierta');
            expect(container.querySelector('[data-testid="supervisor-today-shift-bar"]')?.textContent).toContain('Turno en curso');
            expect(container.textContent).toContain('1 agotado');
            expect(container.textContent).toContain('1 diferencia');
            expect(container.querySelector('[data-testid="owner-tab-tasa"]')?.textContent).toContain('920');
        } finally {
            act(() => root.unmount());
            container.remove();
            vi.useRealTimers();
        }
    });
});
