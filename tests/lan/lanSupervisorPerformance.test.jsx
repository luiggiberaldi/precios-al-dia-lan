// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NubeOwnerDashboard from '../../src/nube/NubeOwnerDashboard';
import { createCloudSupervisorClient } from '../../src/lan/cloudSupervisorClient';

async function flush(ms = 30) {
    await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
    });
}

async function setInputValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

function makeProducts(count = 2000) {
    return Array.from({ length: count }, (_, idx) => {
        const num = idx + 1;
        const name = `Producto ${String(num).padStart(4, '0')}`;
        const barcode = `759000${String(num).padStart(5, '0')}`;
        return {
            id: `prod-${num}`,
            name,
            barcode,
            priceUsd: Number((1 + (num % 20) * 0.25).toFixed(2)),
            costUsd: 1,
            unit: 'unidad',
            category: 'viveres',
            version: 1,
            raw: { id: `prod-${num}`, name, barcode },
            searchText: `${name} ${barcode} viveres`.toLowerCase(),
            totalStock: 10,
            stockBySedeId: { 'sede-1': 10 },
            stockBySedeName: { Principal: 10 },
        };
    });
}

describe('Fase 1 · Rendimiento Supervisor y Modo Consulta (paginación y caché)', () => {
    let container;
    let root;

    beforeEach(() => {
        localStorage.clear();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('monta solo 40 filas iniciales con 2.000 productos y carga de 40 en 40 al pulsar Mostrar más', async () => {
        const catalog = makeProducts(2000);
        const loaders = {
            loadDaySummary: vi.fn().mockResolvedValue([]),
            loadSupervisorProducts: vi.fn().mockResolvedValue({
                products: catalog,
                sedes: [{ id: 'sede-1', name: 'Principal' }],
            }),
        };

        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn() }}
                    accountName="Bodega"
                    memberName="Consulta"
                    memberRole="consulta"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush();

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush();

        const panel = container.querySelector('[data-testid="supervisor-products-panel"]');
        expect(panel).not.toBeNull();
        expect(panel.querySelectorAll('ul > li')).toHaveLength(40);
        expect(container.querySelector('[data-testid="supervisor-load-more-products-count"]')?.textContent)
            .toContain('Mostrando 40 de 2000 productos');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-load-more-products"]').click();
        });
        await flush();

        expect(panel.querySelectorAll('ul > li')).toHaveLength(80);
        expect(container.querySelector('[data-testid="supervisor-load-more-products-count"]')?.textContent)
            .toContain('Mostrando 80 de 2000 productos');
    });

    it('filtra entre los 2.000 productos al instante (encuentra #1999) y reinicia la ventana de paginación', async () => {
        const catalog = makeProducts(2000);
        const loaders = {
            loadDaySummary: vi.fn().mockResolvedValue([]),
            loadSupervisorProducts: vi.fn().mockResolvedValue({
                products: catalog,
                sedes: [{ id: 'sede-1', name: 'Principal' }],
            }),
        };

        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn() }}
                    accountName="Bodega"
                    memberName="Dueño"
                    memberRole="dueno"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush();

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush();

        await act(async () => {
            container.querySelector('[data-testid="supervisor-load-more-products"]').click();
        });
        await flush();
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(80);

        const searchInput = container.querySelector('[data-testid="supervisor-product-search"]');
        await setInputValue(searchInput, '1999');
        await flush(60);

        const rows = container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li');
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Producto 1999');

        await setInputValue(searchInput, '');
        await flush(60);
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(40);
    });

    it('no recarga Productos al cambiar de pestaña dentro del TTL, pero sí al pulsar Actualizar', async () => {
        const loadSupervisorProducts = vi.fn().mockResolvedValue({
            products: makeProducts(10),
            sedes: [{ id: 'sede-1', name: 'Principal' }],
        });
        const loaders = {
            loadDaySummary: vi.fn().mockResolvedValue([]),
            loadSupervisorProducts,
        };

        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn() }}
                    accountName="Bodega"
                    memberName="Dueño"
                    memberRole="dueno"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush();

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush();
        expect(loadSupervisorProducts).toHaveBeenCalledTimes(1);

        await act(async () => {
            container.querySelector('[data-testid="owner-primary-resumen"]').click();
        });
        await flush();
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush();
        expect(loadSupervisorProducts).toHaveBeenCalledTimes(1);

        await act(async () => {
            container.querySelector('button[aria-label="Actualizar"]').click();
        });
        await flush();
        expect(loadSupervisorProducts).toHaveBeenCalledTimes(2);
    });

    it('createCloudSupervisorClient reutiliza y deduplica snapshot dentro del TTL y lo invalida tras mutar', async () => {
        const rpcCaller = vi.fn(async (fn) => {
            if (fn === 'lan_supervisor_get_snapshot') {
                return [{
                    account_id: 'acc-1',
                    account_name: 'Bodega',
                    pushed_at: new Date().toISOString(),
                    snapshot: {
                        daySummary: [],
                        sales: [],
                        sedes: [{ id: 'sede-1', name: 'Principal' }],
                        products: [{ id: 'p1', version: 1, data: { name: 'Harina', priceUsd: 1.5, barcode: '123' } }],
                        stockLevels: [{ product_id: 'p1', sede_id: 'sede-1', qty: 5 }],
                        customers: [],
                        customerBalances: [],
                        discrepancies: [],
                    },
                    recent_commands: [],
                }];
            }
            if (fn === 'lan_supervisor_enqueue') {
                return [{ id: 'cmd-1', status: 'pending' }];
            }
            return [];
        });

        const sup = createCloudSupervisorClient({
            url: 'https://cloud.supabase.co',
            key: 'anon',
            sessionToken: 'sess-1',
            rpcCaller,
            snapshotCacheTtlMs: 8000,
        });

        await Promise.all([
            sup.loaders.loadDaySummary(),
            sup.loaders.loadSupervisorProducts(),
            sup.loaders.loadStock(),
        ]);
        expect(rpcCaller.mock.calls.filter(([fn]) => fn === 'lan_supervisor_get_snapshot')).toHaveLength(1);

        await sup.loaders.loadCustomers();
        expect(rpcCaller.mock.calls.filter(([fn]) => fn === 'lan_supervisor_get_snapshot')).toHaveLength(1);

        await sup.loaders.saveSupervisorProduct(null, null, {
            id: 'p1',
            name: 'Harina',
            priceUsd: 2,
        });
        await sup.loaders.loadSupervisorProducts();
        expect(rpcCaller.mock.calls.filter(([fn]) => fn === 'lan_supervisor_get_snapshot')).toHaveLength(2);
    });
});
