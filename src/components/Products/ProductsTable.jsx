import React, { useState, useRef, useEffect } from 'react';
import {
    Tag,
    Minus,
    Plus,
    Pencil,
    Trash2,
    Printer,
    AlertTriangle,
    Clock,
    Check,
    X,
    ArrowUp,
    ArrowDown,
    ArrowUpDown,
} from 'lucide-react';
import SmartImage from '../SmartImage';
import { showToast } from '../Toast';
import { formatUsd, formatBs, formatCop, getCop, getUsd } from '../../utils/calculatorUtils';
import {
    isGranelProduct,
    granelStockUnitLabel,
    parseStockInput,
    formatStockDisplay,
    adjustStockValue,
} from '../../utils/granel';
import { marginOverPricePercent } from '../../utils/productCostFactor';
import { round0 } from '../../utils/dinero.js';
import { getInventoryStockStatus, computeDaysRemaining } from '../../utils/inventoryStockStatus';
import { CATEGORY_COLORS } from '../../config/categories';

function SortHeaderButton({ label, field, sortField, sortDir, onSortColumn, align = 'left' }) {
    const isActive = sortField === field;
    const alignClass = align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';
    return (
        <button
            type="button"
            onClick={() => onSortColumn?.(field)}
            className={`inline-flex items-center gap-1 hover:text-brand transition-colors cursor-pointer ${alignClass} ${
                isActive ? 'text-brand' : ''
            }`}
        >
            <span>{label}</span>
            {isActive ? (
                sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
            ) : (
                <ArrowUpDown size={11} className="opacity-50" />
            )}
        </button>
    );
}

