import React from 'react';
import { TrendingUp, TrendingDown, Package, ShoppingBag, Key, Clock } from 'lucide-react';
import { formatBs, formatCop, formatUsd } from '../../utils/calculatorUtils';
import { getLocalISODate } from '../../utils/dateHelpers';
import { divR, mulR, round2, subR } from '../../utils/dinero';
import AnimatedCounter from '../AnimatedCounter';
import EfectivoEsperadoCard from './EfectivoEsperadoCard';

/**
 * Chip compacto de variación porcentual + monto real contra ayer (ej: "↗ +14% · vs. ayer ($120.00)").
 * `invert = true` para Egresos (gastar menos que ayer es positivo).
 */
function YesterdayDelta({ current, previous, invert = false, isCount = false, testId }) {
    const curr = Number(current) || 0;
    const prev = Number(previous) || 0;
    if (curr <= 0.005 && prev <= 0.005) return null;

    const prevLabel = isCount ? String(Math.round(prev)) : `$${formatUsd(prev)}`;
    if (prev <= 0.005 && curr > 0.005) {
        const tone = invert
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-emerald-700 dark:text-emerald-400';
        return (
            <p data-testid={testId} className="mt-1.5 flex items-center gap-1.5 text-[11px] tabular-nums flex-wrap">
                <span className={`inline-flex items-center gap-0.5 font-extrabold ${tone}`}>
                    <TrendingUp size={11} className="shrink-0" />
                    Nuevo
                </span>
                <span className="text-slate-400 dark:text-slate-500 font-medium">vs. ayer ({prevLabel})</span>
            </p>
        );
    }

    const diff = subR(curr, prev);
    const pct = round2(mulR(divR(diff, Math.abs(prev)), 100));
    const isUp = diff >= 0;
    const isGood = invert ? diff <= 0 : diff >= 0;
    const tone = Math.abs(pct) < 0.1
        ? 'text-slate-500 dark:text-slate-400'
        : isGood
            ? 'text-emerald-700 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400';
    const absPctLabel = Math.abs(pct) >= 100 ? `${Math.round(Math.abs(pct))}%` : `${Math.abs(pct).toFixed(1).replace(/\.0$/, '')}%`;

    return (
        <p data-testid={testId} className="mt-1.5 flex items-center gap-1.5 text-[11px] tabular-nums flex-wrap">
            <span className={`inline-flex items-center gap-0.5 font-extrabold ${tone}`}>
                {isUp ? <TrendingUp size={11} className="shrink-0" /> : <TrendingDown size={11} className="shrink-0" />}
                {isUp ? '+' : '-'}{absPctLabel}
            </span>
            <span className="text-slate-400 dark:text-slate-500 font-medium">vs. ayer ({prevLabel})</span>
        </p>
    );
}

/**
 * DashboardStats — Franja de 4 KPIs del día (Regla de los 5 Segundos).
 *
 * Muestra únicamente lo esencial para entender el estado del negocio en un vistazo:
 *  1. Ventas de Hoy (con conteo de tickets y artículos integrado)
 *  2. Efectivo en Gaveta (o Transacciones si el usuario no gestiona caja)
 *  3. Ganancia Estimada (si tiene permiso)
 *  4. Egresos del Día (neutro si es $0, acento ámbar/naranja solo si hay egresos)
 */
