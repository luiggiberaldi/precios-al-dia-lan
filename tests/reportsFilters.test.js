import { describe, it, expect } from 'vitest';
import {
    extractCashierOptions,
    filterSalesByTimeAndCashier,
    buildSalesCsv,
} from '../src/utils/reportsFilters';

describe('reportsFilters', () => {
    const sampleSales = [
        {
            id: 's-1',
            tipo: 'VENTA',
            vendedor: 'Ana',
            customerName: 'Carlos',
            timestamp: '2026-12-08T08:30:00',
            totalUsd: 15.5,
            totalBs: 775,
            payments: [{ label: 'Pago Móvil' }],
            nube: { number: 'A-00010' },
        },
        {
            id: 's-2',
            tipo: 'VENTA',
            vendedor: 'Luis',
            customerName: '=HYPERLINK("bad")',
            timestamp: '2026-12-08T15:45:00',
            totalUsd: 25,
            totalBs: 1250,
            payments: [{ label: 'Efectivo $' }],
            nube: { number: 'A-00011' },
        },
    ];

    it('extrae cajeros únicos ordenados', () => {
        expect(extractCashierOptions(sampleSales)).toEqual(['Ana', 'Luis']);
    });

    it('filtra por cajero y por turno horario exacto', () => {
        const morning = filterSalesByTimeAndCashier(sampleSales, { timeFrom: '08:00', timeTo: '12:00' });
        expect(morning.map((s) => s.id)).toEqual(['s-1']);

        const onlyLuis = filterSalesByTimeAndCashier(sampleSales, { cashier: 'Luis' });
        expect(onlyLuis.map((s) => s.id)).toEqual(['s-2']);
    });

    it('genera CSV UTF-8 con BOM y neutraliza fórmulas peligrosas para Excel', () => {
        const csv = buildSalesCsv(sampleSales, { bcvRate: 50 });
        expect(csv.startsWith('\uFEFFFecha,Hora,Código')).toBe(true);
        expect(csv).toContain('C1-00010');
        expect(csv).toContain('15.50');
        expect(csv).toContain("\"'=HYPERLINK(\"\"bad\"\")\"");
    });
});
