// tests/fase1IntegridadFinanciera.test.js
// Pruebas de regresión para la Fase 1 "Reloj Suizo" (CASO-014).

import { describe, it, expect } from 'vitest';
import { FinancialEngine } from '../src/core/FinancialEngine.js';
import { calcularEfectivoEsperado } from '../src/utils/cajaEsperada.js';
import { buildGastoInternoRecord } from '../src/utils/gastoInterno.js';
import { buildSupplierPaymentRecord } from '../src/utils/supplierPayment.js';
import { buildVoidReversalMovements } from '../src/utils/voidSaleProcessor.js';
import { calculateSupervisorPaymentBreakdown } from '../src/services/supervisorFinancials.js';
import { calcularSugerido } from '../src/components/Sales/CheckoutModalPOS/parts/changeReparto.js';

describe('Fase 1 (CASO-014) — Integridad Financiera Crítica', () => {
    it('1. buildVoidReversalMovements asigna ID determinista void-rev:<originalId> para evitar doble crédito en LAN', () => {
        const sale = { id: 'sale-fiado-1', customerId: 'cust-1' };
        const ledger = [
            {
                id: 'mov-orig-1',
                customerId: 'cust-1',
                type: 'VENTA_FIADA',
                direction: 'DEBIT',
                amountUsd: 100,
                sourceSaleId: 'sale-fiado-1',
                reason: 'Venta fiada',
            },
        ];

        const reversals = buildVoidReversalMovements(sale, ledger);
        expect(reversals).toHaveLength(1);
        expect(reversals[0].id).toBe('void-rev:mov-orig-1');
        expect(reversals[0].reversalOf).toBe('mov-orig-1');
        expect(reversals[0].direction).toBe('CREDIT');
        expect(reversals[0].amountUsd).toBe(100);
    });

    it('2. Egresos en COP (gasto interno + pago proveedor) y remesa Cashea COP cuadran exacto en cierre', () => {
        const apertura = {
            id: 'open-1',
            tipo: 'APERTURA_CAJA',
            openingUsd: 0,
            openingBs: 0,
            openingCop: 100000,
            rate: 40,
            tasaCop: 4000,
        };
        const gastoCop = buildGastoInternoRecord({
            description: 'Hielo',
            amountUsd: 10,
            amountBs: 40000,
            currency: 'COP',
            methodId: 'efectivo_cop',
            bcvRate: 40,
            tasaCop: 4000,
            copEnabled: true,
        });
        const pagoProvCop = buildSupplierPaymentRecord({
            supplier: { id: 'sup-1', name: 'Distribuidora' },
            amountUsd: 5,
            amountBs: 200,
            amountCop: 20000,
            exchangeRate: 40,
            paymentMethod: 'efectivo_cop',
            currencyMode: 'COP',
            retiraCaja: true,
            tasaCop: 4000,
            copEnabled: true,
        });
        const remesaCasheaCop = {
            id: 'rem-cop-1',
            tipo: 'COBRO_CASHEA',
            totalUsd: 12.5,
            totalBs: 500,
            totalCop: 50000,
            tasaCop: 4000,
            rate: 40,
            payments: [{
                methodId: 'efectivo_cop',
                currency: 'COP',
                amount: 50000,
                amountUsd: 12.5,
                amountBs: 500,
                amountCop: 50000,
            }],
        };

        const { breakdown, anomalies } = FinancialEngine.calculatePaymentBreakdown(
            [apertura, gastoCop, pagoProvCop, remesaCasheaCop],
            { withAnomalies: true },
        );
        const expected = calcularEfectivoEsperado(breakdown);

        expect(anomalies.filter(a => a.type === 'TASA_COP_MISSING')).toHaveLength(0);
        expect(expected.expectedCop).toBe(90000);
    });

    it('3. Pago en COP con amountInput preserva el billete exacto sin drift por reconversión USD×tasaCop', () => {
        const ventaCop = {
            id: 'sale-cop-1',
            tipo: 'VENTA',
            totalUsd: 4.82,
            totalBs: 192.8,
            rate: 40,
            tasaCop: 4150,
            payments: [{
                methodId: 'efectivo_cop',
                currency: 'COP',
                amountUsd: 4.82,
                amountInput: 20000,
                amountInputCurrency: 'COP',
            }],
        };

        const breakdown = FinancialEngine.calculatePaymentBreakdown([ventaCop]);
        const expected = calcularEfectivoEsperado(breakdown);
        expect(expected.expectedCop).toBe(20000);
    });

    it('4. calculateSupervisorPaymentBreakdown no duplica fiados como efectivo Bs, descuenta vueltos, ignora anuladas y refleja gastos', () => {
        const movimientos = [
            {
                id: 's-fiado',
                tipo: 'VENTA_FIADA',
                totalUsd: 50,
                totalBs: 2000,
                fiadoUsd: 50,
                rate: 40,
                payments: [],
            },
            {
                id: 's-cash',
                tipo: 'VENTA',
                totalUsd: 10,
                totalBs: 400,
                rate: 40,
                changeUsd: 10,
                changeBs: 0,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amount: 20, amountUsd: 20, amountBs: 800 }],
            },
            {
                id: 's-void',
                tipo: 'VENTA',
                status: 'ANULADA',
                totalUsd: 30,
                totalBs: 1200,
                rate: 40,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amount: 30, amountUsd: 30, amountBs: 1200 }],
            },
            {
                id: 's-gasto',
                tipo: 'GASTO_INTERNO',
                afectaCaja: true,
                totalUsd: -5,
                totalBs: -200,
                rate: 40,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: -5, amountBs: 0 }],
            },
        ];

        const map = Object.fromEntries(calculateSupervisorPaymentBreakdown(movimientos, 40));

        expect(map.fiado?.totalUsd).toBe(50);
        expect(map.efectivo_bs).toBeUndefined();
        // $20 recibidos - $10 vuelto - $5 gasto = $5 netos (anulada de $30 ignorada)
        expect(map.efectivo_usd?.totalUsd).toBe(5);
    });

    it('5. calcularSugerido respeta gaveta USD en $0 (no la trata como infinita)', () => {
        const conCero = calcularSugerido({
            cambioUsd: 5.5,
            tasa: 50,
            floatUsd: 0,
            prefs: { smallestUsdBill: 1, bsRoundStep: 5, bsRoundMode: 'ceil' },
        });
        expect(conCero).toBeNull();

        const sinDato = calcularSugerido({
            cambioUsd: 5.5,
            tasa: 50,
            floatUsd: null,
            prefs: { smallestUsdBill: 1, bsRoundStep: 5, bsRoundMode: 'ceil' },
        });
        expect(sinDato).not.toBeNull();
        expect(sinDato.usdPart).toBe(5);
    });
});
