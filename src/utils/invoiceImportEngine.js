import { round2, mulR, divR, sumR, subR } from './dinero';
import { formatUsd } from './calculatorUtils';
import { findSimilarNameProduct, findSimilarNames } from './similarName';
import { extractBarcodeDigits } from './productImageMatcher';

function normalizeHeader(h) {
    return String(h || '')
        .replace(/^\uFEFF/, '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

function parseLocaleNumber(raw, fallback = 0) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    const str = String(raw ?? '').trim().replace(/[^0-9.,-]/g, '');
    if (!str) return fallback;
    let normalized = str;
    if (str.includes(',') && str.includes('.')) {
        normalized = str.lastIndexOf(',') > str.lastIndexOf('.')
            ? str.replace(/\./g, '').replace(',', '.')
            : str.replace(/,/g, '');
    } else if (str.includes(',')) {
        normalized = str.replace(',', '.');
    }
    const n = Number(normalized);
    return Number.isFinite(n) ? n : fallback;
}

function detectDelimiter(firstLine) {
    const counts = {
        ';': (firstLine.match(/;/g) || []).length,
        ',': (firstLine.match(/,/g) || []).length,
        '\t': (firstLine.match(/\t/g) || []).length,
    };
    if (counts['\t'] > counts[';'] && counts['\t'] > counts[',']) return '\t';
    if (counts[';'] > counts[',']) return ';';
    return ',';
}

function splitCsvLines(text, delimiter) {
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;
    const clean = String(text || '').replace(/^\uFEFF/, '');

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];
        if (inQuotes) {
            if (ch === '"' && next === '"') {
                currentCell += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                currentCell += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === delimiter) {
            currentRow.push(currentCell.trim());
            currentCell = '';
        } else if (ch === '\r' && next === '\n') {
            currentRow.push(currentCell.trim());
            rows.push(currentRow);
            currentRow = [];
            currentCell = '';
            i++;
        } else if (ch === '\n' || ch === '\r') {
            currentRow.push(currentCell.trim());
            rows.push(currentRow);
            currentRow = [];
            currentCell = '';
        } else {
            currentCell += ch;
        }
    }
    if (currentCell.length > 0 || currentRow.length > 0) {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
    }
    return rows.filter((r) => r.some((cell) => cell !== ''));
}

const HEADER_ALIASES = {
    name: ['nombre', 'producto', 'descripcion', 'articulo', 'item', 'name', 'product'],
    barcode: ['codigo', 'codigodebarras', 'codigobarras', 'barcode', 'sku', 'ean', 'barra'],
    qty: ['cantidad', 'cant', 'qty', 'unidades', 'bultos', 'stock', 'entrada'],
    unitsPerPackage: ['unidadesporempaque', 'unidadesporbulto', 'uxe', 'empaque', 'factor', 'unitsperpackage'],
    unitCost: ['costousd', 'costo', 'costounitario', 'cost', 'preciocompra', 'costobs'],
    salePrice: ['precioventausd', 'precioventa', 'precio', 'pvp', 'price', 'priceusd', 'venta'],
    category: ['categoria', 'category', 'departamento', 'rubro'],
};

function findColIndex(normalizedHeaders, aliases) {
    for (const alias of aliases) {
        const exact = normalizedHeaders.indexOf(alias);
        if (exact >= 0) return exact;
    }
    for (const alias of aliases) {
        const partial = normalizedHeaders.findIndex((h) => h.includes(alias));
        if (partial >= 0) return partial;
    }
    return -1;
}

/**
 * Lee un archivo CSV/TSV exportado desde Excel (100% local, sin internet).
 * Soporta separador coma, punto y coma (Excel en español) o tabulación.
 */
