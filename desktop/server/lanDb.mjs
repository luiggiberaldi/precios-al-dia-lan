/**
 * Motor de base de datos local para Precios al Día LAN.
 *
 * Ejecuta Postgres real en disco (o en memoria para pruebas) mediante PGlite,
 * aplicando exactamente las mismas migraciones SQL de `supabase/nube/migrations`
 * más un esquema interno `lan_auth` para usuarios, sesiones, códigos de
 * vinculación y metadatos del servidor local.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parsePromoCode } from './promoCodes.mjs';
import { evaluatePlanFeatures, normalizePackageTier } from './planFeaturesCore.mjs';

const scryptAsync = promisify(crypto.scrypt);
export const DEFAULT_LAN_MASTER_KEY = '24457713';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let LAN_APP_VERSION = null;
try {
    const pkgPath = path.resolve(__dirname, '../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg?.version) LAN_APP_VERSION = String(pkg.version);
} catch {
    LAN_APP_VERSION = null;
}

const SUPABASE_SHIM = `
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists auth;
create table if not exists auth.users (
    id uuid primary key,
    email text,
    is_anonymous boolean not null default false
);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const LAN_AUTH_PRE_SCHEMA = `
create schema if not exists lan_auth;
create table if not exists lan_auth.applied_migrations (
    filename text primary key,
    applied_at timestamptz not null default now()
);
create table if not exists lan_auth.owner_credentials (
    user_id uuid primary key references auth.users(id) on delete cascade,
    email text not null unique,
    password_hash text not null,
    created_at timestamptz not null default now()
);
create table if not exists lan_auth.sessions (
    token text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    is_anonymous boolean not null default false,
    created_at timestamptz not null default now()
);
create table if not exists lan_auth.meta (
    key text primary key,
    value jsonb not null,
    updated_at timestamptz not null default now()
);
`;

const LAN_AUTH_POST_SCHEMA = `
create table if not exists lan_auth.pairing_codes (
    code text primary key,
    account_id uuid references public.accounts(id) on delete cascade,
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    used_at timestamptz
);
create table if not exists lan_auth.offline_pin_verifiers (
    member_id uuid primary key references public.account_members(id) on delete cascade,
    salt text not null,
    hash text not null,
    no_pin boolean not null default false,
    iterations integer not null default 1000,
    updated_at timestamptz not null default now()
);
-- A-02 (auditoría 2026-11-30): las sesiones del dueño vencen. Las de cada equipo
-- (anónimas) no llevan fecha. kind: 'owner' (se renueva con el uso) o 'pairing' (fija).
alter table lan_auth.sessions add column if not exists expires_at timestamptz;
alter table lan_auth.sessions add column if not exists kind text;
update lan_auth.sessions set expires_at = now() + interval '30 minutes'
 where is_anonymous = false and expires_at is null;
delete from lan_auth.sessions where expires_at is not null and expires_at <= now();
-- CASO-011: llave de la prueba de PIN sin conexión (solo queda en la Caja Principal). Con ella el
-- servidor comprueba una anulación autorizada con PIN en una caja sin conexión.
alter table lan_auth.offline_pin_verifiers add column if not exists proof_key text;
create or replace function nube_private.offline_pin_proof_key(p_member uuid)
returns text language sql stable security definer set search_path = public as $fn$
    select v.proof_key from lan_auth.offline_pin_verifiers v
     where v.member_id = p_member and not v.no_pin and v.proof_key is not null;
$fn$;
revoke all on function nube_private.offline_pin_proof_key(uuid) from public, anon, authenticated;
`;

// A-02: sesión de dueño = 30 min sin uso (se renueva sola mientras se usa).
// A-01: la sesión que entrega el código de vinculación dura 15 min fijos y no se renueva.
const OWNER_SESSION_IDLE_MINUTES = 30;
const OWNER_SESSION_INSERT_SQL = `insert into lan_auth.sessions (token, user_id, is_anonymous, kind, expires_at)
    values ($1, $2, false, 'owner', now() + interval '${OWNER_SESSION_IDLE_MINUTES} minutes')`;
const PAIRING_SESSION_INSERT_SQL = `insert into lan_auth.sessions (token, user_id, is_anonymous, kind, expires_at)
    values ($1, $2, false, 'pairing', now() + interval '15 minutes')`;

// A-01: intentos del código de vinculación. 5 fallos seguidos desde un mismo equipo → espera
// creciente (30 s … 15 min). 20 fallos en total → se anulan todos los códigos vivos.
const PAIRING_FAILS_PER_KEY = 5;
const PAIRING_GLOBAL_FAILS_BURN = 20;

// A-03: vueltas de la huella del PIN sin conexión (antes 1000). Las huellas viejas
// guardan sus propias vueltas y se renuevan solas en el próximo login con PIN en línea.
export const OFFLINE_PIN_ITERATIONS = 20000;

// Misma clave pública RSA que src/security/tokenCrypto.js (Estación Maestra)
const DEFAULT_PUBLIC_KEY_JWK = {
    kty: 'RSA',
    n: 'ofTKHxHipZ4Yyl_c2QV2qYfOkywQ3XbqHS34XhtC4h6zn2eVcNYzGAh_OhB1TaSqIGIfpw3FgiY8tqAoR_YqcxkzVSz_00U0gNmLBpBwx6sz54tiWMclAJgcYC_7J6qkm0QpdktfH4JO0VEcnpSbclzF0s4bkk1dA-AiTTsCuIf-YlgWXOCennuO7scjvB4pdXxYRHM2Kep47EDL1rQ54VC5e7FVRQo4PIOTcteyMOVr1QqETrkWdQ74VNcooYhL5Ms7KJYKSZ--Nc-TTxuOxN3Z2RiYh5PFbjEMVjSFwdqD8mGiE1OSvbzKg7KHOwyFYPtJ6LsKgWDSFYQgB69QIw',
    e: 'AQAB',
};

// Tolerancia benigna (15 min) para ajustes menores del reloj del sistema o NTP.
const CLOCK_DRIFT_TOLERANCE_MS = 15 * 60 * 1000;
const CLOCK_HWM_PERSIST_INTERVAL_MS = 5 * 60 * 1000;
const MAX_UNVERIFIED_TRIAL_DAYS = 31;

/**
 * Verifica criptográficamente un token de licencia RSA (.pdalic) y extrae sus campos autoritativos.
 * Usado tanto al activar licencia en vivo como al restaurar un respaldo para impedir
 * la falsificación editando `tables.account_licenses` en el JSON del respaldo.
 */
function verifySignedLicenseTokenPayload(
    token,
    publicKeyJwk = DEFAULT_PUBLIC_KEY_JWK,
    { expectedAccountId = null, expectedLanId = null, effectiveNowMs = Date.now(), allowExpired = false } = {},
) {
    if (typeof token !== 'string' || !token.includes('.')) {
        throw Object.assign(new Error('Token de licencia inválido.'), { status: 400 });
    }
    const parts = token.trim().split('.');
    if (parts.length !== 2) {
        throw Object.assign(new Error('Formato de token de licencia inválido.'), { status: 400 });
    }

    let payload;
    try {
        const payloadStr = Buffer.from(parts[0], 'base64').toString('utf8');
        const signatureBuf = Buffer.from(parts[1], 'base64');
        const pubKey = crypto.createPublicKey({ key: publicKeyJwk, format: 'jwk' });
        const valid = crypto.verify('RSA-SHA256', Buffer.from(payloadStr, 'utf8'), pubKey, signatureBuf);
        if (!valid) {
            throw new Error('Firma RSA inválida');
        }
        payload = JSON.parse(payloadStr);
    } catch (err) {
        throw Object.assign(new Error(err?.message || 'No se pudo validar la firma de la licencia.'), { status: 400 });
    }

    // A-04: la licencia debe decir para qué negocio (accountId) o servidor (lanId) es,
    // y traer fecha de vencimiento salvo que sea perpetua de forma explícita.
    const boundAccount = payload?.accountId ?? payload?.account_id ?? null;
    const boundLan = payload?.lanId ?? payload?.lan_id ?? null;
    if (!boundAccount && !boundLan) {
        throw Object.assign(new Error('Esta licencia no dice para qué negocio es. Pide una nueva con el código de tu negocio.'), { status: 400 });
    }
    if (boundLan && expectedLanId && String(boundLan) !== String(expectedLanId)) {
        throw Object.assign(new Error('Esta licencia es de otra Caja Principal.'), { status: 400 });
    }
    if (boundAccount && expectedAccountId) {
        const normalizedBoundAccount = String(boundAccount).trim().replace(/^PDL-/i, '').toLowerCase();
        if (normalizedBoundAccount !== String(expectedAccountId).trim().toLowerCase()) {
            throw Object.assign(new Error('Esta licencia es de otro negocio.'), { status: 400 });
        }
    }

    const expRaw = payload?.expiresAt ?? payload?.expires_at ?? null;
    if (expRaw && !Number.isFinite(Date.parse(expRaw))) {
        throw Object.assign(new Error('La fecha de vencimiento de la licencia no es válida.'), { status: 400 });
    }
    if (!expRaw && payload?.perpetual !== true) {
        throw Object.assign(new Error('Esta licencia no trae fecha de vencimiento.'), { status: 400 });
    }
    if (!allowExpired && expRaw && Date.parse(expRaw) <= effectiveNowMs) {
        throw Object.assign(new Error('Esta licencia ya está vencida.'), { status: 400 });
    }

    const maxCajas = Math.max(1, Math.min(100, Number(payload?.maxCajas ?? payload?.max_cajas ?? 5) || 5));
    const maxSedes = Math.max(1, Math.min(50, Number(payload?.maxSedes ?? payload?.max_sedes ?? 2) || 2));
    const status = ['trial', 'active', 'suspended'].includes(payload?.status) ? payload.status : 'active';
    const rawReason = payload?.reason ?? payload?.suspensionReason ?? payload?.suspension_reason ?? null;
    const reason = (status === 'suspended' && typeof rawReason === 'string' && rawReason.trim())
        ? rawReason.trim().slice(0, 120)
        : null;
    const issuedAtRaw = payload?.issuedAt ?? payload?.issued_at ?? null;
    const issuedAtMs = (issuedAtRaw && Number.isFinite(Date.parse(issuedAtRaw)))
        ? Date.parse(issuedAtRaw)
        : null;
    const tier = normalizePackageTier(payload?.tier);
    const supportRaw = payload?.supportExpiresAt ?? payload?.support_expires_at ?? null;
    const supportExpiresAt = (typeof supportRaw === 'string' && supportRaw.trim() && Number.isFinite(Date.parse(supportRaw.trim())))
        ? new Date(Date.parse(supportRaw.trim())).toISOString()
        : null;

    return {
        boundAccount,
        boundLan,
        status,
        reason,
        tier,
        supportExpiresAt,
        issuedAt: issuedAtMs !== null ? new Date(issuedAtMs).toISOString() : null,
        issuedAtMs,
        maxCajas,
        maxSedes,
        expiresAt: expRaw,
        perpetual: payload?.perpetual === true,
    };
}

function sha256HexNode(str) {
    return crypto.createHash('sha256').update(String(str ?? ''), 'utf8').digest('hex');
}

function deriveOfflinePinDigestNode(pin, salt, memberId, iterations = 1000) {
    let hash = sha256HexNode(`${salt}:${memberId}:${pin}`);
    for (let i = 1; i < iterations; i += 1) {
        hash = sha256HexNode(`${hash}:${salt}`);
    }
    return hash;
}

const ALLOWED_TABLES = new Set([
    'accounts',
    'account_licenses',
    'sedes',
    'account_members',
    'account_devices',
    'account_records',
    'account_sync_state',
    'stock_levels',
    'stock_movements',
    'sales',
    'stock_discrepancies',
    'customer_movements',
    'customer_balances',
    'supplier_movements',
    'supplier_balances',
    'cash_shifts',
    'shared_cash_shifts',
]);

const MUTATING_RPCS = new Set([
    'process_checkout',
    'process_void',
    'process_stock_movements',
    'push_records',
    'push_records_v2',
    'open_shared_cash_shift',
    'close_shared_cash_shift',
    'push_customer_movements',
    'push_supplier_movements',
    'reset_account',
    'register_device',
    'assign_device',
    'team_rename_device',
    'revoke_device',
    'team_revoke_device',
    'upsert_member',
    'team_upsert_member',
    'member_change_own_pin',
    'owner_set_own_pin',
    'resolve_discrepancy',
    'create_sede',
    'create_account',
    'set_member_badge',
    'revoke_member_badge',
    'process_void_authorized',
]);

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;
const JSON_EXTRACT_RE = /^([a-z_][a-z0-9_]*):([a-z_][a-z0-9_]*)->>([a-z_][a-z0-9_]*)$/;
const ALIAS_COL_RE = /^([a-z_][a-z0-9_]*):([a-z_][a-z0-9_]*)$/;

const toIso = (v) => String(v).replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
const TIMESTAMP_AS_TEXT = { 1184: toIso, 1114: toIso };

function sqlIdent(name) {
    if (typeof name !== 'string' || !IDENT_RE.test(name)) {
        throw new Error(`Identificador SQL inválido: ${name}`);
    }
    return name;
}

function parseSelectList(selectStr) {
    const raw = String(selectStr || '*').trim();
    if (!raw || raw === '*') return '*';
    return raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((token) => {
            if (token === '*') return '*';
            const jsonMatch = token.match(JSON_EXTRACT_RE);
            if (jsonMatch) {
                const [, alias, col, jsonKey] = jsonMatch;
                return `${col}->>'${jsonKey}' as ${alias}`;
            }
            const aliasMatch = token.match(ALIAS_COL_RE);
            if (aliasMatch) {
                const [, alias, col] = aliasMatch;
                return `${col} as ${alias}`;
            }
            return sqlIdent(token);
        })
        .join(', ');
}

async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = (await scryptAsync(String(password), salt, 64)).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

async function verifyPassword(password, stored) {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hex] = parts;
    const expected = Buffer.from(hex, 'hex');
    const actual = await scryptAsync(String(password), salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
}

function resolveDefaultMigrationsDir() {
    const candidates = [
        path.resolve(__dirname, '../../supabase/nube/migrations'),
        process.resourcesPath ? path.resolve(process.resourcesPath, 'migrations') : null,
    ].filter(Boolean);
    for (const dir of candidates) {
        if (fs.existsSync(dir)) return dir;
    }
    return candidates[0];
}

