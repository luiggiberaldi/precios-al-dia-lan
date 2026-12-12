/**
 * rbacConfig.js — Configuración persistente y sincronizable de RBAC y Carnets (LAN + Nube + Local).
 *
 * Guarda en `localStorage['pda_rbac_config_v1']` (sincronizado automáticamente entre cajas LAN
 * vía `businessConfigSync.js`):
 *   - `rolePermissions`: matriz personalizada por rol (`ENCARGADO`, `INVENTARIO`, `CAJERO`).
 *     El rol `DUENO` siempre conserva todos los permisos para evitar bloqueos accidentales.
 *   - `memberOverrides`: `{ [memberId]: { allow: string[], deny: string[] } }`
 *   - `memberBadges`: `{ [memberId]: { hash: string, createdAt: string } }` (solo hashes PBKDF2)
 *   - `allowQuickAuth`: boolean (permitir autorización puntual con PIN o Carnet sin cerrar sesión)
 *   - `rolePacks`: `{ [packId]: { id, name, baseRole, allow: string[], deny: string[], updatedAt } }`
 *     Paquetes de rol (CASO-012): variantes con nombre de un rol base (p. ej. un cajero que además
 *     anula). Solo los crea el dueño; se eligen al crear o editar un empleado.
 *   - `memberPacks`: `{ [memberId]: packId }` — paquete asignado a cada empleado.
 *     Precedencia: excepción del empleado > paquete (si su rol coincide) > matriz del rol.
 *     El dueño siempre tiene todos los permisos. El servidor aplica la misma regla al anular
 *     (`nube_private.member_has_permission`, migración 030).
 *
 * @module security/rbacConfig
 */
import { generateBadgeCode, hashBadgeCode, verifyBadgeCode, isBadgeCode, normalizeBadgeScan } from './badgeToken';
import { notifyBusinessConfigChanged } from '../nube/businessConfigSync';

export const RBAC_CONFIG_KEY = 'pda_rbac_config_v1';
export const RBAC_UPDATED_EVENT = 'pda_rbac_updated';

const EMPTY_CONFIG = Object.freeze({
    rolePermissions: {},
    roleApprovalPermissions: {},
    memberOverrides: {},
    memberBadges: {},
    allowQuickAuth: true,
    rolePacks: {},
    memberPacks: {},
    countModes: { roles: {}, members: {} },
    knownPermissions: [],
});

/**
 * Permisos nuevos que deben venir activos de fábrica para ciertos roles incluso
 * si el dueño ya había personalizado la matriz de ese rol antes de esta actualización.
 */
const DEFAULT_ON_MIGRATION_PERMS = Object.freeze([
    Object.freeze({
        permission: 'sales.remove_cart_item',
        roles: Object.freeze(['ENCARGADO', 'CAJERO']),
    }),
    Object.freeze({
        permission: 'inventory.view_stock',
        roles: Object.freeze(['ENCARGADO', 'INVENTARIO', 'CAJERO']),
    }),
]);

const MIGRATION_PERM_KEYS = Object.freeze(DEFAULT_ON_MIGRATION_PERMS.map((m) => m.permission));

function getStorage(storage) {
    if (storage) return storage;
    try {
        return typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    } catch {
        return null;
    }
}

