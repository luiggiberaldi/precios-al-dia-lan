import { round0, round2, round3, round4, mulR, divR, sumR, subR } from './dinero';
import { formatUsd } from './calculatorUtils';
import { nameKey } from './similarName';
import { extractBarcodeDigits, levenshteinDistance } from './productImageMatcher';
import { perUnitCostUsd, perUnitRetailUsd, packageFactor } from './inventoryValuation';
import { isGranelProduct, granelStockUnitLabel } from './granel';
import { resolveProductPresentations } from './presentations';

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

const INVOICE_NOISE_WORDS = new Set([
    'bulto', 'bultos', 'caja', 'cajas', 'pack', 'packs', 'paquete', 'paquetes', 'paq',
    'und', 'uds', 'unid', 'unidad', 'unidades', 'display', 'fardo', 'saco',
    'e', 'y', 'de', 'del', 'en', 'con', 'la', 'el', 'los', 'las', 'para', 'por', 'al',
]);

const MEASURE_SUFFIXES = new Set(['g', 'kg', 'ml', 'l', 'oz']);

function canonicalUnitSuffix(rawUnit) {
    const u = String(rawUnit || '').toLowerCase();
    if (u.startsWith('kg') || u.startsWith('kilo')) return 'kg';
    if (u.startsWith('g')) return 'g';
    if (u === 'ml' || u === 'cc') return 'ml';
    if (u.startsWith('l')) return 'l';
    if (u === 'oz') return 'oz';
    return u;
}

function canonicalizeMeasure(numStr, unitSuffix) {
    const cleanNum = numStr.includes('.') ? String(Number(numStr)) : numStr;
    if (unitSuffix === 'g' && cleanNum === '1000') return '1kg';
    if (unitSuffix === 'ml' && cleanNum === '1000') return '1l';
    return `${cleanNum}${unitSuffix}`;
}

function stemSpanishWord(word) {
    if (word.length >= 5 && word.endsWith('es') && !word.endsWith('tes')) {
        return word.slice(0, -2);
    }
    if (word.length >= 4 && word.endsWith('s')) {
        return word.slice(0, -1);
    }
    return word;
}

function tokenSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const minLen = Math.min(a.length, b.length);
    if (minLen >= 4 && stemSpanishWord(a) === stemSpanishWord(b)) return 0.95;
    if (minLen >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
    if (minLen >= 4 && levenshteinDistance(a, b) <= 1) return 0.8;
    return 0;
}

/**
 * Extrae perfil comparable (palabras clave, medidas normalizadas, clave exacta y código)
 * para cruzar artículos de factura contra el catálogo existente sin depender del orden.
 */
