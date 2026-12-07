/**
 * Registro central y motor de resolución de plantillas estacionales.
 *
 * Para agregar una fecha nueva (Halloween, San Valentín, Madres, Carnaval, Black Friday…):
 * 1. Crea `src/theme/templates/<nombre>.js` usando `defineSeasonalTemplate({...})`.
 * 2. Impórtala y agrégala al arreglo `SEASONAL_THEMES` abajo.
 * No hace falta tocar NubeScreens ni SeasonalBackdrop.
 */
import { useEffect, useState } from 'react';
import { navidadTemplate } from './templates/navidad.js';
import { anoNuevoTemplate } from './templates/anoNuevo.js';

export const SEASONAL_STORAGE_KEY = 'pda_seasonal_theme_mode';
export const SEASONAL_CHANGE_EVENT = 'pda:seasonal-theme-change';
/** Interruptor maestro: pon en `true` para reactivar las plantillas estacionales (Navidad, Año Nuevo, etc.). */
export const SEASONAL_THEMES_ENABLED = false;

/** Catálogo oficial de plantillas registradas. */
export const SEASONAL_THEMES = [
    navidadTemplate,
    anoNuevoTemplate,
];

const THEME_BY_ID = Object.fromEntries(SEASONAL_THEMES.map((t) => [t.id, t]));

/** Devuelve la plantilla que corresponde a la fecha indicada (o null si es fecha normal o están desactivadas). */
export function getSeasonalThemeForDate(date = new Date()) {
    if (!SEASONAL_THEMES_ENABLED) return null;
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const month = d.getMonth() + 1;
    const day = d.getDate();

    let winner = null;
    for (const theme of SEASONAL_THEMES) {
        if (theme.matchesDate(month, day)) {
            if (!winner || theme.priority > winner.priority) {
                winner = theme;
            }
        }
    }
    return winner;
}

/** Valida que un modo guardado sea 'auto', 'none' o un id existente. */
export function normalizeSeasonalMode(value) {
    if (value === 'auto' || value === 'none') return value;
    if (typeof value === 'string' && THEME_BY_ID[value]) return value;
    return 'auto';
}

export function readSeasonalThemeMode() {
    if (typeof window === 'undefined') return 'auto';
    try {
        return normalizeSeasonalMode(window.localStorage.getItem(SEASONAL_STORAGE_KEY));
    } catch {
        return 'auto';
    }
}

export function saveSeasonalThemeMode(mode) {
    const safeMode = normalizeSeasonalMode(mode);
    if (typeof window === 'undefined') return safeMode;
    try {
        window.localStorage.setItem(SEASONAL_STORAGE_KEY, safeMode);
    } catch {
        // Ignorar si el almacenamiento está restringido
    }
    try {
        window.dispatchEvent(new CustomEvent(SEASONAL_CHANGE_EVENT, { detail: { mode: safeMode } }));
    } catch {
        // Ignorar en entornos sin CustomEvent
    }
    return safeMode;
}

/** Resuelve el modo activo, la plantilla final a mostrar y la plantilla que tocaría por fecha. */
export function resolveActiveSeasonalTheme(mode, date = new Date()) {
    if (!SEASONAL_THEMES_ENABLED) {
        return { mode: 'none', theme: null, autoTheme: null };
    }
    const safeMode = normalizeSeasonalMode(mode);
    const autoTheme = getSeasonalThemeForDate(date);
    if (safeMode === 'none') {
        return { mode: safeMode, theme: null, autoTheme };
    }
    if (safeMode === 'auto') {
        return { mode: safeMode, theme: autoTheme, autoTheme };
    }
    return { mode: safeMode, theme: THEME_BY_ID[safeMode] || null, autoTheme };
}

/** Hook reactivo sincronizado entre pestañas y componentes. */
export function useSeasonalTheme(now = null) {
    const [mode, setMode] = useState(() => readSeasonalThemeMode());

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const sync = () => setMode(readSeasonalThemeMode());
        const onStorage = (e) => {
            if (e.key === SEASONAL_STORAGE_KEY || e.key === null) sync();
        };
        window.addEventListener(SEASONAL_CHANGE_EVENT, sync);
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(SEASONAL_CHANGE_EVENT, sync);
            window.removeEventListener('storage', onStorage);
        };
    }, []);

    const { theme, autoTheme } = resolveActiveSeasonalTheme(mode, now || new Date());

    const setSeasonalMode = (nextMode) => {
        const saved = saveSeasonalThemeMode(nextMode);
        setMode(saved);
    };

    return { mode, theme, autoTheme, setSeasonalMode };
}
