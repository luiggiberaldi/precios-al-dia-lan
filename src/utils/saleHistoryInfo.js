/**
 * Datos de identificación de una venta para el historial: quién cobró, correlativo de la
 * nube y fecha con hora. Funciones puras (las usa SalesHistory y sus pruebas).
 */

/** Quién hizo la venta: lo guardado al cobrar, el vendedor remoto o quien la subió a la nube. */
export function saleSellerName(sale) {
    if (!sale) return null;
    return sale.vendedor || sale.remoteSale?.sellerName || sale._vendedor || null;
}

/**
 * Convierte un correlativo del servidor (`#A-00035`, `B-00012`) a código legible por caja
 * (`C1-00035`, `C2-00012`). Si ya tiene otro formato, solo quita el `#` inicial.
 */
export function formatCajaCorrelative(raw) {
    if (!raw) return null;
    const clean = String(raw).trim().replace(/^#/, '');
    if (!clean) return null;
    const match = /^([A-Z])-([0-9]+)$/i.exec(clean);
    if (match) {
        const idx = match[1].toUpperCase().charCodeAt(0) - 64; // A=1, B=2, ...
        if (idx >= 1 && idx <= 26) return `C${idx}-${match[2]}`;
    }
    return clean;
}

/** Correlativo oficial legible de la venta (p. ej. «C1-00001»), sin el «#». */
export function saleNubeNumber(sale) {
    const raw = sale?.nube?.number || sale?.number;
    return formatCajaCorrelative(raw);
}

/**
 * Código único visible de la venta para historial, recibo en pantalla y ticket impreso:
 *  1) Correlativo oficial del servidor formateado por caja (`C1-00035`, `C2-00012`).
 *  2) Fallback local (`#0000078`) cuando la venta se creó sin servidor o sigue pendiente.
 *  3) Fallback de 6 caracteres del ID si no hay número.
 */
export function formatSaleCode(sale) {
    if (!sale) return '';
    const official = saleNubeNumber(sale);
    if (official) return official;
    if (sale.saleNumber != null && sale.saleNumber !== '' && Number(sale.saleNumber) > 0) {
        return `#${String(sale.saleNumber).padStart(7, '0')}`;
    }
    if (sale.id) return `#${String(sale.id).substring(0, 6).toUpperCase()}`;
    return '';
}

/** «17/11/2026 · 02:11 p. m.» (fecha y hora locales de Venezuela). */
export function formatSaleDateTime(timestamp) {
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return '';
    const date = d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
    return `${date} · ${time}`;
}
