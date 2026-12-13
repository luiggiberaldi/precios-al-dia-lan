/**
 * Utilidades de empaquetado, compresión y transferencia por código (24 h) o archivo (.json.gz / .json).
 */

export const DEFAULT_SHARE_API_ORIGIN = 'https://preciosaldia-app.preciosaldiaoficial.workers.dev';

/**
 * Resuelve la URL del endpoint `/api/share`:
 * - En app de escritorio Windows (.exe) o red local (localhost / 192.168.x.x / 10.x.x.x),
 *   apunta al Worker de Cloudflare para que los códigos funcionen entre tiendas distintas.
 * - En web HTTPS de producción, usa `/api/share` relativo.
 * - Si `VITE_SHARE_API_URL` está configurada, tiene prioridad.
 */
export function resolveShareApiEndpoint() {
    const custom = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SHARE_API_URL)
        ? String(import.meta.env.VITE_SHARE_API_URL).trim().replace(/\/+$/, '')
        : '';
    if (custom) return `${custom}/api/share`;

    if (typeof window !== 'undefined' && window.location) {
        const { protocol, hostname } = window.location;
        const isLocal =
            protocol === 'file:' ||
            hostname === 'localhost' ||
            hostname === '127.0.0.1' ||
            /^192\.168\./.test(hostname) ||
            /^10\./.test(hostname);
        if (isLocal) {
            return `${DEFAULT_SHARE_API_ORIGIN}/api/share`;
        }
    }
    return '/api/share';
}

export function bytesToBase64(bytes) {
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...slice);
    }
    return btoa(binary);
}

export function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

export function formatBytesLabel(byteLength) {
    const kb = Math.max(1, Math.trunc((byteLength + 512) / 1024));
    if (kb >= 1024) {
        const tenths = Math.trunc((kb * 10 + 512) / 1024);
        return `${Math.trunc(tenths / 10)}.${tenths % 10} MB`;
    }
    return `${kb} KB`;
}

export async function compressJsonToBlob(obj) {
    const jsonText = JSON.stringify(obj);
    const rawBlob = new Blob([jsonText], { type: 'application/json' });
    if (typeof CompressionStream === 'function' && typeof rawBlob.stream === 'function') {
        const stream = rawBlob
            .stream()
            .pipeThrough(new CompressionStream('gzip'));
        const blob = await new Response(stream).blob();
        return { blob, ext: 'json.gz', isGzip: true };
    }
    return { blob: rawBlob, ext: 'json', isGzip: false };
}

export async function decompressBytesToText(bytes, filenameHint = '') {
    const isGzip = (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) || /\.gz$/i.test(filenameHint);
    if (isGzip) {
        const rawBlob = new Blob([bytes]);
        if (typeof DecompressionStream !== 'function' || typeof rawBlob.stream !== 'function') {
            throw new Error('Este navegador no soporta descomprimir archivos .gz. Usa un archivo .json.');
        }
        const stream = rawBlob.stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).text();
    }
    return new TextDecoder().decode(bytes);
}

export function normalizeSharedPayload(parsed) {
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('El paquete no tiene un formato válido de Precios al Día.');
    }
    const idb = parsed?.data?.idb && typeof parsed.data.idb === 'object'
        ? parsed.data.idb
        : (parsed?.idb && typeof parsed.idb === 'object' ? parsed.idb : null);
    const ls = parsed?.data?.ls && typeof parsed.data.ls === 'object'
        ? parsed.data.ls
        : (parsed?.ls && typeof parsed.ls === 'object' ? parsed.ls : {});

    // Compatibilidad con formato legado que solo traía `products` en raíz
    if (!idb && Array.isArray(parsed.products)) {
        const legacyIdb = { bodega_products_v1: parsed.products };
        if (Array.isArray(parsed.categories)) legacyIdb.my_categories_v1 = parsed.categories;
        return {
            version: parsed.version || '2.0',
            app: parsed.app || 'PreciosAlDia',
            timestamp: parsed.timestamp || parsed.createdAt || new Date().toISOString(),
            groups: Array.isArray(parsed.groups) ? parsed.groups : ['inventory'],
            includeStock: parsed.includeStock !== false,
            data: { idb: legacyIdb, ls },
        };
    }

    if (!idb) {
        throw new Error('El paquete no contiene datos de inventario ni respaldos válidos.');
    }
    return {
        version: parsed.version || '2.0',
        app: parsed.app || 'PreciosAlDia',
        timestamp: parsed.timestamp || parsed.createdAt || new Date().toISOString(),
        groups: Array.isArray(parsed.groups) ? parsed.groups : [],
        includeStock: parsed.includeStock !== false,
        data: { idb, ls },
    };
}

