import { useCallback, useMemo, useState } from 'react';
import { FileText, CheckCircle2, AlertTriangle, Wallet, ChevronRight, X } from 'lucide-react';
import { LoadMoreFooter, PAGE_SIZE, usd, bs, hora } from './SupervisorPagination';

const DATE_RANGES = [
    { id: 'all', label: 'Todos' },
    { id: 'today', label: 'Hoy' },
    { id: 'yesterday', label: 'Ayer' },
    { id: 'week', label: 'Esta Semana' },
    { id: 'month', label: 'Este Mes' },
];

function isClosureInRange(timestamp, rangeId) {
    if (rangeId === 'all') return true;
    if (!timestamp) return false;
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return false;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const targetDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (rangeId === 'today') return targetDay === startOfToday;
    if (rangeId === 'yesterday') return targetDay === startOfToday - 86_400_000;
    if (rangeId === 'week') return targetDay >= startOfToday - (6 * 86_400_000);
    if (rangeId === 'month') return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    return true;
}

export default function SupervisorClosuresPanel({ closures = [] }) {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [dateRange, setDateRange] = useState('all');
    const [selectedId, setSelectedId] = useState(null);
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

    const list = useMemo(() => (Array.isArray(closures) ? closures : []), [closures]);
    const filteredList = useMemo(
        () => list.filter((c) => isClosureInRange(c.timestamp, dateRange)),
        [list, dateRange],
    );
    const activeClosure = useMemo(
        () => filteredList.find((c) => c.id === selectedId) || filteredList[0] || null,
        [filteredList, selectedId],
    );

    const totalClosedUsd = useMemo(
        () => filteredList.reduce((sum, c) => sum + (Number(c.totalUsd) || 0), 0),
        [filteredList],
    );
    const showMore = useCallback(() => setVisibleCount((n) => n + PAGE_SIZE), []);

    if (!list.length) {
        return (
            <p className="text-center py-10 text-sm font-bold text-slate-400" data-testid="supervisor-closures-empty">
                Todavía no hay cierres de caja registrados.
            </p>
        );
    }

    const activeRecon = activeClosure?.reconData || null;
    const declaredUsd = activeRecon?.cashUsd ?? null;
    const declaredBs = activeRecon?.cashBs ?? null;
    const expectedUsd = activeRecon?.expectedUsd ?? activeClosure?.totalUsd ?? 0;
    const expectedBs = activeRecon?.expectedBs ?? activeClosure?.totalBs ?? 0;
    const diffUsd = activeClosure?.diffUsd ?? (declaredUsd != null ? declaredUsd - expectedUsd : null);
    const diffBs = activeClosure?.diffBs ?? (declaredBs != null ? declaredBs - expectedBs : null);
    const isCuadrado = diffUsd == null || Math.abs(diffUsd) <= 0.5;
    const breakdown = Array.isArray(activeClosure?.paymentBreakdown) ? activeClosure.paymentBreakdown : [];

    return (
        <div className="space-y-4" data-testid="supervisor-closures-panel">
            {/* Selector de rango de fechas estilo Bodega (sin scroll horizontal) */}
            <div className="flex flex-wrap gap-1.5 rounded-2xl bg-slate-200/60 dark:bg-slate-900/70 p-1" data-testid="supervisor-closures-range">
                {DATE_RANGES.map((range) => (
                    <button
                        key={range.id}
                        type="button"
                        data-testid={`supervisor-closures-range-${range.id}`}
                        onClick={() => {
                            setDateRange(range.id);
                            setSelectedId(null);
                            setMobileDetailOpen(false);
                            setVisibleCount(PAGE_SIZE);
                        }}
                        className={`flex-1 min-w-[72px] py-1.5 px-2.5 text-[11px] font-black rounded-xl transition-all cursor-pointer ${
                            dateRange === range.id
                                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        {range.label}
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 min-w-0">
                    <p className="text-[11px] font-black uppercase text-slate-400 flex items-center gap-1.5 truncate">
                        <FileText size={13} className="text-brand shrink-0" /> Cierres ({dateRange === 'all' ? list.length : filteredList.length})
                    </p>
                    <p className="text-xl font-black text-slate-800 dark:text-white mt-1 tabular-nums">{filteredList.length}</p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 min-w-0">
                    <p className="text-[11px] font-black uppercase text-slate-400 truncate">Total cerrado</p>
                    <p className="text-xl font-black text-brand mt-1 tabular-nums truncate">{usd(totalClosedUsd)}</p>
                </div>
            </div>

            {!filteredList.length ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-8 text-center">
                    <p className="text-sm font-black text-slate-700 dark:text-slate-200">Sin cierres en este período</p>
                    <p className="text-xs text-slate-400 mt-1">Cambia el filtro de fecha para revisar otros turnos.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                    {/* Historial de cierres */}
                    <div className="space-y-3 min-w-0">
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
                            {filteredList.slice(0, visibleCount).map((c) => {
                                const hasDiff = c.diffUsd != null && Math.abs(c.diffUsd) >= 0.01;
                                const isSelected = activeClosure?.id === c.id;
                                return (
                                    <li key={c.id}>
                                        <button
                                            type="button"
                                            data-testid={`supervisor-closure-item-${c.id}`}
                                            onClick={() => {
                                                setSelectedId(c.id);
                                                setMobileDetailOpen(true);
                                            }}
                                            className={`w-full text-left p-3.5 space-y-1.5 transition-colors cursor-pointer ${
                                                isSelected
                                                    ? 'bg-brand/5 dark:bg-brand/10 border-l-4 border-l-brand'
                                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2 min-w-0">
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-black text-sm text-slate-800 dark:text-white truncate">
                                                        {c.cierreNumber ? `Cierre #${c.cierreNumber}` : 'Cierre de caja'}
                                                        {c.deviceLabel ? ` · ${c.deviceLabel}` : ''}
                                                    </p>
                                                    <p className="text-xs text-slate-400 truncate">
                                                        {hora(c.timestamp)} · {c.cashier}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <div className="text-right tabular-nums">
                                                        <p className="font-black text-sm text-slate-800 dark:text-white">{usd(c.totalUsd)}</p>
                                                        {c.totalBs > 0 && <p className="text-[11px] font-bold text-slate-400">{bs(c.totalBs)}</p>}
                                                    </div>
                                                    <ChevronRight size={14} className={isSelected ? 'text-brand' : 'text-slate-300 dark:text-slate-600'} aria-hidden="true" />
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {c.diffUsd != null && (
                                                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                                        hasDiff
                                                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                                    }`}>
                                                        {hasDiff ? <AlertTriangle size={11} /> : <CheckCircle2 size={11} />}
                                                        {hasDiff ? `Diferencia en caja: ${usd(c.diffUsd)}` : 'Caja cuadrada'}
                                                    </span>
                                                )}
                                                {c.profitUsd > 0 && (
                                                    <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                                        Ganancia: {usd(c.profitUsd)}
                                                    </span>
                                                )}
                                            </div>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>

                        <LoadMoreFooter
                            shown={Math.min(visibleCount, filteredList.length)}
                            total={filteredList.length}
                            noun="cierres"
                            testId="supervisor-load-more-closures"
                            onLoadMore={showMore}
                        />
                    </div>

                    {/* Detalle completo del cierre seleccionado (modal en móvil < lg, panel lateral en lg+) */}
                    {activeClosure && (
                        <div
                            className={
                                mobileDetailOpen
                                    ? 'fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4 lg:static lg:z-auto lg:bg-transparent lg:block lg:col-span-2 lg:p-0 min-w-0'
                                    : 'hidden lg:block lg:col-span-2 min-w-0'
                            }
                            data-testid="supervisor-closure-detail"
                            onClick={(e) => {
                                if (e.target === e.currentTarget && mobileDetailOpen) setMobileDetailOpen(false);
                            }}
                        >
                            <div className="w-full sm:max-w-lg lg:max-w-none max-h-[88vh] lg:max-h-none overflow-y-auto lg:overflow-visible bg-slate-50 dark:bg-slate-950 lg:bg-transparent rounded-t-3xl sm:rounded-3xl lg:rounded-none p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:p-0 space-y-3 shadow-2xl lg:shadow-none">
                                <div className="flex items-center justify-between gap-2 lg:hidden pb-1">
                                    <span className="text-xs font-black uppercase tracking-wider text-slate-500">Detalle de cierre</span>
                                    <button
                                        type="button"
                                        data-testid="supervisor-closure-detail-close"
                                        onClick={() => setMobileDetailOpen(false)}
                                        aria-label="Cerrar detalle de cierre"
                                        className="p-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 cursor-pointer"
                                    >
                                        <X size={16} />
                                    </button>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <h3 className="text-sm font-black text-slate-800 dark:text-white truncate">
                                            {activeClosure.cierreNumber ? `Detalle Cierre #${activeClosure.cierreNumber}` : 'Detalle del Cierre'}
                                            {activeClosure.deviceLabel ? ` · ${activeClosure.deviceLabel}` : ''}
                                        </h3>
                                        <p className="text-xs text-slate-400 truncate">
                                            {hora(activeClosure.timestamp)} · Cajero: {activeClosure.cashier}
                                        </p>
                                    </div>
                                    <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                                        declaredUsd === null
                                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                            : isCuadrado
                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                    }`}>
                                        {declaredUsd === null ? 'Sin conteo físico' : isCuadrado ? 'Caja cuadrada' : 'Con diferencia'}
                                    </span>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 min-w-0">
                                        <span className="text-[10px] font-black uppercase text-slate-400 block">Total USD</span>
                                        <strong className="text-base font-black text-slate-800 dark:text-white block mt-0.5 truncate">{usd(activeClosure.totalUsd)}</strong>
                                    </div>
                                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 min-w-0">
                                        <span className="text-[10px] font-black uppercase text-slate-400 block">Total Bs</span>
                                        <strong className="text-base font-black text-emerald-600 block mt-0.5 truncate">
                                            {activeClosure.totalBs > 0 ? bs(activeClosure.totalBs) : '—'}
                                        </strong>
                                    </div>
                                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 min-w-0">
                                        <span className="text-[10px] font-black uppercase text-slate-400 block">Ganancia</span>
                                        <strong className="text-base font-black text-brand block mt-0.5 truncate">
                                            {activeClosure.profitUsd > 0 ? usd(activeClosure.profitUsd) : '—'}
                                        </strong>
                                    </div>
                                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 min-w-0">
                                        <span className="text-[10px] font-black uppercase text-slate-400 block">Actividad</span>
                                        <strong className="text-base font-black text-slate-800 dark:text-white block mt-0.5 truncate">
                                            {activeClosure.salesCount > 0 ? `${activeClosure.salesCount} ítems` : 'Cerrado'}
                                        </strong>
                                    </div>
                                </div>
                            </div>

                            {/* Cuadre de Efectivo */}
                            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-3" data-testid="supervisor-closure-recon">
                                <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400">Cuadre de Efectivo</h4>
                                {declaredUsd === null ? (
                                    <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 p-3 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                                        <AlertTriangle size={16} className="shrink-0" />
                                        <span>Cierre simplificado sin saldo físico declarado en caja.</span>
                                    </div>
                                ) : (
                                    <div className="space-y-2 tabular-nums text-xs">
                                        <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-black text-slate-800 dark:text-white">Dólares ($)</span>
                                                <span className={`font-black ${
                                                    diffUsd === 0 ? 'text-slate-400' : diffUsd > 0 ? 'text-emerald-600' : 'text-rose-600'
                                                }`}>
                                                    {diffUsd > 0 ? `+${usd(diffUsd)}` : usd(diffUsd)}
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 text-[11px]">
                                                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                                                    <span className="text-slate-400 block font-bold">Esperado</span>
                                                    <span className="font-black text-slate-700 dark:text-slate-200">{usd(expectedUsd)}</span>
                                                </div>
                                                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                                                    <span className="text-slate-400 block font-bold">Declarado</span>
                                                    <span className="font-black text-slate-900 dark:text-white">{usd(declaredUsd)}</span>
                                                </div>
                                            </div>
                                        </div>

                                        {declaredBs != null && (
                                            <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-3 space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="font-black text-slate-800 dark:text-white">Bolívares (Bs)</span>
                                                    <span className={`font-black ${
                                                        diffBs === 0 ? 'text-slate-400' : diffBs > 0 ? 'text-emerald-600' : 'text-rose-600'
                                                    }`}>
                                                        {diffBs > 0 ? `+${bs(diffBs)}` : bs(diffBs)}
                                                    </span>
                                                </div>
                                                <div className="grid grid-cols-2 gap-2 text-[11px]">
                                                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                                                        <span className="text-slate-400 block font-bold">Esperado</span>
                                                        <span className="font-black text-slate-700 dark:text-slate-200">{bs(expectedBs)}</span>
                                                    </div>
                                                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5">
                                                        <span className="text-slate-400 block font-bold">Declarado</span>
                                                        <span className="font-black text-slate-900 dark:text-white">{bs(declaredBs)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Desglose de Ingresos */}
                            {breakdown.length > 0 && (
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-closure-payments">
                                    <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                        <Wallet size={13} className="text-brand" /> Desglose de Ingresos
                                    </h4>
                                    <div className="space-y-2">
                                        {breakdown.map(([methodId, data]) => {
                                            const pct = activeClosure.totalUsd > 0
                                                ? Math.round((data.totalUsd / activeClosure.totalUsd) * 100)
                                                : 0;
                                            return (
                                                <div key={methodId} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5 text-xs flex items-center justify-between gap-2 min-w-0">
                                                    <div className="min-w-0 flex-1">
                                                        <p className="font-black text-slate-800 dark:text-white truncate">{data.label}</p>
                                                        <p className="text-[10px] text-slate-400 font-bold">
                                                            {data.count} venta{data.count === 1 ? '' : 's'}{pct > 0 ? ` · ${pct}%` : ''}
                                                        </p>
                                                    </div>
                                                    <div className="text-right shrink-0 tabular-nums">
                                                        <p className="font-black text-slate-800 dark:text-white">{usd(data.totalUsd)}</p>
                                                        {data.totalBs > 0 && (
                                                            <p className="text-[10px] font-bold text-slate-400">{bs(data.totalBs)}</p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
