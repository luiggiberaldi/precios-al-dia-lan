/**
 * voiceCommandMatcher.js — Intérprete inteligente de voz para mostrador venezolano.
 *
 * Convierte frases naturales dichas al micrófono ("dame dos harinas pan", "ponme un aceite batel",
 * "medio kilo de queso", "3 arroz mari") en acciones precisas sobre el catálogo local (0 ms, sin internet):
 *  - Extrae cantidad hablada (números en palabras o dígitos, incluye "medio/media").
 *  - Limpia muletillas y artículos ("dame", "ponme", "agrega", "por favor", "de", "un"...).
 *  - Tolera errores comunes de dictado en español venezolano (b/v, s/c/z, ll/y, h muda, plurales
 *    y 1 letra cambiada por distancia de Levenshtein).
 *  - Decide de forma segura (Modo A):
 *      * 'add'    → coincidencia clara y única (o líder indiscutible): agrega directo con cantidad.
 *      * 'search' → varias opciones parecidas (ej. "aceite"): limpia el texto y filtra el buscador.
 *      * 'none'   → sin coincidencias: deja el texto limpio en el buscador para corrección manual.
 */

const SPOKEN_NUMBERS = Object.freeze({
    un: 1, uno: 1, una: 1,
    dos: 2,
    tres: 3,
    cuatro: 4,
    cinco: 5,
    seis: 6,
    siete: 7,
    ocho: 8,
    nueve: 9,
    diez: 10,
    once: 11,
    doce: 12,
    quince: 15,
    veinte: 20,
    medio: 0.5,
    media: 0.5,
});

const LEADING_FILLERS = new Set([
    'dame', 'ponme', 'pon', 'agrega', 'agregar', 'agregame', 'anade', 'anadir',
    'mete', 'meter', 'quiero', 'necesito', 'busca', 'buscar', 'buscame',
    'lleva', 'llevar', 'cobrane', 'cobrame', 'cobra', 'vende', 'vender',
    'porfa', 'favor', 'por', 'el', 'la', 'los', 'las', 'unos', 'unas', 'de', 'del',
]);

const TRAILING_FILLERS = new Set(['por', 'favor', 'porfa', 'gracias']);

const UNIT_WORDS = new Set([
    'kilo', 'kilos', 'kg', 'gramo', 'gramos', 'g',
    'litro', 'litros', 'l', 'unidad', 'unidades', 'und',
    'paquete', 'paquetes', 'bolsa', 'bolsas', 'botella', 'botellas',
    'lata', 'latas', 'caja', 'cajas', 'bulto', 'bultos', 'carton', 'cartones',
]);

const STOPWORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'para', 'y', 'por', 'favor', 'porfa']);

export function normalizeBase(str) {
    return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9.\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Normalización fonética para español venezolano + singular simple. */
export function phoneticToken(word) {
    let w = normalizeBase(word).replace(/\s+/g, '');
    if (!w) return '';
    // Singularización básica en español (evita recortar palabras muy cortas como "gas", "res", "pan")
    if (w.length > 4 && w.endsWith('es') && !w.endsWith('tes') && !w.endsWith('nes')) {
        w = w.slice(0, -2);
    } else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) {
        w = w.slice(0, -1);
    }
    // Equivalencias fonéticas venezolanas
    w = w
        .replace(/h/g, '')
        .replace(/v/g, 'b')
        .replace(/z/g, 's')
        .replace(/c(?=[ei])/g, 's')
        .replace(/ll/g, 'y')
        .replace(/qu/g, 'k')
        .replace(/c(?=[aou])/g, 'k')
        .replace(/y$/g, 'i');
    return w;
}

/** Distancia de Levenshtein rápida con corte temprano en maxDist. */
function levenshtein(a, b, maxDist = 2) {
    if (a === b) return 0;
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > maxDist) return maxDist + 1;
    let prev = Array.from({ length: bl + 1 }, (_, i) => i);
    for (let i = 1; i <= al; i += 1) {
        const curr = [i];
        let rowMin = i;
        for (let j = 1; j <= bl; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
            curr.push(val);
            if (val < rowMin) rowMin = val;
        }
        if (rowMin > maxDist) return maxDist + 1;
        prev = curr;
    }
    return prev[bl];
}

/**
 * Extrae cantidad hablada y texto limpio del producto desde una frase dictada.
 */
