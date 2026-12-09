/**
 * imageSearchCore.mjs — Motor puro y compartido de búsqueda de fotos de productos.
 *
 * Cero dependencias de Node (`fs`, `path`, `Buffer` opcional): funciona idéntico en:
 *  - Servidor LAN de escritorio (`desktop/server/imageSearchEngine.mjs` / Electron `app.asar`)
 *  - Cloudflare Worker (`worker.js`) para la Web/PWA y Supervisor móvil
 *  - Frontend Vite (`src/utils/productImageMatcher.js`) para respaldo offline en navegador
 */

export const MAX_PROXY_IMAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_WEB_TIMEOUT_MS = 4000;
export const DEFAULT_PROXY_TIMEOUT_MS = 8000;
export const WEB_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export const CUSTOM_PRODUCT_MAPPINGS = {
    TRIFOGON: 'trifogon chupeta',
    'TOM GUAYABANA': 'dulce tom guayabana',
    'TOM PLATANO': 'dulce tom platano',
    'ALISOFT PAPEL': 'papel higienico alisoft',
    EURO: 'papel euro',
    'BAMBOO 4 ROLLO': 'papel bamboo',
    'BAMBOO UNIDA': 'papel bamboo',
    'LA PAMPA': 'margarina pampa',
    'AURORA SOYA': 'aceite aurora soya',
    'DONA TITA VINAGRE': 'vinagre dona tita',
    'CAPRI SALSA': 'salsa capri',
    KETCHUP: 'salsa ketchup',
    'PAZCUM SALSA': 'salsa pazcum',
    'SARDINES OIL': 'sardinas aceite',
    TWISTI: 'twisti',
    'DIABLITO UNDER': 'diablito underwood',
    DIABLITOS: 'diablitos underwood',
    'BLANCA FLOR LEUDANTE': 'harina trigo blanca flor leudante',
    'BLANCA FLOR TODO': 'harina trigo blanca flor todo uso',
    'KONFIT AZUCAR': 'azucar konfit',
    'RONCO CORTA PLUMA 500 GR': 'pasta pluma ronco 500g',
    'MARY PASTA PLUMA 500 GR': 'pasta pluma mary 500g',
    'SAN SIMON LECHE 400GR': 'leche polvo san simon 400g',
    'ARROZ MARY SUPERIOR': 'arroz mary superior',
    'ARROZ MARY PREMIUM': 'arroz mary dorado',
    'DONA BELEN': 'dona belen',
    'PRIMOR PASTA LARGA': 'pasta larga primor',
    'MARY PASTA LARGA PREMIUM 500G': 'pasta larga mary 500g',
    'SAL PROSANCA': 'sal prosanca',
    'CAFE LA PROTECTORA 100GR': 'cafe protectora 100g',
    'CAFE LA PROTECTORA 200GR': 'cafe protectora 200g',
    'ALIVE DETERGENTE POLVO 400GR': 'detergente polvo alive 400g',
    'AVENA 400GR GRAVENCA': 'avena gravenca 400g',
    'JUMBY RIKO': 'jumby',
    'BUEN ARROZ 900GR': 'buen arroz 900g',
    'HARINA BUDARE': 'harina maiz budare',
    'HARINA MARY 900G': 'harina maiz mary 900g',
    'HARINA PAN': 'harina maiz pan',
    'HARINA PAN 1KG': 'harina maiz pan 1kg',
    'HARINA PAN AMARILLA': 'harina maiz amarillo pan',
    'WYNCON BUZZY': 'buzzy',
    'JABON ANITA': 'jabon anita',
    'LA LLAVES JABON': 'jabon las llaves',
    'LAS LLAVES': 'jabon las llaves',
    'BON BON SURTIDO': 'bon bon bum',
    'CARAMELO CAFE': 'caramelo cafe',
    'TOALLAS WANITA': 'toallas sanitarias wanita',
    'PRESTOBALBA DORCO AZUL ROSADA': 'afeitadora dorco',
    PRESTOBALBA: 'afeitadora dorco',
    'GALLETAS MARIA ALIVAL': 'galletas maria alival',
    'MIMLOT JABON': 'jabon mimlot',
    'MAVESA MARGARINA MANTEQUILLA': 'margarina mavesa',
    'MAYONESAMAVESA 500G': 'mayonesa mavesa 500g',
    'MAYONES MAVESA 175G': 'mayonesa mavesa 175g',
    'JUSTY DURAZNO 400L': 'refresco justy durazno',
    'JUSTY MANZANA 400L': 'refresco justy manzana',
    'GLUP COLA 2L': 'refresco glup cola 2l',
    'GLUP SABORES 1L': 'refresco glup 1l',
    'GLUP COLA 400L': 'refresco glup cola',
    'CIGARRO CONSUL PAQ': 'cigarrillos consul',
    'CIGARRO VICEBOY PAQ': 'cigarrillos viceroy',
    'CHEESKING 50G': 'cheeseking',
    'CREMA ALIDENT AZUL': 'crema dental alident',
    'SUAVITETWL 180ML': 'suavizante suavitel',
    'AGUA COLL 1 5L': 'agua mineral coll',
    'AGUA COLL 600M': 'agua mineral coll',
    'GALLETA COCO RANCH': 'galleta coco ranch',
    'GALLETA ANIMALITOS': 'galletas animalitos',
    'GALLETA SODA': 'galleta soda puig',
    'GALLETA CLUB SOCIAL': 'galleta club social',
    'LECHE DOBON 120G': 'leche polvo dobon',
    'PALITO DANIBISK': 'palitos danibisk',
    'FLIPS 120GR CHOCO': 'cereal flips chocolate 120g',
    'FLIPS 120GR DULCE': 'cereal flips dulce de leche 120g',
    'TIP TOP CHOCO': 'galleta tip top',
    'GALLETA INDEPENDENCIA': 'galleta maria independencia',
    'GALLETA DANINBISK': 'galleta danibisk',
    'OREO TUBO': 'galleta oreo',
    'RAQUETY PICANTE': 'raquety picante',
    'CHEESE TRIS 4G': 'cheese tris',
    'CHISKESITOS 45G': 'chiskesitos',
    'TOSTON TOM 80G': 'toston tom',
    'ESPONJA AMARILLA': 'esponja fregar',
    'HUEVOS TIPO A UND': 'huevos carton',
    'MANTEQUILLA NELLY 250G': 'margarina nelly 250g',
    'DESIFENTANTE 1LT': 'desinfectante 1l',
};

