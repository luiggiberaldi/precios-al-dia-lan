import { saleSellerName, formatSaleCode } from './saleHistoryInfo';
import { getLocalISODate } from './dateHelpers';
import { mulR, divR, round0, round2 } from './dinero';

function parseTimeToMinutes(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return null;
    const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
}

export function getSaleCashierLabel(sale) {
    const raw = saleSellerName(sale) || sale?.cashier?.nombre || sale?.cashier?.name || '';
    return String(raw).trim();
}

/**
 * Extrae los nombres únicos de cajeros/vendedores presentes en el listado de ventas.
 */
export function extractCashierOptions(sales = []) {
    const set = new Set();
    for (const s of Array.isArray(sales) ? sales : []) {
        const name = getSaleCashierLabel(s);
        if (name) set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
}

/**
 * Filtra registros por cajero y/o ventana horaria local (`HH:MM` a `HH:MM`).
 * Si ambos filtros están vacíos, devuelve el arreglo original sin clonar.
 */
export function filterSalesByTimeAndCashier(sales = [], { timeFrom = '', timeTo = '', cashier = 'all' } = {}) {
    const list = Array.isArray(sales) ? sales : [];
    const filterCashier = cashier && cashier !== 'all' ? String(cashier).trim() : '';
    const minFrom = parseTimeToMinutes(timeFrom);
    const minTo = parseTimeToMinutes(timeTo);
    const hasTimeFilter = minFrom !== null || minTo !== null;

    if (!filterCashier && !hasTimeFilter) return list;

    return list.filter((s) => {
        if (!s) return false;
        if (filterCashier) {
            if (getSaleCashierLabel(s) !== filterCashier) return false;
        }
        if (hasTimeFilter) {
            if (!s.timestamp) return false;
            const d = new Date(s.timestamp);
            if (Number.isNaN(d.getTime())) return false;
            const mins = d.getHours() * 60 + d.getMinutes();
            if (minFrom !== null && minTo !== null) {
                if (minFrom <= minTo) {
                    if (mins < minFrom || mins > minTo) return false;
                } else {
                    // Turno nocturno que cruza medianoche (ej. 22:00 a 06:00)
                    if (mins < minFrom && mins > minTo) return false;
                }
            } else if (minFrom !== null && mins < minFrom) {
                return false;
            } else if (minTo !== null && mins > minTo) {
                return false;
            }
        }
        return true;
    });
}

function escapeCsvCell(value) {
    let str = value == null ? '' : String(value);
    // Neutralizar inyección de fórmulas en Excel (=, +, -, @ al inicio)
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function formatPaymentMethods(sale) {
    if (Array.isArray(sale?.payments) && sale.payments.length > 0) {
        return sale.payments
            .map((p) => p?.methodLabel || p?.label || p?.methodId || p?.method || '')
            .filter(Boolean)
            .join(' + ');
    }
    return sale?.paymentMethod || sale?.tipo || '';
}

const CSV_MONEY_FMT = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
});

/**
 * Construye un CSV compatible con Excel (UTF-8 con BOM) a partir de ventas filtradas.
 */
export function buildSalesCsv(sales = [], { bcvRate = 0 } = {}) {
    const headers = [
        'Fecha',
        'Hora',
        'Código',
        'Tipo',
        'Cajero',
        'Cliente',
        'Métodos de pago',
        'Total USD',
        'Total Bs',
        'Estado',
    ];

    const rows = (Array.isArray(sales) ? sales : []).map((s) => {
        const d = s?.timestamp ? new Date(s.timestamp) : null;
        const validDate = d && !Number.isNaN(d.getTime());
        const fecha = validDate ? getLocalISODate(d) : '';
        const hora = validDate
            ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
            : '';
        const totalUsd = round2(Number(s?.totalUsd) || 0);
        const rawBs = Number(s?.totalBs);
        const totalBs = Number.isFinite(rawBs) && rawBs > 0
            ? round2(rawBs)
            : round2(mulR(totalUsd, Number(s?.rate) || bcvRate || 0));
        const estado = s?.status === 'ANULADA' ? 'Anulada' : 'Completada';

        return [
            fecha,
            hora,
            formatSaleCode(s),
            s?.tipo || 'VENTA',
            getSaleCashierLabel(s) || 'Sin asignar',
            s?.customerName || s?.clientName || 'Contado',
            formatPaymentMethods(s),
            CSV_MONEY_FMT.format(totalUsd),
            CSV_MONEY_FMT.format(totalBs),
            estado,
        ].map(escapeCsvCell).join(',');
    });

    return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}

const LIBRO_SALE_TYPES = new Set(['VENTA', 'VENTA_FIADA', 'VENTA_CASHEA']);

