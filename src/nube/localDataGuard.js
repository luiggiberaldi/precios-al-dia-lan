/**
 * Protección contra mezcla accidental de inventarios al vincular o abrir una caja.
 *
 * Si una PC trae productos/clientes guardados de antes en su memoria local (por ejemplo,
 * de otro negocio o de una instalación previa) y se conecta a una Caja Principal distinta
 * o por primera vez, detiene el arranque de la sincronización y permite al dueño elegir:
 *   - 'primary_only': limpiar esta PC y usar solo los datos de la Caja Principal (recomendado).
 *   - 'merge': conservar los datos locales para fusionarlos con la Caja Principal.
 *
 * En el uso diario normal de una caja ya vinculada a la misma cuenta, no interrumpe ni pregunta nada.
 */
import localforage from 'localforage';
import { wipeLocalData } from './accountReset';

/** Cuenta a la que pertenecen actualmente los datos locales de esta PC (en pdn_sync). */
export const BOUND_ACCOUNT_KEY = 'pdn_bound_account_v1';
/** Bandera temporal cuando el equipo acaba de vincularse, reasignarse o cambiar de servidor LAN. */
export const PENDING_CHECK_KEY = 'pdn_pending_local_check_v1';

const SERVER_PAGE_SIZE = 1000;
const MAX_SERVER_PAGES = 25;

let defaultStoreInstances = null;
function defaultStores() {
    if (!defaultStoreInstances) {
        defaultStoreInstances = {
            appStore: localforage.createInstance({ name: 'BodegaApp', storeName: 'bodega_app_data' }),
            shadowStore: localforage.createInstance({ name: 'BodegaApp', storeName: 'bodega_shadow_backups' }),
            syncStore: localforage.createInstance({ name: 'PreciosAlDiaNube', storeName: 'pdn_sync' }),
            storage: globalThis.localStorage,
        };
    }
    return defaultStoreInstances;
}

const asArray = (v) => (Array.isArray(v) ? v : []);

/** Marca que la próxima conexión debe revisar si hay datos locales previos en esta PC. */
export async function markPendingLocalDataCheck(stores = {}) {
    const { syncStore } = { ...defaultStores(), ...stores };
    await syncStore.setItem(PENDING_CHECK_KEY, true);
}

/** Asocia los datos locales de esta PC a la cuenta actual y limpia la bandera pendiente. */
export async function bindLocalDataToAccount(accountId, stores = {}) {
    if (!accountId) return;
    const { syncStore } = { ...defaultStores(), ...stores };
    await syncStore.setItem(BOUND_ACCOUNT_KEY, {
        accountId: String(accountId),
        boundAt: new Date().toISOString(),
    });
    await syncStore.removeItem(PENDING_CHECK_KEY);
}

/** Lee un resumen rápido de los datos locales almacenados en esta PC. */
export async function readLocalInventorySummary(stores = {}) {
    const { appStore } = { ...defaultStores(), ...stores };
    const [rawProducts, rawCustomers, rawSuppliers, rawSales] = await Promise.all([
        appStore.getItem('bodega_products_v1').catch(() => []),
        appStore.getItem('bodega_customers_v1').catch(() => []),
        appStore.getItem('bodega_suppliers_v1').catch(() => []),
        appStore.getItem('bodega_sales_v1').catch(() => []),
    ]);
    return {
        products: asArray(rawProducts).filter((p) => p && typeof p === 'object'),
        customers: asArray(rawCustomers).filter((c) => c && typeof c === 'object'),
        suppliers: asArray(rawSuppliers).filter((s) => s && typeof s === 'object'),
        sales: asArray(rawSales).filter((s) => s && typeof s === 'object'),
    };
}

/**
 * Obtiene los IDs de productos activos en la Caja Principal / servidor.
 * Devuelve un Set<string>, o null si no se pudo consultar (sin red o cliente incompleto).
 */