const STOPWORDS = new Set([
    'de', 'del', 'la', 'el', 'las', 'los', 'y', 'e', 'o', 'u', 'en', 'con',
    'sin', 'para', 'por', 'al', 'un', 'una', 'unos', 'unas',
    'und', 'unid', 'unida', 'unidad', 'unidades', 'uds',
    'paq', 'paque', 'paquete', 'bulto', 'caja', 'lote', 'sobre', 'bolsa',
    'tipo', 'producto', 'marca',
]);

const RETRY_NOISE_WORDS = new Set([
    'retornable', 'desechable', 'no', 'familiar', 'grande', 'pequeno', 'pequena',
    'mediano', 'mediana', 'mini', 'lata', 'botella', 'pet', 'vidrio', 'display',
    'original', 'tradicional', 'nuevo', 'nueva', 'extra', 'pack', 'combo',
    'envase', 'frasco', 'pote', 'tubo', 'rollo', 'rollos', 'surtido', 'surtida',
]);

const INLINE_TYPOS = {
    mayonesamavesa: 'mayonesa mavesa',
    mayones: 'mayonesa',
    suavitetwl: 'suavitel',
    desifentante: 'desinfectante',
    prestobalba: 'afeitadora',
    daninbisk: 'danibisk',
    cheesking: 'cheeseking',
    champu: 'shampoo',
    shampu: 'shampoo',
};

/**
 * Normaliza texto preservando letras latinas sin tildes (ñ -> n, á -> a),
 * colapsando siglas con puntos (P.A.N. -> pan) y uniendo medidas (1 kg -> 1kg).
 */
export function normalizeSearchText(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
        .replace(/\./g, ' ')
        .replace(/\b(\d+)\s*(kg|kilo|kilos)\b/g, '$1kg')
        .replace(/\b(\d+)\s*(grs?|gramos?)\b/g, '$1g')
        .replace(/\b(\d+)\s*(lts?|litros?)\b/g, '$1l')
        .replace(/\b(\d+)\s*(ml|cc)\b/g, '$1ml')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function toProductSlug(raw) {
    const clean = normalizeSearchText(raw);
    return clean ? clean.replace(/\s+/g, '-') : '';
}

export function extractBarcodeDigits(raw) {
    if (!raw) return '';
    const digits = String(raw).replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 14) return digits;
    return '';
}

function canonicalizeUnitToken(token) {
    if (/^\d+grs?$/.test(token)) return token.replace(/grs?$/, 'g');
    if (/^\d+lts?$/.test(token)) return token.replace(/lts?$/, 'l');
    if (/^\d+cc$/.test(token)) return token.replace(/cc$/, 'ml');
    if (token === '1000g') return '1kg';
    if (token === '1000ml') return '1l';
    return token;
}

function isMeasureToken(token) {
    return /^\d+(?:g|kg|ml|l|oz|w|v)$/.test(token);
}

function stemSpanishPlural(word) {
    if (word.length >= 5 && word.endsWith('es') && !word.endsWith('tes')) {
        return word.slice(0, -2);
    }
    if (word.length >= 4 && word.endsWith('s')) {
        return word.slice(0, -1);
    }
    return word;
}

/**
 * Distancia de Levenshtein con aritmética entera pura (para tolerar 1-2 letras mal escritas).
 */
export function levenshteinDistance(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    if (Math.abs(m - n) > 2) return 3;

    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;

    for (let i = 1; i <= m; i++) {
        curr[0] = i;
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= n; j++) {
            const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
            const del = prev[j] + 1;
            const ins = curr[j - 1] + 1;
            const sub = prev[j - 1] + cost;
            curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
        }
        const tmp = prev;
        prev = curr;
        curr = tmp;
    }
    return prev[n];
}

export function extractSearchTokens(rawQuery) {
    const baseClean = normalizeSearchText(rawQuery);
    if (!baseClean) {
        return { normalized: '', expanded: '', slug: '', coreTokens: [], sizeTokens: [] };
    }

    const upperKey = baseClean.toUpperCase();
    let expanded = CUSTOM_PRODUCT_MAPPINGS[upperKey]
        ? normalizeSearchText(CUSTOM_PRODUCT_MAPPINGS[upperKey])
        : baseClean;

    expanded = expanded
        .split(' ')
        .map((w) => INLINE_TYPOS[w] || w)
        .join(' ');

    const rawTokens = expanded.split(' ').map(canonicalizeUnitToken).filter(Boolean);
    const coreTokens = [];
    const sizeTokens = [];
    const seenCore = new Set();
    const seenSize = new Set();

    for (const tok of rawTokens) {
        if (STOPWORDS.has(tok)) continue;
        if (isMeasureToken(tok)) {
            if (!seenSize.has(tok)) {
                seenSize.add(tok);
                sizeTokens.push(tok);
            }
            continue;
        }
        if (/^\d+$/.test(tok) || tok.length < 2) continue;
        if (!seenCore.has(tok)) {
            seenCore.add(tok);
            coreTokens.push(tok);
        }
    }

    return {
        normalized: baseClean,
        expanded,
        slug: expanded.replace(/\s+/g, '-'),
        coreTokens,
        sizeTokens,
    };
}