export function readRbacConfig(storage) {
    const ls = getStorage(storage);
    if (!ls) return { ...EMPTY_CONFIG };
    try {
        const raw = ls.getItem(RBAC_CONFIG_KEY);
        if (!raw) return { ...EMPTY_CONFIG };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return { ...EMPTY_CONFIG };
        const rawRolePermissions = parsed.rolePermissions && typeof parsed.rolePermissions === 'object' ? { ...parsed.rolePermissions } : {};
        const roleApprovalPermissions = parsed.roleApprovalPermissions && typeof parsed.roleApprovalPermissions === 'object' ? parsed.roleApprovalPermissions : {};
        const knownPermissions = Array.isArray(parsed.knownPermissions) ? parsed.knownPermissions : [];

        for (const { permission, roles } of DEFAULT_ON_MIGRATION_PERMS) {
            if (knownPermissions.includes(permission)) continue;
            for (const role of roles) {
                const customList = rawRolePermissions[role];
                if (!Array.isArray(customList) || customList.includes(permission)) continue;
                const approvalList = roleApprovalPermissions[role];
                if (Array.isArray(approvalList) && approvalList.includes(permission)) continue;
                rawRolePermissions[role] = [...customList, permission];
            }
        }

        return {
            rolePermissions: rawRolePermissions,
            roleApprovalPermissions,
            memberOverrides: parsed.memberOverrides && typeof parsed.memberOverrides === 'object' ? parsed.memberOverrides : {},
            memberBadges: parsed.memberBadges && typeof parsed.memberBadges === 'object' ? parsed.memberBadges : {},
            allowQuickAuth: parsed.allowQuickAuth !== false,
            rolePacks: parsed.rolePacks && typeof parsed.rolePacks === 'object' ? parsed.rolePacks : {},
            memberPacks: parsed.memberPacks && typeof parsed.memberPacks === 'object' ? parsed.memberPacks : {},
            countModes: {
                roles: parsed.countModes?.roles && typeof parsed.countModes.roles === 'object' ? parsed.countModes.roles : {},
                members: parsed.countModes?.members && typeof parsed.countModes.members === 'object' ? parsed.countModes.members : {},
            },
            knownPermissions,
        };
    } catch {
        return { ...EMPTY_CONFIG };
    }
}

export function saveRbacConfig(config, storage) {
    const ls = getStorage(storage);
    if (!ls) return;
    try {
        ls.setItem(RBAC_CONFIG_KEY, JSON.stringify(config));
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(RBAC_UPDATED_EVENT));
        }
        notifyBusinessConfigChanged();
    } catch (e) {
        console.warn('[rbacConfig] No se pudo guardar la configuración RBAC:', e);
    }
}

/** Personaliza un permiso concreto de un rol (`ENCARGADO`, `INVENTARIO`, `CAJERO`). */
export function setRolePermission(role, permission, allowed, defaultPermissionsSet, storage) {
    if (!role || role === 'DUENO' || !permission) return;
    const cfg = readRbacConfig(storage);
    const currentList = Array.isArray(cfg.rolePermissions[role])
        ? [...cfg.rolePermissions[role]]
        : Array.from(defaultPermissionsSet || []);
    const set = new Set(currentList);
    if (allowed) set.add(permission);
    else set.delete(permission);

    saveRbacConfig({
        ...cfg,
        rolePermissions: {
            ...cfg.rolePermissions,
            [role]: [...set],
        },
        knownPermissions: [...new Set([...(cfg.knownPermissions || []), ...MIGRATION_PERM_KEYS])],
    }, storage);
}

/**
 * Define el modo de un permiso en un rol (`allow` = libre, `approval` = pide carnet/PIN, `deny` = oculto).
 */
export function setRolePermissionMode(role, permission, mode, defaultPermissionsSet, defaultApprovalSet, storage) {
    if (!role || role === 'DUENO' || !permission) return;
    if (!['allow', 'approval', 'deny'].includes(mode)) return;
    const cfg = readRbacConfig(storage);

    const currentAllow = Array.isArray(cfg.rolePermissions[role])
        ? [...cfg.rolePermissions[role]]
        : Array.from(defaultPermissionsSet || []);
    const allowSet = new Set(currentAllow);

    const currentApproval = Array.isArray(cfg.roleApprovalPermissions[role])
        ? [...cfg.roleApprovalPermissions[role]]
        : Array.from(defaultApprovalSet || []);
    const approvalSet = new Set(currentApproval);

    if (mode === 'allow') {
        allowSet.add(permission);
        approvalSet.delete(permission);
    } else if (mode === 'approval') {
        allowSet.delete(permission);
        approvalSet.add(permission);
    } else {
        allowSet.delete(permission);
        approvalSet.delete(permission);
    }

    saveRbacConfig({
        ...cfg,
        rolePermissions: {
            ...cfg.rolePermissions,
            [role]: [...allowSet],
        },
        roleApprovalPermissions: {
            ...cfg.roleApprovalPermissions,
            [role]: [...approvalSet],
        },
        knownPermissions: [...new Set([...(cfg.knownPermissions || []), ...MIGRATION_PERM_KEYS])],
    }, storage);
}

