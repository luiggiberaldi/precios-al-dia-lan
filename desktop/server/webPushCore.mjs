/**
 * webPushCore.mjs — Cliente Web Push RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256)
 * usando únicamente Web Crypto API nativa (compatible con Cloudflare Workers, Node 20+ y Bun).
 *
 * Cero dependencias externas: permite enviar alertas reales a Android Chrome e iOS Safari 16.4+
 * directamente desde el Cloudflare Worker del Supervisor sin servicios pagos de terceros.
 */

export const DEFAULT_PUSH_PREFS = Object.freeze({
    counts: true,
    voids: true,
    closures: true,
    outOfStock: false,
});

export function normalizePushPrefs(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        counts: typeof src.counts === 'boolean' ? src.counts : DEFAULT_PUSH_PREFS.counts,
        voids: typeof src.voids === 'boolean' ? src.voids : DEFAULT_PUSH_PREFS.voids,
        closures: typeof src.closures === 'boolean' ? src.closures : DEFAULT_PUSH_PREFS.closures,
        outOfStock: typeof src.outOfStock === 'boolean' ? src.outOfStock : DEFAULT_PUSH_PREFS.outOfStock,
    };
}

export function shouldSendPushForEvent(prefs, eventType) {
    if (eventType === 'test') return true;
    const p = normalizePushPrefs(prefs);
    if (eventType === 'count_submitted' || eventType === 'counts') return p.counts;
    if (eventType === 'sale_voided' || eventType === 'voids') return p.voids;
    if (eventType === 'cash_closed' || eventType === 'closures') return p.closures;
    if (eventType === 'out_of_stock' || eventType === 'outOfStock') return p.outOfStock;
    return false;
}

