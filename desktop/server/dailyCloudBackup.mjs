/**
 * Respaldo diario automático en la nube (Cloudflare R2) para Precios al Día LAN.
 *
 * Optimizado al máximo:
 * - Solo corre en la Caja Principal (nunca en cajas secundarias).
 * - Máximo 1 subida al día (fecha Venezuela) y solo si cambió el SHA-256 real de los datos.
 * - Comprimido con gzip nivel 9 (~85-90% menos peso), sin contraseñas ni hashes de PIN.
 * - Empaquetado en el formato exacto `2.0` que lee `ShareInventoryModal.jsx`, para que
 *   pueda entregarse por código temporal (24 h) o archivo `.json.gz` desde la Estación.
 */
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { evaluatePlanFeatures } from './planFeaturesCore.mjs';

export const DEFAULT_DAILY_BACKUP_ORIGIN = 'https://preciosaldia-app.preciosaldiaoficial.workers.dev';
const META_KEY = 'daily_cloud_backup_state';
const CHECK_INTERVAL_MS = 60 * 60_000; // revisa 1 vez por hora si toca subir hoy
const INITIAL_DELAY_MS = 45_000;       // espera 45s tras arrancar para no competir con el arranque
const MANUAL_COOLDOWN_MS = 5 * 60_000; // enfriamiento de 5 min para botón manual

export function caracasDayString(now = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Caracas',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).formatToParts(now);
        const y = parts.find((p) => p.type === 'year')?.value;
        const m = parts.find((p) => p.type === 'month')?.value;
        const d = parts.find((p) => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
        // fallback local
    }
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Convierte un snapshot de `lanDb.exportJsonSnapshot()` al formato portable `2.0`
 * (sin credenciales de dueño ni hashes de PIN).
 */
export function buildPortableBackupFromLanSnapshot(snapshot) {
    const tables = snapshot?.tables || {};
    const account = Array.isArray(tables.accounts) ? tables.accounts[0] : null;
    if (!account?.id) {
        return null;
    }

    const records = Array.isArray(tables.account_records) ? tables.account_records : [];
    const activeRecords = records.filter((r) => !r.deleted_at && r.data != null);

    // Stock actual real por product_id (sumando sedes si hubiera más de una)
    const stockMap = new Map();
    const stockLevels = Array.isArray(tables.stock_levels) ? tables.stock_levels : [];
    for (const row of stockLevels) {
        const pid = String(row.product_id ?? '');
        if (!pid) continue;
        const prev = stockMap.get(pid) || 0;
        const qty = Number(row.qty ?? row.stock ?? row.quantity ?? 0);
        stockMap.set(pid, prev + (Number.isFinite(qty) ? qty : 0));
    }

    // Saldo real por customer_id
    const balanceMap = new Map();
    const custBalances = Array.isArray(tables.customer_balances) ? tables.customer_balances : [];
    for (const row of custBalances) {
        const cid = String(row.customer_id ?? '');
        if (!cid) continue;
        balanceMap.set(cid, {
            deuda: Number(row.debt ?? row.deuda ?? 0) || 0,
            favor: Number(row.favor ?? row.credit ?? row.saldo_favor ?? 0) || 0,
        });
    }

    const products = [];
    const customers = [];
    const suppliers = [];
    const paymentMethods = [];
    let categories = null;
    const ls = {};

    for (const rec of activeRecords) {
        const data = rec.data;
        if (rec.collection === 'products') {
            const pid = String(data?.id ?? rec.id);
            const liveStock = stockMap.has(pid) ? stockMap.get(pid) : Number(data?.stock ?? 0) || 0;
            products.push({ ...data, id: data?.id ?? rec.id, stock: liveStock });
        } else if (rec.collection === 'customers') {
            const cid = String(data?.id ?? rec.id);
            const bal = balanceMap.get(cid);
            customers.push(bal ? { ...data, id: data?.id ?? rec.id, deuda: bal.deuda, saldoFavor: bal.favor } : { ...data, id: data?.id ?? rec.id });
        } else if (rec.collection === 'suppliers') {
            suppliers.push({ ...data, id: data?.id ?? rec.id });
        } else if (rec.collection === 'payment_methods') {
            paymentMethods.push({ ...data, id: data?.id ?? rec.id });
        } else if (rec.collection === 'settings') {
            if (rec.id === 'my_categories_v1' || rec.id === 'categories') {
                categories = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : categories);
            } else if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
                for (const [k, v] of Object.entries(data)) {
                    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
                        ls[k] = String(v);
                    }
                }
            }
        }
    }

    if (account.name && !ls.business_name) {
        ls.business_name = String(account.name);
    }

    const rawSales = Array.isArray(tables.sales) ? tables.sales : [];
    const sales = rawSales
        .filter((s) => !s.deleted_at)
        .map((s) => (s.payload && typeof s.payload === 'object' ? { ...s.payload, id: s.payload.id ?? s.id } : s));

    const idb = {
        bodega_products_v1: products,
        ...(categories ? { my_categories_v1: categories } : {}),
        bodega_customers_v1: customers,
        bodega_suppliers_v1: suppliers,
        bodega_payment_methods_v1: paymentMethods,
        bodega_sales_v1: sales,
    };

    const contentForHash = JSON.stringify({ idb, ls });
    const sha256 = crypto.createHash('sha256').update(contentForHash, 'utf8').digest('hex');

    const now = new Date();
    const payload = {
        version: '2.0',
        app: 'PreciosAlDia',
        timestamp: now.toISOString(),
        groups: ['inventory', 'customers', 'sales', 'config'],
        includeStock: true,
        data: { idb, ls },
    };

    return {
        accountId: String(account.id),
        businessName: String(account.name || ls.business_name || 'Negocio'),
        payload,
        sha256,
        counts: {
            products: products.length,
            customers: customers.length,
            sales: sales.length,
        },
    };
}