/**
 * Genera una consulta simplificada (sin medidas ni palabras de empaque como "retornable" o "bulto")
 * para reintentar automáticamente cuando el nombre exacto de factura no devuelve resultados.
 */
export function generateSimplifiedQuery(rawQuery) {
    const info = typeof rawQuery === 'string' ? extractSearchTokens(rawQuery) : rawQuery;
    if (!info || !Array.isArray(info.coreTokens) || info.coreTokens.length === 0) return '';

    const cleanWords = info.coreTokens.filter((w) => !RETRY_NOISE_WORDS.has(w));
    const chosen = (cleanWords.length > 0 ? cleanWords : info.coreTokens).slice(0, 3);
    const simplified = chosen.join(' ').trim();
    if (!simplified || simplified === info.normalized) return '';
    return simplified;
}

/**
 * Calcula un puntaje entero determinista entre una consulta y un candidato.
 * Con `lenient: true` (usado para tiendas web) no descarta resultados válidos solo porque
 * el título de la tienda omita una palabra descriptiva del nombre de inventario.
 */
export function scoreProductCandidate(queryInfo, candidate, { lenient = false, barcode = '' } = {}) {
    const queryBarcode = extractBarcodeDigits(barcode);
    const candidateBarcode = extractBarcodeDigits(candidate?.barcode || candidate?.ean || '');
    if (queryBarcode && candidateBarcode && queryBarcode === candidateBarcode) {
        return 200;
    }

    const q = typeof queryInfo === 'string' ? extractSearchTokens(queryInfo) : queryInfo;
    if (!q || (q.coreTokens.length === 0 && q.sizeTokens.length === 0)) return 0;

    const titleRaw = candidate?.name || candidate?.title || '';
    const slugRaw = candidate?.slug || candidate?.id || '';
    const tagsRaw = Array.isArray(candidate?.tags) ? candidate.tags.join(' ') : '';

    const candidateNorm = normalizeSearchText(`${titleRaw} ${slugRaw.replace(/-/g, ' ')} ${tagsRaw}`);
    if (!candidateNorm) return 0;

    const candidateSlug = toProductSlug(slugRaw || titleRaw);
    const rawWords = candidateNorm.split(' ').map(canonicalizeUnitToken).filter(Boolean);
    const wordSet = new Set(rawWords);
    const stemSet = new Set(rawWords.map(stemSpanishPlural));

    let score = 0;
    let matchedCore = 0;

    if (q.slug && candidateSlug === q.slug) {
        score += 120;
    }

    const titleWords = normalizeSearchText(titleRaw).split(' ').filter(Boolean);
    const firstWord = titleWords[0] || '';
    const firstQueryToken = q.coreTokens[0] || '';
    let matchedPrimaryType = false;

    for (let idx = 0; idx < q.coreTokens.length; idx += 1) {
        const token = q.coreTokens[idx];
        const tokenStem = stemSpanishPlural(token);
        const isPrimary = idx === 0;

        if (wordSet.has(token) || (token.length >= 4 && stemSet.has(tokenStem))) {
            matchedCore += 1;
            score += isPrimary ? 44 : 34;
            if (isPrimary) matchedPrimaryType = true;
            if (firstWord === token || stemSpanishPlural(firstWord) === tokenStem) {
                score += isPrimary ? 16 : 8;
            }
            continue;
        }

        // Palabras cortas (<= 3 chars: "pan", "sal", "ron", "sol", "7up") exigen palabra exacta
        if (token.length <= 3) {
            continue;
        }

        const partialHit = rawWords.some(
            (cw) => cw.length >= 4 && (cw.startsWith(token) || token.startsWith(cw)),
        );
        if (partialHit) {
            matchedCore += 1;
            score += isPrimary ? 24 : 18;
            if (isPrimary) matchedPrimaryType = true;
            continue;
        }

        // Tolerancia suave a errores de tipeo en palabras >= 5 letras
        if (token.length >= 5) {
            const maxDist = token.length >= 8 ? 2 : 1;
            const fuzzyHit = rawWords.some(
                (cw) => cw.length >= 4 && levenshteinDistance(token, cw) <= maxDist,
            );
            if (fuzzyHit) {
                matchedCore += 1;
                score += isPrimary ? 20 : 14;
                if (isPrimary) matchedPrimaryType = true;
            }
        }
    }

    if (q.coreTokens.length > 0 && matchedCore === 0) {
        return 0;
    }

    // Si la consulta empieza por un tipo de producto (ej. "Sal Del Mar", "Azucar Cristal")
    // y el candidato NO contiene esa primera palabra, penalizar fuerte para que "Harina Dulce Mar"
    // nunca aparezca por encima de una Sal real.
    if (firstQueryToken && !matchedPrimaryType) {
        score = score > 22 ? score - 22 : 1;
    }

    if (q.coreTokens.length >= 2 && matchedCore === q.coreTokens.length) {
        score += 48;
    } else if (!lenient && q.coreTokens.length >= 3 && matchedCore * 2 < q.coreTokens.length) {
        return 0;
    }

    for (const sz of q.sizeTokens) {
        if (wordSet.has(sz)) {
            score += 18;
        }
    }

    return score;
}

