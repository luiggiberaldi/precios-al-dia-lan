import React from 'react';
import { Store, RefreshCw } from 'lucide-react';
import { formatBs } from '../../utils/calculatorUtils';
import { getLocalISODate } from '../../utils/dateHelpers';

/**
 * Nube (dueño / administrador): lo que lleva el turno activo de cada caja de la cuenta.
 * Solo lectura; cerrar caja se hace en cada caja.
 */
export default function DashboardPorCaja({ cajas = [], isSharedDrawer = false, loading = false, loadedAt = null, error = null, onRefresh, todayDate = null }) {
    const showInitialLoading = loading && !loadedAt && cajas.length === 0;
    const sharedExpectedSource = isSharedDrawer ? (cajas[0] || null) : null;
    const currentDayKey = todayDate || getLocalISODate();
    const hasAnyOpenShift = cajas.some((c) => Boolean(c?.opening));
    return (
        <section data-testid="dashboard-por-caja" className="mb-5 bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                    <Store size={13} className="text-brand" /> {hasAnyOpenShift ? 'Por caja · turno activo' : 'Por caja · hoy'}
                </h3>
                {onRefresh && (
                    <button type="button" onClick={onRefresh} disabled={loading}
                        className="flex items-center gap-1 text-[11px] text-brand font-bold hover:underline disabled:opacity-50">
                        <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Actualizar
                    </button>
                )}
            </div>
            {isSharedDrawer && sharedExpectedSource && (
                <div data-testid="por-caja-gaveta-compartida" className="mb-3 rounded-xl bg-brand/5 dark:bg-brand/10 border border-brand/20 px-3 py-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Gaveta compartida · efectivo esperado total:{' '}
                    <span className="font-black text-brand">
                        USD {sharedExpectedSource.expectedUsd.toFixed(2)} / {formatBs(sharedExpectedSource.expectedBs)} Bs
                    </span>
                </div>
            )}
            {error && <p className="text-[11px] text-red-500 mb-2">No se pudo leer las otras cajas: {error}</p>}
            {showInitialLoading && <p className="text-[11px] text-slate-400 mb-2">Leyendo las ventas de todas las cajas…</p>}
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {cajas.map((c) => {
                    const openingDate = c?.opening?.timestamp ? new Date(c.opening.timestamp) : null;
                    const openingValid = Boolean(openingDate && !Number.isNaN(openingDate.getTime()));
                    const openingFromOtherDay = openingValid && getLocalISODate(openingDate) !== currentDayKey;
                    const openingLabel = openingFromOtherDay
                        ? openingDate.toLocaleDateString('es-VE', { day: 'numeric', month: 'short' })
                        : '';
                    return (
                    <div key={c.key} data-testid="por-caja-fila" className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-800 dark:text-white truncate">
                                {c.name}
                                {c.isLocal && <span className="ml-1.5 text-[10px] font-bold text-brand">(esta caja)</span>}
                                {c.revoked && !c.isLocal && <span className="ml-1.5 text-[10px] font-bold text-slate-400">(desconectada)</span>}
                                {openingFromOtherDay && (
                                    <span className="ml-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded-md">
                                        turno desde {openingLabel}
                                    </span>
                                )}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {c.salesCount} {c.salesCount === 1 ? 'venta' : 'ventas'}
                                {!isSharedDrawer && (
                                    <>
                                        {' · '}efectivo esperado USD {c.expectedUsd.toFixed(2)} / {formatBs(c.expectedBs)} Bs
                                    </>
                                )}
                            </p>
                        </div>
                        <div className="text-right">
                            <p className="text-sm font-black text-slate-800 dark:text-white">${c.totalUsd.toFixed(2)}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{formatBs(c.totalBs)} Bs</p>
                        </div>
                    </div>
                    );
                })}
            </div>
        </section>
    );
}
