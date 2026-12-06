import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Search, RefreshCw, FileDown, History, ArrowUpRight, ArrowDownRight,
    WifiOff, Clock, User, Monitor, FileText, X, ChevronDown,
} from 'lucide-react';
import { KARDEX_REASONS, loadGlobalKardex } from '../../services/productKardexService';
import { formatStockDisplay } from '../../utils/granel';
import { round3 } from '../../utils/dinero';
import { showToast } from '../Toast';
import CustomSelect from '../CustomSelect';

const FILTER_OPTIONS = [
    { id: 'ALL', label: 'Todos' },
    { id: 'VENTA', label: 'Ventas' },
    { id: 'COMPRA', label: 'Compras' },
    { id: 'AJUSTE', label: 'Ajustes' },
    { id: 'CONTEO', label: 'Conteos' },
    { id: 'ANULACION', label: 'Anulaciones' },
];

const PAGE_SIZE = 50;

function formatDateTime(ts) {
    if (!ts) return 'Sin fecha';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Sin fecha';
    return (
        d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit' })
        + ' · '
        + d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true })
    );
}

export default function ReportsKardexTab({ from, to, products = [], triggerHaptic }) {
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState(null);
    const [source, setSource] = useState('server');
    const [movements, setMovements] = useState([]);
    const [hasMore, setHasMore] = useState(false);

    const [search, setSearch] = useState('');
    const [reasonFilter, setReasonFilter] = useState('ALL');
    const [actorFilter, setActorFilter] = useState('ALL');
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const fetchKardex = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await loadGlobalKardex({ from, to, products });
            setSource(res.source);
            setMovements(res.movements);
            setHasMore(Boolean(res.hasMore));
            setVisibleCount(PAGE_SIZE);
        } catch (err) {
            setError(err?.message || 'No se pudo cargar el Kardex del período');
            setMovements([]);
        } finally {
            setLoading(false);
        }
    }, [from, to, products]);

    useEffect(() => {
        fetchKardex();
    }, [fetchKardex]);

    const actors = useMemo(() => {
        const set = new Set();
        for (const m of movements) {
            if (m.actorName) set.add(m.actorName);
        }
        return [...set].sort((a, b) => a.localeCompare(b));
    }, [movements]);

    const countsByReason = useMemo(() => {
        const counts = { ALL: movements.length };
        for (const m of movements) {
            counts[m.reason] = (counts[m.reason] || 0) + 1;
        }
        return counts;
    }, [movements]);

    const filteredMovements = useMemo(() => {
        const q = search.trim().toLowerCase();
        return movements.filter((m) => {
            if (reasonFilter !== 'ALL' && m.reason !== reasonFilter) return false;
            if (actorFilter !== 'ALL' && m.actorName !== actorFilter) return false;
            if (q) {
                const hay = `${m.productName || ''} ${m.barcode || ''} ${m.reference || ''} ${m.note || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [movements, reasonFilter, actorFilter, search]);

    const totals = useMemo(() => {
        let totalIn = 0;
        let totalOut = 0;
        for (const m of filteredMovements) {
            const q = Number(m.qty) || 0;
            if (q > 0) totalIn = round3(totalIn + q);
            else if (q < 0) totalOut = round3(totalOut + Math.abs(q));
        }
        return { totalIn, totalOut };
    }, [filteredMovements]);

    const hasActiveFilters = Boolean(search.trim() || reasonFilter !== 'ALL' || actorFilter !== 'ALL');

    const clearFilters = () => {
        setSearch('');
        setReasonFilter('ALL');
        setActorFilter('ALL');
        setVisibleCount(PAGE_SIZE);
    };

    const handleExportPDF = async () => {
        if (filteredMovements.length === 0) {
            showToast('No hay movimientos filtrados para exportar', 'warning');
            return;
        }
        triggerHaptic?.();
        setExporting(true);
        try {
            const parts = [];
            if (reasonFilter !== 'ALL') parts.push(`Motivo: ${KARDEX_REASONS[reasonFilter]?.label || reasonFilter}`);
            if (actorFilter !== 'ALL') parts.push(`Empleado: ${actorFilter}`);
            if (search.trim()) parts.push(`Búsqueda: "${search.trim()}"`);

            const { generateKardexReportPDF } = await import('../../utils/kardexReportGenerator');
            await generateKardexReportPDF({
                movements: filteredMovements,
                from,
                to,
                filtersSummary: parts.join(' · '),
            });
            showToast(`PDF generado con ${filteredMovements.length} movimiento(s)`, 'success');
        } catch (err) {
            console.error('[ReportsKardexTab] Error generando PDF:', err);
            showToast('No se pudo generar el PDF del Kardex', 'error');
        } finally {
            setExporting(false);
        }
    };

    const visibleMovements = filteredMovements.slice(0, visibleCount);

    return (
        <div className="space-y-4">
            {/* Resumen superior */}
            <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Movimientos</p>
                    <p className="text-xl font-black text-slate-800 dark:text-white tabular-nums mt-0.5">
                        {filteredMovements.length}
                    </p>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/50">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Entradas</p>
                    <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                        +{formatStockDisplay(totals.totalIn, totals.totalIn % 1 !== 0)}
                    </p>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">Salidas</p>
                    <p className="text-xl font-black text-rose-700 dark:text-rose-300 tabular-nums mt-0.5">
                        -{formatStockDisplay(totals.totalOut, totals.totalOut % 1 !== 0)}
                    </p>
                </div>
            </div>

            {/* Barra de filtros y acciones */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setVisibleCount(PAGE_SIZE); }}
                            placeholder="Buscar producto, código, recibo o nota..."
                            className="w-full pl-8 pr-8 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/30"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                aria-label="Limpiar búsqueda"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>

                    {actors.length > 0 && (
                        <CustomSelect
                            value={actorFilter}
                            onChange={(val) => { setActorFilter(val); setVisibleCount(PAGE_SIZE); }}
                            ariaLabel="Filtrar por empleado"
                            className="min-w-[175px]"
                            buttonClassName="!px-3 !py-2 !rounded-xl !text-xs !font-bold !bg-slate-50 dark:!bg-slate-800 !border-slate-200 dark:!border-slate-700 !text-slate-700 dark:!text-slate-200 !shadow-none"
                            options={[
                                { value: 'ALL', label: 'Todos los empleados' },
                                ...actors.map((name) => ({ value: name, label: name })),
                            ]}
                        />
                    )}

                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => { triggerHaptic?.(); fetchKardex(); }}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-brand transition-colors disabled:opacity-50"
                            title="Actualizar Kardex"
                        >
                            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                            Actualizar
                        </button>
                        <button
                            type="button"
                            onClick={handleExportPDF}
                            disabled={exporting || loading || filteredMovements.length === 0}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-brand text-white hover:bg-brand-dark transition-colors disabled:opacity-50 shadow-sm"
                            title="Exportar los movimientos filtrados a PDF"
                        >
                            <FileDown size={14} />
                            {exporting ? 'Generando...' : 'Exportar PDF'}
                        </button>
                    </div>
                </div>

                {/* Chips de motivo */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex flex-wrap gap-1.5">
                        {FILTER_OPTIONS.map((opt) => {
                            const count = countsByReason[opt.id] || 0;
                            const active = reasonFilter === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => { setReasonFilter(opt.id); setVisibleCount(PAGE_SIZE); }}
                                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all border ${
                                        active
                                            ? 'bg-brand text-white border-brand shadow-sm'
                                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand/40'
                                    }`}
                                >
                                    {opt.label}
                                    {count > 0 && (
                                        <span className={`ml-1.5 text-[10px] tabular-nums ${active ? 'text-white/85' : 'text-slate-400'}`}>
                                            {count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="text-[11px] font-bold text-brand hover:underline"
                        >
                            Limpiar filtros
                        </button>
                    )}
                </div>
            </div>

            {/* Aviso de vista local */}
            {source === 'local' && !loading && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-amber-800 dark:text-amber-200 text-xs">
                    <WifiOff size={14} className="shrink-0 mt-0.5" />
                    <span>
                        <strong>Vista local (sin conexión con la Caja Principal):</strong> muestra los movimientos guardados en este equipo.
                    </span>
                </div>
            )}

            {/* Lista de movimientos */}
            {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <RefreshCw size={22} className="animate-spin text-brand" />
                    <p className="text-xs font-bold">Cargando Kardex del período...</p>
                </div>
            ) : error ? (
                <div className="py-10 text-center space-y-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-bold text-rose-500">{error}</p>
                    <button
                        type="button"
                        onClick={fetchKardex}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                        Reintentar
                    </button>
                </div>
            ) : visibleMovements.length === 0 ? (
                <div className="py-12 text-center space-y-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                    <History size={28} className="mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {movements.length === 0
                            ? 'No hay movimientos de inventario en este rango de fechas.'
                            : 'Ningún movimiento coincide con los filtros actuales.'}
                    </p>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold text-brand bg-brand/10 hover:bg-brand/15 transition-colors"
                        >
                            Limpiar filtros
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-2">
                    {visibleMovements.map((m) => {
                        const isPos = m.qty > 0;
                        const absQty = Math.abs(m.qty);
                        const reasonMeta = KARDEX_REASONS[m.reason] || KARDEX_REASONS.AJUSTE;
                        return (
                            <div
                                key={m.id}
                                className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700 transition-colors"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-black text-slate-800 dark:text-white truncate">
                                            {m.productName}
                                        </p>
                                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${reasonMeta.badgeClass}`}>
                                                {reasonMeta.label}
                                            </span>
                                            {m.reference && (
                                                <span className="text-[10px] font-mono font-bold text-slate-400">
                                                    {m.reference}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <span className={`shrink-0 inline-flex items-center gap-0.5 px-2.5 py-1 rounded-xl text-xs font-black tabular-nums ${
                                        isPos
                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                    }`}>
                                        {isPos ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                                        {isPos ? '+' : '-'}{formatStockDisplay(absQty, Boolean(m.isGranel))}
                                    </span>
                                </div>

                                <div className="mt-2 flex items-center gap-2.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1">
                                        <Clock size={11} className="text-slate-400" />
                                        {formatDateTime(m.timestamp)}
                                    </span>
                                    {m.actorName && (
                                        <span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300">
                                            <User size={11} className="text-slate-400" />
                                            {m.actorName}
                                        </span>
                                    )}
                                    {m.cajaLabel && (
                                        <span className="inline-flex items-center gap-1">
                                            <Monitor size={11} className="text-slate-400" />
                                            {m.cajaLabel}
                                        </span>
                                    )}
                                </div>

                                {m.note && (
                                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1 bg-slate-50 dark:bg-slate-800/50 px-2 py-1 rounded-lg">
                                        <FileText size={11} className="shrink-0 mt-0.5 text-slate-400" />
                                        <span className="break-words">{m.note}</span>
                                    </p>
                                )}
                            </div>
                        );
                    })}

                    {filteredMovements.length > visibleCount && (
                        <button
                            type="button"
                            onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
                            className="w-full py-2.5 rounded-xl text-xs font-bold text-brand bg-brand/10 hover:bg-brand/15 transition-colors flex items-center justify-center gap-1"
                        >
                            <ChevronDown size={14} />
                            Mostrar más ({filteredMovements.length - visibleCount} restantes)
                        </button>
                    )}

                    {hasMore && (
                        <p className="text-center text-[11px] text-slate-400 pt-1">
                            Mostrando los últimos {movements.length} movimientos del período.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
