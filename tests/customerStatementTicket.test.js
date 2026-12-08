import { describe, expect, it, vi, beforeEach } from 'vitest';

const { printHtmlSmartMock } = vi.hoisted(() => ({
    printHtmlSmartMock: vi.fn(async () => ({ ok: true, mode: 'electron' })),
}));

vi.mock('../src/utils/printerUtils.js', async () => {
    const actual = await vi.importActual('../src/utils/printerUtils.js');
    return {
        ...actual,
        printHtmlSmart: printHtmlSmartMock,
    };
});

import { buildCustomerStatementHtml, printCustomerStatementThermal } from '../src/utils/customerStatementTicket.js';
import { getPaperConfig } from '../src/utils/ticketConstants.js';
import { formatSaleItemQuantity } from '../src/utils/granel.js';
import { slimCashRecord } from '../src/nube/recordSync.js';

describe('customerStatementTicket', () => {
    beforeEach(() => {
        printHtmlSmartMock.mockClear();
        localStorage.clear();
    });

    it('genera HTML térmico 58mm con deuda pendiente, historial y escape XSS', () => {
        const html = buildCustomerStatementHtml(
            { name: 'Jose <script>alert(1)</script>', documentId: 'V-12345678', deuda: 20, favor: 0 },
            [
                { id: '1', tipo: 'VENTA_FIADA', totalUsd: 20, timestamp: '2026-12-03T20:02:00.000Z', items: [{ name: 'Harina Pan 1 Kg' }] },
                { id: '2', tipo: 'COBRO_DEUDA', totalUsd: 10, timestamp: '2026-12-03T20:03:00.000Z', items: [{ name: 'Abono de deuda: jose' }] },
                { id: '3', tipo: 'VENTA_FIADA', totalUsd: 10, timestamp: '2026-12-05T22:32:00.000Z', items: [{ name: 'Saldo inicial migrado' }] },
            ],
            {
                bcvRate: 936.96,
                paperConfig: getPaperConfig('58'),
                settings: { name: 'Bodega El Sol', rif: 'J-12345678-9' },
                receiptCurrencyMode: 'both',
                now: new Date('2026-12-07T18:40:00.000Z'),
            },
        );

        expect(html).toContain('ESTADO DE CUENTA');
        expect(html).toContain('Bodega El Sol');
        expect(html).toContain('DEUDA PENDIENTE');
        expect(html).toContain('-$20.00');
        expect(html).toContain('Los pagos en Bs se calculan a la tasa vigente del día del pago.');
        expect(html).not.toContain('Tasa ref.');
        expect(html).not.toContain('Bs 18.');
        expect(html).toContain('Venta fiada');
        expect(html).toContain('Abono de deuda');
        expect(html).toContain('Saldo inicial');
        expect(html).toContain('Saldo anterior del cliente');
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('muestra SALDO A FAVOR y AL DÍA correctamente y respeta 80mm', () => {
        const favorHtml = buildCustomerStatementHtml(
            { name: 'María', deuda: 0, favor: 15 },
            [],
            { bcvRate: 400, paperConfig: getPaperConfig('80'), receiptCurrencyMode: 'usd' },
        );
        expect(favorHtml).toContain('SALDO A FAVOR');
        expect(favorHtml).toContain('+$15.00');
        expect(favorHtml).toContain('size: 80mm auto');

        const alDiaHtml = buildCustomerStatementHtml(
            { name: 'Carlos', deuda: 0, favor: 0 },
            [],
            { bcvRate: 400, paperConfig: getPaperConfig('58') },
        );
        expect(alDiaHtml).toContain('AL DÍA');
        expect(alDiaHtml).toContain('Sin movimientos registrados');
    });

    it('printCustomerStatementThermal usa printer_paper_width y business_* igual que el ticket de venta', async () => {
        localStorage.setItem('printer_paper_width', '80');
        localStorage.setItem('business_name', 'Abasto Central');
        localStorage.setItem('receipt_currency_mode', 'both');

        const res = await printCustomerStatementThermal(
            { name: 'Jose', deuda: 20, favor: 0 },
            [],
            { bcvRate: 500 },
        );

        expect(res).toEqual({ ok: true, mode: 'electron' });
        expect(printHtmlSmartMock).toHaveBeenCalledTimes(1);
        const [html, opts] = printHtmlSmartMock.mock.calls[0];
        expect(opts).toEqual({ paperWidth: '80' });
        expect(html).toContain('Abasto Central');
        expect(html).toContain('-$20.00');
    });

    it('muestra presentación exacta (Caja, Bulto, Paquete, unidad) en tickets, estado de cuenta y slimCashRecord', () => {
        expect(formatSaleItemQuantity({ qty: 1, _presentationName: 'Caja', _factorToBase: 24 })).toBe('1 Caja · 24 uds');
        expect(formatSaleItemQuantity({ qty: 2, _presentationName: 'Caja', _factorToBase: 24 }, undefined, { short: true })).toBe('2 Cajas');
        expect(formatSaleItemQuantity({ qty: 1, packagingType: 'lote', _unitsPerPackage: 12 })).toBe('1 bulto · 12 uds');
        expect(formatSaleItemQuantity({ qty: 3 })).toBe('3 unidades');

        const slim = slimCashRecord({
            id: 'v-1',
            items: [{ id: 'p1', name: 'Harina Pan', qty: 1, _presentationId: 'pres-caja', _presentationName: 'Caja', _factorToBase: 20 }],
        });
        expect(slim.items[0]._presentationName).toBe('Caja');
        expect(slim.items[0]._factorToBase).toBe(20);

        const html = buildCustomerStatementHtml(
            { name: 'Jose', deuda: 20, favor: 0 },
            [
                {
                    id: '1',
                    tipo: 'VENTA_FIADA',
                    totalUsd: 20,
                    timestamp: '2026-12-03T20:02:00.000Z',
                    items: [{ name: 'Harina Pan 1 Kg', qty: 1, _presentationName: 'Bulto', _factorToBase: 20 }],
                },
            ],
            { paperConfig: getPaperConfig('58') },
        );
        expect(html).toContain('1 Bulto Harina Pan 1 Kg');
    });
});