export function base64UrlEncode(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = '';
    for (let i = 0; i < arr.length; i += 1) {
        binary += String.fromCharCode(arr[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str) {
    const clean = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
    const binary = atob(clean + pad);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        out[i] = binary.charCodeAt(i);
    }
    return out;
}

function concatBytes(...arrays) {
    const total = arrays.reduce((sum, a) => sum + a.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
        out.set(a, offset);
        offset += a.length;
    }
    return out;
}

const textEncoder = new TextEncoder();

async function hmacSha256(keyBytes, dataBytes) {
    const key = await crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const sig = await crypto.subtle.sign('HMAC', key, dataBytes);
    return new Uint8Array(sig);
}

async function hkdfExtractAndExpand(saltBytes, ikmBytes, infoBytes, length) {
    const prk = await hmacSha256(saltBytes, ikmBytes);
    const t1 = await hmacSha256(prk, concatBytes(infoBytes, new Uint8Array([1])));
    return t1.slice(0, length);
}

/**
 * Genera el encabezado Authorization VAPID (RFC 8292) firmado con ES256.
 */
export async function buildVapidAuthHeader({
    endpoint,
    vapidPublicKey,
    vapidPrivateKey,
    subject = 'mailto:soporte@preciosaldia.app',
    ttlSeconds = 12 * 3600,
}) {
    const url = new URL(endpoint);
    const aud = `${url.protocol}//${url.host}`;
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;

    const pubRaw = base64UrlDecode(vapidPublicKey);
    if (pubRaw.length !== 65 || pubRaw[0] !== 4) {
        throw new Error('VAPID_PUBLIC_KEY inválida (se esperan 65 bytes sin comprimir P-256)');
    }
    const x = base64UrlEncode(pubRaw.slice(1, 33));
    const y = base64UrlEncode(pubRaw.slice(33, 65));
    const d = String(vapidPrivateKey || '').trim();

    const privateKey = await crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x, y, d, ext: false },
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
    );

    const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const payloadB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ aud, exp, sub: subject })));
    const signingInput = `${headerB64}.${payloadB64}`;
    const sigBuf = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        privateKey,
        textEncoder.encode(signingInput),
    );
    const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sigBuf))}`;
    return `vapid t=${jwt}, k=${String(vapidPublicKey).trim()}`;
}

/**
 * Cifra el payload JSON según RFC 8291 (`aes128gcm`).
 */
export async function encryptWebPushPayload({ p256dh, auth, payload }) {
    const uaPublicBytes = base64UrlDecode(p256dh);
    const authSecret = base64UrlDecode(auth);
    if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 4) {
        throw new Error('Llave p256dh del dispositivo inválida');
    }
    if (authSecret.length < 8) {
        throw new Error('Llave auth del dispositivo inválida');
    }

    const uaPublicKey = await crypto.subtle.importKey(
        'raw',
        uaPublicBytes,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
    );

    const asKeyPair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
    );
    const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));

    const sharedSecret = new Uint8Array(
        await crypto.subtle.deriveBits(
            { name: 'ECDH', public: uaPublicKey },
            asKeyPair.privateKey,
            256,
        ),
    );

    const keyInfo = concatBytes(textEncoder.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes);
    const ikm = await hkdfExtractAndExpand(authSecret, sharedSecret, keyInfo, 32);

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const cek = await hkdfExtractAndExpand(salt, ikm, textEncoder.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hkdfExtractAndExpand(salt, ikm, textEncoder.encode('Content-Encoding: nonce\0'), 12);

    const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
    const rawPayload = typeof payload === 'string' ? textEncoder.encode(payload) : textEncoder.encode(JSON.stringify(payload || {}));
    const padded = concatBytes(rawPayload, new Uint8Array([2])); // RFC 8188 delimiter 0x02

    const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded),
    );

    const rs = new Uint8Array(4);
    new DataView(rs.buffer).setUint32(0, 4096, false);
    const idLen = new Uint8Array([asPublicBytes.length]);

    return concatBytes(salt, rs, idLen, asPublicBytes, ciphertext);
}

/**
 * Envía una notificación Web Push cifrada a un dispositivo suscrito.
 * Devuelve `{ ok, status, gone }` donde `gone === true` indica 404/410 para limpiar la suscripción.
 */
export async function sendWebPushNotification({
    subscription,
    payload,
    vapidPublicKey,
    vapidPrivateKey,
    vapidSubject = 'mailto:soporte@preciosaldia.app',
    ttl = 86400,
    urgency = 'high',
    fetchImpl = globalThis.fetch,
}) {
    const endpoint = String(subscription?.endpoint || '').trim();
    if (!endpoint.startsWith('https://')) {
        return { ok: false, status: 400, gone: false, error: 'Endpoint inválido' };
    }

    const [authorization, body] = await Promise.all([
        buildVapidAuthHeader({ endpoint, vapidPublicKey, vapidPrivateKey, subject: vapidSubject }),
        encryptWebPushPayload({ p256dh: subscription.p256dh, auth: subscription.auth, payload }),
    ]);

    const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
            Authorization: authorization,
            'Content-Type': 'application/octet-stream',
            'Content-Encoding': 'aes128gcm',
            TTL: String(ttl),
            Urgency: urgency,
        },
        body,
    });

    const gone = res.status === 404 || res.status === 410;
    return {
        ok: res.ok,
        status: res.status,
        gone,
        error: res.ok ? null : await res.text().catch(() => `HTTP ${res.status}`),
    };
}

/**
 * Compara el snapshot anterior y el nuevo de la Caja Principal para detectar
 * únicamente eventos NUEVOS que merecen notificar al dueño con la PWA cerrada.
 * Si `prevSnapshot` es null (primer arranque), devuelve `[]` para evitar spam histórico.
 */
export function detectOwnerPushEvents(prevSnapshot, nextSnapshot) {
    if (!prevSnapshot || !nextSnapshot) return [];
    const events = [];

    // 1. Conteos de mercancía recién enviados a revisión
    const prevPendingCounts = new Set(
        (Array.isArray(prevSnapshot.inventoryCounts) ? prevSnapshot.inventoryCounts : [])
            .filter((c) => c?.status === 'pending_review')
            .map((c) => String(c.id)),
    );
    const nextCounts = Array.isArray(nextSnapshot.inventoryCounts) ? nextSnapshot.inventoryCounts : [];
    for (const cnt of nextCounts) {
        if (cnt?.status !== 'pending_review') continue;
        const id = String(cnt.id || '');
        if (!id || prevPendingCounts.has(id)) continue;
        const sum = cnt.summary || {};
        const who = cnt.countedBy?.name || 'Un empleado';
        const shortages = Number(sum.shortageItems) || 0;
        const surpluses = Number(sum.surplusItems) || 0;
        const diffParts = [];
        if (shortages > 0) diffParts.push(`${shortages} faltante${shortages === 1 ? '' : 's'}`);
        if (surpluses > 0) diffParts.push(`${surpluses} sobrante${surpluses === 1 ? '' : 's'}`);
        const diffText = diffParts.length > 0 ? diffParts.join(' · ') : 'Todo cuadra exacto';
        events.push({
            eventType: 'count_submitted',
            title: `Conteo listo: ${cnt.title || 'Conteo de mercancía'}`,
            body: `${who} contó ${sum.countedItems ?? 0} artículo(s) · ${diffText}. Toca para revisar.`,
            url: '/?tab=control',
            tag: `pda-count-${id}`,
        });
    }

    // 2. Anulaciones de venta nuevas
    const isVoided = (s) => Boolean(s?.voided_at || s?.anulada || String(s?.status || s?.estado || '').toUpperCase() === 'ANULADA');
    const prevVoidIds = new Set(
        (Array.isArray(prevSnapshot.salesToday) ? prevSnapshot.salesToday : (Array.isArray(prevSnapshot.sales) ? prevSnapshot.sales : []))
            .filter(isVoided)
            .map((s) => String(s.id)),
    );
    const nextSales = Array.isArray(nextSnapshot.salesToday) ? nextSnapshot.salesToday : (Array.isArray(nextSnapshot.sales) ? nextSnapshot.sales : []);
    for (const s of nextSales) {
        if (!isVoided(s)) continue;
        const id = String(s.id || '');
        if (!id || prevVoidIds.has(id)) continue;
        const amount = Number(s.totalUsd ?? s.total_usd ?? s.total ?? 0) || 0;
        const label = s.saleCode || s.correlativo || s.id;
        events.push({
            eventType: 'sale_voided',
            title: 'Venta anulada en caja',
            body: `Se anuló ${label} ($${amount.toFixed(2)}). Toca para ver el detalle.`,
            url: '/?tab=hoy',
            tag: `pda-void-${id}`,
        });
    }

    // 3. Cierres de caja nuevos
    const prevClosureIds = new Set(
        (Array.isArray(prevSnapshot.closures) ? prevSnapshot.closures : [])
            .map((c) => String(c?.id || c?.createdAt || '')),
    );
    const nextClosures = Array.isArray(nextSnapshot.closures) ? nextSnapshot.closures : [];
    for (const cl of nextClosures) {
        const id = String(cl?.id || cl?.createdAt || '');
        if (!id || prevClosureIds.has(id)) continue;
        const totalUsd = Number(cl?.totalUsd ?? cl?.total_usd ?? cl?.summary?.totalUsd ?? 0) || 0;
        events.push({
            eventType: 'cash_closed',
            title: 'Cierre de caja completado',
            body: `Turno cerrado · Ventas totales: $${totalUsd.toFixed(2)}. Toca para revisar.`,
            url: '/?tab=hoy',
            tag: `pda-closure-${id}`,
        });
    }

    // 4. Productos recién agotados (cruce de >0 a <=0, agrupados en 1 sola alerta)
    const stockMapOf = (snap) => {
        const map = new Map();
        const levels = Array.isArray(snap.stockLevels) ? snap.stockLevels : [];
        for (const l of levels) {
            if (!l?.product_id) continue;
            const pid = String(l.product_id);
            map.set(pid, (map.get(pid) || 0) + (Number(l.qty) || 0));
        }
        return map;
    };
    const prevStock = stockMapOf(prevSnapshot);
    const nextStock = stockMapOf(nextSnapshot);
    const prodNames = new Map(
        (Array.isArray(nextSnapshot.products) ? nextSnapshot.products : [])
            .map((p) => [String(p?.id), String(p?.data?.name || p?.name || 'Producto')]),
    );
    const newlyOutNames = [];
    for (const [pid, qty] of nextStock.entries()) {
        const before = prevStock.get(pid);
        if (before !== undefined && before > 0 && qty <= 0) {
            newlyOutNames.push(prodNames.get(pid) || 'Un producto');
        }
    }
    if (newlyOutNames.length === 1) {
        events.push({
            eventType: 'out_of_stock',
            title: 'Producto recién agotado',
            body: `${newlyOutNames[0]} llegó a 0. Toca para ver tu lista de compras.`,
            url: '/?tab=compras',
            tag: 'pda-out-of-stock',
        });
    } else if (newlyOutNames.length > 1) {
        const preview = newlyOutNames.slice(0, 3).join(', ');
        const extra = newlyOutNames.length > 3 ? ` y ${newlyOutNames.length - 3} más` : '';
        events.push({
            eventType: 'out_of_stock',
            title: `${newlyOutNames.length} productos recién agotados`,
            body: `${preview}${extra}. Toca para ver tu lista de compras.`,
            url: '/?tab=compras',
            tag: 'pda-out-of-stock',
        });
    }

    return events;
}