export function buildMatchProfile(rawName, rawBarcode = '') {
    const clean = String(rawName || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        // Unir siglas con puntos como "P.A.N." -> "pan" antes de quitar puntuación
        .replace(/\b([a-z])\.([a-z])\.([a-z])\.?/g, '$1$2$3')
        .replace(/\b([a-z])\.([a-z])\.?/g, '$1$2')
        .replace(/\(\s*e\s*\)/g, ' ')
        .replace(/\bx\s*\d+\b/g, ' ')
        // Unificar medidas decimales y enteras antes de limpiar puntuación ("1,5 Lts" -> "1.5l", "400 gr" -> "400g")
        .replace(/\b(\d+)[,.](\d+)\s*(kg|kilos?|grs?|gramos?|g|lts?|litros?|l|ml|cc|oz)\b/g, (_, a, b, u) => (
            ` ${canonicalizeMeasure(`${a}.${b}`, canonicalUnitSuffix(u))} `
        ))
        .replace(/\b(\d+)\s*(kg|kilos?|grs?|gramos?|g|lts?|litros?|l|ml|cc|oz)\b/g, (_, a, u) => (
            ` ${canonicalizeMeasure(a, canonicalUnitSuffix(u))} `
        ))
        .replace(/[^a-z0-9.]+/g, ' ')
        .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
        .trim();

    const rawTokens = clean ? clean.split(/\s+/) : [];
    const words = [];
    const sizes = [];
    const seenWords = new Set();
    const seenSizes = new Set();

    for (const tok of rawTokens) {
        const cleanedTok = tok.replace(/^\.+|\.+$/g, '');
        if (!cleanedTok) continue;

        const measureMatch = cleanedTok.match(/^(\d+(?:\.\d+)?)(g|kg|ml|l|oz)$/);
        if (measureMatch) {
            const m = canonicalizeMeasure(measureMatch[1], measureMatch[2]);
            if (!seenSizes.has(m)) {
                seenSizes.add(m);
                sizes.push(m);
            }
            continue;
        }

        // Separar dígitos pegados a letras que no son unidad (ej. "7up" -> "7", "up")
        const digitAlpha = cleanedTok.match(/^(\d+)([a-z]{2,})$/);
        if (digitAlpha && !MEASURE_SUFFIXES.has(digitAlpha[2])) {
            const parts = [digitAlpha[1], digitAlpha[2]];
            for (const part of parts) {
                if (!INVOICE_NOISE_WORDS.has(part) && !seenWords.has(part)) {
                    seenWords.add(part);
                    words.push(part);
                }
            }
            continue;
        }

        const plain = cleanedTok.replace(/\./g, '');
        if (!plain || INVOICE_NOISE_WORDS.has(plain)) continue;
        if (plain.length < 2 && !/^\d$/.test(plain)) continue;
        if (!seenWords.has(plain)) {
            seenWords.add(plain);
            words.push(plain);
        }
    }

    return {
        nameKey: nameKey(rawName),
        barcode: extractBarcodeDigits(rawBarcode || ''),
        words,
        sizes,
    };
}

/**
 * Precalcula perfiles de similitud del catálogo para puntuar filas en O(N) sin re-tokenizar.
 */
export function buildCatalogMatchProfiles(existingProducts = []) {
    const list = Array.isArray(existingProducts) ? existingProducts : [];
    const result = [];
    for (const product of list) {
        if (!product || !product.name) continue;
        result.push({
            product,
            profile: buildMatchProfile(product.name, product.barcode || product.sku || ''),
        });
    }
    return result;
}

function scoreMatchProfile(itemProf, prodProf) {
    if (itemProf.barcode.length >= 6 && prodProf.barcode && itemProf.barcode === prodProf.barcode) {
        return { score: 1, matchType: 'barcode', sizeConflict: false };
    }
    if (itemProf.nameKey && prodProf.nameKey && itemProf.nameKey === prodProf.nameKey) {
        return { score: 0.99, matchType: 'exact_name', sizeConflict: false };
    }
    if (itemProf.words.length === 0 || prodProf.words.length === 0) {
        return { score: 0, matchType: 'none', sizeConflict: false };
    }

    let prodSum = 0;
    let matchedProdCount = 0;
    for (const pw of prodProf.words) {
        let best = 0;
        for (const iw of itemProf.words) {
            const sim = tokenSimilarity(pw, iw);
            if (sim > best) best = sim;
            if (best === 1) break;
        }
        prodSum += best;
        if (best >= 0.78) matchedProdCount += 1;
    }

    if (matchedProdCount === 0) {
        return { score: 0, matchType: 'none', sizeConflict: false };
    }

    let itemSum = 0;
    for (const iw of itemProf.words) {
        let best = 0;
        for (const pw of prodProf.words) {
            const sim = tokenSimilarity(iw, pw);
            if (sim > best) best = sim;
            if (best === 1) break;
        }
        itemSum += best;
    }

    const prodCov = prodSum / prodProf.words.length;
    const itemCov = itemSum / itemProf.words.length;
    const wordF1 = (prodCov + itemCov) > 0 ? (2 * prodCov * itemCov) / (prodCov + itemCov) : 0;
    const maxSide = Math.max(prodCov, itemCov * 0.85);
    let score = 0.62 * wordF1 + 0.38 * maxSide;

    const hasSharedSize = itemProf.sizes.length > 0 && itemProf.sizes.some((s) => prodProf.sizes.includes(s));
    const sizeConflict = itemProf.sizes.length > 0 && prodProf.sizes.length > 0 && !hasSharedSize;

    if (hasSharedSize) score += 0.16;
    else if (sizeConflict) score -= 0.3;

    if (prodProf.words.length >= 2 && prodCov >= 0.9 && !sizeConflict) {
        score += 0.08;
    }
    if (tokenSimilarity(itemProf.words[0], prodProf.words[0]) >= 0.8) {
        score += 0.04;
    }

    // Evitar auto-seleccionar cuando solo coincide 1 palabra genérica en nombres de varias palabras sin tamaño igual
    if (matchedProdCount === 1 && prodProf.words.length >= 2 && itemProf.words.length >= 2 && !hasSharedSize) {
        score = Math.min(score, 0.48);
    }
    if (sizeConflict) {
        score = Math.min(score, 0.65);
    }

    const clamped = Math.max(0, Math.min(0.97, round2(score)));
    return {
        score: clamped,
        matchType: clamped >= 0.72 ? 'similar_name' : (clamped >= 0.35 ? 'fuzzy_name' : 'none'),
        sizeConflict,
    };
}

/**
 * Ordena los productos del catálogo del más parecido al menos parecido para una fila de factura.
 * Devuelve `topSuggested` (candidatos relevantes ordenados por puntaje) y `bestMatch` + `matchConfidence`.
 */
export function rankProductsForImportRow(
    item,
    catalogOrProfiles = [],
    { minScore = 0.28, topLimit = 5 } = {}
) {
    const rawName = typeof item === 'string' ? item : (item?.name || '');
    const rawBarcode = typeof item === 'string' ? '' : (item?.barcode || '');
    const itemProf = buildMatchProfile(rawName, rawBarcode);

    const profiles = Array.isArray(catalogOrProfiles) && catalogOrProfiles.length > 0 && catalogOrProfiles[0]?.profile
        ? catalogOrProfiles
        : buildCatalogMatchProfiles(catalogOrProfiles);

    const scored = [];
    for (const entry of profiles) {
        const res = scoreMatchProfile(itemProf, entry.profile);
        if (res.score >= minScore) {
            scored.push({
                product: entry.product,
                score: res.score,
                matchType: res.matchType,
                sizeConflict: res.sizeConflict,
            });
        }
    }

    scored.sort((a, b) => (
        b.score - a.score
        || String(a.product.name).localeCompare(String(b.product.name), 'es')
    ));

    const best = scored[0] || null;
    const second = scored[1] || null;

    let matchConfidence = 'none';
    if (best) {
        const isExact = best.matchType === 'barcode' || best.matchType === 'exact_name';
        const clearLead = !second || (best.score - second.score) >= 0.06;
        if (isExact || (best.score >= 0.72 && !best.sizeConflict && clearLead)) {
            matchConfidence = 'high';
        } else if (best.score >= 0.35) {
            matchConfidence = 'medium';
        }
    }

    return {
        topSuggested: scored.slice(0, topLimit),
        bestMatch: best,
        matchConfidence,
    };
}

function matchExistingProduct(item, catalogProfiles) {
    const ranked = rankProductsForImportRow(item, catalogProfiles, { minScore: 0.35, topLimit: 3 });
    if (ranked.matchConfidence === 'high' && ranked.bestMatch) {
        return {
            product: ranked.bestMatch.product,
            matchType: ranked.bestMatch.matchType,
            matchScore: ranked.bestMatch.score,
            matchConfidence: 'high',
            topSuggested: ranked.topSuggested,
        };
    }
    return {
        product: null,
        matchType: 'none',
        matchScore: ranked.bestMatch?.score || 0,
        matchConfidence: ranked.matchConfidence,
        topSuggested: ranked.topSuggested,
    };
}

function extractProductPackInfo(product) {
    if (!product || isGranelProduct(product)) {
        return { factors: [], primaryFactor: 1, packName: 'Bulto' };
    }
    const factorSet = new Set();
    let packName = 'Bulto';
    if (Array.isArray(product.presentations) && product.presentations.length > 0) {
        const levels = resolveProductPresentations(product);
        for (const lvl of levels) {
            if (lvl.factorToBase > 1) {
                factorSet.add(Math.trunc(lvl.factorToBase));
                if (lvl.name) packName = lvl.name;
            }
        }
    }
    const pf = Math.trunc(Number(packageFactor(product)) || 1);
    if (pf > 1) factorSet.add(pf);
    const legacyUpp = Math.trunc(Number(product.unitsPerPackage) || 1);
    if (legacyUpp > 1) factorSet.add(legacyUpp);
    const factors = [...factorSet].filter((n) => Number.isFinite(n) && n > 1).sort((a, b) => a - b);
    const primaryFactor = factors.length > 0 ? factors[factors.length - 1] : 1;
    return { factors, primaryFactor, packName };
}

function normalizeUnitCostPrecision(val) {
    const n = Number(val) || 0;
    if (n <= 0) return 0;
    return n < 0.1 ? round4(n) : round2(n);
}

/**
 * Evalúa el semáforo de precio de venta unitario frente al costo unitario calculado.
 * Detecta ventas a pérdida (`danger`) y precios de bulto colados / márgenes >= 200% (`warn`).
 */
export function evaluateSalePriceAlert({
    unitCostUsd = 0,
    salePriceUsd = 0,
    defaultMarginPct = 30,
    unitsPerPackage = 1,
} = {}) {
    const cost = Number(unitCostUsd) || 0;
    const sale = Number(salePriceUsd) || 0;
    const marginFactor = 1 + Math.max(0, Number(defaultMarginPct) || 0) / 100;
    const suggestedUsd = cost > 0 ? round2(mulR(cost, marginFactor)) : 0;

    if (sale <= 0 && cost > 0) {
        return { level: 'danger', marginPct: -100, suggestedUsd, label: 'Falta precio venta' };
    }
    if (cost > 0 && sale <= cost) {
        const pct = round2(mulR(divR(subR(sale, cost), cost), 100));
        return { level: 'danger', marginPct: pct, suggestedUsd, label: '¡Queda a pérdida!' };
    }
    if (cost > 0 && sale > cost) {
        const pct = round2(mulR(divR(subR(sale, cost), cost), 100));
        if (pct >= 200) {
            return {
                level: 'warn',
                marginPct: pct,
                suggestedUsd,
                label: unitsPerPackage > 1
                    ? `¿$${formatUsd(sale)} era precio del bulto?`
                    : `Ganancia inusual (+${round0(pct)}%)`,
            };
        }
        return { level: 'ok', marginPct: pct, suggestedUsd, label: `+${round0(pct)}%` };
    }
    return { level: 'ok', marginPct: 0, suggestedUsd, label: '' };
}

/**
 * Recalcula de forma canónica todos los montos derivados de una fila de importación
 * manteniendo sincronizados:
 *  - `packageCostUsd` (costo del bulto/empaque tal como sale en el papel de la factura)
 *  - `unitCostUsd` (costo real por unidad suelta o kg)
 *  - `totalUnits` y `lineTotalUsd`
 *  - alertas de costo y semáforo de precio de venta
 */
export function recomputeImportRow(row, { defaultMarginPct = 30 } = {}) {
    const isGranel = Boolean(row.isGranel);
    const qtyRaw = Math.max(0, Number(row.qty) || 0);
    const qty = isGranel ? round3(qtyRaw) : qtyRaw;
    const upp = isGranel ? 1 : Math.max(1, Math.trunc(Number(row.unitsPerPackage) || 1));
    const totalUnits = isGranel ? round3(qty) : round2(mulR(qty, upp));

    const packageCostUsd = Math.max(0, Number(row.packageCostUsd) || 0);
    const unitCostUsd = upp > 1
        ? normalizeUnitCostPrecision(divR(packageCostUsd, upp))
        : round2(packageCostUsd);
    const lineTotalUsd = round2(mulR(qty, round2(packageCostUsd)));

    const prevUnitCost = Math.max(0, Number(row.prevUnitCostUsd) || 0);
    let costJumpPct = 0;
    if (row.action === 'restock' && row.matchedProductId && prevUnitCost > 0 && unitCostUsd > 0) {
        costJumpPct = round2(mulR(divR(subR(unitCostUsd, prevUnitCost), prevUnitCost), 100));
    }

    const saleAlert = evaluateSalePriceAlert({
        unitCostUsd,
        salePriceUsd: row.salePriceUsd,
        defaultMarginPct,
        unitsPerPackage: upp,
    });

    const warnings = [];
    if (row.confidence === 'low' && !row.manualVerified) {
        warnings.push('Lectura dudosa: verifica en la foto');
    }
    if (row.mathMismatch && !row.manualVerified) {
        warnings.push('Cantidad × costo no coincide con el total de la línea');
    }
    if (unitCostUsd <= 0) {
        warnings.push('Falta el costo');
    }
    if (qty <= 0) {
        warnings.push('Cantidad en 0');
    }
    if (Math.abs(costJumpPct) >= 20) {
        warnings.push(costJumpPct > 0
            ? `Costo subió +${costJumpPct}% (antes $${formatUsd(prevUnitCost)})`
            : `Costo bajó ${costJumpPct}% (antes $${formatUsd(prevUnitCost)})`);
    }
    if (row.suggestedPackFactor > 1 && upp === 1) {
        warnings.push(`Parece precio por ${row.knownPackName || 'Bulto'} (x${row.suggestedPackFactor})`);
    }

    const unitLabel = isGranel ? (row.unitLabel || 'kg') : 'unid.';

    return {
        ...row,
        isGranel,
        unitLabel,
        qty,
        unitsPerPackage: upp,
        totalUnits,
        packageCostUsd: round2(packageCostUsd),
        unitCostUsd,
        lineTotalUsd,
        costJumpPct,
        saleAlert,
        warnings,
        needsReview: warnings.length > 0 || saleAlert.level === 'danger' || saleAlert.level === 'warn',
    };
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
    const catalogProfiles = buildCatalogMatchProfiles(existingProducts);

    return (Array.isArray(rawItems) ? rawItems : []).map((raw, idx) => {
        const {
            product: matched,
            matchType,
            matchScore,
            matchConfidence,
        } = matchExistingProduct(raw, catalogProfiles);
        const action = matched ? 'restock' : 'create';

        const matchedGranel = matched ? isGranelProduct(matched) : false;
        const isGranel = matched ? matchedGranel : Boolean(raw.isWeight);
        const unitLabel = isGranel
            ? (matched ? granelStockUnitLabel(matched) : 'kg')
            : 'unid.';

        const qtyRaw = Math.max(0, Number(raw.qty) || 0);
        const qty = qtyRaw > 0 ? (isGranel ? round3(qtyRaw) : qtyRaw) : 0;
        const rawUpp = isGranel ? 1 : Math.max(1, Math.trunc(Number(raw.unitsPerPackage) || 1));
        const rawUnitCost = Math.max(0, Number(raw.unitCost) || 0);
        const rawLineTotal = Math.max(0, Number(raw.lineTotal) || 0);

        const packageCostUsd = isBs ? round2(divR(rawUnitCost, safeRate)) : round2(rawUnitCost);
        const expectedLineTotal = round2(mulR(qtyRaw, rawUnitCost));
        const mathMismatch = rawLineTotal > 0 && Math.abs(subR(expectedLineTotal, rawLineTotal)) > 0.15;

        // ERR-055 / BULTOS-001: usar siempre costo y venta POR UNIDAD canónica del producto existente
        const prevUnitCostUsd = matched ? round2(perUnitCostUsd(matched)) : 0;
        const prevUnitRetailUsd = matched ? round2(perUnitRetailUsd(matched)) : 0;
        const packInfo = matched ? extractProductPackInfo(matched) : { factors: [], primaryFactor: 1, packName: 'Bulto' };

        // Si el producto existente tiene presentación Bulto x N y en la factura vino U/EMP = 1
        // pero el costo leído equivale claramente al bulto completo (>= 60% de N × costo unitario), sugerimos xN
        let suggestedPackFactor = 0;
        if (
            matched
            && !isGranel
            && rawUpp === 1
            && packInfo.primaryFactor > 1
            && prevUnitCostUsd > 0
            && packageCostUsd >= prevUnitCostUsd * packInfo.primaryFactor * 0.6
        ) {
            suggestedPackFactor = packInfo.primaryFactor;
        }

        const provisionalUnitCost = rawUpp > 1
            ? normalizeUnitCostPrecision(divR(packageCostUsd, rawUpp))
            : packageCostUsd;

        const suggestedSalePriceUsd = raw.explicitSalePriceUsd > 0
            ? round2(raw.explicitSalePriceUsd)
            : matched && prevUnitRetailUsd > 0
                ? prevUnitRetailUsd
                : provisionalUnitCost > 0
                    ? round2(mulR(provisionalUnitCost, marginFactor))
                    : 0;

        const cleanRawName = String(raw.name || '').trim();

        const computed = recomputeImportRow({
            rowId: `imp_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            selected: true,
            name: cleanRawName,
            invoiceRawName: cleanRawName,
            barcode: String(raw.barcode || '').trim(),
            category: String(raw.category || matched?.category || 'Viveres').trim(),
            qty,
            unitsPerPackage: rawUpp,
            packageCostUsd,
            salePriceUsd: suggestedSalePriceUsd,
            isGranel,
            unitLabel,
            savePackPresentation: !matched && !isGranel && rawUpp > 1,
            knownPackFactors: packInfo.factors,
            knownPackName: packInfo.packName,
            suggestedPackFactor,
            prevUnitCostUsd,
            prevUnitRetailUsd,
            action,
            matchedProductId: matched ? matched.id : null,
            matchedProductName: matched ? matched.name : '',
            matchedCurrentStock: matched ? (Number(matched.stock) || 0) : 0,
            matchType,
            matchScore,
            matchConfidence,
            confidence: raw.confidence || 'medium',
            mathMismatch,
            manualVerified: false,
            autoImage: matched?.image || '',
        }, { defaultMarginPct });

        return computed.qty <= 0
            ? { ...computed, qty: 1, totalUnits: computed.isGranel ? 1 : computed.unitsPerPackage }
            : computed;
    });
}

/**
 * Calcula totales del lote seleccionado y verifica si cuadra contra el total impreso en la factura.
 * Tolera la diferencia natural del IVA venezolano (hasta 16% sobre el subtotal de líneas) para no
 * disparar falsas alarmas cuando las líneas vienen sin IVA y el pie de factura incluye IVA.
 */
export function summarizeImportBatch(rows = [], { invoiceTotal = 0, currency = 'USD', rate = 1 } = {}) {
    const selected = (Array.isArray(rows) ? rows : []).filter((r) => r && r.selected);
    const totalCostUsd = sumR(selected.map((r) => {
        if (typeof r.lineTotalUsd === 'number' && Number.isFinite(r.lineTotalUsd)) {
            return round2(r.lineTotalUsd);
        }
        return round2(mulR(mulR(r.qty || 0, r.unitsPerPackage || 1), r.unitCostUsd || 0));
    }));
    const totalUnits = sumR(selected.map((r) => round2(mulR(r.qty || 0, r.isGranel ? 1 : (r.unitsPerPackage || 1)))));
    const restockCount = selected.filter((r) => r.action === 'restock' && r.matchedProductId).length;
    const createCount = selected.length - restockCount;
    const reviewCount = selected.filter((r) => r.needsReview).length;

    const safeRate = Number(rate) > 0 ? Number(rate) : 1;
    const expectedInvoiceUsd = invoiceTotal > 0
        ? (String(currency).toUpperCase() === 'BS' ? round2(divR(invoiceTotal, safeRate)) : round2(invoiceTotal))
        : 0;
    const diffUsd = expectedInvoiceUsd > 0 ? round2(subR(expectedInvoiceUsd, totalCostUsd)) : 0;

    // Si el total de la factura es mayor al subtotal de líneas en <= 17.5% (IVA 16% parcial o total),
    // lo reconocemos como IVA incluido en el total de la factura, no como error de lectura.
    const maxPlausibleIvaUsd = round2(mulR(totalCostUsd, 0.175));
    const isIvaDifference = expectedInvoiceUsd > 0 && diffUsd > 1 && diffUsd <= maxPlausibleIvaUsd + 0.5;
    const hasInvoiceMismatch = expectedInvoiceUsd > 0 && Math.abs(diffUsd) > 1 && !isIvaDifference;

    return {
        selectedCount: selected.length,
        totalUnits,
        restockCount,
        createCount,
        reviewCount,
        totalCostUsd,
        expectedInvoiceUsd,
        diffUsd,
        ivaEstimatedUsd: isIvaDifference ? diffUsd : 0,
        isIvaDifference,
        hasInvoiceMismatch,
    };
}
