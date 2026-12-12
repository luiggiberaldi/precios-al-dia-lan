import { describe, it, expect, vi } from 'vitest';
import {
    base64UrlEncode,
    buildVapidAuthHeader,
    detectOwnerPushEvents,
    encryptWebPushPayload,
    sendWebPushNotification,
    shouldSendPushForEvent,
} from '../desktop/server/webPushCore.mjs';

async function generateTestVapidKeys() {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    return {
        publicKey: base64UrlEncode(pubRaw),
        privateKey: privJwk.d,
    };
}

async function generateTestSubscription() {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    return {
        endpoint: 'https://fcm.googleapis.com/fcm/send/test-device-token',
        p256dh: base64UrlEncode(pubRaw),
        auth: base64UrlEncode(auth),
    };
}

describe('Web Push PWA del Dueño (VAPID RFC 8291/8292 + disparadores de negocio)', () => {
    it('filtra eventos según preferencias del dueño (counts/voids/closures ON, outOfStock OFF por defecto)', () => {
        expect(shouldSendPushForEvent({}, 'count_submitted')).toBe(true);
        expect(shouldSendPushForEvent({}, 'sale_voided')).toBe(true);
        expect(shouldSendPushForEvent({}, 'cash_closed')).toBe(true);
        expect(shouldSendPushForEvent({}, 'out_of_stock')).toBe(false);
        expect(shouldSendPushForEvent({ counts: false }, 'count_submitted')).toBe(false);
        expect(shouldSendPushForEvent({ outOfStock: true }, 'out_of_stock')).toBe(true);
        expect(shouldSendPushForEvent({ counts: false, voids: false }, 'test')).toBe(true);
    });

    it('genera encabezado VAPID ES256 y cifra payload aes128gcm válido', async () => {
        const vapid = await generateTestVapidKeys();
        const sub = await generateTestSubscription();

        const authHeader = await buildVapidAuthHeader({
            endpoint: sub.endpoint,
            vapidPublicKey: vapid.publicKey,
            vapidPrivateKey: vapid.privateKey,
        });
        expect(authHeader).toMatch(/^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=/);

        const encrypted = await encryptWebPushPayload({
            p256dh: sub.p256dh,
            auth: sub.auth,
            payload: { title: 'Conteo listo', body: 'María envió Conteo diario' },
        });
        // Header RFC 8188: 16B salt + 4B rs + 1B idlen(65) + 65B pubkey = 86B + ciphertext
        expect(encrypted.length).toBeGreaterThan(86 + 16);
        expect(encrypted[20]).toBe(65);
        expect(encrypted[21]).toBe(4);
    });

    it('sendWebPushNotification marca gone=true ante 410 Gone para limpiar suscripciones vencidas', async () => {
        const vapid = await generateTestVapidKeys();
        const sub = await generateTestSubscription();
        const mockFetch = vi.fn(async () => ({
            ok: false,
            status: 410,
            text: async () => 'Gone',
        }));

        const res = await sendWebPushNotification({
            subscription: sub,
            payload: { title: 'Prueba', body: 'Hola' },
            vapidPublicKey: vapid.publicKey,
            vapidPrivateKey: vapid.privateKey,
            fetchImpl: mockFetch,
        });

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(res.ok).toBe(false);
        expect(res.gone).toBe(true);
        expect(res.status).toBe(410);
    });

    it('detectOwnerPushEvents no dispara nada en primer arranque y detecta conteo nuevo, anulación, cierre y agotado', () => {
        const baseSnap = {
            inventoryCounts: [],
            salesToday: [{ id: 's-1', saleCode: 'C1-00010', totalUsd: 15, status: 'COMPLETADA' }],
            closures: [{ id: 'cl-1', totalUsd: 100 }],
            products: [{ id: 'p-1', data: { name: 'Harina PAN 1Kg' } }],
            stockLevels: [{ product_id: 'p-1', qty: 3 }],
        };

        // Primer arranque sin snapshot previo -> cero spam histórico
        expect(detectOwnerPushEvents(null, baseSnap)).toEqual([]);

        const nextSnap = {
            inventoryCounts: [{
                id: 'cnt-99',
                title: 'Conteo diario',
                status: 'pending_review',
                countedBy: { name: 'María' },
                summary: { countedItems: 7, shortageItems: 2, surplusItems: 0 },
            }],
            salesToday: [{ id: 's-1', saleCode: 'C1-00010', totalUsd: 15, status: 'ANULADA' }],
            closures: [{ id: 'cl-1', totalUsd: 100 }, { id: 'cl-2', totalUsd: 245.5 }],
            products: [{ id: 'p-1', data: { name: 'Harina PAN 1Kg' } }],
            stockLevels: [{ product_id: 'p-1', qty: 0 }],
        };

        const events = detectOwnerPushEvents(baseSnap, nextSnap);
        expect(events.map((e) => e.eventType)).toEqual([
            'count_submitted',
            'sale_voided',
            'cash_closed',
            'out_of_stock',
        ]);
        expect(events[0].title).toContain('Conteo diario');
        expect(events[0].body).toContain('María');
        expect(events[0].body).toContain('2 faltantes');
        expect(events[0].url).toBe('/?tab=control');
    });
});
