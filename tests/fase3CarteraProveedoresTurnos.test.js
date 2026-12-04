// tests/fase3CarteraProveedoresTurnos.test.js
// Pruebas de regresión para la Fase 3 "Reloj Suizo" (CASO-016).

import { describe, it, expect } from 'vitest';
import { calculateLedgerBalance, rebuildCustomersFromLedger, CUSTOMER_MOVEMENT_TYPES } from '../src/utils/customerLedger.js';
import { applyCustomerMovementsWithinLock } from '../src/services/customerWalletService.js';
import { groupSalesByCierreId } from '../src/utils/reportsProcessor.js';
import { calculateInventoryMetrics } from '../src/services/supervisorMetrics.js';
import { getLocalISODate } from '../src/utils/dateHelpers.js';

describe('Fase 3 (CASO-016) — Cartera, Proveedores, Aportes y Reportes', () => {
    it('1. calculateLedgerBalance y rebuildCustomersFromLedger suman movimientos (inmune a balanceAfterUsd desfasado offline)', () => {
        // Escenario multicaja offline:
        // Caja A fía $10 (guarda balanceAfterUsd: -10).
        // Caja B abona $4 sin saber del fiado (guarda balanceAfterUsd: +4).
        // El saldo real debe ser -$6 (deuda: $6, favor: $0), nunca +$4.
        const ledger = [
            {
                id: 'm1',
                customerId: 'c1',
                type: CUSTOMER_MOVEMENT_TYPES.CREDIT_SALE,
                direction: 'DEBIT',
                amountUsd: 10,
                balanceAfterUsd: -10,
                status: 'COMPLETED',
            },
            {
                id: 'm2',
                customerId: 'c1',
                type: CUSTOMER_MOVEMENT_TYPES.DEBT_PAYMENT,
                direction: 'CREDIT',
                amountUsd: 4,
                balanceAfterUsd: 4,
                status: 'COMPLETED',
            },
        ];

        expect(calculateLedgerBalance(ledger, 'c1')).toBe(-6);

        const rebuilt = rebuildCustomersFromLedger([{ id: 'c1', name: 'Ana', deuda: 0, favor: 4 }], ledger);
        expect(rebuilt[0].deuda).toBe(6);
        expect(rebuilt[0].favor).toBe(0);
    });

    it('2. applyCustomerMovementsWithinLock rechaza CREDIT_USED de $1.005 cuando solo hay $1.00 a favor', async () => {
        await expect(
            applyCustomerMovementsWithinLock({
                customerId: 'c1',
                customers: [{ id: 'c1', name: 'Luis', deuda: 0, favor: 1.0 }],
                ledger: [],
                movements: [{
                    type: CUSTOMER_MOVEMENT_TYPES.CREDIT_USED,
                    direction: 'DEBIT',
                    amountUsd: 1.005,
                    sourceId: 'sale-fav-1:favor',
                    reason: 'Pago con saldo a favor',
                }],
            }),
        ).rejects.toThrow(/saldo a favor disponible es insuficiente/i);
    });

    it('3. groupSalesByCierreId excluye ventas ANULADA y pagos externos a proveedor (afectaCaja: false)', () => {
        const now = new Date().toISOString();
        const todayDate = getLocalISODate(new Date(now));
        const cierreId = now;

        const allSales = [
            {
                id: 's-ok',
                cierreId,
                timestamp: now,
                tipo: 'VENTA',
                status: 'COMPLETADA',
                totalUsd: 20,
                totalBs: 800,
                rate: 40,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: 20, amountBs: 800 }],
                items: [{ id: 'p1', qty: 1, priceUsd: 20 }],
            },
            {
                id: 's-anulada',
                cierreId,
                timestamp: now,
                tipo: 'VENTA',
                status: 'ANULADA',
                totalUsd: 100,
                totalBs: 4000,
                rate: 40,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: 100, amountBs: 4000 }],
                items: [{ id: 'p1', qty: 1, priceUsd: 100 }],
            },
            {
                id: 'p-externo',
                cierreId,
                timestamp: now,
                tipo: 'PAGO_PROVEEDOR',
                afectaCaja: false,
                totalUsd: -40,
                totalBs: -1600,
                rate: 40,
                payments: [{ methodId: 'efectivo_usd', currency: 'USD', amountUsd: -40, amountBs: 0 }],
            },
        ];

        const cierres = groupSalesByCierreId(allSales, todayDate, todayDate);
        expect(cierres).toHaveLength(1);
        expect(cierres[0].totalUsd).toBe(20);
        expect(cierres[0].paymentBreakdown.efectivo_usd.total).toBe(20);
    });

    it('4. calculateInventoryMetrics en Supervisor ignora stock negativo al sumar totalQty (alineado con Dashboard)', () => {
        const metrics = calculateInventoryMetrics([
            { id: 'p1', name: 'Arroz', stock: 10, priceUsd: 2, costUsd: 1 },
            { id: 'p2', name: 'Azúcar', stock: -3, priceUsd: 2, costUsd: 1 },
        ]);
        expect(metrics.totalQty).toBe(10);
    });
});