export async function readSharedFileToJson(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const text = await decompressBytesToText(bytes, file.name || '');
    const parsed = JSON.parse(text);
    return normalizeSharedPayload(parsed);
}

/**
 * Formatea la entrada de código de transferencia:
 * - Acepta 8 caracteres (XXXX-XXXX, nuevo formato) o 10 (XXXXX-XXXXX, legado).
 */
export function formatShareCodeInput(raw) {
    const clean = String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
    if (clean.length <= 4) return clean;
    if (clean.length <= 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

export function isValidShareCodeInput(raw) {
    const clean = String(raw || '').replace(/[-\s]/g, '');
    return clean.length === 8 || clean.length === 10;
}

/**
 * Sube un paquete (comprimido con gzip si el navegador lo soporta) y devuelve un código válido 24 h.
 */
export async function uploadSharedPayloadByCode(payload, { counts = {}, deviceId = '', fetchImpl = fetch } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Necesitas internet para generar un código. Usa «Descargar archivo», que funciona sin conexión.');
    }

    const endpoint = resolveShareApiEndpoint();
    const { blob, isGzip } = await compressJsonToBlob(payload);

    let requestBody;
    let sizeBytes = blob.size;
    if (isGzip) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const b64 = bytesToBase64(bytes);
        requestBody = {
            encoding: 'gzip-base64',
            data: b64,
            groups: payload.groups || [],
            includeStock: payload.includeStock !== false,
            counts,
        };
    } else {
        requestBody = {
            idb: payload.data?.idb || {},
            ls: payload.data?.ls || {},
            groups: payload.groups || [],
            includeStock: payload.includeStock !== false,
        };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (deviceId) headers['X-Device-Id'] = String(deviceId);

    let res;
    try {
        res = await fetchImpl(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(requestBody),
        });
    } catch {
        throw new Error('No se pudo conectar para generar el código. Revisa tu internet o usa «Descargar archivo».');
    }

    let data = {};
    try {
        data = await res.json();
    } catch {
        data = {};
    }
    if (!res.ok || !data?.code) {
        throw new Error(data?.error || 'No se pudo generar el código en este momento.');
    }

    return {
        code: data.code,
        expiresIn: data.expiresIn || '24 horas',
        sizeLabel: formatBytesLabel(sizeBytes),
    };
}

/**
 * Descarga y descomprime un paquete compartido usando su código temporal.
 */
export async function fetchSharedPayloadByCode(rawCode, { deviceId = '', fetchImpl = fetch } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Necesitas internet para recibir datos por código. Si tienes el archivo, usa «Con archivo».');
    }

    const clean = String(rawCode || '').replace(/[-\s]/g, '');
    if (clean.length !== 8 && clean.length !== 10) {
        throw new Error('Escribe el código completo (8 caracteres, ejemplo: ABCD-2345).');
    }

    const endpoint = `${resolveShareApiEndpoint()}?code=${encodeURIComponent(clean)}`;
    const headers = {};
    if (deviceId) headers['X-Device-Id'] = String(deviceId);

    let res;
    try {
        res = await fetchImpl(endpoint, { method: 'GET', headers });
    } catch {
        throw new Error('No se pudo conectar para buscar el código. Revisa tu internet e intenta de nuevo.');
    }

    let data = {};
    try {
        data = await res.json();
    } catch {
        data = {};
    }
    if (!res.ok) {
        throw new Error(data?.error || 'Código no encontrado o vencido.');
    }

    if (data?.encoding === 'gzip-base64' && typeof data.data === 'string') {
        const bytes = base64ToBytes(data.data);
        const text = await decompressBytesToText(bytes, 'payload.json.gz');
        const decoded = JSON.parse(text);
        return normalizeSharedPayload({
            ...decoded,
            includeStock: decoded?.includeStock ?? data.includeStock,
            groups: decoded?.groups ?? data.groups,
        });
    }

    return normalizeSharedPayload(data);
}