export async function createLanDb({
    dataDir = null,
    migrationsDir = resolveDefaultMigrationsDir(),
} = {}) {
    if (dataDir) {
        fs.mkdirSync(dataDir, { recursive: true });
    }
    const db = new PGlite({
        ...(dataDir ? { dataDir } : {}),
        extensions: { pgcrypto },
    });

    await db.exec(SUPABASE_SHIM);
    await db.exec(LAN_AUTH_PRE_SCHEMA);

    const migrationFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => /^\d{3}_.+\.sql$/.test(f))
        .sort();

    const appliedRows = (await db.query('select filename from lan_auth.applied_migrations')).rows;
    const appliedSet = new Set(appliedRows.map((r) => r.filename));

    for (const file of migrationFiles) {
        if (appliedSet.has(file)) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await db.exec(sql);
        await db.query('insert into lan_auth.applied_migrations (filename) values ($1) on conflict do nothing', [file]);
    }
    await db.exec(LAN_AUTH_POST_SCHEMA);
    await db.exec('grant all on all tables in schema public to service_role;');

    // Garantizar un lan_id persistente para identificar este servidor local.
    const existingMeta = (await db.query("select value from lan_auth.meta where key = 'lan_id'")).rows;
    let lanId = existingMeta[0]?.value?.id;
    if (!lanId) {
        lanId = `LAN-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        await db.query(
            "insert into lan_auth.meta (key, value) values ('lan_id', $1::jsonb) on conflict (key) do nothing",
            [JSON.stringify({ id: lanId })],
        );
    }

    // Sello persistente fuera de la carpeta PGlite (sobrevive a `lanRecovery.mjs` si se daña la base).
    const externalSealPath = dataDir ? path.join(path.dirname(path.resolve(dataDir)), '.pda-license-seal.json') : null;
    function readExternalSeal() {
        if (!externalSealPath) return null;
        try {
            if (!fs.existsSync(externalSealPath)) return null;
            const parsed = JSON.parse(fs.readFileSync(externalSealPath, 'utf8'));
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    }
    function writeExternalSeal(patch = {}) {
        if (!externalSealPath) return;
        try {
            const current = readExternalSeal() || {};
            const nextClock = Math.max(Number(current.clockHighWaterMs) || 0, Number(patch.clockHighWaterMs) || 0);
            const nextMinIssued = Math.max(Number(current.minIssuedAtMs) || 0, Number(patch.minIssuedAtMs) || 0);
            const mergedHashes = [
                ...new Set([
                    ...(Array.isArray(current.hashes) ? current.hashes : []),
                    ...(Array.isArray(patch.hashes) ? patch.hashes : []),
                ]),
            ].slice(-50);
            const payload = {
                clockHighWaterMs: nextClock,
                minIssuedAtMs: nextMinIssued,
                hashes: mergedHashes,
                updatedAt: new Date().toISOString(),
            };
            fs.writeFileSync(externalSealPath, JSON.stringify(payload), 'utf8');
        } catch {
            /* nunca interrumpir la operación si el disco rechaza escribir el sello auxiliar */
        }
    }

    // Marca de agua temporal (High-Water Mark) anti-retroceso del reloj del sistema.
    const externalSeal = readExternalSeal();
    const clockMetaRow = (await db.query("select value from lan_auth.meta where key = 'clock_high_water_mark' limit 1")).rows[0];
    let clockHighWaterMs = Math.max(
        Number(clockMetaRow?.value?.maxSeenMs || 0),
        Number(externalSeal?.clockHighWaterMs || 0),
    );
    let lastClockPersistAt = 0;
    const bootNowMs = Date.now();
    if (!Number.isFinite(clockHighWaterMs) || clockHighWaterMs < 0) clockHighWaterMs = 0;
    if (bootNowMs > clockHighWaterMs) {
        clockHighWaterMs = bootNowMs;
        lastClockPersistAt = bootNowMs;
        await db.query(
            `insert into lan_auth.meta (key, value, updated_at)
             values ('clock_high_water_mark', $1::jsonb, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [JSON.stringify({ maxSeenMs: clockHighWaterMs, updatedAt: new Date(clockHighWaterMs).toISOString() })],
        );
    }
    if (externalSeal && (Number(externalSeal.minIssuedAtMs) > 0 || (Array.isArray(externalSeal.hashes) && externalSeal.hashes.length))) {
        const curUsedRow = (await db.query("select value from lan_auth.meta where key = 'license_used_tokens' limit 1")).rows[0]?.value || {};
        const mergedMinIssued = Math.max(Number(curUsedRow.minIssuedAtMs) || 0, Number(externalSeal.minIssuedAtMs) || 0);
        const mergedHashes = [
            ...new Set([
                ...(Array.isArray(curUsedRow.hashes) ? curUsedRow.hashes : []),
                ...(Array.isArray(externalSeal.hashes) ? externalSeal.hashes : []),
            ]),
        ].slice(-50);
        await db.query(
            `insert into lan_auth.meta (key, value, updated_at)
             values ('license_used_tokens', $1::jsonb, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [JSON.stringify({ minIssuedAtMs: mergedMinIssued, hashes: mergedHashes })],
        );
    }
    writeExternalSeal({ clockHighWaterMs });

    async function persistClockHighWaterUnsafe(targetMs) {
        await db.query(
            `insert into lan_auth.meta (key, value, updated_at)
             values ('clock_high_water_mark', $1::jsonb, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [JSON.stringify({ maxSeenMs: targetMs, updatedAt: new Date(targetMs).toISOString() })],
        );
        writeExternalSeal({ clockHighWaterMs: targetMs });
        lastClockPersistAt = targetMs;
    }

    function getClockStatus(rawNow = Date.now()) {
        const rollbackDetected = clockHighWaterMs > 0 && rawNow < clockHighWaterMs - CLOCK_DRIFT_TOLERANCE_MS;
        const effectiveNowMs = rollbackDetected ? clockHighWaterMs : Math.max(clockHighWaterMs, rawNow);
        return {
            rawNowMs: rawNow,
            highWaterMs: clockHighWaterMs,
            effectiveNowMs,
            rollbackDetected,
        };
    }

    async function advanceClockHighWaterUnsafe({ rawNow = Date.now(), forcePersist = false } = {}) {
        const status = getClockStatus(rawNow);
        if (!status.rollbackDetected && status.effectiveNowMs > clockHighWaterMs) {
            clockHighWaterMs = status.effectiveNowMs;
            if (forcePersist || clockHighWaterMs - lastClockPersistAt >= CLOCK_HWM_PERSIST_INTERVAL_MS) {
                await persistClockHighWaterUnsafe(clockHighWaterMs);
            }
        }
        return status;
    }

    // Cola secuencial: PGlite corre en una sola instancia WASM y las transacciones HTTP
    // concurrentes deben entrar ordenadamente para evitar colisiones de conexión.
    let queue = Promise.resolve();
    const enqueue = (fn) => {
        const next = queue.then(fn);
        queue = next.catch(() => {});
        return next;
    };

    // C20 (T14): durabilidad PGlite — ejecutar CHECKPOINT tras cada 10 mutaciones o 30 s en idle
    // para minimizar pérdida ante corte eléctrico (PGlite corre con fsync=off).
    let dirtyMutations = 0;
    let hasBackupChanges = false;
    let checkpointTimer = null;

    async function flushCheckpointNow() {
        clearTimeout(checkpointTimer);
        checkpointTimer = null;
        if (dirtyMutations === 0) return;
        dirtyMutations = 0;
        try {
            await db.exec('CHECKPOINT;');
        } catch {
            /* ignorar si está cerrando */
        }
    }

    async function markDirtyMutation() {
        dirtyMutations += 1;
        hasBackupChanges = true;
        if (dirtyMutations >= 10) {
            await flushCheckpointNow();
            return;
        }
        if (!checkpointTimer) {
            checkpointTimer = setTimeout(() => {
                checkpointTimer = null;
                enqueue(flushCheckpointNow).catch(() => {});
            }, 30_000);
            checkpointTimer.unref?.();
        }
    }

    async function asUser(user, fn) {
        return db.transaction(async (tx) => {
            if (user === 'service') {
                await tx.exec("set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true);");
            } else if (user && user.id) {
                const claims = JSON.stringify({
                    sub: user.id,
                    role: 'authenticated',
                    is_anonymous: Boolean(user.anonymous),
                });
                await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
                await tx.exec('set local role authenticated;');
            } else {
                await tx.exec("set local role anon; select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true);");
            }
            return fn(tx);
        });
    }

    async function createDeviceSession() {
        return enqueue(async () => {
            const userId = crypto.randomUUID();
            const token = crypto.randomBytes(32).toString('hex');
            await db.query('insert into auth.users (id, email, is_anonymous) values ($1, null, true)', [userId]);
            await db.query('insert into lan_auth.sessions (token, user_id, is_anonymous) values ($1, $2, true)', [token, userId]);
            return { token, user: { id: userId, email: null, anonymous: true } };
        });
    }

    async function signUpOwner(email, password) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            throw Object.assign(new Error('Escribe un correo válido.'), { code: 'invalid_email', status: 400 });
        }
        if (String(password || '').length < 8) {
            throw Object.assign(new Error('La contraseña debe tener al menos 8 caracteres.'), { code: 'weak_password', status: 400 });
        }
        const pwHash = await hashPassword(password);
        return enqueue(async () => {
            const exists = (await db.query('select user_id from lan_auth.owner_credentials where lower(email) = $1', [cleanEmail])).rows;
            if (exists.length) {
                throw Object.assign(new Error('User already registered'), { code: 'user_already_exists', status: 400 });
            }
            const userId = crypto.randomUUID();
            const token = crypto.randomBytes(32).toString('hex');
            await db.transaction(async (tx) => {
                await tx.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, false)', [userId, cleanEmail]);
                await tx.query('insert into lan_auth.owner_credentials (user_id, email, password_hash) values ($1, $2, $3)', [userId, cleanEmail, pwHash]);
                await tx.query(OWNER_SESSION_INSERT_SQL, [token, userId]);
            });
            return { token, user: { id: userId, email: cleanEmail, anonymous: false } };
        });
    }

    async function signInOwner(email, password) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        const row = await enqueue(async () => {
            const rows = (
                await db.query('select user_id, email, password_hash from lan_auth.owner_credentials where lower(email) = $1', [cleanEmail])
            ).rows;
            return rows[0] || null;
        });
        if (!row || !(await verifyPassword(password, row.password_hash))) {
            throw Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials', status: 401 });
        }
        return enqueue(async () => {
            const token = crypto.randomBytes(32).toString('hex');
            await db.query(OWNER_SESSION_INSERT_SQL, [token, row.user_id]);
            return { token, user: { id: row.user_id, email: row.email, anonymous: false } };
        });
    }

    async function getSessionByToken(token) {
        if (!token) return null;
        return enqueue(async () => {
            // A-02: renovar la sesión del dueño mientras se usa (solo si le quedan < 25 min,
            // para no escribir en cada petición). Las de vinculación no se renuevan.
            await db.query(
                `update lan_auth.sessions
                    set expires_at = now() + interval '${OWNER_SESSION_IDLE_MINUTES} minutes'
                  where token = $1 and is_anonymous = false and coalesce(kind, 'owner') = 'owner'
                    and expires_at > now()
                    and expires_at < now() + interval '${OWNER_SESSION_IDLE_MINUTES - 5} minutes'`,
                [token],
            );
            const rows = (
                await db.query(
                    `select s.token, s.user_id, s.is_anonymous, s.expires_at <= now() as expired, u.email
                     from lan_auth.sessions s
                     join auth.users u on u.id = s.user_id
                     where s.token = $1`,
                    [token],
                )
            ).rows;
            const row = rows[0];
            if (!row) return null;
            if (row.expired === true) {
                await db.query('delete from lan_auth.sessions where token = $1', [token]);
                return null;
            }
            return {
                token: row.token,
                user: { id: row.user_id, email: row.email, anonymous: Boolean(row.is_anonymous) },
            };
        });
    }

    async function signOutToken(token) {
        if (!token) return;
        return enqueue(async () => {
            await db.query('delete from lan_auth.sessions where token = $1', [token]);
        });
    }

    async function updateOwnerPassword(user, newPassword) {
        if (!user?.id || user.anonymous) {
            throw Object.assign(new Error('No autorizado'), { status: 401 });
        }
        if (String(newPassword || '').length < 8) {
            throw Object.assign(new Error('La contraseña debe tener al menos 8 caracteres.'), { code: 'weak_password', status: 400 });
        }
        const pwHash = await hashPassword(newPassword);
        return enqueue(async () => {
            await db.query('update lan_auth.owner_credentials set password_hash = $1 where user_id = $2', [pwHash, user.id]);
            const rows = (await db.query('select email from auth.users where id = $1', [user.id])).rows;
            return { email: rows[0]?.email ?? null };
        });
    }

    async function readServerSummaryUnsafe() {
        const accounts = (await db.query('select id, name, owner_user_id from public.accounts order by created_at limit 1')).rows;
        const acc = accounts[0] || null;
        const devicesCount = acc
            ? (await db.query('select count(*)::int as n from public.account_devices where account_id = $1 and revoked_at is null', [acc.id])).rows[0]?.n || 0
            : 0;
        return {
            lanId,
            hasAccount: Boolean(acc),
            accountId: acc?.id ?? null,
            businessName: acc?.name ?? null,
            activeDevices: devicesCount,
        };
    }

    async function getServerSummary() {
        return enqueue(readServerSummaryUnsafe);
    }

    async function createPairingCode({ accountId = null, ttlMinutes = 10 } = {}) {
        return enqueue(async () => {
            const accRows = accountId
                ? (await db.query('select id, owner_user_id from public.accounts where id = $1', [accountId])).rows
                : (await db.query('select id, owner_user_id from public.accounts order by created_at limit 1')).rows;
            const acc = accRows[0];
            if (!acc) {
                throw Object.assign(new Error('Primero crea el negocio en la Caja Principal.'), { status: 400 });
            }
            const code = String(crypto.randomInt(100000, 1000000));
            const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
            await db.query(
                'insert into lan_auth.pairing_codes (code, account_id, owner_user_id, expires_at) values ($1, $2, $3, $4)',
                [code, acc.id, acc.owner_user_id, expiresAt],
            );
            return { code, accountId: acc.id, expiresAt };
        });
    }

    // A-01: contador de intentos fallidos del código de vinculación (en memoria).
    const pairingGuard = { perKey: new Map(), globalFails: 0 };

    function checkPairingLock(clientKey) {
        const rec = pairingGuard.perKey.get(clientKey);
        if (rec?.lockedUntil && rec.lockedUntil > Date.now()) {
            const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
            throw Object.assign(new Error(`Demasiados intentos. Espera ${secs} segundos.`), { status: 429 });
        }
    }

    async function registerPairingFailure(clientKey) {
        const rec = pairingGuard.perKey.get(clientKey) || { failed: 0, lockouts: 0, lockedUntil: 0 };
        rec.failed += 1;
        if (rec.failed >= PAIRING_FAILS_PER_KEY) {
            rec.lockouts += 1;
            rec.failed = 0;
            rec.lockedUntil = Date.now() + Math.min(30_000 * (2 ** (rec.lockouts - 1)), 15 * 60_000);
        }
        pairingGuard.perKey.set(clientKey, rec);
        pairingGuard.globalFails += 1;
        if (pairingGuard.globalFails >= PAIRING_GLOBAL_FAILS_BURN) {
            pairingGuard.globalFails = 0;
            await db.query('update lan_auth.pairing_codes set used_at = now() where used_at is null');
            return true;
        }
        return false;
    }

    async function claimPairingCode(code, { clientKey = 'local' } = {}) {
        const cleanCode = String(code || '').trim();
        if (!/^\d{6}$/.test(cleanCode)) {
            throw Object.assign(new Error('El código de vinculación debe tener 6 dígitos.'), { status: 400 });
        }
        return enqueue(async () => {
            checkPairingLock(clientKey);
            const fail = async (message, status) => {
                const burned = await registerPairingFailure(clientKey);
                const msg = burned
                    ? 'Hubo demasiados intentos fallidos y se anularon los códigos. Genera uno nuevo en la Caja Principal.'
                    : message;
                throw Object.assign(new Error(msg), { status });
            };
            const rows = (
                await db.query(
                    `select pc.code, pc.account_id, pc.owner_user_id, pc.expires_at, pc.used_at, u.email
                     from lan_auth.pairing_codes pc
                     join auth.users u on u.id = pc.owner_user_id
                     where pc.code = $1`,
                    [cleanCode],
                )
            ).rows;
            const row = rows[0];
            if (!row) await fail('Código de vinculación no encontrado.', 404);
            if (row.used_at) await fail('Ese código ya fue utilizado. Pide uno nuevo en la Caja Principal.', 400);
            if (Date.parse(row.expires_at) <= Date.now()) await fail('El código venció. Genera uno nuevo en la Caja Principal.', 400);
            const token = crypto.randomBytes(32).toString('hex');
            await db.transaction(async (tx) => {
                // Al primer acierto se anulan también los demás códigos vivos.
                await tx.query('update lan_auth.pairing_codes set used_at = now() where code = $1 or used_at is null', [cleanCode]);
                await tx.query(PAIRING_SESSION_INSERT_SQL, [token, row.owner_user_id]);
            });
            pairingGuard.perKey.delete(clientKey);
            return {
                token,
                user: { id: row.owner_user_id, email: row.email, anonymous: false },
                accountId: row.account_id,
            };
        });
    }

    async function runSelectQuery(user, spec) {
        const table = String(spec?.table || '');
        if (!ALLOWED_TABLES.has(table)) {
            return { data: null, error: { message: `Tabla no permitida: ${table}`, code: '42501' } };
        }
        let selectCols;
        try {
            selectCols = parseSelectList(spec.select);
        } catch (err) {
            return { data: null, error: { message: err.message, code: '42601' } };
        }

        const where = [];
        const params = [];
        for (const f of Array.isArray(spec?.filters) ? spec.filters : []) {
            let col;
            try {
                col = sqlIdent(f.col);
            } catch (err) {
                return { data: null, error: { message: err.message, code: '42601' } };
            }
            if (f.op === 'is') {
                if (f.val !== null) return { data: null, error: { message: 'Solo se admite is(null)', code: '22023' } };
                where.push(`${col} is null`);
            } else if (f.op === 'eq') {
                params.push(f.val);
                where.push(`${col} = $${params.length}`);
            } else if (f.op === 'neq') {
                params.push(f.val);
                where.push(`${col} <> $${params.length}`);
            } else if (f.op === 'gt') {
                params.push(f.val);
                where.push(`${col} > $${params.length}`);
            } else if (f.op === 'gte') {
                params.push(f.val);
                where.push(`${col} >= $${params.length}`);
            } else if (f.op === 'lt') {
                params.push(f.val);
                where.push(`${col} < $${params.length}`);
            } else if (f.op === 'lte') {
                params.push(f.val);
                where.push(`${col} <= $${params.length}`);
            } else if (f.op === 'in') {
                const list = Array.isArray(f.val) ? f.val : [];
                params.push(list);
                where.push(`${col} = any($${params.length})`);
            } else {
                return { data: null, error: { message: `Filtro no soportado: ${f.op}`, code: '22023' } };
            }
        }

        const orderBy = [];
        for (const o of Array.isArray(spec?.orders) ? spec.orders : []) {
            try {
                orderBy.push(`${sqlIdent(o.col)}${o.ascending === false ? ' desc' : ''}`);
            } catch (err) {
                return { data: null, error: { message: err.message, code: '42601' } };
            }
        }

        let sql = `select ${selectCols} from public.${table}`;
        if (where.length) sql += ` where ${where.join(' and ')}`;
        if (orderBy.length) sql += ` order by ${orderBy.join(', ')}`;

        if (spec?.range && Number.isInteger(spec.range.from) && Number.isInteger(spec.range.to)) {
            const from = Math.max(0, spec.range.from);
            const count = Math.max(0, spec.range.to - from + 1);
            sql += ` limit ${count} offset ${from}`;
        } else if (Number.isInteger(spec?.limit) && spec.limit > 0) {
            sql += ` limit ${spec.limit}`;
        }

        return enqueue(async () => {
            try {
                const rows = await asUser(user, async (tx) => (await tx.query(sql, params, { parsers: TIMESTAMP_AS_TEXT })).rows);
                if (table === 'account_licenses' && Array.isArray(rows) && rows.length) {
                    const clock = await advanceClockHighWaterUnsafe();
                    const storedLicMeta = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0]?.value || null;
                    const storedReason = typeof storedLicMeta?.reason === 'string' && storedLicMeta.reason.trim()
                        ? storedLicMeta.reason.trim()
                        : null;
                    const adjusted = rows.map((row) => {
                        if (
                            clock.rollbackDetected
                            && row?.expires_at
                            && ['active', 'trial'].includes(row?.status)
                        ) {
                            const expMs = Date.parse(row.expires_at);
                            if (Number.isFinite(expMs) && expMs <= clock.effectiveNowMs) {
                                return {
                                    ...row,
                                    status: 'suspended',
                                    reason: 'clock_rollback',
                                    clock_rollback_detected: true,
                                };
                            }
                        }
                        if (row?.status === 'suspended') {
                            return {
                                ...row,
                                reason: row.reason ?? storedReason ?? null,
                            };
                        }
                        return row;
                    });
                    return { data: adjusted, error: null };
                }
                return { data: rows, error: null };
            } catch (error) {
                return { data: null, error: { message: error.message, code: error.code ?? null } };
            }
        });
    }

    async function collectChangedEvents(sinceTs, safeFn = null, args = null, data = null) {
        const events = [];
        const syncRows = (
            await db.query(
                'select account_id, collection, changed_at from public.account_sync_state where changed_at >= $1',
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of syncRows) {
            events.push({
                table: 'account_sync_state',
                account_id: r.account_id,
                new: r,
            });
        }
        // Respaldo contra empates sub-microsegundo en PGlite/WASM al subir registros vía push_records*.
        if (
            (safeFn === 'push_records' || safeFn === 'push_records_v2')
            && args?.p_collection
            && Array.isArray(data)
            && data.length > 0
            && !syncRows.some((r) => r.collection === args.p_collection)
        ) {
            const fallbackSync = (
                await db.query(
                    'select account_id, collection, changed_at from public.account_sync_state where collection = $1 order by changed_at desc limit 1',
                    [String(args.p_collection)],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows[0];
            if (fallbackSync) {
                events.push({
                    table: 'account_sync_state',
                    account_id: fallbackSync.account_id,
                    new: fallbackSync,
                });
            }
        }
        // Sincronizar el nombre oficial de la cuenta (`public.accounts.name`) cuando se guarda
        // `business_name` desde Ajustes → Negocio (`pdn_business_config_v1`).
        if ((safeFn === 'push_records' || safeFn === 'push_records_v2') && args?.p_collection === 'settings') {
            const pushedList = Array.isArray(args?.p_records)
                ? args.p_records
                : (Array.isArray(args?.p_items) ? args.p_items : []);
            const bizCfg = pushedList.find((item) => (item?.id || item?.record_id) === 'pdn_business_config_v1');
            const nextBizName = String(bizCfg?.data?.business_name ?? '').trim().slice(0, 80);
            if (nextBizName) {
                try {
                    const targetAccountId = syncRows[0]?.account_id
                        || (await db.query('select id from public.accounts order by created_at asc limit 1')).rows[0]?.id;
                    if (targetAccountId) {
                        await db.query(
                            'update public.accounts set name = $2 where id = $1 and name is distinct from $2',
                            [targetAccountId, nextBizName],
                        );
                    }
                } catch {
                    // No interrumpir el guardado de ajustes si falla la sincronización del nombre
                }
            }
        }
        const isShiftRpc = safeFn === 'open_shared_cash_shift'
            || safeFn === 'close_shared_cash_shift'
            || safeFn === 'open_cash_shift'
            || safeFn === 'close_cash_shift';
        if (isShiftRpc && data && !syncRows.some((r) => r.collection === 'cash')) {
            const fallbackCashSync = (
                await db.query(
                    "select account_id, collection, changed_at from public.account_sync_state where collection = 'cash' order by changed_at desc limit 1",
                    [],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows[0];
            if (fallbackCashSync) {
                events.push({
                    table: 'account_sync_state',
                    account_id: fallbackCashSync.account_id,
                    new: fallbackCashSync,
                });
            } else {
                events.push({
                    table: 'account_sync_state',
                    account_id: data?.account_id || null,
                    new: {
                        account_id: data?.account_id || null,
                        collection: 'cash',
                        changed_at: new Date().toISOString(),
                    },
                });
            }
        }

        const isBadgeRpc = safeFn === 'set_member_badge'
            || safeFn === 'revoke_member_badge'
            || safeFn === 'set_member_active';
        if (isBadgeRpc) {
            const targetMemberId = args?.p_member_id || args?.p_id || null;
            const accRow = targetMemberId
                ? (await db.query('select account_id from public.account_members where id = $1 limit 1', [targetMemberId])).rows[0]
                : null;
            const badgeAccountId = accRow?.account_id
                || (await db.query('select id from public.accounts order by created_at asc limit 1')).rows[0]?.id
                || null;
            if (badgeAccountId) {
                events.push({
                    table: 'account_sync_state',
                    account_id: badgeAccountId,
                    new: {
                        account_id: badgeAccountId,
                        collection: 'badges',
                        changed_at: new Date().toISOString(),
                    },
                });
            }
        }

        const stockRows = (
            await db.query(
                'select account_id, sede_id, product_id, qty, updated_at from public.stock_levels where updated_at >= $1',
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of stockRows) {
            events.push({
                table: 'stock_levels',
                account_id: r.account_id,
                sede_id: r.sede_id,
                new: { ...r, qty: Number(r.qty) },
            });
        }

        const balRows = (
            await db.query(
                'select account_id, customer_id, balance_usd, updated_at from public.customer_balances where updated_at >= $1',
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of balRows) {
            events.push({
                table: 'customer_balances',
                account_id: r.account_id,
                new: { ...r, balance_usd: Number(r.balance_usd) },
            });
        }

        try {
            const supBalRows = (
                await db.query(
                    'select account_id, supplier_id, debt_usd, updated_at from public.supplier_balances where updated_at >= $1',
                    [sinceTs],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows;
            for (const r of supBalRows) {
                events.push({
                    table: 'supplier_balances',
                    account_id: r.account_id,
                    new: { ...r, debt_usd: Number(r.debt_usd) },
                });
            }
        } catch {
            /* tabla opcional en bases sin migración 020 */
        }

        // T16 (ALT-09): emitir eventos SSE para account_devices, account_members y stock_discrepancies.
        const devSeen = new Set();
        const devRows = (
            await db.query(
                `select id, account_id, sede_id, role, caja_letter, label, revoked_at, created_at
                 from public.account_devices
                 where created_at >= $1 or revoked_at >= $1`,
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of devRows) {
            devSeen.add(r.id);
            events.push({ table: 'account_devices', account_id: r.account_id, new: r });
        }
        const touchedDeviceId = args?.p_device_id || args?.p_id;
        if (
            touchedDeviceId
            && !devSeen.has(touchedDeviceId)
            && ['revoke_device', 'team_revoke_device', 'assign_device', 'team_rename_device'].includes(safeFn)
        ) {
            const extra = (
                await db.query(
                    `select id, account_id, sede_id, role, caja_letter, label, revoked_at, created_at
                     from public.account_devices where id = $1 limit 1`,
                    [touchedDeviceId],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows[0];
            if (extra) events.push({ table: 'account_devices', account_id: extra.account_id, new: extra });
        }

        const memSeen = new Set();
        const memRows = (
            await db.query(
                `select id, account_id, display_name, role, active, pin_length, created_at
                 from public.account_members
                 where created_at >= $1`,
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of memRows) {
            memSeen.add(r.id);
            events.push({ table: 'account_members', account_id: r.account_id, new: r });
        }
        if (['upsert_member', 'team_upsert_member', 'member_change_own_pin', 'owner_set_own_pin', 'set_member_badge', 'revoke_member_badge'].includes(safeFn)) {
            // set/revoke_member_badge devuelven una fecha o un booleano: el empleado viene en los args.
            let targetMemberId = ['set_member_badge', 'revoke_member_badge'].includes(safeFn)
                ? (args?.p_member_id || null)
                : (typeof data === 'string' ? data : (args?.p_member_id || null));
            if (!targetMemberId && safeFn === 'member_change_own_pin' && args?.p_session) {
                const sRow = (await db.query('select member_id from public.member_sessions where token = $1 limit 1', [args.p_session])).rows[0];
                targetMemberId = sRow?.member_id || null;
            }
            if (targetMemberId && !memSeen.has(targetMemberId)) {
                const extra = (
                    await db.query(
                        `select id, account_id, display_name, role, active, pin_length, created_at
                         from public.account_members where id = $1 limit 1`,
                        [targetMemberId],
                        { parsers: TIMESTAMP_AS_TEXT },
                    )
                ).rows[0];
                if (extra) events.push({ table: 'account_members', account_id: extra.account_id, new: extra });
            } else if (safeFn === 'owner_set_own_pin') {
                const owners = (
                    await db.query(
                        `select id, account_id, display_name, role, active, pin_length, created_at
                         from public.account_members where role = 'dueno'`,
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    )
                ).rows;
                for (const o of owners) {
                    if (!memSeen.has(o.id)) events.push({ table: 'account_members', account_id: o.account_id, new: o });
                }
            }
        }

        const discRows = (
            await db.query(
                `select id, account_id, sede_id, product_id, sale_id, expected_qty, sold_qty, created_at, resolved_at, resolution_note
                 from public.stock_discrepancies
                 where created_at >= $1 or resolved_at >= $1`,
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of discRows) {
            events.push({
                table: 'stock_discrepancies',
                account_id: r.account_id,
                sede_id: r.sede_id,
                new: { ...r, expected_qty: Number(r.expected_qty), sold_qty: Number(r.sold_qty) },
            });
        }

        const licRows = (
            await db.query(
                `select account_id, product, status, max_cajas, max_sedes, expires_at, updated_at
                 from public.account_licenses
                 where updated_at >= $1`,
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        if (licRows.length) {
            const storedLicMeta = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0]?.value || null;
            const storedReason = typeof storedLicMeta?.reason === 'string' && storedLicMeta.reason.trim()
                ? storedLicMeta.reason.trim()
                : null;
            const storedTier = normalizePackageTier(storedLicMeta?.tier);
            const storedSupportExpiresAt = typeof storedLicMeta?.supportExpiresAt === 'string' && storedLicMeta.supportExpiresAt.trim()
                ? storedLicMeta.supportExpiresAt.trim()
                : null;
            for (const r of licRows) {
                const enriched = {
                    ...r,
                    reason: r?.status === 'suspended' ? storedReason : null,
                    tier: storedTier,
                    support_expires_at: storedSupportExpiresAt,
                };
                events.push({ table: 'account_licenses', account_id: r.account_id, new: enriched });
            }
        }

        const sedeSeen = new Set();
        const sedeRows = (
            await db.query(
                `select id, account_id, name, created_at, archived_at
                 from public.sedes
                 where created_at >= $1 or archived_at >= $1`,
                [sinceTs],
                { parsers: TIMESTAMP_AS_TEXT },
            )
        ).rows;
        for (const r of sedeRows) {
            sedeSeen.add(r.id);
            events.push({ table: 'sedes', account_id: r.account_id, new: r });
        }
        if (safeFn === 'create_sede' && typeof data === 'string' && !sedeSeen.has(data)) {
            const extraSede = (
                await db.query(
                    `select id, account_id, name, created_at, archived_at
                     from public.sedes where id = $1 limit 1`,
                    [data],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows[0];
            if (extraSede) events.push({ table: 'sedes', account_id: extraSede.account_id, new: extraSede });
        }

        return events;
    }

    async function saveOfflinePinVerifier(memberId, pin, { noPin = false } = {}) {
        if (!memberId) return;
        const salt = crypto.randomBytes(16).toString('hex');
        const iterations = OFFLINE_PIN_ITERATIONS;
        const hash = noPin ? '' : deriveOfflinePinDigestNode(String(pin), salt, memberId, iterations);
        // CASO-011: llave de prueba (misma derivación con sal `k:`); nunca sale en el pasaporte.
        const proofKey = noPin ? null : deriveOfflinePinDigestNode(String(pin), `k:${salt}`, memberId, iterations);
        await db.query(
            `insert into lan_auth.offline_pin_verifiers (member_id, salt, hash, no_pin, iterations, proof_key, updated_at)
             values ($1, $2, $3, $4, $5, $6, now())
             on conflict (member_id) do update
                set salt = excluded.salt,
                    hash = excluded.hash,
                    no_pin = excluded.no_pin,
                    iterations = excluded.iterations,
                    proof_key = excluded.proof_key,
                    updated_at = now()`,
            [memberId, salt, hash, Boolean(noPin), iterations, proofKey],
        );
    }

    async function syncOfflinePinFromRpc(safeFn, user, args, data) {
        try {
            if (safeFn === 'create_account' && user?.id && args?.p_owner_pin) {
                const { rows } = await db.query(
                    `select m.id from public.account_members m
                     join public.accounts a on a.id = m.account_id
                     where a.owner_user_id = $1 and m.role = 'dueno' limit 1`,
                    [user.id],
                );
                if (rows[0]?.id) await saveOfflinePinVerifier(rows[0].id, args.p_owner_pin);
            } else if ((safeFn === 'upsert_member' || safeFn === 'team_upsert_member') && data) {
                if (args?.p_sin_pin) {
                    await saveOfflinePinVerifier(data, null, { noPin: true });
                } else if (args?.p_pin) {
                    await saveOfflinePinVerifier(data, args.p_pin);
                }
            } else if (safeFn === 'member_change_own_pin' && args?.p_session && args?.p_new_pin) {
                const { rows } = await db.query('select member_id from public.member_sessions where token = $1 limit 1', [args.p_session]);
                if (rows[0]?.member_id) await saveOfflinePinVerifier(rows[0].member_id, args.p_new_pin);
            } else if (safeFn === 'owner_set_own_pin' && user?.id && args?.p_pin) {
                const { rows } = await db.query(
                    `select m.id from public.account_members m
                     join public.accounts a on a.id = m.account_id
                     where a.owner_user_id = $1 and m.role = 'dueno' limit 1`,
                    [user.id],
                );
                if (rows[0]?.id) await saveOfflinePinVerifier(rows[0].id, args.p_pin);
            } else if (safeFn === 'member_login_pin' && Array.isArray(data) && data[0]?.session_token) {
                const memberId = data[0].member_id;
                const noPin = args?.p_pin === null || args?.p_pin === undefined || args?.p_pin === '';
                await saveOfflinePinVerifier(memberId, args?.p_pin ?? null, { noPin });
            }
        } catch {
            /* best-effort: no bloquea la RPC principal */
        }
    }

const LICENSE_GUARDED_RPCS = new Set([
    'process_checkout',
    'void_sale',
    'process_stock_movements',
    'push_records',
    'push_records_v2',
    'record_customer_movement',
    'record_supplier_movement',
    'open_cash_shift',
    'close_cash_shift',
]);

    async function runRpc(user, fn, args = {}) {
        let safeFn;
        let entries;
        try {
            safeFn = sqlIdent(fn);
            entries = Object.entries(args || {})
                .filter(([, v]) => v !== undefined)
                .map(([k, v]) => [sqlIdent(k), v]);
        } catch (err) {
            return { data: null, error: { message: err.message, code: '42601' }, events: [] };
        }

        const placeholders = entries.map(([name], i) => `${name} => $${i + 1}`).join(', ');
        const sql = `select * from public.${safeFn}(${placeholders})`;
        const values = entries.map(([, v]) => v);

        return enqueue(async () => {
            if (LICENSE_GUARDED_RPCS.has(safeFn)) {
                const licCheck = (await db.query(
                    'select status, expires_at from public.account_licenses order by updated_at desc limit 1',
                    [],
                    { parsers: TIMESTAMP_AS_TEXT },
                )).rows[0] || null;
                if (licCheck?.status === 'suspended') {
                    return {
                        data: null,
                        error: {
                            message: 'Licencia suspendida. Regulariza tu licencia para registrar operaciones.',
                            code: 'LICENSE_SUSPENDED',
                        },
                        events: [],
                    };
                }
            }
            let sinceTs = null;
            if (MUTATING_RPCS.has(safeFn)) {
                const { rows } = await db.query('select clock_timestamp() as ts', [], { parsers: TIMESTAMP_AS_TEXT });
                sinceTs = rows[0]?.ts || null;
            }
            try {
                const rows = await asUser(user, async (tx) => (await tx.query(sql, values, { parsers: TIMESTAMP_AS_TEXT })).rows);
                let data;
                if (rows.length === 1 && Object.keys(rows[0]).length === 1 && safeFn in rows[0]) {
                    data = rows[0][safeFn];
                } else if (rows.length === 1 && Object.values(rows[0]).every((v) => v === null)) {
                    data = null;
                } else {
                    data = rows;
                }
                await syncOfflinePinFromRpc(safeFn, user, args, data);
                if (sinceTs) await markDirtyMutation();
                const events = sinceTs ? await collectChangedEvents(sinceTs, safeFn, args, data) : [];
                return { data, error: null, events };
            } catch (error) {
                return { data: null, error: { message: error.message, code: error.code ?? null }, events: [] };
            }
        });
    }

    async function buildOfflinePassport(user, { leaseHours = 72 } = {}) {
        if (!user?.id) throw Object.assign(new Error('Sesión de equipo requerida'), { status: 401 });
        return enqueue(async () => {
            const devRows = (
                await db.query(
                    `select id, account_id, sede_id, role, caja_letter, label, revoked_at, auth_user_id
                     from public.account_devices
                     where auth_user_id = $1 and revoked_at is null
                     limit 1`,
                    [user.id],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows;
            const device = devRows[0];
            if (!device) throw Object.assign(new Error('Equipo no registrado o expulsado'), { status: 404 });

            const [accRes, licRes, sedesRes, memRes, verRes, badgeRes] = await Promise.all([
                db.query('select id, name from public.accounts where id = $1 limit 1', [device.account_id]),
                db.query('select status, max_cajas, max_sedes, expires_at from public.account_licenses where account_id = $1 limit 1', [device.account_id], { parsers: TIMESTAMP_AS_TEXT }),
                db.query('select id, name, archived_at from public.sedes where account_id = $1 and archived_at is null order by created_at', [device.account_id]),
                db.query(
                    `select id, display_name, role, active, created_at,
                            case
                                when pin_hash is null or pin_hash = '' then null
                                else coalesce(pin_length, case when role = 'cajero' then 4 else 6 end)
                            end as pin_length
                     from public.account_members
                     where account_id = $1 and active = true
                     order by created_at`,
                    [device.account_id],
                    { parsers: TIMESTAMP_AS_TEXT },
                ),
                db.query(
                    `select v.member_id, v.salt, v.hash, v.no_pin, v.iterations
                     from lan_auth.offline_pin_verifiers v
                     join public.account_members m on m.id = v.member_id
                     where m.account_id = $1 and m.active = true
                       -- A-03: la huella del PIN del dueño nunca sale de la Caja Principal.
                       and m.role <> 'dueno'`,
                    [device.account_id],
                ),
                // CASO-011: verificadores de carnet (sin la llave de prueba) para reconocerlos sin conexión.
                db.query(
                    `select b.member_id, b.salt, b.hash, b.iterations, b.created_at
                     from public.member_badges b
                     join public.account_members m on m.id = b.member_id and m.active
                     where b.account_id = $1`,
                    [device.account_id],
                    { parsers: TIMESTAMP_AS_TEXT },
                ).catch(() => ({ rows: [] })),
            ]);

            const verifiers = {};
            for (const v of verRes.rows) {
                verifiers[v.member_id] = v.no_pin
                    ? { noPin: true }
                    : { salt: v.salt, hash: v.hash, iterations: Number(v.iterations) || 1000 };
            }

            const storedLicMeta = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0]?.value || null;
            const rawPassportLic = licRes.rows[0] || null;
            const passportLic = rawPassportLic
                ? {
                    ...rawPassportLic,
                    reason: rawPassportLic.status === 'suspended' && typeof storedLicMeta?.reason === 'string' && storedLicMeta.reason.trim()
                        ? storedLicMeta.reason.trim()
                        : null,
                    tier: normalizePackageTier(storedLicMeta?.tier),
                    support_expires_at: typeof storedLicMeta?.supportExpiresAt === 'string' && storedLicMeta.supportExpiresAt.trim()
                        ? storedLicMeta.supportExpiresAt.trim()
                        : null,
                }
                : null;
            const issuedAt = new Date().toISOString();
            const expiresAt = new Date(Date.now() + leaseHours * 3_600_000).toISOString();
            return {
                device,
                account: accRes.rows[0] || null,
                license: passportLic,
                sedes: sedesRes.rows || [],
                members: memRes.rows || [],
                verifiers,
                badges: badgeRes.rows.map((b) => ({
                    member_id: b.member_id, salt: b.salt, hash: b.hash, iterations: Number(b.iterations), created_at: b.created_at,
                })),
                issuedAt,
                expiresAt,
            };
        });
    }

    async function syncServerClock(serverNowMs) {
        const ms = Number(serverNowMs);
        if (!Number.isFinite(ms) || ms < 1_700_000_000_000) return getClockStatus();
        return enqueue(async () => {
            if (ms > clockHighWaterMs) {
                clockHighWaterMs = ms;
                await persistClockHighWaterUnsafe(clockHighWaterMs);
            }
            return getClockStatus();
        });
    }

    async function applyOfflineLicenseToken(user, token, publicKeyJwk = DEFAULT_PUBLIC_KEY_JWK, { allowLocalAdmin = false, allowExpired = false, reasonOverride = null, fromHeartbeat = false } = {}) {
        const isOwnerUser = Boolean(user?.id && !user.anonymous);
        if (!isOwnerUser && !allowLocalAdmin) {
            throw Object.assign(new Error('Solo el dueño puede activar la licencia.'), { status: 401 });
        }

        const clock = getClockStatus();
        const verified = verifySignedLicenseTokenPayload(token, publicKeyJwk, {
            expectedLanId: lanId,
            effectiveNowMs: clock.effectiveNowMs,
            allowExpired,
        });
        const cleanOverride = typeof reasonOverride === 'string' && reasonOverride.trim()
            ? reasonOverride.trim().slice(0, 120)
            : null;
        const effectiveReason = verified.status === 'suspended'
            ? (verified.reason || cleanOverride || null)
            : null;
        const cleanToken = token.trim();
        const tokenHash = sha256HexNode(cleanToken);

        return enqueue(async () => {
            const liveClock = await advanceClockHighWaterUnsafe({ forcePersist: true });
            if (!allowExpired && verified.status !== 'suspended' && verified.expiresAt && Date.parse(verified.expiresAt) <= liveClock.effectiveNowMs) {
                throw Object.assign(new Error('Esta licencia ya está vencida.'), { status: 400 });
            }
            const accRows = isOwnerUser
                ? (await db.query('select id from public.accounts where owner_user_id = $1 limit 1', [user.id])).rows
                : (await db.query('select id from public.accounts order by created_at asc limit 1')).rows;
            const accountId = accRows[0]?.id;
            if (!accountId) throw Object.assign(new Error('Primero crea el negocio.'), { status: 400 });
            const normalizedBoundAccount = verified.boundAccount
                ? String(verified.boundAccount).trim().replace(/^PDL-/i, '').toLowerCase()
                : null;
            if (normalizedBoundAccount && normalizedBoundAccount !== String(accountId).trim().toLowerCase()) {
                throw Object.assign(new Error('Esta licencia es de otro negocio.'), { status: 400 });
            }

            // Anti-replay / código de un solo uso: rechazar códigos ya consumidos
            // o emitidos antes de una actualización/suspensión más reciente.
            const [usedMetaRow, prevLicMetaRow] = await Promise.all([
                db.query("select value from lan_auth.meta where key = 'license_used_tokens' limit 1"),
                db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1"),
            ]);
            const usedMeta = usedMetaRow.rows[0]?.value || {};
            const prevLicMeta = prevLicMetaRow.rows[0]?.value || {};
            const usedHashes = Array.isArray(usedMeta.hashes) ? usedMeta.hashes : [];
            if (prevLicMeta?.token) {
                const prevHash = sha256HexNode(String(prevLicMeta.token).trim());
                if (!usedHashes.includes(prevHash)) usedHashes.push(prevHash);
            }
            const prevIssuedMs = Number.isFinite(Number(usedMeta.minIssuedAtMs))
                ? Number(usedMeta.minIssuedAtMs)
                : (prevLicMeta?.issuedAt && Number.isFinite(Date.parse(prevLicMeta.issuedAt))
                    ? Date.parse(prevLicMeta.issuedAt)
                    : 0);

            if (!fromHeartbeat) {
                if (usedHashes.includes(tokenHash)) {
                    throw Object.assign(
                        new Error('Este código de licencia ya fue utilizado. Solicita uno nuevo a soporte.'),
                        { status: 400 },
                    );
                }
                if (prevIssuedMs > 0 && (verified.issuedAtMs === null || verified.issuedAtMs <= prevIssuedMs)) {
                    throw Object.assign(
                        new Error('Este código es anterior a una actualización o suspensión más reciente. Solicita uno nuevo a soporte.'),
                        { status: 400 },
                    );
                }
            } else if (prevIssuedMs > 0 && verified.issuedAtMs !== null && verified.issuedAtMs < prevIssuedMs) {
                throw Object.assign(
                    new Error('Token remoto más antiguo que el último estado aplicado.'),
                    { status: 409 },
                );
            }

            const { rows } = await db.query(
                `update public.account_licenses
                    set status = $2, max_cajas = $3, max_sedes = $4, expires_at = $5, updated_at = now()
                  where account_id = $1
                 returning account_id, product, status, max_cajas, max_sedes, expires_at`,
                [accountId, verified.status, verified.maxCajas, verified.maxSedes, verified.expiresAt],
                { parsers: TIMESTAMP_AS_TEXT },
            );
            // Guardar el token RSA original para que al restaurar un respaldo en otra PC
            // se re-verifique la firma criptográfica en lugar de confiar en JSON sin firma.
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ('license_signed_token', $1::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [JSON.stringify({
                    accountId,
                    token: cleanToken,
                    reason: effectiveReason,
                    tier: verified.tier || null,
                    supportExpiresAt: verified.supportExpiresAt || null,
                    issuedAt: verified.issuedAt,
                    appliedAt: new Date(liveClock.effectiveNowMs).toISOString(),
                })],
            );
            const nextMinIssuedAtMs = Math.max(prevIssuedMs, verified.issuedAtMs || 0);
            const nextHashes = [...new Set([...usedHashes, tokenHash])].slice(-50);
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ('license_used_tokens', $1::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [JSON.stringify({
                    minIssuedAtMs: nextMinIssuedAtMs,
                    hashes: nextHashes,
                })],
            );
            writeExternalSeal({
                clockHighWaterMs: liveClock.effectiveNowMs,
                minIssuedAtMs: nextMinIssuedAtMs,
                hashes: nextHashes,
            });
            return rows[0]
                ? {
                    ...rows[0],
                    reason: effectiveReason,
                    tier: verified.tier || null,
                    support_expires_at: verified.supportExpiresAt || null,
                }
                : null;
        });
    }

    async function getCurrentLicense() {
        return enqueue(async () => {
            const clock = await advanceClockHighWaterUnsafe();
            const licRow = (await db.query(
                'select account_id, product, status, max_cajas, max_sedes, expires_at from public.account_licenses order by updated_at desc limit 1',
                [],
                { parsers: TIMESTAMP_AS_TEXT },
            )).rows[0] || null;
            if (!licRow) return null;
            const storedLicMeta = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0]?.value || null;
            const storedReason = typeof storedLicMeta?.reason === 'string' && storedLicMeta.reason.trim()
                ? storedLicMeta.reason.trim()
                : null;
            const storedTier = normalizePackageTier(storedLicMeta?.tier);
            const storedSupportExpiresAt = typeof storedLicMeta?.supportExpiresAt === 'string' && storedLicMeta.supportExpiresAt.trim()
                ? storedLicMeta.supportExpiresAt.trim()
                : null;
            if (
                clock.rollbackDetected
                && licRow.expires_at
                && ['active', 'trial'].includes(licRow.status)
            ) {
                const expMs = Date.parse(licRow.expires_at);
                if (Number.isFinite(expMs) && expMs <= clock.effectiveNowMs) {
                    return {
                        ...licRow,
                        status: 'suspended',
                        reason: 'clock_rollback',
                        tier: storedTier,
                        support_expires_at: storedSupportExpiresAt,
                        clock_rollback_detected: true,
                    };
                }
            }
            return {
                ...licRow,
                reason: licRow.status === 'suspended' ? storedReason : null,
                tier: storedTier,
                support_expires_at: storedSupportExpiresAt,
            };
        });
    }

    async function getRedeemedPromoCode() {
        return enqueue(async () => {
            const row = (await db.query("select value from lan_auth.meta where key = 'promo_code_redeemed' limit 1")).rows[0];
            return row?.value?.code ? row.value : null;
        });
    }

    async function redeemPromoCode(user, rawCode, { allowLocalAdmin = false } = {}) {
        const isOwnerUser = Boolean(user?.id && !user.anonymous);
        if (!isOwnerUser && !allowLocalAdmin) {
            throw Object.assign(new Error('Solo el dueño puede canjear un código promocional.'), { status: 401 });
        }

        const parsed = parsePromoCode(rawCode);
        if (!parsed.valid) {
            throw Object.assign(new Error(parsed.error), { status: 400 });
        }

        return enqueue(async () => {
            const existingRow = (await db.query("select value from lan_auth.meta where key = 'promo_code_redeemed' limit 1")).rows[0];
            if (existingRow?.value?.code) {
                throw Object.assign(
                    new Error(`Este negocio ya canjeó un código promocional (${existingRow.value.code}). Solo se permite un canje por negocio.`),
                    { status: 409 },
                );
            }

            const liveClock = await advanceClockHighWaterUnsafe({ forcePersist: true });
            const accRows = isOwnerUser
                ? (await db.query('select id from public.accounts where owner_user_id = $1 limit 1', [user.id])).rows
                : (await db.query('select id from public.accounts order by created_at asc limit 1')).rows;
            const accountId = accRows[0]?.id;
            if (!accountId) throw Object.assign(new Error('Primero crea el negocio.'), { status: 400 });

            const licRes = await db.query(
                'select account_id, product, status, max_cajas, max_sedes, expires_at from public.account_licenses where account_id = $1 limit 1',
                [accountId],
                { parsers: TIMESTAMP_AS_TEXT },
            );
            const currentLic = licRes.rows[0];
            if (!currentLic) throw Object.assign(new Error('No se encontró la licencia del negocio.'), { status: 404 });
            if (currentLic.status === 'suspended') {
                throw Object.assign(new Error('Esta licencia está suspendida. Contacta a soporte para reactivarla.'), { status: 403 });
            }
            const currentExpMs = currentLic.expires_at ? Date.parse(currentLic.expires_at) : null;
            const isActivePaid = currentLic.status === 'active' && (currentExpMs === null || currentExpMs > liveClock.effectiveNowMs);
            if (isActivePaid) {
                throw Object.assign(new Error('Tu negocio ya cuenta con una licencia activa. Los códigos promocionales solo aplican en período de prueba.'), { status: 400 });
            }

            const baseMs = (Number.isFinite(currentExpMs) && currentExpMs > liveClock.effectiveNowMs)
                ? currentExpMs
                : liveClock.effectiveNowMs;
            const maxAllowedMs = liveClock.effectiveNowMs + MAX_UNVERIFIED_TRIAL_DAYS * 86_400_000;
            const nextExpMs = Math.min(baseMs + parsed.days * 86_400_000, maxAllowedMs);
            const nextExpiresAt = new Date(nextExpMs).toISOString();

            const { rows } = await db.query(
                `update public.account_licenses
                    set status = 'trial', expires_at = $2, updated_at = now()
                  where account_id = $1
                 returning account_id, product, status, max_cajas, max_sedes, expires_at`,
                [accountId, nextExpiresAt],
                { parsers: TIMESTAMP_AS_TEXT },
            );

            const promoMeta = {
                code: parsed.code,
                days: parsed.days,
                campaign: parsed.campaign,
                label: parsed.label,
                accountId,
                redeemedAt: new Date(liveClock.effectiveNowMs).toISOString(),
                expiresAt: nextExpiresAt,
            };
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ('promo_code_redeemed', $1::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [JSON.stringify(promoMeta)],
            );

            return { license: rows[0] || null, promo: promoMeta };
        });
    }

    async function setAccountLicense(accountId, { status = 'active', maxCajas = 5, maxSedes = 2, expiresAt = null } = {}) {
        return enqueue(async () => {
            const { rows } = await db.query(
                `update public.account_licenses
                    set status = $2, max_cajas = $3, max_sedes = $4, expires_at = $5, updated_at = now()
                  where account_id = $1
                 returning account_id, product, status, max_cajas, max_sedes, expires_at`,
                [accountId, status, maxCajas, maxSedes, expiresAt],
                { parsers: TIMESTAMP_AS_TEXT },
            );
            return rows[0] || null;
        });
    }

    async function dumpArchive(compression = 'gzip') {
        return enqueue(async () => db.dumpDataDir(compression));
    }

    async function exportJsonSnapshot() {
        return enqueue(async () => {
            const tables = [
                'accounts',
                'account_licenses',
                'sedes',
                'account_members',
                'member_badges',
                'account_devices',
                'account_records',
                'account_record_history',
                'account_sync_state',
                'stock_movements',
                'stock_levels',
                'device_counters',
                'caja_letter_counters',
                'sales',
                'stock_discrepancies',
                'customer_movements',
                'customer_balances',
                'supplier_movements',
                'supplier_balances',
                'shared_cash_shifts',
                'nube_settings',
            ];
            const data = {};
            for (const table of tables) {
                try {
                    data[table] = (await db.query(`select * from public.${table}`, [], { parsers: TIMESTAMP_AS_TEXT })).rows;
                } catch {
                    data[table] = [];
                }
            }
            const authUsers = (await db.query('select id, email, is_anonymous from auth.users', [], { parsers: TIMESTAMP_AS_TEXT })).rows;
            const ownerCredentials = (await db.query('select user_id, email, password_hash, created_at from lan_auth.owner_credentials', [], { parsers: TIMESTAMP_AS_TEXT })).rows;
            const offlineVerifiers = (await db.query('select member_id, salt, hash, no_pin, iterations, proof_key, updated_at from lan_auth.offline_pin_verifiers', [], { parsers: TIMESTAMP_AS_TEXT })).rows;
            const masterKeyRow = (await db.query("select value from lan_auth.meta where key = 'owner_master_key' limit 1")).rows[0];
            const licenseTokenRow = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0];
            const promoRow = (await db.query("select value from lan_auth.meta where key = 'promo_code_redeemed' limit 1")).rows[0];
            const clock = await advanceClockHighWaterUnsafe();
            return {
                format: 'preciosaldia-lan-snapshot-v1',
                lanId,
                exportedAt: new Date().toISOString(),
                clockHighWaterMs: clock.effectiveNowMs,
                tables: data,
                authUsers,
                ownerCredentials,
                offlineVerifiers,
                ownerMasterKey: masterKeyRow?.value?.custom ? masterKeyRow.value : null,
                licenseSignedToken: licenseTokenRow?.value?.token ? licenseTokenRow.value : null,
                promoCodeRedeemed: promoRow?.value?.code ? promoRow.value : null,
            };
        });
    }

    async function restoreJsonSnapshot(snapshot, { publicKeyJwk = DEFAULT_PUBLIC_KEY_JWK } = {}) {
        if (snapshot?.format !== 'preciosaldia-lan-snapshot-v1' || !snapshot?.tables) {
            throw Object.assign(new Error('El archivo no es un respaldo válido de Precios al Día LAN.'), { status: 400 });
        }
        const t = snapshot.tables;
        return enqueue(async () => {
            const snapshotClockMs = Number(snapshot.clockHighWaterMs || 0);
            if (Number.isFinite(snapshotClockMs) && snapshotClockMs > clockHighWaterMs) {
                clockHighWaterMs = snapshotClockMs;
            }
            const clock = await advanceClockHighWaterUnsafe({ forcePersist: true });
            const [prevUsedMetaRow, prevLicMetaRow, prevLicDbRow] = await Promise.all([
                db.query("select value from lan_auth.meta where key = 'license_used_tokens' limit 1"),
                db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1"),
                db.query('select account_id, status, expires_at from public.account_licenses order by updated_at desc limit 1', [], { parsers: TIMESTAMP_AS_TEXT }),
            ]);
            const prevUsedMeta = prevUsedMetaRow.rows[0]?.value || {};
            const prevLicMeta = prevLicMetaRow.rows[0]?.value || {};
            const prevLicDb = prevLicDbRow.rows[0] || null;
            const prevMinIssuedAtMs = Number.isFinite(Number(prevUsedMeta.minIssuedAtMs))
                ? Number(prevUsedMeta.minIssuedAtMs)
                : (prevLicMeta?.issuedAt && Number.isFinite(Date.parse(prevLicMeta.issuedAt))
                    ? Date.parse(prevLicMeta.issuedAt)
                    : 0);
            const prevWasSuspended = prevLicDb?.status === 'suspended';
            const prevTrialExpMs = (prevLicDb?.status === 'trial' && prevLicDb?.expires_at && Number.isFinite(Date.parse(prevLicDb.expires_at)))
                ? Date.parse(prevLicDb.expires_at)
                : null;

            let licenseRequiresReactivation = false;
            let verifiedLicenseMetaToPersist = null;

            await db.transaction(async (tx) => {
                await tx.exec('truncate public.accounts, public.stock_movements, public.customer_movements, public.nube_settings restart identity cascade;');
                await tx.exec('delete from lan_auth.pairing_codes; delete from lan_auth.offline_pin_verifiers; delete from lan_auth.sessions;');

                const neededUsers = new Map();
                for (const u of snapshot.authUsers || []) {
                    if (u?.id) neededUsers.set(u.id, { id: u.id, email: u.email ?? null, is_anonymous: Boolean(u.is_anonymous) });
                }
                for (const a of t.accounts || []) {
                    if (a?.owner_user_id && !neededUsers.has(a.owner_user_id)) {
                        neededUsers.set(a.owner_user_id, { id: a.owner_user_id, email: null, is_anonymous: false });
                    }
                }
                for (const d of t.account_devices || []) {
                    if (d?.auth_user_id && !neededUsers.has(d.auth_user_id)) {
                        neededUsers.set(d.auth_user_id, { id: d.auth_user_id, email: null, is_anonymous: true });
                    }
                    if (d?.registered_by && !neededUsers.has(d.registered_by)) {
                        neededUsers.set(d.registered_by, { id: d.registered_by, email: null, is_anonymous: false });
                    }
                }
                for (const u of neededUsers.values()) {
                    await tx.query(
                        `insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)
                         on conflict (id) do update set email = coalesce(excluded.email, auth.users.email), is_anonymous = excluded.is_anonymous`,
                        [u.id, u.email, u.is_anonymous],
                    );
                }

                for (const c of snapshot.ownerCredentials || []) {
                    await tx.query(
                        `insert into lan_auth.owner_credentials (user_id, email, password_hash, created_at)
                         values ($1, $2, $3, $4)
                         on conflict (user_id) do update set email = excluded.email, password_hash = excluded.password_hash`,
                        [c.user_id, c.email, c.password_hash, c.created_at || new Date().toISOString()],
                    );
                }

                // Nota: `stock_levels` se reconstruye automáticamente con el trigger AFTER INSERT de `stock_movements`.
                const insertOrder = [
                    'accounts',
                    'account_licenses',
                    'sedes',
                    'account_members',
                    'member_badges',
                    'account_devices',
                    'device_counters',
                    'account_records',
                    'account_record_history',
                    'sales',
                    'caja_letter_counters',
                    'stock_movements',
                    'stock_discrepancies',
                    'customer_movements',
                    'customer_balances',
                    'supplier_movements',
                    'supplier_balances',
                    'shared_cash_shifts',
                    'nube_settings',
                ];
                for (const table of insertOrder) {
                    let rows = t[table];
                    if (!Array.isArray(rows) || !rows.length) continue;

                    // Blindaje anti-piratería: nunca confiar en campos sueltos de `account_licenses`
                    // dentro de un archivo JSON restaurado. Solo se restauran licencias pagas/ampliadas
                    // si el respaldo trae un token con firma RSA válida para esa cuenta y que no sea
                    // anterior a una actualización/suspensión más reciente ya registrada en esta PC.
                    if (table === 'account_licenses') {
                        const signedTokenStr = snapshot?.licenseSignedToken?.token || null;
                        rows = rows.map((row) => {
                            const sameAccountAsCurrent = Boolean(
                                prevLicDb?.account_id
                                && String(prevLicDb.account_id).toLowerCase() === String(row.account_id).toLowerCase(),
                            );
                            if (signedTokenStr) {
                                try {
                                    const verified = verifySignedLicenseTokenPayload(signedTokenStr, publicKeyJwk, {
                                        expectedAccountId: row.account_id,
                                        effectiveNowMs: clock.effectiveNowMs,
                                        allowExpired: true,
                                    });
                                    const isOlderThanCurrentState = sameAccountAsCurrent
                                        && prevMinIssuedAtMs > 0
                                        && (verified.issuedAtMs === null || verified.issuedAtMs < prevMinIssuedAtMs);
                                    if (!isOlderThanCurrentState) {
                                        verifiedLicenseMetaToPersist = {
                                            accountId: row.account_id,
                                            token: String(signedTokenStr).trim(),
                                            reason: verified.reason || null,
                                            tier: verified.tier || null,
                                            supportExpiresAt: verified.supportExpiresAt || null,
                                            issuedAt: verified.issuedAt,
                                            appliedAt: snapshot.licenseSignedToken.appliedAt || new Date(clock.effectiveNowMs).toISOString(),
                                        };
                                        return {
                                            ...row,
                                            status: verified.status,
                                            max_cajas: verified.maxCajas,
                                            max_sedes: verified.maxSedes,
                                            expires_at: verified.expiresAt,
                                        };
                                    }
                                    // Token del respaldo es más viejo que la suspensión/actualización actual:
                                    // restaurar datos pero mantener suspendida hasta reactivar con código nuevo.
                                    licenseRequiresReactivation = true;
                                    return {
                                        ...row,
                                        status: 'suspended',
                                        max_cajas: verified.maxCajas,
                                        max_sedes: verified.maxSedes,
                                        expires_at: verified.expiresAt,
                                    };
                                } catch {
                                    // Firma inválida o de otro negocio: degradar abajo.
                                }
                            }

                            // Anti-trial infinito: si la PC ya estaba suspendida o tuvo una licencia firmada,
                            // nunca permitir volver a `trial` restaurando un JSON editado sin firma.
                            const expMs = row?.expires_at ? Date.parse(row.expires_at) : NaN;
                            const allowUnverifiedTrial = !prevWasSuspended && prevMinIssuedAtMs === 0;
                            const isBoundedTrial = allowUnverifiedTrial
                                && row?.status === 'trial'
                                && Number.isFinite(expMs)
                                && expMs <= clock.effectiveNowMs + 15 * 86_400_000;
                            if (isBoundedTrial) {
                                // Nunca extender un trial existente editando `expires_at` en el JSON
                                const cappedExpMs = (sameAccountAsCurrent && prevTrialExpMs !== null)
                                    ? Math.min(expMs, prevTrialExpMs)
                                    : expMs;
                                return {
                                    ...row,
                                    status: 'trial',
                                    max_cajas: Math.max(1, Math.min(2, Number(row.max_cajas) || 2)),
                                    max_sedes: 1,
                                    expires_at: new Date(cappedExpMs).toISOString(),
                                };
                            }

                            // Sin firma RSA válida para licencia activa/perpetua/ampliada:
                            // se restauran todos los datos del negocio, pero la licencia requiere reactivación.
                            licenseRequiresReactivation = true;
                            return {
                                ...row,
                                status: 'suspended',
                                max_cajas: 1,
                                max_sedes: 1,
                                expires_at: new Date(clock.effectiveNowMs).toISOString(),
                            };
                        });
                    }

                    await tx.query(
                        `insert into public.${table} select * from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
                        [JSON.stringify(rows)],
                    );
                }

                if (verifiedLicenseMetaToPersist) {
                    await tx.query(
                        `insert into lan_auth.meta (key, value, updated_at)
                         values ('license_signed_token', $1::jsonb, now())
                         on conflict (key) do update set value = excluded.value, updated_at = now()`,
                        [JSON.stringify(verifiedLicenseMetaToPersist)],
                    );
                } else if (!prevWasSuspended) {
                    await tx.query("delete from lan_auth.meta where key = 'license_signed_token'");
                }

                if (Array.isArray(t.customer_movements) && t.customer_movements.length) {
                    await tx.exec(
                        `select setval(pg_get_serial_sequence('public.customer_movements', 'seq'),
                                (select max(seq) from public.customer_movements), true)`,
                    );
                }
                if (Array.isArray(t.supplier_movements) && t.supplier_movements.length) {
                    await tx.exec(
                        `select setval(pg_get_serial_sequence('public.supplier_movements', 'seq'),
                                (select max(seq) from public.supplier_movements), true)`,
                    );
                }

                if (!Array.isArray(t.caja_letter_counters) || !t.caja_letter_counters.length) {
                    await tx.exec(`
                        insert into public.caja_letter_counters (account_id, caja_letter, last_number)
                        select s.account_id,
                               split_part(substr(s.number, 2), '-', 1) as caja_letter,
                               max(substring(s.number from position('-' in s.number) + 1)::integer) as last_number
                          from public.sales s
                         where s.number like '#%-%'
                           and substring(s.number from position('-' in s.number) + 1) ~ '^[0-9]+$'
                         group by s.account_id, split_part(substr(s.number, 2), '-', 1)
                        on conflict (account_id, caja_letter) do update
                           set last_number = greatest(public.caja_letter_counters.last_number, excluded.last_number);
                        insert into public.caja_letter_counters (account_id, caja_letter, last_number)
                        select d.account_id,
                               coalesce(d.caja_letter, 'Z') as caja_letter,
                               max(dc.last_number) as last_number
                          from public.device_counters dc
                          join public.account_devices d on d.id = dc.device_id
                         group by d.account_id, coalesce(d.caja_letter, 'Z')
                        on conflict (account_id, caja_letter) do update
                           set last_number = greatest(public.caja_letter_counters.last_number, excluded.last_number);
                    `);
                }

                for (const v of snapshot.offlineVerifiers || []) {
                    await tx.query(
                        `insert into lan_auth.offline_pin_verifiers (member_id, salt, hash, no_pin, iterations, proof_key, updated_at)
                         values ($1, $2, $3, $4, $5, $6, $7)
                         on conflict (member_id) do nothing`,
                        [v.member_id, v.salt, v.hash, Boolean(v.no_pin), v.iterations || 1000, v.proof_key || null, v.updated_at || new Date().toISOString()],
                    );
                }

                if (snapshot.ownerMasterKey?.custom && snapshot.ownerMasterKey?.hash) {
                    await tx.query(
                        `insert into lan_auth.meta (key, value, updated_at)
                         values ('owner_master_key', $1::jsonb, now())
                         on conflict (key) do update set value = excluded.value, updated_at = now()`,
                        [JSON.stringify({
                            hash: snapshot.ownerMasterKey.hash,
                            custom: true,
                            updatedAt: snapshot.ownerMasterKey.updatedAt || new Date().toISOString(),
                        })],
                    );
                }
                if (snapshot.promoCodeRedeemed?.code) {
                    await tx.query(
                        `insert into lan_auth.meta (key, value, updated_at)
                         values ('promo_code_redeemed', $1::jsonb, now())
                         on conflict (key) do nothing`,
                        [JSON.stringify(snapshot.promoCodeRedeemed)],
                    );
                }

                const rawInvariants = (await tx.query('select * from nube_private.verify_invariants()')).rows;
                // C19 (T14): `diferencias_abiertas` es un aviso informativo de sobreventa offline,
                // NO un descuadre de integridad; nunca debe abortar la restauración de un respaldo.
                const blockingInvariants = rawInvariants.filter((r) => r.check_name !== 'diferencias_abiertas');
                if (blockingInvariants.length) {
                    const first = blockingInvariants[0];
                    throw new Error(`El respaldo tiene descuadres internos: ${first.check_name || first.issue || 'invariante fallida'}`);
                }

                // C19 (T14): subir reset_epoch en todas las cuentas restauradas y emitir aviso
                // `reset` en account_sync_state para que las cajas limpien cursores y re-bajen todo.
                const restoredAccounts = (await tx.query('update public.accounts set reset_epoch = coalesce(reset_epoch, 0) + 1 returning id')).rows;
                for (const acc of restoredAccounts) {
                    await tx.query(
                        `insert into public.account_sync_state (account_id, collection, changed_at)
                         values ($1, 'reset', now())
                         on conflict (account_id, collection) do update set changed_at = excluded.changed_at`,
                        [acc.id],
                    );
                }
            });
            await markDirtyMutation();
            await flushCheckpointNow();
            const resetSyncRows = (
                await db.query(
                    "select account_id, collection, changed_at from public.account_sync_state where collection = 'reset'",
                    [],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows;
            const summary = await readServerSummaryUnsafe();
            return {
                ...summary,
                licenseRequiresReactivation,
                resetEvents: resetSyncRows.map((r) => ({ table: 'account_sync_state', account_id: r.account_id, new: r })),
            };
        });
    }

    async function getMeta(key) {
        return enqueue(async () => {
            const { rows } = await db.query('select value from lan_auth.meta where key = $1 limit 1', [key]);
            return rows[0]?.value ?? null;
        });
    }

    async function setMeta(key, value) {
        return enqueue(async () => {
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ($1, $2::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [key, JSON.stringify(value)],
            );
            return value;
        });
    }

    async function buildSupervisorSnapshot() {
        return enqueue(async () => {
            const accRows = (
                await db.query('select id, name, owner_user_id from public.accounts order by created_at limit 1')
            ).rows;
            const acc = accRows[0];
            if (!acc) return null;
            const ownerUser = { id: acc.owner_user_id, anonymous: false };
            const snapLicMeta = (await db.query("select value from lan_auth.meta where key = 'license_signed_token' limit 1")).rows[0]?.value || null;

            const data = await asUser(ownerUser, async (tx) => {
                const [daySummary, sales, sedes, products, customers, stockLevels, balances, discrepancies, settings, categoriesRec, closures, suppliers, supplierBalances, purchases, devices, productRotation, inventoryCounts, licSnapRes] = await Promise.all([
                    tx.query('select * from public.cash_day_summary()', [], { parsers: TIMESTAMP_AS_TEXT }),
                    tx.query(
                        'select id, number, total_usd, total_bs, rate, payload, status, offline, device_at, server_at, device_id, sede_id, voided_offline, void_auth_method, void_reason from public.sales order by server_at desc limit 150',
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query('select id, name from public.sedes where archived_at is null order by created_at'),
                    tx.query(
                        "select id, data, version, updated_at from public.account_records where collection = 'products' and deleted_at is null order by updated_at desc",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select id, data, version from public.account_records where collection = 'customers' and deleted_at is null",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query('select product_id, sede_id, qty from public.stock_levels'),
                    tx.query('select customer_id, balance_usd from public.customer_balances'),
                    tx.query(
                        'select id, product_id, expected_qty, sold_qty, created_at from public.stock_discrepancies where resolved_at is null order by created_at',
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select id, data, version, updated_at from public.account_records where collection = 'settings' and id = 'pdn_rate_v1' and deleted_at is null limit 1",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select id, data, version, updated_at from public.account_records where collection = 'settings' and id = 'my_categories_v1' and deleted_at is null limit 1",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select id, data, updated_at from public.account_records where collection = 'cash' and deleted_at is null and (data->>'tipo' = 'REGISTRO_CIERRE' or data->>'tipo' = 'CIERRE_CAJA') order by updated_at desc limit 30",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select id, data, version from public.account_records where collection = 'suppliers' and deleted_at is null",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query('select supplier_id, debt_usd from public.supplier_balances'),
                    tx.query(
                        "select id, data, updated_at from public.account_records where collection = 'purchases' and deleted_at is null order by updated_at desc limit 50",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        'select id, label, role, caja_letter, sede_id, last_seen_at from public.account_devices where revoked_at is null order by created_at',
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ),
                    tx.query(
                        "select product_id, round(sum(abs(qty))::numeric, 4) as sold_30d, count(distinct reference)::int as sales_count_30d from public.stock_movements where reason = 'VENTA' and qty < 0 and server_at >= now() - interval '30 days' group by product_id",
                        [],
                    ).catch(() => ({ rows: [] })),
                    tx.query(
                        "select id, data, updated_at from public.account_records where collection = 'inventory_counts' and deleted_at is null order by updated_at desc limit 30",
                        [],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ).catch(() => ({ rows: [] })),
                    tx.query(
                        'select status, expires_at from public.account_licenses where account_id = $1 limit 1',
                        [acc.id],
                        { parsers: TIMESTAMP_AS_TEXT },
                    ).catch(() => ({ rows: [] })),
                ]);
                const snapLic = licSnapRes?.rows?.[0] || null;
                const snapLicReason = snapLic?.status === 'suspended' && typeof snapLicMeta?.reason === 'string' && snapLicMeta.reason.trim()
                    ? snapLicMeta.reason.trim()
                    : null;

                return {
                    accountId: acc.id,
                    accountName: acc.name,
                    appVersion: LAN_APP_VERSION,
                    generatedAt: new Date().toISOString(),
                    license: snapLic ? {
                        status: snapLic.status,
                        reason: snapLicReason,
                        expires_at: snapLic.expires_at ?? null,
                    } : null,
                    daySummary: daySummary.rows,
                    sales: sales.rows,
                    sedes: sedes.rows,
                    products: products.rows,
                    customers: customers.rows,
                    stockLevels: stockLevels.rows.map((r) => ({ ...r, qty: Number(r.qty) || 0 })),
                    customerBalances: balances.rows.map((b) => ({ ...b, balance_usd: Number(b.balance_usd) || 0 })),
                    discrepancies: discrepancies.rows,
                    rateRecord: settings.rows[0] || null,
                    categoriesRecord: categoriesRec.rows[0] || null,
                    closures: closures.rows,
                    suppliers: suppliers.rows,
                    supplierBalances: supplierBalances.rows.map((s) => ({ ...s, debt_usd: Number(s.debt_usd) || 0 })),
                    purchases: purchases.rows,
                    devices: devices.rows,
                    productRotation: (productRotation?.rows || []).map((r) => ({
                        product_id: r.product_id,
                        sold_30d: Number(r.sold_30d) || 0,
                        sales_count_30d: Number(r.sales_count_30d) || 0,
                    })),
                    inventoryCounts: (inventoryCounts?.rows || []).map((r) => ({
                        ...(r.data && typeof r.data === 'object' ? r.data : {}),
                        id: r.id,
                        updatedAt: r.updated_at || r.data?.submittedAt || r.data?.createdAt || null,
                    })),
                };
            });
            return data;
        });
    }

    async function executeSupervisorCommand(action, payload = {}) {
        const summary = await getServerSummary();
        if (!summary?.accountId) {
            throw new Error('La Caja Principal aún no tiene un negocio creado.');
        }
        const ownerRes = await enqueue(async () => (
            await db.query('select owner_user_id from public.accounts where id = $1 limit 1', [summary.accountId])
        ).rows);
        const ownerId = ownerRes[0]?.owner_user_id;
        if (!ownerId) throw new Error('Dueño de cuenta no encontrado.');
        const ownerUser = { id: ownerId, anonymous: false };

        if (action === 'refresh_snapshot') {
            return { data: { refreshed: true }, events: [] };
        }

        const activeLicense = await getCurrentLicense();
        if (activeLicense?.status === 'suspended') {
            throw new Error('La licencia de este negocio está suspendida. No se pueden aplicar cambios remotos.');
        }
        const planCaps = evaluatePlanFeatures(activeLicense);
        if (!planCaps.canSupervisorRemote) {
            throw new Error(
                planCaps.supportStatus === 'expired'
                    ? 'Tu año de Servicio Técnico y Nube venció. Renueva para aplicar cambios desde el Supervisor remoto.'
                    : 'El Modo Supervisor remoto está incluido en el Plan Dueño Total.'
            );
        }

        if (action === 'save_product') {
            const res = await runRpc(ownerUser, 'push_records_v2', {
                p_session: null,
                p_collection: 'products',
                p_records: [{
                    id: payload.id,
                    data: payload.data,
                    ...(payload.base_version != null ? { base_version: payload.base_version } : {}),
                }],
            });
            if (res.error) throw new Error(res.error.message);
            let allEvents = [...(res.events || [])];
            if (Number(payload.initialStock) > 0 && payload.initialMovementId) {
                const stRes = await runRpc(ownerUser, 'process_stock_movements', {
                    p_session: null,
                    p_reason: 'INICIAL',
                    p_movements: [{
                        id: payload.initialMovementId,
                        product_id: payload.id,
                        qty: Number(payload.initialStock),
                        note: 'Stock inicial (Supervisor remoto)',
                    }],
                    p_reference: 'supervisor-remoto',
                    ...(payload.sedeId ? { p_sede_id: payload.sedeId } : {}),
                });
                if (stRes.error) throw new Error(stRes.error.message);
                allEvents = allEvents.concat(stRes.events || []);
            }
            return { data: res.data, events: allEvents };
        }

        if (action === 'delete_product') {
            const res = await runRpc(ownerUser, 'push_records_v2', {
                p_session: null,
                p_collection: 'products',
                p_records: [{
                    id: payload.id,
                    data: payload.data || { id: payload.id },
                    deleted: true,
                    ...(payload.base_version != null ? { base_version: payload.base_version } : {}),
                }],
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'adjust_stock') {
            const res = await runRpc(ownerUser, 'process_stock_movements', {
                p_session: null,
                p_reason: payload.reason || 'AJUSTE',
                p_movements: payload.movements || [],
                p_reference: 'supervisor-remoto',
                ...(payload.sedeId ? { p_sede_id: payload.sedeId } : {}),
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'update_rate') {
            const rawData = payload.data || {};
            const wrappedData = (rawData.value && typeof rawData.value === 'object') ? rawData : { value: rawData };
            const res = await runRpc(ownerUser, 'push_records_v2', {
                p_session: null,
                p_collection: 'settings',
                p_records: [{
                    id: 'pdn_rate_v1',
                    data: wrappedData,
                    ...(payload.base_version != null ? { base_version: payload.base_version } : {}),
                }],
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'void_sale') {
            const res = await runRpc(ownerUser, 'process_void', {
                p_session: null,
                p_sale_id: payload.saleId,
                p_reason: payload.reason || 'Anulada desde Supervisor remoto',
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'customer_payment') {
            const res = await runRpc(ownerUser, 'push_customer_movements', {
                p_session: null,
                p_movements: payload.movements || [],
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'resolve_discrepancy') {
            const res = await runRpc(ownerUser, 'resolve_discrepancy', {
                p_session: null,
                p_id: payload.discrepancyId,
                p_note: payload.note || 'Resuelto desde Supervisor remoto',
            });
            if (res.error) throw new Error(res.error.message);
            return { data: res.data, events: res.events || [] };
        }

        if (action === 'review_inventory_count') {
            const countId = String(payload.countId || '').trim();
            const decision = payload.decision === 'approve' ? 'approve' : 'reject';
            if (!countId) throw new Error('Falta el identificador del conteo.');

            const countRow = await asUser(ownerUser, async (tx) => {
                const r = await tx.query(
                    "select id, data from public.account_records where collection = 'inventory_counts' and id = $1 and deleted_at is null limit 1",
                    [countId],
                );
                return r.rows?.[0] || null;
            });
            if (!countRow?.data) {
                throw new Error('Conteo no encontrado en la Caja Principal.');
            }
            const existing = { ...countRow.data, id: countRow.id };
            if (existing.status !== 'pending_review') {
                return { data: { id: countId, status: existing.status, alreadyReviewed: true }, events: [] };
            }

            const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
            const nowIso = new Date().toISOString();
            const reviewNote = String(payload.reviewNote || '').trim();
            const updatedRecord = {
                ...existing,
                status: nextStatus,
                reviewedBy: {
                    id: ownerId,
                    name: String(payload.reviewedByName || 'Dueño (Supervisor)'),
                    role: 'DUENO',
                },
                reviewedAt: nowIso,
                reviewNote,
            };

            let allEvents = [];
            if (decision === 'approve') {
                const items = (Array.isArray(existing.items) ? existing.items : [])
                    .filter((it) => it && it.countedQty !== null && it.countedQty !== undefined && it.countedQty !== '');
                if (items.length > 0) {
                    const liveStockMap = await asUser(ownerUser, async (tx) => {
                        const r = await tx.query('select product_id, qty from public.stock_levels');
                        const map = new Map();
                        for (const row of r.rows || []) {
                            const pid = String(row.product_id);
                            map.set(pid, (map.get(pid) || 0) + (Number(row.qty) || 0));
                        }
                        return map;
                    });
                    const movements = items.map((it) => {
                        const pid = String(it.productId);
                        const granel = Boolean(it.isGranel);
                        const liveStock = liveStockMap.has(pid) ? liveStockMap.get(pid) : (Number(it.expectedQty) || 0);
                        const diffQty = Number(it.diffQty) || 0;
                        const rawTarget = granel
                            ? Math.round((liveStock + diffQty) * 1000) / 1000
                            : Math.round(liveStock + diffQty);
                        const finalStock = Math.max(0, rawTarget);
                        return {
                            id: crypto.randomUUID(),
                            product_id: pid,
                            qty: finalStock,
                            note: `Conteo aprobado desde Supervisor: ${existing.title || countId}`,
                        };
                    });
                    const stRes = await runRpc(ownerUser, 'process_stock_movements', {
                        p_session: null,
                        p_reason: 'CONTEO',
                        p_movements: movements,
                        p_reference: 'conteo-supervisor',
                    });
                    if (stRes.error) throw new Error(stRes.error.message);
                    allEvents = allEvents.concat(stRes.events || []);
                }
            }

            const recordsToPush = [{ id: countId, data: updatedRecord }];
            if (updatedRecord.sourceListId) {
                const parentRow = await asUser(ownerUser, async (tx) => {
                    const r = await tx.query(
                        "select id, data from public.account_records where collection = 'inventory_counts' and id = $1 and deleted_at is null limit 1",
                        [String(updatedRecord.sourceListId)],
                    );
                    return r.rows?.[0] || null;
                });
                if (parentRow?.data && parentRow.data.status === 'assigned' && parentRow.data.lastCountId === countId) {
                    recordsToPush.push({
                        id: parentRow.id,
                        data: { ...parentRow.data, lastCountStatus: nextStatus },
                    });
                }
            }

            const recRes = await runRpc(ownerUser, 'push_records_v2', {
                p_session: null,
                p_collection: 'inventory_counts',
                p_records: recordsToPush,
            });
            if (recRes.error) throw new Error(recRes.error.message);
            allEvents = allEvents.concat(recRes.events || []);
            return { data: { id: countId, status: nextStatus }, events: allEvents };
        }

        throw new Error(`Acción desconocida: ${action}`);
    }

    async function bootstrapLocalOwner() {
        const pwHash = await hashPassword(crypto.randomBytes(24).toString('hex'));
        return enqueue(async () => {
            const existing = (await db.query('select id, owner_user_id from public.accounts order by created_at limit 1')).rows;
            if (existing.length) {
                throw Object.assign(new Error('Ya existe un negocio configurado. Entra con tu PIN de dueño.'), { status: 403 });
            }
            const userId = crypto.randomUUID();
            const token = crypto.randomBytes(32).toString('hex');
            const email = `dueno-${userId.slice(0, 8)}@local.lan`;
            await db.transaction(async (tx) => {
                await tx.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, false)', [userId, email]);
                await tx.query('insert into lan_auth.owner_credentials (user_id, email, password_hash) values ($1, $2, $3)', [userId, email, pwHash]);
                await tx.query(OWNER_SESSION_INSERT_SQL, [token, userId]);
            });
            return { token, user: { id: userId, email, anonymous: false } };
        });
    }

    async function signInLocalOwnerByPin(pin) {
        const cleanPin = String(pin || '').trim();
        if (!/^[0-9]{6,32}$/.test(cleanPin)) {
            throw Object.assign(new Error('Escribe tu PIN de dueño (mínimo 6 números).'), { status: 400 });
        }
        return enqueue(async () => {
            const rows = (
                await db.query(
                    `select m.id as member_id, m.pin_hash, m.failed_attempts, m.lockouts, m.locked_until,
                            a.owner_user_id, u.email
                     from public.account_members m
                     join public.accounts a on a.id = m.account_id
                     join auth.users u on u.id = a.owner_user_id
                     where m.role = 'dueno' and m.active = true
                     order by m.created_at
                     limit 1`,
                    [],
                    { parsers: TIMESTAMP_AS_TEXT },
                )
            ).rows;
            const row = rows[0];
            if (!row) {
                throw Object.assign(new Error('Primero crea el negocio en esta Caja Principal.'), { status: 404 });
            }
            if (row.locked_until && Date.parse(row.locked_until) > Date.now()) {
                const secs = Math.max(1, Math.ceil((Date.parse(row.locked_until) - Date.now()) / 1000));
                throw Object.assign(new Error(`Demasiados intentos. Espera ${secs} segundos.`), { status: 429 });
            }
            const okRow = (
                await db.query("select ($1 = extensions.crypt($2, $1)) as valid", [row.pin_hash, cleanPin])
            ).rows[0];
            if (!okRow?.valid) {
                const fails = Number(row.failed_attempts || 0) + 1;
                if (fails >= 5) {
                    const lockSecs = Math.min(30 * (2 ** Number(row.lockouts || 0)), 15 * 60);
                    await db.query(
                        `update public.account_members
                            set failed_attempts = 0,
                                lockouts = lockouts + 1,
                                locked_until = now() + ($2 || ' seconds')::interval
                          where id = $1`,
                        [row.member_id, String(lockSecs)],
                    );
                } else {
                    await db.query('update public.account_members set failed_attempts = failed_attempts + 1 where id = $1', [row.member_id]);
                }
                throw Object.assign(new Error('PIN incorrecto.'), { status: 401 });
            }

            const token = crypto.randomBytes(32).toString('hex');
            await db.transaction(async (tx) => {
                await tx.query('update public.account_members set failed_attempts = 0, lockouts = 0, locked_until = null where id = $1', [row.member_id]);
                await tx.query(OWNER_SESSION_INSERT_SQL, [token, row.owner_user_id]);
            });
            return { token, user: { id: row.owner_user_id, email: row.email, anonymous: false } };
        });
    }

    function safeConstantMatch(aStr, bStr) {
        const a = Buffer.from(String(aStr ?? ''), 'utf8');
        const b = Buffer.from(String(bStr ?? ''), 'utf8');
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    }

    async function readMasterKeyMetaUnsafe() {
        const row = (await db.query("select value from lan_auth.meta where key = 'owner_master_key' limit 1")).rows[0];
        return row?.value || null;
    }

    async function readMasterKeyGuardUnsafe() {
        const row = (await db.query("select value from lan_auth.meta where key = 'master_key_guard' limit 1")).rows[0];
        return row?.value || { failedAttempts: 0, lockouts: 0, lockedUntil: null };
    }

    async function writeMasterKeyGuardUnsafe(guard) {
        await db.query(
            `insert into lan_auth.meta (key, value, updated_at)
             values ('master_key_guard', $1::jsonb, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [JSON.stringify(guard)],
        );
    }

    async function verifyMasterKeyUnsafe(rawMasterKey) {
        const cleanKey = String(rawMasterKey || '').trim();
        if (!cleanKey) {
            throw Object.assign(new Error('Escribe la Clave Maestra para continuar.'), { status: 401, code: 'MASTER_KEY_REQUIRED' });
        }
        const guard = await readMasterKeyGuardUnsafe();
        if (guard.lockedUntil && Date.parse(guard.lockedUntil) > Date.now()) {
            const secs = Math.max(1, Math.ceil((Date.parse(guard.lockedUntil) - Date.now()) / 1000));
            throw Object.assign(new Error(`Demasiados intentos con Clave Maestra. Espera ${secs} segundos.`), { status: 429, code: 'MASTER_KEY_LOCKED' });
        }

        const meta = await readMasterKeyMetaUnsafe();
        const isValid = (meta?.custom && meta?.hash)
            ? await verifyPassword(cleanKey, meta.hash)
            : safeConstantMatch(cleanKey, DEFAULT_LAN_MASTER_KEY);

        if (!isValid) {
            const fails = Number(guard.failedAttempts || 0) + 1;
            if (fails >= 5) {
                const lockSecs = Math.min(30 * (2 ** Number(guard.lockouts || 0)), 15 * 60);
                await writeMasterKeyGuardUnsafe({
                    failedAttempts: 0,
                    lockouts: Number(guard.lockouts || 0) + 1,
                    lockedUntil: new Date(Date.now() + lockSecs * 1000).toISOString(),
                });
            } else {
                await writeMasterKeyGuardUnsafe({
                    failedAttempts: fails,
                    lockouts: Number(guard.lockouts || 0),
                    lockedUntil: null,
                });
            }
            throw Object.assign(new Error('Clave Maestra incorrecta.'), { status: 401, code: 'INVALID_MASTER_KEY' });
        }

        if (guard.failedAttempts || guard.lockouts || guard.lockedUntil) {
            await writeMasterKeyGuardUnsafe({ failedAttempts: 0, lockouts: 0, lockedUntil: null });
        }
        return true;
    }

    async function getMasterKeyStatus() {
        return enqueue(async () => {
            const meta = await readMasterKeyMetaUnsafe();
            return {
                configured: true,
                isCustom: Boolean(meta?.custom && meta?.hash),
                updatedAt: meta?.updatedAt || null,
            };
        });
    }

    async function isOwnerMemberSessionUnsafe(memberSessionToken, deviceAuthUserId = null) {
        if (!memberSessionToken) return false;
        const cleanToken = String(memberSessionToken).trim();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanToken)) return false;
        const params = [cleanToken];
        let extraWhere = '';
        if (deviceAuthUserId) {
            params.push(deviceAuthUserId);
            extraWhere = ' and d.auth_user_id = $2';
        }
        const rows = (
            await db.query(
                `select m.id
                   from public.member_sessions s
                   join public.account_members m on m.id = s.member_id and m.active = true
                   join public.account_devices d on d.id = s.device_id and d.revoked_at is null
                  where s.token = $1::uuid
                    and s.ended_at is null
                    and s.expires_at > now()
                    and m.role = 'dueno'${extraWhere}
                  limit 1`,
                params,
            )
        ).rows;
        return rows.length > 0;
    }

    async function setOwnerMasterKey({
        newMasterKey,
        currentMasterKey = null,
        ownerUser = null,
        memberSessionToken = null,
        deviceAuthUserId = null,
    } = {}) {
        const cleanNew = String(newMasterKey || '').trim();
        if (cleanNew.length < 6 || cleanNew.length > 32) {
            throw Object.assign(new Error('La Clave Maestra debe tener entre 6 y 32 caracteres.'), { status: 400 });
        }
        if (/^0+$/.test(cleanNew)) {
            throw Object.assign(new Error('Elige una Clave Maestra distinta de puros ceros.'), { status: 400 });
        }

        const hash = await hashPassword(cleanNew);
        return enqueue(async () => {
            const acc = (await db.query('select id, owner_user_id from public.accounts order by created_at limit 1')).rows[0];
            if (!acc) {
                throw Object.assign(new Error('Primero crea el negocio en la Caja Principal.'), { status: 404 });
            }

            const hasOwnerAuth = Boolean(ownerUser?.id && !ownerUser.anonymous && ownerUser.id === acc.owner_user_id);
            const hasOwnerMemberSession = await isOwnerMemberSessionUnsafe(memberSessionToken, deviceAuthUserId);

            if (currentMasterKey !== null && String(currentMasterKey).trim() !== '') {
                await verifyMasterKeyUnsafe(currentMasterKey);
            } else if (!hasOwnerAuth && !hasOwnerMemberSession) {
                throw Object.assign(new Error('Solo el dueño puede configurar o cambiar la Clave Maestra.'), { status: 403 });
            }

            const updatedAt = new Date().toISOString();
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ('owner_master_key', $1::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [JSON.stringify({ hash, custom: true, updatedAt })],
            );
            await writeMasterKeyGuardUnsafe({ failedAttempts: 0, lockouts: 0, lockedUntil: null });
            await markDirtyMutation();
            return { ok: true, isCustom: true, updatedAt };
        });
    }

    async function authenticateWithMasterKey(masterKey, { newPin = null, deviceAuthUserId = null } = {}) {
        const hasNewPin = newPin !== null && newPin !== undefined && String(newPin).trim() !== '';
        const cleanPin = hasNewPin ? String(newPin).trim() : null;
        if (hasNewPin && (!/^[0-9]{6,32}$/.test(cleanPin) || cleanPin === '000000')) {
            throw Object.assign(new Error('El PIN nuevo debe tener 6 o más números y no puede ser 000000.'), { status: 400 });
        }

        return enqueue(async () => {
            await verifyMasterKeyUnsafe(masterKey);

            const rows = (
                await db.query(
                    `select m.id as member_id, m.display_name, m.role, m.account_id, m.pin_length,
                            a.owner_user_id, u.email
                     from public.account_members m
                     join public.accounts a on a.id = m.account_id
                     join auth.users u on u.id = a.owner_user_id
                     where m.role = 'dueno'
                     order by m.created_at
                     limit 1`,
                )
            ).rows;
            const row = rows[0];
            if (!row) {
                throw Object.assign(new Error('Todavía no existe un negocio creado.'), { status: 404 });
            }

            const ownerToken = crypto.randomBytes(32).toString('hex');
            let memberSession = null;
            let updatedMember = null;

            await db.transaction(async (tx) => {
                if (hasNewPin) {
                    const up = (
                        await tx.query(
                            `update public.account_members
                                set pin_hash = extensions.crypt($2, extensions.gen_salt('bf')),
                                    pin_length = length($2),
                                    active = true,
                                    failed_attempts = 0,
                                    lockouts = 0,
                                    locked_until = null
                              where id = $1
                              returning id, account_id, display_name, role, active, pin_length`,
                            [row.member_id, cleanPin],
                        )
                    ).rows[0];
                    updatedMember = up || null;
                    await tx.query('update public.member_sessions set ended_at = now() where member_id = $1 and ended_at is null', [row.member_id]);
                } else {
                    await tx.query(
                        `update public.account_members
                            set active = true,
                                failed_attempts = 0,
                                lockouts = 0,
                                locked_until = null
                          where id = $1`,
                        [row.member_id],
                    );
                }

                await tx.query(OWNER_SESSION_INSERT_SQL, [ownerToken, row.owner_user_id]);

                if (deviceAuthUserId) {
                    const dev = (
                        await tx.query(
                            'select id from public.account_devices where auth_user_id = $1 and account_id = $2 and revoked_at is null limit 1',
                            [deviceAuthUserId, row.account_id],
                        )
                    ).rows[0];
                    if (dev?.id) {
                        await tx.query('update public.account_devices set last_seen_at = now() where id = $1', [dev.id]);
                        const sesRow = (
                            await tx.query(
                                `insert into public.member_sessions (member_id, device_id, expires_at)
                                 values ($1, $2, now() + interval '12 hours')
                                 returning token, expires_at`,
                                [row.member_id, dev.id],
                                { parsers: TIMESTAMP_AS_TEXT },
                            )
                        ).rows[0];
                        if (sesRow?.token) {
                            memberSession = {
                                token: sesRow.token,
                                memberId: row.member_id,
                                name: row.display_name,
                                role: row.role,
                                expiresAt: sesRow.expires_at,
                            };
                        }
                    }
                }
            });

            if (hasNewPin) {
                await saveOfflinePinVerifier(row.member_id, cleanPin);
            }
            await markDirtyMutation();

            const events = updatedMember
                ? [{ table: 'account_members', account_id: row.account_id, new: updatedMember }]
                : [];

            return {
                token: ownerToken,
                user: { id: row.owner_user_id, email: row.email, anonymous: false },
                memberSession,
                pinChanged: hasNewPin,
                events,
            };
        });
    }

    async function resetLocalOwnerPin(newPin, masterKey) {
        return authenticateWithMasterKey(masterKey, { newPin });
    }

    async function rebindDevice(ownerUser, { deviceId, deviceUserId } = {}) {
        if (!ownerUser?.id || ownerUser.anonymous) {
            throw Object.assign(new Error('Solo el dueño puede reconectar una caja.'), { status: 403 });
        }
        const cleanDeviceId = String(deviceId || '').trim();
        const cleanDeviceUserId = String(deviceUserId || '').trim();
        if (!cleanDeviceId || !cleanDeviceUserId) {
            throw Object.assign(new Error('Faltan datos del equipo para reconectar.'), { status: 400 });
        }
        if (cleanDeviceUserId === ownerUser.id) {
            throw Object.assign(new Error('El equipo necesita su propia sesión.'), { status: 400 });
        }
        return enqueue(async () => {
            const acc = (await db.query('select id from public.accounts where owner_user_id = $1 limit 1', [ownerUser.id])).rows[0];
            if (!acc) {
                throw Object.assign(new Error('Solo el dueño puede reconectar equipos de este negocio.'), { status: 403 });
            }
            const target = (
                await db.query(
                    'select * from public.account_devices where id = $1 and account_id = $2 limit 1',
                    [cleanDeviceId, acc.id],
                )
            ).rows[0];
            if (!target || target.revoked_at) {
                throw Object.assign(new Error('Esa caja ya no está activa en este negocio.'), { status: 404 });
            }
            const userExists = (await db.query('select id from auth.users where id = $1 limit 1', [cleanDeviceUserId])).rows[0];
            if (!userExists) {
                throw Object.assign(new Error('La sesión de este equipo no es válida. Recarga la app.'), { status: 400 });
            }
            const collision = (
                await db.query('select id, revoked_at from public.account_devices where auth_user_id = $1 limit 1', [cleanDeviceUserId])
            ).rows[0];
            if (collision && collision.id !== target.id) {
                if (!collision.revoked_at) {
                    throw Object.assign(new Error('Esta PC ya está enlazada con otra caja activa.'), { status: 409 });
                }
                await db.query('update public.account_devices set auth_user_id = $1 where id = $2', [crypto.randomUUID(), collision.id]);
            }
            const updated = (
                await db.query(
                    `update public.account_devices
                        set auth_user_id = $2,
                            last_seen_at = now()
                      where id = $1 and account_id = $3
                      returning *`,
                    [target.id, cleanDeviceUserId, acc.id],
                )
            ).rows[0];
            return {
                device: updated,
                events: [{ table: 'account_devices', new: updated }],
            };
        });
    }

    // Mantenimiento periódico PGlite (CASO-019): poda sesiones/códigos vencidos y compacta estadísticas (VACUUM ANALYZE)
    // cada 7 días para que el rendimiento se mantenga constante tras 1+ año de uso.
    const MAINTENANCE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
    let maintenanceTimer = null;

    async function runMaintenance({ force = false } = {}) {
        return enqueue(async () => {
            if (!force) {
                const lastRow = (await db.query("select value from lan_auth.meta where key = 'last_maintenance_at' limit 1")).rows[0];
                const lastAt = Date.parse(lastRow?.value?.at || '');
                if (Number.isFinite(lastAt) && (Date.now() - lastAt) < MAINTENANCE_INTERVAL_MS) {
                    return { ran: false, skipped: true };
                }
            }
            await db.exec("delete from lan_auth.sessions where expires_at < now(); delete from lan_auth.pairing_codes where expires_at < now();");
            try {
                await db.exec('VACUUM ANALYZE;');
            } catch {
                try { await db.exec('ANALYZE;'); } catch { /* mejor esfuerzo */ }
            }
            const ranAt = new Date().toISOString();
            await db.query(
                `insert into lan_auth.meta (key, value, updated_at)
                 values ('last_maintenance_at', $1::jsonb, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`,
                [JSON.stringify({ at: ranAt })],
            );
            return { ran: true, at: ranAt };
        });
    }

    if (dataDir) {
        maintenanceTimer = setTimeout(() => {
            maintenanceTimer = null;
            runMaintenance().catch(() => {});
        }, 5 * 60_000);
        maintenanceTimer.unref?.();
    }

    async function getLiveDeviceIdsForAuthUsers(authUserIds = []) {
        const clean = [...new Set((Array.isArray(authUserIds) ? authUserIds : []).filter((id) => typeof id === 'string' && id.trim()))];
        if (!clean.length) return [];
        return enqueue(async () => {
            const { rows } = await db.query(
                'select id from public.account_devices where revoked_at is null and auth_user_id = any($1::uuid[])',
                [clean],
            );
            return rows.map((r) => String(r.id));
        });
    }

    async function close() {
        clearTimeout(checkpointTimer);
        checkpointTimer = null;
        clearTimeout(maintenanceTimer);
        maintenanceTimer = null;
        await enqueue(async () => {
            try { await db.exec('CHECKPOINT;'); } catch { /* ignorar */ }
            await db.close();
        });
    }

    return {
        db,
        lanId,
        hasPendingBackupChanges: () => hasBackupChanges,
        markBackupSaved: () => { hasBackupChanges = false; },
        runMaintenance,
        createDeviceSession,
        signUpOwner,
        signInOwner,
        bootstrapLocalOwner,
        signInLocalOwnerByPin,
        resetLocalOwnerPin,
        authenticateWithMasterKey,
        getMasterKeyStatus,
        setOwnerMasterKey,
        getSessionByToken,
        signOutToken,
        updateOwnerPassword,
        getServerSummary,
        createPairingCode,
        claimPairingCode,
        rebindDevice,
        runSelectQuery,
        runRpc,
        buildOfflinePassport,
        applyOfflineLicenseToken,
        getCurrentLicense,
        getRedeemedPromoCode,
        redeemPromoCode,
        setAccountLicense,
        getClockStatus,
        syncServerClock,
        dumpArchive,
        exportJsonSnapshot,
        restoreJsonSnapshot,
        getMeta,
        setMeta,
        buildSupervisorSnapshot,
        executeSupervisorCommand,
        getLiveDeviceIdsForAuthUsers,
        close,
    };
}
