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
import {
  sendWebPushNotification,
  shouldSendPushForEvent,
} from './desktop/server/webPushCore.mjs';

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

async function callLanSupabaseRpc(cloudUrl, cloudAnonKey, fn, args) {
  const base = String(cloudUrl || '').trim().replace(/\/+$/, '');
  const key = String(cloudAnonKey || '').trim();
  if (!base || !key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)) {
    throw new Error('URL de Supabase del puente inválida.');
  }
  const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args || {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Error Supabase (${res.status})`);
  }
  return data;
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

    if (url.pathname === '/api/push/public-key') {
      if (request.method === 'OPTIONS') {
        return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      }
      if (request.method !== 'GET') {
        return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
      const hasPrivate = Boolean(String(env.VAPID_PRIVATE_KEY || '').trim());
      return jsonResp({ configured: Boolean(publicKey && hasPrivate), publicKey }, 200, corsHeaders);
    }

    if (url.pathname === '/api/push/test') {
      if (request.method === 'OPTIONS') {
        return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      }
      if (request.method !== 'POST') {
        return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      const vapidPublicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
      const vapidPrivateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
      if (!vapidPublicKey || !vapidPrivateKey) {
        return jsonResp({ error: 'Alertas push aún no configuradas en el servidor (faltan llaves VAPID).' }, 503, corsHeaders);
      }
      try {
        const body = await request.json();
        const rows = await callLanSupabaseRpc(body?.cloudUrl, body?.cloudAnonKey, 'lan_supervisor_get_push_sub', {
          p_session: body?.sessionToken,
          p_endpoint: body?.endpoint,
        });
        const sub = Array.isArray(rows) ? rows[0] : rows;
        if (!sub?.endpoint || !sub?.p256dh || !sub?.auth) {
          return jsonResp({ error: 'Este teléfono aún no está suscrito a alertas.' }, 404, corsHeaders);
        }
        const sent = await sendWebPushNotification({
          subscription: sub,
          payload: {
            title: 'Precios al Día · Alerta de prueba',
            body: '¡Listo! Tus alertas llegarán aquí incluso con la app cerrada.',
            url: '/?tab=control',
            tag: 'pda-push-test',
          },
          vapidPublicKey,
          vapidPrivateKey,
          vapidSubject: env.VAPID_SUBJECT || 'mailto:soporte@preciosaldia.app',
        });
        if (!sent.ok) {
          return jsonResp({ error: sent.error || 'No se pudo entregar la alerta de prueba.', status: sent.status, gone: sent.gone }, 502, corsHeaders);
        }
        return jsonResp({ success: true, status: sent.status }, 200, corsHeaders);
      } catch (err) {
        return jsonResp({ error: err?.message || 'No se pudo enviar la alerta de prueba.' }, 400, corsHeaders);
      }
    }

    if (url.pathname === '/api/push/dispatch') {
      if (request.method === 'OPTIONS') {
        return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders }));
      }
      if (request.method !== 'POST') {
        return jsonResp({ error: 'Method not allowed' }, 405, corsHeaders);
      }
      const vapidPublicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
      const vapidPrivateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
      if (!vapidPublicKey || !vapidPrivateKey) {
        return jsonResp({ success: false, skipped: true, reason: 'missing_vapid' }, 200, corsHeaders);
      }
      try {
        const body = await request.json();
        const eventType = String(body?.eventType || '').trim();
        const rows = await callLanSupabaseRpc(body?.cloudUrl, body?.cloudAnonKey, 'lan_bridge_list_push_subs', {
          p_account_id: body?.accountId,
          p_master_secret: body?.masterSecret,
        });
        const subs = Array.isArray(rows) ? rows : [];
        let sentCount = 0;
        let prunedCount = 0;
        for (const sub of subs) {
          if (!shouldSendPushForEvent(sub.prefs, eventType)) continue;
          const res = await sendWebPushNotification({
            subscription: sub,
            payload: {
              title: String(body?.title || 'Precios al Día'),
              body: String(body?.body || 'Tienes una novedad en tu negocio.'),
              url: String(body?.url || '/?tab=control'),
              tag: String(body?.tag || `pda-${eventType || 'alert'}`),
            },
            vapidPublicKey,
            vapidPrivateKey,
            vapidSubject: env.VAPID_SUBJECT || 'mailto:soporte@preciosaldia.app',
          });
          if (res.ok) {
            sentCount += 1;
          } else if (res.gone) {
            prunedCount += 1;
            await callLanSupabaseRpc(body?.cloudUrl, body?.cloudAnonKey, 'lan_bridge_prune_push_sub', {
              p_account_id: body?.accountId,
              p_master_secret: body?.masterSecret,
              p_endpoint: sub.endpoint,
            }).catch(() => {});
          }
        }
        return jsonResp({ success: true, sent: sentCount, pruned: prunedCount, total: subs.length }, 200, corsHeaders);
      } catch (err) {
        return jsonResp({ error: err?.message || 'No se pudo despachar el aviso push.' }, 400, corsHeaders);
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetRes);
  },
};