/** Restaura la matriz de permisos de todos los roles a los valores recomendados de fábrica. */
export function resetRolePermissions(storage) {
    const cfg = readRbacConfig(storage);
    saveRbacConfig({
        ...cfg,
        rolePermissions: {},
        roleApprovalPermissions: {},
    }, storage);
}

/** Activa o desactiva la autorización puntual con PIN o Carnet en caja. */
export function setAllowQuickAuth(enabled, storage) {
    const cfg = readRbacConfig(storage);
    saveRbacConfig({
        ...cfg,
        allowQuickAuth: Boolean(enabled),
    }, storage);
}

/** Obtiene los overrides `{ allow, deny }` guardados para un miembro por ID (UUID o número). */
export function getMemberOverrides(memberId, storage) {
    if (memberId === null || memberId === undefined) return null;
    const cfg = readRbacConfig(storage);
    const entry = cfg.memberOverrides[String(memberId)];
    if (!entry || typeof entry !== 'object') return null;
    return {
        allow: Array.isArray(entry.allow) ? entry.allow : [],
        deny: Array.isArray(entry.deny) ? entry.deny : [],
    };
}

/** Guarda una excepción puntual (permitir/denegar) para un miembro específico. */
export function setMemberPermissionOverride(memberId, permission, nextAllowed, baseAllowed, storage) {
    if (memberId === null || memberId === undefined || !permission) return;
    const key = String(memberId);
    const cfg = readRbacConfig(storage);
    const prev = cfg.memberOverrides[key] || { allow: [], deny: [] };
    const allow = new Set(Array.isArray(prev.allow) ? prev.allow : []);
    const deny = new Set(Array.isArray(prev.deny) ? prev.deny : []);
    allow.delete(permission);
    deny.delete(permission);
    if (nextAllowed && !baseAllowed) allow.add(permission);
    if (!nextAllowed && baseAllowed) deny.add(permission);

    const nextOverrides = { ...cfg.memberOverrides };
    if (allow.size === 0 && deny.size === 0) {
        delete nextOverrides[key];
    } else {
        nextOverrides[key] = { allow: [...allow], deny: [...deny] };
    }
    saveRbacConfig({ ...cfg, memberOverrides: nextOverrides }, storage);
}

/** Genera (o regenera) un carnet de barras/QR para cualquier miembro (LAN/Nube o local). */
export async function generateMemberBadge(memberId, storage) {
    if (memberId === null || memberId === undefined) {
        throw new Error('ID de empleado inválido');
    }
    const key = String(memberId);
    const code = generateBadgeCode();
    const hash = await hashBadgeCode(code);
    const createdAt = new Date().toISOString();
    const cfg = readRbacConfig(storage);
    saveRbacConfig({
        ...cfg,
        memberBadges: {
            ...cfg.memberBadges,
            [key]: { hash, createdAt },
        },
    }, storage);
    return { code, hash, createdAt };
}

/** Revoca el carnet de un miembro (queda inválido al instante en todas las cajas). */
export function revokeMemberBadge(memberId, storage) {
    if (memberId === null || memberId === undefined) return;
    const key = String(memberId);
    const cfg = readRbacConfig(storage);
    if (!cfg.memberBadges[key]) return;
    const nextBadges = { ...cfg.memberBadges };
    delete nextBadges[key];
    saveRbacConfig({ ...cfg, memberBadges: nextBadges }, storage);
}

