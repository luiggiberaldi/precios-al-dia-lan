/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import DashboardCashControls from '../../src/components/Dashboard/DashboardCashControls';
import DashboardStats from '../../src/components/Dashboard/DashboardStats';
import DashboardActionAlerts from '../../src/components/Dashboard/DashboardActionAlerts';
import DashboardExecutiveSection from '../../src/components/Dashboard/DashboardExecutiveSection';

describe('Nuevo Inicio — Arquitectura de 4 zonas', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        cleanup();
    });

    it('Zona 1: DashboardCashControls muestra barra operativa compacta sin duplicar Tasa BCV', () => {
        const onDailyClose = vi.fn();
        const onOpenGasto = vi.fn();
        const onOpenAporte = vi.fn();

        render(
            <DashboardCashControls
                isAdmin
                canManageCash
                canRegisterExpenses
                todayApertura={{ id: 'ap_1', timestamp: '2026-12-03T12:15:00.000Z' }}
                todaySales={[{ id: 's1' }, { id: 's2' }]}
                todayCashFlow={[{ id: 's1' }]}
                todayTotalUsd={45.5}
                onDailyClose={onDailyClose}
                onOpenGasto={onOpenGasto}
                onOpenAporte={onOpenAporte}
            />,
        );

        expect(screen.getByTestId('dashboard-cash-bar')).toBeTruthy();
        expect(screen.getByText(/Caja abierta/i)).toBeTruthy();
        expect(screen.queryByText(/Tasa Oficial/i)).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: /Registrar Gasto/i }));
        expect(onOpenGasto).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: /Aporte a Caja/i }));
        expect(onOpenAporte).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: /Cerrar Caja/i }));
        expect(onDailyClose).toHaveBeenCalledTimes(1);
    });

    it('Zona 2: DashboardStats muestra los 4 KPIs del día incluyendo Efectivo esperado en caja', () => {
        render(
            <DashboardStats
                todayTotalUsd={120}
                todayTotalBs={4800}
                todaySales={[{ id: '1' }, { id: '2' }]}
                todayItemsSold={5}
                todayExpenses={[]}
                todayExpensesUsd={0}
                todayProfit={1200}
                bcvRate={40}
                canViewProfit
                canManageCash
                paymentBreakdown={{ efectivo_usd: { total: 50, currency: 'USD' } }}
                fondoBreakdown={{}}
            />,
        );

        expect(screen.getByTestId('dashboard-kpi-strip')).toBeTruthy();
        expect(screen.getByText(/Ventas hoy/i)).toBeTruthy();
        expect(screen.getByText(/Efectivo esperado en caja/i)).toBeTruthy();
        expect(screen.getByText(/Ganancia hoy/i)).toBeTruthy();
        expect(screen.getByText(/Egresos hoy/i)).toBeTruthy();
    });

    it('Zona 3: DashboardActionAlerts resume alertas y navega a Inventario y Clientes', () => {
        const onNavigate = vi.fn();
        render(
            <DashboardActionAlerts
                outOfStockProducts={[
                    { id: '1', name: 'Harina PAN' },
                    { id: '2', name: 'Arroz Mary' },
                ]}
                lowStockProducts={[{ id: '3', name: 'Aceite Mazeite' }]}
                totalDeudas={{ count: 2, totalUsd: 18.5, top5: [{ id: 'c1', name: 'Juan', deuda: 18.5 }] }}
                bcvRate={40}
                onNavigate={onNavigate}
            />,
        );

        expect(screen.getByText(/2 productos activos sin stock/i)).toBeTruthy();
        expect(screen.getByText(/1 producto con stock bajo/i)).toBeTruthy();
        expect(screen.getByText(/\$18\.50/)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: /Reponer/i }));
        expect(onNavigate).toHaveBeenCalledWith('catalogo');

        fireEvent.click(screen.getByRole('button', { name: /^Cobrar$/i }));
        expect(onNavigate).toHaveBeenCalledWith('clientes');
    });

    it('Zona 4: DashboardExecutiveSection arranca colapsado y despliega analítica al hacer clic', () => {
        render(
            <DashboardExecutiveSection
                weekData={[]}
                inventoryMetrics={{ totalRetailUsd: 1500, totalCostUsd: 1000, totalProfitUsd: 500, marginPct: 33.3 }}
                topProducts={[{ name: 'Café', qty: 12, revenue: 36 }]}
                bcvRate={40}
            />,
        );

        // Colapsado por defecto (divulgación progresiva)
        expect(screen.queryByRole('heading', { name: /Capital en Inventario/i })).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: /Análisis del negocio/i }));
        expect(screen.getByRole('heading', { name: /Capital en Inventario/i })).toBeTruthy();
        expect(screen.getByRole('heading', { name: /Más vendidos/i })).toBeTruthy();
        expect(localStorage.getItem('dashboard_executive_open')).toBe('true');
    });
});