export function rankImageCandidates(rawQuery, items, { limit = 6, minScore = 24, lenient = false, barcode = '' } = {}) {
    const queryInfo = extractSearchTokens(rawQuery);
    if (!queryInfo.normalized || !Array.isArray(items) || items.length === 0) return [];

    const scored = [];
    for (const item of items) {
        const imageUrl = item?.image_url || item?.image_path || item?.dataUri || item?.url || '';
        if (!imageUrl || typeof imageUrl !== 'string') continue;
        const score = scoreProductCandidate(queryInfo, item, { lenient, barcode });
        if (score >= minScore) {
            scored.push({
                title: item.name || item.title || 'Producto',
                slug: item.slug || item.id || toProductSlug(item.name || item.title || ''),
                imageUrl,
                source: item.source || 'local',
                provider: item.provider || undefined,
                score,
                hasFullCoreMatch:
                    queryInfo.coreTokens.length > 0
                    && score >= queryInfo.coreTokens.length * 30 + (queryInfo.coreTokens.length >= 2 ? 40 : 0),
            });
        }
    }

    scored.sort((a, b) => b.score - a.score || a.title.length - b.title.length);

    const unique = [];
    const seenKeys = new Set();
    for (const entry of scored) {
        const dedupKey = entry.slug || entry.imageUrl;
        if (seenKeys.has(dedupKey) || seenKeys.has(entry.imageUrl)) continue;
        seenKeys.add(dedupKey);
        seenKeys.add(entry.imageUrl);
        unique.push(entry);
        if (unique.length >= limit) break;
    }

    return unique;
}

/**
 * Valida que una URL externa sea pública (HTTP/HTTPS) y bloquea direcciones privadas/locales (anti-SSRF).
 */
export function isSafePublicHttpUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    let parsed;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
        host === 'localhost'
        || host === '0.0.0.0'
        || host === '::1'
        || host.startsWith('fe80:')
        || host.startsWith('fc')
        || host.startsWith('fd')
        || host.endsWith('.local')
        || host.endsWith('.internal')
        || host.endsWith('.localhost')
    ) {
        return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
        const a = Number(ipv4[1]);
        const b = Number(ipv4[2]);
        if (a === 10 || a === 127 || a === 0) return false;
        if (a === 169 && b === 254) return false;
        if (a === 192 && b === 168) return false;
        if (a === 172 && b >= 16 && b <= 31) return false;
        if (a === 100 && b >= 64 && b <= 127) return false;
    }
    return true;
}

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

