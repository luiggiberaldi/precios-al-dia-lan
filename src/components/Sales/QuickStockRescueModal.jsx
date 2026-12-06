import React, { useState, useEffect, useRef } from 'react';
import { PackagePlus, X, Loader2 } from 'lucide-react';
import { isGranelProduct } from '../../utils/granel';

/**
 * Rescate rápido de stock desde Caja (solo roles con PERMISSIONS.INVENTORY_ADJUST).
 * Cuando el dueño/encargado intenta agregar un producto con stock 0, puede
 * cargar existencias en 1 paso y pasarlo directo al carrito sin salir de Vender.
 */
export default function QuickStockRescueModal({
    product,
    isSaving = false,
    onConfirm,
    onClose,
}) {
    const [qty, setQty] = useState('1');
    const inputRef = useRef(null);

    useEffect(() => {
        if (!product) return;
        setQty('1');
        const t = setTimeout(() => {
            inputRef.current?.focus();
            inputRef.current?.select();
        }, 60);
        return () => clearTimeout(t);
    }, [product]);

    if (!product) return null;

    const isGranel = isGranelProduct(product);
    const parsedQty = parseFloat(String(qty).replace(',', '.')) || 0;
    const valid = parsedQty > 0;
    const quickAmounts = isGranel ? [1, 2, 5, 10] : [1, 5, 10, 24];

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!valid || isSaving) return;
        onConfirm(product, parsedQty);
    };

    return (
        <div
            className="fixed inset-0 z-[210] flex items-center justify-center bg-black/55 backdrop-blur-sm px-4"
            onClick={() => { if (!isSaving) onClose?.(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`Cargar stock rápido para ${product.name}`}
                data-testid="quick-stock-rescue-modal"
                className="relative bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-slate-200 dark:border-slate-800"
                onClick={(e) => e.stopPropagation()}
            >
                <button
                    type="button"
                    aria-label="Cerrar"
                    disabled={isSaving}
                    onClick={onClose}
                    className="absolute top-3.5 right-3.5 p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                    <X size={18} />
                </button>

                <div className="flex items-center gap-3 mb-4">
                    <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <PackagePlus size={22} />
                    </div>
                    <div className="min-w-0 pr-6">
                        <h3 className="text-base font-black text-slate-800 dark:text-white truncate">
                            {product.name}
                        </h3>
                        <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                            Sin stock disponible (actual: {parseFloat(product.stock) || 0})
                        </p>
                    </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                        <label htmlFor="quick-stock-rescue-input" className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 block">
                            {isGranel ? 'Sumar existencias (kg/L)' : 'Sumar unidades al inventario'}
                        </label>
                        <input
                            ref={inputRef}
                            id="quick-stock-rescue-input"
                            data-testid="quick-stock-rescue-input"
                            type="number"
                            step={isGranel ? 'any' : '1'}
                            min="0"
                            inputMode={isGranel ? 'decimal' : 'numeric'}
                            value={qty}
                            onChange={(e) => setQty(e.target.value)}
                            className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800 px-4 py-2.5 rounded-xl font-mono font-black text-lg text-slate-800 dark:text-white border-2 border-slate-200 dark:border-slate-700 focus:border-brand outline-none text-center tabular-nums"
                        />
                        <div className="flex gap-1.5 mt-2">
                            {quickAmounts.map((n) => (
                                <button
                                    key={n}
                                    type="button"
                                    onClick={() => setQty(String(n))}
                                    className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-brand/10 hover:text-brand text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                >
                                    +{n}
                                </button>
                            ))}
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={!valid || isSaving}
                        data-testid="quick-stock-rescue-submit"
                        className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-50 text-white text-sm font-black shadow-lg shadow-brand/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />}
                        <span>{isSaving ? 'Actualizando...' : 'Sumar y agregar al carrito'}</span>
                    </button>
                </form>
            </div>
        </div>
    );
}
