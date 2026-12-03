import React from 'react';
import { DollarSign, CornerDownRight, Banknote, Landmark, Filter } from 'lucide-react';
import { formatBs, formatCop } from '../../utils/calculatorUtils';
import { getPaymentLabel, toTitleCase, getPaymentIcon, PAYMENT_ICONS } from '../../config/paymentMethods';
import { buildPaymentBreakdownRows, toBsEquivalent } from '../../utils/paymentBreakdownView';
import { buildReceivablesView } from '../../utils/receivablesReport';
import { round2, sumR } from '../../utils/dinero';

const LOWERCASE_WORDS = new Set(['en', 'de', 'del', 'a', 'por', 'y', 'con', 'para']);

function formatMethodLabel(raw) {
    const titled = toTitleCase(raw || '');
    return titled
        .split(/\s+/)
        .map((word, idx) => {
            const lower = word.toLowerCase();
            if (lower === 'bs') return 'Bs';
            if (lower === 'usd') return 'USD';
            if (lower === 'cop') return 'COP';
            if (lower === 'qr') return 'QR';
            if (idx > 0 && LOWERCASE_WORDS.has(lower)) return lower;
            return word;
        })
        .join(' ');
}

function isCashBucket(methodKey, label = '') {
    const k = String(methodKey || '').toLowerCase();
    const l = String(label || '').toLowerCase();
    return k.includes('efectivo') || l.includes('efectivo');
}