async function fetchJsonWithTimeout(
    url,
    { method = 'GET', headers = {}, body = undefined, timeoutMs = DEFAULT_WEB_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {},
) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(url, {
            method,
            headers: { 'User-Agent': WEB_USER_AGENT, Accept: 'application/json', ...headers },
            body,
            signal: controller.signal,
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchTextWithTimeout(
    url,
    { headers = {}, timeoutMs = DEFAULT_WEB_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {},
) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(url, {
            method: 'GET',
            headers: {
                'User-Agent': WEB_USER_AGENT,
                'Accept-Language': 'es-VE,es;q=0.9,en;q=0.7',
                ...headers,
            },
            signal: controller.signal,
        });
        if (!res.ok) return null;
        return await res.text();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// ─── Proveedores Web Venezolanos y Abiertos (sin Puppeteer) ──────────────────

/**
 * Farmatodo Venezuela (Algolia Search REST API — fotos de estudio + código de barras).
 */
export async function searchFarmatodoVe(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return [];
    const data = await fetchJsonWithTimeout('https://api-search.farmatodo.com/1/indexes/*/queries', {
        method: 'POST',
        headers: {
            'x-algolia-application-id': 'VCOJEYD2PO',
            'x-algolia-api-key': '869a91e98550dd668b8b1dc04bca9011',
            'x-country': 'VE',
            'content-type': 'application/json',
        },
        body: JSON.stringify({
            requests: [{ query: q, indexName: 'products-venezuela', params: 'hitsPerPage=8' }],
        }),
        fetchImpl,
        timeoutMs,
    });
    const hits = data?.results?.[0]?.hits;
    if (!Array.isArray(hits)) return [];
    const out = [];
    for (const h of hits) {
        const img = h?.mediaImageUrl || (Array.isArray(h?.listUrlImages) ? h.listUrlImages[0] : '');
        const title = String(h?.mediaDescription || h?.brand || '').trim();
        if (img && title && !img.includes('placeholder') && isSafePublicHttpUrl(img)) {
            out.push({
                name: title,
                image_url: img,
                barcode: h?.barcode ? String(h.barcode) : '',
                source: 'web',
                provider: 'Farmatodo',
            });
        }
    }
    return out;
}

/**
 * Locatel Venezuela (VTEX Catalog REST API — fotos limpias 800x800 + EAN).
 */
export async function searchLocatelVe(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return [];
    const url = `https://www.locatel.com.ve/api/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}`;
    const items = await fetchJsonWithTimeout(url, { fetchImpl, timeoutMs });
    if (!Array.isArray(items)) return [];
    const out = [];
    for (const item of items.slice(0, 8)) {
        const rawImg = item?.items?.[0]?.images?.[0]?.imageUrl || '';
        const img = rawImg ? rawImg.replace(/-\d+-\d+/g, '-600-600') : '';
        const title = String(item?.productName || item?.brand || '').trim();
        if (img && title && isSafePublicHttpUrl(img)) {
            out.push({
                name: title,
                image_url: img,
                barcode: item?.items?.[0]?.ean ? String(item.items[0].ean) : '',
                source: 'web',
                provider: 'Locatel',
            });
        }
    }
    return out;
}

/**
 * InstaMarket Venezuela (WooCommerce Store API JSON).
 */
export async function searchInstaMarketVe(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const q = encodeURIComponent(String(rawQuery || '').trim());
    if (!q) return [];
    const url = `https://instamarketca.com/wp-json/wc/store/v1/products?search=${q}&per_page=8`;
    const items = await fetchJsonWithTimeout(url, { fetchImpl, timeoutMs });
    if (!Array.isArray(items)) return [];
    const out = [];
    for (const item of items) {
        const img = item?.images?.[0]?.src || item?.images?.[0]?.thumbnail;
        if (img && isSafePublicHttpUrl(img)) {
            out.push({
                name: decodeHtmlEntities(item.name || '').trim(),
                slug: item.slug || '',
                image_url: img,
                source: 'web',
                provider: 'InstaMarket',
            });
        }
    }
    return out;
}

/**
 * TuttoFarma Venezuela (Shopify Suggest JSON API).
 */
export async function searchTuttoFarmaVe(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const q = encodeURIComponent(String(rawQuery || '').trim());
    if (!q) return [];
    const url = `https://tuttofarmave.com/search/suggest.json?q=${q}&resources[type]=product&resources[limit]=6`;
    const data = await fetchJsonWithTimeout(url, { fetchImpl, timeoutMs });
    const products = data?.resources?.results?.products;
    if (!Array.isArray(products)) return [];
    const out = [];
    for (const p of products) {
        let img = p?.image || p?.featured_image?.url || '';
        if (img.startsWith('//')) img = `https:${img}`;
        const title = String(p?.title || '').trim();
        if (img && title && isSafePublicHttpUrl(img)) {
            out.push({
                name: title,
                image_url: img,
                source: 'web',
                provider: 'TuttoFarma',
            });
        }
    }
    return out;
}

/**
 * OpenFoodFacts búsqueda directa por código de barras EAN/UPC.
 */
export async function searchOpenFoodFactsByBarcode(barcode, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const cleanCode = extractBarcodeDigits(barcode);
    if (!cleanCode) return [];
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json?fields=product_name,product_name_es,brands,quantity,image_front_url,image_url`;
    const data = await fetchJsonWithTimeout(url, {
        headers: { 'User-Agent': 'PreciosAlDiaPOS/2.3 (pos@preciosaldia.app)' },
        fetchImpl,
        timeoutMs,
    });
    if (data?.status !== 1 || !data?.product) return [];
    const prod = data.product;
    const img = prod.image_front_url || prod.image_url;
    if (!img || !isSafePublicHttpUrl(img)) return [];
    const baseName = prod.product_name_es || prod.product_name || cleanCode;
    const brand = prod.brands ? String(prod.brands).split(',')[0].trim() : '';
    const qty = prod.quantity ? String(prod.quantity).trim() : '';
    const fullTitle = [baseName, brand && !baseName.toLowerCase().includes(brand.toLowerCase()) ? brand : '', qty]
        .filter(Boolean)
        .join(' ')
        .trim();
    return [{
        name: fullTitle || cleanCode,
        image_url: img,
        barcode: cleanCode,
        source: 'web',
        provider: 'OpenFoodFacts',
    }];
}

/**
 * OpenFoodFacts búsqueda por texto.
 */
export async function searchOpenFoodFacts(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const q = encodeURIComponent(String(rawQuery || '').trim());
    if (!q) return [];
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=8&fields=product_name,product_name_es,brands,quantity,image_front_url,image_url`;
    const data = await fetchJsonWithTimeout(url, {
        headers: { 'User-Agent': 'PreciosAlDiaPOS/2.3 (pos@preciosaldia.app)' },
        fetchImpl,
        timeoutMs,
    });
    if (!Array.isArray(data?.products)) return [];
    const out = [];
    for (const prod of data.products) {
        // Preferir solo foto frontal (evita fotos borrosas de la parte trasera / tabla nutricional)
        const img = prod?.image_front_url;
        const baseName = prod?.product_name_es || prod?.product_name || '';
        const brand = prod?.brands ? String(prod.brands).split(',')[0].trim() : '';
        const qty = prod?.quantity ? String(prod.quantity).trim() : '';
        const fullTitle = [baseName, brand && !baseName.toLowerCase().includes(brand.toLowerCase()) ? brand : '', qty]
            .filter(Boolean)
            .join(' ')
            .trim();
        if (img && fullTitle && isSafePublicHttpUrl(img)) {
            out.push({
                name: fullTitle,
                image_url: img,
                source: 'web',
                provider: 'OpenFoodFacts',
            });
        }
    }
    return out;
}

/**
 * DuckDuckGo Images directo (token vqd + i.js JSON).
 */
export async function searchDuckDuckGoImages(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const clean = String(rawQuery || '').trim();
    if (!clean) return [];
    const html = await fetchTextWithTimeout(
        `https://duckduckgo.com/?q=${encodeURIComponent(clean)}&iax=images&ia=images`,
        { fetchImpl, timeoutMs },
    );
    if (!html) return [];
    const m = html.match(/vqd=([0-9-_]+)/) || html.match(/vqd="([^"]+)"/) || html.match(/vqd:\s*"([^"]+)"/);
    if (!m) return [];

    const data = await fetchJsonWithTimeout(
        `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(clean)}&vqd=${encodeURIComponent(m[1])}&f=,,,`,
        { headers: { Referer: 'https://duckduckgo.com/' }, fetchImpl, timeoutMs },
    );
    const results = data?.results;
    if (!Array.isArray(results)) return [];
    const out = [];
    for (const item of results.slice(0, 10)) {
        const img = item?.image;
        const thumb = item?.thumbnail && isSafePublicHttpUrl(item.thumbnail) ? item.thumbnail : null;
        const title = String(item?.title || clean).trim();
        if (img && isSafePublicHttpUrl(img) && !/\.(svg|gif)(\?|$)/i.test(img)) {
            out.push({
                name: title,
                image_url: img,
                thumb_url: thumb,
                source: 'web',
                provider: 'Web',
            });
        }
    }
    return out;
}

/**
 * Bing Images HTML ligero.
 */
export async function searchBingImagesLight(rawQuery, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_WEB_TIMEOUT_MS } = {}) {
    const clean = String(rawQuery || '').trim();
    if (!clean) return [];
    const qText = clean.split(/\s+/).length >= 2 ? clean : `${clean} producto`;
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(qText)}&form=HDRSC2`;
    const html = await fetchTextWithTimeout(url, { fetchImpl, timeoutMs });
    if (!html) return [];

    const out = [];
    const attrRegex = /\bm="([^"]{20,2500})"/g;
    let match;
    while ((match = attrRegex.exec(html)) !== null && out.length < 14) {
        try {
            const decoded = decodeHtmlEntities(match[1]);
            const meta = JSON.parse(decoded);
            const imgUrl = meta?.murl || meta?.turl;
            const thumbUrl = meta?.turl && isSafePublicHttpUrl(meta.turl) ? meta.turl : null;
            const title = String(meta?.t || meta?.desc || '').replace(/[\ue000-\uf8ff]/g, '').trim();
            if (imgUrl && title && isSafePublicHttpUrl(imgUrl) && !/\.(svg|gif)(\?|$)/i.test(imgUrl)) {
                out.push({
                    name: title,
                    image_url: imgUrl,
                    thumb_url: thumbUrl,
                    source: 'web',
                    provider: 'Web',
                });
            }
        } catch { /* atributo no JSON */ }
    }
    return out;
}

/**
 * Consulta la tabla curada `product_images_catalog` en Supabase vía REST.
 */
export async function searchSupabaseCatalog(
    queryInfo,
    { supabaseUrl, supabaseKey, fetchImpl = globalThis.fetch, timeoutMs = 2800 } = {},
) {
    if (!supabaseUrl || !supabaseKey) return [];
    const base = String(supabaseUrl).replace(/\/+$/, '');
    const headers = {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
    };

    const results = [];
    if (queryInfo.slug) {
        const exactUrl = `${base}/rest/v1/product_images_catalog?select=id,name,image_url,tags&id=eq.${encodeURIComponent(queryInfo.slug)}&limit=1`;
        const exactRows = await fetchJsonWithTimeout(exactUrl, { headers, timeoutMs, fetchImpl });
        if (Array.isArray(exactRows)) {
            for (const r of exactRows) {
                if (r?.image_url) results.push({ ...r, source: 'cloud' });
            }
        }
    }

    const tagWords = queryInfo.coreTokens.filter((w) => w.length >= 3);
    if (tagWords.length > 0) {
        const pgArray = `{${tagWords.map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean).join(',')}}`;
        const overlapUrl = `${base}/rest/v1/product_images_catalog?select=id,name,image_url,tags&tags=ov.${encodeURIComponent(pgArray)}&limit=25`;
        const rows = await fetchJsonWithTimeout(overlapUrl, { headers, timeoutMs, fetchImpl });
        if (Array.isArray(rows)) {
            for (const r of rows) {
                if (r?.image_url) results.push({ ...r, source: 'cloud' });
            }
        }
    }

    return results;
}

const verifiedUrlCache = new Map();
const VERIFIED_URL_TTL_MS = 15 * 60 * 1000;

async function isReachableImageUrl(targetUrl, { fetchImpl = globalThis.fetch, timeoutMs = 2200 } = {}) {
    if (!isSafePublicHttpUrl(targetUrl)) return false;
    const now = Date.now();
    const cached = verifiedUrlCache.get(targetUrl);
    if (cached && now - cached.ts < VERIFIED_URL_TTL_MS) {
        return cached.ok;
    }

    const probeOnce = async (method, extraHeaders = {}) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetchImpl(targetUrl.trim(), {
                method,
                redirect: 'follow',
                headers: {
                    'User-Agent': WEB_USER_AGENT,
                    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                    ...extraHeaders,
                },
                signal: controller.signal,
            });
            try { await res.body?.cancel?.(); } catch { /* noop */ }
            if (!res.ok) return { ok: false, status: res.status };
            if (res.url && !isSafePublicHttpUrl(res.url)) return { ok: false, status: 403 };
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (ct && (!ct.startsWith('image/') || ct.includes('svg'))) {
                return { ok: false, status: 415 };
            }
            const lenHeader = res.headers.get('content-length');
            if (lenHeader !== null && Number(lenHeader) === 0) {
                return { ok: false, status: 204 };
            }
            return { ok: true, status: res.status };
        } catch {
            return { ok: false, status: 0 };
        } finally {
            clearTimeout(timer);
        }
    };

    let result = await probeOnce('HEAD');
    if (!result.ok && (result.status === 405 || result.status === 403 || result.status === 501 || result.status === 400)) {
        let originReferer = {};
        try {
            originReferer = { Referer: `${new URL(targetUrl).origin}/` };
        } catch { /* noop */ }
        result = await probeOnce('GET', { Range: 'bytes=0-63', ...originReferer });
    }

    verifiedUrlCache.set(targetUrl, { ok: result.ok, ts: now });
    return result.ok;
}

async function resolveWorkingCandidate(candidate, { fetchImpl = globalThis.fetch } = {}) {
    if (!candidate || candidate.source !== 'web') return candidate;
    if (await isReachableImageUrl(candidate.dataUri, { fetchImpl })) {
        return candidate;
    }
    if (candidate.thumbUrl && candidate.thumbUrl !== candidate.dataUri) {
        if (await isReachableImageUrl(candidate.thumbUrl, { fetchImpl })) {
            return { ...candidate, dataUri: candidate.thumbUrl };
        }
    }
    return null;
}

/**
 * Orquesta las capas: Local (0 ms) → Nube Curada → Tiendas Venezolanas (+ código de barras +
 * reintento simplificado) → Respaldo Web (DuckDuckGo + Bing).
 *
 * Con `forceWeb: true` (botón «Buscar más en internet») siempre consulta tiendas venezolanas y web
 * aunque ya existan coincidencias locales.
 */
export async function searchProductImagesCore(
    rawQuery,
    {
        localEntries = [],
        barcode = '',
        forceWeb = false,
        supabaseUrl = '',
        supabaseKey = '',
        enableWebFallback = true,
        verifyWebUrls = true,
        fetchImpl = globalThis.fetch,
        limit = 8,
    } = {},
) {
    const trimmed = String(rawQuery || '').trim();
    const cleanBarcode = extractBarcodeDigits(barcode);
    if (trimmed.length < 2 && !cleanBarcode) return [];

    const queryInfo = extractSearchTokens(trimmed || cleanBarcode);
    if (!queryInfo.normalized && !cleanBarcode) return [];

    const fullCoreScoreThreshold =
        queryInfo.coreTokens.length > 0
            ? queryInfo.coreTokens.length * 30 + (queryInfo.coreTokens.length >= 2 ? 40 : 0)
            : 30;

    const pool = [];

    // 1. Capa Local (instantánea, sin internet) — se salta si forceWeb pide solo internet
    if (!forceWeb && Array.isArray(localEntries) && localEntries.length > 0) {
        for (const entry of localEntries) {
            const imgPath = entry?.image_path || entry?.image_url;
            if (!imgPath) continue;
            const score = scoreProductCandidate(queryInfo, entry, { barcode: cleanBarcode });
            if (score >= 28) {
                pool.push({
                    title: entry.name || 'Producto',
                    slug: entry.slug || '',
                    dataUri: imgPath,
                    source: 'local',
                    score: score + 8,
                });
            }
        }
    }

    pool.sort((a, b) => b.score - a.score);
    const strongLocalCount = pool.filter((x) => x.score >= fullCoreScoreThreshold).length;

    // 2. Capa Nube Curada (si faltan opciones fuertes y hay Supabase configurado)
    if ((forceWeb || strongLocalCount < 3) && supabaseUrl && supabaseKey && typeof fetchImpl === 'function') {
        const cloudRows = await searchSupabaseCatalog(queryInfo, { supabaseUrl, supabaseKey, fetchImpl });
        for (const row of cloudRows) {
            const score = scoreProductCandidate(queryInfo, row, { barcode: cleanBarcode });
            if (score >= 24) {
                pool.push({
                    title: row.name || 'Producto',
                    slug: row.id || '',
                    dataUri: row.image_url,
                    source: 'cloud',
                    score,
                });
            }
        }
    }

    pool.sort((a, b) => b.score - a.score);
    const strongCuratedCount = pool.filter((x) => x.score >= fullCoreScoreThreshold).length;

    // 3. Capa Tiendas Venezolanas + Código de Barras + Web Abierta
    if (enableWebFallback && (forceWeb || strongCuratedCount < 2 || Boolean(cleanBarcode)) && typeof fetchImpl === 'function') {
        const storeTasks = [];
        if (cleanBarcode) {
            storeTasks.push(
                searchOpenFoodFactsByBarcode(cleanBarcode, { fetchImpl }),
                searchFarmatodoVe(cleanBarcode, { fetchImpl }),
                searchLocatelVe(cleanBarcode, { fetchImpl }),
            );
        }
        if (trimmed.length >= 2) {
            storeTasks.push(
                searchFarmatodoVe(trimmed, { fetchImpl }),
                searchInstaMarketVe(trimmed, { fetchImpl }),
                searchLocatelVe(trimmed, { fetchImpl }),
                searchTuttoFarmaVe(trimmed, { fetchImpl }),
                searchOpenFoodFacts(trimmed, { fetchImpl }),
            );
        }

        const providerQualityBonus = (provider) => {
            if (provider === 'Farmatodo' || provider === 'InstaMarket') return 10;
            if (provider === 'Locatel') return 8;
            if (provider === 'TuttoFarma') return 6;
            if (provider === 'OpenFoodFacts') return -10;
            return -6;
        };

        const pushWebItems = (settledList, { minScore = 24, bonus = 0 } = {}) => {
            let added = 0;
            for (const res of settledList) {
                if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
                for (const webItem of res.value) {
                    const score = scoreProductCandidate(queryInfo, webItem, {
                        lenient: true,
                        barcode: cleanBarcode,
                    });
                    if (score >= minScore) {
                        pool.push({
                            title: webItem.name || trimmed || cleanBarcode,
                            slug: webItem.slug || '',
                            dataUri: webItem.image_url,
                            thumbUrl: webItem.thumb_url || null,
                            source: 'web',
                            provider: webItem.provider || 'Web',
                            score: score + bonus + providerQualityBonus(webItem.provider),
                        });
                        added += 1;
                    }
                }
            }
            return added;
        };

        const storeSettled = await Promise.allSettled(storeTasks);
        const storeHits = pushWebItems(storeSettled, { minScore: 24, bonus: 0 });

        // Reintento simplificado automático si el nombre completo no trajo suficientes opciones
        const simplified = generateSimplifiedQuery(queryInfo);
        if (storeHits < 3 && simplified) {
            const retrySettled = await Promise.allSettled([
                searchFarmatodoVe(simplified, { fetchImpl }),
                searchInstaMarketVe(simplified, { fetchImpl }),
                searchLocatelVe(simplified, { fetchImpl }),
            ]);
            pushWebItems(retrySettled, { minScore: 18, bonus: 2 });
        }

        // Respaldo web abierto (DuckDuckGo + Bing) si las tiendas venezolanas no cubrieron el artículo
        const webPoolCount = pool.filter((x) => x.source === 'web').length;
        if (webPoolCount < 4 && trimmed.length >= 2) {
            const searchTerm = simplified || trimmed;
            const openSettled = await Promise.allSettled([
                searchDuckDuckGoImages(searchTerm, { fetchImpl }),
                searchBingImagesLight(searchTerm, { fetchImpl }),
            ]);
            pushWebItems(openSettled, { minScore: 18, bonus: -4 });
        }
    }

    pool.sort((a, b) => b.score - a.score || a.title.length - b.title.length);

    const preCandidates = [];
    const seenUrls = new Set();
    const seenSlugs = new Set();
    const probeCap = Math.max(limit * 2 + 4, 18);
    for (const candidate of pool) {
        const urlKey = candidate.dataUri;
        const slugKey = candidate.slug || normalizeSearchText(candidate.title).replace(/\s+/g, '-');
        if (seenUrls.has(urlKey)) continue;
        if (slugKey && candidate.source !== 'web' && seenSlugs.has(slugKey)) continue;
        seenUrls.add(urlKey);
        if (slugKey) seenSlugs.add(slugKey);
        preCandidates.push({
            title: candidate.title,
            dataUri: candidate.dataUri,
            thumbUrl: candidate.thumbUrl || null,
            source: candidate.source,
            provider: candidate.provider || undefined,
        });
        if (preCandidates.length >= probeCap) break;
    }

    const checked = verifyWebUrls && typeof fetchImpl === 'function'
        ? (await Promise.all(preCandidates.map((c) => resolveWorkingCandidate(c, { fetchImpl })))).filter(Boolean)
        : preCandidates;

    const unique = [];
    const finalSeenUrls = new Set();
    for (const item of checked) {
        if (!item?.dataUri || finalSeenUrls.has(item.dataUri)) continue;
        finalSeenUrls.add(item.dataUri);
        unique.push({
            title: item.title,
            dataUri: item.dataUri,
            source: item.source,
            provider: item.provider || undefined,
        });
        if (unique.length >= limit) break;
    }

    return unique;
}

function uint8ToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes).toString('base64');
    }
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...sub);
    }
    return btoa(binary);
}

/**
 * Descarga de forma segura una imagen pública externa validando protocolo, IP pública,
 * tipo MIME (`image/*`) y tamaño máximo (`4 MB`). Funciona en Node, Electron y Cloudflare Workers.
 */
export async function fetchExternalImageSafe(
    targetUrl,
    { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_PROXY_TIMEOUT_MS, maxBytes = MAX_PROXY_IMAGE_BYTES } = {},
) {
    if (!isSafePublicHttpUrl(targetUrl)) {
        const err = new Error('URL de imagen no permitida o privada.');
        err.status = 400;
        throw err;
    }

    let originReferer = '';
    try {
        originReferer = `${new URL(targetUrl.trim()).origin}/`;
    } catch { /* noop */ }

    const MAX_REDIRECTS = 3;
    const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const doFetch = async (extraHeaders = {}) => {
            let currentUrl = targetUrl.trim();
            for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
                const response = await fetchImpl(currentUrl, {
                    method: 'GET',
                    redirect: 'manual',
                    headers: {
                        'User-Agent': WEB_USER_AGENT,
                        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                        ...extraHeaders,
                    },
                    signal: controller.signal,
                });

                if (REDIRECT_STATUSES.has(response.status)) {
                    const location = response.headers?.get?.('location');
                    if (!location) {
                        const err = new Error('Redirección inválida al descargar la imagen.');
                        err.status = 502;
                        throw err;
                    }
                    if (hop >= MAX_REDIRECTS) {
                        const err = new Error('Demasiadas redirecciones al descargar la imagen.');
                        err.status = 502;
                        throw err;
                    }
                    let nextUrl = '';
                    try {
                        nextUrl = new URL(location, currentUrl).toString();
                    } catch {
                        const err = new Error('URL de redirección inválida.');
                        err.status = 400;
                        throw err;
                    }
                    if (!isSafePublicHttpUrl(nextUrl)) {
                        const err = new Error('Redirección hacia dirección privada bloqueada.');
                        err.status = 403;
                        throw err;
                    }
                    currentUrl = nextUrl;
                    continue;
                }

                return response;
            }
            const err = new Error('Demasiadas redirecciones al descargar la imagen.');
            err.status = 502;
            throw err;
        };

        let res = await doFetch();
        if (!res.ok && (res.status === 403 || res.status === 406) && originReferer) {
            res = await doFetch({ Referer: originReferer });
        }

        if (!res.ok) {
            const err = new Error(`El servidor de la imagen respondió HTTP ${res.status}`);
            err.status = res.status >= 400 && res.status < 600 ? res.status : 502;
            throw err;
        }

        if (res.url && !isSafePublicHttpUrl(res.url)) {
            const err = new Error('Redirección hacia dirección privada bloqueada.');
            err.status = 403;
            throw err;
        }

        const rawContentType = (res.headers.get('content-type') || '').toLowerCase();
        const contentType = rawContentType.split(';')[0].trim() || 'image/jpeg';
        if (!contentType.startsWith('image/') || contentType.includes('svg')) {
            const err = new Error('El enlace no apunta a una foto válida (JPG, PNG o WebP).');
            err.status = 415;
            throw err;
        }

        const arrayBuf = await res.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        if (!bytes.length || bytes.length > maxBytes) {
            const err = new Error('La imagen supera el tamaño máximo permitido (4 MB).');
            err.status = 413;
            throw err;
        }

        const buffer = typeof Buffer !== 'undefined' ? Buffer.from(bytes) : bytes;

        return {
            bytes,
            buffer,
            contentType,
            dataUri: `data:${contentType};base64,${uint8ToBase64(bytes)}`,
        };
    } catch (err) {
        if (err?.name === 'AbortError') {
            const timeoutErr = new Error('Tiempo de espera agotado al descargar la imagen.');
            timeoutErr.status = 504;
            throw timeoutErr;
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}
