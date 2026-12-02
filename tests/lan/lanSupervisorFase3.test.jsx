// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NubeOwnerDashboard from '../../src/nube/NubeOwnerDashboard';

afterEach(cleanup);

function makeProducts() {
    return {
        sedes: [{ id: 's1', name: 'Principal' }, { id: 's2', name: 'Sucursal' }],
        products: [
            {
                id: 'p1',
                name: 'Harina PAN 1kg',
                barcode: '7591001',
                priceUsd: 1.5,
                costUsd: 1.0,
                unit: 'unidad',
                category: 'víveres',
                lowStockAlert: 5,
                unitsPerPackage: 20,
                totalStock: 10,
                stockBySedeId: { s1: 6, s2: 4 },
                stockBySedeName: { Principal: 6, Sucursal: 4 },
            },
            {
                id: 'p2',
                name: 'Refresco 2L',
                barcode: '7591002',
                priceUsd: 2.5,
                costUsd: 1.5,
                unit: 'unidad',
                category: 'bebidas',
                lowStockAlert: 4,
                unitsPerPackage: 6,
                totalStock: 2,
                stockBySedeId: { s1: 2, s2: 0 },
                stockBySedeName: { Principal: 2, Sucursal: 0 },
            },
        ],
    };
}

function makeBaseLoaders(overrides = {}) {
    return {
        loadDaySummary: vi.fn(async () => [{ total_usd: 100, sales_count: 2 }]),
        loadRecentSales: vi.fn(async () => []),
        loadSupervisorProducts: vi.fn(async () => makeProducts()),
        loadDiscrepancies: vi.fn(async () => []),
        loadSupervisorControl: vi.fn(async () => ({
            devices: [
                { id: 'd1', label: 'Caja 1', role: 'principal', last_seen_at: '2026-12-02T14:00:00Z' },
                { id: 'd2', label: 'Caja 2', role: 'caja', last_seen_at: '2026-12-02T14:05:00Z' },
            ],
            recentCommands: [
                { id: 'cmd1', action: 'adjust_stock', status: 'done', created_at: '2026-12-02T14:10:00Z' },
            ],
            discrepancies: [
                { id: 'disc1', name: 'Harina PAN 1kg', expected_qty: 1, sold_qty: 3, created_at: '2026-12-02T14:15:00Z' },
            ],
            pushedAt: '2026-12-02T14:20:00Z',
        })),
        adjustSupervisorStockBatch: vi.fn(async () => ({ ok: true })),
        saveSupervisorProduct: vi.fn(async () => ({ id: 'p-new' })),
        resolveSupervisorDiscrepancy: vi.fn(async () => ({ ok: true })),
        ...overrides,
    };
}

