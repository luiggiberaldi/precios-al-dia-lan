import { describe, it, expect } from 'vitest';
import { splitFiscalDoc, joinFiscalDoc, normalizeOptionalEmail } from '../src/utils/fiscalDocument.js';
import { computeIgtfSummary, DEFAULT_TAX_CONFIG, sanitizeTaxConfig } from '../src/config/taxConfig.js';
import { buildIvaTicketRows, buildTicketHtml } from '../src/utils/ticketHtmlTemplate.js';
import { buildLibroVentasCsv } from '../src/utils/reportsFilters.js';
import { buildCloseTaxSummary } from '../src/utils/closeTaxSummary.js';
import { getPaperConfig } from '../src/utils/ticketConstants.js';

describe('Fase 1 Fiscal SENIAT (Providencia SNAT/2026/00093)', () => {
    it('normaliza prefijos de C.I./RIF y correo opcional', () => {
        expect(splitFiscalDoc('j-12345678-9')).toEqual({ prefix: 'J', number: '12345678-9' });
        expect(splitFiscalDoc('20111222')).toEqual({ prefix: 'V', number: '20111222' });
        expect(joinFiscalDoc('J', '12345678-9')).toBe('J-12345678-9');
        expect(joinFiscalDoc('V', 'V-12345678')).toBe('V-12345678');
        expect(joinFiscalDoc('V', '   ')).toBe('');
        expect(normalizeOptionalEmail('  Cliente@Correo.COM ')).toBe('cliente@correo.com');
    });

    it('mantiene IGTF apagado de fábrica y aplica 3% solo sobre divisas con techo en la venta', () => {
        expect(DEFAULT_TAX_CONFIG.igtfEnabled).toBe(false);
        expect(DEFAULT_TAX_CONFIG.igtfRate).toBe(3);

        const off = computeIgtfSummary({
            payments: [{ currency: 'USD', amountUsd: 10 }],
            saleSubtotalUsd: 10,
            rate: 100,
            taxConfig: DEFAULT_TAX_CONFIG,
        });
        expect(off.igtfUsd).toBe(0);

        const onCfg = sanitizeTaxConfig({ igtfEnabled: true, igtfRate: 3 });
        // Pago mixto: $5 USD + Bs equivalente a $5 + saldo a favor (no gravable)
        const mixed = computeIgtfSummary({
            payments: [
                { currency: 'USD', amountUsd: 5 },
                { currency: 'BS', amountUsd: 5, amountBs: 500 },
                { currency: 'INTERNAL_CREDIT', methodId: 'saldo_favor', amountUsd: 2 },
            ],
            saleSubtotalUsd: 12,
            rate: 100,
            taxConfig: onCfg,
        });
        expect(mixed.baseUsd).toBe(5);
        expect(mixed.igtfUsd).toBe(0.15);
        expect(mixed.igtfBs).toBe(15);

        // Cliente paga venta de $10 con billete de $20 (el vuelto no paga IGTF)
        const withChange = computeIgtfSummary({
            payments: [{ currency: 'USD', amountUsd: 20 }],
            saleSubtotalUsd: 10,
            rate: 100,
            taxConfig: onCfg,
        });
        expect(withChange.baseUsd).toBe(10);
        expect(withChange.igtfUsd).toBe(0.3);
        expect(withChange.igtfBs).toBe(30);
    });

    it('incluye IGTF 3%, segundos y Tasa BCV en el ticket cuando hay datos fiscales', () => {
        const sale = {
            saleNumber: 42,
            timestamp: '2026-12-13T14:05:09.000Z',
            totalUsd: 11.9,
            totalBs: 1190,
            rate: 100,
            ivaUsd: 1.6,
            baseUsd: 10,
            igtfUsd: 0.3,
            igtfBs: 30,
            igtfRate: 3,
            ivaBreakdown: {
                exemptUsd: 0,
                exemptBs: 0,
                groups: [{ rate: 16, baseUsd: 10, baseBs: 1000, ivaUsd: 1.6, ivaBs: 160 }],
            },
            items: [{ name: 'Harina', qty: 1, priceUsd: 10, ivaRate: 16 }],
            payments: [{ currency: 'USD', methodLabel: 'Efectivo $', amountUsd: 11.9 }],
        };
        const rows = buildIvaTicketRows(sale, 100);
        expect(rows.some((r) => r.label === 'IGTF 3%' && r.usd === 0.3 && r.bs === 30)).toBe(true);

        const html = buildTicketHtml(sale, 100, getPaperConfig('58'), {
            name: 'Bodega Demo',
            rif: 'J-12345678-9',
            address: 'Av. Bolívar, Local 4',
        });
        expect(html).toContain('Av. Bolívar, Local 4');
        expect(html).toContain('Tasa BCV: Bs');
        expect(html).toContain('IGTF 3%');
    });

    it('genera Libro de Ventas CSV con columnas fiscales y preserva anuladas en 0', () => {
        const sales = [
            {
                tipo: 'APERTURA',
                timestamp: '2026-12-13T08:00:00.000Z',
                totalUsd: 50,
            },
            {
                tipo: 'VENTA',
                status: 'COMPLETADA',
                saleNumber: 1,
                timestamp: '2026-12-13T09:15:30.000Z',
                customerName: 'Inversiones Norte C.A.',
                customerDocument: 'J-40123456-7',
                rate: 100,
                totalUsd: 11.9,
                totalBs: 1190,
                igtfUsd: 0.3,
                igtfBs: 30,
                ivaBreakdown: {
                    exemptUsd: 0,
                    exemptBs: 0,
                    groups: [{ rate: 16, baseUsd: 10, baseBs: 1000, ivaUsd: 1.6, ivaBs: 160 }],
                },
            },
            {
                tipo: 'VENTA',
                status: 'ANULADA',
                saleNumber: 2,
                timestamp: '2026-12-13T10:00:00.000Z',
                customerName: 'Cliente Anulado',
                customerDocument: 'V-12345678',
                rate: 100,
                totalUsd: 5,
                totalBs: 500,
            },
        ];

        const csv = buildLibroVentasCsv(sales, { bcvRate: 100 });
        const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
        expect(lines).toHaveLength(3); // cabecera + 2 ventas (excluye APERTURA)
        expect(lines[0]).toContain('N° Control');
        expect(lines[0]).toContain('IGTF (Bs)');
        expect(lines[1]).toContain('J-40123456-7');
        expect(lines[1]).toContain('1000.00,16%,160.00,30.00,1190.00');
        expect(lines[2]).toContain('0.00,0.00,0%,0.00,0.00,0.00,0.00,100.00,Anulada');
    });

    it('suma IGTF recaudado en el resumen de impuestos del cierre de caja', () => {
        const summary = buildCloseTaxSummary([
            {
                tipo: 'VENTA',
                status: 'COMPLETADA',
                rate: 100,
                totalUsd: 10.3,
                igtfUsd: 0.3,
                igtfBs: 30,
            },
        ]);
        expect(summary.hasTax).toBe(true);
        expect(summary.igtfUsd).toBe(0.3);
        expect(summary.igtfBs).toBe(30);
        expect(summary.rows.some((r) => r.key === 'total_igtf' && r.usd === 0.3)).toBe(true);
    });

    it('muestra SUBTOTAL antes de IGTF 3% en el ticket cuando no hay IVA activo', () => {
        const sale = {
            saleNumber: 77,
            timestamp: '2026-12-13T16:30:00.000Z',
            totalUsd: 15.4,
            totalBs: 14476,
            rate: 940,
            ivaUsd: 0,
            igtfUsd: 0.45,
            igtfBs: 423,
            igtfRate: 3,
            items: [{ name: 'Producto', qty: 1, priceUsd: 14.95 }],
            payments: [{ currency: 'USD', methodLabel: 'Efectivo $', amountUsd: 15.4 }],
        };
        const rows = buildIvaTicketRows(sale, 940);
        expect(rows.map((r) => r.label)).toEqual(['SUBTOTAL', 'IGTF 3%']);
        expect(rows[0]).toMatchObject({ usd: 14.95, bs: 14053 });
        expect(rows[1]).toMatchObject({ usd: 0.45, bs: 423 });
    });
});
