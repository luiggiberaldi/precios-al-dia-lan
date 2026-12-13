// Utilidad pura para normalizar Cédula / RIF venezolano (Providencia SNAT/2026/00093).
// Prefijos oficiales: V (Venezolano), J (Jurídico), E (Extranjero), G (Gobierno), P (Pasaporte).

export const FISCAL_DOC_PREFIXES = Object.freeze(['V', 'J', 'E', 'G', 'P']);

/**
 * Separa un documento guardado (ej. "J-12345678-9" o "12345678") en { prefix, number }.
 * Si no tiene prefijo explícito, usa `defaultPrefix` ('V').
 */
export function splitFiscalDoc(raw = '', defaultPrefix = 'V') {
    const clean = String(raw || '').trim().toUpperCase();
    if (!clean) return { prefix: defaultPrefix, number: '' };
    const match = /^([VJEGP])\s*-?\s*(.*)$/.exec(clean);
    if (match) {
        return { prefix: match[1], number: match[2].trim() };
    }
    return { prefix: defaultPrefix, number: clean };
}

/**
 * Une prefijo + número limpio en formato estándar "V-12345678" o "J-12345678-9".
 * Si el número está vacío devuelve "" (para no guardar "V-" suelto).
 */
export function joinFiscalDoc(prefix = 'V', number = '') {
    const num = String(number || '').trim().toUpperCase().replace(/^[VJEGP]\s*-?\s*/, '');
    if (!num) return '';
    const safePrefix = FISCAL_DOC_PREFIXES.includes(prefix) ? prefix : 'V';
    return `${safePrefix}-${num}`;
}

/**
 * Normaliza un correo opcional (minúsculas, sin espacios). Devuelve '' si está vacío.
 */
export function normalizeOptionalEmail(raw = '') {
    return String(raw || '').trim().toLowerCase();
}
