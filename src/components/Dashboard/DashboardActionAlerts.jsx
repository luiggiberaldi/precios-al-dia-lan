import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Truck, Users } from 'lucide-react';
import { formatBs, formatCop, formatUsd } from '../../utils/calculatorUtils';
import { dispatchSmartStockNavigation } from '../../utils/smartStockAlerts';
import { mulR } from '../../utils/dinero';
import CasheaIcon from '../CasheaIcon';

/**
 * DashboardActionAlerts — Centro compacto de alertas accionables (Divulgación Progresiva).
 *
 * Reemplaza las listas interminables de Sin Stock / Bajo Stock y el banner full-width de deudas
 * por un resumen claro de 1 vistazo con accesos directos a Inventario y Clientes.
 */
export default function DashboardActionAlerts({
    outOfStockProducts = [],
    lowStockProducts = [],
    totalDeudas = { count: 0, totalUsd: 0, top5: [] },
    supplierDueAlerts = { totalCount: 0, overdueCount: 0, dueSoonCount: 0, totalRemainingUsd: 0, items: [] },
    showTopDeudas = false,
    setShowTopDeudas,
    bcvRate = 1,
    copEnabled = false,
    copPrimary = false,
    tasaCop = 0,
    onNavigate,
    onOpenSuppliers,
    triggerHaptic,
}) {
    const [showSupplierAlerts, setShowSupplierAlerts] = useState(false);
    const outCount = outOfStockProducts.length;
    const lowCount = lowStockProducts.length;
    const debtCount = totalDeudas?.count || 0;
    const supplierDueCount = supplierDueAlerts?.totalCount || 0;
    const hasAlerts = outCount > 0 || lowCount > 0 || debtCount > 0 || supplierDueCount > 0;

    const goOutOfStock = () => {
        triggerHaptic?.();
        dispatchSmartStockNavigation({ mode: 'out', products: outOfStockProducts, onNavigate });
    };

    const goLowStock = () => {
        triggerHaptic?.();
        dispatchSmartStockNavigation({ mode: 'low', products: lowStockProducts, onNavigate });
    };

    const goCustomers = () => {
        triggerHaptic?.();
        onNavigate?.('clientes');
    };

    const previewNames = (list, { showCoverage = false } = {}) => {
        const parts = list.slice(0, 3).map((p) => {
            if (!p?.name) return '';
            const rot = p._rotation;
            if (showCoverage && rot?.reason === 'coverage' && rot.coverageDays > 0) {
                return `${p.name} (~${Math.max(1, Math.round(rot.coverageDays))}d)`;
            }
            if (rot?.soldQty > 0) {
                const qtyLabel = Number.isInteger(rot.soldQty) ? rot.soldQty : rot.soldQty.toFixed(1);
                return `${p.name} (${qtyLabel}/mes)`;
            }
            return p.name;
        }).filter(Boolean);
        if (parts.length === 0) return '';
        const extra = list.length > 3 ? ` +${list.length - 3} más` : '';
        return `${parts.join(', ')}${extra}`;
    };

    const hasCriticalAlert = outCount > 0 || (supplierDueAlerts?.overdueCount || 0) > 0;
    const accentBorder = !hasAlerts
        ? 'border-l-emerald-500'
        : hasCriticalAlert
            ? 'border-l-rose-500'
            : 'border-l-amber-500';

    return (
        <section
            aria-label="Atención requerida"
            data-testid="dashboard-action-alerts"
            className={`bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-800 border-l-4 ${accentBorder} shadow-sm mb-4`}
        >
            <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Atención del día
                </h3>
                {hasAlerts ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400">
                        {(outCount > 0 ? 1 : 0) + (lowCount > 0 ? 1 : 0) + (debtCount > 0 ? 1 : 0) + (supplierDueCount > 0 ? 1 : 0)} avisos
                    </span>
                ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400">
                        Al día
                    </span>
                )}
            </div>

            {!hasAlerts ? (
                <div className="flex items-center gap-2.5 py-2 px-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/40">
                    <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">Todo en orden</p>
                        <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                            Sin productos agotados, deudas ni facturas por vencer.
                        </p>
                    </div>
                </div>
            ) : (
                <div className="space-y-2.5">
                    {/* Sin Stock (solo productos con venta reciente) */}
                    {outCount > 0 && (
                        <div className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-200/70 dark:border-red-900/40 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="text-xs font-black text-red-600 dark:text-red-400 flex items-center gap-1.5">
                                    <AlertTriangle size={13} className="shrink-0" />
                                    <span>{outCount} {outCount === 1 ? 'producto agotado' : 'productos agotados'}</span>
                                </p>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                                    {previewNames(outOfStockProducts)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={goOutOfStock}
                                className="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline flex items-center gap-0.5 shrink-0 pt-0.5"
                            >
                                Reponer <ChevronRight size={13} />
                            </button>
                        </div>
                    )}

                    {/* Bajo Stock (por mínimo o ≤ 3 días de cobertura) */}
                    {lowCount > 0 && (
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="text-xs font-black text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                                    <AlertTriangle size={13} className="shrink-0" />
                                    <span>{lowCount} {lowCount === 1 ? 'producto por agotarse' : 'productos por agotarse'}</span>
                                </p>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                                    {previewNames(lowStockProducts, { showCoverage: true })}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={goLowStock}
                                className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-0.5 shrink-0 pt-0.5"
                            >
                                Ver <ChevronRight size={13} />
                            </button>
                        </div>
                    )}

                    {/* Cuentas por Cobrar */}
                    {debtCount > 0 && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
                            <div className="flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowTopDeudas?.(!showTopDeudas);
                                        triggerHaptic?.();
                                    }}
                                    className="flex items-center gap-2 min-w-0 text-left flex-1"
                                >
                                    <div className="w-7 h-7 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-500 flex items-center justify-center shrink-0">
                                        <Users size={14} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                            Por cobrar: <span className="text-red-600 dark:text-red-400 font-black tabular-nums">
                                                {copEnabled && copPrimary && tasaCop > 0
                                                    ? `${formatCop(totalDeudas.totalUsd * tasaCop)} COP`
                                                    : `$${totalDeudas.totalUsd.toFixed(2)}`}
                                            </span>
                                        </p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {debtCount} {debtCount === 1 ? 'cliente' : 'clientes'}
                                            {bcvRate > 0 ? ` · ${formatBs(totalDeudas.totalUsd * bcvRate)} Bs` : ''}
                                        </p>
                                    </div>
                                    {showTopDeudas
                                        ? <ChevronUp size={15} className="text-slate-400 shrink-0" />
                                        : <ChevronDown size={15} className="text-slate-400 shrink-0" />}
                                </button>
                                <button
                                    type="button"
                                    onClick={goCustomers}
                                    className="text-[11px] font-bold text-brand hover:underline flex items-center gap-0.5 shrink-0 pl-1"
                                >
                                    Cobrar <ChevronRight size={13} />
                                </button>
                            </div>

                            {Array.isArray(totalDeudas.top5) && totalDeudas.top5.length > 0 && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5" data-testid="dashboard-top-receivables">
                                    {(showTopDeudas ? totalDeudas.top5 : totalDeudas.top5.slice(0, 3)).map((c, i) => {
                                        const debtTotal = (c.deuda || 0) + (c.casheaDeuda || 0);
                                        return (
                                            <div key={c.id} className="flex items-center justify-between text-xs gap-2">
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <span className="text-[10px] font-bold text-slate-400 w-3.5">{i + 1}.</span>
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{c.name}</span>
                                                    {c.casheaDeuda > 0 && <CasheaIcon size={10} />}
                                                </div>
                                                <span className="font-black text-red-500 tabular-nums shrink-0">
                                                    ${formatUsd(debtTotal)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                    {!showTopDeudas && totalDeudas.count > 3 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowTopDeudas?.(true);
                                                triggerHaptic?.();
                                            }}
                                            className="text-[10px] font-bold text-slate-500 hover:text-brand pt-0.5 cursor-pointer"
                                        >
                                            +{totalDeudas.count - 3} clientes más…
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Facturas de proveedores vencidas o por vencer en los próximos 5 días */}
                    {supplierDueCount > 0 && (
                        <div
                            data-testid="dashboard-supplier-due-alerts"
                            className={`p-3 rounded-xl border ${
                                supplierDueAlerts.overdueCount > 0
                                    ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/40'
                                    : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/40'
                            }`}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowSupplierAlerts((prev) => !prev);
                                        triggerHaptic?.();
                                    }}
                                    className="flex items-center gap-2 min-w-0 text-left flex-1"
                                >
                                    <div
                                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                            supplierDueAlerts.overdueCount > 0
                                                ? 'bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400'
                                                : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400'
                                        }`}
                                    >
                                        <Truck size={14} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                            Proveedores por pagar:{' '}
                                            <span
                                                className={`font-black tabular-nums ${
                                                    supplierDueAlerts.overdueCount > 0
                                                        ? 'text-rose-600 dark:text-rose-400'
                                                        : 'text-amber-700 dark:text-amber-400'
                                                }`}
                                            >
                                                {copEnabled && copPrimary && tasaCop > 0
                                                    ? `${formatCop(mulR(supplierDueAlerts.totalRemainingUsd, tasaCop))} COP`
                                                    : `$${formatUsd(supplierDueAlerts.totalRemainingUsd)}`}
                                            </span>
                                        </p>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                            {supplierDueAlerts.overdueCount > 0
                                                ? `${supplierDueAlerts.overdueCount} ${supplierDueAlerts.overdueCount === 1 ? 'vencida' : 'vencidas'}`
                                                : null}
                                            {supplierDueAlerts.overdueCount > 0 && supplierDueAlerts.dueSoonCount > 0 ? ' · ' : null}
                                            {supplierDueAlerts.dueSoonCount > 0
                                                ? `${supplierDueAlerts.dueSoonCount} ${supplierDueAlerts.dueSoonCount === 1 ? 'vence en 5 días o menos' : 'vencen en 5 días o menos'}`
                                                : null}
                                            {bcvRate > 0 ? ` · ${formatBs(mulR(supplierDueAlerts.totalRemainingUsd, bcvRate))} Bs` : ''}
                                        </p>
                                    </div>
                                    {showSupplierAlerts
                                        ? <ChevronUp size={15} className="text-slate-400 shrink-0" />
                                        : <ChevronDown size={15} className="text-slate-400 shrink-0" />}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        triggerHaptic?.();
                                        if (onOpenSuppliers) onOpenSuppliers();
                                        else onNavigate?.('clientes');
                                    }}
                                    className="text-[11px] font-bold text-brand hover:underline flex items-center gap-0.5 shrink-0 pl-1"
                                >
                                    Ver <ChevronRight size={13} />
                                </button>
                            </div>

                            {Array.isArray(supplierDueAlerts.items) && supplierDueAlerts.items.length > 0 && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5" data-testid="dashboard-top-payables">
                                    {(showSupplierAlerts ? supplierDueAlerts.items.slice(0, 5) : supplierDueAlerts.items.slice(0, 3)).map((inv) => {
                                        const dueLabel = inv.daysUntilDue < 0
                                            ? `Vencida hace ${Math.abs(inv.daysUntilDue)}d`
                                            : inv.daysUntilDue === 0
                                                ? 'Vence hoy'
                                                : `Vence en ${inv.daysUntilDue}d`;
                                        return (
                                            <div key={inv.id} className="flex items-center justify-between text-xs gap-2">
                                                <div className="min-w-0">
                                                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate block">
                                                        {inv.supplierName}{inv.invoiceNumber ? ` · #${inv.invoiceNumber}` : ''}
                                                    </span>
                                                    <span className={`text-[10px] font-bold ${inv.isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}`}>
                                                        {dueLabel}
                                                    </span>
                                                </div>
                                                <span className="font-black text-slate-800 dark:text-slate-100 tabular-nums shrink-0">
                                                    ${formatUsd(inv.remainingUsd)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                    {!showSupplierAlerts && supplierDueAlerts.items.length > 3 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowSupplierAlerts(true);
                                                triggerHaptic?.();
                                            }}
                                            className="text-[10px] font-bold text-slate-500 hover:text-brand pt-0.5 cursor-pointer"
                                        >
                                            +{supplierDueAlerts.items.length - 3} facturas más…
                                        </button>
                                    )}
                                    {showSupplierAlerts && supplierDueAlerts.items.length > 5 && (
                                        <p className="text-[10px] font-bold text-slate-400 pt-0.5">
                                            +{supplierDueAlerts.items.length - 5} facturas más en Proveedores
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