export function createDailyCloudBackupManager({
    lanDb,
    endpointBase = process.env.LAN_DAILY_BACKUP_API_URL || DEFAULT_DAILY_BACKUP_ORIGIN,
    fetchImpl = globalThis.fetch,
    log = console,
} = {}) {
    const cleanBase = String(endpointBase || DEFAULT_DAILY_BACKUP_ORIGIN).trim().replace(/\/+$/, '');
    let startupTimer = null;
    let periodicTimer = null;
    let inFlight = null;

    async function readState() {
        try {
            const raw = await lanDb.getMeta?.(META_KEY);
            return raw && typeof raw === 'object' ? raw : {};
        } catch {
            return {};
        }
    }

    async function writeState(patch) {
        const current = await readState();
        const next = { ...current, ...patch };
        try {
            await lanDb.setMeta?.(META_KEY, next);
        } catch {
            // best-effort
        }
        return next;
    }

    async function ensureSecret(state) {
        if (state.secret && typeof state.secret === 'string' && state.secret.length >= 32) {
            return state.secret;
        }
        const secret = crypto.randomBytes(24).toString('hex');
        await writeState({ secret });
        return secret;
    }

    async function getStatus() {
        const s = await readState();
        return {
            enabled: true,
            lastUploadedDay: s.lastUploadedDay || null,
            lastUploadedAt: s.lastUploadedAt || null,
            lastCheckedAt: s.lastCheckedAt || null,
            lastSizeBytes: Number(s.lastSizeBytes || 0) || 0,
            lastError: s.lastError || null,
            counts: s.counts || null,
            today: caracasDayString(),
            upToDateToday: s.lastUploadedDay === caracasDayString(),
        };
    }

    async function runBackup({ force = false } = {}) {
        if (inFlight) return inFlight;

        inFlight = (async () => {
            const now = new Date();
            const today = caracasDayString(now);
            const state = await readState();

            // Respetar paquete comercial y año de Servicio Técnico (nunca frena las copias locales en disco)
            const currentLic = await lanDb.getCurrentLicense?.().catch(() => null);
            const planCaps = evaluatePlanFeatures(currentLic, now.getTime());
            if (!planCaps.canCloudBackup) {
                const msg = planCaps.supportStatus === 'expired'
                    ? 'Tu año de Servicio Técnico y Nube venció. Tus copias locales en la PC siguen funcionando; renueva para reactivar el respaldo diario en la nube.'
                    : 'El respaldo diario en la nube está incluido desde el Plan Comercial. Tus copias locales en la PC siguen funcionando.';
                await writeState({ lastCheckedAt: now.toISOString(), lastError: force ? msg : null });
                return { ok: true, skipped: true, reason: 'plan_or_support_expired', message: msg, status: await getStatus() };
            }

            if (!force && state.lastUploadedDay === today) {
                return { ok: true, skipped: true, reason: 'already_uploaded_today', status: await getStatus() };
            }
            if (force && state.lastManualAt && (now.getTime() - Date.parse(state.lastManualAt)) < MANUAL_COOLDOWN_MS) {
                return {
                    ok: true,
                    skipped: true,
                    reason: 'cooldown',
                    message: 'Ya se guardó una copia hace unos minutos. Espera un momento antes de volver a subir.',
                    status: await getStatus(),
                };
            }

            const snapshot = await lanDb.exportJsonSnapshot();
            const built = buildPortableBackupFromLanSnapshot(snapshot);
            if (!built) {
                return { ok: true, skipped: true, reason: 'no_account', status: await getStatus() };
            }
            const totalRecords = built.counts.products + built.counts.customers + built.counts.sales;
            if (totalRecords === 0) {
                await writeState({ lastCheckedAt: now.toISOString(), lastError: null });
                return { ok: true, skipped: true, reason: 'empty', status: await getStatus() };
            }

            // Si no cambió nada desde la última subida exitosa, no gastamos datos ni escrituras R2.
            if (!force && state.lastSha256 && state.lastSha256 === built.sha256) {
                await writeState({
                    lastUploadedDay: today,
                    lastCheckedAt: now.toISOString(),
                    lastError: null,
                    counts: built.counts,
                });
                return { ok: true, skipped: true, reason: 'unchanged', status: await getStatus() };
            }

            const secret = await ensureSecret(state);
            const jsonBytes = Buffer.from(JSON.stringify(built.payload), 'utf8');
            const gzipBytes = zlib.gzipSync(jsonBytes, { level: 9 });
            const dataB64 = gzipBytes.toString('base64');

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 30_000);
            try {
                const res = await fetchImpl(`${cleanBase}/api/daily-backup/upload`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Backup-Secret': secret,
                    },
                    body: JSON.stringify({
                        accountId: built.accountId,
                        businessName: built.businessName,
                        day: today,
                        sha256: built.sha256,
                        counts: built.counts,
                        data: dataB64,
                    }),
                    signal: controller.signal,
                });
                const resJson = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(resJson?.error || `Error ${res.status} subiendo respaldo diario`);
                }
                const savedAt = resJson?.lastBackupAt || now.toISOString();
                await writeState({
                    lastUploadedDay: today,
                    lastUploadedAt: savedAt,
                    lastCheckedAt: now.toISOString(),
                    lastManualAt: force ? now.toISOString() : state.lastManualAt || null,
                    lastSha256: built.sha256,
                    lastSizeBytes: gzipBytes.length,
                    lastError: null,
                    counts: built.counts,
                });
                log.info?.(`[DailyCloudBackup] Copia diaria guardada en R2 (${today}, ${Math.round(gzipBytes.length / 1024)} KB)`);
                return { ok: true, skipped: !!resJson?.skipped, sizeBytes: gzipBytes.length, status: await getStatus() };
            } catch (err) {
                const msg = err?.name === 'AbortError'
                    ? 'Tiempo de espera agotado al subir la copia diaria'
                    : (err?.message || 'Sin conexión para subir la copia diaria');
                await writeState({ lastCheckedAt: now.toISOString(), lastError: msg });
                log.warn?.(`[DailyCloudBackup] Reintentará más tarde: ${msg}`);
                return { ok: false, error: msg, status: await getStatus() };
            } finally {
                clearTimeout(timeout);
            }
        })();

        try {
            return await inFlight;
        } finally {
            inFlight = null;
        }
    }

    function start() {
        if (startupTimer || periodicTimer) return;
        startupTimer = setTimeout(() => {
            startupTimer = null;
            runBackup({ force: false }).catch(() => {});
        }, INITIAL_DELAY_MS);
        startupTimer.unref?.();

        periodicTimer = setInterval(() => {
            runBackup({ force: false }).catch(() => {});
        }, CHECK_INTERVAL_MS);
        periodicTimer.unref?.();
    }

    function stop() {
        if (startupTimer) {
            clearTimeout(startupTimer);
            startupTimer = null;
        }
        if (periodicTimer) {
            clearInterval(periodicTimer);
            periodicTimer = null;
        }
    }

    return { start, stop, getStatus, runBackup };
}
