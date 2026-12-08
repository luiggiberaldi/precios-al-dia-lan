import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    RefreshCw, History, ArrowUpRight, ArrowDownRight, WifiOff,
    Clock, User, Monitor, FileText, Package, Barcode,
} from 'lucide-react';
import { Modal } from '../Modal';
import { KARDEX_REASONS, loadProductKardex } from '../../services/productKardexService';
import { formatStockDisplay, granelStockUnitLabel, isGranelProduct } from '../../utils/granel';
import {
    decomposeStockByLevels,
    pluralizePresentationName,
    resolveProductPresentations,
} from '../../utils/presentations';

const FILTER_OPTIONS = [
    { id: 'ALL', label: 'Todos' },
    { id: 'VENTA', label: 'Ventas' },
    { id: 'COMPRA', label: 'Compras' },
    { id: 'AJUSTE', label: 'Ajustes' },
    { id: 'CONTEO', label: 'Conteos' },
    { id: 'ANULACION', label: 'Anulaciones' },
];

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

export default function ProductKardexModal({ product, onClose }) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [source, setSource] = useState('server');
    const [movements, setMovements] = useState([]);
    const [hasMore, setHasMore] = useState(false);
    const [reasonFilter, setReasonFilter] = useState('ALL');

    const isGranel = product ? isGranelProduct(product) : false;
    const levels = useMemo(() => (product && !isGranel ? resolveProductPresentations(product) : []), [product, isGranel]);
    const hasHierarchy = !isGranel && levels.length > 1;
    const baseName = levels[0]?.name || 'Unidad';
    const currentStock = Number(product?.stock ?? 0) || 0;
    const unitLabel = isGranel
        ? granelStockUnitLabel(product)
        : (baseName !== 'Unidad' ? pluralizePresentationName(baseName, currentStock) : 'uds');
    const stockDecomposition = useMemo(
        () => (hasHierarchy && currentStock > 0 ? decomposeStockByLevels(currentStock, levels) : null),
        [hasHierarchy, currentStock, levels],
    );

    const fetchKardex = useCallback(async () => {
        if (!product?.id) return;
        setLoading(true);
        setError(null);
        try {
            const res = await loadProductKardex(product);
            setSource(res.source);
            setMovements(res.movements);
            setHasMore(Boolean(res.hasMore));
        } catch (err) {
            setError(err?.message || 'No se pudo cargar el historial del producto');
            setMovements([]);
        } finally {
            setLoading(false);
        }
    }, [product]);

    useEffect(() => {
        if (!product?.id) return;
        setReasonFilter('ALL');
        fetchKardex();
    }, [product?.id, fetchKardex]);

    useEffect(() => {
        if (!product) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [product, onClose]);

    const countsByReason = useMemo(() => {
        const counts = { ALL: movements.length };
        for (const m of movements) {
            counts[m.reason] = (counts[m.reason] || 0) + 1;
        }
        return counts;
    }, [movements]);

    const filteredMovements = useMemo(() => {
        if (reasonFilter === 'ALL') return movements;
        return movements.filter((m) => m.reason === reasonFilter);
    }, [movements, reasonFilter]);

    if (!product) return null;

    return (
        <Modal
            isOpen={Boolean(product)}
            onClose={onClose}
            title={`Movimientos · ${product.name}`}
            size="max-w-xl"
        >
            <div className="space-y-4">
                {/* Resumen superior del producto */}
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                Existencia actual
                            </span>
                            {product.barcode && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200/70 dark:border-slate-700">
                                    <Barcode size={10} /> {product.barcode}
                                </span>
                            )}
                        </div>
                        <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                            <span className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                                {formatStockDisplay(currentStock, isGranel)}
                            </span>
                            <span className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                                {unitLabel}
                            </span>
                            {stockDecomposition && (
                                <span className="text-xs font-bold text-brand bg-brand/10 px-2 py-0.5 rounded-lg">
                                    = {stockDecomposition.text}
                                </span>
                            )}
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={fetchKardex}
                        disabled={loading}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:text-brand hover:border-brand/40 active:scale-95 transition-all disabled:opacity-50"
                        title="Actualizar movimientos"
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        Actualizar
                    </button>
                </div>

                {/* Aviso de vista local sin conexión */}
                {source === 'local' && !loading && (
                    <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-amber-800 dark:text-amber-200 text-xs">
                        <WifiOff size={14} className="shrink-0 mt-0.5" />
                        <span>
                            <strong>Vista local (sin conexión con la Caja Principal):</strong> muestra los movimientos guardados en este equipo.
                        </span>
                    </div>
                )}

                {/* Filtros por motivo */}
                <div className="flex flex-wrap gap-1.5">
                    {FILTER_OPTIONS.map((opt) => {
                        const count = countsByReason[opt.id] || 0;
                        const active = reasonFilter === opt.id;
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => setReasonFilter(opt.id)}
                                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all border ${
                                    active
                                        ? 'bg-brand text-white border-brand shadow-sm'
                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand/40'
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

                {/* Cuerpo: cargando / error / vacío / lista */}
                {loading ? (
                    <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
                        <RefreshCw size={22} className="animate-spin text-brand" />
                        <p className="text-xs font-bold">Cargando movimientos...</p>
                    </div>
                ) : error ? (
                    <div className="py-8 text-center space-y-2">
                        <p className="text-xs font-bold text-rose-500">{error}</p>
                        <button
                            type="button"
                            onClick={fetchKardex}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                            Reintentar
                        </button>
                    </div>
                ) : filteredMovements.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                        <History size={28} className="mx-auto text-slate-300 dark:text-slate-600" />
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            {movements.length === 0
                                ? 'Este producto aún no tiene movimientos registrados.'
                                : 'No hay movimientos con este filtro.'}
                        </p>
                        {movements.length > 0 && reasonFilter !== 'ALL' && (
                            <button
                                type="button"
                                onClick={() => setReasonFilter('ALL')}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-brand bg-brand/10 hover:bg-brand/15 transition-colors"
                            >
                                Ver todos ({movements.length})
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="space-y-2">
                        {filteredMovements.map((m) => {
                            const isPositive = m.qty > 0;
                            const reasonMeta = KARDEX_REASONS[m.reason] || KARDEX_REASONS.AJUSTE;
                            const absQty = Math.abs(m.qty);
                            const deltaDecomp = hasHierarchy && absQty >= (levels[1]?.factorToBase || Infinity)
                                ? decomposeStockByLevels(absQty, levels)
                                : null;

                            return (
                                <div
                                    key={m.id}
                                    className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700 transition-colors"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${reasonMeta.badgeClass}`}>
                                                {reasonMeta.label}
                                            </span>
                                            {m.reference && (
                                                <span className="text-[10px] font-mono font-bold text-slate-400">
                                                    {m.reference}
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-xs font-black tabular-nums ${
                                                isPositive
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                            }`}>
                                                {isPositive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                                                {isPositive ? '+' : '-'}{formatStockDisplay(absQty, isGranel)}
                                            </span>
                                        </div>
                                    </div>

                                    {deltaDecomp && (
                                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                                            <Package size={11} className="text-slate-400" />
                                            Equivale a {deltaDecomp.text}
                                        </p>
                                    )}

                                    <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                                        <div className="flex items-center gap-2.5 flex-wrap">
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

                                        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                                            Saldo: {formatStockDisplay(m.balanceBefore, isGranel)} → {formatStockDisplay(m.balanceAfter, isGranel)}
                                        </span>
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

                        {hasMore && (
                            <p className="text-center text-[11px] text-slate-400 pt-1">
                                Mostrando los últimos {movements.length} movimientos.
                            </p>
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