export default function DashboardStats({
    isDemo, demoTimeLeft, deviceId,
    todayTotalUsd, todayTotalBs, todayTotalCop, todaySales, todayItemsSold,
    todayExpenses, todayExpensesUsd, todayGastosUsd = 0,
    todayProfit, todayProfitUsd = null, bcvRate,
    triggerHaptic, copEnabled, copPrimary, tasaCop,
    canViewProfit = true,
    canManageCash = false,
    paymentBreakdown,
    fondoBreakdown,
    activeShiftOpening = null,
    todayDate = null,
    yesterdayComparison = null,
}) {
    const hasExpenses = todayExpensesUsd > 0.001;
    const resolvedProfitUsd = (todayProfitUsd != null && Number.isFinite(Number(todayProfitUsd)))
        ? Number(todayProfitUsd)
        : (bcvRate > 0 ? todayProfit / bcvRate : 0);

    const hasOpenShift = Boolean(activeShiftOpening);
    const currentDayKey = todayDate || getLocalISODate();
    const openingDateObj = activeShiftOpening?.timestamp ? new Date(activeShiftOpening.timestamp) : null;
    const openingValid = Boolean(openingDateObj && !Number.isNaN(openingDateObj.getTime()));
    const openingDayKey = openingValid ? getLocalISODate(openingDateObj) : null;
    const isShiftFromPreviousDay = Boolean(hasOpenShift && openingDayKey && openingDayKey !== currentDayKey);
    const openingShortDate = openingValid
        ? openingDateObj.toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })
        : '';
    const openingShortTime = openingValid
        ? openingDateObj.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true })
        : '';
    const periodNoun = hasOpenShift ? 'del turno' : 'hoy';

    return (
        <div className="space-y-3 mb-4" data-testid="dashboard-kpi-strip">
            {/* Licencia Demo */}
            {isDemo && demoTimeLeft && (
                <div className="bg-brand-light dark:bg-slate-900 border border-brand/20 dark:border-slate-800 rounded-2xl p-3.5 shadow-sm flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 bg-brand rounded-xl flex items-center justify-center shadow-sm shrink-0">
                            <Key size={18} className="text-white" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-[11px] font-bold text-brand dark:text-brand-light uppercase tracking-wider leading-tight">Licencia de prueba</h3>
                            <p className="text-lg font-semibold text-slate-800 dark:text-white mt-0.5">{demoTimeLeft}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="text-xs font-bold bg-brand hover:bg-brand-dark text-white transition-colors px-4 py-2 rounded-xl shadow-sm active:scale-95 shrink-0"
                        onClick={() => window.open(`https://wa.me/584124340546?text=Hola! Quiero adquirir la licencia Premium de Precios al Día. Mi ID de instalación es: ${deviceId || 'N/A'}`.replace(/\s+/g, '%20'), '_blank')}
                    >
                        Adquirir licencia
                    </button>
                </div>
            )}

            {isShiftFromPreviousDay && (
                <div
                    data-testid="dashboard-shift-previous-day-banner"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50/90 dark:bg-amber-950/30 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200"
                >
                    <span className="inline-flex items-center gap-1.5 font-bold">
                        <Clock size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                        Turno abierto desde el {openingShortDate}{openingShortTime ? ` (${openingShortTime})` : ''}
                    </span>
                    <span className="text-[11px] font-medium text-amber-800/90 dark:text-amber-300/90">
                        Las cifras de abajo corresponden al turno activo, no solo al día calendario de hoy.
                    </span>
                </div>
            )}

            <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfit ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-3 items-stretch`}>
                {/* KPI 1: Ventas del turno / Ventas hoy (acento suave de marca Turquesa) */}
                <div className="bg-gradient-to-br from-brand/[0.08] via-white to-white dark:from-brand/15 dark:via-slate-900 dark:to-slate-900 rounded-2xl p-4 border border-brand/25 dark:border-brand/30 shadow-sm flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-2.5">
                        <span className="text-xs font-bold text-brand-dark dark:text-brand uppercase tracking-wider">Ventas {periodNoun}</span>
                        <span className="text-[10px] font-extrabold text-brand-dark dark:text-brand bg-brand/10 dark:bg-brand/20 px-2 py-0.5 rounded-full">
                            {todaySales.length} {todaySales.length === 1 ? 'venta' : 'ventas'}
                        </span>
                    </div>
                    <div>
                        {copEnabled && copPrimary && tasaCop > 0 ? (
                            <>
                                <p className="text-3xl font-bold text-amber-600 dark:text-amber-400 tracking-tight tabular-nums leading-tight">
                                    {formatCop(todayTotalCop || Math.round(todayTotalUsd * tasaCop))} <span className="text-sm font-bold">COP</span>
                                </p>
                                <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 mt-1 tabular-nums">
                                    ${todayTotalUsd.toFixed(2)} · {formatBs(todayTotalBs)} Bs
                                </p>
                            </>
                        ) : (
                            <>
                                <p className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight tabular-nums leading-tight">
                                    $<AnimatedCounter value={Number(todayTotalUsd || 0).toFixed(2)} />
                                </p>
                                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                    {copEnabled && tasaCop > 0
                                        ? `${formatCop(todayTotalCop || Math.round(todayTotalUsd * tasaCop))} COP · ${formatBs(todayTotalBs)} Bs`
                                        : `${formatBs(todayTotalBs)} Bs`}
                                </p>
                            </>
                        )}
                        {yesterdayComparison && (
                            <YesterdayDelta
                                current={todayTotalUsd}
                                previous={yesterdayComparison.salesUsd}
                                testId="kpi-sales-vs-yesterday"
                            />
                        )}
                    </div>
                    <p className="text-[11px] font-medium text-slate-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        <AnimatedCounter value={todayItemsSold} /> {todayItemsSold === 1 ? 'artículo vendido' : 'artículos vendidos'}
                    </p>
                </div>

                {/* KPI 2: Efectivo en Gaveta (en vivo + Arqueo rápido) o Transacciones si no gestiona caja */}
                {canManageCash ? (
                    <EfectivoEsperadoCard
                        paymentBreakdown={paymentBreakdown}
                        fondoBreakdown={fondoBreakdown}
                        copEnabled={copEnabled}
                        bcvRate={bcvRate}
                        tasaCop={tasaCop}
                        triggerHaptic={triggerHaptic}
                    />
                ) : (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-2.5">
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Actividad</span>
                            <div className="w-8 h-8 bg-brand-light dark:bg-surface-800/30 rounded-xl flex items-center justify-center">
                                <ShoppingBag size={16} className="text-brand" />
                            </div>
                        </div>
                        <div>
                            <p className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
                                <AnimatedCounter value={todaySales.length} />
                            </p>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">
                                {todaySales.length === 1 ? 'ticket emitido' : 'tickets emitidos'}
                            </p>
                            {yesterdayComparison && (
                                <YesterdayDelta
                                    current={todaySales.length}
                                    previous={yesterdayComparison.salesCount}
                                    isCount
                                    testId="kpi-count-vs-yesterday"
                                />
                            )}
                        </div>
                        <p className="text-[11px] font-medium text-slate-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                            <AnimatedCounter value={todayItemsSold} /> {todayItemsSold === 1 ? 'artículo' : 'artículos'}
                        </p>
                    </div>
                )}

                {/* KPI 3: Ganancia Estimada (tinte esmeralda suave si es positiva, coral suave si es negativa) */}
                {canViewProfit && (
                    <div className={`rounded-2xl p-4 border shadow-sm flex flex-col justify-between ${
                        resolvedProfitUsd >= 0
                            ? 'bg-gradient-to-br from-emerald-50/85 via-white to-white dark:from-emerald-950/30 dark:via-slate-900 dark:to-slate-900 border-emerald-200/80 dark:border-emerald-800/40'
                            : 'bg-gradient-to-br from-rose-50/85 via-white to-white dark:from-rose-950/30 dark:via-slate-900 dark:to-slate-900 border-rose-200/80 dark:border-rose-800/40'
                    }`}>
                        <div className="flex items-center justify-between mb-2.5">
                            <span className={`text-xs font-bold uppercase tracking-wider ${resolvedProfitUsd >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>Ganancia {periodNoun}</span>
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${resolvedProfitUsd >= 0 ? 'bg-emerald-100/80 dark:bg-emerald-900/40' : 'bg-rose-100/80 dark:bg-rose-900/40'}`}>
                                <TrendingUp size={16} className={resolvedProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} strokeWidth={2.5} />
                            </div>
                        </div>
                        <div>
                            {copEnabled && copPrimary && tasaCop > 0 ? (
                                <>
                                    <p className={`text-3xl font-bold tracking-tight tabular-nums leading-tight ${resolvedProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                                        {resolvedProfitUsd >= 0 ? '+' : ''}{formatCop(resolvedProfitUsd * tasaCop)} <span className="text-sm font-bold">COP</span>
                                    </p>
                                    <p className="text-xs font-semibold text-slate-400 mt-1 tabular-nums">
                                        {resolvedProfitUsd >= 0 ? '+' : ''}${resolvedProfitUsd.toFixed(2)} · {formatBs(todayProfit)} Bs
                                    </p>
                                </>
                            ) : (
                                <>
                                    <p className={`text-3xl font-bold tracking-tight tabular-nums leading-tight ${resolvedProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                                        {resolvedProfitUsd >= 0 ? '+' : ''}${resolvedProfitUsd.toFixed(2)}
                                    </p>
                                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                        {copEnabled && tasaCop > 0
                                            ? `${formatCop(resolvedProfitUsd * tasaCop)} COP · ${formatBs(todayProfit)} Bs`
                                            : `${formatBs(todayProfit)} Bs`}
                                    </p>
                                </>
                            )}
                            {yesterdayComparison && (
                                <YesterdayDelta
                                    current={resolvedProfitUsd}
                                    previous={yesterdayComparison.profitUsd}
                                    testId="kpi-profit-vs-yesterday"
                                />
                            )}
                        </div>
                        <p className="text-[11px] font-medium text-slate-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                            Margen neto estimado
                        </p>
                    </div>
                )}

                {/* KPI 4: Egresos del Día (color neutro cuando es $0 — acento cálido solo cuando hay egresos) */}
                <div className={`rounded-2xl p-4 border shadow-sm flex flex-col justify-between ${
                    hasExpenses
                        ? 'bg-gradient-to-br from-orange-50/75 via-white to-white dark:from-orange-950/25 dark:via-slate-900 dark:to-slate-900 border-orange-200/80 dark:border-orange-800/40'
                        : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800'
                }`}>
                    <div className="flex items-center justify-between mb-2.5">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Egresos {periodNoun}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                            hasExpenses
                                ? 'text-orange-700 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30'
                                : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800'
                        }`}>
                            {todayExpenses.length} {todayExpenses.length === 1 ? 'pago' : 'pagos'}
                        </span>
                    </div>
                    <div>
                        {copEnabled && copPrimary && tasaCop > 0 ? (
                            <>
                                <p className={`text-3xl font-bold tracking-tight tabular-nums leading-tight ${hasExpenses ? 'text-orange-600 dark:text-orange-400' : 'text-slate-800 dark:text-slate-200'}`}>
                                    {hasExpenses ? '-' : ''}{formatCop(todayExpensesUsd * tasaCop)} <span className="text-sm font-bold">COP</span>
                                </p>
                                <p className="text-xs font-semibold text-slate-400 mt-1 tabular-nums">
                                    ${todayExpensesUsd.toFixed(2)} · {formatBs(todayExpensesUsd * bcvRate)} Bs
                                </p>
                            </>
                        ) : (
                            <>
                                <p className={`text-3xl font-bold tracking-tight tabular-nums leading-tight ${hasExpenses ? 'text-orange-600 dark:text-orange-400' : 'text-slate-800 dark:text-slate-200'}`}>
                                    {hasExpenses ? '-' : ''}$<AnimatedCounter value={Number(todayExpensesUsd || 0).toFixed(2)} />
                                </p>
                                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                    {formatBs(todayExpensesUsd * bcvRate)} Bs
                                    {copEnabled && tasaCop > 0 ? ` · ${formatCop(todayExpensesUsd * tasaCop)} COP` : ''}
                                </p>
                            </>
                        )}
                        {yesterdayComparison && (
                            <YesterdayDelta
                                current={todayExpensesUsd}
                                previous={yesterdayComparison.expensesUsd}
                                invert
                                testId="kpi-expenses-vs-yesterday"
                            />
                        )}
                    </div>
                    <div className="text-[11px] font-medium text-slate-400 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2 truncate">
                        <Package size={12} className="shrink-0" />
                        {todayGastosUsd > 0 ? (
                            <span className="truncate">
                                Caja Chica: -${todayGastosUsd.toFixed(2)}
                                {todayExpensesUsd - todayGastosUsd > 0.01 ? ` · Prov: -$${(todayExpensesUsd - todayGastosUsd).toFixed(2)}` : ''}
                            </span>
                        ) : (
                            <span>Gastos y proveedores</span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