export function parseDelimitedSpreadsheet(text) {
    const clean = String(text || '').trim();
    if (!clean) return { items: [], headers: [], detectedCurrency: 'USD' };

    const firstNewline = clean.search(/\r?\n/);
    const firstLine = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
    const delimiter = detectDelimiter(firstLine);
    const rows = splitCsvLines(clean, delimiter);
    if (rows.length < 2) return { items: [], headers: rows[0] || [], detectedCurrency: 'USD' };

    const rawHeaders = rows[0];
    const normHeaders = rawHeaders.map(normalizeHeader);

    const idxName = findColIndex(normHeaders, HEADER_ALIASES.name);
    const idxBarcode = findColIndex(normHeaders, HEADER_ALIASES.barcode);
    const idxQty = findColIndex(normHeaders, HEADER_ALIASES.qty);
    const idxUpp = findColIndex(normHeaders, HEADER_ALIASES.unitsPerPackage);
    const idxCost = findColIndex(normHeaders, HEADER_ALIASES.unitCost);
    const idxSale = findColIndex(normHeaders, HEADER_ALIASES.salePrice);
    const idxCat = findColIndex(normHeaders, HEADER_ALIASES.category);

    const detectedCurrency = idxCost >= 0 && normHeaders[idxCost].includes('bs') ? 'BS' : 'USD';
    const nameCol = idxName >= 0 ? idxName : 0;

    const items = [];
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const name = String(row[nameCol] || '').trim();
        if (!name) continue;
        const qty = Math.max(0, parseLocaleNumber(idxQty >= 0 ? row[idxQty] : 1, 1));
        const unitsPerPackage = Math.max(1, Math.trunc(parseLocaleNumber(idxUpp >= 0 ? row[idxUpp] : 1, 1)) || 1);
        const unitCost = Math.max(0, parseLocaleNumber(idxCost >= 0 ? row[idxCost] : 0, 0));
        const salePrice = Math.max(0, parseLocaleNumber(idxSale >= 0 ? row[idxSale] : 0, 0));

        items.push({
            name,
            barcode: idxBarcode >= 0 ? String(row[idxBarcode] || '').trim() : '',
            qty: qty > 0 ? qty : 1,
            unitsPerPackage,
            unitCost,
            lineTotal: round2(mulR(qty > 0 ? qty : 1, unitCost)),
            explicitSalePriceUsd: salePrice > 0 ? round2(salePrice) : 0,
            category: idxCat >= 0 ? String(row[idxCat] || '').trim() : '',
            confidence: 'high',
        });
    }

    return { items, headers: rawHeaders, detectedCurrency };
}

/**
 * Plantilla lista para abrir en Excel con 2 ejemplos venezolanos reales.
 */
export function buildImportTemplateCsv() {
    const lines = [
        'Nombre,Codigo,Cantidad,UnidadesPorEmpaque,CostoUSD,PrecioVentaUSD,Categoria',
        'Harina PAN 1Kg,7591001000101,2,20,22.00,1.45,Viveres',
        'Aceite Mazeite 1L,7591002000202,12,1,2.80,3.60,Viveres',
    ];
    return `\uFEFF${lines.join('\r\n')}`;
}

function matchExistingProduct(item, existingProducts) {
    const list = Array.isArray(existingProducts) ? existingProducts : [];
    const digits = extractBarcodeDigits(item.barcode || '');
    if (digits.length >= 6) {
        const byCode = list.find((p) => {
            if (!p) return false;
            const pCode = extractBarcodeDigits(p.barcode || p.sku || '');
            return pCode && pCode === digits;
        });
        if (byCode) return { product: byCode, matchType: 'barcode' };
    }

    const exactName = findSimilarNameProduct(list, { name: item.name });
    if (exactName) return { product: exactName, matchType: 'exact_name' };

    const near = findSimilarNames(list, item.name, { limit: 1 });
    if (near.length > 0 && near[0].product) {
        return { product: near[0].product, matchType: 'similar_name' };
    }
    return { product: null, matchType: 'none' };
}

/**
 * Cruza los artículos leídos (de Foto IA o Excel) contra el inventario actual,
 * convierte Bs→USD si corresponde y marca alertas de revisión humana (NN/g + Baymard).
 */
