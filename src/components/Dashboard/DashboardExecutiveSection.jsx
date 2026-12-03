import React, { useState } from 'react';
import { BarChart3, ChevronDown, ChevronRight, ChevronUp, TrendingUp } from 'lucide-react';
import { formatBs, formatCop } from '../../utils/calculatorUtils';
import SalesChart from './SalesChart';

const STORAGE_KEY = 'dashboard_executive_open';

function readInitialOpen() {
    try {
        return globalThis.localStorage?.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

/**
 * DashboardExecutiveSection — Divulgación Progresiva (NN/g) para analítica secundaria.
 *
 * Agrupa Gráfico de 7 días, Capital en Inventario y Más Vendidos bajo un panel colapsable
 * (cerrado por defecto) para mantener el Inicio limpio y entendible en 5 segundos.
 */
export default function DashboardExecutiveSection({
    weekData,
    selectedChartDate,
    onDayClick,
    inventoryMetrics,
    topProducts = [],
    bcvRate = 1,
    copEnabled = false,
    copPrimary = false,
    tasaCop = 0,
    onNavigate,
    triggerHaptic,
}) {
    const [isOpen, setIsOpen] = useState(readInitialOpen);

    const hasInventory = Boolean(inventoryMetrics && inventoryMetrics.totalRetailUsd > 0);
    const hasTop = topProducts.length > 0;
    const hasChart = Array.isArray(weekData) && weekData.length > 0;

    if (!hasInventory && !hasTop && !hasChart) return null;

    const toggleOpen = () => {
        const next = !isOpen;
        setIsOpen(next);
        try {
            globalThis.localStorage?.setItem(STORAGE_KEY, next ? 'true' : 'false');
        } catch { /* ignore */ }
        triggerHaptic?.();
    };

    return (
        <section
            aria-label="Análisis del negocio"
            data-testid="dashboard-executive-section"
            className="mt-2 mb-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-sm overflow-hidden"
        >
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <button
                    type="button"
                    onClick={toggleOpen}
                    aria-expanded={isOpen}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 group"
                >
                    <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                        <BarChart3 size={16} />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                                Análisis del negocio
                            </span>
                            {isOpen
                                ? <ChevronUp size={15} className="text-slate-400" />
                                : <ChevronDown size={15} className="text-slate-400" />}
                        </div>
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                            Tendencia 7 días
                            {hasInventory ? ` · Capital PVP $${inventoryMetrics.totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}
                            {hasTop ? ' · Más vendidos' : ''}
                        </p>
                    </div>
                </button>

                {onNavigate && (
                    <button
                        type="button"
                        onClick={() => { triggerHaptic?.(); onNavigate('reportes'); }}
                        className="text-xs font-bold text-brand hover:underline flex items-center gap-0.5 shrink-0 px-2 py-1"
                    >
                        Ver reportes <ChevronRight size={14} />
                    </button>
                )}
            </div>

            {isOpen && (
                <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                    {/* Tendencia 7 días */}
                    {hasChart && (
                        <div className={hasInventory || hasTop ? 'lg:col-span-2' : 'lg:col-span-3'}>
                            <SalesChart
                                weekData={weekData}
                                selectedDate={selectedChartDate}
                                copEnabled={copEnabled}
                                copPrimary={copPrimary}
                                tasaCop={tasaCop}
                                bcvRate={bcvRate}
                                onDayClick={onDayClick}
                            />
                        </div>
                    )}

                    {/* Columna lateral analítica: Capital + Más Vendidos */}
                    <div className="space-y-4">
                        {hasInventory && (
                            <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-emerald-200/80 dark:border-emerald-800/30 shadow-tone-sm">
                                <div className="flex items-center justify-between mb-2">
                                    <div>
                                        <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase">Capital en Inventario</h3>
                                        <p className="text-[10px] text-slate-400">Valoración total a PVP</p>
                                    </div>
                                    <span className="text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-full">
                                        {inventoryMetrics.marginPct.toFixed(1)}% Margen
                                    </span>
                                </div>
                                <p className="text-2xl font-outfit font-black text-slate-800 dark:text-white tabular-nums">
                                    ${inventoryMetrics.totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </p>
                                <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                    {copEnabled && tasaCop > 0
                                        ? `${formatCop(inventoryMetrics.totalRetailUsd * tasaCop)} COP · ${formatBs(inventoryMetrics.totalRetailUsd * bcvRate)} Bs`
                                        : `${formatBs(inventoryMetrics.totalRetailUsd * bcvRate)} Bs`}
                                </p>
                                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-2 text-[11px]">
                                    <div>
                                        <span className="text-slate-400 block">Costo inversión</span>
                                        <span className="font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                            ${inventoryMetrics.totalCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-emerald-600 dark:text-emerald-400 block">Ganancia proyectada</span>
                                        <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                            +${inventoryMetrics.totalProfitUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {hasTop && (
                            <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-surface-200 dark:border-surface-700 shadow-tone-sm">
                                <h3 className="text-xs font-bold text-slate-400 uppercase mb-3 flex items-center gap-1">
                                    <TrendingUp size={12} /> Más vendidos
                                </h3>
                                <div className="space-y-2">
                                    {topProducts.map((p, i) => (
                                        <div key={p.name} className="flex items-center gap-2.5">
                                            <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${
                                                i === 0 ? 'bg-amber-100 text-amber-600' : i === 1 ? 'bg-slate-200 text-slate-500' : 'bg-orange-50 text-orange-400'
                                            }`}>{i + 1}</span>
                                            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate flex-1">{p.name}</p>
                                            <div className="text-right shrink-0">
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">{p.qty} uds</p>
                                                <p className="text-[10px] text-slate-400 tabular-nums">
                                                    {copEnabled && copPrimary && tasaCop > 0
                                                        ? `${formatCop(p.revenue * tasaCop)} COP`
                                                        : `$${p.revenue.toFixed(2)}`}
                                                </p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
