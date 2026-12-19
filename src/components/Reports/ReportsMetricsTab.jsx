import { useState, useMemo } from 'react';
import { searchSalesHistory } from '../../utils/salesHistorySearch';
import { formatSaleCode, saleNubeNumber, saleSellerName } from '../../utils/saleHistoryInfo';
import { Calendar, DollarSign, TrendingUp, TrendingDown, ShoppingBag, Package, ChevronDown, ChevronUp, Clock, Send, Ban, Shuffle, Search, X, Recycle, LockIcon, CornerDownLeft, Printer, Lightbulb, Car, User, Wrench, FileText } from 'lucide-react';
import { formatBs, formatCop, formatUsd } from '../../utils/calculatorUtils';
import { round2, divR, mulR, subR, sumR } from '../../utils/dinero';
import { buildPaymentBreakdownRows, toBsEquivalent } from '../../utils/paymentBreakdownView';
import { buildReceivablesView } from '../../utils/receivablesReport';
import { getPaymentLabel, getPaymentMethod, PAYMENT_ICONS, toTitleCase, getPaymentIcon } from '../../config/paymentMethods';
import { generateTicketPDF, printThermalTicket } from '../../utils/ticketGenerator';
import EmptyState from '../EmptyState';
import DashboardPaymentBreakdown from '../Dashboard/DashboardPaymentBreakdown';
import { BarChart3 } from 'lucide-react';
import CasheaIcon from '../CasheaIcon';
import { formatSaleItemQuantity } from '../../utils/granel';

// ── Helper sub-components (moved from ReportsView) ──

function SaleMethodIcon({ iconId }) {
    if (iconId === '_clock') return <Clock size={20} className="text-slate-500" />;
    if (iconId === '_shuffle') return <Shuffle size={20} className="text-slate-500" />;
    const Icon = getPaymentIcon(iconId) || PAYMENT_ICONS[iconId];
    return Icon ? <Icon size={20} className="text-slate-500" /> : <span className="text-xl">$</span>;
}

