import { describe, it, expect } from 'vitest';
import {
    parseDelimitedSpreadsheet,
    buildImportTemplateCsv,
    buildCatalogMatchProfiles,
    rankProductsForImportRow,
    recomputeImportRow,
    reconcileImportItems,
    summarizeImportBatch,
    evaluateSalePriceAlert,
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

    it('ordena los más parecidos primero y auto-elige con alta confianza aunque cambie el orden o la unidad', () => {
        const existing = [
            { id: 'p-7up', name: '7 Up 2 Litros', stock: 20, costUsd: 1.5, priceUsd: 2.0 },
            { id: 'p-acc', name: 'Accesorios Tel 3 Und Bols', stock: 0, costUsd: 1.0, priceUsd: 1.5 },
            { id: 'p-ace', name: 'Ace Detergente 400 Gr', stock: 22, costUsd: 1.1, priceUsd: 1.5 },
            { id: 'p-cap', name: 'Aceit Capilar Cebol 15 Ml', stock: 0, costUsd: 0.8, priceUsd: 1.2 },
            { id: 'p-coco', name: 'ACEITE COCO COCAY 200 ML', stock: 12, costUsd: 2.5, priceUsd: 3.3 },
        ];
        const profiles = buildCatalogMatchProfiles(existing);

        const rankedAce = rankProductsForImportRow('DETERGENTE ACE 400G', profiles);
        expect(rankedAce.topSuggested[0].product.id).toBe('p-ace');
        expect(rankedAce.matchConfidence).toBe('high');

        const ranked7up = rankProductsForImportRow('REFRESCO 7UP 2L', profiles);
        expect(ranked7up.topSuggested[0].product.id).toBe('p-7up');
        expect(ranked7up.matchConfidence).toBe('high');

        const rankedCoco = rankProductsForImportRow('ACEITE COCAY 200CC', profiles);
        expect(rankedCoco.topSuggested[0].product.id).toBe('p-coco');
        expect(rankedCoco.matchConfidence).toBe('high');

        const reconciled = reconcileImportItems([
            { name: 'DETERGENTE ACE 400G', qty: 10, unitsPerPackage: 1, unitCost: 1.12 },
            { name: 'REFRESCO 7UP 2L', qty: 6, unitsPerPackage: 1, unitCost: 1.5 },
        ], existing);

        expect(reconciled[0]).toMatchObject({
            action: 'restock',
            matchedProductId: 'p-ace',
            matchConfidence: 'high',
        });
        expect(reconciled[1]).toMatchObject({
            action: 'restock',
            matchedProductId: 'p-7up',
            matchConfidence: 'high',
        });
    });

    it('protege presentaciones distintas y empates ambiguos (Opción A: sugiere sin auto-elegir a ciegas)', () => {
        const existing = [
            { id: 'p-7up-2l', name: '7 Up 2 Litros', stock: 20, costUsd: 1.5, priceUsd: 2.0 },
            { id: 'p-pan-blanca', name: 'Harina PAN Blanca 1Kg', stock: 10, costUsd: 1.0, priceUsd: 1.4 },
            { id: 'p-pan-amarilla', name: 'Harina PAN Amarilla 1Kg', stock: 8, costUsd: 1.0, priceUsd: 1.4 },
        ];

        // Presentación distinta (1.5 L vs 2 L): no auto-repone, pero lo sugiere en el ranking
        const sizeMismatch = reconcileImportItems([
            { name: '7UP 1.5 LITROS', qty: 6, unitsPerPackage: 1, unitCost: 1.2 },
        ], existing);
        expect(sizeMismatch[0].action).toBe('create');
        const rankedSizeMismatch = rankProductsForImportRow('7UP 1.5 LITROS', existing);
        expect(rankedSizeMismatch.topSuggested[0].product.id).toBe('p-7up-2l');
        expect(rankedSizeMismatch.matchConfidence).toBe('medium');

        // Empate ambiguo entre Blanca y Amarilla: deja elegir al humano con ambos arriba
        const tieRows = reconcileImportItems([
            { name: 'HARINA PAN 1KG', qty: 1, unitsPerPackage: 20, unitCost: 20 },
        ], existing);
        expect(tieRows[0].action).toBe('create');
        expect(tieRows[0].matchConfidence).toBe('medium');
        const rankedTie = rankProductsForImportRow('HARINA PAN 1KG', existing);
        expect(rankedTie.topSuggested.slice(0, 2).map((s) => s.product.id).sort()).toEqual([
            'p-pan-amarilla',
            'p-pan-blanca',
        ]);
    });

    it('recalcula costo unitario al cambiar unidades por bulto y usa costo/venta canónico en productos de bulto (BULTOS-001)', () => {
        // Producto existente guardado como lote (bulto x 20 a $18.50 costo bulto y $20 venta bulto)
        const existingBulto = [
            {
                id: 'p-pan-bulto',
                name: 'Harina Pan 1 Kg',
                stock: 10,
                packagingType: 'lote',
                unit: 'paquete',
                unitsPerPackage: 20,
                costUsd: 18.5,
                priceUsd: 20,
                sellByUnit: true,
                unitPriceUsd: 1.3,
            },
        ];

        // Factura trae 2 bultos x 20 a $22.40 el bulto → $1.12 c/u (antes $0.93 c/u, NO -94% ni venta $20)
        const rows = reconcileImportItems([
            { name: 'HARINA P.A.N. NAIZ BLANCO 1KG', qty: 2, unitsPerPackage: 20, unitCost: 22.4, lineTotal: 44.8 },
        ], existingBulto);

        expect(rows[0].action).toBe('restock');
        expect(rows[0].unitCostUsd).toBe(1.12);
        expect(rows[0].packageCostUsd).toBe(22.4);
        expect(rows[0].salePriceUsd).toBe(1.3);
        expect(rows[0].warnings.some((w) => w.includes('-94%'))).toBe(false);

        // Si la IA no vio el bulto (U/EMP=1, costo=$22.40), sugiere x20 y al aplicar divide solo a $1.12
        const rowsNoPack = reconcileImportItems([
            { name: 'Harina Pan 1 Kg', qty: 2, unitsPerPackage: 1, unitCost: 22.4, lineTotal: 44.8 },
        ], existingBulto);
        expect(rowsNoPack[0].suggestedPackFactor).toBe(20);

        const afterPack = recomputeImportRow({ ...rowsNoPack[0], unitsPerPackage: 20 });
        expect(afterPack.unitCostUsd).toBe(1.12);
        expect(afterPack.totalUnits).toBe(40);
        expect(afterPack.lineTotalUsd).toBe(44.8);
    });

    it('semáforo de venta alerta ventas a pérdida y precios de bulto colados (>=200%)', () => {
        const loss = evaluateSalePriceAlert({ unitCostUsd: 1.5, salePriceUsd: 1.4, defaultMarginPct: 30 });
        expect(loss.level).toBe('danger');
        expect(loss.suggestedUsd).toBe(1.95);

        const bultoColado = evaluateSalePriceAlert({ unitCostUsd: 1.12, salePriceUsd: 20, defaultMarginPct: 30, unitsPerPackage: 20 });
        expect(bultoColado.level).toBe('warn');
        expect(bultoColado.suggestedUsd).toBe(1.46);

        const healthy = evaluateSalePriceAlert({ unitCostUsd: 1.12, salePriceUsd: 1.45, defaultMarginPct: 30 });
        expect(healthy.level).toBe('ok');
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
