/**
 * @vitest-environment jsdom
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import DashboardStats from '../src/components/Dashboard/DashboardStats';
import DashboardPorCaja from '../src/components/Dashboard/DashboardPorCaja';
import SalesHistory from '../src/components/Dashboard/SalesHistory';
import ReportsMetricsTab from '../src/components/Reports/ReportsMetricsTab';
import ReportsPurchasesTab from '../src/components/Reports/ReportsPurchasesTab';
import PaymentInputs from '../src/components/Sales/CheckoutModalPOS/components/PaymentInputs';
import PaymentFooter from '../src/components/Sales/CheckoutModalPOS/components/PaymentFooter';
import { formatRate } from '../src/utils/calculatorUtils';
import { FinancialEngine } from '../src/core/FinancialEngine';

afterEach(() => {
    cleanup();
});

describe('Auditoría 2026-12-19 — Fixes de regresión (H-01, H-02, UX-02, UX-03, UX-04)', () => {
    it('H-01 / UX-03: DashboardStats muestra "Ventas del turno" y aviso cuando el turno se abrió un día anterior', () => {
        render(
            <DashboardStats
                todayTotalUsd={13.59}
                todayTotalBs={12875.2}
                todayTotalCop={0}
                todaySales={[{ id: 'v1' }, { id: 'v2' }]}
                todayItemsSold={3}
                todayExpenses={[]}
                todayExpensesUsd={0}
                todayProfit={4000}
                todayProfitUsd={4.22}
                bcvRate={947.4024}
                canViewProfit={true}
                canManageCash={false}
                activeShiftOpening={{ id: 'ap-1', tipo: 'APERTURA_CAJA', timestamp: '2026-12-16T13:15:00.000Z' }}
                todayDate="2026-12-19"
            />
        );

        expect(screen.getByText(/Ventas del turno/i)).toBeTruthy();
        expect(screen.getByText(/Ganancia del turno/i)).toBeTruthy();
        expect(screen.getByText(/Egresos del turno/i)).toBeTruthy();
        expect(screen.getByTestId('dashboard-shift-previous-day-banner')).toBeTruthy();
    });

    it('H-01 / UX-03: DashboardPorCaja rotula "Por caja · turno activo" y marca turnos abiertos de días anteriores', () => {
        render(
            <DashboardPorCaja
                todayDate="2026-12-19"
                cajas={[
                    {
                        key: 'local',
                        name: 'Caja móvil',
                        isLocal: true,
                        salesCount: 2,
                        totalUsd: 13.59,
                        totalBs: 12875.2,
                        expectedUsd: 13.59,
                        expectedBs: 0,
                        opening: { id: 'ap-1', timestamp: '2026-12-16T13:15:00.000Z' },
                    },
                ]}
            />
        );

        expect(screen.getByText(/Por caja · turno activo/i)).toBeTruthy();
        expect(screen.getByText(/turno desde/i)).toBeTruthy();
    });

    it('H-02: formatRate expone hasta 4 decimales significativos para tasas BCV y coincide con FinancialEngine', () => {
        expect(formatRate(947.4)).toBe('947,40');
        expect(formatRate(947.4024)).toBe('947,4024');

        const oneUnit = FinancialEngine.buildCartTotals([{ id: 'm1', priceUsd: 2.5, qty: 1 }], null, 947.4024);
        const twoUnits = FinancialEngine.buildCartTotals([{ id: 'm1', priceUsd: 2.5, qty: 2 }], null, 947.4024);
        expect(oneUnit.totalBs).toBe(2368.51);
        expect(twoUnits.totalBs).toBe(4737.01);
    });

    it('UX-04: ReportsMetricsTab renderiza barras del gráfico con altura proporcional en contenedor h-full / flex-1', () => {
        render(
            <ReportsMetricsTab
                salesForStats={[]}
                salesForCashFlow={[]}
                historySales={[]}
                totalUsd={20.32}
                totalBs={19251.22}
                totalCop={0}
                totalItems={5}
                profit={0}
                paymentBreakdown={{}}
                topProducts={[]}
                salesByDay={[
                    { date: '2026-12-16', total: 13.59 },
                    { date: '2026-12-17', total: 6.73 },
                    { date: '2026-12-18', total: 0 },
                ]}
                maxDayTotal={13.59}
                bcvRate={947.4024}
                hideHistory={true}
            />
        );

        const bars = screen.getAllByTestId('reports-chart-bar');
        expect(bars).toHaveLength(3);
        expect(bars[0].style.height).toBe('100%');
        expect(parseFloat(bars[1].style.height)).toBeGreaterThan(45);
        expect(bars[2].style.height).toBe('3px');
        expect(bars[0].parentElement.className).toContain('flex-1');
    });

    it('UX-02: PaymentInputs muestra etiqueta explícita "Exacto" junto al monto faltante', () => {
        const inputRefs = { current: [] };
        render(
            <PaymentInputs
                metodosDivisa={[{ id: 'efectivo_usd', nombre: 'Efectivo $', icono: 'DollarSign' }]}
                metodosBs={[{ id: 'pago_movil', nombre: 'Pago Móvil', icono: 'Smartphone' }]}
                pagos={{}}
                handleInputChange={() => {}}
                llenarSaldo={() => {}}
                referencias={{}}
                handleRefChange={() => {}}
                inputRefs={inputRefs}
                handleInputKeyDown={() => {}}
                tasa={947.4024}
                sumarBillete={() => {}}
                faltaPorPagar={5}
                faltaPorPagarBS={4737.01}
            />
        );

        const exactLabels = screen.getAllByText('Exacto');
        expect(exactLabels.length).toBeGreaterThanOrEqual(2);
    });

    it('P1-1: SalesHistory en Hoy muestra estado de carga (y NO vacío falso) mientras daySalesStatus.loading está activo', () => {
        render(
            <SalesHistory
                sales={[]}
                recentSales={[]}
                todaySales={[]}
                bcvRate={947.4024}
                isAdmin={true}
                daySales={[]}
                daySalesStatus={{ loading: true, loadedAt: null, error: null, refresh: () => {} }}
            />
        );

        expect(screen.getByTestId('sales-history-loading')).toBeTruthy();
        expect(screen.queryByText(/Hoy no hay ventas en ninguna caja/i)).toBeNull();
    });

    it('P1-2: ReportsPurchasesTab titula "Registrar compra ya pagada" y destaca su alcance antes del formulario', () => {
        render(
            <ReportsPurchasesTab
                purchases={[]}
                from="2026-12-13"
                to="2026-12-19"
                rate={947.4024}
            />
        );

        expect(screen.getByText(/Registrar compra ya pagada/i)).toBeTruthy();
        expect(screen.getByTestId('purchases-scope-banner')).toBeTruthy();
    });

    it('P2-1: ReportsMetricsTab muestra montos exactos con 2 decimales ($13.59 y $6.73, no $14)', () => {
        render(
            <ReportsMetricsTab
                salesForStats={[]}
                salesForCashFlow={[]}
                historySales={[]}
                totalUsd={20.32}
                totalBs={19251.22}
                totalCop={0}
                totalItems={5}
                profit={0}
                paymentBreakdown={{}}
                topProducts={[]}
                salesByDay={[
                    { date: '2026-12-16', total: 13.59 },
                    { date: '2026-12-17', total: 6.73 },
                ]}
                maxDayTotal={13.59}
                bcvRate={947.4024}
                hideHistory={true}
            />
        );

        expect(screen.getByText('$13.59')).toBeTruthy();
        expect(screen.getByText('$6.73')).toBeTruthy();
    });

    it('P2-4: PaymentFooter en modo crédito sin cliente indica "ELIGE UN CLIENTE PARA FIAR" y bloquea el botón', () => {
        render(
            <PaymentFooter
                modo="credito"
                isProcessing={false}
                faltaPorPagar={5}
                totalPagadoGlobalUSD={0}
                clienteSeleccionado={null}
                onProcesar={() => {}}
            />
        );

        const btn = screen.getByRole('button', { name: /ELIGE UN CLIENTE PARA FIAR/i });
        expect(btn.disabled).toBe(true);
    });

    it('P0 Modo Oscuro: tokens.css NO invierte --color-surface-800/900/950 en .dark (evita tarjetas blancas con texto blanco)', () => {
        const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
        const darkBlockStart = css.indexOf('[data-theme="dark"]');
        expect(darkBlockStart).toBeGreaterThan(-1);
        const darkSlice = css.slice(darkBlockStart);
        expect(darkSlice).not.toMatch(/--color-surface-900\s*:/);
        expect(darkSlice).not.toMatch(/--color-surface-950\s*:/);
        expect(darkSlice).not.toMatch(/--color-surface-800\s*:/);
    });
});
