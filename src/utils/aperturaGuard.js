import { divR, mulR, round2 } from './dinero.js';
import { formatBs, formatUsd } from './calculatorUtils.js';

/**
 * Umbrales heurísticos para detectar errores de digitación o confusión de moneda
 * al abrir caja (ej. escribir 1500 en el campo de $ cuando eran Bs 1.500).
 *
 * No bloquean de forma absoluta: activan un aviso con corrección en 1 clic
 * y exigen un paso explícito de doble confirmación antes de aperturar.
 */
export const APERTURA_USD_WARN_THRESHOLD = 200;
export const APERTURA_USD_SWAP_MIN = 100;
export const APERTURA_BS_HIGH_USD_EQ = 500;

/**
 * Convierte un valor numérico o string de input en número finito >= 0.
 * (Evita `parseFloat` por regla financiera del proyecto.)
 */
export function sanitizeNonNegativeAmount(raw) {
    if (raw === '' || raw === null || raw === undefined) return 0;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return round2(n);
}

/**
 * Analiza los montos de apertura de caja y detecta posibles errores de moneda
 * o montos inusualmente altos.
 *
 * @param {object} params
 * @param {number} params.openingUsd
 * @param {number} params.openingBs
 * @param {number} [params.openingCop=0]
 * @param {number} [params.effectiveRate=0] Tasa Bs por USD
 * @returns {{
 *   needsConfirmation: boolean,
 *   usdHigh: boolean,
 *   likelySwapped: boolean,
 *   bsHigh: boolean,
 *   usdInBs: number,
 *   bsInUsd: number,
 *   suggestedAction: null | 'move_usd_to_bs' | 'swap_usd_bs',
 *   headline: string | null,
 *   detail: string | null,
 * }}
 */
export function analyzeAperturaAmounts({
    openingUsd = 0,
    openingBs = 0,
    effectiveRate = 0,
} = {}) {
    const usd = sanitizeNonNegativeAmount(openingUsd);
    const bs = sanitizeNonNegativeAmount(openingBs);
    const rate = Number(effectiveRate) > 0 ? Number(effectiveRate) : 0;

    const usdInBs = rate > 0 && usd > 0 ? round2(mulR(usd, rate)) : 0;
    const bsInUsd = rate > 0 && bs > 0 ? round2(divR(bs, rate)) : 0;

    const usdHigh = usd >= APERTURA_USD_WARN_THRESHOLD;
    const likelySwapped =
        usd >= APERTURA_USD_SWAP_MIN && bs > 0 && usd > bs;
    const bsHigh = bsInUsd >= APERTURA_BS_HIGH_USD_EQ;

    let suggestedAction = null;
    if (likelySwapped) {
        suggestedAction = 'swap_usd_bs';
    } else if (usdHigh && bs === 0) {
        suggestedAction = 'move_usd_to_bs';
    }

    let headline = null;
    let detail = null;

    if (likelySwapped) {
        headline = `¿Seguro que son $${formatUsd(usd)} en dólares y Bs ${formatBs(bs)}?`;
        detail =
            rate > 0
                ? `Parece que intercambiaste los campos: $${formatUsd(usd)} equivalen a Bs ${formatBs(usdInBs)}.`
                : 'El monto en dólares es mayor que el de bolívares. Verifica que no hayas intercambiado los campos.';
    } else if (usdHigh) {
        headline = `¿Seguro que son $${formatUsd(usd)} en dólares?`;
        detail =
            rate > 0
                ? `Equivale a Bs ${formatBs(usdInBs)} a la tasa actual. Verifica que no hayas escrito bolívares en el campo de dólares.`
                : 'Es un fondo inicial inusualmente alto en dólares. Verifica que no hayas escrito bolívares en el campo de dólares.';
    } else if (bsHigh) {
        headline = `¿Seguro que son Bs ${formatBs(bs)} en bolívares?`;
        detail = `Equivale a $${formatUsd(bsInUsd)} a la tasa actual. Verifica que no haya ceros de más.`;
    }

    const needsConfirmation = usdHigh || likelySwapped || bsHigh;

    return {
        needsConfirmation,
        usdHigh,
        likelySwapped,
        bsHigh,
        usdInBs,
        bsInUsd,
        suggestedAction,
        headline,
        detail,
    };
}