function StatCard({ icon: Icon, label, value, sub, extra, color }) {
    const colors = {
        emerald: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
        blue: 'bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand',
        indigo: 'bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand',
        amber: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
        rose: 'bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400',
    };
    return (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 md:p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${colors[color]}`}>
                <Icon size={16} />
            </div>
            <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">{label}</p>
            <p className="text-xl md:text-2xl font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">{value}</p>
            {sub && <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">{sub}</p>}
            {extra && <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">{extra}</p>}
        </div>
    );
}

const GASTO_META = {
    insumos: { label: 'Insumos', icon: Package, bgIcon: 'bg-blue-100 dark:bg-blue-900/30 text-blue-500 dark:text-blue-400' },
    servicios: { label: 'Servicios', icon: Lightbulb, bgIcon: 'bg-amber-100 dark:bg-amber-900/30 text-amber-500 dark:text-amber-400' },
    transporte: { label: 'Transporte', icon: Car, bgIcon: 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400' },
    personal: { label: 'Personal', icon: User, bgIcon: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-500 dark:text-emerald-400' },
    mantenimiento: { label: 'Mantenimiento', icon: Wrench, bgIcon: 'bg-rose-100 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400' },
    otros: { label: 'Otros', icon: FileText, bgIcon: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400' }
};

function TransactionRow({ sale: s, bcvRate, isExpanded, onToggle, onVoidSale, onRecycleSale, copEnabled, copPrimary, tasaCop, onPrintTicket }) {
    const d = new Date(s.timestamp);
    let methodLabel = 'Efectivo';
    let payMethodIconId = 'efectivo_bs';

    if (s.tipo === 'VENTA_FIADA') {
        methodLabel = 'Por Cobrar';
        payMethodIconId = '_clock';
    } else if (s.payments && s.payments.length === 1) {
        methodLabel = toTitleCase(s.payments[0].methodLabel);
        const m = getPaymentMethod(s.payments[0].methodId);
        if (m) payMethodIconId = m.id;
    } else if (s.payments && s.payments.length > 1) {
        methodLabel = 'Pago Mixto';
        payMethodIconId = '_shuffle';
    } else if (s.paymentMethod) {
        const m = getPaymentMethod(s.paymentMethod);
        if (m) {
            methodLabel = toTitleCase(m.label);
            payMethodIconId = m.id;
        }
    }

    const isCanceled = s.status === 'ANULADA';
    const dateLabel = d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short' });
    const saleCode = formatSaleCode(s);
    const hasOfficialCode = Boolean(saleNubeNumber(s));
    const sellerName = saleSellerName(s) || s.cashier?.nombre || null;

    const handleShare = (e) => {
        e.stopPropagation();
        const useCop = copEnabled && copPrimary && tasaCop > 0;
        let text = `*COMPROBANTE | PRECIOS AL DÍA*\n`;
        text += `Ticket: ${saleCode}\n`;
        text += `Fecha: ${d.toLocaleString('es-VE')}\n`;
        text += `================================\n`;
        if (s.items && s.items.length > 0) {
            s.items.forEach(item => {
                const qty = item.isWeight ? `${item.qty.toFixed(3)}Kg` : `${item.qty} Und`;
                if (useCop) {
                    text += `- ${item.name} ${qty} x ${formatCop(item.priceCop || Math.round(item.priceUsd * tasaCop))} COP = *${formatCop((item.priceCop || Math.round(item.priceUsd * tasaCop)) * item.qty)} COP*\n`;
                } else {
                    text += `- ${item.name} ${qty} x $${item.priceUsd.toFixed(2)} = *$${(item.priceUsd * item.qty).toFixed(2)}*\n`;
                }
            });
        }
        if (useCop) {
            text += `\n*TOTAL: ${formatCop((s.totalUsd || 0) * tasaCop)} COP*\n`;
            text += `Ref: $${(s.totalUsd || 0).toFixed(2)}\n`;
        } else {
            text += `\n*TOTAL: $${(s.totalUsd || 0).toFixed(2)}*\n`;
            text += `Ref: ${formatBs(s.totalBs || 0)} Bs\n`;
        }
        const encoded = encodeURIComponent(text);
        window.open(`https://wa.me/?text=${encoded}`, '_blank');
    };

    const handlePDF = (e) => {
        e.stopPropagation();
        generateTicketPDF(s, bcvRate);
    };

    return (
        <div className={`rounded-xl border transition-all ${isCanceled ? 'bg-red-50/50 border-red-100/50 dark:bg-red-900/10 dark:border-red-900/20' : 'bg-white dark:bg-slate-800/50 border-slate-200/60 dark:border-slate-700/60'} overflow-hidden`}>
            <div
                className="flex items-center gap-3 p-3 cursor-pointer select-none active:bg-slate-100 dark:active:bg-slate-800"
                onClick={onToggle}
            >
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isCanceled ? 'bg-red-100 opacity-50' : 'bg-slate-50 dark:bg-slate-700 shadow-sm'}`}>
                    {isCanceled ? <Ban size={20} className="text-red-400" /> : <SaleMethodIcon iconId={payMethodIconId} />}
                </div>
                <div className="flex-1 min-w-0">
                    <p className={`text-sm font-bold flex items-center gap-1.5 truncate ${isCanceled ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'}`}>
                        {s.customerName || 'Consumidor Final'}
                        {s.tipo === 'VENTA_FIADA' && <span className="text-[9px] bg-amber-100 text-amber-600 px-1 rounded uppercase">Fiado</span>}
                        {Number(s.igtfUsd) > 0 && <span className="text-[9px] bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded uppercase font-black">IGTF +${round2(Number(s.igtfUsd)).toFixed(2)}</span>}
                        {isCanceled && <span className="text-[9px] bg-red-100 text-red-500 px-1 rounded uppercase">Anulada</span>}
                        {s._cajaName && <span className="text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 rounded uppercase font-black truncate max-w-[35%]">{s._cajaName}</span>}
                    </p>
                    <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1">
                        {saleCode && (
                            <span data-testid={hasOfficialCode ? 'report-nube-number' : 'report-sale-code'} className="font-black text-slate-400">
                                {saleCode}
                            </span>
                        )}
                        {saleCode && <span>·</span>}
                        <span>{dateLabel}</span> · <span>{d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}</span> · <span>{methodLabel}</span>
                        {sellerName && <><span>·</span><span className="font-semibold text-slate-600 dark:text-slate-300 truncate">{sellerName}</span></>}
                    </p>
                </div>
                <div className="text-right shrink-0">
                    {copEnabled && copPrimary && tasaCop > 0 ? (
                        <>
                            <p className={`text-sm font-black ${isCanceled ? 'text-slate-400' : 'text-amber-600 dark:text-amber-400'}`}>{formatCop((s.totalUsd || 0) * tasaCop)} COP</p>
                            <p className="text-[10px] font-medium text-slate-400">${(s.totalUsd || 0).toFixed(2)}</p>
                        </>
                    ) : (
                        <>
                            <p className={`text-sm font-black ${isCanceled ? 'text-slate-400' : 'text-slate-800 dark:text-white'}`}>${(s.totalUsd || 0).toFixed(2)}</p>
                            <div className="flex justify-end mt-0.5">
                                {isExpanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                            </div>
                        </>
                    )}
                    {copEnabled && copPrimary && tasaCop > 0 && (
                        <div className="flex justify-end mt-0.5">
                            {isExpanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                        </div>
                    )}
                </div>
            </div>

            {isExpanded && (
                <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-slate-700/50 text-sm animate-in fade-in slide-in-from-top-1">
                    {s.items && s.items.length > 0 ? (
                        <div className="space-y-1 mb-3 pt-2">
                            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Productos ({s.items.length})</p>
                            {s.items.map((item, i) => (
                                <div key={i} className={`flex justify-between items-center text-xs ${isCanceled ? 'text-slate-400 line-through' : 'text-slate-600 dark:text-slate-300'}`}>
                                    <span className="truncate pr-2">
                                        {formatSaleItemQuantity(item, s.granelUnitMode)} {item.name}
                                        {(item.isWeight || item.qty !== 1) && (
                                            <span className="text-[10px] text-slate-400 font-normal ml-1">
                                                ({item.isWeight ? '' : 'c/u '}{copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(item.priceCop || Math.round(item.priceUsd * tasaCop))} COP` : `$${item.priceUsd.toFixed(2)}`})
                                            </span>
                                        )}
                                    </span>
                                    <span className="font-medium">{copEnabled && copPrimary && tasaCop > 0 ? `${formatCop((item.priceCop || Math.round(item.priceUsd * tasaCop)) * item.qty)} COP` : `$${(item.priceUsd * item.qty).toFixed(2)}`}</span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-xs text-slate-400 mb-3 pt-2">Pago de Deudas (Sin productos)</p>
                    )}

                    {s.payments && s.payments.length > 0 && (
                        <div className="space-y-1 mb-3 pt-2 border-t border-dashed border-slate-200 dark:border-slate-700/50">
                            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Detalle de Pago</p>
                            {s.payments.map((p, i) => {
                                const pIsCop = p.currency === 'COP';
                                const pIsInternalCredit = p.methodId === 'saldo_favor' || p.currency === 'INTERNAL_CREDIT' || p.isInternalCredit;
                                const isBs = !pIsCop && !pIsInternalCredit && (p.currency ? p.currency !== 'USD' : (p.methodId?.includes('_bs') || p.methodId === 'pago_movil'));
                                const val = pIsInternalCredit
                                    ? 'Crédito interno $' + (p.amountUsd || 0).toFixed(2)
                                    : pIsCop
                                    ? 'COP ' + (p.amountInput || (p.amountUsd * (s.tasaCop || tasaCop || 1))).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                    : isBs
                                    ? 'Bs ' + formatBs(p.amountBs || (p.amountUsd * (s.rate || bcvRate)))
                                    : `$${(p.amountUsd || 0).toFixed(2)}`;
                                
                                const isCashea = p.methodId === 'cashea';
                                
                                return (
                                    <div key={i} className={`flex justify-between items-center text-xs ${isCanceled ? 'text-slate-400 line-through' : isCashea ? 'text-purple-650 dark:text-purple-400 font-bold' : 'text-slate-600 dark:text-slate-300'}`}>
                                        <span className="flex items-center gap-1.5">
                                            {isCashea && <CasheaIcon size={12} />}
                                            {p.methodLabel || 'Pago'}
                                        </span>
                                        <span className="font-semibold">{val} {p.methodId !== 'cashea' && p.amountUsd > 0 && <span className="text-[10px] font-normal text-slate-400">(${(p.amountUsd || 0).toFixed(2)})</span>}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex justify-between text-[10px] font-medium text-slate-400 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-lg p-2 mb-3">
                        <div className="flex flex-col gap-0.5">
                            <span>Ref: {formatBs(s.totalBs)} Bs @ {formatBs(s.rate || bcvRate)}</span>
                            {s.tasaCop > 0 && <span>COP: {(s.totalCop || (s.totalUsd * s.tasaCop)).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} @ {s.tasaCop}</span>}
                        </div>
                        {['VENTA', 'VENTA_CASHEA'].includes(s.tipo) && s.vueltoParaMonedero > 0 && (
                            <div className={`flex items-center gap-1 self-start mt-0.5 bg-cyan-50 dark:bg-cyan-950/30 text-cyan-700 dark:text-cyan-300 font-bold px-1.5 py-0.5 rounded-md border border-cyan-200 dark:border-cyan-800/40 text-[10px] ${isCanceled ? 'line-through opacity-70' : ''}`}>
                                <span>+${s.vueltoParaMonedero.toFixed(2)} saldo a favor acreditado</span>
                            </div>
                        )}
                        {(s.changeUsd > 0 || s.changeBs > 0) && (
                            <div className="flex items-center gap-1 self-start mt-0.5 bg-orange-50 dark:bg-orange-900/20 text-orange-500 dark:text-orange-400 font-bold px-1.5 py-0.5 rounded-md border border-orange-100 dark:border-orange-800/40 text-[10px]">
                                <CornerDownLeft size={10} />
                                <span>Vuelto entregado: {s.changeUsd > 0 ? `$${s.changeUsd.toFixed(2)}` : `Bs ${formatBs(s.changeBs)}`}</span>
                            </div>
                        )}
                        {s.tipDonated && s.tipDonated.amountUsd > 0 && (
                            <div className="flex items-center gap-1 self-start mt-0.5 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-bold px-1.5 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/40 text-[10px]">
                                <span>Cambio dejado en caja: +${s.tipDonated.amountUsd.toFixed(2)}</span>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-2">
                        <button
                            onClick={handleShare}
                            className="flex-1 min-w-[120px] whitespace-nowrap py-2 font-bold rounded-lg transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-200 active:scale-95"
                        >
                            <Send size={14} /> Compartir
                        </button>
                        <button
                            onClick={handlePDF}
                            className="py-2 px-3 bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand hover:bg-brand-light font-bold rounded-lg transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95"
                        >
                            PDF
                        </button>
                        {onPrintTicket && (
                            <button
                                onClick={(e) => { e.stopPropagation(); onPrintTicket(s); }}
                                className="py-2 px-3 bg-slate-800 dark:bg-slate-700 text-white hover:bg-slate-700 dark:hover:bg-slate-600 font-bold rounded-lg transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95"
                                title="Imprimir ticket"
                            >
                                <Printer size={14} />
                                <span>Imprimir</span>
                            </button>
                        )}
                        {!isCanceled && onVoidSale && !s.cajaCerrada && (
                            <button
                                onClick={(e) => { e.stopPropagation(); onVoidSale(s); }}
                                className="py-2 px-3 bg-slate-100 dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 hover:dark:bg-red-900/30 font-bold rounded-lg transition-colors flex justify-center items-center gap-1.5 text-xs border border-slate-200 dark:border-slate-800 shadow-sm active:scale-95"
                            >
                                <Ban size={14} /> Anular
                            </button>
                        )}
                        {!isCanceled && s.cajaCerrada && (
                            <div title="Venta protegida por Cierre de Caja" className="py-2 px-3 bg-slate-50 dark:bg-slate-900 text-slate-400 font-bold rounded-lg flex justify-center items-center gap-1.5 text-[10px] uppercase border border-slate-100 dark:border-slate-800 tracking-wider cursor-not-allowed">
                                <LockIcon size={12} /> Cerrada
                            </div>
                        )}
                        {onRecycleSale && s.items && s.items.length > 0 && (
                            <button
                                onClick={(e) => { e.stopPropagation(); onRecycleSale(s); }}
                                className="py-2 px-3 bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand hover:bg-brand-light hover:dark:bg-surface-800/50 font-bold rounded-lg transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95"
                            >
                                <Recycle size={14} />
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

/**
 * Metrics tab content — summary cards, daily chart, payment breakdown,
 * top products, and transaction list toggle.
 */
export default function ReportsMetricsTab({
    salesForStats,
    salesForCashFlow,
    historySales,
    totalUsd,
    totalBs,
    totalCop,
    totalItems,
    profit,
    paymentBreakdown,
    receivables = null,
    carteraUsd = null,
    topProducts,
    salesByDay,
    maxDayTotal,
    expensesList = [],
    expensesUsd = 0,
    expensesBs = 0,
    bcvRate,
    copEnabled,
    copPrimary,
    tasaCop,
    triggerHaptic,
    expandedSaleId,
    setExpandedSaleId,
    showHistory,
    setShowHistory,
    visibleCount,
    setVisibleCount,
    historySearch,
    setHistorySearch,
    historyFilter,
    setHistoryFilter,
    setVoidSaleTarget,
    setRecycleOffer,
    hideHistory = false,
    onlyHistory = false,
    onPrintTicket,
    canViewProfit = true,
}) {
    const chartSeries = useMemo(() => {
        if (!Array.isArray(salesByDay) || salesByDay.length <= 45) {
            return { mode: 'day', items: salesByDay || [], max: maxDayTotal || 1 };
        }
        // Rangos largos (>45 días): agrupar por mes para evitar pintar 365+ barras apretadas (CASO-020).
        const byMonth = new Map();
        for (const d of salesByDay) {
            const monthKey = String(d.date || '').slice(0, 7);
            if (!monthKey) continue;
            byMonth.set(monthKey, (byMonth.get(monthKey) || 0) + (Number(d.total) || 0));
        }
        const items = [...byMonth.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([monthKey, total]) => ({ date: `${monthKey}-15`, total, monthKey }));
        const max = items.reduce((m, it) => Math.max(m, it.total), 0) || 1;
        return { mode: 'month', items, max };
    }, [salesByDay, maxDayTotal]);

    const historySummary = useMemo(() => {
        if (hideHistory || !Array.isArray(historySales) || historySales.length === 0) {
            return { searchedSales: [], completedInList: [], voidedInList: [], sumUsd: 0 };
        }
        const filteredByStatus = historySales.filter(s => (
            historyFilter === 'all'
            || (historyFilter === 'completed' && s.status !== 'ANULADA')
            || (historyFilter === 'voided' && s.status === 'ANULADA')
        ));
        const searchedSales = searchSalesHistory(filteredByStatus, historySearch);
        const completedInList = [];
        const voidedInList = [];
        let sumUsd = 0;
        for (const s of searchedSales) {
            if (s.status === 'ANULADA') voidedInList.push(s);
            else {
                completedInList.push(s);
                sumUsd += (s.totalUsd || 0);
            }
        }
        return { searchedSales, completedInList, voidedInList, sumUsd };
    }, [hideHistory, historySales, historyFilter, historySearch]);

    const { searchedSales, completedInList, voidedInList, sumUsd } = historySummary;

    return (
        <>
            {/* Summary Cards — ocultar si onlyHistory */}
            {!onlyHistory && (() => {
                const salesCount = salesForStats.length;
                const grossProfitUsd = bcvRate > 0 ? round2(divR(profit, bcvRate)) : 0;
                const netProfitUsd = round2(subR(grossProfitUsd, expensesUsd));
                const netProfitBs = round2(subR(profit, expensesBs));
                const avgTicketUsd = salesCount > 0 ? round2(divR(totalUsd, salesCount)) : 0;
                const avgItemsPerSale = salesCount > 0 ? round2(divR(totalItems, salesCount)) : 0;
                const marginPct = totalUsd > 0 ? round2(mulR(divR(grossProfitUsd, totalUsd), 100)) : 0;

                const voidedInPeriod = (Array.isArray(historySales) ? historySales : []).filter(s => s?.status === 'ANULADA');
                const voidedCount = voidedInPeriod.length;
                const voidedUsd = round2(sumR(voidedInPeriod.map(s => Math.abs(Number(s.totalUsd) || 0))));
                const totalDiscountsUsd = round2(sumR(
                    salesForStats.map(s => Math.abs(Number(s?.discountUsd ?? s?.descuentoUsd) || 0))
                ));
                const totalIgtfUsd = round2(sumR(
                    salesForStats.map(s => Math.max(0, Number(s?.igtfUsd) || 0))
                ));
                const totalIgtfBs = round2(sumR(
                    salesForStats.map(s => (Number(s?.igtfBs) > 0 ? Number(s.igtfBs) : mulR(Math.max(0, Number(s?.igtfUsd) || 0), Number(s?.rate) || bcvRate || 0)))
                ));
                const igtfExtra = totalIgtfUsd > 0
                    ? `IGTF recaudado (SENIAT): $${formatUsd(totalIgtfUsd)} · Bs ${formatBs(totalIgtfBs)}`
                    : undefined;

                const useCopPrimary = copEnabled && copPrimary && tasaCop > 0;
                const ticketSub = salesCount > 0
                    ? `Ticket prom: ${useCopPrimary ? `${formatCop(mulR(avgTicketUsd, tasaCop))} COP` : `$${formatUsd(avgTicketUsd)}`}`
                    : 'Sin ventas';
                const profitExtra = totalUsd > 0
                    ? (expensesUsd > 0
                        ? `Margen ${marginPct}% · Ventas $${formatUsd(grossProfitUsd)} − Gastos $${formatUsd(expensesUsd)}`
                        : `Margen ${marginPct}% sobre ventas`)
                    : undefined;

                return (
                    <>
                        <div className={`grid grid-cols-2 ${canViewProfit ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
                            <StatCard icon={ShoppingBag} label="Ventas" value={salesCount} sub={ticketSub} color="emerald" />
                            <StatCard icon={DollarSign} label="Ingresos" value={useCopPrimary ? `${formatCop(totalCop || mulR(totalUsd, tasaCop))} COP` : `$${formatUsd(totalUsd)}`} sub={copEnabled && tasaCop > 0 ? (copPrimary ? `$${formatUsd(totalUsd)} · ${formatBs(totalBs)} Bs` : `${formatCop(totalCop || mulR(totalUsd, tasaCop))} COP · ${formatBs(totalBs)} Bs`) : `${formatBs(totalBs)} Bs`} extra={igtfExtra} color="blue" />
                            <StatCard icon={TrendingDown} label="Egresos" value={useCopPrimary ? `${formatCop(mulR(expensesUsd, tasaCop))} COP` : `$${formatUsd(expensesUsd)}`} sub={copEnabled && tasaCop > 0 ? (copPrimary ? `$${formatUsd(expensesUsd)} · ${formatBs(expensesBs)} Bs` : `${formatCop(mulR(expensesUsd, tasaCop))} COP · ${formatBs(expensesBs)} Bs`) : `${formatBs(expensesBs)} Bs`} color="rose" />
                            {canViewProfit && (
                                <StatCard icon={TrendingUp} label="Ganancia Neta" value={useCopPrimary ? `${formatCop(mulR(netProfitUsd, tasaCop))} COP` : `${netProfitUsd < 0 ? '-' : ''}$${formatUsd(Math.abs(netProfitUsd))}`} sub={copEnabled && tasaCop > 0 ? (copPrimary ? `$${formatUsd(netProfitUsd)} · ${formatBs(netProfitBs)} Bs` : `${formatCop(mulR(netProfitUsd, tasaCop))} COP · ${formatBs(netProfitBs)} Bs`) : `${formatBs(netProfitBs)} Bs`} extra={profitExtra} color="indigo" />
                            )}
                            <StatCard icon={Package} label="Artículos" value={totalItems} sub={salesCount > 0 ? `${avgItemsPerSale} por venta` : undefined} color="amber" />
                        </div>

                        {(voidedCount > 0 || totalDiscountsUsd > 0) && (
                            <div
                                data-testid="reports-control-alert"
                                className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50/80 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs"
                            >
                                <span className="inline-flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                                    <Ban size={14} className="text-rose-600 dark:text-rose-400 shrink-0" />
                                    Control de caja:
                                </span>
                                {voidedCount > 0 && (
                                    <span className="font-semibold text-rose-700 dark:text-rose-300">
                                        {voidedCount} {voidedCount === 1 ? 'venta anulada' : 'ventas anuladas'} (${formatUsd(voidedUsd)})
                                    </span>
                                )}
                                {totalDiscountsUsd > 0 && (
                                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                                        Descuentos aplicados: ${formatUsd(totalDiscountsUsd)}
                                    </span>
                                )}
                            </div>
                        )}
                    </>
                );
            })()}

            {/* Mini bar chart per day (o por mes si el rango supera 45 días) */}
            {!onlyHistory && chartSeries.items.length > 1 && (
                <div data-testid="reports-sales-chart" className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 shadow-sm mt-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                        <h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase flex items-center gap-1.5">
                            <Calendar size={13} className="text-brand" /> {chartSeries.mode === 'month' ? 'Ventas por Mes' : 'Ventas por Día'}
                        </h3>
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {copEnabled && copPrimary && tasaCop > 0 ? 'Montos en COP' : 'Montos en USD'}
                        </span>
                    </div>
                    <div className="relative h-36 md:h-44 pt-2 pb-1">
                        {/* Líneas guía horizontales */}
                        <div className="pointer-events-none absolute inset-x-0 top-6 bottom-6 flex flex-col justify-between">
                            <div className="w-full border-t border-dashed border-slate-100 dark:border-slate-800/70" />
                            <div className="w-full border-t border-dashed border-slate-100 dark:border-slate-800/70" />
                            <div className="w-full border-b border-slate-200/80 dark:border-slate-800" />
                        </div>
                        <div className="relative z-10 flex items-end gap-2 h-full overflow-x-auto scrollbar-hide">
                            {chartSeries.items.map((day) => {
                                const hasSales = (Number(day.total) || 0) > 0;
                                const pct = chartSeries.max > 0 ? (day.total / chartSeries.max) * 100 : 0;
                                const dayLabel = chartSeries.mode === 'month'
                                    ? new Date(day.date + 'T12:00:00').toLocaleDateString('es-VE', { month: 'short', year: '2-digit' })
                                    : new Date(day.date + 'T12:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'short' });
                                const valueLabel = copEnabled && copPrimary && tasaCop > 0
                                    ? `${Math.round(day.total * tasaCop / 1000)}k`
                                    : (day.total > 0 && day.total < 10 ? `$${day.total.toFixed(2)}` : `$${day.total.toFixed(0)}`);
                                const tooltipText = copEnabled && copPrimary && tasaCop > 0
                                    ? `${dayLabel}: ${formatCop(day.total * tasaCop)} COP`
                                    : `${dayLabel}: $${formatUsd(day.total)}`;
                                return (
                                    <div
                                        key={day.monthKey || day.date}
                                        title={tooltipText}
                                        className="flex-1 min-w-[34px] h-full flex flex-col items-center justify-end gap-1"
                                    >
                                        <span className={`text-[10px] sm:text-[11px] font-bold tabular-nums leading-none whitespace-nowrap ${
                                            hasSales ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'
                                        }`}>
                                            {valueLabel}
                                        </span>
                                        <div className="w-full flex-1 flex items-end justify-center min-h-0">
                                            <div
                                                data-testid="reports-chart-bar"
                                                className={`w-full max-w-[32px] rounded-t-lg transition-all duration-500 ${
                                                    hasSales
                                                        ? 'bg-gradient-to-t from-brand to-brand-dark shadow-xs'
                                                        : 'bg-slate-200 dark:bg-slate-700/60'
                                                }`}
                                                style={{
                                                    height: hasSales ? `${Math.max(pct, 10)}%` : '3px',
                                                    minHeight: hasSales ? '8px' : '3px',
                                                }}
                                            />
                                        </div>
                                        <span className="text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 font-semibold leading-none whitespace-nowrap">
                                            {dayLabel}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Payment Breakdown & Top Products Grid */}
            {!onlyHistory && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Medios de Pago — componente unificado compartido con Inicio */}
                    {Object.keys(paymentBreakdown).length > 0 && (() => {
                        const fiadoSplitEnabled = typeof localStorage === 'undefined'
                            || localStorage.getItem('reportes_fiado_split') !== 'false';
                        return (
                            <DashboardPaymentBreakdown
                                paymentBreakdown={paymentBreakdown}
                                receivables={fiadoSplitEnabled ? receivables : null}
                                carteraUsd={carteraUsd}
                                bcvRate={bcvRate}
                                copEnabled={copEnabled}
                                copPrimary={copPrimary}
                                tasaCop={tasaCop}
                                showReceivablesDetail={true}
                                className="h-full"
                            />
                        );
                    })()}

                    {/* Top Productos */}
                    {topProducts.length > 0 && (
                        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 shadow-sm h-full flex flex-col justify-between">
                            <div>
                                <h3 className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-1.5">
                                    <TrendingUp size={14} />
                                    Top Productos
                                </h3>
                                <div className="grid grid-cols-1 2xl:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
                                    {topProducts.map((p, i) => (
                                        <div key={`${p.name}-${i}`} className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/45 rounded-xl p-2.5 border border-slate-100/50 dark:border-slate-800/50">
                                            <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black shrink-0 ${
                                                i < 3 ? 'bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                                            }`}>{i + 1}</span>
                                            <div className="flex-1 min-w-0 text-left">
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                                                <p className="text-[9px] text-slate-400 font-medium">{p.qty} {p.isWeight ? 'kg' : 'uds'} vendidos</p>
                                            </div>
                                            <span className="text-xs font-black text-brand-dark dark:text-brand shrink-0">
                                                {copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(p.revenue * tasaCop)} COP` : `$${p.revenue.toFixed(2)}`}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Transaction List */}
            {!hideHistory && historySales.length > 0 && (
                    <div className="mt-6">
                        {/* Encabezado de sección prominente */}
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 bg-brand-light dark:bg-surface-800/30 rounded-lg flex items-center justify-center">
                                    <Clock size={16} className="text-brand-dark dark:text-brand" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-black text-slate-800 dark:text-white">Historial de Ventas</h2>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{historySales.length} {historySales.length === 1 ? 'transacción' : 'transacciones'} en este período</p>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            {/* Search + Filter Bar */}
                            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                <div className="relative">
                                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="text"
                                        value={historySearch}
                                        onChange={e => { setHistorySearch(e.target.value); setVisibleCount(30); }}
                                        placeholder="Buscar ticket (C1-00035), cliente, producto, pago o monto..."
                                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg py-2.5 min-h-[44px] pl-9 pr-11 text-xs font-medium text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/30 transition-all"
                                    />
                                    {historySearch && (
                                        <button
                                            type="button"
                                            onClick={() => setHistorySearch('')}
                                            aria-label="Limpiar búsqueda"
                                            className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                                        >
                                            <X size={16} />
                                        </button>
                                    )}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {[{ id: 'all', label: 'Todas' }, { id: 'completed', label: 'Completadas' }, { id: 'voided', label: 'Anuladas' }].map(f => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            onClick={() => { setHistoryFilter(f.id); setVisibleCount(30); }}
                                            className={`px-3 py-2 min-h-[44px] rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all ${historyFilter === f.id
                                                ? 'bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand shadow-sm'
                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-700'}`}
                                        >{f.label}</button>
                                    ))}
                                    <div className="flex-1" />
                                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">{searchedSales.length} resultado{searchedSales.length !== 1 ? 's' : ''}</span>
                                </div>
                            </div>

                            {/* Mini Summary Strip */}
                            {searchedSales.length > 0 && (
                                <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl px-3 py-2 text-[10px] font-bold text-slate-600">
                                    <span className="flex items-center gap-1"><DollarSign size={12} className="text-emerald-500" /> {copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(sumUsd * tasaCop)} COP` : `$${sumUsd.toFixed(2)}`}</span>
                                    <span className="w-px h-3 bg-slate-300 dark:bg-slate-700" />
                                    <span>{completedInList.length} venta{completedInList.length !== 1 ? 's' : ''}</span>
                                    {voidedInList.length > 0 && (
                                        <><span className="w-px h-3 bg-slate-300 dark:bg-slate-700" /><span className="text-red-500">{voidedInList.length} anulada{voidedInList.length !== 1 ? 's' : ''}</span></>
                                    )}
                                </div>
                            )}

                            {/* Transaction Rows */}
                            <div className="space-y-2.5">
                            {searchedSales.slice(0, visibleCount).map(s => (
                                <TransactionRow
                                    key={s.id}
                                    sale={s}
                                    bcvRate={bcvRate}
                                    isExpanded={expandedSaleId === s.id}
                                    onToggle={() => setExpandedSaleId(prev => prev === s.id ? null : s.id)}
                                    onVoidSale={setVoidSaleTarget}
                                    onRecycleSale={setRecycleOffer}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    tasaCop={tasaCop}
                                    onPrintTicket={onPrintTicket}
                                />
                            ))}
                            </div>

                            {searchedSales.length === 0 && (
                                <div className="text-center py-6">
                                    <Search size={24} className="text-slate-300 mx-auto mb-2" />
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Sin resultados para esta búsqueda</p>
                                </div>
                            )}

                            {visibleCount < searchedSales.length && (
                                <button
                                    onClick={() => setVisibleCount(c => c + 30)}
                                    className="w-full py-3 min-h-[44px] text-xs font-bold text-brand bg-brand-light dark:bg-surface-800/20 rounded-xl hover:bg-brand-light dark:hover:bg-surface-800/30 transition-colors active:scale-[0.98]"
                                >
                                    Mostrar más ({searchedSales.length - visibleCount} restantes)
                                </button>
                            )}
                        </div>
                    </div>
            )}

            {/* Empty state */}
            {salesForStats.length === 0 && salesForCashFlow.length === 0 && (
                <div className="mt-8">
                    <EmptyState
                        icon={BarChart3}
                        title="Sin ventas en este período"
                        description="Selecciona otro rango de fechas o usa el botón Personalizado para buscar más atrás."
                    />
                </div>
            )}
        </>
    );
}