function ProductsTableRow({
    product: p,
    categories,
    effectiveRate,
    copEnabled,
    copPrimary,
    tasaCop,
    daysRemaining,
    isSelected,
    onToggleSelect,
    onAdjustStock,
    onSetDirectStock,
    onPrint,
    onEdit,
    onDelete,
    readOnly,
    canViewCost,
    canViewStock = true,
}) {
    const isGranel = isGranelProduct(p);
    const unitShort = isGranel ? granelStockUnitLabel(p) : 'uds';
    const [isEditingStock, setIsEditingStock] = useState(false);
    const [stockDraft, setStockDraft] = useState('');
    const [pendingDelta, setPendingDelta] = useState(0);
    const [confirming, setConfirming] = useState(false);
    const [confirmingTarget, setConfirmingTarget] = useState(null);
    const currentStock = Number(p.stock ?? 0) || 0;
    const displayedStock = confirming && confirmingTarget !== null ? confirmingTarget : currentStock;

    const pendingRef = useRef(0);
    pendingRef.current = pendingDelta;
    useEffect(() => () => {
        if (pendingRef.current) {
            showToast(`Se descartó el cambio de stock sin confirmar de ${p.name || 'un producto'}`, 'warning');
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const tapStock = (step) => {
        setPendingDelta((prev) => {
            const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
            const next = adjustStockValue(prev, step, isGranel);
            if (!allowNeg && adjustStockValue(currentStock, next, isGranel) < 0) return prev;
            return next;
        });
    };

    const confirmPending = async () => {
        if (!pendingDelta || confirming) return;
        const delta = pendingDelta;
        setConfirmingTarget(adjustStockValue(currentStock, delta, isGranel));
        setConfirming(true);
        try {
            await onAdjustStock?.(p.id, delta);
            setPendingDelta(0);
        } finally {
            setConfirmingTarget(null);
            setConfirming(false);
        }
    };

    const commitStockEdit = () => {
        setIsEditingStock(false);
        const parsed = parseStockInput(stockDraft, isGranel);
        if (parsed !== null && parsed >= 0) {
            const delta = adjustStockValue(parsed, -currentStock, isGranel);
            if (delta !== 0) {
                setPendingDelta(delta);
            } else {
                setPendingDelta(0);
            }
        } else if (stockDraft.trim() !== '') {
            showToast('Valor de stock inválido', 'error');
        }
        setStockDraft('');
    };

    const effectiveUsd = getUsd(p, tasaCop);
    const valBs = effectiveUsd * effectiveRate;
    const valCop = getCop(p, tasaCop);
    const effectiveCostUsd = p.costUsd || (p.costBs && effectiveRate > 0 ? p.costBs / effectiveRate : 0);
    const margin = marginOverPricePercent(effectiveUsd, effectiveCostUsd);
    const stockStatus = getInventoryStockStatus(p, daysRemaining);
    const catInfo = categories.find((c) => c.id === p.category);

    const stockTextClass =
        stockStatus === 'negative'
            ? 'text-red-600 dark:text-red-400'
            : stockStatus === 'out'
                ? 'text-rose-600 dark:text-rose-400'
                : stockStatus === 'low'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-100';

    return (
        <tr
            className={`border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 transition-colors ${
                isSelected
                    ? 'bg-brand/5 dark:bg-brand/10'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
            }`}
        >
            {/* Selección */}
            <td className="pl-3 pr-2 py-2 w-9 align-middle">
                <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={onToggleSelect}
                    aria-label={`Seleccionar ${p.name}`}
                    className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer"
                />
            </td>

            {/* Producto */}
            <td className="px-2 py-2 align-middle min-w-[200px]">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shrink-0 flex items-center justify-center">
                        <SmartImage
                            src={p.image}
                            product={p}
                            alt={p.name}
                            className="w-full h-full object-contain p-0.5 bg-white"
                            fallbackIcon={<Tag size={15} className="text-slate-300 dark:text-slate-600" />}
                        />
                    </div>
                    <div className="min-w-0 flex-1">
                        {!readOnly && onEdit ? (
                            <button
                                type="button"
                                onClick={() => onEdit(p)}
                                className="text-left text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 hover:text-brand transition-colors line-clamp-1 cursor-pointer"
                                title={`Editar ${p.name}`}
                            >
                                {p.name}
                            </button>
                        ) : (
                            <p className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 line-clamp-1">
                                {p.name}
                            </p>
                        )}
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            {catInfo && catInfo.id !== 'otros' && catInfo.id !== 'todos' && (
                                <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${CATEGORY_COLORS[catInfo.color] || 'bg-slate-100 text-slate-600'}`}>
                                    {catInfo.label}
                                </span>
                            )}
                            {p.barcode && (
                                <span className="text-[11px] font-mono font-medium text-slate-600 dark:text-slate-400">
                                    {p.barcode}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </td>

            {/* Estado */}
            {canViewStock && (
            <td className="px-2 py-2 align-middle whitespace-nowrap">
                <div className="flex items-center gap-1 flex-wrap">
                    {stockStatus === 'negative' && (
                        <span className="inline-flex items-center gap-1 bg-red-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md">
                            <AlertTriangle size={10} /> Negativo
                        </span>
                    )}
                    {stockStatus === 'out' && (
                        <span className="inline-flex items-center gap-1 bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md">
                            <AlertTriangle size={10} /> Agotado
                        </span>
                    )}
                    {stockStatus === 'low' && (
                        <span className="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md">
                            <AlertTriangle size={10} /> Bajo
                        </span>
                    )}
                    {daysRemaining !== null && daysRemaining !== undefined && (
                        <span
                            title={`Proyección estimada según ventas de los últimos 30 días: quedan aprox. ${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'} de existencia`}
                            className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md cursor-help ${
                                daysRemaining <= 3
                                    ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                                    : daysRemaining <= 7
                                        ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                                        : 'bg-brand-light dark:bg-surface-800/40 text-brand-dark dark:text-brand'
                            }`}
                        >
                            <Clock size={10} /> {daysRemaining > 90 ? 'Dura +90 días (est.)' : `Dura ~${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'} (est.)`}
                        </span>
                    )}
                    {stockStatus === 'ok' && (daysRemaining === null || daysRemaining === undefined) && (
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">OK</span>
                    )}
                </div>
            </td>
            )}

            {/* Precio */}
            <td className="px-2 py-2 align-middle text-right whitespace-nowrap">
                {copEnabled && tasaCop > 0 && copPrimary ? (
                    <>
                        <p className="text-xs sm:text-sm font-black text-amber-600 dark:text-amber-400 leading-tight">
                            {formatCop(valCop)} <span className="text-[10px] font-bold opacity-70">COP</span>
                        </p>
                        <p className="text-[10px] font-semibold text-slate-400">
                            ${formatUsd(effectiveUsd)} · {formatBs(valBs)} Bs
                        </p>
                    </>
                ) : (
                    <>
                        <p className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 leading-tight">
                            ${formatUsd(effectiveUsd)}
                        </p>
                        <p className="text-[10px] font-semibold text-slate-400">
                            {formatBs(valBs)} Bs
                        </p>
                    </>
                )}
            </td>

            {/* Costo / Margen */}
            {canViewCost && (
                <td className="px-2 py-2 align-middle text-right whitespace-nowrap">
                    <div className="flex flex-col items-end gap-0.5">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            {effectiveCostUsd > 0 ? `$${formatUsd(effectiveCostUsd)}` : '—'}
                        </span>
                        {margin !== null && (
                            <span
                                className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                                    margin >= 0
                                        ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400'
                                        : 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400'
                                }`}
                            >
                                {margin >= 0 ? '+' : ''}{round0(margin)}%
                            </span>
                        )}
                    </div>
                </td>
            )}

            {/* Stock inline */}
            {canViewStock && (
            <td className="px-2 py-2 align-middle whitespace-nowrap">
                <div className="flex items-center justify-center gap-1">
                    {!readOnly && (
                        <button
                            type="button"
                            onClick={() => tapStock(-1)}
                            disabled={confirming}
                            aria-label={`Restar 1 a ${p.name}`}
                            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-600 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        >
                            <Minus size={15} strokeWidth={2.5} />
                        </button>
                    )}

                    <div className="min-w-[56px] text-center">
                        {!readOnly && isEditingStock ? (
                            <input
                                type="number"
                                autoFocus
                                step={isGranel ? 'any' : '1'}
                                inputMode={isGranel ? 'decimal' : 'numeric'}
                                value={stockDraft}
                                placeholder={String(p.stock ?? 0)}
                                onChange={(e) => setStockDraft(e.target.value)}
                                onBlur={commitStockEdit}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
                                    if (e.key === 'Escape') { setStockDraft(''); setIsEditingStock(false); }
                                }}
                                className="w-16 h-7 text-xs font-black text-center bg-white dark:bg-slate-800 border border-brand rounded-lg outline-none text-slate-800 dark:text-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                        ) : (
                            <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => { setStockDraft(''); setIsEditingStock(true); }}
                                title="Toca para editar el stock"
                                className={`text-sm font-black leading-none ${stockTextClass} ${readOnly ? '' : 'cursor-text hover:text-brand'}`}
                            >
                                {formatStockDisplay(displayedStock, isGranel)}
                                <span className="ml-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">{unitShort}</span>
                            </button>
                        )}
                    </div>

                    {!readOnly && (
                        <button
                            type="button"
                            onClick={() => tapStock(1)}
                            disabled={confirming}
                            aria-label={`Sumar 1 a ${p.name}`}
                            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 hover:text-emerald-600 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        >
                            <Plus size={15} strokeWidth={2.5} />
                        </button>
                    )}

                    {!readOnly && pendingDelta !== 0 && !confirming && (
                        <div className="inline-flex items-center gap-1 ml-1 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded-lg px-1.5 py-0.5">
                            <span className="text-[10px] font-black text-amber-700 dark:text-amber-300">
                                {pendingDelta > 0 ? '+' : ''}{formatStockDisplay(pendingDelta, isGranel)}
                            </span>
                            <button
                                type="button"
                                onClick={confirmPending}
                                disabled={confirming}
                                title="Confirmar ajuste de stock"
                                aria-label={`Confirmar ajuste de stock de ${p.name}`}
                                className="w-6 h-6 rounded bg-brand text-white flex items-center justify-center cursor-pointer"
                            >
                                <Check size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setPendingDelta(0)}
                                disabled={confirming}
                                title="Cancelar ajuste"
                                aria-label={`Cancelar ajuste de stock de ${p.name}`}
                                className="w-6 h-6 rounded bg-white dark:bg-slate-700 text-slate-500 flex items-center justify-center cursor-pointer"
                            >
                                <X size={12} />
                            </button>
                        </div>
                    )}
                </div>
            </td>
            )}

            {/* Acciones */}
            <td className="pl-3 pr-3 py-2 align-middle text-right whitespace-nowrap border-l border-slate-100 dark:border-slate-800/80">
                <div className="inline-flex items-center justify-end gap-1.5">
                    <button
                        type="button"
                        onClick={() => onPrint?.(p)}
                        title="Imprimir etiqueta"
                        aria-label={`Imprimir etiqueta de ${p.name}`}
                        className="min-w-[38px] min-h-[38px] px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-brand hover:bg-brand/10 transition-colors cursor-pointer"
                    >
                        <Printer size={15} />
                    </button>
                    {!readOnly && onEdit && (
                        <button
                            type="button"
                            onClick={() => onEdit(p)}
                            title="Editar producto"
                            aria-label={`Editar ${p.name}`}
                            className="min-w-[38px] min-h-[38px] px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer"
                        >
                            <Pencil size={15} />
                        </button>
                    )}
                    {!readOnly && onDelete && (
                        <div className="ml-2 pl-2 border-l border-slate-200 dark:border-slate-700">
                            <button
                                type="button"
                                onClick={() => onDelete(p.id)}
                                title="Eliminar producto del catálogo"
                                aria-label={`Eliminar ${p.name}`}
                                className="min-w-[38px] min-h-[38px] px-2 rounded-lg inline-flex items-center justify-center text-rose-600/85 dark:text-rose-400/90 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                            >
                                <Trash2 size={15} />
                            </button>
                        </div>
                    )}
                </div>
            </td>
        </tr>
    );
}

export default function ProductsTable({
    products,
    categories = [],
    effectiveRate = 0,
    copEnabled = false,
    copPrimary = false,
    tasaCop = 0,
    salesVelocityMap = null,
    selectedIds = new Set(),
    onToggleSelect,
    onToggleSelectPage,
    onAdjustStock,
    onSetDirectStock,
    onPrint,
    onEdit,
    onDelete,
    readOnly = false,
    canViewCost = true,
    canViewStock = true,
    sortField = null,
    sortDir = 'asc',
    onSortColumn,
}) {
    const allPageSelected = products.length > 0 && products.every((p) => selectedIds.has(p.id));

    return (
        <div
            data-testid="inventory-table-view"
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-x-auto"
        >
            <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-800/95 backdrop-blur-xs border-b border-slate-200/80 dark:border-slate-700 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <tr>
                        <th className="pl-3 pr-2 py-2.5 w-9">
                            <input
                                type="checkbox"
                                checked={allPageSelected}
                                onChange={() => onToggleSelectPage?.(products, allPageSelected)}
                                aria-label="Seleccionar página actual"
                                className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer"
                            />
                        </th>
                        <th className="px-2 py-2.5">
                            <SortHeaderButton label="Producto" field="name" sortField={sortField} sortDir={sortDir} onSortColumn={onSortColumn} />
                        </th>
                        {canViewStock && <th className="px-2 py-2.5">Estado</th>}
                        <th className="px-2 py-2.5 text-right">
                            <SortHeaderButton label="Precio" field="price" sortField={sortField} sortDir={sortDir} onSortColumn={onSortColumn} align="right" />
                        </th>
                        {canViewCost && (
                            <th className="px-2 py-2.5 text-right">
                                <SortHeaderButton label="Costo / Margen" field="margin" sortField={sortField} sortDir={sortDir} onSortColumn={onSortColumn} align="right" />
                            </th>
                        )}
                        {canViewStock && (
                            <th className="px-2 py-2.5 text-center">
                                <SortHeaderButton label="Existencia" field="stock" sortField={sortField} sortDir={sortDir} onSortColumn={onSortColumn} align="center" />
                            </th>
                        )}
                        <th className="pl-2 pr-3 py-2.5 text-right">Acciones</th>
                    </tr>
                </thead>
                <tbody>
                    {products.map((p) => (
                        <ProductsTableRow
                            key={p.id}
                            product={p}
                            categories={categories}
                            effectiveRate={effectiveRate}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            tasaCop={tasaCop}
                            daysRemaining={computeDaysRemaining(p, salesVelocityMap)}
                            isSelected={selectedIds.has(p.id)}
                            onToggleSelect={() => onToggleSelect?.(p.id)}
                            onAdjustStock={onAdjustStock}
                            onSetDirectStock={onSetDirectStock}
                            onPrint={onPrint}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            readOnly={readOnly}
                            canViewCost={canViewCost}
                            canViewStock={canViewStock}
                        />
                    ))}
                </tbody>
            </table>
        </div>
    );
}
