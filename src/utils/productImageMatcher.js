/**
 * productImageMatcher.js — Re-exporta el motor único de normalización, sinónimos
 * venezolanos, tolerancia a errores de tipeo y puntuación de relevancia desde
 * `desktop/server/imageSearchCore.mjs` (fuente única de verdad para Cliente, LAN y Worker).
 */
export {
    CUSTOM_PRODUCT_MAPPINGS,
    normalizeSearchText,
    toProductSlug,
    extractBarcodeDigits,
    levenshteinDistance,
    extractSearchTokens,
    generateSimplifiedQuery,
    scoreProductCandidate,
    rankImageCandidates,
    isSafePublicHttpUrl,
} from '../../desktop/server/imageSearchCore.mjs';
