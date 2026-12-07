// Motor de búsqueda compartido por los inputs de filtrado de la app.
// Reglas: ignora mayúsculas, tildes y espacios repetidos; cada palabra de la
// consulta debe aparecer en algún campo (en cualquier orden).

export function normalizeSearchText(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

const _productHaystackCache = new WeakMap();
let _lastQueryRaw = null;
let _lastQueryTokens = [];

export function tokenizeSearchQuery(query) {
    if (query === _lastQueryRaw) return _lastQueryTokens;
    const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
    _lastQueryRaw = query;
    _lastQueryTokens = tokens;
    return tokens;
}

function getProductHaystack(product) {
    if (!product || typeof product !== 'object') return '';
    const cached = _productHaystackCache.get(product);
    if (cached !== undefined) return cached;
    const presCodes = Array.isArray(product.presentations)
        ? product.presentations.map(lvl => lvl?.barcode)
        : [];
    const altCodes = Array.isArray(product.altBarcodes) ? product.altBarcodes : [];
    const haystack = [
        product.name,
        product.barcode,
        product.id != null ? String(product.id) : '',
        product.midPack?.barcode,
        ...altCodes,
        ...presCodes,
    ].map(normalizeSearchText).join(' ');
    _productHaystackCache.set(product, haystack);
    return haystack;
}

export function matchesSearch(fields, query) {
    const tokens = tokenizeSearchQuery(query);
    if (tokens.length === 0) return true;
    const haystack = (Array.isArray(fields) ? fields : [fields])
        .map(normalizeSearchText)
        .join(' ');
    return tokens.every(token => haystack.includes(token));
}

// Matching de productos para la caja: UNA sola lista de campos para que el
// desplegable del buscador y el grid siempre filtren igual. Usa caché WeakMap
// por referencia de producto y tokenización única de query (CASO-020).
export function productMatchesSearch(product, query) {
    const tokens = tokenizeSearchQuery(query);
    if (tokens.length === 0) return true;
    const haystack = getProductHaystack(product);
    return tokens.every(token => haystack.includes(token));
}

const NAME_COLLATOR = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/** Orden alfabético de productos por nombre (A→Z, ignora tildes/mayúsculas; «2» antes de «10»). */
export function compareProductsByName(a, b) {
    return NAME_COLLATOR.compare(String(a?.name || '').trim(), String(b?.name || '').trim());
}
