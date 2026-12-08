import { searchProductImages, resolveCatalogAssetUrl } from './productImageSearchService';

const DEFAULT_MAX_WIDTH = 1400;
const DEFAULT_QUALITY = 0.82;

/**
 * Achica y limpia la foto de una factura en el navegador antes de subirla a la IA,
 * para gastar pocos datos en Venezuela y no superar los límites de tamaño de Groq.
 */
export function compressInvoiceImageFile(file, { maxWidth = DEFAULT_MAX_WIDTH, quality = DEFAULT_QUALITY } = {}) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error('No se seleccionó ninguna imagen.'));
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('El archivo no parece ser una imagen válida (JPG, PNG o WEBP).'));
            img.onload = () => {
                try {
                    let targetW = img.naturalWidth || img.width;
                    let targetH = img.naturalHeight || img.height;
                    if (targetW > maxWidth) {
                        const scale = maxWidth / targetW;
                        targetW = maxWidth;
                        targetH = Math.max(1, Math.trunc(targetH * scale));
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        resolve(String(reader.result || ''));
                        return;
                    }
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, targetW, targetH);
                    ctx.drawImage(img, 0, 0, targetW, targetH);
                    const dataUri = canvas.toDataURL('image/jpeg', quality);
                    resolve(dataUri);
                } catch {
                    resolve(String(reader.result || ''));
                }
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

const DEFAULT_INVOICE_API_ORIGIN = 'https://preciosaldiaoficial.vercel.app';

function resolveParseInvoiceEndpoint() {
    const custom = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_INVOICE_API_URL)
        ? String(import.meta.env.VITE_INVOICE_API_URL).trim().replace(/\/+$/, '')
        : '';
    if (custom) return `${custom}/api/parse-invoice`;
    // Puente en Vercel (Virginia, EE. UU.) para evitar el bloqueo geográfico de Groq
    // desde IPs de Venezuela y Cloudflare edge, funcionando igual en .exe, LAN y Supervisor.
    return `${DEFAULT_INVOICE_API_ORIGIN}/api/parse-invoice`;
}

/**
 * Envía la foto comprimida de una factura al servidor puente (`/api/parse-invoice`)
 * para que Groq Vision (Llama 4 Scout) devuelva los artículos listos para revisar.
 */
export async function parseInvoicePhoto(imageDataUri, { signal } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Necesitas internet para leer la foto con IA. Mientras tanto puedes usar la pestaña Excel sin internet.');
    }

    const endpoint = resolveParseInvoiceEndpoint();
    let res;
    try {
        res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageDataUri }),
            signal,
        });
    } catch (err) {
        if (err?.name === 'AbortError') throw err;
        throw new Error('No se pudo conectar con el lector de facturas. Revisa tu conexión a internet o usa la pestaña Excel.');
    }

    const data = await res.json().catch(() => null);
    if (!res.ok) {
        throw new Error(data?.error || `No se pudo leer la factura (código ${res.status}).`);
    }
    if (!data?.invoice) {
        throw new Error('La IA no devolvió datos legibles de la factura.');
    }
    return data.invoice;
}

function cleanInvoiceNameForPhoto(name) {
    return String(name || '')
        .replace(/\b([a-z])\.([a-z])\.([a-z])\.?/gi, '$1$2$3')
        .replace(/\b([a-z])\.([a-z])\.?/gi, '$1$2')
        .replace(/\(\s*e\s*\)/gi, ' ')
        .replace(/\b(bulto|bultos|caja|cajas|pack|packs|paquete|paquetes|display|fardo|saco)\b/gi, ' ')
        .replace(/\bx\s*\d+\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Busca fotos locales (en 0 segundos, sin internet) en el catálogo venezolano
 * para los artículos nuevos que todavía no tienen foto.
 */
export async function enrichRowsWithAutoPhotos(rows = []) {
    const list = Array.isArray(rows) ? rows : [];
    const enriched = await Promise.all(
        list.map(async (row) => {
            if (!row || row.autoImage || !row.name || row.name.trim().length < 2) return row;
            try {
                const cleaned = cleanInvoiceNameForPhoto(row.name);
                let matches = await searchProductImages(cleaned || row.name, {
                    barcode: row.barcode || '',
                    forceWeb: false,
                });
                // Si el nombre largo de factura no dio match, reintentar con las 2-3 palabras clave principales
                if ((!Array.isArray(matches) || matches.length === 0) && cleaned.split(' ').length > 2) {
                    const shortQuery = cleaned.split(' ').slice(0, 3).join(' ');
                    matches = await searchProductImages(shortQuery, { forceWeb: false });
                }
                if ((!Array.isArray(matches) || matches.length === 0) && cleaned.split(' ').length > 1) {
                    const twoWords = cleaned.split(' ').slice(0, 2).join(' ');
                    matches = await searchProductImages(twoWords, { forceWeb: false });
                }
                const best = Array.isArray(matches) && matches.length > 0 ? matches[0] : null;
                if (best) {
                    const imgUrl = best.dataUri || best.previewUrl || '';
                    if (imgUrl) {
                        return { ...row, autoImage: resolveCatalogAssetUrl(imgUrl) };
                    }
                }
            } catch {
                // Silencioso: la auto-foto es un plus, nunca debe frenar la importación
            }
            return row;
        })
    );
    return enriched;
}
