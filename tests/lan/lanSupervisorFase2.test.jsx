// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NubeOwnerDashboard from '../../src/nube/NubeOwnerDashboard';

async function flush(ms = 35) {
    await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
    });
}

function buildLoaders() {
    const nowIso = new Date().toISOString();
    const products = Array.from({ length: 45 }, (_, idx) => {
        const i = idx + 1;
        if (i === 1) {
            return {
                id: 'p-1',
                name: 'Harina PAN',
                barcode: '759001',
                priceUsd: 2,
                costUsd: 1.2,
                unit: 'unidad',
                category: 'harinas',
                lowStockAlert: 5,
                unitsPerPackage: 1,
                totalStock: 0,
                stockBySedeId: { s1: 0 },
                stockBySedeName: { Principal: 0 },
                searchText: 'harina pan 759001 harinas',
            };
        }
        if (i === 2) {
            return {
                id: 'p-2',
                name: 'Café Fama',
                barcode: '759002',
                priceUsd: 5,
                costUsd: 3.5,
                unit: 'unidad',
                category: 'bebidas',
                lowStockAlert: 5,
                unitsPerPackage: 1,
                totalStock: 3,
                stockBySedeId: { s1: 3 },
                stockBySedeName: { Principal: 3 },
                searchText: 'café fama 759002 bebidas',
            };
        }
        return {
            id: `p-${i}`,
            name: `Artículo ${String(i).padStart(2, '0')}`,
            barcode: `7590${i}`,
            priceUsd: 10,
            costUsd: 6,
            unit: 'unidad',
            category: 'viveres',
            lowStockAlert: 5,
            unitsPerPackage: 1,
            totalStock: 10,
            stockBySedeId: { s1: 10 },
            stockBySedeName: { Principal: 10 },
            searchText: `artículo ${i} 7590${i} viveres`,
        };
    });

    return {
        loadDaySummary: vi.fn().mockResolvedValue([
            { device_id: 'd1', caja_letter: 'A', sede_name: 'Principal', ventas: 2, ventas_usd: 25, cobros_usd: 5, egresos_usd: 3, caja_abierta: true },
        ]),
        loadRecentSales: vi.fn().mockResolvedValue([
            {
                id: 'sale-1',
                number: '#A-00010',
                total_usd: 25,
                total_bs: 1250,
                rate: 50,
                status: 'completada',
                offline: false,
                server_at: nowIso,
                payload: {
                    tipo: 'VENTA',
                    items: [{ productId: 'p-2', qty: 2, priceUsd: 5, costUsd: 3.5 }, { productId: 'p-3', qty: 1, priceUsd: 15, costUsd: 10 }],
                    payments: [
                        { methodId: 'efectivo_usd', methodLabel: 'Efectivo $', currency: 'USD', amount: 15, amountUsd: 15, amountBs: 0 },
                        { methodId: 'pago_movil', methodLabel: 'Pago Móvil', currency: 'BS', amount: 500, amountUsd: 10, amountBs: 500 },
                    ],
                },
            },
        ]),
        loadSupervisorProducts: vi.fn().mockResolvedValue({
            products,
            sedes: [{ id: 's1', name: 'Principal' }],
        }),
        loadDiscrepancies: vi.fn().mockResolvedValue([
            { id: 'disc-1', name: 'Harina PAN', expected_qty: 2, sold_qty: 3, created_at: nowIso },
        ]),
        loadSupervisorClosures: vi.fn().mockResolvedValue([
            {
                id: 'cierre-1',
                cierreNumber: 4,
                timestamp: nowIso,
                totalUsd: 180.5,
                totalBs: 9025,
                profitUsd: 52.25,
                salesCount: 19,
                cashier: 'María',
                deviceLabel: 'Caja A',
                diffUsd: 0,
            },
        ]),
        loadSupervisorSuppliers: vi.fn().mockResolvedValue({
            totalDebtUsd: 145,
            suppliers: [
                { id: 'sup-1', name: 'Distribuidora Norte', phone: '0414-000', rif: 'J-12345', debtUsd: 145, searchText: 'distribuidora norte j-12345' },
                { id: 'sup-2', name: 'Alimentos Sur', phone: '', rif: 'J-99999', debtUsd: 0, searchText: 'alimentos sur j-99999' },
            ],
            purchases: [
                { id: 'pur-1', date: nowIso, supplierName: 'Distribuidora Norte', totalUsd: 145, itemsCount: 6, note: 'Factura 88' },
            ],
        }),
        loadCustomers: vi.fn().mockResolvedValue([
            { id: 'c1', name: 'Carlos Pérez', phone: '0412', balance: -20, searchText: 'carlos pérez 0412' },
            { id: 'c2', name: 'Ana Gómez', phone: '0424', balance: 8, searchText: 'ana gomez 0424' },
        ]),
    };
}

