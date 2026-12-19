import React, { useState, useEffect, useRef, useMemo } from 'react';
import { PackagePlus, X, Loader2, Barcode, ShoppingCart, AlertTriangle } from 'lucide-react';
import { buildProductPayload } from '../../utils/productProcessor';
import { buildPresetPresentations } from '../../utils/presentations';
import { persistCatalogLocked } from '../../utils/catalogLock';
import { storageService } from '../../utils/storageService';
import { isLikelyBarcode, normalizeBarcode } from '../../utils/barcodeNormalizer';
import { findOtherProductWithCode } from '../../utils/barcodeAssign';
import { findSimilarNames } from '../../utils/similarName';
import { formatBs } from '../../utils/calculatorUtils';
import { showToast } from '../Toast';

/**
 * Modal express para crear un producto desde Caja (solo roles con PRODUCTS_EDIT)
 * y pasarlo directo al carrito en un solo paso.
 */
export default function QuickCreateProductModal({
    isOpen,
    initialQuery = '',
    products = [],
    setProducts,
    effectiveRate = 1,
    copEnabled = false,
    copPrimary = false,
    tasaCop = 0,
    onCreated,
    onClose,
    auditLog = null,
}) {
    const [name, setName] = useState('');
    const [barcode, setBarcode] = useState('');
    const [price, setPrice] = useState('');
    const [stock, setStock] = useState('1');
    const [isSaving, setIsSaving] = useState(false);
    const nameInputRef = useRef(null);

    const isCopPrimaryMode = Boolean(copEnabled && copPrimary && tasaCop > 0);
    const safeRate = effectiveRate > 0 ? effectiveRate : 1;

    useEffect(() => {
        if (!isOpen) return;
        const trimmed = String(initialQuery || '').trim();
        if (trimmed && isLikelyBarcode(trimmed)) {
            setName('');
            setBarcode(normalizeBarcode(trimmed));
        } else {
            setName(trimmed);
            setBarcode('');
        }
        setPrice('');
        setStock('1');
        setIsSaving(false);
        const t = setTimeout(() => nameInputRef.current?.focus(), 60);
        return () => clearTimeout(t);
    }, [isOpen, initialQuery]);

    useEffect(() => {
        if (!isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && !isSaving) {
                e.preventDefault();
                onClose?.();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, isSaving, onClose]);

    const similarMatches = useMemo(
        () => (isOpen ? findSimilarNames(products, name, { limit: 3 }) : []),
        [isOpen, products, name],
    );

    if (!isOpen) return null;

    const parsedPrice = parseFloat(String(price).replace(',', '.')) || 0;
    const parsedStock = parseFloat(String(stock).replace(',', '.')) || 0;
    const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';

    const priceUsdNum = isCopPrimaryMode
        ? (parsedPrice > 0 ? Number((parsedPrice / tasaCop).toFixed(4)) : 0)
        : parsedPrice;
    const priceBsNum = priceUsdNum > 0 ? Number((priceUsdNum * safeRate).toFixed(2)) : 0;
    const priceCopNum = isCopPrimaryMode
        ? parsedPrice
        : (copEnabled && tasaCop > 0 && priceUsdNum > 0 ? Math.round(priceUsdNum * tasaCop) : 0);

    const canSubmit = name.trim().length >= 2 && priceUsdNum > 0 && (allowNeg || parsedStock > 0);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isSaving) return;

        const cleanName = name.trim();
        if (cleanName.length < 2 || priceUsdNum <= 0) {
            showToast('Ingresa nombre y precio válidos', 'warning');
            return;
        }
        if (!allowNeg && parsedStock <= 0) {
            showToast('Ingresa al menos 1 unidad de stock para poder venderlo', 'warning');
            return;
        }

        const cleanCode = String(barcode || '').trim();
        if (cleanCode) {
            const owner = findOtherProductWithCode(products, cleanCode, null);
            if (owner) {
                showToast(`El código ${cleanCode} ya pertenece a «${owner.name}»`, 'warning');
                return;
            }
        }

        setIsSaving(true);
        try {
            const basePres = buildPresetPresentations('simple').map((lvl) => ({
                ...lvl,
                priceUsd: priceUsdNum,
                priceCop: priceCopNum > 0 ? priceCopNum : null,
                barcode: cleanCode || '',
            }));

            const productData = buildProductPayload({
                name: cleanName,
                barcode: cleanCode,
                priceUsd: String(priceUsdNum),
                priceBs: String(priceBsNum),
                pricingMode: 'tasa_dia',
                priceBsUsdRef: '',
                priceCop: priceCopNum > 0 ? String(priceCopNum) : '',
                costUsd: '',
                costBs: '',
                costFactor: '0',
                stock: String(Math.max(0, Math.round(parsedStock))),
                stockInLotes: '',
                packagingType: 'suelto',
                unitsPerPackage: '1',
                granelUnit: 'kg',
                sellByUnit: false,
                unitPriceUsd: '',
                unitPriceCop: '',
                category: 'otros',
                lowStockAlert: '5',
                ivaMode: '',
                lowStockAlertCanonical: true,
                packagingMode: 'simple',
                presentations: basePres,
                costSourceLevel: 'unit',
                stockByLevel: { unit: Math.max(0, Math.round(parsedStock)) },
                usePresentations: true,
            }, effectiveRate);

            const nowIso = new Date().toISOString();
            const newProduct = {
                id: crypto.randomUUID(),
                ...productData,
                createdAt: nowIso,
                updatedAt: nowIso,
            };

            const updatedProducts = [newProduct, ...products];
            const persistedProducts = await persistCatalogLocked({
                local: updatedProducts,
                base: products,
                storage: storageService,
            }).catch((err) => {
                console.error('[QuickCreateProductModal] Error guardando catálogo:', err);
                return updatedProducts;
            });

            setProducts(persistedProducts);
            auditLog?.('INVENTARIO', 'PRODUCTO_CREADO', `Producto rápido "${cleanName}" creado desde Caja - $${priceUsdNum}`);
            onCreated?.(newProduct);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[210] flex items-center justify-center bg-black/55 backdrop-blur-sm px-4"
            onClick={() => { if (!isSaving) onClose?.(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Crear producto rápido"
                data-testid="quick-create-product-modal"
                className="relative bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-800"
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
                    <div className="w-11 h-11 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                        <PackagePlus size={22} />
                    </div>
                    <div>
                        <h3 className="text-base font-black text-slate-800 dark:text-white">
                            Crear producto rápido
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Se guarda en inventario y se agrega al carrito al instante.
                        </p>
                    </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                        <label htmlFor="quick-create-name" className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 block">
                            Nombre del artículo
                        </label>
                        <input
                            ref={nameInputRef}
                            id="quick-create-name"
                            data-testid="quick-create-name"
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Ej: Harina PAN 1kg"
                            required
                            className="w-full min-h-[46px] bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 rounded-xl font-bold text-sm text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 focus:border-brand outline-none capitalize"
                        />
                        {similarMatches.length > 0 && (
                            <div className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                <div className="min-w-0">
                                    <p className="font-bold leading-snug">
                                        {similarMatches[0].exact ? 'Ya existe un producto con ese nombre:' : 'Productos parecidos en inventario:'}
                                    </p>
                                    <p className="text-[11px] font-medium truncate opacity-90">
                                        {similarMatches.map((m) => m.product.name).join(' · ')}
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {barcode && (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
                            <Barcode size={15} className="text-brand shrink-0" />
                            <span>Código: {barcode}</span>
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="quick-create-price" className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1 block">
                                {isCopPrimaryMode ? 'Precio (COP)' : 'Precio ($)'}
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-emerald-600">
                                    {isCopPrimaryMode ? 'COP' : '$'}
                                </span>
                                <input
                                    id="quick-create-price"
                                    data-testid="quick-create-price"
                                    type="number"
                                    step="any"
                                    min="0"
                                    inputMode="decimal"
                                    value={price}
                                    onChange={(e) => setPrice(e.target.value)}
                                    placeholder={isCopPrimaryMode ? '5000' : '0.00'}
                                    required
                                    className={`w-full min-h-[46px] bg-emerald-50/50 dark:bg-emerald-950/20 px-3 ${isCopPrimaryMode ? 'pl-11' : 'pl-7'} rounded-xl font-mono font-black text-base text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 focus:border-emerald-500 outline-none tabular-nums`}
                                />
                            </div>
                            {priceBsNum > 0 && (
                                <p className="text-[11px] font-mono font-bold text-brand mt-1 ml-0.5 tabular-nums">
                                    ≈ {formatBs(priceBsNum)} Bs
                                </p>
                            )}
                        </div>

                        <div>
                            <label htmlFor="quick-create-stock" className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 block">
                                Stock inicial
                            </label>
                            <input
                                id="quick-create-stock"
                                data-testid="quick-create-stock"
                                type="number"
                                step="1"
                                min="0"
                                inputMode="numeric"
                                value={stock}
                                onChange={(e) => setStock(e.target.value)}
                                placeholder="Ej: 10"
                                className="w-full min-h-[46px] bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 rounded-xl font-mono font-bold text-base text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 focus:border-brand outline-none text-center tabular-nums"
                            />
                            <div className="flex gap-1 mt-1.5">
                                {[1, 5, 10, 24].map((n) => (
                                    <button
                                        key={n}
                                        type="button"
                                        onClick={() => setStock(String(n))}
                                        className="flex-1 py-1 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-brand/10 hover:text-brand text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                    >
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={!canSubmit || isSaving}
                        data-testid="quick-create-submit"
                        className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-50 text-white text-sm font-black shadow-lg shadow-brand/20 transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
                    >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}
                        <span>{isSaving ? 'Creando...' : 'Crear y agregar al carrito'}</span>
                    </button>
                </form>
            </div>
        </div>
    );
}
