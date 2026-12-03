import React, { useState } from 'react';
import { Lock, X, Check, AlertTriangle, ArrowLeftRight, ArrowDown, RotateCcw } from 'lucide-react';
import { analyzeAperturaAmounts, sanitizeNonNegativeAmount } from '../../utils/aperturaGuard';
import { formatBs, formatCop, formatUsd } from '../../utils/calculatorUtils';

export default function AperturaCajaModal({
    isOpen,
    onClose,
    onConfirm,
    copEnabled,
    copPrimary,
    effectiveRate = 0,
    lastOpening = null,
}) {
    const [usd, setUsd] = useState('');
    const [bs, setBs] = useState('');
    const [cop, setCop] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [confirmStep, setConfirmStep] = useState(false);

    if (!isOpen) return null;

    const openingUsd = sanitizeNonNegativeAmount(usd);
    const openingBs = sanitizeNonNegativeAmount(bs);
    const openingCop = sanitizeNonNegativeAmount(cop);

    const analysis = analyzeAperturaAmounts({
        openingUsd,
        openingBs,
        effectiveRate,
    });

    const handleNumericChange = (setter) => (e) => {
        const cleaned = e.target.value.replace(/^-+/, '');
        setter(cleaned);
        if (confirmStep) setConfirmStep(false);
    };

    const handleClose = () => {
        setConfirmStep(false);
        onClose();
    };

    const handleQuickFix = () => {
        if (analysis.suggestedAction === 'move_usd_to_bs') {
            setBs(usd);
            setUsd('');
            setConfirmStep(false);
        } else if (analysis.suggestedAction === 'swap_usd_bs') {
            setUsd(bs);
            setBs(usd);
            setConfirmStep(false);
        }
    };

    const executeConfirm = async () => {
        setIsSubmitting(true);
        try {
            await onConfirm({
                openingUsd,
                openingBs,
                ...(copEnabled && openingCop > 0 ? { openingCop } : {}),
            });
            setUsd('');
            setBs('');
            setCop('');
            setConfirmStep(false);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handlePrimaryClick = async () => {
        if (analysis.needsConfirmation && !confirmStep) {
            setConfirmStep(true);
            return;
        }
        await executeConfirm();
    };

    const lastUsd = sanitizeNonNegativeAmount(lastOpening?.openingUsd);
    const lastBs = sanitizeNonNegativeAmount(lastOpening?.openingBs);
    const lastCop = copEnabled ? sanitizeNonNegativeAmount(lastOpening?.openingCop) : 0;
    const hasLastOpening = lastUsd > 0 || lastBs > 0 || lastCop > 0;

    const handleApplyLastOpening = () => {
        setUsd(lastUsd > 0 ? String(lastUsd) : '');
        setBs(lastBs > 0 ? String(lastBs) : '');
        if (copEnabled) setCop(lastCop > 0 ? String(lastCop) : '');
        setConfirmStep(false);
    };

    const quickFixLabel =
        analysis.suggestedAction === 'move_usd_to_bs'
            ? `Mover ${usd} a Bolívares (Bs)`
            : analysis.suggestedAction === 'swap_usd_bs'
                ? 'Intercambiar $ y Bs'
                : null;

    return (
        <div
            className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
            onClick={handleClose}
        >
            <div
                className="bg-white dark:bg-slate-900 w-full sm:max-w-sm rounded-t-[2rem] sm:rounded-[2rem] p-6 shadow-2xl animate-in slide-in-from-bottom-6 duration-250"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                            confirmStep
                                ? 'bg-amber-100 dark:bg-amber-900/30'
                                : 'bg-emerald-100 dark:bg-emerald-900/30'
                        }`}>
                            {confirmStep ? (
                                <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400" />
                            ) : (
                                <Lock size={18} className="text-emerald-600 dark:text-emerald-400" />
                            )}
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-800 dark:text-white">
                                {confirmStep ? 'Verifica el fondo inicial' : 'Apertura de Caja'}
                            </h2>
                            <p className="text-xs text-slate-400">
                                {confirmStep ? 'Confirma los montos antes de abrir' : 'Fondo inicial del día'}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={handleClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                    >
                        <X size={18} />
                    </button>
                </div>

                {confirmStep ? (
                    <div data-testid="apertura-confirm-step" className="space-y-4">
                        {/* Resumen claro de montos */}
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                            <div className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                                analysis.usdHigh || analysis.likelySwapped
                                    ? 'bg-amber-100/80 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700'
                                    : ''
                            }`}>
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Efectivo en Dólares</span>
                                <div className="text-right">
                                    <div className={`text-base font-black ${
                                        analysis.usdHigh || analysis.likelySwapped
                                            ? 'text-amber-700 dark:text-amber-300'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                    }`}>
                                        ${formatUsd(openingUsd)}
                                    </div>
                                    {analysis.usdInBs > 0 && (
                                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            ≈ Bs {formatBs(analysis.usdInBs)}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                                analysis.bsHigh
                                    ? 'bg-amber-100/80 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700'
                                    : ''
                            }`}>
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Efectivo en Bolívares</span>
                                <div className="text-right">
                                    <div className={`text-base font-black ${
                                        analysis.bsHigh
                                            ? 'text-amber-700 dark:text-amber-300'
                                            : 'text-brand-dark dark:text-brand'
                                    }`}>
                                        Bs {formatBs(openingBs)}
                                    </div>
                                    {analysis.bsInUsd > 0 && (
                                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            ≈ ${formatUsd(analysis.bsInUsd)}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {copEnabled && openingCop > 0 && (
                                <div className="flex items-center justify-between px-3 py-1">
                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Efectivo en Pesos</span>
                                    <span className="text-sm font-black text-amber-600 dark:text-amber-400">
                                        {formatCop(openingCop)} COP
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Motivo de la alerta + botón de corrección rápida */}
                        <div className="p-3.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl space-y-2.5">
                            <div className="flex items-start gap-2">
                                <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <div className="space-y-1">
                                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300 leading-snug">
                                        {analysis.headline}
                                    </p>
                                    <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                                        {analysis.detail}
                                    </p>
                                </div>
                            </div>
                            {quickFixLabel && (
                                <button
                                    type="button"
                                    data-testid="apertura-quick-fix"
                                    onClick={handleQuickFix}
                                    className="w-full py-2 px-3 flex items-center justify-center gap-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold text-xs rounded-lg hover:bg-amber-100/60 dark:hover:bg-amber-900/40 active:scale-[0.98] transition-all"
                                >
                                    {analysis.suggestedAction === 'swap_usd_bs' ? (
                                        <ArrowLeftRight size={14} />
                                    ) : (
                                        <ArrowDown size={14} />
                                    )}
                                    {quickFixLabel}
                                </button>
                            )}
                        </div>

                        {/* Actions de confirmación */}
                        <div className="flex gap-3 pt-1">
                            <button
                                type="button"
                                data-testid="apertura-confirm-back"
                                onClick={() => setConfirmStep(false)}
                                disabled={isSubmitting}
                                className="flex-1 py-3 text-sm font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition-all"
                            >
                                Corregir
                            </button>
                            <button
                                type="button"
                                data-testid="apertura-confirm-submit"
                                onClick={executeConfirm}
                                disabled={isSubmitting}
                                className="flex-[2] py-3 flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-black text-sm rounded-xl active:scale-95 transition-all shadow-md shadow-amber-500/20 disabled:opacity-60"
                            >
                                <Check size={16} />
                                Sí, abrir caja
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* Sugerencia rápida: repetir fondo del último turno */}
                        {hasLastOpening && (
                            <button
                                type="button"
                                data-testid="apertura-repeat-last"
                                onClick={handleApplyLastOpening}
                                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 active:scale-[0.99] transition-all text-left"
                            >
                                <span className="flex items-center gap-1.5 text-[11px] font-bold">
                                    <RotateCcw size={13} className="shrink-0" />
                                    Usar último fondo
                                </span>
                                <span className="text-[11px] font-black tabular-nums truncate">
                                    {[
                                        lastUsd > 0 ? `$${formatUsd(lastUsd)}` : null,
                                        lastBs > 0 ? `Bs ${formatBs(lastBs)}` : null,
                                        lastCop > 0 ? `${formatCop(lastCop)} COP` : null,
                                    ].filter(Boolean).join(' · ')}
                                </span>
                            </button>
                        )}

                        {/* COP Opening - FIRST when copPrimary */}
                        {copEnabled && copPrimary && (
                            <div>
                                <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">Efectivo en Pesos (COP)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-amber-500 font-bold text-[10px]">COP</span>
                                    <input
                                        type="number"
                                        min="0"
                                        inputMode="decimal"
                                        placeholder="0.00"
                                        value={cop}
                                        onChange={handleNumericChange(setCop)}
                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-12 pr-4 py-3 text-sm font-bold text-amber-600 dark:text-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 transition-all"
                                        autoFocus
                                    />
                                </div>
                            </div>
                        )}

                        {/* USD Opening */}
                        <div>
                            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">Efectivo en Dólares ($)</label>
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-500 font-bold text-sm">$</span>
                                <input
                                    type="number"
                                    min="0"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={usd}
                                    onChange={handleNumericChange(setUsd)}
                                    className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-xl pl-9 pr-4 py-3 text-sm font-bold focus:outline-none focus:ring-2 transition-all ${
                                        analysis.usdHigh || analysis.likelySwapped
                                            ? 'border-amber-400 dark:border-amber-600 text-amber-700 dark:text-amber-300 focus:ring-amber-500/30'
                                            : 'border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500/30'
                                    }`}
                                    autoFocus={!copPrimary}
                                />
                            </div>
                            {analysis.usdInBs > 0 && (
                                <p
                                    data-testid="apertura-usd-equiv"
                                    className={`mt-1 text-[11px] font-semibold ${
                                        analysis.usdHigh || analysis.likelySwapped
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-slate-400'
                                    }`}
                                >
                                    ≈ Bs {formatBs(analysis.usdInBs)}
                                </p>
                            )}
                        </div>

                        {/* Bs Opening */}
                        <div>
                            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">Efectivo en Bolívares (Bs)</label>
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-brand font-bold text-xs">Bs</span>
                                <input
                                    type="number"
                                    min="0"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    value={bs}
                                    onChange={handleNumericChange(setBs)}
                                    className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-xl pl-10 pr-4 py-3 text-sm font-bold focus:outline-none focus:ring-2 transition-all ${
                                        analysis.bsHigh
                                            ? 'border-amber-400 dark:border-amber-600 text-amber-700 dark:text-amber-300 focus:ring-amber-500/30'
                                            : 'border-slate-200 dark:border-slate-700 text-brand-dark dark:text-brand focus:ring-brand/30'
                                    }`}
                                />
                            </div>
                            {analysis.bsInUsd > 0 && (
                                <p
                                    data-testid="apertura-bs-equiv"
                                    className={`mt-1 text-[11px] font-semibold ${
                                        analysis.bsHigh
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-slate-400'
                                    }`}
                                >
                                    ≈ ${formatUsd(analysis.bsInUsd)}
                                </p>
                            )}
                            {/* CAJA-FONDO-002: aviso suave, no bloquea (hay negocios que solo dan vuelto en $). */}
                            {!(openingBs > 0) && (
                                <p data-testid="apertura-sin-bs" className="mt-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 leading-snug">
                                    Sin bolívares en la gaveta no podrás dar vuelto en Bs.
                                </p>
                            )}
                        </div>

                        {/* COP Opening - at the end when NOT copPrimary */}
                        {copEnabled && !copPrimary && (
                            <div>
                                <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">Efectivo en Pesos (COP)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-amber-500 font-bold text-[10px]">COP</span>
                                    <input
                                        type="number"
                                        min="0"
                                        inputMode="decimal"
                                        placeholder="0.00"
                                        value={cop}
                                        onChange={handleNumericChange(setCop)}
                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-12 pr-4 py-3 text-sm font-bold text-amber-600 dark:text-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 transition-all"
                                    />
                                </div>
                            </div>
                        )}

                        {/* Alerta en vivo ante posible error de moneda o monto inusual */}
                        {analysis.needsConfirmation && (
                            <div
                                data-testid="apertura-warning-banner"
                                className="p-3 bg-amber-50 dark:bg-amber-900/25 border border-amber-300 dark:border-amber-700/60 rounded-xl space-y-2"
                            >
                                <div className="flex items-start gap-2">
                                    <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <div className="space-y-0.5">
                                        <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 leading-snug">
                                            {analysis.headline}
                                        </p>
                                        <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-relaxed">
                                            {analysis.detail}
                                        </p>
                                    </div>
                                </div>
                                {quickFixLabel && (
                                    <button
                                        type="button"
                                        data-testid="apertura-quick-fix"
                                        onClick={handleQuickFix}
                                        className="w-full py-1.5 px-3 flex items-center justify-center gap-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold text-[11px] rounded-lg hover:bg-amber-100/60 dark:hover:bg-amber-900/40 active:scale-[0.98] transition-all"
                                    >
                                        {analysis.suggestedAction === 'swap_usd_bs' ? (
                                            <ArrowLeftRight size={13} />
                                        ) : (
                                            <ArrowDown size={13} />
                                        )}
                                        {quickFixLabel}
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Info note */}
                        <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-800/30 rounded-xl">
                            <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-relaxed">
                                Este monto <strong>se sumará a la caja física</strong> al final del día. El Cierre de Caja lo descontará automáticamente para mostrar las ganancias reales del día.
                            </p>
                        </div>

                        {/* Actions */}
                        <div className="flex gap-3 pt-1">
                            <button
                                type="button"
                                onClick={handleClose}
                                className="flex-1 py-3 text-sm font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handlePrimaryClick}
                                disabled={isSubmitting}
                                className={`flex-2 flex-[2] py-3 flex items-center justify-center gap-2 text-white font-black text-sm rounded-xl active:scale-95 transition-all shadow-md disabled:opacity-60 ${
                                    analysis.needsConfirmation
                                        ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20'
                                        : 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/20'
                                }`}
                            >
                                <Check size={16} />
                                {analysis.needsConfirmation ? 'Revisar y Abrir' : 'Aperturar Caja'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