export default function DashboardPaymentBreakdown({
    paymentBreakdown,
    fondoBreakdown = {},
    bcvRate,
    copEnabled,
    copPrimary,
    tasaCop,
    receivables = null,
    carteraUsd = undefined,
    // En Reportes muestra las pistas de CxC y el detalle de cobranzas.
    showReceivablesDetail = false,
    // En Inicio permite hacer clic en un medio de pago para filtrar el historial de ventas.
    selectedMethodId = null,
    onSelectMethod = null,
    className = '',
}) {
    const fondoUsd = fondoBreakdown?.efectivo_usd?.total || 0;
    const fondoBs = fondoBreakdown?.efectivo_bs?.total || 0;
    const fondoLine = (unidad) => (
        <p className="text-[10px] text-slate-400 dark:text-slate-500 text-right tabular-nums">
            incluye fondo/aportes: {unidad}
        </p>
    );

    if (!paymentBreakdown || Object.keys(paymentBreakdown).length === 0) return null;

    // FIA-REPORT-001 (H4): núcleo compartido entre Inicio y Reportes.
    const breakdownView = buildPaymentBreakdownRows(paymentBreakdown, { bcvRate, tasaCop });
    const egresosEntries = breakdownView.rows
        .filter(row => !row.isChange && !row.isTip && !row.isCommission && !row.isReceivable && !row.isInternalCredit && row.amount < 0)
        .map(row => ({ key: row.key, label: row.label, currency: row.currency, amount: row.amount }));
    const allEntries = breakdownView.rows
        .filter(row => !egresosEntries.some(e => e.key === row.key))
        .map(row => [row.key, {
            ...paymentBreakdown[row.key],
            pct: row.pct,
            amountBs: row.amountBs,
            isReceivable: row.isReceivable,
            hasMovement: row.hasMovement,
        }]);

    const receivablesView = buildReceivablesView(receivables, carteraUsd !== undefined ? { carteraUsd } : {});
    const internalCreditMethods = allEntries.filter(([, d]) => d.isInternalCredit || d.currency === 'INTERNAL_CREDIT');
    const internalCreditUsed = internalCreditMethods.filter(([, d]) => !d.isWalletCredit);
    const internalCreditGenerated = internalCreditMethods.filter(([, d]) => d.isWalletCredit);

    const bsMethods = allEntries
        .filter(([, d]) => (d.currency === 'BS' || !d.currency) && !d.isChange && !d.isTip)
        .sort((a, b) => (b[1].total || 0) - (a[1].total || 0));
    const usdMethods = allEntries
        .filter(([method, d]) => d.currency === 'USD' && method !== 'cashea' && !d.isChange && !d.isTip)
        .sort((a, b) => (b[1].total || 0) - (a[1].total || 0));
    const copMethods = allEntries
        .filter(([, d]) => d.currency === 'COP' && !d.isChange && !d.isTip)
        .sort((a, b) => (b[1].total || 0) - (a[1].total || 0));

    const vueltoBs = allEntries.filter(([, d]) => d.isChange && d.currency === 'BS');
    const vueltoUsd = allEntries.filter(([, d]) => d.isChange && d.currency === 'USD');
    const propinas = allEntries.filter(([, d]) => d.isTip);
    const totalPropinaUsd = propinas.filter(([, d]) => d.currency === 'USD').reduce((s, [, d]) => s + d.total, 0);
    const totalPropinaBs = propinas.filter(([, d]) => d.currency === 'BS').reduce((s, [, d]) => s + d.total, 0);

    const subtotalBs = bsMethods.reduce((s, [, d]) => s + d.total, 0);
    const subtotalUsd = usdMethods.reduce((s, [, d]) => s + d.total, 0);
    const subtotalCop = copMethods.reduce((s, [, d]) => s + d.total, 0);
    const totalVueltoBs = vueltoBs.reduce((s, [, d]) => s + d.total, 0);
    const totalVueltoUsd = vueltoUsd.reduce((s, [, d]) => s + d.total, 0);
    const netoBs = subtotalBs - totalVueltoBs;
    const netoUsd = subtotalUsd - totalVueltoUsd;

    // Separación física vs banco para cuadrar gaveta sin calculadora (Mejora #3)
    const efectivoBsBruto = bsMethods
        .filter(([k, d]) => isCashBucket(k, d.label))
        .reduce((s, [, d]) => s + d.total, 0);
    const bancoBs = round2(subtotalBs - efectivoBsBruto);
    const gavetaBs = round2(efectivoBsBruto - totalVueltoBs);

    const efectivoUsdBruto = usdMethods
        .filter(([k, d]) => isCashBucket(k, d.label))
        .reduce((s, [, d]) => s + d.total, 0);
    const digitalUsd = round2(subtotalUsd - efectivoUsdBruto);
    const gavetaUsd = round2(efectivoUsdBruto - totalVueltoUsd);

    const toBsEquiv = (data) => (Number.isFinite(data?.amountBs)
        ? data.amountBs
        : toBsEquivalent(data, { bcvRate, tasaCop }));

    const grandTotalBsEquiv = round2(sumR(
        breakdownView.rows
            .filter(r => r.inDenominator && r.amount >= 0)
            .map(r => r.amountBs)
    ));

    const totalEgresosUsd = egresosEntries.filter(e => e.currency === 'USD').reduce((s, e) => s + e.amount, 0);
    const totalEgresosBs = egresosEntries.filter(e => e.currency === 'BS').reduce((s, e) => s + e.amount, 0);

    const hasBsBlock = bsMethods.length > 0 || vueltoBs.length > 0;
    const hasUsdBlock = usdMethods.length > 0 || vueltoUsd.length > 0;
    const hasCopBlock = Boolean(copEnabled && copMethods.length > 0);
    const activeCurrencyBlocks = [hasBsBlock, hasUsdBlock, hasCopBlock].filter(Boolean).length;

    const renderMethod = ([method, data], accentCls = 'from-cyan-400 to-teal-500') => {
        const label = formatMethodLabel(getPaymentLabel(method, data.label));
        const PayIcon = getPaymentIcon(method) || PAYMENT_ICONS[method];
        const bsEquiv = toBsEquiv(data);
        const pct = grandTotalBsEquiv > 0 ? (bsEquiv / grandTotalBsEquiv * 100) : 0;

        let displayAmount;
        if (data.currency === 'BS' || !data.currency) {
            displayAmount = `${formatBs(data.total)} Bs`;
        } else if (data.currency === 'USD' && copEnabled && copPrimary && tasaCop > 0 && showReceivablesDetail) {
            displayAmount = `${formatCop(data.total * tasaCop)} COP`;
        } else if (data.currency === 'USD' || data.currency === 'FIADO' || data.currency === 'INTERNAL_CREDIT') {
            displayAmount = `USD ${data.total.toFixed(2)}`;
        } else if (data.currency === 'COP') {
            displayAmount = `${formatCop(data.total)} COP`;
        }

        const isFilterable = Boolean(onSelectMethod) && data.currency !== 'FIADO' && !data.isInternalCredit;
        const isSelected = isFilterable && selectedMethodId === method;
        const content = (
            <>
                <div className="flex justify-between items-center gap-2 text-sm mb-1">
                    <span className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1.5 min-w-0">
                        {PayIcon && <PayIcon size={14} className={isSelected ? 'text-brand shrink-0' : 'text-slate-400 shrink-0'} />}
                        <span className="truncate">{label}</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="font-bold text-slate-800 dark:text-white">{displayAmount}</span>
                        {data.currency !== 'FIADO' && !data.isInternalCredit && (
                            <span className="text-[10px] text-slate-400 font-bold w-8 text-right">{pct.toFixed(0)}%</span>
                        )}
                    </div>
                </div>
                {data.currency !== 'FIADO' && !data.isInternalCredit && (
                    <div className="w-full h-1.5 bg-slate-200/70 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div className={`h-full bg-gradient-to-r ${accentCls} rounded-full transition-all`} style={{ width: `${Math.min(pct, 100)}%` }} />
                    </div>
                )}
            </>
        );

        if (isFilterable) {
            return (
                <button
                    key={method}
                    type="button"
                    onClick={() => onSelectMethod(isSelected ? null : { id: method, label })}
                    aria-pressed={isSelected}
                    title={isSelected ? 'Quitar filtro de ventas' : `Ver ventas pagadas con ${label}`}
                    data-testid={`payment-method-row-${method}`}
                    className={`w-full text-left rounded-xl px-2 py-1.5 -mx-2 transition-all cursor-pointer ${
                        isSelected
                            ? 'bg-brand/10 dark:bg-brand/20 ring-1 ring-brand/40'
                            : 'hover:bg-white/80 dark:hover:bg-slate-800/70'
                    }`}
                >
                    {content}
                </button>
            );
        }

        return <div key={method}>{content}</div>;
    };

    // Mejora #1: el vuelto entregado es una deducción, NO un medio de pago.
    // Sin barra positiva ni % para que los porcentajes de cobro sumen 100% limpio.
    const renderVuelto = ([method, data]) => {
        const isUsd = data.currency === 'USD';
        const displayAmount = isUsd ? `USD ${data.total.toFixed(2)}` : `${formatBs(data.total)} Bs`;
        const cleanLabel = formatMethodLabel(data.label || (isUsd ? 'Vuelto entregado en $' : 'Vuelto entregado en Bs'));

        return (
            <div
                key={method}
                data-testid={`payment-vuelto-${method}`}
                className="flex items-center justify-between gap-2 pt-1.5 border-t border-dashed border-orange-200/80 dark:border-orange-900/40 text-xs"
            >
                <span className="text-orange-600 dark:text-orange-400 font-semibold flex items-center gap-1.5 min-w-0">
                    <CornerDownRight size={13} className="shrink-0 opacity-80" />
                    <span className="truncate">{cleanLabel}</span>
                </span>
                <span className="font-black text-orange-600 dark:text-orange-400 shrink-0 tabular-nums">
                    − {displayAmount}
                </span>
            </div>
        );
    };

    return (
        <div
            className={`bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 shadow-sm relative z-10 ${className}`}
            style={{ animation: 'fadeIn 0.3s ease' }}
        >
            <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <DollarSign size={13} /> Medios de Pago
                </h3>
                {onSelectMethod && (
                    <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 flex items-center gap-1">
                        <Filter size={10} />
                        {selectedMethodId ? 'Filtro activo (clic para limpiar)' : 'Toca un método para ver sus ventas'}
                    </span>
                )}
            </div>

            {internalCreditMethods.length > 0 && (
                <div className="mb-3 rounded-xl p-3 bg-emerald-50/50 dark:bg-emerald-950/15 border border-emerald-100 dark:border-emerald-900/30">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Crédito interno</span>
                        <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {internalCreditUsed.length > 0 && `USD ${internalCreditUsed.reduce((s, [, d]) => s + d.total, 0).toFixed(2)} aplicado`}
                            {internalCreditUsed.length > 0 && internalCreditGenerated.length > 0 && ' · '}
                            {internalCreditGenerated.length > 0 && `USD ${internalCreditGenerated.reduce((s, [, d]) => s + d.total, 0).toFixed(2)} generado`}
                        </span>
                    </div>
                    <div className="space-y-2">{internalCreditMethods.map(e => renderMethod(e))}</div>
                </div>
            )}

            {receivablesView.hasMovement && (() => {
                const netoRow = receivablesView.rows.find(r => r.key === 'neto');
                const netoCxcUsd = netoRow ? netoRow.amountUsd : 0;
                return (
                    <div
                        className="mb-3 rounded-xl p-3 bg-amber-50/50 dark:bg-amber-950/15 border border-amber-100 dark:border-amber-900/30"
                        data-testid={showReceivablesDetail ? 'reporte-cuentas-por-cobrar' : undefined}
                    >
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Cuentas por cobrar</span>
                            <span className={`text-xs font-black tabular-nums ${netoCxcUsd < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                {netoCxcUsd < 0 ? '−' : ''}USD {Math.abs(netoCxcUsd).toFixed(2)} neto
                            </span>
                        </div>
                        <div className="space-y-2">
                            {receivablesView.rows.map(row => (
                                <div key={row.key} data-testid={`cxc-${row.key}`} className={`flex items-center justify-between gap-2 ${row.isSub ? 'text-xs pl-3' : 'text-sm'}`}>
                                    <span className={`${row.isSub || row.isStock ? 'text-slate-500 dark:text-slate-400' : 'text-slate-700 dark:text-slate-300'} font-medium truncate`}>
                                        {row.label}
                                        {row.count > 0 && <span className="text-[10px] text-slate-400"> ({row.count})</span>}
                                        {showReceivablesDetail && row.hint && (
                                            <span className="block text-[9px] text-slate-400 font-normal">{row.hint}</span>
                                        )}
                                    </span>
                                    <span className={`font-bold shrink-0 tabular-nums ${row.amountUsd < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-white'}`}>
                                        {row.amountUsd < 0 ? '−' : ''}USD {Math.abs(row.amountUsd).toFixed(2)}
                                    </span>
                                </div>
                            ))}
                        </div>
                        {showReceivablesDetail && receivablesView.cobranzas.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-dashed border-amber-200 dark:border-amber-800/40">
                                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Detalle de cobranzas</p>
                                <div className="space-y-1.5">
                                    {receivablesView.cobranzas.slice(0, 5).map(cobranza => (
                                        <div key={cobranza.saleId || `${cobranza.cliente}-${cobranza.timestamp}`} className="flex items-center justify-between text-xs gap-2">
                                            <span className="text-slate-500 dark:text-slate-400 truncate">
                                                {cobranza.cliente}
                                                {cobranza.saleNumber ? ` · #${cobranza.saleNumber}` : ''}
                                                {(() => {
                                                    const ids = cobranza.methodIds?.length ? cobranza.methodIds : (cobranza.methodId ? [cobranza.methodId] : []);
                                                    return ids.length ? ` · ${ids.map(id => formatMethodLabel(getPaymentLabel(id))).join(' + ')}` : '';
                                                })()}
                                            </span>
                                            <span className="text-slate-600 dark:text-slate-300 font-medium shrink-0 tabular-nums">
                                                {formatBs(cobranza.montoBs)} Bs
                                                {cobranza.saldoFavorGeneradoUsd > 0 && (
                                                    <span className="text-emerald-500 dark:text-emerald-400"> +USD {cobranza.saldoFavorGeneradoUsd.toFixed(2)} a favor</span>
                                                )}
                                            </span>
                                        </div>
                                    ))}
                                    {receivablesView.cobranzas.length > 5 && (
                                        <p className="text-[10px] text-slate-400">y {receivablesView.cobranzas.length - 5} más…</p>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Mejora #2: Bolívares y Dólares lado a lado en escritorio (lg:grid-cols-2) */}
            {activeCurrencyBlocks > 0 && (
                <div className={`grid grid-cols-1 gap-3 ${activeCurrencyBlocks >= 2 ? 'lg:grid-cols-2' : ''}`}>
                    {hasBsBlock && (
                        <div className="rounded-xl p-3 bg-slate-50/90 dark:bg-slate-800/35 border border-slate-200/70 dark:border-slate-800 flex flex-col gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-black text-brand uppercase tracking-wider">Bolívares</span>
                                <span className={`text-xs font-black tabular-nums ${totalVueltoBs > 0 ? 'text-cyan-600 dark:text-cyan-400' : 'text-brand-dark dark:text-brand'}`}>
                                    {totalVueltoBs > 0
                                        ? `${netoBs < 0 ? '−' : ''}${formatBs(Math.abs(netoBs))} Bs neto`
                                        : `${formatBs(subtotalBs)} Bs`}
                                </span>
                            </div>

                            {/* Mejora #3: Gaveta vs Banco */}
                            {(bancoBs > 0 || totalVueltoBs > 0) && (
                                <div className="flex flex-wrap gap-1.5" data-testid="bs-gaveta-banco-summary">
                                    {(efectivoBsBruto > 0 || totalVueltoBs > 0) && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                                            <Banknote size={12} className="text-emerald-600 shrink-0" />
                                            Gaveta: {gavetaBs < 0 ? '−' : ''}{formatBs(Math.abs(gavetaBs))} Bs
                                        </span>
                                    )}
                                    {bancoBs > 0 && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-blue-700 dark:text-blue-300">
                                            <Landmark size={12} className="text-blue-500 shrink-0" />
                                            Banco: {formatBs(bancoBs)} Bs
                                        </span>
                                    )}
                                </div>
                            )}

                            <div className="space-y-2.5">
                                {bsMethods.map(e => renderMethod(e, 'from-blue-500 to-cyan-500'))}
                                {fondoBs > 0 && fondoLine(`${formatBs(fondoBs)} Bs`)}
                                {vueltoBs.map(renderVuelto)}
                            </div>
                        </div>
                    )}

                    {hasUsdBlock && (
                        <div className="rounded-xl p-3 bg-emerald-50/40 dark:bg-emerald-950/15 border border-emerald-200/60 dark:border-emerald-900/30 flex flex-col gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Dólares</span>
                                <span className={`text-xs font-black tabular-nums ${totalVueltoUsd > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                    {totalVueltoUsd > 0
                                        ? (copEnabled && copPrimary && tasaCop > 0 && showReceivablesDetail
                                            ? `${netoUsd < 0 ? '−' : ''}${formatCop(Math.abs(netoUsd) * tasaCop)} COP neto`
                                            : `${netoUsd < 0 ? '−' : ''}USD ${Math.abs(netoUsd).toFixed(2)} neto`)
                                        : (copEnabled && copPrimary && tasaCop > 0 && showReceivablesDetail
                                            ? `${formatCop(subtotalUsd * tasaCop)} COP`
                                            : `USD ${subtotalUsd.toFixed(2)}`)}
                                </span>
                            </div>

                            {/* Gaveta vs Digital USD cuando aplica */}
                            {(digitalUsd > 0 || totalVueltoUsd > 0) && (
                                <div className="flex flex-wrap gap-1.5" data-testid="usd-gaveta-digital-summary">
                                    {(efectivoUsdBruto > 0 || totalVueltoUsd > 0) && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 text-slate-700 dark:text-slate-200">
                                            <Banknote size={12} className="text-emerald-600 shrink-0" />
                                            Gaveta: {gavetaUsd < 0 ? '−' : ''}USD {Math.abs(gavetaUsd).toFixed(2)}
                                        </span>
                                    )}
                                    {digitalUsd > 0 && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 text-purple-700 dark:text-purple-300">
                                            <Landmark size={12} className="text-purple-500 shrink-0" />
                                            Digital: USD {digitalUsd.toFixed(2)}
                                        </span>
                                    )}
                                </div>
                            )}

                            <div className="space-y-2.5">
                                {usdMethods.map(e => renderMethod(e, 'from-emerald-400 to-teal-500'))}
                                {fondoUsd > 0 && fondoLine(`USD ${fondoUsd.toFixed(2)}`)}
                                {vueltoUsd.map(renderVuelto)}
                            </div>
                        </div>
                    )}

                    {hasCopBlock && (
                        <div className="rounded-xl p-3 bg-amber-50/40 dark:bg-amber-950/15 border border-amber-200/60 dark:border-amber-900/30 flex flex-col gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider">Pesos Colombianos</span>
                                <span className="text-xs font-black text-amber-600 dark:text-amber-400 tabular-nums">{formatCop(subtotalCop)} COP</span>
                            </div>
                            <div className="space-y-2.5">
                                {copMethods.map(e => renderMethod(e, 'from-amber-400 to-orange-500'))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {egresosEntries.length > 0 && (
                <div className="mt-3 pt-3 border-t border-dashed border-orange-300 dark:border-orange-800/50">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-orange-500 uppercase tracking-wider">Egresos de caja</span>
                        <span className="text-xs font-black text-orange-500 dark:text-orange-400 tabular-nums">
                            {[
                                totalEgresosUsd < 0 ? `− USD ${Math.abs(totalEgresosUsd).toFixed(2)}` : null,
                                totalEgresosBs < 0 ? `− ${formatBs(Math.abs(totalEgresosBs))} Bs` : null,
                            ].filter(Boolean).join(' + ')}
                        </span>
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Ya descontado del efectivo; no es un método de pago.
                    </p>
                </div>
            )}

            {propinas.length > 0 && (
                <div className="mt-3 pt-3 border-t border-dashed border-emerald-300 dark:border-emerald-800/50">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                            Cambios dejados en caja (propinas)
                        </span>
                        <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {[
                                totalPropinaUsd > 0 ? `USD ${totalPropinaUsd.toFixed(2)}` : null,
                                totalPropinaBs > 0 ? `${formatBs(totalPropinaBs)} Bs` : null,
                            ].filter(Boolean).join(' + ')}
                        </span>
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Ya incluido en el efectivo — no se suma aparte.
                    </p>
                </div>
            )}
        </div>
    );
}
