import React from 'react';
import { CheckCircle2, FileDown, Loader2, LockIcon, Plus, Wallet, Banknote } from 'lucide-react';
import { formatCop } from '../../utils/calculatorUtils';

/**
 * DashboardCashControls — Barra operativa compacta de 1 fila (Ley de Fitts + Cero Redundancia).
 *
 * Muestra el estado actual del turno de caja a la izquierda y las acciones diarias
 * (Registrar Gasto, Aporte a Caja, Cerrar Caja) en botones compactos a la derecha.
 * La tasa BCV ya vive siempre visible y clicable en el encabezado (DashboardSummary).
 */
export default function DashboardCashControls({
    isAdmin,
    canManageCash = isAdmin,
    canRegisterExpenses = true,
    copEnabled,
    copPrimary,
    tasaCop,
    todayCashFlow = [],
    todayApertura,
    todaySales = [],
    todayTotalUsd = 0,
    todayTotalCop = 0,
    onDailyClose,
    onOpenGasto,
    onOpenAporte,
    onGoVentas,
    onDownloadWeeklyReport = null,
    isExportingWeekly = false,
    triggerHaptic,
}) {
    const hasMovements = todayCashFlow.length > 0 || todaySales.length > 0;
    const openedTime = todayApertura?.timestamp
        ? new Date(todayApertura.timestamp).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
        : null;

    const totalSummaryLabel = copEnabled && copPrimary && tasaCop > 0
        ? `${formatCop(todayTotalCop || Math.round(todayTotalUsd * tasaCop))} COP`
        : `$${todayTotalUsd.toFixed(2)}`;

    return (
        <section
            aria-label="Barra operativa de caja"
            data-testid="dashboard-cash-bar"
            className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3 mb-4"
        >
            {/* Estado del turno */}
            <div className="flex items-center gap-2.5 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${todayApertura || hasMovements ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 leading-tight truncate">
                        {todayApertura
                            ? `Caja abierta${openedTime ? ` · desde ${openedTime}` : ''}`
                            : hasMovements
                                ? 'Turno con movimientos'
                                : 'Caja lista · Sin ventas pendientes'}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        {hasMovements
                            ? `${todaySales.length} ${todaySales.length === 1 ? 'venta' : 'ventas'} · ${totalSummaryLabel} acumulado`
                            : 'Todo limpio para iniciar la jornada'}
                    </p>
                </div>
            </div>

            {/* Acciones operativas de 1 clic */}
            <div className="flex flex-wrap items-center gap-2">
                {isAdmin && onDownloadWeeklyReport && (
                    <button
                        type="button"
                        disabled={isExportingWeekly}
                        data-testid="dashboard-weekly-report-btn"
                        onClick={() => { triggerHaptic && triggerHaptic(); onDownloadWeeklyReport(); }}
                        className="h-10 px-3.5 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm shadow-brand/20 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                    >
                        {isExportingWeekly ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}
                        <span>{isExportingWeekly ? 'Generando…' : 'Reporte semanal'}</span>
                    </button>
                )}

                {canRegisterExpenses && onOpenGasto && (
                    <button
                        type="button"
                        onClick={() => { triggerHaptic && triggerHaptic(); onOpenGasto(); }}
                        className="h-10 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/50 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                    >
                        <Wallet size={15} />
                        <span>Registrar Gasto</span>
                    </button>
                )}

                {canManageCash && todayApertura && (onOpenAporte || onGoVentas) && (
                    <button
                        type="button"
                        onClick={() => {
                            triggerHaptic && triggerHaptic();
                            if (onOpenAporte) onOpenAporte();
                            else if (onGoVentas) onGoVentas();
                        }}
                        className="h-10 px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/50 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                    >
                        <Banknote size={15} />
                        <span>{onOpenAporte ? 'Aporte a Caja' : 'Ir a Vender'}</span>
                        <Plus size={13} className="opacity-70" />
                    </button>
                )}

                {hasMovements ? (
                    <button
                        type="button"
                        onClick={onDailyClose}
                        className="h-10 px-4 rounded-xl bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white text-xs font-black flex items-center gap-1.5 shadow-sm shadow-red-500/20 transition-all active:scale-95"
                    >
                        <LockIcon size={14} />
                        <span>Cerrar Caja</span>
                    </button>
                ) : (
                    <span className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-xs font-semibold inline-flex items-center gap-1.5">
                        <CheckCircle2 size={14} className="text-emerald-500" />
                        <span>Sin cierre pendiente</span>
                    </span>
                )}
            </div>
        </section>
    );
}
