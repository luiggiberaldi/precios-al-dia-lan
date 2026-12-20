/**
 * Autorización puntual de un encargado en modo Nube / LAN (CASO-011): carnet o PIN, con o sin
 * conexión con la Caja Principal. La usa `PermissionPinPrompt`.
 *
 * Reglas:
 *   · Carnet: se reconoce en la caja con los verificadores (pasaporte o caché). Sirve sin red.
 *     Un carnet de la versión anterior solo sirve si la acción no necesita firma.
 *   · PIN: primero se busca en la caja a quién pertenece (huellas del pasaporte), sin tocar los
 *     contadores del servidor. Si hay red se confirma con ese empleado en el servidor; si no, se
 *     usa la prueba sin conexión. El dueño (sin huella en las cajas) autoriza con PIN solo en
 *     línea; sin conexión, con su carnet.
 *   · 5 errores seguidos en esta caja → espera de 30 s que crece hasta 15 min.
 *
 * Con `keepCredential` (anular) devuelve `credential` para firmar la acción:
 *   { method: 'badge' | 'pin', memberId, name, proofKey }  o  { method: 'session', token, memberId, name }.
 */
import * as svc from './accountService';
import { isNetworkError } from './stockService';
import { readOfflinePassport } from '../lan/offlinePassport';
import { isBadgeCode } from '../security/badgeToken';
import { can as canPerm } from '../security/permissions';
import {
    authPromptLockedFor, registerAuthPromptResult, identifyBadge, identifyPinOffline, hasOfflinePinVerifier, refreshBadgeVerifiers,
} from './badgeAuth';

async function loadMembers(client, deps) {
    const listTeam = deps.listTeam ?? ((c) => svc.listTeam(c));
    try {
        const team = await listTeam(client);
        if (Array.isArray(team) && team.length) return { members: team, online: true };
    } catch {
        /* sin conexión: pasaporte */
    }
    const passport = (deps.readPassport ?? (() => readOfflinePassport()))();
    return { members: Array.isArray(passport?.members) ? passport.members : [], online: false };
}

function summary(m) {
    return { id: m.id, nombre: m.display_name, rol: svc.toAppRole(m.role) };
}

export async function authorizeNube(rawValue, requiredPermission, { client, keepCredential = false, storage, ...deps } = {}) {
    const value = String(rawValue ?? '').trim();
    if (!value) return { ok: false, error: 'Ingresa un PIN o escanea un carnet' };
    const lockSecs = authPromptLockedFor(Date.now(), storage);
    if (lockSecs) return { ok: false, error: `Demasiados intentos. Espera ${lockSecs} segundos.` };

    const fail = (error) => {
        const wait = registerAuthPromptResult(false, Date.now(), storage);
        return { ok: false, error: wait ? `${error}. Demasiados intentos: espera ${wait} segundos.` : error };
    };

    const loaded = await loadMembers(client, deps);
    const members = loaded.members.filter((m) => m && m.active !== false);
    const eligible = members.filter((m) => canPerm(summary(m), requiredPermission, { requireLogin: true }));
    if (!eligible.length) return { ok: false, error: 'No hay usuarios activos con permiso para autorizar esta acción' };

    const loginWithPin = deps.loginWithPin ?? ((id, pin) => svc.loginWithPin(client, id, pin));
    const logoutMember = deps.logoutMember ?? ((tok) => svc.logoutMember(client, tok));

    // 1) Carnet
    if (isBadgeCode(value)) {
        if (loaded.online && client) {
            await refreshBadgeVerifiers(client, { storage }).catch(() => null);
        }
        const found = await identifyBadge(value, { storage });
        if (!found) return fail('Carnet no reconocido o revocado');
        const who = eligible.find((m) => String(m.id) === found.memberId);
        if (!who) {
            const known = members.find((m) => String(m.id) === found.memberId);
            return fail(known ? `${known.display_name} no tiene permiso para ${requiredPermission}` : 'Ese carnet no es de un empleado activo');
        }
        if (found.legacy) {
            return { ok: false, error: 'Este carnet es de la versión anterior. Pide al dueño que lo vuelva a generar en Equipo.' };
        }
        registerAuthPromptResult(true, Date.now(), storage);
        return {
            ok: true,
            authorizer: summary(who),
            method: 'badge',
            ...(keepCredential ? { credential: { method: 'badge', memberId: String(who.id), name: who.display_name, proofKey: found.proofKey } } : {}),
        };
    }

    // 2) PIN: ¿de quién es? (en la caja, sin sumar fallos en el servidor)
    const eligibleIds = eligible.map((m) => String(m.id));
    const local = identifyPinOffline(value, eligibleIds, { storage });
    if (local) {
        const who = eligible.find((m) => String(m.id) === local.memberId);
        try {
            const ses = await loginWithPin(who.id, value);
            registerAuthPromptResult(true, Date.now(), storage);
            if (keepCredential && ses?.token) {
                return { ok: true, authorizer: summary(who), method: 'pin', credential: { method: 'session', token: ses.token, memberId: String(who.id), name: who.display_name } };
            }
            if (ses?.token) await Promise.resolve(logoutMember(ses.token)).catch(() => {});
        } catch (e) {
            if (!(isNetworkError(e) || isNetworkError(e?.cause))) {
                return { ok: false, error: svc.toNubeError ? svc.toNubeError(e).message : (e?.message || 'No se pudo autorizar') };
            }
            registerAuthPromptResult(true, Date.now(), storage);
            return {
                ok: true,
                authorizer: summary(who),
                method: 'pin',
                ...(keepCredential ? { credential: { method: 'pin', memberId: String(who.id), name: who.display_name, proofKey: local.proofKey } } : {}),
            };
        }
        return { ok: true, authorizer: summary(who), method: 'pin' };
    }

    // 3) Quienes no tienen huella en esta caja (el dueño): solo en línea.
    const onlineOnly = eligible.filter((m) => !hasOfflinePinVerifier(String(m.id), storage));
    let sawNetwork = false;
    for (const who of onlineOnly) {
        try {
            const ses = await loginWithPin(who.id, value);
            registerAuthPromptResult(true, Date.now(), storage);
            if (keepCredential && ses?.token) {
                return { ok: true, authorizer: summary(who), method: 'pin', credential: { method: 'session', token: ses.token, memberId: String(who.id), name: who.display_name } };
            }
            if (ses?.token) await Promise.resolve(logoutMember(ses.token)).catch(() => {});
            return { ok: true, authorizer: summary(who), method: 'pin' };
        } catch (e) {
            if (isNetworkError(e) || isNetworkError(e?.cause)) { sawNetwork = true; break; }
        }
    }
    if (sawNetwork) {
        return fail('PIN no reconocido en esta caja. Sin conexión, el dueño autoriza con su carnet');
    }
    return fail('PIN incorrecto o sin permiso para autorizar');
}
