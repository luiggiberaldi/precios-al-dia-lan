import { describe, expect, it } from 'vitest';
import { searchSalesHistory } from '../src/utils/salesHistorySearch';

const SAMPLE_SALES = [
    {
        id: 'sale-aaa111',
        saleNumber: 12,
        nube: { number: 'A-00035' },
        customerName: 'María Pérez',
        clientDocument: 'V-18456123',
        timestamp: '2026-12-06T14:20:00.000Z',
        totalUsd: 12.5,
        totalBs: 625,
        vendedor: 'Carlos',
        _cajaName: 'Caja 1',
        payments: [{ methodId: 'pago_movil', methodLabel: 'Pago Móvil', amountUsd: 12.5 }],
        items: [{ name: 'Harina PAN 1kg', barcode: '7591001001001', qty: 2, priceUsd: 6.25 }],
    },
    {
        id: 'sale-bbb222',
        saleNumber: 13,
        nube: { number: 'B-00009' },
        customerName: 'Consumidor Final',
        tipo: 'VENTA_FIADA',
        timestamp: '2026-12-07T10:05:00.000Z',
        totalUsd: 25,
        totalBs: 1250,
        cashier: { nombre: 'Ana' },
        _cajaName: 'Caja 2',
        payments: [
            { methodId: 'efectivo_usd', methodLabel: 'Efectivo $', amountUsd: 10 },
            { methodId: 'cashea', methodLabel: 'Cashea', amountUsd: 15, isCashea: true },
        ],
        items: [{ name: 'Aceite Mazeite 1L', barcode: '7592002002002', qty: 1, priceUsd: 25 }],
    },
];

describe('searchSalesHistory (Reportes → Ventas)', () => {
    it('encuentra por correlativo oficial formateado (C1-00035), crudo (A-00035) y dígitos (35)', () => {
        expect(searchSalesHistory(SAMPLE_SALES, 'C1-00035').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, 'A-00035').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, '35').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, 'C2-00009').map((s) => s.id)).toEqual(['sale-bbb222']);
    });

    it('encuentra por código de barras, método de pago, modalidad y monto exacto', () => {
        expect(searchSalesHistory(SAMPLE_SALES, '7591001001001').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, 'pago movil').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, 'cashea').map((s) => s.id)).toEqual(['sale-bbb222']);
        expect(searchSalesHistory(SAMPLE_SALES, 'fiado').map((s) => s.id)).toEqual(['sale-bbb222']);
        expect(searchSalesHistory(SAMPLE_SALES, 'mixto').map((s) => s.id)).toEqual(['sale-bbb222']);
        expect(searchSalesHistory(SAMPLE_SALES, '12,50').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, '1250').map((s) => s.id)).toEqual(['sale-bbb222']);
    });

    it('encuentra por vendedor/cajero y nombre de caja', () => {
        expect(searchSalesHistory(SAMPLE_SALES, 'carlos').map((s) => s.id)).toEqual(['sale-aaa111']);
        expect(searchSalesHistory(SAMPLE_SALES, 'ana').map((s) => s.id)).toEqual(['sale-bbb222']);
        expect(searchSalesHistory(SAMPLE_SALES, 'caja 2').map((s) => s.id)).toEqual(['sale-bbb222']);
    });
});
