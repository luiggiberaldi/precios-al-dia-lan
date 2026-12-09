/**
 * clockGuard.js — Marca de agua temporal (High-Water Mark) contra atraso del reloj del sistema.
 *
 * Guarda en localStorage la fecha/hora más reciente observada. Si alguien atrasa
 * el reloj de Windows más allá de la tolerancia benigna (15 min) para intentar
 * revivir una licencia vencida o demo, `getMonotonicNowMs()` devuelve la marca
 * más alta conocida en lugar del reloj manipulado.
 */

export const CLOCK_HWM_KEY = 'pda_clock_hwm_v1';
export const CLOCK_DRIFT_TOLERANCE_MS = 15 * 60 * 1000; // 15 min para ajustes benignos/NTP
const PERSIST_INTERVAL_MS = 60 * 1000; // evitar escrituras excesivas en cada render

let inMemoryMaxMs = 0;
let lastPersistAt = 0;

function readStoredMaxMs(storage) {
    try {
        const raw = storage?.getItem?.(CLOCK_HWM_KEY);
        if (!raw) return 0;
        const parsed = JSON.parse(raw);
        const val = Number(parsed?.maxSeenMs ?? parsed);
        return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
        return 0;
    }
}

function writeStoredMaxMs(storage, maxSeenMs) {
    try {
        storage?.setItem?.(
            CLOCK_HWM_KEY,
            JSON.stringify({ maxSeenMs, updatedAt: new Date(maxSeenMs).toISOString() }),
        );
    } catch {
        /* almacenamiento bloqueado o lleno */
    }
}

/**
 * Devuelve una marca de tiempo monotónica (nunca retrocede más allá de la tolerancia).
 *
 * @param {{ storage?: Storage | null, rawNow?: number, forcePersist?: boolean }} [opts]
 * @returns {number}
 */
export function getMonotonicNowMs({
    storage = typeof localStorage !== 'undefined' ? localStorage : null,
    rawNow = Date.now(),
    forcePersist = false,
} = {}) {
    const stored = readStoredMaxMs(storage);
    const baseline = Math.max(inMemoryMaxMs, stored);

    if (baseline > 0 && rawNow < baseline - CLOCK_DRIFT_TOLERANCE_MS) {
        // Reloj atrasado significativamente: mantener la marca más alta observada.
        inMemoryMaxMs = baseline;
        return baseline;
    }

    const effective = Math.max(baseline, rawNow);
    inMemoryMaxMs = effective;

    if (storage && (forcePersist || stored === 0 || effective - lastPersistAt >= PERSIST_INTERVAL_MS)) {
        writeStoredMaxMs(storage, effective);
        lastPersistAt = effective;
    }
    return effective;
}

/**
 * Indica si el reloj actual del equipo está atrasado respecto a la marca de agua guardada.
 *
 * @param {{ storage?: Storage | null, rawNow?: number }} [opts]
 * @returns {boolean}
 */
export function isClockRollbackDetected({
    storage = typeof localStorage !== 'undefined' ? localStorage : null,
    rawNow = Date.now(),
} = {}) {
    const baseline = Math.max(inMemoryMaxMs, readStoredMaxMs(storage));
    return baseline > 0 && rawNow < baseline - CLOCK_DRIFT_TOLERANCE_MS;
}

/** Solo para tests unitarios: limpia el estado en memoria del módulo. */
export function _resetClockGuardForTests() {
    inMemoryMaxMs = 0;
    lastPersistAt = 0;
}
