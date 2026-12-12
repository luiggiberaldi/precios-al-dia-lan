/**
 * supervisorPushService.js — Gestión de suscripciones Web Push en la PWA del Dueño.
 *
 * Permite activar/desactivar alertas con la app cerrada (Android Chrome e iOS Safari 16.4+),
 * guardar preferencias de eventos en Supabase (`004_supervisor_push.sql`) y disparar una alerta de prueba.
 */
import { CLOUD_SUPERVISOR_SESSION_KEY } from '../lan/cloudSupervisorClient';

export const DEFAULT_SUPERVISOR_PUSH_PREFS = Object.freeze({
    counts: true,
    voids: true,
    closures: true,
    outOfStock: false,
});

export function normalizeSupervisorPushPrefs(raw = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        counts: typeof src.counts === 'boolean' ? src.counts : DEFAULT_SUPERVISOR_PUSH_PREFS.counts,
        voids: typeof src.voids === 'boolean' ? src.voids : DEFAULT_SUPERVISOR_PUSH_PREFS.voids,
        closures: typeof src.closures === 'boolean' ? src.closures : DEFAULT_SUPERVISOR_PUSH_PREFS.closures,
        outOfStock: typeof src.outOfStock === 'boolean' ? src.outOfStock : DEFAULT_SUPERVISOR_PUSH_PREFS.outOfStock,
    };
}

export function readCloudSupervisorSession() {
    try {
        const raw = localStorage.getItem(CLOUD_SUPERVISOR_SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.token || !parsed?.cloudUrl || !parsed?.cloudAnonKey) return null;
        return parsed;
    } catch {
        return null;
    }
}

export function getPushEnvironmentSupport() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return { supported: false, isIos: false, isStandalone: false, needsIosInstall: false, permission: 'denied' };
    }
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = Boolean(
        window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true,
    );
    const hasApi = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const needsIosInstall = isIos && !isStandalone;
    return {
        supported: hasApi && !needsIosInstall,
        isIos,
        isStandalone,
        needsIosInstall,
        permission: 'Notification' in window ? Notification.permission : 'denied',
    };
}

function urlBase64ToUint8Array(base64String) {
    const clean = String(base64String || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
    const rawData = atob(clean + pad);
    const output = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
        output[i] = rawData.charCodeAt(i);
    }
    return output;
}

async function callSessionRpc(session, fn, args) {
    const base = String(session.cloudUrl || '').replace(/\/+$/, '');
    const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
            apikey: session.cloudAnonKey,
            Authorization: `Bearer ${session.cloudAnonKey}`,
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
        throw new Error(data?.message || data?.error || `Error al guardar alerta (${res.status})`);
    }
    return data;
}

function detectDeviceLabel() {
    if (typeof navigator === 'undefined') return 'Teléfono';
    const ua = navigator.userAgent || '';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/Android/i.test(ua)) return 'Android';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Mac/i.test(ua)) return 'Mac';
    return 'Navegador';
}

export async function fetchPushServerStatus() {
    try {
        const res = await fetch('/api/push/public-key', { method: 'GET' });
        if (!res.ok) return { configured: false, publicKey: '' };
        const json = await res.json();
        return { configured: Boolean(json?.configured && json?.publicKey), publicKey: String(json?.publicKey || '') };
    } catch {
        return { configured: false, publicKey: '' };
    }
}

export async function getActivePushState(session) {
    const env = getPushEnvironmentSupport();
    if (!env.supported || !session) {
        return { subscribed: false, endpoint: '', prefs: { ...DEFAULT_SUPERVISOR_PUSH_PREFS } };
    }
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (!existing) {
        return { subscribed: false, endpoint: '', prefs: { ...DEFAULT_SUPERVISOR_PUSH_PREFS } };
    }
    try {
        const rows = await callSessionRpc(session, 'lan_supervisor_get_push_sub', {
            p_session: session.token,
            p_endpoint: existing.endpoint,
        });
        const row = Array.isArray(rows) ? rows[0] : rows;
        return {
            subscribed: Boolean(row?.endpoint),
            endpoint: existing.endpoint,
            prefs: normalizeSupervisorPushPrefs(row?.prefs),
        };
    } catch {
        return { subscribed: false, endpoint: existing.endpoint, prefs: { ...DEFAULT_SUPERVISOR_PUSH_PREFS } };
    }
}

export async function subscribeSupervisorPush(session, prefs = DEFAULT_SUPERVISOR_PUSH_PREFS) {
    if (!session) throw new Error('Inicia sesión en el Modo Supervisor por internet primero.');
    const server = await fetchPushServerStatus();
    if (!server.configured) {
        throw new Error('Faltan configurar las llaves de alertas (VAPID) en el servidor.');
    }

    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
        throw new Error('Permiso de notificaciones denegado en este navegador.');
    }

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
        sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(server.publicKey),
        });
    }
    const json = sub.toJSON();
    const p256dh = json?.keys?.p256dh || '';
    const auth = json?.keys?.auth || '';
    const cleanPrefs = normalizeSupervisorPushPrefs(prefs);

    await callSessionRpc(session, 'lan_supervisor_save_push_sub', {
        p_session: session.token,
        p_endpoint: sub.endpoint,
        p_p256dh: p256dh,
        p_auth: auth,
        p_prefs: cleanPrefs,
        p_device_label: detectDeviceLabel(),
    });

    return { subscribed: true, endpoint: sub.endpoint, prefs: cleanPrefs };
}

export async function updateSupervisorPushPrefs(session, prefs) {
    if (!session) throw new Error('Sesión de supervisor no activa.');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) throw new Error('Primero activa las alertas en este teléfono.');
    const json = sub.toJSON();
    const cleanPrefs = normalizeSupervisorPushPrefs(prefs);

    await callSessionRpc(session, 'lan_supervisor_save_push_sub', {
        p_session: session.token,
        p_endpoint: sub.endpoint,
        p_p256dh: json?.keys?.p256dh || '',
        p_auth: json?.keys?.auth || '',
        p_prefs: cleanPrefs,
        p_device_label: detectDeviceLabel(),
    });
    return cleanPrefs;
}

export async function unsubscribeSupervisorPush(session) {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        if (session) {
            await callSessionRpc(session, 'lan_supervisor_delete_push_sub', {
                p_session: session.token,
                p_endpoint: endpoint,
            }).catch(() => {});
        }
    }
    return { subscribed: false, endpoint: '', prefs: { ...DEFAULT_SUPERVISOR_PUSH_PREFS } };
}

export async function sendTestSupervisorPush(session, endpoint) {
    if (!session || !endpoint) throw new Error('Primero activa las alertas en este teléfono.');
    const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            cloudUrl: session.cloudUrl,
            cloudAnonKey: session.cloudAnonKey,
            sessionToken: session.token,
            endpoint,
        }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(json?.error || 'No se pudo enviar la alerta de prueba.');
    }
    return json;
}
