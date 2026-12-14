/**
 * promoCodes.mjs — Catálogo extensible de códigos promocionales para Precios al Día LAN.
 *
 * Diseñado para soportar múltiples campañas promocionales (no solo la Ruleta web):
 *   1. `STATIC_PROMO_CODES`: códigos fijos de campañas futuras (p. ej. lanzamientos, ferias, aliados).
 *   2. `PROMO_PATTERNS`: patrones estructurados (p. ej. Ruleta web `PAD-5D-XXXX`, `PAD-7D-XXXX`,
 *      `PAD-10D-XXXX`, `PAD-14D-XXXX`).
 *
 * Cada negocio solo puede canjear UN código promocional (registrado en `lan_auth.meta`).
 */

const PROMO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PROMO_SALT = 'PAD-RLT-2026-VE#9X';

/** Calcula los 2 caracteres verificadores (10 bits) a partir de los días y los 2 chars aleatorios. */
export function computePromoChecksum(days, nonce2) {
    const input = `${PROMO_SALT}:${Number(days)}:${String(nonce2 || '').toUpperCase()}`;
    let h = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    const c1 = PROMO_ALPHABET[h & 31];
    const c2 = PROMO_ALPHABET[(h >>> 5) & 31];
    return `${c1}${c2}`;
}

/** Genera un código promocional válido de la Ruleta con sello verificador (`PAD-{days}D-{nonce}{check}`). */
export function generatePromoCode(days, nonce2 = null) {
    const cleanNonce = (nonce2 && /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{2}$/.test(String(nonce2).toUpperCase()))
        ? String(nonce2).toUpperCase()
        : `${PROMO_ALPHABET[Math.floor(Math.random() * 32)]}${PROMO_ALPHABET[Math.floor(Math.random() * 32)]}`;
    return `PAD-${Number(days)}D-${cleanNonce}${computePromoChecksum(days, cleanNonce)}`;
}

/** Códigos promocionales fijos por campaña (fácil de ampliar en futuras versiones). */
export const STATIC_PROMO_CODES = Object.freeze({
    // Ejemplo futuro:
    // 'LANZAMIENTO15': { days: 15, campaign: 'lanzamiento', label: 'Promoción Lanzamiento (+15 días)' },
});

/** Patrones dinámicos de códigos promocionales. */
export const PROMO_PATTERNS = Object.freeze([
    Object.freeze({
        id: 'ruleta_web',
        regex: /^PAD-(5|7|10|14)D-([ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{2})([ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{2})$/,
        resolve(match) {
            const days = Number(match[1]);
            const nonce2 = match[2];
            const check2 = match[3];
            if (computePromoChecksum(days, nonce2) !== check2) {
                return null;
            }
            return {
                days,
                campaign: 'ruleta_web',
                label: `Ruleta Precios al Día (+${days} días gratis)`,
            };
        },
    }),
]);

/** Normaliza un código ingresado por el usuario (mayúsculas, sin espacios). */
export function normalizePromoCode(rawCode) {
    return String(rawCode || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
}

/**
 * Valida y resuelve un código promocional.
 * @param {string} rawCode
 * @returns {{ valid: true, code: string, days: number, campaign: string, label: string } | { valid: false, error: string }}
 */
export function parsePromoCode(rawCode) {
    const code = normalizePromoCode(rawCode);
    if (!code) {
        return { valid: false, error: 'Escribe un código promocional para canjear.' };
    }

    const staticHit = STATIC_PROMO_CODES[code];
    if (staticHit && Number.isFinite(staticHit.days) && staticHit.days > 0) {
        return {
            valid: true,
            code,
            days: Math.trunc(staticHit.days),
            campaign: String(staticHit.campaign || 'promo'),
            label: String(staticHit.label || `Promoción (+${Math.trunc(staticHit.days)} días)`),
        };
    }

    for (const pattern of PROMO_PATTERNS) {
        const match = code.match(pattern.regex);
        if (match) {
            const resolved = pattern.resolve(match);
            if (resolved && Number.isFinite(resolved.days) && resolved.days > 0) {
                return {
                    valid: true,
                    code,
                    days: Math.trunc(resolved.days),
                    campaign: String(resolved.campaign || pattern.id),
                    label: String(resolved.label || `Promoción (+${Math.trunc(resolved.days)} días)`),
                };
            }
        }
    }

    return {
        valid: false,
        error: 'Código promocional inválido. Verifica que esté bien escrito (ej. PAD-7D-XXXX).',
    };
}