/** ¿Este miembro tiene un carnet activo guardado? */
export function hasMemberBadge(memberId, storage) {
    if (memberId === null || memberId === undefined) return false;
    const cfg = readRbacConfig(storage);
    return Boolean(cfg.memberBadges[String(memberId)]?.hash);
}

/** Busca qué miembro (ID string) corresponde a un carnet escaneado (`PDA-...`). */
export async function findMemberIdByBadge(scannedCode, storage) {
    const normalized = normalizeBadgeScan(scannedCode);
    if (!isBadgeCode(normalized)) return null;
    const cfg = readRbacConfig(storage);
    const entries = Object.entries(cfg.memberBadges || {});
    for (const [memberId, info] of entries) {
        if (!info?.hash) continue;
        if (await verifyBadgeCode(normalized, info.hash)) {
            return memberId;
        }
    }
    return null;
}

// ─── Paquetes de rol (CASO-012) ──────────────────────────────────────────────

export const PACK_BASE_ROLES = Object.freeze(['ENCARGADO', 'INVENTARIO', 'CAJERO']);

function newPackId() {
    if (globalThis.crypto?.randomUUID) return `pack_${globalThis.crypto.randomUUID().slice(0, 8)}`;
    return `pack_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Paquetes guardados (todos, o solo los de un rol base). */
export function listRolePacks(baseRole = null, storage) {
    const packs = Object.values(readRbacConfig(storage).rolePacks || {}).filter((p) => p && p.id && p.name);
    return (baseRole ? packs.filter((p) => p.baseRole === baseRole) : packs)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
}

/**
 * Crea o edita un paquete. `allow` / `deny` son los cambios respecto al rol base
 * (permisos extra que da y permisos del rol que quita). Devuelve el paquete guardado.
 */
export function saveRolePack({ id = null, name, baseRole, allow = [], deny = [] }, storage) {
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!cleanName) throw new Error('Ponle un nombre al paquete');
    if (!PACK_BASE_ROLES.includes(baseRole)) throw new Error('Rol base inválido');
    const cfg = readRbacConfig(storage);
    const dup = Object.values(cfg.rolePacks).find((p) => p.id !== id && String(p.name).toLowerCase() === cleanName.toLowerCase());
    if (dup) throw new Error('Ya hay un paquete con ese nombre');
    const packId = id || newPackId();
    const allowSet = [...new Set(allow)].filter(Boolean);
    const denySet = [...new Set(deny)].filter((p) => p && !allowSet.includes(p));
    const pack = { id: packId, name: cleanName, baseRole, allow: allowSet, deny: denySet, updatedAt: new Date().toISOString() };
    // Si cambió el rol base, los empleados de otro rol dejan de usarlo.
    const memberPacks = { ...cfg.memberPacks };
    saveRbacConfig({ ...cfg, rolePacks: { ...cfg.rolePacks, [packId]: pack }, memberPacks }, storage);
    return pack;
}

/** Borra un paquete; quienes lo tenían vuelven a los permisos de su rol. */
export function deleteRolePack(packId, storage) {
    const cfg = readRbacConfig(storage);
    if (!cfg.rolePacks[packId]) return;
    const rolePacks = { ...cfg.rolePacks };
    delete rolePacks[packId];
    const memberPacks = Object.fromEntries(Object.entries(cfg.memberPacks).filter(([, p]) => p !== packId));
    saveRbacConfig({ ...cfg, rolePacks, memberPacks }, storage);
}

/** Asigna (o quita, con null) el paquete de un empleado. */
export function assignMemberPack(memberId, packId, storage) {
    if (memberId === null || memberId === undefined) return;
    const key = String(memberId);
    const cfg = readRbacConfig(storage);
    const memberPacks = { ...cfg.memberPacks };
    if (packId && cfg.rolePacks[packId]) memberPacks[key] = packId;
    else delete memberPacks[key];
    if (JSON.stringify(memberPacks) === JSON.stringify(cfg.memberPacks)) return;
    saveRbacConfig({ ...cfg, memberPacks }, storage);
}

/** Paquete vigente de un empleado (solo si su rol actual es el rol base del paquete). */
export function getMemberPack(memberId, role = null, storage) {
    if (memberId === null || memberId === undefined) return null;
    const cfg = readRbacConfig(storage);
    const pack = cfg.rolePacks[cfg.memberPacks[String(memberId)]];
    if (!pack) return null;
    if (role && pack.baseRole !== role) return null;
    return pack;
}

/** Cuántos empleados usan cada paquete: { packId: n }. */
export function countPackMembers(storage) {
    const out = {};
    for (const p of Object.values(readRbacConfig(storage).memberPacks)) out[p] = (out[p] || 0) + 1;
    return out;
}

const VALID_COUNT_MODES = new Set(['blind', 'visible']);

function normalizeCountRole(role) {
    const r = String(role || '').trim().toUpperCase();
    if (r === 'ADMIN' || r === 'DUENO' || r === 'DUEÑO' || r === 'OWNER') return 'DUENO';
    if (r === 'ADMINISTRADOR' || r === 'ENCARGADO' || r === 'SUPERVISOR') return 'ENCARGADO';
    if (r === 'INVENTARIO' || r === 'ALMACENISTA') return 'INVENTARIO';
    return 'CAJERO';
}

/** Modo de conteo configurado para un puesto (`blind` por defecto para puestos no-jefe). */
export function getRoleCountMode(role, storage) {
    const norm = normalizeCountRole(role);
    if (norm === 'DUENO') return 'visible';
    const cfg = readRbacConfig(storage);
    const saved = cfg.countModes?.roles?.[norm];
    return VALID_COUNT_MODES.has(saved) ? saved : 'blind';
}

/** Cambia el modo de conteo (`blind` | `visible`) de un puesto que no sea Dueño. */
export function setRoleCountMode(role, mode, storage) {
    const norm = normalizeCountRole(role);
    if (norm === 'DUENO' || !VALID_COUNT_MODES.has(mode)) return;
    const cfg = readRbacConfig(storage);
    saveRbacConfig({
        ...cfg,
        countModes: {
            roles: { ...(cfg.countModes?.roles || {}), [norm]: mode },
            members: { ...(cfg.countModes?.members || {}) },
        },
    }, storage);
}

/** Modo de conteo efectivo de un empleado (`DUENO` siempre `visible`; prioridad: empleado > puesto > `blind`). */
export function getMemberCountMode(userOrMember, storage) {
    if (!userOrMember) return 'visible';
    const roleRaw = typeof userOrMember === 'string'
        ? userOrMember
        : (userOrMember.rol || userOrMember.role || '');
    const norm = normalizeCountRole(roleRaw);
    if (norm === 'DUENO') return 'visible';
    const cfg = readRbacConfig(storage);
    const id = typeof userOrMember === 'object' ? (userOrMember.id ?? userOrMember.memberId ?? null) : null;
    if (id !== null && id !== undefined) {
        const memberSaved = cfg.countModes?.members?.[String(id)];
        if (VALID_COUNT_MODES.has(memberSaved)) return memberSaved;
    }
    const roleSaved = cfg.countModes?.roles?.[norm];
    return VALID_COUNT_MODES.has(roleSaved) ? roleSaved : 'blind';
}

/** Cambia el modo de conteo (`blind` | `visible`) para un empleado específico. */
export function setMemberCountMode(memberId, mode, storage) {
    if (memberId === null || memberId === undefined || !VALID_COUNT_MODES.has(mode)) return;
    const cfg = readRbacConfig(storage);
    saveRbacConfig({
        ...cfg,
        countModes: {
            roles: { ...(cfg.countModes?.roles || {}) },
            members: { ...(cfg.countModes?.members || {}), [String(memberId)]: mode },
        },
    }, storage);
}
