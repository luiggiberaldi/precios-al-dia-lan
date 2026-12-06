/**
 * Enganche entre storageService (heredado) y el sincronizador de la nube.
 *
 * storageService no conoce a la nube: solo pregunta aquí si hay un manejador activo.
 * Mientras la puerta de la nube no lo instale (o con la nube apagada), todo sigue
 * igual que en Bodega. Un solo desvío corto en el archivo heredado (baranda G9).
 */
import { useSyncExternalStore } from 'react';

let handler = null;
const activeListeners = new Set();

export function setNubeLocalWriteHandler(fn) {
    const next = typeof fn === 'function' ? fn : null;
    if (handler === next) return;
    handler = next;
    for (const listener of [...activeListeners]) {
        try { listener(); } catch { /* noop */ }
    }
}

/** ¿La nube se encarga de sincronizar? (si sí, no se usa el sincronizador viejo). */
export function isNubeSyncActive() {
    return handler !== null;
}

function subscribeNubeSyncActive(listener) {
    activeListeners.add(listener);
    return () => activeListeners.delete(listener);
}

/** Hook reactivo para vistas que muestran paneles multi-caja solo cuando el sync está activo. */
export function useNubeSyncActive() {
    return useSyncExternalStore(subscribeNubeSyncActive, isNubeSyncActive, isNubeSyncActive);
}

// Escrituras avisadas que aún se están encolando (para poder esperarlas).
const inFlight = new Set();

/** Avisa de una escritura local. Nunca lanza: un error de red no rompe el guardado local. */
export function notifyNubeLocalWrite(key, value) {
    if (!handler) return false;
    try {
        const job = Promise.resolve(handler(key, value)).catch((e) => console.warn('[nube] no se pudo encolar', key, e?.message || e));
        inFlight.add(job);
        job.finally(() => inFlight.delete(job));
    } catch (e) {
        console.warn('[nube] no se pudo encolar', key, e?.message || e);
    }
    return true;
}

// ─── Subir el stock YA (ajuste confirmado en Inventario) ─────────────────────
// La puerta de la nube instala aquí quién sube los ajustes de stock en cola:
// fn() → { ok, message?, queued? }.
let stockFlusher = null;

export function setNubeStockFlusher(fn) {
    stockFlusher = typeof fn === 'function' ? fn : null;
}

// ─── Ajustar baseline de stock tras venta/anulación (C1) ─────────────────────
let stockBaselineAdjuster = null;

export function setNubeStockBaselineAdjuster(fn) {
    stockBaselineAdjuster = typeof fn === 'function' ? fn : null;
}

/**
 * Actualiza el baseline local de stockWatcher tras una escritura con `skipSyncPush: true`
 * (venta o anulación) para impedir doble deducción/restauración. Nunca lanza.
 */
export async function adjustNubeStockBaseline(deltas) {
    if (!stockBaselineAdjuster || !deltas) return false;
    try {
        await stockBaselineAdjuster(deltas);
        return true;
    } catch (e) {
        console.warn('[nube] no se pudo ajustar el baseline de stock', e?.message || e);
        return false;
    }
}

// ─── Encolar conteo físico explícito (CONTEO objetivo en servidor) ───────────
let stockCountSubmitter = null;

export function setNubeStockCountSubmitter(fn) {
    stockCountSubmitter = typeof fn === 'function' ? fn : null;
}

export async function submitNubeStockCount(productId, targetQty, note) {
    if (!stockCountSubmitter) return false;
    try {
        await stockCountSubmitter(productId, targetQty, note);
        return true;
    } catch (e) {
        console.warn('[nube] no se pudo encolar conteo físico', e?.message || e);
        return false;
    }
}

// ─── Encolar movimiento explícito con motivo y nota (COMPRA, AJUSTE, etc.) ───
let stockMovementSubmitter = null;

export function setNubeStockMovementSubmitter(fn) {
    stockMovementSubmitter = typeof fn === 'function' ? fn : null;
}

export async function submitNubeStockMovement(productId, delta, reason, note) {
    if (!stockMovementSubmitter) return false;
    try {
        await stockMovementSubmitter(productId, delta, reason, note);
        return true;
    } catch (e) {
        console.warn('[nube] no se pudo encolar movimiento de stock', e?.message || e);
        return false;
    }
}

/**
 * Espera a que las escrituras ya avisadas se encolen y sube los ajustes de stock al
 * momento. null con la nube apagada (Bodega sigue igual). Nunca lanza.
 */
export async function flushNubeStockNow() {
    if (!stockFlusher) return null;
    await Promise.all([...inFlight]);
    try {
        return (await stockFlusher()) || { ok: true };
    } catch (e) {
        return { ok: false, message: e?.message || String(e) };
    }
}

// ─── Subir todas las colas antes de cerrar sesión de empleado ─────────────────
let allFlusher = null;

export function setNubeAllFlusher(fn) {
    allFlusher = typeof fn === 'function' ? fn : null;
}

/**
 * Espera escrituras locales en vuelo y fuerza subida de colas pendientes (caja, ventas,
 * stock, cartera) antes de invalidar el token de sesión al salir a «¿Quién está operando?».
 * Con tope de tiempo para no bloquear nunca la interfaz si no hay red.
 */
export async function flushNubeBeforeLogout(timeoutMs = 2500) {
    if (!handler && !allFlusher && inFlight.size === 0) return false;
    const run = async () => {
        if (inFlight.size > 0) await Promise.allSettled([...inFlight]);
        if (allFlusher) await allFlusher();
    };
    try {
        await Promise.race([
            run(),
            new Promise((resolve) => setTimeout(resolve, timeoutMs)),
        ]);
        return true;
    } catch (e) {
        console.warn('[nube] no se pudo completar flush previo al cierre de sesión:', e?.message || e);
        return false;
    }
}

// ─── Restaurar un respaldo con la nube activa ────────────────────────────────
// Ajustes → Importar respaldo escribe directo en el equipo. Con la nube activa eso no
// basta: el stock y los saldos viajan por sus libros, no dentro de los productos. La
// puerta de la nube instala aquí quién sube el respaldo: { check(), upload(json, opts) }.
let backupRestorer = null;

export function setNubeBackupRestorer(restorer) {
    backupRestorer = restorer && typeof restorer.upload === 'function' ? restorer : null;
}

/** null con la nube apagada (la restauración sigue igual que en Bodega). */
export function getNubeBackupRestorer() {
    return backupRestorer;
}
