import { describe, it, expect, vi, beforeEach } from 'vitest';

const printHtmlSmartMock = vi.fn(async () => ({ ok: true, mode: 'electron' }));

vi.mock('../src/utils/printerUtils', () => ({
    escapeHtml: (str) => String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
    printHtmlSmart: (...args) => printHtmlSmartMock(...args),
}));

import { buildLabelsHtml, generarEtiquetas } from '../src/utils/labelGenerator';

describe('Impresión directa silenciosa de etiquetas (labelGenerator)', () => {
    beforeEach(() => {
        printHtmlSmartMock.mockClear();
        localStorage.clear();
    });

    it('envía la etiqueta directo a printHtmlSmart respetando el ancho de papel configurado (58mm / 80mm)', async () => {
        localStorage.setItem('printer_paper_width', '80');
        localStorage.setItem('label_currency_mode', 'mixto');

        const res = await generarEtiquetas(
            [{ name: 'Harina PAN 1kg', priceUsd: 1.5, barcode: '7591016000018' }],
            50,
            false,
            0,
        );

        expect(res).toEqual({ ok: true, mode: 'electron' });
        expect(printHtmlSmartMock).toHaveBeenCalledTimes(1);
        const [html, opts] = printHtmlSmartMock.mock.calls[0];
        expect(opts).toEqual({ paperWidth: '80' });
        expect(html).toContain('size: 80mm auto');
        expect(html).toContain('HARINA PAN 1KG');
        expect(html).toContain('$1.50');
        expect(html).toContain('Bs 75');
    });

    it('escapa HTML malicioso y agrega línea punteada de corte al imprimir varias etiquetas', () => {
        localStorage.setItem('label_currency_mode', 'bs');
        const html = buildLabelsHtml(
            [
                { name: '<script>alert(1)</script> Arroz', priceUsd: 2, unit: 'kg' },
                { name: 'Aceite Mazeite 1L', priceUsd: 3.5, unit: 'lt' },
            ],
            50,
            false,
            0,
            '58',
        );

        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<SCRIPT>');
        expect(html).toContain('&lt;SCRIPT&gt;');
        expect(html).toContain('label-cut');
        expect(html).toContain('size: 58mm auto');
    });
});