export function parseVoiceCommand(rawText) {
    const clean = normalizeBase(rawText);
    if (!clean) return { qty: 1, hasExplicitQty: false, query: '', raw: '' };

    const tokens = clean.split(' ').filter(Boolean);

    // 1. Quitar muletillas al final ("por favor", "gracias")
    while (tokens.length > 1 && TRAILING_FILLERS.has(tokens[tokens.length - 1])) {
        tokens.pop();
    }

    // 2. Quitar verbos/muletillas al inicio ("dame", "ponme", "agrega", "quiero"...)
    while (tokens.length > 1 && LEADING_FILLERS.has(tokens[0])) {
        tokens.shift();
    }

    // 3. Detectar cantidad al inicio (palabra o número)
    let qty = 1;
    let hasExplicitQty = false;
    if (tokens.length > 1) {
        const first = tokens[0];
        if (SPOKEN_NUMBERS[first] !== undefined) {
            qty = SPOKEN_NUMBERS[first];
            hasExplicitQty = first !== 'un' && first !== 'una' && first !== 'uno';
            tokens.shift();
        } else if (/^\d+(?:\.\d+)?$/.test(first)) {
            const n = Number(first);
            if (Number.isFinite(n) && n > 0 && n <= 999) {
                qty = n;
                hasExplicitQty = true;
                tokens.shift();
            }
        }
    }

    // 4. Si justo después de la cantidad viene una unidad ("kilo de", "paquetes de"), quitarla del query
    if (tokens.length > 1 && UNIT_WORDS.has(tokens[0])) {
        tokens.shift();
    }
    if (tokens.length > 1 && (tokens[0] === 'de' || tokens[0] === 'del')) {
        tokens.shift();
    }

    const query = tokens.join(' ').trim();
    return { qty, hasExplicitQty, query: query || clean, raw: String(rawText || '').trim() };
}

function scoreTokenPair(qTok, pTok) {
    if (!qTok || !pTok) return 0;
    if (qTok === pTok) return 1.0;
    if (pTok.startsWith(qTok) && qTok.length >= 3) return 0.92;
    if (pTok.includes(qTok) && qTok.length >= 4) return 0.85;

    const qPh = phoneticToken(qTok);
    const pPh = phoneticToken(pTok);
    if (qPh && pPh) {
        if (qPh === pPh) return 0.94;
        if (pPh.startsWith(qPh) && qPh.length >= 3) return 0.88;
        if (qPh.length >= 3 && pPh.length >= 3 && levenshtein(qPh, pPh, 1) <= 1) {
            return 0.84;
        }
    }
    return 0;
}

/**
 * Cruza la frase hablada contra el catálogo de productos y decide la mejor acción (Modo A).
 * @returns {{ action: 'add'|'search'|'none', product: object|null, qty: number, query: string, matches: Array }}
 */
export function matchVoiceToProducts(rawText, products = []) {
    const parsed = parseVoiceCommand(rawText);
    if (!parsed.query || !Array.isArray(products) || products.length === 0) {
        return { action: 'none', product: null, qty: parsed.qty, query: parsed.query, matches: [] };
    }

    const queryTokens = parsed.query
        .split(' ')
        .filter((t) => t && !STOPWORDS.has(t));
    const effectiveQueryTokens = queryTokens.length > 0 ? queryTokens : parsed.query.split(' ').filter(Boolean);

    const scored = [];
    for (const product of products) {
        const nameNorm = normalizeBase(product?.name || '');
        if (!nameNorm) continue;

        // Coincidencia exacta de frase completa
        if (nameNorm === parsed.query) {
            scored.push({ product, score: 1.0 });
            continue;
        }

        const prodTokens = nameNorm.split(' ').filter(Boolean);
        let total = 0;
        let matchedCount = 0;
        for (const qt of effectiveQueryTokens) {
            let best = 0;
            for (const pt of prodTokens) {
                const s = scoreTokenPair(qt, pt);
                if (s > best) best = s;
                if (best >= 1) break;
            }
            if (best >= 0.75) matchedCount += 1;
            total += best;
        }

        const coverage = total / effectiveQueryTokens.length;
        // Requiere al menos cobertura razonable y que el 60% de los tokens clave coincidan
        if (coverage >= 0.72 && matchedCount * 5 >= effectiveQueryTokens.length * 3) {
            // Pequeño bono si el nombre contiene la frase limpia completa o es más específico (menos palabras extra)
            const specificityBonus = nameNorm.includes(parsed.query) ? 0.04 : 0;
            const lengthPenalty = Math.min(0.05, Math.max(0, prodTokens.length - effectiveQueryTokens.length) * 0.008);
            scored.push({
                product,
                score: Math.min(1, coverage + specificityBonus - lengthPenalty),
            });
        }
    }

    scored.sort((a, b) => b.score - a.score);
    if (scored.length === 0) {
        return { action: 'none', product: null, qty: parsed.qty, query: parsed.query, matches: [] };
    }

    const top = scored[0];
    const second = scored[1] || null;
    const isClearWinner = !second || (top.score - second.score >= 0.12);

    // Modo A: solo agrega directo si hay alta confianza Y un ganador claro
    if (top.score >= 0.80 && isClearWinner) {
        return {
            action: 'add',
            product: top.product,
            qty: parsed.qty,
            query: parsed.query,
            matches: scored.slice(0, 5).map((m) => m.product),
        };
    }

    // Varias opciones empatadas (ej. "aceite"): filtrar el buscador con el texto limpio
    return {
        action: 'search',
        product: null,
        qty: parsed.qty,
        query: parsed.query,
        matches: scored.slice(0, 8).map((m) => m.product),
    };
}