describe('Fase 2 · Paridad completa Supervisor y Modo Consulta', () => {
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

    it('Hoy muestra KPIs, ganancia estimada, método de pago, alertas y DaySummary', async () => {
        const loaders = buildLoaders();
        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn(), from: vi.fn() }}
                    accountName="Bodega Central"
                    memberName="Luigi"
                    memberRole="dueno"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush(80);

        const kpis = container.querySelector('[data-testid="supervisor-today-kpis"]');
        const payments = container.querySelector('[data-testid="supervisor-today-payments"]');
        const alerts = container.querySelector('[data-testid="supervisor-today-alerts"]');
        expect(kpis?.textContent).toContain('$25,00');
        expect(kpis?.textContent).toContain('$8,00'); // (5-3.5)*2 + (15-10)*1 = 8.00
        expect(kpis?.textContent).toContain('$12,50'); // Ticket prom: 25 / 2
        expect(payments?.textContent).toContain('Efectivo $');
        expect(payments?.textContent).toContain('Pago Móvil');
        expect(alerts?.textContent).toContain('1 agotado');
        expect(alerts?.textContent).toContain('1 por acabarse');
        expect(alerts?.textContent).toContain('1 diferencia');
        expect(container.textContent).toContain('Hoy en todas las cajas');
    });

    it('Productos muestra valoración, filtros (Agotados, Stock bajo, categoría) y paginación de 40', async () => {
        const loaders = buildLoaders();
        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn(), from: vi.fn() }}
                    accountName="Bodega Central"
                    memberName="Luigi"
                    memberRole="dueno"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush(60);

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush(60);

        const valuation = container.querySelector('[data-testid="supervisor-inventory-valuation"]');
        expect(valuation?.textContent).toContain('Costo total');
        expect(valuation?.textContent).toContain('Valor venta');
        expect(valuation?.textContent).toContain('Ganancia esperada');
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(40);

        await act(async () => {
            container.querySelector('[data-testid="supervisor-filter-out"]').click();
        });
        await flush();
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(1);
        expect(container.textContent).toContain('Harina PAN');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-filter-low"]').click();
        });
        await flush();
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(1);
        expect(container.textContent).toContain('Café Fama');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-filter-all"]').click();
        });
        const catSelect = container.querySelector('[data-testid="supervisor-filter-category"]');
        await act(async () => {
            catSelect.click();
        });
        await act(async () => {
            container.querySelector('[data-testid="supervisor-filter-category-option-bebidas"]').click();
        });
        await flush();
        expect(container.querySelectorAll('[data-testid="supervisor-products-panel"] ul > li')).toHaveLength(1);
        expect(container.textContent).toContain('Café Fama');
    });

    it('Cierres, Proveedores y Clientes muestran datos completos y filtros', async () => {
        const loaders = buildLoaders();
        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn(), from: vi.fn() }}
                    accountName="Bodega Central"
                    memberName="Luigi"
                    memberRole="dueno"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush(60);

        // Cierres
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-cierres"]').click();
        });
        await flush(50);
        expect(container.querySelector('[data-testid="supervisor-closures-panel"]')?.textContent).toContain('Cierre #4');
        expect(container.textContent).toContain('Caja cuadrada');

        // Proveedores y Compras (dentro de Control)
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-control"]').click();
        });
        await flush(30);
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-proveedores"]').click();
        });
        await flush(50);
        expect(container.querySelector('[data-testid="supervisor-suppliers-panel"]')?.textContent).toContain('Distribuidora Norte');
        expect(container.textContent).toContain('$145,00');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-purchases-tab"]').click();
        });
        await flush();
        expect(container.textContent).toContain('Factura 88');

        // Clientes
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-clientes"]').click();
        });
        await flush(50);
        const custKpis = container.querySelector('[data-testid="supervisor-customers-kpis"]');
        expect(custKpis?.textContent).toContain('$20,00');
        expect(custKpis?.textContent).toContain('$8,00');

        await act(async () => {
            container.querySelector('[data-testid="supervisor-customer-filter-debt"]').click();
        });
        await flush();
        expect(container.textContent).toContain('Carlos Pérez');
        expect(container.textContent).not.toContain('Ana Gómez');
    });

    it('Modo Consulta (memberRole="consulta") ve todas las métricas sin ocultar costos ni ganancias, y sin botones de edición', async () => {
        const loaders = buildLoaders();
        await act(async () => {
            root.render(
                <NubeOwnerDashboard
                    client={{ rpc: vi.fn(), from: vi.fn() }}
                    accountName="Bodega Central"
                    memberName="Consulta"
                    memberRole="consulta"
                    onLogout={() => {}}
                    loaders={loaders}
                />,
            );
        });
        await flush(80);

        expect(container.querySelector('[data-testid="supervisor-today-kpis"]')?.textContent).toContain('$8,00');

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-productos"]').click();
        });
        await flush(50);
        expect(container.querySelector('[data-testid="supervisor-inventory-valuation"]')?.textContent).toContain('Ganancia esperada');
        expect(container.textContent).toContain('Costo: $3,50');
        expect(container.querySelector('[data-testid="supervisor-add-product"]')).toBeNull();
        expect(container.querySelector('[data-testid^="supervisor-edit-"]')).toBeNull();
        expect(container.querySelector('[data-testid^="supervisor-stock-"]')).toBeNull();
        expect(container.querySelector('[data-testid^="supervisor-delete-"]')).toBeNull();

        await act(async () => {
            container.querySelector('[data-testid="owner-primary-resumen"]').click();
        });
        await flush(30);
        await act(async () => {
            container.querySelector('[data-testid="owner-tab-ventas"]').click();
        });
        await flush(50);
        expect(container.querySelector('[data-testid^="supervisor-void-"]')).toBeNull();

        await act(async () => {
            container.querySelector('[data-testid="owner-tab-clientes"]').click();
        });
        await flush(50);
        expect(container.querySelector('[data-testid^="supervisor-abono-"]')).toBeNull();
    });
});
