import { useMemo } from 'react';
import { round2, divR, mulR, subR, sumR } from '../../../../utils/dinero';
import { FINANCIAL_EPSILON } from '../../../../utils/securityConstants';
import { CurrencyService } from '../../../../services/CurrencyService';
import { computeIgtfSummary, loadTaxConfig } from '../../../../config/taxConfig';

/**
 * usePaymentCalculations — Portado de Listo POS ModalPago.
 * Usa directamente las utilidades de bodega (dinero.js, CurrencyService)
 * en lugar del FinancialController de Listo POS.
 * Añade soporte COP cuando copEnabled=true.
 */
export const usePaymentCalculations = ({
    totalUSD,
    totalBS,
    pagos,
    tasa,
    metodosActivos,
    val,
    pagoSaldoFavor,
    casheaActive = false,
    casheaPercent = 60,
    casheaCustomInitialUsd = '',
    copEnabled = false,
    tasaCop = 0,
}) => {
    const tasaSegura = tasa > 0 ? tasa : 1;
    const safeTasaCop = tasaCop > 0 ? tasaCop : 0;

    // Monto financiado por Cashea (soporta % estándar o inicial exacta de la app Cashea)
    const casheaAmountUsd = useMemo(() => {
        if (!casheaActive) return 0;
        const trimmed = String(casheaCustomInitialUsd ?? '').trim();
        if (trimmed !== '') {
            const customInitial = Number(trimmed.replace(',', '.'));
            if (Number.isFinite(customInitial) && customInitial >= 0) {
                const clamped = Math.min(totalUSD, round2(customInitial));
                return round2(Math.max(0, subR(totalUSD, clamped)));
            }
        }
        return round2(mulR(totalUSD, (100 - casheaPercent) / 100));
    }, [casheaActive, totalUSD, casheaPercent, casheaCustomInitialUsd]);

    // Total pagado en USD (convirtiendo BS y COP)
    const totalPagadoUSD = useMemo(() => {
        return sumR(metodosActivos.map(m => {
            const v = val(m.id);
            if (m.tipo === 'DIVISA') return round2(v);
            if (m.tipo === 'COP' && safeTasaCop > 0) return divR(v, safeTasaCop);
            return tasaSegura > 0 ? divR(v, tasaSegura) : 0;
        }));
    }, [pagos, metodosActivos, tasaSegura, safeTasaCop]);

    // Total pagado en BS (para visualización)
    const totalPagadoBS = useMemo(() => {
        return sumR(metodosActivos.map(m => {
            const v = val(m.id);
            if (m.tipo === 'BS') return round2(v);
            if (m.tipo === 'COP' && safeTasaCop > 0 && tasaSegura > 0)
                return mulR(divR(v, safeTasaCop), tasaSegura);
            return tasaSegura > 0 ? mulR(v, tasaSegura) : 0;
        }));
    }, [pagos, metodosActivos, tasaSegura, safeTasaCop]);

    // Saldo a favor
    const pagoSaldoFavorNum = useMemo(() => {
        const v = parseFloat(pagoSaldoFavor);
        return isNaN(v) || v < 0 ? 0 : v;
    }, [pagoSaldoFavor]);

    // Total global con Cashea + saldo a favor
    const totalPagadoGlobalUSD = useMemo(() => {
        return round2(totalPagadoUSD + casheaAmountUsd + pagoSaldoFavorNum);
    }, [totalPagadoUSD, casheaAmountUsd, pagoSaldoFavorNum]);

    // IGTF (3% opcional para Contribuyentes Especiales, solo sobre pagos en divisas)
    const igtfSummary = useMemo(() => {
        const taxConfig = loadTaxConfig();
        if (!taxConfig.igtfEnabled) return { enabled: false, rate: taxConfig.igtfRate, baseUsd: 0, igtfUsd: 0, igtfBs: 0 };
        const divisaPayments = metodosActivos
            .map(m => {
                const v = val(m.id);
                if (v <= 0) return null;
                if (m.tipo === 'DIVISA') return { currency: 'USD', amountUsd: round2(v) };
                if (m.tipo === 'COP' && safeTasaCop > 0) return { currency: 'COP', amountUsd: divR(v, safeTasaCop) };
                return null;
            })
            .filter(Boolean);
        return computeIgtfSummary({ payments: divisaPayments, saleSubtotalUsd: totalUSD, rate: tasaSegura, taxConfig });
    }, [metodosActivos, pagos, totalUSD, tasaSegura, safeTasaCop]);

    const montoIGTF = igtfSummary.igtfUsd;
    const totalConIGTF = round2(sumR([totalUSD, montoIGTF]));
    const totalConIGTFBS = round2(sumR([totalBS, igtfSummary.igtfBs]));

    const faltaPorPagar = Math.max(0, subR(totalConIGTF, totalPagadoGlobalUSD));
    const faltaPorPagarBS = Math.max(0, subR(totalConIGTFBS, totalPagadoBS + mulR(casheaAmountUsd, tasaSegura) + mulR(pagoSaldoFavorNum, tasaSegura)));
    const cambioUSD = Math.max(0, subR(totalPagadoGlobalUSD, totalConIGTF));

    return {
        totalPagadoUSD,
        totalPagadoBS,
        totalPagadoGlobalUSD,
        faltaPorPagar,
        faltaPorPagarBS,
        cambioUSD,
        montoIGTF,
        totalConIGTF,
        totalConIGTFBS,
        tasaSegura,
        casheaAmountUsd,
    };
};
