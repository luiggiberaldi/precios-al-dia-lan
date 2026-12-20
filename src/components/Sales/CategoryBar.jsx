import { useState, useEffect, useRef, useMemo } from 'react';
import { Package, Calculator, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Clock, HelpCircle, Trash2, X, DollarSign, Grid, EyeOff, Eye, Star } from 'lucide-react';
import { BODEGA_CATEGORIES, CATEGORY_COLORS } from '../../config/categories';
import { formatCop, formatBs, formatUsd, getCop, getUsd } from '../../utils/calculatorUtils';
import { productMatchesSearch } from '../../utils/searchMatch';
import SmartImage from '../SmartImage';
import { formatStockDisplay, granelStockUnitLabel, isGranelProduct, isLowStockProduct } from '../../utils/granel';
import { showToast } from '../Toast';
import { productInitials } from '../../utils/productInitials';
import { bumpHot, sortByHot, sortProductsBySalesAndName, topHotProducts, topSellingProducts } from '../../utils/hotProducts';
import { getSellablePresentations, resolveProductPresentations } from '../../utils/presentations';
import { storageService } from '../../utils/storageService';

const PAGE_SIZE = 30;

export default function CategoryBar({
    selectedCategory,
    setSelectedCategory,
    filteredByCategory,
    addToCart,
    triggerHaptic,
    searchTerm = '',
    deferredSearchTerm = '',
    posSearchViewMode = 'hybrid',
    onOpenCustomAmount,
    products = [],
    copEnabled,
    copPrimary,
    tasaCop,
    effectiveRate,
    categories = [],
    salesVelocityMap = null,
    // Nuevos props:
    onClearCart,
    onHoldCart,
    pendingCartsCount,
    onRestoreHold,
    pendingCarts = [],
    onOpenHelp,
    onOpenHolds,
    cart = [],
    allowCashAdvance = false,
    onOpenCashAdvance,
    canViewStock = true,
    // Supervisor › Vender reutiliza esta barra sin atajos de teclado ni las
    // acciones que solo existen en la caja (se ocultan si falta su handler).
    showShortcuts = true,
}) {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const categoryScrollRef = useRef(null);
    const [showNoteInput, setShowNoteInput] = useState(false);
    const [holdNote, setHoldNote] = useState('');
    const [hideOutOfStock, setHideOutOfStock] = useState(() => {
        try { return localStorage.getItem('pos_hide_out_of_stock') === 'true'; } catch { return false; }
    });
    const [showHotOnly, setShowHotOnly] = useState(false);

    const toggleHideOutOfStock = () => {
        triggerHaptic && triggerHaptic();
        setHideOutOfStock((prev) => {
            const next = !prev;
            storageService.setItem('pos_hide_out_of_stock', String(next));
            return next;
        });
    };

    // PC / Desktop optimization states
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);

    const checkScrollState = () => {
        const el = categoryScrollRef.current;
        if (!el) return;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };

    const handleConfirmHold = () => {
        if (onHoldCart) {
            onHoldCart(holdNote);
        }
        setHoldNote('');
        setShowNoteInput(false);
    };

    // Reset pagination when category, search term or view mode changes
    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [selectedCategory, deferredSearchTerm, posSearchViewMode]);

    // Wheel → scroll horizontal sin advertencia de evento pasivo + scroll checks
    useEffect(() => {
        const el = categoryScrollRef.current;
        if (!el) return;

        checkScrollState();
        const handler = (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                checkScrollState();
            }
        };
        el.addEventListener('wheel', handler, { passive: false });
        el.addEventListener('scroll', checkScrollState);
        window.addEventListener('resize', checkScrollState);

        return () => {
            el.removeEventListener('wheel', handler);
            el.removeEventListener('scroll', checkScrollState);
            window.removeEventListener('resize', checkScrollState);
        };
    }, []);

    const scrollByAmount = (amount) => {
        if (categoryScrollRef.current) {
            categoryScrollRef.current.scrollBy({ left: amount, behavior: 'smooth' });
            setTimeout(checkScrollState, 250);
        }
    };

    // ── Búsqueda unificada grid/desplegable ──
    // El grid usa EXACTAMENTE el mismo motor de matching (matchesSearch) que el
    // desplegable del SearchBar: ignora tildes/mayúsculas y cada palabra de la
    // consulta debe aparecer en nombre, código de barras o id.
    const activeSearchTerm = (searchTerm.trim() === '' ? '' : (deferredSearchTerm || searchTerm)).trim();
    const hasSearchTerm = activeSearchTerm.length > 0;
    // En modo lista el grid se oculta mientras se busca (solo desplegable);
    // en híbrido/galería el grid permanece visible y se filtra en vivo.
    const showGrid = posSearchViewMode !== 'list' || !hasSearchTerm;

    const allowNegativeStock = localStorage.getItem('allow_negative_stock') === 'true';
    const hotProductsList = useMemo(
        () => (salesVelocityMap
            ? topSellingProducts(products, 20, { velocityMap: salesVelocityMap })
            : topHotProducts(products, 20)),
        [products, salesVelocityMap],
    );
    const outOfStockCount = useMemo(
        () => filteredByCategory.filter(p => (p.stock ?? 0) <= 0).length,
        [filteredByCategory]
    );

    const searchFilteredProducts = useMemo(() => {
        const partitionByStock = (list) => {
            if (allowNegativeStock) return list;
            const inStock = [];
            const outOfStock = [];
            for (const item of list) {
                if ((item.stock ?? 0) > 0) inStock.push(item);
                else outOfStock.push(item);
            }
            return [...inStock, ...outOfStock];
        };

        if (hasSearchTerm) {
            const matched = filteredByCategory.filter(p => productMatchesSearch(p, activeSearchTerm));
            return partitionByStock(matched);
        }

        // Sin búsqueda: pestaña "Más vendidos" o categoría ordenada por ventas reales + A–Z,
        // siempre empujando agotados al final (u ocultándolos si el toggle está activo).
        const baseList = showHotOnly && hotProductsList.length > 0
            ? hotProductsList
            : (salesVelocityMap
                ? sortProductsBySalesAndName(filteredByCategory, { velocityMap: salesVelocityMap })
                : sortByHot(filteredByCategory));

        if (hideOutOfStock && !allowNegativeStock) {
            return baseList.filter(p => (p.stock ?? 0) > 0);
        }
        return partitionByStock(baseList);
    }, [filteredByCategory, activeSearchTerm, hasSearchTerm, showHotOnly, hotProductsList, hideOutOfStock, allowNegativeStock, salesVelocityMap]);

    // Un producto sin precio no se vende: se avisa en vez de cobrar $0.00.
    const hasNoPrice = (p) => (
        !(Number(getUsd(p, tasaCop)) > 0)
        && !(p.sellByUnit && Number(p.unitPriceUsd) > 0)
        && !(getSellablePresentations(p).some(l => Number(l.priceUsd) > 0 || Number(l.priceCop) > 0))
    );
    const handleAdd = (p, ...rest) => {
        if (hasNoPrice(p)) {
            showToast(`«${p.name}» no tiene precio. Asígnalo en Inventario antes de venderlo.`, 'warning');
            return;
        }
        bumpHot(p.id);
        addToCart(p, ...rest);
    };

    const visibleProducts = searchFilteredProducts.slice(0, visibleCount);
    const hasMore = searchFilteredProducts.length > visibleCount;

    // Fallback to static config if no categories passed from context
    const categoryList = categories && categories.length > 0 ? categories : BODEGA_CATEGORIES;

    // Filter categories that have at least one product (O(P + C) memoizado — CASO-020)
    const activeCategories = useMemo(() => {
        const used = new Set();
        for (const p of products) {
            if (p?.category) used.add(p.category);
        }
        return categoryList.filter(cat => cat.id === 'todos' || used.has(cat.id));
    }, [categoryList, products]);
    // Con una sola categoría real, «Todos» y esa categoría muestran lo mismo: se ocultan los chips.
    const showCategoryChips = useMemo(
        () => activeCategories.filter(c => c.id !== 'todos').length > 1,
        [activeCategories],
    );

    return (
        <div className={`relative ${showGrid ? 'lg:flex-1 lg:overflow-hidden lg:flex lg:flex-col lg:min-h-0' : ''}`}>
            
            {/* Category Chips Container (Optimized for PC: Smooth scroll buttons & optional multiline wrap) */}
            {/* Una sola fila que se acomoda sola: botones + categorías a la izquierda y las acciones
                (ayuda, en espera, estacionar, vaciar) al lado si caben; si no, bajan a la línea siguiente. */}
            <div className="shrink-0 mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <div className="relative flex-1 basis-[16rem] min-w-0 flex items-center gap-1">
                
                {/* Scroll Left Button (PC Only) */}
                {canScrollLeft && !isExpanded && (
                    <button
                        onClick={() => { triggerHaptic && triggerHaptic(); scrollByAmount(-260); }}
                        className="hidden md:flex shrink-0 items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md text-slate-600 dark:text-slate-300 hover:text-brand hover:border-brand transition-all active:scale-95 z-10"
                        title="Desplazar a la izquierda"
                    >
                        <ChevronLeft size={16} />
                    </button>
                )}

                <div
                    ref={categoryScrollRef}
                    className={`flex-1 flex gap-1 ${
                        isExpanded
                            ? 'flex-wrap py-1.5 px-0.5 max-h-48 overflow-y-auto'
                            : 'overflow-x-auto py-1.5 px-0.5 scrollbar-hide flex-nowrap'
                    }`}
                >
                    {/* Monto Libre Button */}
                    {onOpenCustomAmount && (
                        <button
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenCustomAmount(); }}
                            className="shrink-0 flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-black transition-all active:scale-95 bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand border border-surface-300 dark:border-surface-700 hover:bg-brand-light shadow-sm"
                        >
                            <Calculator size={14} />
                            Monto Libre
                        </button>
                    )}

                    {/* Avance Efectivo Button (en PC vive dentro del menú Acciones para evitar redundancia) */}
                    {allowCashAdvance && (
                        <button
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenCashAdvance && onOpenCashAdvance(); }}
                            className="lg:hidden shrink-0 flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-black transition-all active:scale-95 bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40 hover:bg-amber-100/50 shadow-sm"
                        >
                            <DollarSign size={14} />
                            Avance Efectivo
                        </button>
                    )}

                    {/* Divider */}
                    {(showCategoryChips || hotProductsList.length > 0) && (onOpenCustomAmount || allowCashAdvance) && (
                        <div className="w-px h-6 bg-slate-200 dark:bg-slate-700 my-auto mx-0.5 rounded-full shrink-0" />
                    )}

                    {/* Pestaña rápida: Más vendidos (cuando existen ventas previas) */}
                    {hotProductsList.length > 0 && (
                        <button
                            type="button"
                            data-testid="pos-hot-tab"
                            onClick={() => {
                                triggerHaptic && triggerHaptic();
                                setShowHotOnly((v) => !v);
                                if (!showHotOnly) setSelectedCategory('todos');
                            }}
                            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-bold transition-all active:scale-95 border ${
                                showHotOnly
                                    ? 'bg-amber-500 text-white border-transparent shadow-sm'
                                    : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/50 hover:border-amber-400'
                            }`}
                        >
                            <Star size={13} className={showHotOnly ? 'fill-white' : 'fill-amber-400 text-amber-500'} />
                            Más vendidos
                            <span className={`text-[10px] ${showHotOnly ? 'opacity-90' : 'text-amber-500/80'}`}>
                                · {hotProductsList.length}
                            </span>
                        </button>
                    )}

                    {/* Show categories with products */}
                    {showCategoryChips && activeCategories.map(cat => {
                        const isActive = !showHotOnly && selectedCategory === cat.id;
                        const count = products.filter(p => cat.id === 'todos' ? true : p.category === cat.id).length;
                        const catColorClass = CATEGORY_COLORS[cat.color] || 'bg-emerald-500 text-white';

                        return (
                            <button
                                key={cat.id}
                                onClick={() => {
                                    triggerHaptic && triggerHaptic();
                                    setShowHotOnly(false);
                                    setSelectedCategory(isActive && cat.id !== 'todos' ? 'todos' : cat.id);
                                }}
                                className={`shrink-0 flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-bold transition-all active:scale-95 border ${
                                    isActive
                                        ? `${catColorClass} shadow-sm border-transparent`
                                        : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-brand hover:text-brand'
                                }`}
                            >
                                {cat.label}
                                <span className={`text-[10px] ${isActive ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'}`}>
                                    · {count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Scroll Right Button (PC Only) + Gradiente de desbordamiento */}
                {canScrollRight && !isExpanded && (
                    <>
                        <div className="pointer-events-none absolute right-9 md:right-[6.75rem] top-0 bottom-0 w-7 bg-gradient-to-l from-white dark:from-slate-950 to-transparent z-[5]" />
                        <button
                            onClick={() => { triggerHaptic && triggerHaptic(); scrollByAmount(260); }}
                            className="hidden md:flex shrink-0 items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md text-slate-600 dark:text-slate-300 hover:text-brand hover:border-brand transition-all active:scale-95 z-10"
                            title="Desplazar categorías a la derecha"
                        >
                            <ChevronRight size={16} />
                        </button>
                    </>
                )}

                {/* PC Expand / Wrap Toggle Button */}
                {showCategoryChips && activeCategories.length > 5 && (
                    <button
                        onClick={() => { setIsExpanded(!isExpanded); triggerHaptic && triggerHaptic(); }}
                        className="hidden md:flex shrink-0 items-center gap-1 px-2.5 py-2 min-h-[40px] rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95 shadow-sm"
                        title={isExpanded ? "Vista carrusel" : "Mostrar todas las categorías"}
                    >
                        {isExpanded ? <ChevronUp size={14} /> : <Grid size={14} />}
                        <span>{isExpanded ? "Plegar" : "Ver todas"}</span>
                    </button>
                )}
            </div>

            {/* ── BARRA DE ACCIONES RÁPIDAS (Listo POS 2026 Style) ── */}
            <div className="shrink-0 ml-auto flex items-center gap-2 relative flex-wrap">
                {/* Izquierda: acciones de venta */}
                <div className="flex items-center gap-2 flex-wrap">
                    {(selectedCategory !== 'todos' || showHotOnly || hideOutOfStock) && (
                        <button
                            type="button"
                            data-testid="pos-clear-filters"
                            onClick={() => {
                                triggerHaptic && triggerHaptic();
                                setShowHotOnly(false);
                                setSelectedCategory('todos');
                                if (hideOutOfStock) toggleHideOutOfStock();
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand/30 bg-brand/10 text-brand-dark dark:text-brand text-[11px] font-bold hover:bg-brand/20 transition-all active:scale-95"
                            title="Quitar categoría, filtros y volver a mostrar todo el catálogo"
                        >
                            <X size={12} />
                            <span>Limpiar filtros ({searchFilteredProducts.length})</span>
                        </button>
                    )}
                    {outOfStockCount > 0 && !allowNegativeStock && (
                        <button
                            type="button"
                            data-testid="pos-toggle-out-of-stock"
                            onClick={toggleHideOutOfStock}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-black uppercase tracking-wide transition-all active:scale-95 ${
                                hideOutOfStock
                                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-slate-300 hover:text-slate-700'
                            }`}
                            title={hideOutOfStock ? 'Mostrar productos sin existencia (en 0 o negativos) al final' : 'Ocultar productos sin existencia (en 0 o negativos) de la grilla'}
                        >
                            {hideOutOfStock ? <Eye size={12} /> : <EyeOff size={12} />}
                            <span>
                                {canViewStock
                                    ? (hideOutOfStock ? `Sin stock ocultos (${outOfStockCount})` : `Ocultar sin stock (${outOfStockCount})`)
                                    : (hideOutOfStock ? 'Sin stock ocultos' : 'Ocultar sin stock')}
                            </span>
                        </button>
                    )}

                    {onOpenHelp && (
                        <button
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenHelp(); }}
                            className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full border border-blue-200 dark:border-blue-800/50 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 transition-all active:scale-95"
                            title="Ayuda y atajos de teclado" aria-label="Ayuda y atajos de teclado"
                        >
                            <HelpCircle size={16} />
                        </button>
                    )}

                    {/* Botón para abrir la lista de tickets en espera */}
                    {pendingCartsCount > 0 && (
                        <button
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenHolds && onOpenHolds(); }}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-brand/20 bg-brand-light dark:bg-brand/10 text-brand-dark dark:text-brand text-[10px] font-black uppercase tracking-wide hover:bg-brand/20 transition-colors active:scale-95"
                        >
                            <Clock size={11} className="text-brand" /> EN ESPERA ({pendingCartsCount})
                        </button>
                    )}

                    {/* Botón para estacionar la venta actual (con input en línea) */}
                    {onHoldCart && cart.length > 0 && (
                        <div className="relative flex items-center">
                            {showNoteInput ? (
                                <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-full shadow-sm animate-in slide-in-from-left duration-150">
                                    <input
                                        type="text"
                                        placeholder="Nombre o Nota (ej: Mesa 3)"
                                        value={holdNote}
                                        onChange={(e) => setHoldNote(e.target.value)}
                                        className="bg-transparent text-xs font-bold text-amber-900 dark:text-amber-300 outline-none placeholder:text-amber-700/50 dark:placeholder:text-amber-500/40 w-60 sm:w-80 px-1 py-0.5"
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') handleConfirmHold();
                                            if (e.key === 'Escape') { setShowNoteInput(false); setHoldNote(''); }
                                        }}
                                        autoFocus
                                    />
                                    <button
                                        onClick={handleConfirmHold}
                                        className="px-3.5 py-1 bg-amber-500 hover:bg-amber-600 text-[10px] font-black text-white rounded-full transition-all active:scale-95 shadow-sm shadow-amber-500/10 shrink-0"
                                    >
                                        Listo
                                    </button>
                                    <button
                                        onClick={() => { setShowNoteInput(false); setHoldNote(''); }}
                                        className="p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-all shrink-0"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                            ) : (
                                <button
                                    onClick={() => { triggerHaptic && triggerHaptic(); setShowNoteInput(true); }}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 text-[10px] font-black uppercase tracking-wide hover:bg-amber-100 transition-all active:scale-95"
                                    title="Estacionar venta en espera (Atajo: F7)"
                                >
                                    <Clock size={11} /> Estacionar <span className="bg-amber-100 dark:bg-amber-950 text-amber-700 px-1 rounded text-[8px] font-black ml-0.5">F7</span>
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* Derecha: Vaciar cesta (en escritorio vive en el encabezado de la cesta) */}
                {onClearCart && (
                    <button
                        onClick={onClearCart}
                        className="lg:hidden ml-auto flex items-center gap-1 text-[10px] font-bold text-slate-400 hover:text-red-500 transition-colors"
                    >
                        <Trash2 size={12} /> VACIAR CESTA {showShortcuts && <span className="bg-slate-100 dark:bg-slate-800 text-slate-400 px-1 rounded text-[8px] font-black">F4</span>}
                    </button>
                )}
            </div>
            </div>

            {/* Product Grid */}
            {showGrid && (
                <div className="flex-1 overflow-y-auto scroll-pane-stable min-h-0 pb-2">
                    {/* Ergonomía POS 80 cm: 4-5 columnas legibles en desktop (mín. 195 px) */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(195px,1fr))] gap-2.5 lg:gap-3 short:gap-2">
                        {visibleProducts.map(p => {
                            const isOut = (p.stock ?? 0) <= 0;
                            const isDisabled = isOut && !allowNegativeStock;
                            const isGranel = p.isWeight || isGranelProduct(p);
                            const levels = isGranel ? [] : resolveProductPresentations(p);
                            const sellables = levels.filter(l => l.sellable);
                            const isThreePlus = !isGranel && sellables.length >= 3;
                            const hasDualPrice = !isGranel && !isThreePlus && (sellables.length === 2 || Boolean(p.sellByUnit && p.unitPriceUsd > 0 && (p.unitsPerPackage || 1) > 1));
                            const packageUsd = getUsd(p, tasaCop);
                            const unitUsd = parseFloat(p.unitPriceUsd) || 0;
                            const upperLvl = sellables.length >= 2
                                ? sellables[sellables.length - 1]
                                : { id: 'package', name: 'Bto', factorToBase: p.unitsPerPackage || 1, priceUsd: packageUsd, priceCop: getCop(p, tasaCop) };
                            const lowerLvl = sellables.length >= 2
                                ? sellables[0]
                                : { id: 'unit', name: 'Ud', factorToBase: 1, priceUsd: unitUsd, priceCop: p.unitPriceCop || Math.round(unitUsd * tasaCop) };
                            const upperPriceUsd = Number(upperLvl.priceUsd) || packageUsd;
                            const lowerPriceUsd = Number(lowerLvl.priceUsd) || unitUsd;
                            const unitBs = lowerPriceUsd * (effectiveRate || 0);
                            const noPrice = hasNoPrice(p);
                            const isLow = !isOut && isLowStockProduct(p);

                            return (
                                <div
                                    key={p.id}
                                    onClick={() => { triggerHaptic && triggerHaptic(); handleAdd(p); }}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            triggerHaptic && triggerHaptic();
                                            handleAdd(p);
                                        }
                                    }}
                                    className={`group relative isolate flex flex-col justify-between p-2.5 sm:p-3 lg:p-3.5 bg-white dark:bg-slate-900 rounded-3xl border ${noPrice ? 'border-rose-300 dark:border-rose-800' : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'} hover:shadow-md transition-[border-color,box-shadow] duration-150 text-left cursor-pointer active:scale-[0.98] select-none ${isDisabled ? 'opacity-40 pointer-events-none' : ''}`}
                                >
                                    {/* Stock Badge flotante en la esquina superior derecha */}
                                    {(canViewStock || (isOut && !allowNegativeStock)) && (
                                        <span className={`absolute top-2.5 right-2.5 text-[10px] sm:text-[10.5px] lg:text-[11px] font-extrabold px-2 py-0.5 rounded-full z-10 border shadow-2xs ${
                                            isOut
                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border-rose-200'
                                                : isLow
                                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300'
                                                    : 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-200/60'
                                        }`} title={isOut ? 'Agotado' : isLow ? 'Queda poca mercancía' : 'En existencia'}>
                                            {isOut ? 'AGOTADO' : `${isGranel ? formatStockDisplay(p.stock ?? 0, true) : (p.stock ?? 0)} ${isGranel ? granelStockUnitLabel(p).toUpperCase() : 'U'}`}
                                        </span>
                                    )}

                                    {/* Badge Superior Izquierdo: Icono Vectorial SVG nítido */}
                                    {(hasDualPrice || isThreePlus) && (
                                        <span className="absolute top-2.5 left-2.5 flex items-center gap-1 text-[8.5px] sm:text-[9px] font-black px-1.5 py-0.5 rounded-lg bg-amber-50/95 dark:bg-amber-950/90 text-amber-900 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 z-10 shadow-2xs font-mono">
                                            <Package size={11} strokeWidth={2.4} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                            <span>×{upperLvl.factorToBase}</span>
                                        </span>
                                    )}

                                    {/* Imagen: recuadro de alto fijo en TODAS las fichas, para que las filas queden parejas.
                                        Sin foto (o si la foto no carga) salen las iniciales del producto. */}
                                    <div className="mt-6 mb-1.5 h-[76px] short:h-16 w-full rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 flex items-center justify-center overflow-hidden relative">
                                        <SmartImage
                                            src={p.image}
                                            product={p}
                                            alt={p.name}
                                            className="h-full w-full object-contain p-1 bg-white"
                                            fallbackIcon={
                                                <span aria-hidden="true" className="text-xl font-black tracking-wide text-slate-500 dark:text-slate-300 select-none">
                                                    {productInitials(p.name)}
                                                </span>
                                            }
                                        />
                                    </div>

                                    {/* Nombre completo, sin cortar (pedido del dueño): usa las líneas que necesite */}
                                    <p className="text-[11px] sm:text-[12px] lg:text-[13.5px] font-bold text-slate-800 dark:text-slate-100 leading-snug break-words mt-0.5 mb-1.5 min-h-[2.3em]" title={p.name}>{p.name}</p>

                                    {/* Sección de precios: 3+ Niveles, Dual o Estándar */}
                                    {isThreePlus ? (() => {
                                        const stockNum = parseFloat(p.stock) || 0;
                                        const shortPresLabel = (name) => {
                                            const raw = String(name || '').trim();
                                            const low = raw.toLowerCase();
                                            if (low === 'paquete') return 'Paq';
                                            if (low === 'display') return 'Disp';
                                            if (low === 'blíster' || low === 'blister') return 'Blíst';
                                            return raw;
                                        };
                                        return (
                                        <div className="mt-auto space-y-1 w-full pt-0.5">
                                            {sellables.map((lvl, idx) => {
                                                const lvlPriceUsd = Number(lvl.priceUsd) || 0;
                                                const lvlPriceCop = lvl.priceCop || Math.round(lvlPriceUsd * tasaCop);
                                                const factor = lvl.factorToBase || 1;
                                                const isBase = idx === 0;
                                                const isMid = idx === 1;
                                                const levelUnavailable = !allowNegativeStock && stockNum < factor;
                                                const btnDisabled = isDisabled || levelUnavailable;
                                                const labelText = factor > 1
                                                    ? `${shortPresLabel(lvl.name)} ×${factor}`
                                                    : lvl.name;

                                                return (
                                                    <button
                                                        key={lvl.id}
                                                        type="button"
                                                        data-testid={`pos-level-btn-${p.id}-${lvl.id}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (btnDisabled) return;
                                                            triggerHaptic && triggerHaptic();
                                                            handleAdd(p, null, lvl.id);
                                                        }}
                                                        disabled={btnDisabled}
                                                        className={`w-full flex items-center justify-between gap-1 px-1.5 sm:px-2 py-1 lg:py-1.5 min-h-[34px] rounded-xl transition-all shadow-2xs ${
                                                            btnDisabled
                                                                ? 'opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 border border-slate-200/70 dark:border-slate-700/60'
                                                                : isBase
                                                                    ? 'bg-[#006A71] hover:bg-[#005B61] active:scale-95 text-white cursor-pointer shadow-xs'
                                                                    : isMid
                                                                        ? 'bg-emerald-50 hover:bg-emerald-100/90 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-950 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 active:scale-95 cursor-pointer'
                                                                        : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 active:scale-95 cursor-pointer'
                                                        }`}
                                                        title={levelUnavailable
                                                            ? (canViewStock
                                                                ? `No alcanza la mercancía disponible (quedan ${stockNum} uds)`
                                                                : 'No alcanza la mercancía disponible para esta presentación')
                                                            : `Agregar 1 ${lvl.name} (${factor} ${factor === 1 ? 'unidad' : 'unidades'}) al carrito`}
                                                    >
                                                        <span className={`text-[10.5px] sm:text-[11px] font-black uppercase leading-none truncate max-w-[65%] ${
                                                            btnDisabled
                                                                ? 'text-slate-400 dark:text-slate-500'
                                                                : isBase
                                                                    ? 'text-teal-950 bg-white px-1.5 py-0.5 rounded shadow-2xs'
                                                                    : isMid
                                                                        ? 'text-emerald-700 dark:text-emerald-400'
                                                                        : 'text-slate-600 dark:text-slate-300'
                                                        }`}>
                                                            {labelText}
                                                        </span>
                                                        <span className={`text-[11px] sm:text-xs font-black leading-none shrink-0 tabular-nums ${
                                                            btnDisabled
                                                                ? 'text-slate-400 dark:text-slate-500'
                                                                : isBase
                                                                    ? 'text-white'
                                                                    : isMid
                                                                        ? 'text-emerald-800 dark:text-emerald-300'
                                                                        : 'text-slate-800 dark:text-slate-100'
                                                        }`}>
                                                            {copEnabled && copPrimary && tasaCop > 0
                                                                ? `${formatCop(lvlPriceCop)}`
                                                                : `$${lvlPriceUsd.toFixed(2)}`}
                                                        </span>
                                                    </button>
                                                );
                                            })}

                                            {/* Referencia Bs /ud al pie */}
                                            <div className="text-center pt-0.5 leading-none">
                                                <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400 truncate block tabular-nums">
                                                    Bs {formatBs(unitBs)} <span className="text-[9.5px] text-slate-500 dark:text-slate-400 font-semibold">/ud</span>
                                                </span>
                                            </div>
                                        </div>
                                        );
                                    })() : hasDualPrice ? (() => {
                                        const stockNum = parseFloat(p.stock) || 0;
                                        const upperUnavailable = !allowNegativeStock && stockNum < (upperLvl.factorToBase || 1);
                                        return (
                                        <div className="mt-auto space-y-1 w-full pt-0.5">
                                            {/* Botón Empaque Superior Rápido */}
                                            <button
                                                type="button"
                                                data-testid={`pos-level-btn-${p.id}-${upperLvl.id}`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (isDisabled || upperUnavailable) return;
                                                    triggerHaptic && triggerHaptic();
                                                    handleAdd(p, null, upperLvl.id);
                                                }}
                                                disabled={isDisabled || upperUnavailable}
                                                className={`w-full flex items-center justify-between gap-1 px-1.5 sm:px-2 py-1 lg:py-2 min-h-[38px] rounded-xl transition-all shadow-xs group ${
                                                    isDisabled || upperUnavailable
                                                        ? 'opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-800/50 text-slate-400 border border-slate-200/70 dark:border-slate-700/60'
                                                        : 'bg-[#006A71] hover:bg-[#005B61] active:scale-95 text-white cursor-pointer'
                                                }`}
                                                title={upperUnavailable
                                                    ? `No alcanza la mercancía disponible (quedan ${stockNum} uds)`
                                                    : `Agregar 1 ${upperLvl.name} (${upperLvl.factorToBase} unidades) al carrito`}
                                            >
                                                <span className={`text-[10.5px] sm:text-[11px] font-black px-1.5 py-0.5 rounded uppercase leading-none shadow-2xs truncate max-w-[68%] ${
                                                    isDisabled || upperUnavailable
                                                        ? 'text-slate-400 bg-white/70 dark:bg-slate-900/60'
                                                        : 'text-teal-950 bg-white'
                                                }`}>
                                                    {upperLvl.name} ×{upperLvl.factorToBase}
                                                </span>
                                                <span className={`text-[11px] sm:text-xs font-black leading-none shrink-0 tabular-nums ${
                                                    isDisabled || upperUnavailable ? 'text-slate-400' : 'text-white'
                                                }`}>
                                                    {copEnabled && copPrimary && tasaCop > 0
                                                        ? `${formatCop(upperLvl.priceCop || getCop(p, tasaCop))}`
                                                        : `$${upperPriceUsd.toFixed(2)}`}
                                                </span>
                                            </button>

                                            {/* Botón Unidad / Nivel Base */}
                                            <button
                                                type="button"
                                                data-testid={`pos-level-btn-${p.id}-${lowerLvl.id}`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    triggerHaptic && triggerHaptic();
                                                    handleAdd(p, null, lowerLvl.id);
                                                }}
                                                disabled={isDisabled}
                                                className="w-full flex items-center justify-between gap-1 px-1.5 sm:px-2 py-1 lg:py-2 min-h-[38px] bg-emerald-50 hover:bg-emerald-100/90 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-950 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 rounded-xl active:scale-95 transition-all shadow-2xs cursor-pointer"
                                                title={`Agregar 1 ${lowerLvl.name} al carrito`}
                                            >
                                                <span className="text-[10.5px] sm:text-[11px] font-black text-emerald-800 dark:text-emerald-300 uppercase leading-none truncate max-w-[65%]">
                                                    {lowerLvl.name}
                                                </span>
                                                <span className="text-[11px] sm:text-xs font-black leading-none text-emerald-800 dark:text-emerald-300 shrink-0 tabular-nums">
                                                    {copEnabled && copPrimary && tasaCop > 0
                                                        ? `${formatCop(lowerLvl.priceCop || Math.round(lowerPriceUsd * tasaCop))}`
                                                        : `$${lowerPriceUsd.toFixed(2)}`}
                                                </span>
                                            </button>

                                            {/* Referencia Bs /ud al pie */}
                                            <div className="text-center pt-0.5 leading-none">
                                                <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400 truncate block tabular-nums">
                                                    Bs {formatBs(unitBs)} <span className="text-[9.5px] text-slate-500 dark:text-slate-400 font-semibold">/ud</span>
                                                </span>
                                            </div>
                                        </div>
                                        );
                                    })() : (
                                        <div className="mt-auto">
                                            {/* Precio USD: grande con badge si es dual */}
                                            <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                                                <p className="text-base font-black text-slate-900 dark:text-white leading-none">
                                                    ${packageUsd.toFixed(2)}
                                                </p>
                                                {p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0 && (
                                                    <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300 px-1.5 py-0.5 rounded-md border border-emerald-200/60 leading-none">
                                                        ${formatUsd(p.priceBsUsdRef)} Ref
                                                    </span>
                                                )}
                                            </div>

                                            {/* Precio Bs: legible a 80 cm, color teal / brand */}
                                            <p className="text-xs font-bold text-teal-700 dark:text-teal-400 leading-none mt-1">
                                                Bs {formatBs(
                                                    p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0
                                                        ? parseFloat(p.priceBsUsdRef) * (effectiveRate || 0)
                                                        : packageUsd * (effectiveRate || 0)
                                                )}
                                                {p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0 && (
                                                    <span className="text-[9px] text-slate-400 font-medium ml-0.5">(en Bs)</span>
                                                )}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {/* Botón "Cargar Más" */}
                    {visibleCount < searchFilteredProducts.length && (
                        <div className="mt-4 flex justify-center">
                            <button
                                onClick={() => setVisibleCount(prev => prev + 20)}
                                className="flex items-center gap-1.5 px-5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:border-brand hover:text-brand-dark transition-all active:scale-95 shadow-sm"
                            >
                                <ChevronDown size={14} />
                                Cargar Mas ({searchFilteredProducts.length - visibleCount} restantes)
                            </button>
                        </div>
                    )}

                    {searchFilteredProducts.length === 0 && (
                        <div className="text-center py-10">
                            <Package size={32} className="mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                            <p className="text-xs text-slate-400 font-medium">
                                {hasSearchTerm ? 'Sin coincidencias para tu búsqueda' : 'Sin productos en esta categoria'}
                            </p>
                        </div>
                    )}
                </div>
                )}
            {/* ── FOOTER DE ATAJOS DE TECLADO (anclado abajo en PC) ── */}
            {showGrid && showShortcuts && (
                <div className="shrink-0 mt-2 flex items-center justify-center gap-4 flex-wrap py-2 border-t border-slate-200/70 dark:border-slate-800/80">
                    {[
                        { key: 'F2', label: 'Buscar' },
                        { key: '*', label: 'Ciclar unidad' },
                        { key: 'Enter', label: 'Agregar' },
                        { key: 'F7', label: 'Estacionar' },
                        { key: 'F9', label: 'Cobrar' },
                    ].map(({ key, label }) => (
                        <span key={key} className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            <kbd className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-slate-700 dark:text-slate-200 shadow-2xs">{key}</kbd>
                            <span>{label}</span>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}
