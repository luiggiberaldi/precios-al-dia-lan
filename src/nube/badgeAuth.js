/**
 * Carnets y autorizaciones de encargado en modo Nube / LAN (CASO-011).
 *
 * El carnet (`PDA-XXXXXXXXXXXX`, 48 bits al azar) sirve para:
 *   · elegir rápido quién entra en «¿Quién está operando?» (después pide su PIN);
 *   · autorizar en el acto una acción de otro empleado (anular, descuento…), con o sin
 *     conexión con la Caja Principal.
 *
 * Qué guarda cada parte:
 *   · Servidor (`member_badges`): sal, verificador y `proof_key` (llave de prueba).
 *   · Caja: solo sal + verificador (pasaporte LAN o caché `pdn_badge_verifiers_v1`). Con eso
 *     reconoce el carnet sin red. Nunca guarda el código del carnet.
 *   · Al pasar el carnet, la caja calcula la llave de prueba EN MEMORIA y firma la acción
 *     (`proof = sha256(llave:void_id:sale_id)`). El servidor repite la cuenta y la acepta o no.
 *
 * El PIN sin conexión funciona igual con los verificadores del pasaporte (excepto el del dueño,
 * que no sale de la Caja Principal): la Caja Principal guarda la llave del PIN.
 */
import { deriveOfflinePinDigest, readOfflinePassport, isPassportValid, sha256Hex } from '../lan/offlinePassport';
import { isBadgeCode, normalizeBadgeScan, generateBadgeCode } from '../security/badgeToken';
import { findMemberIdByBadge, readRbacConfig, revokeMemberBadge as revokeLegacyBadge } from '../security/rbacConfig';

export const BADGE_ITERATIONS = 5000;
export const BADGE_CACHE_KEY = 'pdn_badge_verifiers_v1';
export const AUTH_ATTEMPTS_KEY = 'pdn_auth_prompt_attempts_v1';
export const BADGES_CHANGED_EVENT = 'pdn_badges_changed';

function ls(storage) {
    if (storage) return storage;
    try { return globalThis.localStorage ?? null; } catch { return null; }
}

