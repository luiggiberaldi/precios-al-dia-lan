// tests/fase2PrecisionYGanancia.test.js
// Pruebas de regresión para la Fase 2 "Reloj Suizo" (CASO-015).

import { describe, it, expect } from 'vitest';
import { divR, round2, round6 } from '../src/utils/dinero.js';
import { FinancialEngine } from '../src/core/FinancialEngine.js';
import { buildCloseDaySummary } from '../src/utils/closeDaySummary.js';
import { calculateSupervisorSalesMetrics } from '../src/services/supervisorFinancials.js';
import { calculateReportsData } from '../src/utils/reportsProcessor.js';
import { getLocalISODate } from '../src/utils/dateHelpers.js';

describe('Fase 2 (CASO-015) — Precisión Matemática y Ganancia Real', () => {
    it('1. dinero.js no devuelve NaN para montos en [1e-12, 1e-6)', () => {
        expect(Number.isNaN(divR(0.01, 20000))).toBe(false);
        expect(divR(0.01, 20000)).toBe(0);
        expect(round2(5e-7)).toBe(0);
        expect(round6(0.0000005)).toBe(0.000001);
        expect(round6(-0.0000005)).toBe(-0.000001);
    });

    it('2. FinancialEngine.buildCartTotals respeta descuentos decimales (12.5%) y ratios exactos de COP con IVA', () => {
        const cart = [{ id: 'p1', name: 'Harina', priceUsd: 100, priceCop: 400000, qty: 1 }];

        const conDescDecimal = FinancialEngine.buildCartTotals(
            cart,
            { type: 'percentage', value: 12.5 },
            40,
            4000,
        );
        expect(conDescDecimal.discountAmountUsd).toBe(12.5);
        expect(conDescDecimal.totalUsd).toBe(87.5);
        expect(conDescDecimal.totalCop).toBe(350000);

        const conIvaYDescChico = FinancialEngine.buildCartTotals(
            cart,
            { type: 'fixed', value: 0.4 },
            40,
            4000,
            false,
            { enabled: true, included: false, rate: 16 },
        );
        // Base = $99.60, IVA 16% = $15.94, totalUsd = $115.54
        // COP: 400,000 * (99.60/100) * (115.54/99.60) = 462,160
        expect(conIvaYDescChico.totalUsd).toBe(115.54);
        expect(conIvaYDescChico.totalCop).toBe(462160);
    });

    it('3. Doble Precio en Bs, exactBs, costo congelado en $0 y crédito manual reportan ganancia exacta', () => {
        const ventaDoblePrecio = {
            id: 's-dual',
            tipo: 'VENTA',
            rate: 100,
            paidInBs: true,
            items: [{
                id: 'p1',
                qty: 1,
                priceUsd: 10,
                effectivePriceUsd: 12,
                pricingMode: 'dual_usd',
                priceBsUsdRef: 12,
                costUsd: 8,
                costFrozen: true,
            }],
        };
        expect(FinancialEngine.calculateSaleProfit(ventaDoblePrecio, 100, [])).toBe(400);
        expect(FinancialEngine.calculateSaleProfitUsd(ventaDoblePrecio, 100, [])).toBe(4);

        const ventaCostoCeroCongelado = {
            id: 's-zero',
            tipo: 'VENTA',
            rate: 50,
            items: [{ id: 'p2', qty: 1, priceUsd: 10, costUsd: 0, costBs: 0, costFrozen: true }],
        };
        const catalogoPosterior = [{ id: 'p2', costUsd: 7 }];
        // Aunque el producto luego tenga costo $7, la venta congelada con costUsd=0 no se altera.
        expect(FinancialEngine.calculateSaleProfitUsd(ventaCostoCeroCongelado, 50, catalogoPosterior)).toBe(10);

        const creditoManual = {
            id: 's-cred',
            tipo: 'VENTA_FIADA',
            isManualCredit: true,
            rate: 50,
            items: [{ name: 'Crédito manual: Pedro', qty: 1, priceUsd: 100, costBs: 0 }],
        };
        expect(FinancialEngine.calculateSaleProfit(creditoManual, 50, [])).toBe(0);
    });

    it('4. Avances de efectivo multiplican por qty y convierten comisión COP con tasaCop', () => {
        const ventaAvance = {
            id: 's-adv',
            tipo: 'VENTA',
            rate: 50,
            tasaCop: 4000,
            totalUsd: 44,
            totalBs: 2200,
            payments: [{ methodId: 'pago_movil', currency: 'BS', amountBs: 2200, amountUsd: 44 }],
            items: [{
                id: 'adv-1',
                isCashAdvance: true,
                qty: 2,
                currency: 'USD',
                montoEfectivo: 20,
                montoComision: 2,
            }],
        };
        const breakdown = FinancialEngine.calculatePaymentBreakdown([ventaAvance]);
        expect(breakdown.efectivo_usd.total).toBe(-40);
        expect(breakdown._comision_avance.total).toBe(4);
        expect(FinancialEngine.calculateSaleProfitUsd(ventaAvance, 50, [])).toBe(4);

        const avanceCop = {
            id: 's-adv-cop',
            tipo: 'AVANCE_EFECTIVO',
            currency: 'COP',
            rate: 50,
            tasaCop: 4000,
            montoEfectivo: 100000,
            montoComision: 10000,
            totalCobrado: 110000,
            metodoPago: 'transferencia_cop',
        };
        const brCop = FinancialEngine.calculatePaymentBreakdown([avanceCop]);
        // 10,000 COP / 4,000 = $2.50 (antes sumaba $10,000 USD)
        expect(brCop._comision_avance.total).toBe(2.5);
        expect(FinancialEngine.calculateSaleProfitUsd(avanceCop, 50, [])).toBe(2.5);
    });

    it('5. Ganancia en USD es inmune al cambio de tasa a mitad del día y netProfitUsd descuenta gastos/nómina', () => {
        const today = new Date().toISOString();
        const todayDate = getLocalISODate(new Date(today));
        const movimientos = [
            {
                id: 's-manana',
                tipo: 'VENTA',
                status: 'COMPLETADA',
                timestamp: today,
                rate: 50,
                totalUsd: 10,
                totalBs: 500,
                items: [{ id: 'p1', qty: 1, priceUsd: 10, costUsd: 6, costFrozen: true }],
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: 10, amountBs: 500 }],
            },
            {
                id: 'g-nomina',
                tipo: 'GASTO_INTERNO',
                category: 'nomina',
                afectaCaja: true,
                timestamp: today,
                rate: 100,
                totalUsd: -1.5,
                totalBs: -150,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: -1.5, amountBs: 0 }],
            },
        ];

        // Tasa subió de 50 a 100 al cierre: la ganancia en USD sigue siendo $4.00 (no $2.00)
        const sup = calculateSupervisorSalesMetrics(movimientos, [], 100);
        expect(sup.profitUsd).toBe(4);
        expect(sup.operatingExpensesUsd).toBe(1.5);
        expect(sup.netProfitUsd).toBe(2.5);

        const rep = calculateReportsData(movimientos, todayDate, todayDate, 100, []);
        expect(rep.profitUsd).toBe(4);
        expect(rep.operatingExpensesUsd).toBe(1.5);
        expect(rep.netProfitUsd).toBe(2.5);

        const close = buildCloseDaySummary({
            allSales: movimientos,
            bcvRate: 100,
            todayTotalUsd: 10,
            todayTotalBs: 500,
            todayProfit: 200,
            todayProfitUsd: 4,
        });
        const gananciaRow = close.rows.find(r => r.key === 'ganancia');
        expect(gananciaRow?.usd).toBe(4);
    });
});
