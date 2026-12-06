import { describe, it, expect, vi } from 'vitest';
import {
    computeRunningBalances,
    buildLocalProductKardex,
    loadProductKardex,
    buildLocalGlobalKardex,
    loadGlobalKardex,
} from '../../src/services/productKardexService';

describe('productKardexService', () => {
    describe('computeRunningBalances', () => {
        it('calcula saldo antes y después caminando hacia atrás en productos enteros', () => {
            const movs = [
                { id: '3', qty: -2, reason: 'VENTA' },
                { id: '2', qty: 12, reason: 'COMPRA' },
                { id: '1', qty: -5, reason: 'VENTA' },
            ];
            const res = computeRunningBalances(movs, 15, false);
            expect(res[0]).toMatchObject({ id: '3', balanceBefore: 17, balanceAfter: 15 });
            expect(res[1]).toMatchObject({ id: '2', balanceBefore: 5, balanceAfter: 17 });
            expect(res[2]).toMatchObject({ id: '1', balanceBefore: 10, balanceAfter: 5 });
        });

        it('mantiene precisión de 3 decimales en productos a granel', () => {
            const movs = [
                { id: '2', qty: -0.35, reason: 'VENTA' },
                { id: '1', qty: 1.5, reason: 'COMPRA' },
            ];
            const res = computeRunningBalances(movs, 2.15, true);
            expect(res[0]).toMatchObject({ balanceBefore: 2.5, balanceAfter: 2.15 });
            expect(res[1]).toMatchObject({ balanceBefore: 1, balanceAfter: 2.5 });
        });
    });

    describe('loadProductKardex (servidor)', () => {
        it('lee stock_movements, traduce empleado y caja, y calcula saldos', async () => {
            const mockClient = {
                from: vi.fn((table) => {
                    if (table === 'stock_movements') {
                        return {
                            select: () => ({
                                eq: () => ({
                                    order: () => ({
                                        limit: async () => ({
                                            data: [
                                                {
                                                    id: 'm2',
                                                    product_id: 'p1',
                                                    qty: -3,
                                                    reason: 'VENTA',
                                                    reference: 'C1-00010',
                                                    device_id: 'dev-1',
                                                    member_id: 'mem-1',
                                                    server_at: '2026-12-05T15:00:00.000Z',
                                                    note: null,
                                                },
                                                {
                                                    id: 'm1',
                                                    product_id: 'p1',
                                                    qty: 10,
                                                    reason: 'COMPRA',
                                                    reference: 'supervisor',
                                                    device_id: 'dev-1',
                                                    member_id: 'mem-2',
                                                    server_at: '2026-12-05T10:00:00.000Z',
                                                    note: 'Reposición mañana',
                                                },
                                            ],
                                            error: null,
                                        }),
                                    }),
                                }),
                            }),
                        };
                    }
                    if (table === 'account_members') {
                        return {
                            select: async () => ({
                                data: [
                                    { id: 'mem-1', display_name: 'María' },
                                    { id: 'mem-2', display_name: 'Luigi' },
                                ],
                                error: null,
                            }),
                        };
                    }
                    if (table === 'account_devices') {
                        return {
                            select: async () => ({
                                data: [{ id: 'dev-1', caja_letter: 'C1' }],
                                error: null,
                            }),
                        };
                    }
                    return { select: async () => ({ data: [], error: null }) };
                }),
            };

            const res = await loadProductKardex(
                { id: 'p1', name: 'Harina PAN', stock: 7 },
                { client: mockClient },
            );

            expect(res.source).toBe('server');
            expect(res.movements).toHaveLength(2);
            expect(res.movements[0]).toMatchObject({
                id: 'm2',
                reason: 'VENTA',
                qty: -3,
                actorName: 'María',
                cajaLabel: 'Caja C1',
                balanceBefore: 10,
                balanceAfter: 7,
            });
            expect(res.movements[1]).toMatchObject({
                id: 'm1',
                reason: 'COMPRA',
                qty: 10,
                actorName: 'Luigi',
                note: 'Reposición mañana',
                balanceBefore: 0,
                balanceAfter: 10,
            });
        });

        it('traduce referencias UUID de ventas al correlativo corto y oculta UUIDs sin coincidencia', async () => {
            const uuidFound = 'edb1070d-af57-4487-afdc-23ff0515ab16';
            const uuidMissing = '11111111-2222-3333-4444-555555555555';
            const mockClient = {
                from: vi.fn((table) => {
                    if (table === 'stock_movements') {
                        return {
                            select: () => ({
                                eq: () => ({
                                    order: () => ({
                                        limit: async () => ({
                                            data: [
                                                {
                                                    id: 'm2',
                                                    product_id: 'p1',
                                                    qty: -1,
                                                    reason: 'VENTA',
                                                    reference: uuidFound,
                                                    server_at: '2026-12-05T15:00:00.000Z',
                                                },
                                                {
                                                    id: 'm1',
                                                    product_id: 'p1',
                                                    qty: -2,
                                                    reason: 'VENTA',
                                                    reference: uuidMissing,
                                                    server_at: '2026-12-05T14:00:00.000Z',
                                                },
                                            ],
                                            error: null,
                                        }),
                                    }),
                                }),
                            }),
                        };
                    }
                    if (table === 'sales') {
                        return {
                            select: () => ({
                                in: async () => ({
                                    data: [{ id: uuidFound, number: 'B-00012' }],
                                    error: null,
                                }),
                            }),
                        };
                    }
                    return { select: async () => ({ data: [], error: null }) };
                }),
            };

            const res = await loadProductKardex(
                { id: 'p1', name: 'Galleta', stock: 10 },
                { client: mockClient },
            );

            expect(res.movements[0].reference).toBe('#B-00012');
            expect(res.movements[1].reference).toBeNull();
        });

        it('cae a vista local si falla la consulta al servidor', async () => {
            const failingClient = {
                from: () => ({
                    select: () => ({
                        eq: () => ({
                            order: () => ({
                                limit: async () => ({ data: null, error: { message: 'Network error' } }),
                            }),
                        }),
                    }),
                }),
            };
            const mockStorage = {
                getItem: async () => [
                    {
                        id: 's1',
                        timestamp: '2026-12-05T12:00:00.000Z',
                        tipo: 'VENTA',
                        saleNumber: 'C1-00001',
                        items: [{ id: 'p1', qty: 2 }],
                    },
                    {
                        id: 'adj1',
                        timestamp: '2026-12-05T11:00:00.000Z',
                        tipo: 'AJUSTE_ENTRADA',
                        items: [{ id: 'p1', qty: 6 }],
                    },
                ],
            };

            const res = await loadProductKardex(
                { id: 'p1', name: 'Harina PAN', stock: 4 },
                { client: failingClient, storage: mockStorage },
            );

            expect(res.source).toBe('local');
            expect(res.fallbackReason).toContain('Network error');
            expect(res.movements).toHaveLength(2);
            expect(res.movements[0]).toMatchObject({ reason: 'VENTA', qty: -2, balanceBefore: 6, balanceAfter: 4 });
            expect(res.movements[1]).toMatchObject({ reason: 'AJUSTE', qty: 6, balanceBefore: 0, balanceAfter: 6 });
        });
    });

    describe('buildLocalProductKardex', () => {
        it('incluye línea de anulación cuando una venta local fue anulada', () => {
            const list = buildLocalProductKardex(
                [
                    {
                        id: 's1',
                        timestamp: '2026-12-05T10:00:00.000Z',
                        voidedAt: '2026-12-05T10:05:00.000Z',
                        status: 'ANULADA',
                        voidReason: 'Error de cobro',
                        items: [{ id: 'p1', qty: 3 }],
                    },
                ],
                { id: 'p1', stock: 10 },
            );
            expect(list).toHaveLength(2);
            expect(list[0]).toMatchObject({ reason: 'ANULACION', qty: 3, balanceBefore: 7, balanceAfter: 10 });
            expect(list[1]).toMatchObject({ reason: 'VENTA', qty: -3, balanceBefore: 10, balanceAfter: 7 });
        });
    });

    describe('loadGlobalKardex y buildLocalGlobalKardex', () => {
        it('consulta stock_movements por rango de fechas y resuelve producto, empleado, caja y correlativo', async () => {
            const uuidSale = 'edb1070d-af57-4487-afdc-23ff0515ab16';
            const gteSpy = vi.fn();
            const lteSpy = vi.fn();
            const mockClient = {
                from: vi.fn((table) => {
                    if (table === 'stock_movements') {
                        const chain = {
                            select: () => chain,
                            gte: (...args) => { gteSpy(...args); return chain; },
                            lte: (...args) => { lteSpy(...args); return chain; },
                            order: () => chain,
                            limit: async () => ({
                                data: [
                                    {
                                        id: 'g1',
                                        product_id: 'p1',
                                        qty: -2,
                                        reason: 'VENTA',
                                        reference: uuidSale,
                                        device_id: 'd1',
                                        member_id: 'm1',
                                        server_at: '2026-12-05T15:00:00.000Z',
                                        note: null,
                                    },
                                ],
                                error: null,
                            }),
                        };
                        return chain;
                    }
                    if (table === 'account_members') {
                        return { select: async () => ({ data: [{ id: 'm1', display_name: 'Luigi' }], error: null }) };
                    }
                    if (table === 'account_devices') {
                        return { select: async () => ({ data: [{ id: 'd1', caja_letter: 'B' }], error: null }) };
                    }
                    if (table === 'sales') {
                        return { select: () => ({ in: async () => ({ data: [{ id: uuidSale, number: 'B-00012' }], error: null }) }) };
                    }
                    return { select: async () => ({ data: [], error: null }) };
                }),
            };

            const res = await loadGlobalKardex({
                from: '2026-12-01',
                to: '2026-12-05',
                products: [{ id: 'p1', name: 'Harina PAN', barcode: '759123' }],
                client: mockClient,
            });

            expect(gteSpy).toHaveBeenCalledWith('server_at', expect.any(String));
            expect(lteSpy).toHaveBeenCalledWith('server_at', expect.any(String));
            expect(res.source).toBe('server');
            expect(res.movements).toHaveLength(1);
            expect(res.movements[0]).toMatchObject({
                productName: 'Harina PAN',
                barcode: '759123',
                reason: 'VENTA',
                qty: -2,
                reference: '#B-00012',
                actorName: 'Luigi',
                cajaLabel: 'Caja B',
            });
        });

        it('buildLocalGlobalKardex filtra por fechas y respeta reason en ajustes locales', () => {
            const list = buildLocalGlobalKardex(
                [
                    {
                        id: 'old',
                        timestamp: '2026-11-01T10:00:00.000Z',
                        tipo: 'VENTA',
                        items: [{ id: 'p1', qty: 1 }],
                    },
                    {
                        id: 'new',
                        timestamp: '2026-12-05T14:00:00.000Z',
                        tipo: 'AJUSTE_ENTRADA',
                        reason: 'COMPRA',
                        note: 'Compra / reposición',
                        items: [{ id: 'p1', qty: 8 }],
                    },
                ],
                [{ id: 'p1', name: 'Harina PAN' }],
                { from: '2026-12-01', to: '2026-12-05' },
            );

            expect(list).toHaveLength(1);
            expect(list[0]).toMatchObject({
                productName: 'Harina PAN',
                reason: 'COMPRA',
                qty: 8,
                note: 'Compra / reposición',
            });
        });
    });
});
