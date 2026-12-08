/**
 * worker.lan-web.js — Cloudflare Worker liviano para el Supervisor Web LAN (`preciosaldia-lan-supervisor`).
 *
 * Sirve los archivos estáticos de `dist/` vía `env.ASSETS` y expone las dos rutas seguras
 * del Super-Buscador Híbrido de fotos (`/api/search-image` y `/api/image-proxy`).
 */
import {
  searchProductImagesCore,
  fetchExternalImageSafe,
} from './desktop/server/imageSearchCore.mjs';
import { parseInvoiceWithGroq } from './desktop/server/invoiceParserCore.mjs';

let catalogCache = null;

async function loadLocalCatalog(request, env) {
  if (Array.isArray(catalogCache)) return catalogCache;
  try {
    const assetUrl = new URL('/images/catalog/catalog.json', request.url);
    const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json) && json.length > 0) {
        catalogCache = json;
        return json;
      }
    }
  } catch { /* sin catálogo estático */ }
  return [];
}

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/search-image') {
      if (request.method !== 'GET') return jsonResp({ error: 'Method not allowed' }, 405);
      const query = url.searchParams.get('q') || '';
      const barcode = url.searchParams.get('barcode') || '';
      const forceWeb = url.searchParams.get('forceWeb') === '1' || url.searchParams.get('forceWeb') === 'true';
      if (query.trim().length < 2 && barcode.replace(/\D/g, '').length < 8) {
        return jsonResp({ error: "Falta el parámetro 'q' (mín. 2 letras) o un código de barras válido." }, 400);
      }
      try {
        const localEntries = forceWeb ? [] : await loadLocalCatalog(request, env);
        const matches = await searchProductImagesCore(query, {
          localEntries,
          barcode,
          forceWeb,
          supabaseUrl: env.SUPABASE_CLOUD_URL || env.VITE_SUPABASE_CLOUD_URL || '',
          supabaseKey: env.SUPABASE_CLOUD_KEY || env.VITE_SUPABASE_CLOUD_KEY || '',
          enableWebFallback: true,
        });
        return jsonResp({ success: true, matches }, 200);
      } catch (err) {
        console.error('[LanWeb SearchImage] Error:', err);
        return jsonResp({ error: 'No se pudo completar la búsqueda de fotos.' }, 500);
      }
    }

    if (url.pathname === '/api/image-proxy') {
      if (request.method !== 'GET') return jsonResp({ error: 'Method not allowed' }, 405);
      const targetUrl = url.searchParams.get('url') || '';
      const format = url.searchParams.get('format') || '';
      if (!targetUrl) return jsonResp({ error: 'Falta el parámetro url.' }, 400);
      try {
        const { bytes, contentType, dataUri } = await fetchExternalImageSafe(targetUrl);
        if (format === 'json') {
          return jsonResp({ success: true, contentType, dataUri }, 200);
        }
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=86400',
          },
        });
      } catch (err) {
        return jsonResp({ error: err?.message || 'No se pudo descargar la imagen.' }, err?.status || 502);
      }
    }

    if (url.pathname === '/api/parse-invoice') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204 });
      }
      if (request.method !== 'POST') {
        return jsonResp({ error: 'Method not allowed' }, 405);
      }
      try {
        const body = await request.json();
        const result = await parseInvoiceWithGroq({
          imageDataUri: body?.imageDataUri,
          groqKeys: env.GROQ_KEYS || env.GROQ_API_KEY || '',
        });
        if (!result.ok) {
          return jsonResp({ error: result.error }, result.status);
        }
        return jsonResp({ success: true, invoice: result.invoice, model: result.model }, 200);
      } catch {
        return jsonResp({ error: 'No se pudo procesar la solicitud de factura.' }, 400);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