export function reconcileImportItems(
    rawItems = [],
    existingProducts = [],
    { currency = 'USD', rate = 1, defaultMarginPct = 30 } = {}
) {
    const safeRate = Number(rate) > 0 ? Number(rate) : 1;
    const isBs = String(currency).toUpperCase() === 'BS';
    const marginFactor = 1 + Math.max(0, Number(defaultMarginPct) || 0) / 100;

    return (Array.isArray(rawItems) ? rawItems : []).map((raw, idx) => {
        const qty = Math.max(0, Number(raw.qty) || 0);
        const unitsPerPackage = Math.max(1, Math.trunc(Number(raw.unitsPerPackage) || 1));
        const rawUnitCost = Math.max(0, Number(raw.unitCost) || 0);
        const rawLineTotal = Math.max(0, Number(raw.lineTotal) || 0);

        const packageCostUsd = isBs ? round2(divR(rawUnitCost, safeRate)) : round2(rawUnitCost);
        const unitCostUsd = unitsPerPackage > 1
            ? round2(divR(packageCostUsd, unitsPerPackage))
            : packageCostUsd;
        const totalUnits = round2(mulR(qty, unitsPerPackage));
        const expectedLineTotal = round2(mulR(qty, rawUnitCost));
        const mathMismatch = rawLineTotal > 0 && Math.abs(subR(expectedLineTotal, rawLineTotal)) > 0.15;

        const { product: matched, matchType } = matchExistingProduct(raw, existingProducts);
        const action = matched ? 'restock' : 'create';

        const prevUnitCost = matched ? Number(matched.costUsd || 0) : 0;
        let costJumpPct = 0;
        if (matched && prevUnitCost > 0 && unitCostUsd > 0) {
            costJumpPct = round2(mulR(divR(subR(unitCostUsd, prevUnitCost), prevUnitCost), 100));
        }

        const suggestedSalePriceUsd = raw.explicitSalePriceUsd > 0
            ? round2(raw.explicitSalePriceUsd)
            : matched
                ? round2(Number(matched.priceUsd || 0))
                : unitCostUsd > 0
                    ? round2(mulR(unitCostUsd, marginFactor))
                    : 0;

        const warnings = [];
        if (raw.confidence === 'low') warnings.push('Lectura dudosa: verifica en la foto');
        if (mathMismatch) warnings.push('Cantidad × costo no coincide con el total de la línea');
        if (unitCostUsd <= 0) warnings.push('Falta el costo unitario');
        if (qty <= 0) warnings.push('Cantidad en 0');
        if (Math.abs(costJumpPct) >= 20) {
            warnings.push(costJumpPct > 0
                ? `Costo subió +${costJumpPct}% (antes $${formatUsd(prevUnitCost)})`
                : `Costo bajó ${costJumpPct}% (antes $${formatUsd(prevUnitCost)})`);
        }

        return {
            rowId: `imp_${idx}_${Date.now()}`,
            selected: true,
            name: String(raw.name || '').trim(),
            barcode: String(raw.barcode || '').trim(),
            category: String(raw.category || matched?.category || 'Viveres').trim(),
            qty: qty > 0 ? qty : 1,
            unitsPerPackage,
            totalUnits,
            unitCostUsd,
            lineTotalUsd: round2(mulR(totalUnits, unitCostUsd)),
            salePriceUsd: suggestedSalePriceUsd,
            action,
            matchedProductId: matched ? matched.id : null,
            matchedProductName: matched ? matched.name : '',
            matchType,
            confidence: raw.confidence || 'medium',
            needsReview: warnings.length > 0,
            warnings,
            autoImage: matched?.image || '',
        };
    });
}

/**
 * Calcula totales del lote seleccionado y verifica si cuadra contra el total impreso en la factura.
 */
export function summarizeImportBatch(rows = [], { invoiceTotal = 0, currency = 'USD', rate = 1 } = {}) {
    const selected = (Array.isArray(rows) ? rows : []).filter((r) => r && r.selected);
    const totalCostUsd = sumR(selected.map((r) => round2(mulR(mulR(r.qty || 0, r.unitsPerPackage || 1), r.unitCostUsd || 0))));
    const restockCount = selected.filter((r) => r.action === 'restock' && r.matchedProductId).length;
    const createCount = selected.length - restockCount;
    const reviewCount = selected.filter((r) => r.needsReview).length;

    const safeRate = Number(rate) > 0 ? Number(rate) : 1;
    const expectedInvoiceUsd = invoiceTotal > 0
        ? (String(currency).toUpperCase() === 'BS' ? round2(divR(invoiceTotal, safeRate)) : round2(invoiceTotal))
        : 0;
    const diffUsd = expectedInvoiceUsd > 0 ? round2(subR(totalCostUsd, expectedInvoiceUsd)) : 0;

    return {
        selectedCount: selected.length,
        restockCount,
        createCount,
        reviewCount,
        totalCostUsd,
        expectedInvoiceUsd,
        diffUsd,
        hasInvoiceMismatch: expectedInvoiceUsd > 0 && Math.abs(diffUsd) > 1,
    };
}
