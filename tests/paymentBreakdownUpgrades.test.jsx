// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import DashboardPaymentBreakdown from '../src/components/Dashboard/DashboardPaymentBreakdown';

describe('DashboardPaymentBreakdown · rediseño unificado (5 mejoras)', () => {
    afterEach(() => {
        cleanup();
    });

    const sampleBreakdown = {
        efectivo_bs: { total: 28621.71, currency: 'BS', label: 'Efectivo en Bolívares', count: 5 },
        pago_movil: { total: 3500.0, currency: 'BS', label: 'Pago Móvil', count: 2 },
        punto_venta: { total: 1620.7, currency: 'BS', label: 'Punto de Venta', count: 1 },
        _vuelto_bs: { total: 10272.51, currency: 'BS', label: 'Vuelto en Bs Entregado', isChange: true, count: 3 },
        efectivo_usd: { total: 68.25, currency: 'USD', label: 'Efectivo en Dólares', count: 4 },
        _vuelto_usd: { total: 5.0, currency: 'USD', label: 'Vuelto en $ Entregado', isChange: true, count: 1 },
    };

    it('muestra Gaveta vs Banco en Bolívares para cuadrar billetes sin calculadora', () => {
        render(
            <DashboardPaymentBreakdown
                paymentBreakdown={sampleBreakdown}
                bcvRate={1000}
            />,
        );

        const summary = screen.getByTestId('bs-gaveta-banco-summary');
        // Gaveta: 28.621,71 - 10.272,51 = 18.349,20 Bs
        expect(summary.textContent).toContain('18.349,20');
        // Banco: 3.500,00 + 1.620,70 = 5.120,70 Bs
        expect(summary.textContent).toContain('5.120,70');
    });

    it('el vuelto entregado sale como deducción limpia sin barra ni porcentaje', () => {
        render(
            <DashboardPaymentBreakdown
                paymentBreakdown={sampleBreakdown}
                bcvRate={1000}
            />,
        );

        const vueltoBs = screen.getByTestId('payment-vuelto-_vuelto_bs');
        expect(vueltoBs.textContent).toContain('− 10.272,51 Bs');
        expect(vueltoBs.textContent).not.toContain('%');

        const vueltoUsd = screen.getByTestId('payment-vuelto-_vuelto_usd');
        expect(vueltoUsd.textContent).toContain('− USD 5.00');
        expect(vueltoUsd.textContent).not.toContain('%');
    });

    it('permite hacer clic en un método de pago para filtrar ventas y alternar selección', () => {
        const onSelectMethod = vi.fn();
        const { rerender } = render(
            <DashboardPaymentBreakdown
                paymentBreakdown={sampleBreakdown}
                bcvRate={1000}
                selectedMethodId={null}
                onSelectMethod={onSelectMethod}
            />,
        );

        const row = screen.getByTestId('payment-method-row-pago_movil');
        fireEvent.click(row);
        expect(onSelectMethod).toHaveBeenCalledWith({ id: 'pago_movil', label: 'Pago Móvil' });

        rerender(
            <DashboardPaymentBreakdown
                paymentBreakdown={sampleBreakdown}
                bcvRate={1000}
                selectedMethodId="pago_movil"
                onSelectMethod={onSelectMethod}
            />,
        );
        fireEvent.click(screen.getByTestId('payment-method-row-pago_movil'));
        expect(onSelectMethod).toHaveBeenLastCalledWith(null);
    });
});
