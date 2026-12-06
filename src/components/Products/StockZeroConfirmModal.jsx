import React, { useState, useEffect, useRef } from 'react';
import { PackagePlus, AlertTriangle, Loader2 } from 'lucide-react';

/**
 * Confirmación suave al crear un producto nuevo con stock 0 (cuando la tienda
 * no permite vender en negativo). Permite ingresar el stock inicial ahí mismo
 * en 1 paso o guardar conscientemente en 0.
 */
export default function StockZeroConfirmModal({
    isOpen,
    productName = '',
    isGranel = false,
    isSaving = false,
    onConfirmWithStock,
    onConfirmZero,
    onCancel,
}) {
    const [qty, setQty] = useState('');
    const inputRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;
        setQty('');
        const t = setTimeout(() => inputRef.current?.focus(), 60);
        return () => clearTimeout(t);
    }, [isOpen]);

    if (!isOpen) return null;

    const parsedQty = parseFloat(String(qty).replace(',', '.')) || 0;
    const hasPositiveQty = parsedQty > 0;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (isSaving) return;
        if (hasPositiveQty) {
            onConfirmWithStock(parsedQty);
        }
    };

    const quickAmounts = isGranel ? [1, 2, 5, 10] : [1, 5, 10, 24];

    return (
        <div
            className="fixed inset-0 z-[210] flex items-center justify-center bg-black/50 backdrop-blur-sm px-4"
            onClick={() => { if (!isSaving) onCancel?.(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Producto con stock en cero"
                data-testid="stock-zero-confirm-modal"
                className="bg-surface dark:bg-surface-900 rounded-2xl p-6 max-w-sm w-full shadow-tone-lg border border-surface-200 dark:border-surface-800"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex flex-col items-center text-center space-y-3">
                    <div className="w-13 h-13 bg-amber-50 dark:bg-amber-900/25 rounded-2xl flex items-center justify-center">
                        <AlertTriangle size={26} className="text-amber-500" aria-hidden="true" />
                    </div>
                    <div>
                        <h4 className="text-base font-black text-surface-800 dark:text-white">
                            Sin stock inicial
                        </h4>
                        <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 leading-relaxed">
                            <strong className="text-surface-700 dark:text-surface-200">{productName || 'Este producto'}</strong> se guardará con stock <strong>0</strong> y no podrá venderse en Caja hasta cargarle existencias.
                        </p>
                    </div>

                    <form onSubmit={handleSubmit} className="w-full space-y-3 pt-1">
                        <div className="text-left">
                            <label htmlFor="stock-zero-quick-input" className="text-[11px] font-bold uppercase tracking-wide text-surface-500 dark:text-surface-400 ml-1 mb-1 block">
                                {isGranel ? '¿Cuántos kg/L tienes disponibles?' : '¿Cuántas unidades tienes disponibles?'}
                            </label>
                            <input
                                ref={inputRef}
                                id="stock-zero-quick-input"
                                data-testid="stock-zero-quick-input"
                                type="number"
                                step={isGranel ? 'any' : '1'}
                                min="0"
                                inputMode={isGranel ? 'decimal' : 'numeric'}
                                value={qty}
                                onChange={(e) => setQty(e.target.value)}
                                placeholder={isGranel ? 'Ej: 5' : 'Ej: 10'}
                                className="w-full min-h-[46px] bg-surface-50 dark:bg-surface-800 px-3.5 py-2.5 rounded-xl font-mono font-bold text-base text-surface-800 dark:text-white border-2 border-surface-200 dark:border-surface-700 focus:border-brand outline-none text-center tabular-nums"
                            />
                            <div className="flex gap-1.5 mt-2">
                                {quickAmounts.map((n) => (
                                    <button
                                        key={n}
                                        type="button"
                                        onClick={() => setQty(String(n))}
                                        className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-surface-100 dark:bg-surface-800 hover:bg-brand/10 hover:text-brand text-surface-600 dark:text-surface-300 transition-colors cursor-pointer"
                                    >
                                        +{n}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={!hasPositiveQty || isSaving}
                            data-testid="stock-zero-apply-btn"
                            className="w-full min-h-[46px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-45 text-white text-sm font-black shadow-md shadow-brand/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                        >
                            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />}
                            <span>{isSaving ? 'Guardando...' : 'Poner stock y guardar'}</span>
                        </button>

                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={isSaving}
                                onClick={onCancel}
                                className="flex-1 min-h-[42px] rounded-xl border border-surface-200 dark:border-surface-700 text-xs font-bold text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors cursor-pointer"
                            >
                                Volver
                            </button>
                            <button
                                type="button"
                                disabled={isSaving}
                                data-testid="stock-zero-keep-btn"
                                onClick={() => onConfirmZero?.()}
                                className="flex-1 min-h-[42px] rounded-xl bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-xs font-bold text-surface-700 dark:text-surface-200 transition-colors cursor-pointer"
                            >
                                Guardar en 0
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
}
