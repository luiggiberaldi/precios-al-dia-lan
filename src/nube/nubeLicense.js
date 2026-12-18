// Precios al Día Nube · Licencia por CUENTA (D7).
//
// En la nube la licencia no es por equipo (tabla `licenses` + RPC de Bodega), sino
// una fila de `account_licenses` por negocio. NubeGate la lee al abrir y cada pocos
// minutos y la publica aquí; useSecurity (modo nube) se suscribe para decidir si las
// funciones premium están abiertas. Se guarda la última conocida para operar sin red.

import { getMonotonicNowMs } from '../security/clockGuard';

const CACHE_KEY = 'pdn_account_license';
const listeners = new Set();
let current = readCache();

function readCache() {
    try {
        const raw = localStorage.getItem(CACHE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

/** Fecha de vencimiento en ms, o null si no vence. */
export function licenseExpiresAtMs(license) {
    if (!license?.expires_at) return null;
    const ms = new Date(license.expires_at).getTime();
    return Number.isFinite(ms) ? ms : null;
}

/** ¿La licencia de la cuenta abre las funciones premium ahora mismo? */
export function isAccountLicenseValid(license, now = getMonotonicNowMs()) {
    if (!license || !['trial', 'active'].includes(license.status)) return false;
    const exp = licenseExpiresAtMs(license);
    return exp === null || exp > now;
}

export function getNubeLicense() {
    return current;
}

/**
 * Clasifica el motivo de suspensión/revocación de la licencia para adaptar textos y acciones.
 * @returns {'tos'|'payment'|'clock_rollback'|'unspecified'|null}
 */
export function normalizeSuspensionReason(license) {
    if (!license || license.status !== 'suspended') return null;
    if (license.clock_rollback_detected) return 'clock_rollback';
    const raw = String(license.reason ?? license.suspension_reason ?? '').trim().toLowerCase();
    if (!raw) return 'unspecified';
    if (raw === 'clock_rollback' || raw.includes('reloj') || raw.includes('clock')) return 'clock_rollback';
    if (
        raw === 'tos'
        || raw === 'tyc'
        || raw === 'terms'
        || raw === 'revoked'
        || raw === 'abuse'
        || raw === 'fraud'
        || raw === 'policy'
        || raw.includes('término')
        || raw.includes('termino')
        || raw.includes('incumpl')
        || raw.includes('revoc')
        || raw.includes('abuso')
    ) {
        return 'tos';
    }
    if (
        raw === 'payment'
        || raw === 'pago'
        || raw === 'unpaid'
        || raw === 'overdue'
        || raw === 'billing'
        || raw.includes('pago')
        || raw.includes('mora')
        || raw.includes('cobro')
        || raw.includes('deuda')
    ) {
        return 'payment';
    }
    return 'unspecified';
}

/** NubeGate publica la licencia leída del servidor (null = equipo sin cuenta). */
export function setNubeLicense(license) {
    current = license ? {
        account_id: license.account_id ?? null,
        status: license.status,
        reason: license.reason ?? license.suspension_reason ?? (license.clock_rollback_detected ? 'clock_rollback' : null),
        clock_rollback_detected: Boolean(license.clock_rollback_detected || license.reason === 'clock_rollback'),
        tier: license.tier ?? null,
        support_expires_at: license.support_expires_at ?? license.supportExpiresAt ?? null,
        max_cajas: license.max_cajas,
        max_sedes: license.max_sedes,
        expires_at: license.expires_at ?? null,
    } : null;
    try {
        if (current) localStorage.setItem(CACHE_KEY, JSON.stringify(current));
        else localStorage.removeItem(CACHE_KEY);
    } catch { /* almacenamiento no disponible */ }
    listeners.forEach((fn) => fn(current));
}

export function subscribeNubeLicense(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