function randomHex(bytes) {
    const buf = new Uint8Array(bytes);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Verificador + llave de prueba de un carnet (se calcula en la caja; el código no sale de aquí). */
export function deriveBadgeRecord(code, memberId, { salt = randomHex(16), iterations = BADGE_ITERATIONS } = {}) {
    const clean = normalizeBadgeScan(code);
    return {
        salt,
        iterations,
        hash: deriveOfflinePinDigest(clean, salt, memberId, iterations),
        proofKey: deriveOfflinePinDigest(clean, `k:${salt}`, memberId, iterations),
    };
}

/** Firma de una anulación con la llave de prueba (carnet o PIN). */
export function computeVoidProof(proofKey, voidId, saleId) {
    return sha256Hex(`${proofKey}:${voidId}:${saleId}`);
}

// ─── Verificadores en la caja ────────────────────────────────────────────────

function readCache(storage) {
    try {
        const raw = ls(storage)?.getItem(BADGE_CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && Array.isArray(parsed.badges) ? parsed : null;
    } catch {
        return null;
    }
}

export function saveBadgeVerifiers(badges, storage, at = new Date().toISOString()) {
    try {
        ls(storage)?.setItem(BADGE_CACHE_KEY, JSON.stringify({ at, badges: Array.isArray(badges) ? badges : [] }));
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(BADGES_CHANGED_EVENT));
    } catch {
        /* sin almacenamiento */
    }
}

/**
 * Lista vigente de verificadores: la más nueva entre la caché (bajada del servidor) y el
 * pasaporte LAN. Así un carnet revocado deja de valer en cuanto llega cualquiera de las dos.
 */
export function readBadgeVerifiers(storage) {
    const cache = readCache(storage);
    const passport = readOfflinePassport(ls(storage));
    const fromPassport = passport && Array.isArray(passport.badges) ? { at: passport.issuedAt || '', badges: passport.badges } : null;
    if (cache && fromPassport) {
        return Date.parse(cache.at || '') >= Date.parse(fromPassport.at || '') ? cache.badges : fromPassport.badges;
    }
    return (cache || fromPassport)?.badges || [];
}

/** Baja del servidor los verificadores de carnet y los guarda para usarlos sin conexión. */
export async function refreshBadgeVerifiers(client, { session = null, storage } = {}) {
    if (typeof client?.rpc !== 'function') return null;
    const { data, error } = await client.rpc('list_badge_verifiers', session ? { p_session: session } : {});
    if (error) return null;
    const badges = (Array.isArray(data) ? data : []).map((b) => ({
        member_id: b.member_id, salt: b.salt, hash: b.hash, iterations: Number(b.iterations), created_at: b.created_at,
    }));
    saveBadgeVerifiers(badges, storage);
    return badges;
}

export function hasServerBadge(memberId, storage) {
    return readBadgeVerifiers(storage).some((b) => String(b.member_id) === String(memberId));
}

/** ¿Tiene carnet? (del servidor o uno viejo de la configuración, que conviene regenerar). */
export function badgeStatus(memberId, storage) {
    if (hasServerBadge(memberId, storage)) return 'activo';
    if (readRbacConfig(ls(storage)).memberBadges?.[String(memberId)]?.hash) return 'antiguo';
    return null;
}

/**
 * Reconoce un carnet escaneado.
 * @returns {Promise<null | { memberId: string, proofKey: string|null, legacy: boolean }>}
 *   `legacy`: carnet de la versión anterior (solo sirve para elegir quién entra; no firma).
 */
export async function identifyBadge(scanned, { storage } = {}) {
    const code = normalizeBadgeScan(scanned);
    if (!isBadgeCode(code)) return null;
    for (const b of readBadgeVerifiers(storage)) {
        const it = Number(b.iterations) || BADGE_ITERATIONS;
        if (deriveOfflinePinDigest(code, b.salt, b.member_id, it) === b.hash) {
            return { memberId: String(b.member_id), proofKey: deriveOfflinePinDigest(code, `k:${b.salt}`, b.member_id, it), legacy: false };
        }
    }
    const legacyId = await findMemberIdByBadge(code, ls(storage)).catch(() => null);
    return legacyId ? { memberId: String(legacyId), proofKey: null, legacy: true } : null;
}

// ─── PIN de encargado sin consultar al servidor ──────────────────────────────

/**
 * Busca entre `candidateIds` a quién pertenece el PIN, con los verificadores del pasaporte.
 * No toca los contadores de bloqueo del servidor (antes se probaba el PIN contra todos los
 * encargados y cada error sumaba un fallo a cada uno).
 */
export function identifyPinOffline(pin, candidateIds, { storage } = {}) {
    const passport = readOfflinePassport(ls(storage));
    if (!isPassportValid(passport) || typeof pin !== 'string' || !pin) return null;
    for (const id of candidateIds) {
        const v = passport.verifiers?.[id];
        if (!v || v.noPin) continue;
        const it = v.iterations || 1000;
        if (deriveOfflinePinDigest(pin, v.salt, id, it) === v.hash) {
            return { memberId: String(id), proofKey: deriveOfflinePinDigest(pin, `k:${v.salt}`, id, it) };
        }
    }
    return null;
}

/** ¿Este empleado tiene huella de PIN en el pasaporte? (el dueño no la tiene, A-03) */
export function hasOfflinePinVerifier(memberId, storage) {
    const passport = readOfflinePassport(ls(storage));
    const v = passport?.verifiers?.[memberId];
    return Boolean(v && !v.noPin);
}

// ─── Bloqueo de la ventana de autorización ───────────────────────────────────

export function authPromptLockedFor(now = Date.now(), storage) {
    try {
        const rec = JSON.parse(ls(storage)?.getItem(AUTH_ATTEMPTS_KEY) || '{}');
        return rec.lockedUntil && rec.lockedUntil > now ? Math.ceil((rec.lockedUntil - now) / 1000) : 0;
    } catch {
        return 0;
    }
}

export function registerAuthPromptResult(ok, now = Date.now(), storage) {
    const store = ls(storage);
    try {
        if (ok) { store?.removeItem(AUTH_ATTEMPTS_KEY); return 0; }
        const rec = JSON.parse(store?.getItem(AUTH_ATTEMPTS_KEY) || '{}');
        const failed = (rec.failed || 0) + 1;
        if (failed >= 5) {
            const lockouts = (rec.lockouts || 0) + 1;
            const waitMs = Math.min(30_000 * (2 ** (lockouts - 1)), 15 * 60_000);
            store?.setItem(AUTH_ATTEMPTS_KEY, JSON.stringify({ failed: 0, lockouts, lockedUntil: now + waitMs }));
            return Math.ceil(waitMs / 1000);
        }
        store?.setItem(AUTH_ATTEMPTS_KEY, JSON.stringify({ ...rec, failed }));
        return 0;
    } catch {
        return 0;
    }
}

// ─── Crear y revocar carnets en el servidor ──────────────────────────────────

/** Crea (o regenera) el carnet de un empleado. Devuelve el código: se muestra UNA vez. */
export async function createMemberBadge(client, { session = null, memberId, storage } = {}) {
    const code = generateBadgeCode();
    const rec = deriveBadgeRecord(code, memberId);
    const { data, error } = await client.rpc('set_member_badge', {
        p_session: session, p_member_id: memberId, p_salt: rec.salt, p_hash: rec.hash,
        p_proof_key: rec.proofKey, p_iterations: rec.iterations,
    });
    if (error) throw new Error(error.message || 'No se pudo crear el carnet');
    revokeLegacyBadge(memberId, ls(storage));
    const createdAt = typeof data === 'string' ? data : new Date().toISOString();
    const list = readBadgeVerifiers(storage).filter((b) => String(b.member_id) !== String(memberId));
    list.push({ member_id: memberId, salt: rec.salt, hash: rec.hash, iterations: rec.iterations, created_at: createdAt });
    saveBadgeVerifiers(list, storage);
    await refreshBadgeVerifiers(client, { session, storage }).catch(() => null);
    return { code, createdAt };
}

export async function revokeServerBadge(client, { session = null, memberId, storage } = {}) {
    const { error } = await client.rpc('revoke_member_badge', { p_session: session, p_member_id: memberId });
    if (error) throw new Error(error.message || 'No se pudo revocar el carnet');
    revokeLegacyBadge(memberId, ls(storage));
    saveBadgeVerifiers(readBadgeVerifiers(storage).filter((b) => String(b.member_id) !== String(memberId)), storage);
    await refreshBadgeVerifiers(client, { session, storage }).catch(() => null);
}
