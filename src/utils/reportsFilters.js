import { saleSellerName, formatSaleCode } from './saleHistoryInfo';
import { getLocalISODate } from './dateHelpers';
import { mulR, round2 } from './dinero';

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
