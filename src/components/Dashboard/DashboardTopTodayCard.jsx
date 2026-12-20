import React from 'react';
import { ChevronRight, Flame, ShoppingBag } from 'lucide-react';
import { formatCop, formatUsd } from '../../utils/calculatorUtils';
import { mulR } from '../../utils/dinero';

/**
 * DashboardTopTodayCard — Lista numerada limpia de los 3 productos más vendidos hoy.
 * Visible en la columna derecha del Inicio del dueño sin tener que abrir el bloque ejecutivo.
 */
export default function DashboardTopTodayCard({
    topProducts = [],
    copEnabled = false,
    copPrimary = false,
    tasaCop = 0,
    onViewAll,
    triggerHaptic,
}) {
    const items = Array.isArray(topProducts) ? topProducts.slice(0, 3) : [];

    return (
        <section
            aria-label="Productos más vendidos hoy"
            data-testid="dashboard-top-today-card"
            className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-800 border-l-4 border-l-brand shadow-sm mb-4"
        >
            <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Flame size={14} className="text-brand shrink-0" />
                    <span>Más vendidos hoy</span>
                </h3>
                {onViewAll && (
                    <button
                        type="button"
                        onClick={() => {
                            triggerHaptic?.();
                            onViewAll();
                        }}
                        className="text-[11px] font-bold text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                        Ver todo <ChevronRight size={13} />
                    </button>
                )}
            </div>

            {items.length === 0 ? (
                <div className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800">
                    <ShoppingBag size={16} className="text-slate-400 shrink-0" />
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                        Aún sin ventas hoy — aquí aparecerán los más pedidos.
                    </p>
                </div>
            ) : (
                <ol className="space-y-2">
                    {items.map((item, idx) => {
                        const qty = Number(item.qty) || 0;
                        const qtyLabel = item.isWeight
                            ? `${qty.toFixed(2).replace(/\.?0+$/, '')} kg`
                            : `${Number.isInteger(qty) ? qty : qty.toFixed(1)} u`;
                        const revUsd = Number(item.revenue) || 0;
                        const revLabel = copEnabled && copPrimary && tasaCop > 0
                            ? `${formatCop(mulR(revUsd, tasaCop))} COP`
                            : `$${formatUsd(revUsd)}`;

                        return (
                            <li
                                key={`${item.name}-${idx}`}
                                className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/70"
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span className={`w-5 h-5 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums ${
                                        idx === 0
                                            ? 'bg-brand text-white shadow-2xs shadow-brand/30'
                                            : 'bg-brand/10 dark:bg-brand/20 text-brand'
                                    }`}>
                                        {idx + 1}
                                    </span>
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate" title={item.name}>
                                        {item.name}
                                    </span>
                                </div>
                                <div className="text-right shrink-0 tabular-nums">
                                    <span className="text-xs font-black text-slate-800 dark:text-white block leading-tight">
                                        {qtyLabel}
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 block leading-tight">
                                        {revLabel}
                                    </span>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}
