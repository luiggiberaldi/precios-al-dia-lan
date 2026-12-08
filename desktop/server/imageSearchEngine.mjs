/**
 * Motor backend unificado de búsqueda y proxy de fotos de productos (Node / Electron LAN):
 *
 *  Capa 1 (0 ms, 100% sin internet): Catálogo local `catalog.json` (1.143 fotos .webp).
 *  Capa 2 (~150 ms, nube curada): Tabla `product_images_catalog` en Supabase vía REST.
 *  Capa 3 (~600 ms, tiendas venezolanas + código de barras + web ligera sin Chromium):
 *         Farmatodo VE, Locatel VE, InstaMarket VE, TuttoFarma VE, OpenFoodFacts,
 *         DuckDuckGo Images y Bing Images.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    normalizeSearchText,
    extractSearchTokens,
    scoreProductCandidate,
    isSafePublicHttpUrl,
    generateSimplifiedQuery,
    extractBarcodeDigits,
    searchProductImagesCore,
    fetchExternalImageSafe,
} from './imageSearchCore.mjs';

export {
    normalizeSearchText,
    extractSearchTokens,
    scoreProductCandidate,
    isSafePublicHttpUrl,
    generateSimplifiedQuery,
    extractBarcodeDigits,
    fetchExternalImageSafe,
};

const catalogCacheByPath = new Map();

function resolveCatalogJsonPath(staticDir) {
    const candidates = [];
    if (staticDir) {
        candidates.push(path.join(staticDir, 'images', 'catalog', 'catalog.json'));
    }
    candidates.push(
        path.resolve(process.cwd(), 'public', 'images', 'catalog', 'catalog.json'),
        path.resolve(process.cwd(), 'dist', 'images', 'catalog', 'catalog.json'),
        path.resolve(process.cwd(), 'desktop', 'dist-web', 'images', 'catalog', 'catalog.json'),
    );
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) return candidate;
        } catch { /* continuar */ }
    }
    return null;
}

export function loadLocalCatalogEntries(staticDir = null) {
    const targetPath = resolveCatalogJsonPath(staticDir);
    if (!targetPath) return [];
    if (catalogCacheByPath.has(targetPath)) {
        return catalogCacheByPath.get(targetPath);
    }
    try {
        const raw = fs.readFileSync(targetPath, 'utf8');
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [];
        catalogCacheByPath.set(targetPath, list);
        return list;
    } catch {
        return [];
    }
}

/**
 * Orquesta todas las capas (catálogo local en disco + nube + tiendas VE + web).
 */
export async function searchProductImagesMultiTier(
    rawQuery,
    {
        staticDir = null,
        localEntries = null,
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
    const catalogList = Array.isArray(localEntries) ? localEntries : loadLocalCatalogEntries(staticDir);
    return searchProductImagesCore(rawQuery, {
        localEntries: catalogList,
        barcode,
        forceWeb,
        supabaseUrl,
        supabaseKey,
        enableWebFallback,
        verifyWebUrls,
        fetchImpl,
        limit,
    });
}
