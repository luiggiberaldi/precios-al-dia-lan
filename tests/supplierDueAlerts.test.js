import { describe, it, expect } from 'vitest';
import { computeSupplierDueAlerts } from '../src/utils/supplierDueAlerts';

describe('computeSupplierDueAlerts', () => {
    const now = new Date('2026-12-08T12:00:00');
    const suppliers = [
        { id: 'sup-1', name: 'Distribuidora Polar' },
        { id: 'sup-2', name: 'Alimentos Mary' },
    ];

    it('detecta facturas vencidas y próximas a vencer en <= 5 días respetando pagos FIFO', () => {
        const invoices = [
            { id: 'inv-1', supplierId: 'sup-1', invoiceNumber: 'F-001', amountUsd: 100, date: '2026-11-20', dueDate: '2026-12-05' }, // vencida -3d
            { id: 'inv-2', supplierId: 'sup-1', invoiceNumber: 'F-002', amountUsd: 50, date: '2026-12-01', dueDate: '2026-12-11' },  // vence en 3d
            { id: 'inv-3', supplierId: 'sup-2', invoiceNumber: 'F-003', amountUsd: 80, date: '2026-12-01', dueDate: '2026-12-20' },  // vence en 12d (fuera de ventana)
        ];
        const sales = [
            { id: 'pay-1', tipo: 'PAGO_PROVEEDOR', supplierId: 'sup-1', totalUsd: 40, timestamp: '2026-12-02T10:00:00' },
        ];

        const result = computeSupplierDueAlerts(suppliers, invoices, sales, { now, withinDays: 5 });

        expect(result.totalCount).toBe(2);
        expect(result.overdueCount).toBe(1);
        expect(result.dueSoonCount).toBe(1);
        expect(result.totalRemainingUsd).toBe(110); // (100 - 40) + 50
        expect(result.items[0]).toMatchObject({
            id: 'inv-1',
            supplierName: 'Distribuidora Polar',
            daysUntilDue: -3,
            remainingUsd: 60,
            isOverdue: true,
        });
        expect(result.items[1]).toMatchObject({
            id: 'inv-2',
            daysUntilDue: 3,
            remainingUsd: 50,
            isOverdue: false,
        });
    });

    it('omite facturas ya pagadas por completo', () => {
        const invoices = [
            { id: 'inv-1', supplierId: 'sup-1', amountUsd: 100, date: '2026-11-20', dueDate: '2026-12-05' },
        ];
        const sales = [
            { id: 'pay-1', tipo: 'PAGO_PROVEEDOR', supplierId: 'sup-1', totalUsd: 100, timestamp: '2026-12-01T10:00:00' },
        ];

        const result = computeSupplierDueAlerts(suppliers, invoices, sales, { now });
        expect(result.totalCount).toBe(0);
        expect(result.totalRemainingUsd).toBe(0);
    });
});
