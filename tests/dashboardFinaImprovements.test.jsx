// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardStats from '../src/components/Dashboard/DashboardStats';
import DashboardTopTodayCard from '../src/components/Dashboard/DashboardTopTodayCard';
import DashboardActionAlerts from '../src/components/Dashboard/DashboardActionAlerts';
import DashboardCashControls from '../src/components/Dashboard/DashboardCashControls';

afterEach(() => {
    cleanup();
});

describe('Mejoras del Inicio (comparativa Fina Partner)', () => {
    it('DashboardStats muestra variación porcentual y monto real vs. ayer', () => {
        render(
            <DashboardStats
                todayTotalUsd={125}
                todayTotalBs={12500}
                todayTotalCop={0}
                todaySales={[{ id: '1' }, { id: '2' }]}
                todayItemsSold={5}
                todayExpenses={[{ id: 'e1' }]}
                todayExpensesUsd={10}
                todayGastosUsd={10}
                todayProfit={3000}
                todayProfitUsd={30}
                bcvRate={100}
                canViewProfit
                canManageCash={false}
                yesterdayComparison={{ salesUsd: 100, salesCount: 1, profitUsd: 20, expensesUsd: 20 }}
            />
        );

        expect(screen.getByTestId('kpi-sales-vs-yesterday').textContent).toContain('+25%');
        expect(screen.getByTestId('kpi-sales-vs-yesterday').textContent).toContain('vs. ayer ($100.00)');
        expect(screen.getByTestId('kpi-profit-vs-yesterday').textContent).toContain('+50%');
        expect(screen.getByTestId('kpi-expenses-vs-yesterday').textContent).toContain('-50%');
    });

    it('DashboardTopTodayCard renderiza lista numerada de 3 productos y estado vacío tranquilo', () => {
        const onViewAll = vi.fn();
        const { rerender } = render(
            <DashboardTopTodayCard topProducts={[]} onViewAll={onViewAll} />
        );
        expect(screen.getByTestId('dashboard-top-today-card').textContent).toContain('Aún sin ventas hoy');

        rerender(
            <DashboardTopTodayCard
                topProducts={[
                    { name: 'Harina PAN', qty: 12, revenue: 14.4 },
                    { name: 'Arroz Mary', qty: 8, revenue: 8.8 },
                    { name: 'Aceite Vatel', qty: 4, revenue: 14 },
                    { name: 'Café Madrid', qty: 2, revenue: 6 },
                ]}
                onViewAll={onViewAll}
            />
        );
        const card = screen.getByTestId('dashboard-top-today-card');
        expect(card.textContent).toContain('Harina PAN');
        expect(card.textContent).toContain('12 u');
        expect(card.textContent).toContain('Aceite Vatel');
        expect(card.textContent).not.toContain('Café Madrid');
        fireEvent.click(screen.getByText('Ver todo'));
        expect(onViewAll).toHaveBeenCalledTimes(1);
    });

    it('DashboardActionAlerts muestra top 3 por cobrar y por pagar sin desplegar y estado Todo en orden', () => {
        const { rerender } = render(
            <DashboardActionAlerts
                outOfStockProducts={[]}
                lowStockProducts={[]}
                totalDeudas={{ count: 0, totalUsd: 0, top5: [] }}
                supplierDueAlerts={{ totalCount: 0, overdueCount: 0, dueSoonCount: 0, totalRemainingUsd: 0, items: [] }}
            />
        );
        expect(screen.getByTestId('dashboard-action-alerts').textContent).toContain('Todo en orden');

        rerender(
            <DashboardActionAlerts
                totalDeudas={{
                    count: 4,
                    totalUsd: 90,
                    top5: [
                        { id: 'c1', name: 'Carlos', deuda: 40 },
                        { id: 'c2', name: 'Ana', deuda: 25 },
                        { id: 'c3', name: 'Luis', deuda: 15 },
                        { id: 'c4', name: 'Marta', deuda: 10 },
                    ],
                }}
                supplierDueAlerts={{
                    totalCount: 2,
                    overdueCount: 1,
                    dueSoonCount: 1,
                    totalRemainingUsd: 150,
                    items: [
                        { id: 'f1', supplierName: 'Polar', invoiceNumber: '101', remainingUsd: 100, daysUntilDue: -2, isOverdue: true },
                        { id: 'f2', supplierName: 'Mary', invoiceNumber: '202', remainingUsd: 50, daysUntilDue: 1, isOverdue: false },
                    ],
                }}
            />
        );
        const rec = screen.getByTestId('dashboard-top-receivables');
        expect(rec.textContent).toContain('Carlos');
        expect(rec.textContent).toContain('+1 clientes más');
        const pay = screen.getByTestId('dashboard-top-payables');
        expect(pay.textContent).toContain('Polar');
        expect(pay.textContent).toContain('Vencida hace 2d');
    });

    it('DashboardCashControls muestra Reporte semanal solo al dueño/admin', () => {
        const onDownload = vi.fn();
        const { rerender } = render(
            <DashboardCashControls isAdmin={false} onDownloadWeeklyReport={onDownload} />
        );
        expect(screen.queryByTestId('dashboard-weekly-report-btn')).toBeNull();

        rerender(
            <DashboardCashControls isAdmin onDownloadWeeklyReport={onDownload} />
        );
        fireEvent.click(screen.getByTestId('dashboard-weekly-report-btn'));
        expect(onDownload).toHaveBeenCalledTimes(1);
    });
});
