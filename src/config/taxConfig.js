// Configuración fiscal (IVA + IGTF).
//
// - IVA general editable desde Ajustes; 16% de fábrica.
// - Cada producto puede tener `ivaRate` propio: undefined/null = usar la general, 0 = exento.
// - `ivaEnabled` arranca en false: no cambia ningún total hasta que el dueño lo active.
// - `ivaIncluded`: los precios ya traen el IVA. El total no cambia; el IVA se saca del
//   precio (base = precio / (1 + %)). En false (de fábrica) el IVA se suma encima.
// - `igtfEnabled`: apagado de fábrica (solo Sujetos Pasivos Especiales). Cuando está activo,
//   aplica `igtfRate` (3% por defecto) únicamente sobre el monto pagado en divisas (USD/COP).

import { notifyBusinessConfigChanged } from '../nube/businessConfigSync';
import { mulR, round2, sumR } from '../utils/dinero';

const TAX_CONFIG_KEY = 'tax_config_v1';

export const IVA_FACTORY_RATE = 16;
export const IGTF_FACTORY_RATE = 3;

export const DEFAULT_TAX_CONFIG = Object.freeze({
    ivaEnabled: false,
    ivaRate: IVA_FACTORY_RATE,
    ivaIncluded: false,
    igtfEnabled: false,
    igtfRate: IGTF_FACTORY_RATE,
});

/** Devuelve un número válido entre 0 y 100, o null si la entrada no es válida. */
export function normalizeIvaRate(value) {
    if (value === '' || value === null || value === undefined) return null;
    const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.').trim());
    if (!Number.isFinite(n) || n < 0 || n > 100) return null;
    return Math.round(n * 100) / 100;
}

/** Normaliza una configuración cruda (de localStorage o de entrada) a una válida. */
export function sanitizeTaxConfig(raw) {
    const rate = normalizeIvaRate(raw?.ivaRate);
    const igtfRate = normalizeIvaRate(raw?.igtfRate);
    return {
        ivaEnabled: raw?.ivaEnabled === true,
        ivaRate: rate ?? IVA_FACTORY_RATE,
        ivaIncluded: raw?.ivaIncluded === true,
        igtfEnabled: raw?.igtfEnabled === true,
        igtfRate: igtfRate ?? IGTF_FACTORY_RATE,
    };
}

/** Determina si un pago corresponde a moneda extranjera gravable con IGTF (USD/COP, excluye Bs, crédito interno y Cashea). */
export function isForeignCurrencyPayment(payment) {
    if (!payment) return false;
    if (payment.isInternalCredit || payment.methodId === 'saldo_favor' || payment.currency === 'INTERNAL_CREDIT') return false;
    if (payment.isCashea || payment.methodId === 'cashea') return false;
    const curr = String(payment.currency || payment.tipo || '').toUpperCase();
    if (curr === 'BS') return false;
    if (curr === 'USD' || curr === 'DIVISA' || curr === 'COP') return true;
    return false;
}

/**
 * Calcula el IGTF (3% por defecto) únicamente sobre la porción pagada en divisas,
 * con techo en el subtotal de la venta (el vuelto entregado no genera IGTF).
 */
export function computeIgtfSummary({ payments = [], saleSubtotalUsd = 0, rate = 0, taxConfig = loadTaxConfig() } = {}) {
    const cfg = sanitizeTaxConfig(taxConfig);
    if (!cfg.igtfEnabled || cfg.igtfRate <= 0) {
        return { enabled: false, rate: cfg.igtfRate, baseUsd: 0, igtfUsd: 0, igtfBs: 0 };
    }
    const list = Array.isArray(payments) ? payments : [];
    const divisaPaidUsd = sumR(
        list
            .filter(isForeignCurrencyPayment)
            .map((p) => {
                const n = Number(p?.amountUsd);
                return Number.isFinite(n) && n > 0 ? n : 0;
            }),
    );
    const capUsd = Number.isFinite(Number(saleSubtotalUsd)) && Number(saleSubtotalUsd) > 0
        ? round2(Number(saleSubtotalUsd))
        : 0;
    const baseUsd = round2(Math.min(divisaPaidUsd, capUsd));
    if (baseUsd <= 0) {
        return { enabled: true, rate: cfg.igtfRate, baseUsd: 0, igtfUsd: 0, igtfBs: 0 };
    }
    const igtfUsd = round2(mulR(baseUsd, cfg.igtfRate / 100));
    const safeRate = Number.isFinite(Number(rate)) && Number(rate) > 0 ? Number(rate) : 0;
    const igtfBs = safeRate > 0 ? round2(mulR(igtfUsd, safeRate)) : 0;
    return { enabled: true, rate: cfg.igtfRate, baseUsd, igtfUsd, igtfBs };
}

/**
 * Tasa efectiva de una línea del carrito.
 * Prioridad: ivaRate del producto (si está definido) > tasa general.
 * Devuelve 0 si el IVA está desactivado.
 */
export function resolveLineIvaRate(item, config = DEFAULT_TAX_CONFIG) {
    const cfg = sanitizeTaxConfig(config);
    if (!cfg.ivaEnabled) return 0;
    // El avance de efectivo (monto + comisión) siempre es exento.
    if (item?.isCashAdvance) return 0;
    const productRate = normalizeIvaRate(item?.ivaRate);
    if (item?.ivaRate !== undefined && item?.ivaRate !== null && item?.ivaRate !== '' && productRate !== null) {
        return productRate;
    }
    return cfg.ivaRate;
}

/** Lee la configuración guardada. Si no existe o está corrupta, devuelve los valores de fábrica. */
export function loadTaxConfig() {
    try {
        const raw = localStorage.getItem(TAX_CONFIG_KEY);
        if (!raw) return { ...DEFAULT_TAX_CONFIG };
        return sanitizeTaxConfig(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_TAX_CONFIG };
    }
}

/**
 * Opciones IVA listas para pasar a FinancialEngine.buildCartTotals.
 * Usar siempre esta función para que cesta, cobro, saldo y guardado usen la misma regla.
 */
export function getCartIvaOpts(taxConfig = loadTaxConfig()) {
    return {
        enabled: taxConfig.ivaEnabled,
        included: taxConfig.ivaEnabled && taxConfig.ivaIncluded === true,
        resolveRate: (item) => resolveLineIvaRate(item, taxConfig),
    };
}

/** Guarda la configuración (saneada). Devuelve la versión guardada. */
export function saveTaxConfig(config) {
    const clean = sanitizeTaxConfig(config);
    localStorage.setItem(TAX_CONFIG_KEY, JSON.stringify(clean));
    notifyBusinessConfigChanged();
    return clean;
}

/** Restaura los valores de fábrica (16%, IVA desactivado). */
export function resetTaxConfig() {
    return saveTaxConfig(DEFAULT_TAX_CONFIG);
}
