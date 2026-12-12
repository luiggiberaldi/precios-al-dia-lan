/// <reference lib="webworker" />
/**
 * sw.js — Service Worker personalizado de Precios al Día (Workbox injectManifest + Web Push).
 *
 * Mantiene el caché offline completo (precarga de app, fuentes, sonidos y fotos .webp)
 * y suma soporte de notificaciones Web Push con la app cerrada (Android Chrome e iOS Safari 16.4+).
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);
clientsClaim();

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Fallback SPA sin interceptar llamadas /api/*
registerRoute(
    new NavigationRoute(createHandlerBoundToURL('index.html'), {
        denylist: [/^\/api\//],
    }),
);

// Fotos de productos en Supabase Storage
registerRoute(
    /\/storage\/v1\/object\/public\/product-images\/.*/i,
    new CacheFirst({
        cacheName: 'product-images-cache',
        plugins: [
            new ExpirationPlugin({ maxEntries: 1200, maxAgeSeconds: 60 * 60 * 24 * 90 }),
            new CacheableResponsePlugin({ statuses: [0, 200] }),
        ],
    }),
);

// Índice del catálogo local de fotos
registerRoute(
    /\/images\/catalog\/catalog\.json/i,
    new StaleWhileRevalidate({
        cacheName: 'catalog-index-cache',
        plugins: [
            new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 90 }),
            new CacheableResponsePlugin({ statuses: [0, 200] }),
        ],
    }),
);

// Fotos .webp del catálogo venezolano bajo demanda
registerRoute(
    /\/images\/catalog\/.*\.(?:webp|png|jpe?g)$/i,
    new CacheFirst({
        cacheName: 'catalog-images-cache',
        plugins: [
            new ExpirationPlugin({ maxEntries: 1400, maxAgeSeconds: 60 * 60 * 24 * 365 }),
            new CacheableResponsePlugin({ statuses: [0, 200] }),
        ],
    }),
);

// ── Web Push: recibe avisos del dueño incluso con la PWA cerrada ──
self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch {
        data = { body: event.data ? event.data.text() : '' };
    }

    const title = String(data.title || 'Precios al Día');
    const body = String(data.body || 'Tienes una novedad en tu negocio.');
    const targetUrl = String(data.url || '/?tab=control');
    const tag = String(data.tag || 'pda-owner-alert');

    // Safari iOS exige mostrar una notificación visible en cada evento push.
    event.waitUntil(
        self.registration.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-144x144.png',
            tag,
            renotify: true,
            data: { url: targetUrl },
        }),
    );
});

// ── Al tocar la notificación: enfoca o abre la PWA directo en la pestaña exacta ──
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const rawUrl = event.notification?.data?.url || '/?tab=control';
    const fullUrl = new URL(rawUrl, self.location.origin).href;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
            for (const client of windowClients) {
                if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                    if ('navigate' in client) {
                        return client.navigate(fullUrl).then(() => client.focus()).catch(() => client.focus());
                    }
                    return client.focus();
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(fullUrl);
            }
            return undefined;
        }),
    );
});