describe('NubeOwnerDashboard Fase 3 - Lotes, Producto y Control', () => {
    it('permite registrar movimiento de stock por lote usando bultos y lo oculta en modo consulta', async () => {
        const loaders = makeBaseLoaders();
        const client = { rpc: vi.fn() };
        const { unmount } = render(
            <NubeOwnerDashboard
                client={client}
                accountName="Bodega Central"
                memberName="Supervisor"
                memberRole="dueno"
                sessionToken="tok-1"
                onLogout={vi.fn()}
                loaders={loaders}
            />,
        );

        await screen.findByTestId('supervisor-today-kpis');
        fireEvent.click(screen.getByTestId('owner-tab-productos'));
        await screen.findByTestId('supervisor-batch-stock-btn');

        fireEvent.click(screen.getByTestId('supervisor-batch-stock-btn'));
        await screen.findByTestId('supervisor-batch-modal');

        fireEvent.click(screen.getByTestId('supervisor-batch-add-p1'));
        fireEvent.click(screen.getByTestId('supervisor-batch-add-p2'));

        // p1 tiene 20 por bulto: marcar bulto y poner qty = 2 => 40 unidades
        fireEvent.click(screen.getByTestId('supervisor-batch-bulto-p1'));
        fireEvent.change(screen.getByTestId('supervisor-batch-qty-p1'), { target: { value: '2' } });
        // p2 queda en unidades sueltas qty = 3
        fireEvent.change(screen.getByTestId('supervisor-batch-qty-p2'), { target: { value: '3' } });
        fireEvent.change(screen.getByTestId('supervisor-batch-note'), { target: { value: 'Factura #77' } });

        fireEvent.submit(screen.getByTestId('supervisor-batch-form'));

        await waitFor(() => expect(loaders.adjustSupervisorStockBatch).toHaveBeenCalledTimes(1));
        expect(loaders.adjustSupervisorStockBatch).toHaveBeenCalledWith(
            client,
            'tok-1',
            expect.objectContaining({
                reason: 'COMPRA',
                note: 'Factura #77',
                items: [
                    expect.objectContaining({ productId: 'p1', qty: 40 }),
                    expect.objectContaining({ productId: 'p2', qty: 3 }),
                ],
            }),
        );

        unmount();

        // En modo consulta no se muestra el boton de lote
        const roLoaders = makeBaseLoaders();
        render(
            <NubeOwnerDashboard
                client={{ rpc: vi.fn() }}
                accountName="Bodega Central"
                memberName="Consulta"
                memberRole="consulta"
                sessionToken="tok-2"
                onLogout={vi.fn()}
                loaders={roLoaders}
            />,
        );
        await screen.findByTestId('supervisor-today-kpis');
        fireEvent.click(screen.getByTestId('owner-tab-productos'));
        await screen.findByTestId('supervisor-products-panel');
        expect(screen.queryByTestId('supervisor-batch-stock-btn')).toBeNull();
    });

    it('envia categoria, unidad, bultos y alerta stock bajo con margen en vivo al crear producto', async () => {
        const loaders = makeBaseLoaders();
        const client = { rpc: vi.fn() };
        render(
            <NubeOwnerDashboard
                client={client}
                accountName="Bodega Central"
                memberName="Supervisor"
                memberRole="administrador"
                sessionToken="tok-3"
                onLogout={vi.fn()}
                loaders={loaders}
            />,
        );

        await screen.findByTestId('supervisor-today-kpis');
        fireEvent.click(screen.getByTestId('owner-tab-productos'));
        await screen.findByTestId('supervisor-add-product');
        fireEvent.click(screen.getByTestId('supervisor-add-product'));

        fireEvent.change(screen.getByTestId('supervisor-prod-name'), { target: { value: 'Arroz Premium 1kg' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-price'), { target: { value: '2.00' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-cost'), { target: { value: '1.20' } });
        expect(screen.getByTestId('supervisor-prod-margin').textContent).toContain('40%');

        fireEvent.change(screen.getByTestId('supervisor-prod-category'), { target: { value: 'granos' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-unit'), { target: { value: 'kg' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-upp'), { target: { value: '24' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-lowstock'), { target: { value: '8' } });
        fireEvent.change(screen.getByTestId('supervisor-prod-stock'), { target: { value: '15' } });

        fireEvent.submit(screen.getByTestId('supervisor-product-form'));

        await waitFor(() => expect(loaders.saveSupervisorProduct).toHaveBeenCalledTimes(1));
        expect(loaders.saveSupervisorProduct).toHaveBeenCalledWith(
            client,
            'tok-3',
            expect.objectContaining({
                name: 'Arroz Premium 1kg',
                priceUsd: '2.00',
                costUsd: '1.20',
                category: 'granos',
                unit: 'kg',
                unitsPerPackage: '24',
                lowStockAlert: '8',
                initialStock: '15',
            }),
        );
    });

    it('muestra dispositivos, ordenes remotas y diferencias en Control; oculta Resolver para consulta', async () => {
        const loaders = makeBaseLoaders();
        const { unmount } = render(
            <NubeOwnerDashboard
                client={{ rpc: vi.fn() }}
                accountName="Bodega Central"
                memberName="Supervisor"
                memberRole="dueno"
                sessionToken="tok-4"
                onLogout={vi.fn()}
                loaders={loaders}
            />,
        );

        await screen.findByTestId('supervisor-today-kpis');
        fireEvent.click(screen.getByTestId('owner-tab-control'));
        await screen.findByTestId('supervisor-control-panel');

        expect(screen.getByTestId('supervisor-control-devices').textContent).toContain('Caja 1');
        expect(screen.getByTestId('supervisor-control-commands').textContent).toContain('Movimiento de stock');
        expect(screen.getByTestId('supervisor-control-discrepancies').textContent).toContain('Harina PAN 1kg');
        expect(screen.getByTestId('supervisor-control-resolve-disc1')).toBeTruthy();

        unmount();

        render(
            <NubeOwnerDashboard
                client={{ rpc: vi.fn() }}
                accountName="Bodega Central"
                memberName="Consulta"
                memberRole="consulta"
                sessionToken="tok-5"
                onLogout={vi.fn()}
                loaders={makeBaseLoaders()}
            />,
        );

        await screen.findByTestId('supervisor-today-kpis');
        fireEvent.click(screen.getByTestId('owner-tab-control'));
        await screen.findByTestId('supervisor-control-panel');

        expect(screen.getByTestId('supervisor-control-devices').textContent).toContain('Caja 1');
        expect(screen.getByTestId('supervisor-control-commands').textContent).toContain('Movimiento de stock');
        expect(screen.queryByTestId('supervisor-control-resolve-disc1')).toBeNull();
    });
});
