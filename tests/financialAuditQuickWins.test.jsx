// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CierreCajaWizard from '../src/components/Dashboard/CierreCajaWizard.jsx';
import { buildAporteCajaRecord } from '../src/utils/cajaAporte.js';
import { calculateReportsData } from '../src/utils/reportsProcessor.js';
import { buildSupplierPaymentRecord } from '../src/utils/supplierPayment.js';
import { FinancialEngine } from '../src/core/FinancialEngine.js';
import { processCustomerTransaction } from '../src/utils/customerTransactionProcessor.js';
import { storageService } from '../src/utils/storageService.js';
import SupervisorTodayPanel from '../src/nube/supervisor/SupervisorTodayPanel.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let host;
let root;

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    host.remove();
    vi.restoreAllMocks();
});

describe('Auditoría financiera — 5 victorias rápidas', () => {
    it('CierreCajaWizard con blindClose=true oculta Ganancia, Egresos y Desglose por método en Paso 1', async () => {
        await act(async () => {
            root.render(
                <CierreCajaWizard
                    isOpen={true}
                    onClose={vi.fn()}
                    onConfirm={vi.fn()}
                    blindClose={true}
                    todaySales={[{ id: 's1', tipo: 'VENTA', totalUsd: 25, totalBs: 2000 }]}
                    todayTotalUsd={25}
                    todayTotalBs={2000}
                    todayProfit={500}
                    todayProfitUsd={7.5}
                    todayItemsSold={3}
                    todayExpensesUsd={4}
                    bcvRate={80}
                    paymentBreakdown={{
                        efectivo_usd: { total: 30, currency: 'USD', label: 'Efectivo $' },
                        _vuelto_usd: { total: 5, currency: 'USD', label: 'Vuelto En $ Entregado', isChange: true },
                    }}
                />,
            );
        });

        expect(host.textContent).toContain('1 venta');
        expect(host.textContent).toContain('3 artículos');
        expect(host.textContent).not.toContain('Desglose por método');
        expect(host.textContent).not.toContain('Efectivo $');
        expect(host.textContent).not.toContain('Vuelto En $ Entregado');
        expect(host.textContent).not.toContain('Ganancia');
        expect(host.textContent).not.toContain('Egresos');
    });

    it('CierreCajaWizard sin blindClose usa todayProfitUsd histórico y excluye buckets internos del desglose', async () => {
        await act(async () => {
            root.render(
                <CierreCajaWizard
                    isOpen={true}
                    onClose={vi.fn()}
                    onConfirm={vi.fn()}
                    blindClose={false}
                    todaySales={[{ id: 's1', tipo: 'VENTA', totalUsd: 25, totalBs: 2000 }]}
                    todayTotalUsd={25}
                    todayTotalBs={2000}
                    todayProfit={800}
                    todayProfitUsd={12.34}
                    todayItemsSold={2}
                    todayExpensesUsd={0}
                    bcvRate={100}
                    paymentBreakdown={{
                        efectivo_usd: { total: 30, currency: 'USD', label: 'Efectivo $' },
                        _vuelto_usd: { total: 5, currency: 'USD', label: 'Vuelto En $ Entregado', isChange: true },
                        _propina_usd: { total: 1, currency: 'USD', label: 'Propina Dejada En $', isTip: true },
                    }}
                />,
            );
        });

        // Si dividiera todayProfit / bcvRate daría $8.00; con todayProfitUsd debe mostrar +$12.34
        expect(host.textContent).toContain('+$12.34');
        expect(host.textContent).toContain('Efectivo En Dólares');
        expect(host.textContent).not.toContain('Vuelto En $ Entregado');
        expect(host.textContent).not.toContain('Propina Dejada En $');
    });

    it('buildAporteCajaRecord calcula totalUsd para que cash_day_summary sume los aportes', () => {
        const rec = buildAporteCajaRecord({
            aporteUsd: 20,
            aporteBs: 800,
            aporteCop: 0,
            bcvRate: 80,
            motivo: 'Sencillo para vuelto',
            now: new Date('2026-12-15T12:00:00.000Z'),
        });
        expect(rec.totalUsd).toBe(30);
        expect(rec.rate).toBe(80);
    });

    it('calculateReportsData excluye Autoconsumo (GASTO_INTERNO con afectaCaja:false) del paymentBreakdown', () => {
        const ts = new Date().toISOString();
        const today = ts.slice(0, 10);
        const res = calculateReportsData(
            [
                {
                    id: 'v1',
                    tipo: 'VENTA',
                    status: 'COMPLETADA',
                    timestamp: ts,
                    totalUsd: 10,
                    totalBs: 800,
                    rate: 80,
                    payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: 10, amountBs: 800 }],
                    items: [{ id: 'p1', name: 'Harina', qty: 1, priceUsd: 10, costUsd: 7 }],
                },
                {
                    id: 'auto1',
                    tipo: 'GASTO_INTERNO',
                    isAutoconsumo: true,
                    afectaCaja: false,
                    status: 'COMPLETADA',
                    timestamp: ts,
                    totalUsd: -3,
                    totalBs: -240,
                    payments: [{ methodId: 'autoconsumo', currency: 'USD', amountUsd: -3, amountBs: -240 }],
                },
            ],
            today,
            today,
            80,
            [],
            [],
        );
        expect(res.paymentBreakdown.autoconsumo).toBeUndefined();
        expect(res.paymentBreakdown.efectivo_usd?.total).toBe(10);
    });

    it('buildSupplierPaymentRecord redondea totalCop con mulR sin drift flotante', () => {
        const rec = buildSupplierPaymentRecord({
            supplier: { id: 'sup1', name: 'Distribuidora' },
            amountUsd: 19.99,
            amountBs: 1599.2,
            amountCop: 0,
            exchangeRate: 80,
            rateType: 'bcv',
            paymentMethod: 'efectivo_usd',
            currencyMode: 'USD',
            retiraCaja: true,
            tasaCop: 4100.15,
            copEnabled: true,
        });
        expect(rec.totalCop).toBe(-81962);
    });

    it('processCustomerTransaction guarda amountCop exacto en abonos COP sin drift en FinancialEngine', async () => {
        const mem = new Map([
            ['bodega_customers_v1', [{ id: 'c1', name: 'Pedro', deuda: 50, favor: 0 }]],
            ['bodega_sales_v1', []],
            ['bodega_customer_ledger_v1', []],
        ]);
        vi.spyOn(storageService, 'getItem').mockImplementation(async (k, def) => (mem.has(k) ? mem.get(k) : def));
        vi.spyOn(storageService, 'setItem').mockImplementation(async (k, v) => { mem.set(k, v); });

        const res = await processCustomerTransaction({
            transactionAmount: '50000',
            currencyMode: 'COP',
            type: 'ABONO',
            customer: { id: 'c1', name: 'Pedro', deuda: 50, favor: 0 },
            paymentMethod: 'efectivo_cop',
            bcvRate: 80,
            tasaCop: 4200,
            copEnabled: true,
        });

        expect(res.error).toBeUndefined();
        expect(res.sale.payments[0].amountCop).toBe(50000);
        const breakdown = FinancialEngine.calculatePaymentBreakdown([res.sale]);
        expect(breakdown.efectivo_cop.total).toBe(50000);
    });

    it('SupervisorTodayPanel no duplica ventas fiadas abonadas el mismo día y calcula margen sobre la muestra real', async () => {
        const nowIso = new Date().toISOString();
        await act(async () => {
            root.render(
                <SupervisorTodayPanel
                    daySummary={[{
                        device_id: 'd1',
                        caja_letter: 'A',
                        ventas: 60,
                        ventas_usd: 1000,
                        cobros_usd: 100,
                        egresos_usd: 20,
                        caja_abierta: true,
                    }]}
                    sales={[{
                        id: 's-fiado',
                        number: 'C1-00060',
                        status: 'completada',
                        total_usd: 100,
                        total_bs: 8000,
                        rate: 80,
                        device_at: nowIso,
                        server_at: nowIso,
                        payload: {
                            tipo: 'VENTA_FIADA',
                            fiadoUsd: 100,
                            items: [{ id: 'p1', name: 'Harina', qty: 10, priceUsd: 10, costUsd: 8 }],
                        },
                    }]}
                    products={[{ id: 'p1', name: 'Harina', priceUsd: 10, costUsd: 8, totalStock: 50 }]}
                    customers={[]}
                    bcvRate={80}
                />,
            );
        });

        // Ventas $1000 - Fiado $100 = $900 cobrados + $100 cobros - $20 egresos = $980,00 (no $1.080,00)
        expect(host.textContent).toContain('Dinero neto hoy');
        expect(host.textContent).toContain('$980,00');
        // Margen real de la venta detallada ($20 / $100 = 20%), no ($20 / $1000 = 2%)
        expect(host.textContent).toContain('Margen: 20%');
    });
});
