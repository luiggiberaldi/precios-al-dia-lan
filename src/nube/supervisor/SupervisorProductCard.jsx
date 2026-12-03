import { useState } from 'react';
import { Package, PackagePlus, Pencil, Trash2, Check, X, Hash } from 'lucide-react';
import SmartImage from '../../components/SmartImage';
import ProductStateBadge from '../../components/Monitor/ProductStateBadge';
import { usd, bs } from './SupervisorPagination';

function toTitleCase(value) {
    const clean = String(value || 'Otros').trim();
    if (!clean) return 'Otros';
    return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export default function SupervisorProductCard({
    product,
    sedes = [],
    bcvRate = 0,
    canEdit = true,
    syncState = null,
    onOpenStockModal,
    onQuickStock,
    onEdit,
    onDelete,
}) {
    const [editingStock, setEditingStock] = useState(false);
    const [stockDraft, setStockDraft] = useState('');

    const st = Number(product.totalStock) || 0;
    const alert = Number(product.lowStockAlert ?? 5);
    const isNegative = st < 0;
    const isAgotado = st === 0;
    const isBajo = !isNegative && !isAgotado && st <= alert;

    const salePriceUsd = Number(product.priceUsd) || 0;
    const costUsd = Number(product.costUsd) || 0;
    const profitUsd = Math.max(0, salePriceUsd - costUsd);
    const profitPct = salePriceUsd > 0 && costUsd > 0 ? Math.round((profitUsd / salePriceUsd) * 100) : null;

    const stripeColor = isNegative
        ? 'bg-rose-600'
        : isAgotado
            ? 'bg-rose-500'
            : isBajo
                ? 'bg-amber-500'
                : 'bg-emerald-500';

    const statusLabel = isNegative
        ? 'Saldo negativo'
        : isAgotado
            ? 'Agotado'
            : isBajo
                ? 'Stock bajo'
                : 'Disponible';

    const statusBadgeClass = isNegative || isAgotado
        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-900/50'
        : isBajo
            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/50'
            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50';

    const commitQuickStock = () => {
        const parsed = Number(String(stockDraft).replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed < 0) return;
        setEditingStock(false);
        if (parsed === st) return;
        onQuickStock?.(product, parsed);
    };

    const startInlineEdit = () => {
        if (!canEdit || !onQuickStock) return;
        setStockDraft(String(st));
        setEditingStock(true);
    };

    return (
        <li
            data-testid={`supervisor-product-row-${product.id}`}
            className="relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 pl-4 pr-3.5 py-3.5 shadow-xs space-y-3"
        >
            {/* Borde lateral cromático estilo Bodega */}
            <div className={`w-1.5 sm:w-2 absolute left-0 top-0 bottom-0 ${stripeColor}`} aria-hidden="true" />

            <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                    <SmartImage
                        src={product.image}
                        product={{ image: product.image, image_path: product.raw?.image_path }}
                        alt=""
                        className="w-11 h-11 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                        fallbackIcon={
                            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0">
                                <Package size={18} />
                            </div>
                        }
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="font-black text-xs sm:text-sm text-slate-800 dark:text-white uppercase leading-snug break-words">
                                {product.name}
                            </h4>
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${statusBadgeClass}`}>
                                {statusLabel}
                            </span>
                            {syncState && <ProductStateBadge state={syncState} />}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 font-semibold flex-wrap">
                            {product.barcode && (
                                <span className="inline-flex items-center gap-1 font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md text-[10px] text-slate-600 dark:text-slate-300">
                                    <Hash size={10} /> {product.barcode}
                                </span>
                            )}
                            <span>{toTitleCase(product.category || 'otros')}</span>
                            {sedes.length > 1 && (
                                <span className="text-slate-400">
                                    · {sedes.map((s) => `${s.name}: ${product.stockBySedeId?.[s.id] ?? 0}`).join(' · ')}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Subpanel financiero estilo Bodega (Costo · Venta USD/Bs · Ganancia/Margen) */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 p-2.5 text-right tabular-nums">
                <div className="text-left min-w-0">
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Costo<span className="sr-only">: </span></span>
                    <span className="text-xs sm:text-sm font-black text-slate-600 dark:text-slate-300 block truncate">
                        {usd(costUsd)}
                    </span>
                </div>
                <div className="text-center min-w-0">
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Venta</span>
                    <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white block truncate">
                        {usd(salePriceUsd)}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 block truncate">
                        {bcvRate > 0 ? bs(salePriceUsd * bcvRate) : '—'}
                    </span>
                </div>
                <div className="text-right min-w-0">
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Ganancia</span>
                    <span className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 block truncate">
                        {usd(profitUsd)}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 block">
                        {profitPct !== null ? `${profitPct}%` : '—'}
                    </span>
                </div>
            </div>

            {/* Stock directo + Acciones */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {editingStock ? (
                    <div className="flex items-center gap-1.5" data-testid={`supervisor-quick-stock-editor-${product.id}`}>
                        <input
                            autoFocus
                            type="number"
                            min="0"
                            step="any"
                            value={stockDraft}
                            onChange={(e) => setStockDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitQuickStock();
                                }
                                if (e.key === 'Escape') setEditingStock(false);
                            }}
                            aria-label={`Nuevo stock de ${product.name}`}
                            className="w-20 rounded-xl border border-brand bg-white dark:bg-slate-950 px-2.5 py-1.5 text-center text-xs font-black tabular-nums text-slate-800 dark:text-white outline-none"
                        />
                        <button
                            type="button"
                            onClick={commitQuickStock}
                            aria-label="Confirmar stock"
                            data-testid={`supervisor-quick-stock-confirm-${product.id}`}
                            className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                            <Check size={14} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setEditingStock(false)}
                            aria-label="Cancelar"
                            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-pointer"
                        >
                            <X size={14} />
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        disabled={!canEdit || !onQuickStock}
                        onClick={startInlineEdit}
                        title={canEdit ? 'Toca para editar stock directo' : undefined}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-black tabular-nums ${
                            st <= 0
                                ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300'
                                : isBajo
                                    ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        } ${canEdit && onQuickStock ? 'cursor-pointer hover:ring-1 hover:ring-brand/40' : 'cursor-default'}`}
                    >
                        <span>Stock: {st}</span>
                        {product.unit && <span className="text-[10px] font-bold opacity-70">{product.unit}</span>}
                    </button>
                )}

                {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            data-testid={`supervisor-stock-${product.id}`}
                            onClick={() => onOpenStockModal?.(product)}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                            <PackagePlus size={14} />Stock
                        </button>
                        <button
                            type="button"
                            data-testid={`supervisor-edit-${product.id}`}
                            onClick={() => onEdit?.(product)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                            <Pencil size={14} />Editar
                        </button>
                        <button
                            type="button"
                            aria-label={`Eliminar ${product.name}`}
                            data-testid={`supervisor-delete-${product.id}`}
                            onClick={() => onDelete?.(product)}
                            className="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                            <Trash2 size={14} />
                        </button>
                    </div>
                )}
            </div>
        </li>
    );
}