/**
 * Construye el Libro de Ventas en CSV (UTF-8 con BOM, compatible con Excel)
 * con las columnas fiscales estándar de Venezuela (Providencia SNAT/2026/00093):
 * Fecha, Hora, N° Comprobante, N° Control, RIF/C.I., Cliente, Exento, Base, % IVA, IVA, IGTF, Total Bs, Total USD, Tasa BCV, Estatus.
 * Las ventas anuladas permanecen listadas con montos en 0 para preservar la secuencia correlativa.
 */
export function buildLibroVentasCsv(sales = [], { bcvRate = 0 } = {}) {
    const headers = [
        'Fecha',
        'Hora',
        'N° Comprobante',
        'N° Control',
        'RIF / C.I.',
        'Cliente / Razón Social',
        'Ventas Exentas (Bs)',
        'Base Imponible (Bs)',
        '% IVA',
        'IVA (Bs)',
        'IGTF (Bs)',
        'Total Factura (Bs)',
        'Total USD',
        'Tasa BCV',
        'Estatus',
    ];

    const list = (Array.isArray(sales) ? sales : [])
        .filter((s) => s && LIBRO_SALE_TYPES.has(s.tipo || 'VENTA'))
        .slice()
        .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));

    const rows = list.map((s) => {
        const d = s?.timestamp ? new Date(s.timestamp) : null;
        const validDate = d && !Number.isNaN(d.getTime());
        const fecha = validDate ? getLocalISODate(d) : '';
        const hora = validDate
            ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
            : '';
        const isVoid = s?.status === 'ANULADA';
        const rate = Number(s?.rate) > 0 ? Number(s.rate) : (Number(bcvRate) > 0 ? Number(bcvRate) : 0);
        const totalUsd = isVoid ? 0 : round2(Number(s?.totalUsd) || 0);
        const rawBs = Number(s?.totalBs);
        const totalBs = isVoid
            ? 0
            : (Number.isFinite(rawBs) && rawBs > 0 ? round2(rawBs) : round2(mulR(totalUsd, rate)));

        let exemptBs = 0;
        let baseBs = 0;
        let ivaBs = 0;
        let ivaPct = '0%';
        const igtfBs = isVoid
            ? 0
            : (Number(s?.igtfBs) > 0
                ? round2(Number(s.igtfBs))
                : (Number(s?.igtfUsd) > 0 ? round2(mulR(Number(s.igtfUsd), rate)) : 0));

        if (!isVoid) {
            const b = s?.ivaBreakdown;
            if (b && Array.isArray(b.groups)) {
                exemptBs = round2(Number(b.exemptBs) || 0);
                baseBs = round2(b.groups.reduce((acc, g) => acc + (Number(g.baseBs) || 0), 0));
                ivaBs = round2(b.groups.reduce((acc, g) => acc + (Number(g.ivaBs) || 0), 0));
                const rates = b.groups.filter((g) => Number(g.rate) > 0).map((g) => `${g.rate}%`);
                ivaPct = rates.length > 0 ? rates.join(' / ') : '0%';
            } else if (Number(s?.ivaUsd) > 0) {
                const ivaU = round2(Number(s.ivaUsd));
                const baseU = round2(s?.baseUsd != null ? Number(s.baseUsd) : Math.max(0, totalUsd - ivaU - (Number(s?.igtfUsd) || 0)));
                baseBs = round2(mulR(baseU, rate));
                ivaBs = round2(s?.ivaBs != null ? Number(s.ivaBs) : mulR(ivaU, rate));
                const inferred = baseU > 0 ? round0(mulR(divR(ivaU, baseU), 100)) : 0;
                ivaPct = inferred > 0 ? `${inferred}%` : '16%';
            } else {
                // Venta registrada sin IVA activo: se refleja en Exento para cuadrar el total del libro.
                exemptBs = round2(Math.max(0, totalBs - igtfBs));
            }
        }

        return [
            fecha,
            hora,
            formatSaleCode(s),
            s?.fiscalControlNumber || '',
            s?.customerDocument || '',
            s?.customerName || s?.clientName || 'Consumidor Final',
            CSV_MONEY_FMT.format(exemptBs),
            CSV_MONEY_FMT.format(baseBs),
            ivaPct,
            CSV_MONEY_FMT.format(ivaBs),
            CSV_MONEY_FMT.format(igtfBs),
            CSV_MONEY_FMT.format(totalBs),
            CSV_MONEY_FMT.format(totalUsd),
            CSV_MONEY_FMT.format(rate),
            isVoid ? 'Anulada' : 'Activa',
        ].map(escapeCsvCell).join(',');
    });

    return `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
}
