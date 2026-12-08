import { describe, it, expect } from 'vitest';
import {
    parseDelimitedSpreadsheet,
    buildImportTemplateCsv,
    reconcileImportItems,
    summarizeImportBatch,
} from '../src/utils/invoiceImportEngine';
import {
    extractJsonFromModelText,
    normalizeParsedInvoice,
    parseInvoiceWithGroq,
} from '../desktop/server/invoiceParserCore.mjs';

describe('invoiceImportEngine (Excel/CSV y cruce con inventario)', () => {
    it('parsea la plantilla CSV de ejemplo y archivos con punto y coma de Excel en español', () => {
        const template = buildImportTemplateCsv();
        const parsed = parseDelimitedSpreadsheet(template);
        expect(parsed.items.length).toBe(2);
        expect(parsed.items[0].name).toBe('Harina PAN 1Kg');
        expect(parsed.items[0].unitsPerPackage).toBe(20);

        const semiCsv = 'Nombre;Cantidad;CostoBs\r\nArroz Mary 1Kg;10;150,50';
        const parsedSemi = parseDelimitedSpreadsheet(semiCsv);
        expect(parsedSemi.detectedCurrency).toBe('BS');
        expect(parsedSemi.items[0]).toMatchObject({
            name: 'Arroz Mary 1Kg',
            qty: 10,
            unitCost: 150.5,
        });
    });

    it('cruza contra inventario existente, convierte Bs a USD y marca saltos de costo >= 20%', () => {
        const existing = [
            { id: 'p-1', name: 'Harina P.A.N. 1 Kg', barcode: '7591001000101', costUsd: 1.0, priceUsd: 1.4, stock: 5, image: '/img/pan.webp' },
        ];
        const rawItems = [
            { name: 'Harina PAN 1Kg', barcode: '7591001000101', qty: 1, unitsPerPackage: 20, unitCost: 1300, lineTotal: 1300, confidence: 'high' },
            { name: 'Café Fama de América 500g', barcode: '', qty: 5, unitsPerPackage: 1, unitCost: 250, lineTotal: 1250, confidence: 'low' },
        ];

        const rows = reconcileImportItems(rawItems, existing, {
            currency: 'BS',
            rate: 50,
            defaultMarginPct: 30,
        });

        // 1300 Bs / 50 = $26 el bulto de 20 → $1.30 por unidad (+30% sobre $1.00)
        expect(rows[0].action).toBe('restock');
        expect(rows[0].matchedProductId).toBe('p-1');
        expect(rows[0].unitCostUsd).toBe(1.3);
        expect(rows[0].totalUnits).toBe(20);
        expect(rows[0].needsReview).toBe(true);
        expect(rows[0].warnings.some((w) => w.includes('+30%'))).toBe(true);

        // Producto nuevo: 250 Bs / 50 = $5.00 costo → $6.50 sugerido (+30%) y marcado por confianza baja
        expect(rows[1].action).toBe('create');
        expect(rows[1].unitCostUsd).toBe(5);
        expect(rows[1].salePriceUsd).toBe(6.5);
        expect(rows[1].needsReview).toBe(true);

        const summary = summarizeImportBatch(rows, { invoiceTotal: 2550, currency: 'BS', rate: 50 });
        expect(summary.totalCostUsd).toBe(51); // 26 + 25
        expect(summary.hasInvoiceMismatch).toBe(false);
    });

    it('evita duplicados aunque la factura traiga palabras extra o errores de tipeo y reconoce diferencia de IVA', () => {
        const existing = [
            { id: 'p-pan', name: 'Harina PAN 1Kg', stock: 5, costUsd: 1.05, priceUsd: 1.45 },
        ];
        const rawItems = [
            { name: 'HARINA P.A.N. NAIZ BLANCO 1KG', barcode: '', qty: 2, unitsPerPackage: 20, unitCost: 22.4, lineTotal: 44.8, confidence: 'high' },
        ];
        const rows = reconcileImportItems(rawItems, existing, { currency: 'USD', rate: 52.4, defaultMarginPct: 30 });
        expect(rows[0].action).toBe('restock');
        expect(rows[0].matchedProductId).toBe('p-pan');
        expect(rows[0].matchedCurrentStock).toBe(5);
        expect(rows[0].totalUnits).toBe(40);

        // Factura con subtotal 635.24 + IVA 36.82 = 672.06 no debe disparar falso descuadre
        const ivaSummary = summarizeImportBatch(
            [{ selected: true, qty: 1, unitsPerPackage: 1, unitCostUsd: 635.24, action: 'create', needsReview: false }],
            { invoiceTotal: 672.06, currency: 'USD', rate: 52.4 }
        );
        expect(ivaSummary.isIvaDifference).toBe(true);
        expect(ivaSummary.hasInvoiceMismatch).toBe(false);
        expect(ivaSummary.ivaEstimatedUsd).toBe(36.82);
    });
});

describe('invoiceParserCore (Groq Vision)', () => {
    it('extrae JSON incluso si viene envuelto en bloque markdown y normaliza números', () => {
        const raw = '```json\n{"supplierName":"Polar","currency":"Bs.","invoiceTotal":"1.250,50","items":[{"name":"Harina PAN","qty":"2","unitsPerPackage":"20","unitCost":"625,25","confidence":"high"}]}\n```';
        const parsed = extractJsonFromModelText(raw);
        const norm = normalizeParsedInvoice(parsed);
        expect(norm.currency).toBe('BS');
        expect(norm.invoiceTotal).toBe(1250.5);
        expect(norm.items[0]).toMatchObject({
            name: 'Harina PAN',
            qty: 2,
            unitsPerPackage: 20,
            unitCost: 625.25,
        });
    });

    it('rota llaves de Groq si la primera responde 429 y devuelve resultado en la segunda', async () => {
        let calls = 0;
        const fakeFetch = async () => {
            calls += 1;
            if (calls === 1) return { ok: false, status: 429, text: async () => 'rate limit' };
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    choices: [{
                        message: {
                            content: JSON.stringify({
                                supplierName: 'Distribuidora Sur',
                                currency: 'USD',
                                invoiceTotal: 24,
                                items: [{ name: 'Aceite 1L', qty: 8, unitsPerPackage: 1, unitCost: 3, lineTotal: 24, confidence: 'high' }],
                            }),
                        },
                    }],
                }),
            };
        };

        const res = await parseInvoiceWithGroq({
            imageDataUri: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            groqKeys: 'key1,key2',
            fetchImpl: fakeFetch,
        });

        expect(res.ok).toBe(true);
        expect(calls).toBe(2);
        expect(res.invoice.items[0].name).toBe('Aceite 1L');
    });
});
