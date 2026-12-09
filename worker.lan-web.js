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

// Rate limit por IP en memoria del isolate (protección básica para /api/parse-invoice sin Durable Object).
const INVOICE_RL_MAX = 15;
const INVOICE_RL_WINDOW_MS = 60 * 60 * 1000;
const invoiceRateLimits = new Map();

function checkInvoiceRateLimit(ip) {
  const now = Date.now();
  if (invoiceRateLimits.size > 500) {
    for (const [k, v] of invoiceRateLimits) {
      if (now >= v.resetAt) invoiceRateLimits.delete(k);
    }
  }
  const entry = invoiceRateLimits.get(ip);
  if (!entry || now >= entry.resetAt) {
    invoiceRateLimits.set(ip, { count: 1, resetAt: now + INVOICE_RL_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (entry.count >= INVOICE_RL_MAX) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfter: 0 };
}

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co https://ve.dolarapi.com https://preciosaldiaoficial.vercel.app; frame-ancestors 'none';",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
};

function withSecurityHeaders(response) {
  const secured = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    secured.headers.set(k, v);
  }
  return secured;
}

function getCorsHeaders(request, env) {
  const raw = env?.ALLOWED_ORIGINS || '';
  const allowed = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  let corsOrigin = '';
  if (origin && allowed.includes(origin)) {
    corsOrigin = origin;
  } else if (!allowed.length && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    corsOrigin = origin;
  }
  return {
    'Access-Control-Allow-Origin': corsOrigin || 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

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

function jsonResp(body, status = 200, extraHeaders = {}) {
  return withSecurityHeaders(new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env);

    if (url.pathname === '/api/search-image') {
      if (request.method === 'OPTIONS') return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      if (request.method !== 'GET') return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      const query = url.searchParams.get('q') || '';
      const barcode = url.searchParams.get('barcode') || '';
      const forceWeb = url.searchParams.get('forceWeb') === '1' || url.searchParams.get('forceWeb') === 'true';
      if (query.trim().length < 2 && barcode.replace(/\D/g, '').length < 8) {
        return jsonResp({ error: "Falta el parámetro 'q' (mín. 2 letras) o un código de barras válido." }, 400, corsHeaders);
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
        return jsonResp({ success: true, matches }, 200, corsHeaders);
      } catch (err) {
        console.error('[LanWeb SearchImage] Error:', err);
        return jsonResp({ error: 'No se pudo completar la búsqueda de fotos.' }, 500, corsHeaders);
      }
    }

    if (url.pathname === '/api/image-proxy') {
      if (request.method === 'OPTIONS') return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      if (request.method !== 'GET') return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      const targetUrl = url.searchParams.get('url') || '';
      const format = url.searchParams.get('format') || '';
      if (!targetUrl) return jsonResp({ error: 'Falta el parámetro url.' }, 400, corsHeaders);
      try {
        const { bytes, contentType, dataUri } = await fetchExternalImageSafe(targetUrl);
        if (format === 'json') {
          return jsonResp({ success: true, contentType, dataUri }, 200, corsHeaders);
        }
        return withSecurityHeaders(new Response(bytes, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=86400',
          },
        }));
      } catch (err) {
        return jsonResp({ error: err?.message || 'No se pudo descargar la imagen.' }, err?.status || 502, corsHeaders);
      }
    }

    if (url.pathname === '/api/parse-invoice') {
      if (request.method === 'OPTIONS') {
        return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      }
      if (request.method !== 'POST') {
        return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      const ip =
        request.headers.get('CF-Connecting-IP') ||
        request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
        'unknown';
      const rl = checkInvoiceRateLimit(ip);
      if (!rl.allowed) {
        return jsonResp(
          { error: 'Demasiadas facturas escaneadas en poco tiempo. Espera unos minutos o usa la carga por Excel.' },
          429,
          { ...corsHeaders, 'Retry-After': String(rl.retryAfter) }
        );
      }
      try {
        const body = await request.json();
        const result = await parseInvoiceWithGroq({
          imageDataUri: body?.imageDataUri,
          groqKeys: env.GROQ_KEYS || env.GROQ_API_KEY || '',
        });
        if (!result.ok) {
          return jsonResp({ error: result.error }, result.status, corsHeaders);
        }
        return jsonResp({ success: true, invoice: result.invoice, model: result.model }, 200, corsHeaders);
      } catch {
        return jsonResp({ error: 'No se pudo procesar la solicitud de factura.' }, 400, corsHeaders);
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetRes);
  },
};