export async function fetchServerProductIds(client) {
    if (!client || typeof client.from !== 'function') return null;
    try {
        const ids = new Set();
        for (let page = 0; page < MAX_SERVER_PAGES; page += 1) {
            const from = page * SERVER_PAGE_SIZE;
            const to = from + SERVER_PAGE_SIZE - 1;
            let query = client.from('account_records')
                .select('id')
                .eq('collection', 'products')
                .is('deleted_at', null);
            if (typeof query.order === 'function') query = query.order('id');
            if (typeof query.range === 'function') query = query.range(from, to);
            const { data, error } = await query;
            if (error || !Array.isArray(data)) return null;
            for (const row of data) {
                if (row?.id !== undefined && row?.id !== null) ids.add(String(row.id));
            }
            if (data.length < SERVER_PAGE_SIZE || typeof query.range !== 'function') break;
        }
        return ids;
    } catch {
        return null;
    }
}

/**
 * Revisa si esta PC tiene inventario/datos locales que no pertenecen a la Caja Principal
 * actual y podrían mezclarse al sincronizar.
 */
export async function inspectLocalDataConflict(client, accountId, stores = {}) {
    if (!accountId) return { hasConflict: false };
    const all = { ...defaultStores(), ...stores };
    const targetAccountId = String(accountId);

    const [bound, pendingCheck] = await Promise.all([
        all.syncStore.getItem(BOUND_ACCOUNT_KEY).catch(() => null),
        all.syncStore.getItem(PENDING_CHECK_KEY).catch(() => false),
    ]);

    // Uso diario normal: esta PC ya está vinculada a la misma cuenta y no acaba de reasignarse.
    if (!pendingCheck && bound?.accountId && String(bound.accountId) === targetAccountId) {
        return { hasConflict: false };
    }

    // Actualización silenciosa para PCs que ya sincronizaban con esta cuenta antes de existir esta guarda.
    if (!pendingCheck && !bound) {
        const prodSync = await all.syncStore.getItem('pdn_sync_products_v1').catch(() => null);
        const alreadySyncedBefore = Boolean(
            prodSync && (prodSync.lastPulled || (prodSync.versions && Object.keys(prodSync.versions).length > 0)),
        );
        if (alreadySyncedBefore) {
            await bindLocalDataToAccount(targetAccountId, all);
            return { hasConflict: false };
        }
    }

    const local = await readLocalInventorySummary(all);
    const hasAnyLocalData = local.products.length > 0
        || local.customers.length > 0
        || local.suppliers.length > 0
        || local.sales.length > 0;

    if (!hasAnyLocalData) {
        await bindLocalDataToAccount(targetAccountId, all);
        return { hasConflict: false };
    }

    const serverIds = await fetchServerProductIds(client);
    if (serverIds === null) {
        // Sin conexión o servidor no disponible: no bloquear ni borrar nada; volverá a revisar al reconectar.
        return { hasConflict: false, skipped: true };
    }

    const localOnlyProducts = local.products.filter(
        (p) => p?.id === undefined || p?.id === null || !serverIds.has(String(p.id)),
    );

    const hasForeignProducts = localOnlyProducts.length > 0;
    const hasForeignContactsOnly = !hasForeignProducts
        && local.products.length === 0
        && (local.customers.length > 0 || local.suppliers.length > 0);

    if (!hasForeignProducts && !hasForeignContactsOnly) {
        await bindLocalDataToAccount(targetAccountId, all);
        return { hasConflict: false };
    }

    const sampleNames = localOnlyProducts
        .map((p) => String(p?.name || p?.nombre || '').trim())
        .filter(Boolean)
        .slice(0, 6);

    return {
        hasConflict: true,
        accountId: targetAccountId,
        localProductsCount: local.products.length,
        localOnlyProductsCount: localOnlyProducts.length,
        localCustomersCount: local.customers.length,
        localSuppliersCount: local.suppliers.length,
        localSalesCount: local.sales.length,
        serverProductsCount: serverIds.size,
        sampleNames,
    };
}

/**
 * Aplica la decisión elegida por el usuario ante un conflicto de datos locales:
 *   - 'primary_only': borra los datos locales viejos de esta PC para descargar limpio desde la Caja Principal.
 *   - 'merge': conserva los datos locales para que la sincronización los fusione con la Caja Principal.
 */
export async function resolveLocalDataConflict(mode, accountId, stores = {}) {
    if (mode !== 'primary_only' && mode !== 'merge') {
        throw new Error(`Modo de resolución no válido: ${mode}`);
    }
    const all = { ...defaultStores(), ...stores };
    if (mode === 'primary_only') {
        await wipeLocalData(all, { keepSettings: false });
    }
    await bindLocalDataToAccount(accountId, all);
    return { mode };
}
