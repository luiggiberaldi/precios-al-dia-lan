import React, { useState, useEffect, useRef, useMemo } from 'react';
import { DUPLICATE_CODE_FILTER, findDuplicateCodeIndex } from '../../utils/barcodeAssign';
import { INVENTORY_STOCK_FILTERS } from '../../utils/inventoryStockStatus';
import { Store, Plus, Trash2, Pencil, Search, Percent, CheckSquare, Boxes, TrendingUp, DollarSign, PieChart, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Grid, AlertTriangle, X, Wrench, GitMerge, ArrowUpDown, LayoutGrid, List, History, Sparkles, ClipboardCheck, ScanBarcode } from 'lucide-react';
import BarcodeCameraModal from './BarcodeCameraModal';
import { CATEGORY_COLORS } from '../../config/categories';
import { useProductContext } from '../../context/ProductContext';
import { formatBs, formatCop } from '../../utils/calculatorUtils';
import CustomSelect from '../CustomSelect';

const ProductsToolbar = ({
    products,
    categories,
    activeCategory,
    searchTerm,
    selectedIds,
    negativeCount = 0,
    outOfStockCount = 0,
    lowStockCount,
    sortField = null,
    sortDir = 'asc',
    onChangeSort,
    viewMode = 'grid',
    onChangeViewMode,
    mobileLayout = 'list',
    onChangeMobileLayout,
    isCajero,
    canViewCost = !isCajero,
    canViewStock = true,
    categoryScrollRef,
    // Handlers
    handleSetSearchTerm,
    onScanCode,
    handleSetActiveCategory,
    setSelectedIds,
    setIsModalOpen,
    setIsBulkPriceOpen,
    setIsDeleteAllModalOpen,
    setIsCategoryManagerOpen,
    setIsStockBatchOpen,
    onOpenInvoiceImport,
    onOpenMovements,
    canCountInventory = false,
    pendingCountReview = 0,
    onOpenInventoryCount,
    duplicateGroupCount = 0,
    onOpenDuplicateMerge,
    triggerHaptic,
    onSelectAllToast,
}) => {
    const [showLeftFade, setShowLeftFade] = useState(false);
    const [showRightFade, setShowRightFade] = useState(false);
    const [isCategoriesExpanded, setIsCategoriesExpanded] = useState(false);
    const { inventoryFinancials, effectiveRate, copEnabled, tasaCop } = useProductContext();
    const [showFinancials, setShowFinancials] = useState(false);
    const [showMobileAlerts, setShowMobileAlerts] = useState(false);
    const [showCameraScanner, setShowCameraScanner] = useState(false);
    const [showToolsMenu, setShowToolsMenu] = useState(false);
    // Posición fixed calculada al abrir: en móviles angostos el ancla `absolute right-0`
    // hacía que el menú de 256px se saliera del viewport por la izquierda.
    const [toolsMenuPos, setToolsMenuPos] = useState(null);
    const toolsMenuRef = useRef(null);

    // Cerrar menú de herramientas al hacer clic fuera
    useEffect(() => {
        if (!showToolsMenu) return;
        const handleClickOutside = (e) => {
            if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target)) {
                setShowToolsMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [showToolsMenu]);

    // El menú es fixed: si la página hace scroll o el viewport cambia, se
    // despegaría del botón → cerrarlo en lugar de quedar flotando huérfano.
    useEffect(() => {
        if (!showToolsMenu) return;
        const closeOnScroll = (e) => {
            if (toolsMenuRef.current && e?.target && toolsMenuRef.current.contains(e.target)) return;
            setShowToolsMenu(false);
        };
        const closeOnResize = () => setShowToolsMenu(false);
        window.addEventListener('scroll', closeOnScroll, true);
        window.addEventListener('resize', closeOnResize);
        return () => {
            window.removeEventListener('scroll', closeOnScroll, true);
            window.removeEventListener('resize', closeOnResize);
        };
    }, [showToolsMenu]);

    // Abrir midiendo el botón: el menú se pega debajo y se ajusta (clamp) para
    // no desbordar nunca los bordes izquierdo/derecho del viewport.
    const toggleToolsMenu = () => {
        if (!showToolsMenu) {
            const rect = toolsMenuRef.current?.getBoundingClientRect();
            if (rect) {
                const menuWidth = Math.min(256, window.innerWidth - 16);
                const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
                setToolsMenuPos({ left, top: rect.bottom + 6 });
            }
        }
        setShowToolsMenu(prev => !prev);
    };

    const {
        totalRetailUsd = 0,
        totalCostUsd = 0,
        totalProfitUsd = 0,
        marginPct = 0,
        markupPct = 0
    } = inventoryFinancials || {};

    const updateCategoryScrollIndicators = () => {
        const el = categoryScrollRef?.current;
        if (!el) return;
        setShowLeftFade(el.scrollLeft > 4);
        setShowRightFade(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };

    const handleScroll = () => {
        updateCategoryScrollIndicators();
    };

    const scrollCategoriesBy = (amount) => {
        const el = categoryScrollRef?.current;
        if (!el) return;
        el.scrollBy({ left: amount, behavior: 'smooth' });
        setTimeout(updateCategoryScrollIndicators, 220);
    };

    // Wheel → scroll horizontal en el carril de categorías sin advertencia de evento pasivo
    useEffect(() => {
        const el = categoryScrollRef?.current;
        if (!el) return;
        updateCategoryScrollIndicators();
        const handler = (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                updateCategoryScrollIndicators();
            }
        };
        el.addEventListener('wheel', handler, { passive: false });
        window.addEventListener('resize', updateCategoryScrollIndicators);
        return () => {
            el.removeEventListener('wheel', handler);
            window.removeEventListener('resize', updateCategoryScrollIndicators);
        };
    }, [categoryScrollRef, categories.length, isCategoriesExpanded]);

    // Helper to get count of products in a category
    const getCategoryProductCount = (catId) => {
        if (catId === 'todos') return products.length;
        return products.filter(p => p.category === catId).length;
    };

    const isAllSelected = products.length > 0 && selectedIds && selectedIds.size === products.length;
    const isNegativeActive = activeCategory === INVENTORY_STOCK_FILTERS.NEGATIVE;
    const isOutActive = activeCategory === INVENTORY_STOCK_FILTERS.OUT;
    const isLowStockActive = activeCategory === INVENTORY_STOCK_FILTERS.LOW;
    const isDupActive = activeCategory === DUPLICATE_CODE_FILTER;
    const sortValue = sortField ? `${sortField}:${sortDir}` : 'name:asc';
    const duplicateCodeCount = useMemo(() => findDuplicateCodeIndex(products).size, [products]);
    const hasDupCodeAlert = duplicateCodeCount > 0 && !isCajero;
    const hasDupGroupAlert = duplicateGroupCount > 0 && !isCajero && Boolean(onOpenDuplicateMerge);
    const visibleNegativeCount = canViewStock ? negativeCount : 0;
    const visibleOutOfStockCount = canViewStock ? outOfStockCount : 0;
    const visibleLowStockCount = canViewStock ? lowStockCount : 0;
    const hasAnyAlert = visibleNegativeCount > 0 || hasDupCodeAlert || hasDupGroupAlert || visibleOutOfStockCount > 0 || visibleLowStockCount > 0;
    const totalAlertTypes = [
        visibleNegativeCount > 0,
        hasDupCodeAlert,
        hasDupGroupAlert,
        visibleOutOfStockCount > 0,
        visibleLowStockCount > 0,
    ].filter(Boolean).length;
    const criticalAlertCount = visibleNegativeCount + (hasDupCodeAlert ? duplicateCodeCount : 0);
    const isAnyAlertFilterActive = isNegativeActive || isDupActive || isOutActive || isLowStockActive;

    const alertChipsContent = (
        <>
            {/* 1. Crítico: Existencia negativa */}
            {visibleNegativeCount > 0 && (
                <button
                    type="button"
                    onClick={() => {
                        handleSetActiveCategory(isNegativeActive ? 'todos' : INVENTORY_STOCK_FILTERS.NEGATIVE);
                        triggerHaptic && triggerHaptic();
                    }}
                    className={`min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs active:scale-95 border ${
                        isNegativeActive
                            ? 'bg-red-600 text-white border-red-700 shadow-sm font-black'
                            : 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200/80 dark:border-red-800/40 hover:bg-red-100 dark:hover:bg-red-900/40'
                    }`}
                    title={isNegativeActive ? 'Quitar filtro de existencia negativa' : 'Ver productos con existencia negativa (revisar conteo)'}
                >
                    <AlertTriangle size={12} className={isNegativeActive ? 'text-white shrink-0' : 'text-red-600 shrink-0'} />
                    <span>{negativeCount.toLocaleString('es-VE')} {negativeCount === 1 ? 'negativo' : 'negativos'}</span>
                    {isNegativeActive && <X size={11} className="ml-0.5 opacity-80" />}
                </button>
            )}

            {/* 2. Crítico: Códigos de barras repetidos */}
            {hasDupCodeAlert && (
                <button
                    type="button"
                    onClick={() => {
                        handleSetActiveCategory(isDupActive ? 'todos' : DUPLICATE_CODE_FILTER);
                        triggerHaptic && triggerHaptic();
                    }}
                    className={`min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs active:scale-95 border ${
                        isDupActive
                            ? 'bg-rose-500 text-white border-rose-600 shadow-sm font-black'
                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-800/40 hover:bg-rose-100 dark:hover:bg-rose-900/40'
                    }`}
                    title={isDupActive ? 'Quitar filtro de códigos repetidos' : 'Ver los artículos que comparten código de barras'}
                >
                    <AlertTriangle size={12} className={isDupActive ? 'text-white shrink-0' : 'text-rose-500 shrink-0'} />
                    <span>{duplicateCodeCount.toLocaleString('es-VE')} con código repetido</span>
                    {isDupActive && <X size={11} className="ml-0.5 opacity-80" />}
                </button>
            )}

            {/* 3. Atención: Fusionar duplicados */}
            {hasDupGroupAlert && (
                <button
                    type="button"
                    onClick={() => {
                        onOpenDuplicateMerge();
                        triggerHaptic && triggerHaptic();
                    }}
                    data-testid="dup-merge-chip"
                    className="min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs active:scale-95 border bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/40 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    title="Revisar y fusionar artículos duplicados"
                >
                    <GitMerge size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Fusionar duplicados ({duplicateGroupCount.toLocaleString('es-VE')})</span>
                </button>
            )}

            {/* 4. Informativo: Agotados (suave para evitar fatiga visual) */}
            {visibleOutOfStockCount > 0 && (
                <button
                    type="button"
                    onClick={() => {
                        handleSetActiveCategory(isOutActive ? 'todos' : INVENTORY_STOCK_FILTERS.OUT);
                        triggerHaptic && triggerHaptic();
                    }}
                    className={`min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs active:scale-95 border ${
                        isOutActive
                            ? 'bg-rose-500 text-white border-rose-600 shadow-sm font-black'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-800'
                    }`}
                    title={isOutActive ? 'Quitar filtro de agotados' : 'Ver productos agotados (existencia en 0)'}
                >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isOutActive ? 'bg-white' : 'bg-rose-500'}`} aria-hidden="true" />
                    <span>{outOfStockCount.toLocaleString('es-VE')} {outOfStockCount === 1 ? 'agotado' : 'agotados'}</span>
                    {isOutActive && <X size={11} className="ml-0.5 opacity-80" />}
                </button>
            )}

            {/* 5. Informativo: Por agotarse (suave) */}
            {visibleLowStockCount > 0 && (
                <button
                    type="button"
                    onClick={() => {
                        handleSetActiveCategory(isLowStockActive ? 'todos' : INVENTORY_STOCK_FILTERS.LOW);
                        triggerHaptic && triggerHaptic();
                    }}
                    className={`min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs active:scale-95 border ${
                        isLowStockActive
                            ? 'bg-amber-500 text-white border-amber-600 shadow-sm font-black'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-800'
                    }`}
                    title={isLowStockActive ? 'Quitar filtro de por agotarse' : 'Filtrar productos por agotarse'}
                >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isLowStockActive ? 'bg-white' : 'bg-amber-500'}`} aria-hidden="true" />
                    <span>{lowStockCount.toLocaleString('es-VE')} por agotarse</span>
                    {isLowStockActive && <X size={11} className="ml-0.5 opacity-80" />}
                </button>
            )}
        </>
    );

    return (
        <div className="shrink-0 mb-3 space-y-2">
            {/* ═══════════════════════════════════════════════════════════════════
                NIVEL 1A: CABECERA MAESTRA (Título + Valoración a la izq | Acciones a la der)
            ═══════════════════════════════════════════════════════════════════ */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 sm:gap-3">
                {/* LADO IZQUIERDO: Tienda + Título + Conteo + Valoración */}
                <div className="flex items-center gap-1.5 sm:gap-2.5 sm:flex-wrap min-w-0">
                    <div className="hidden sm:flex w-9 h-9 rounded-xl bg-brand/10 dark:bg-brand/20 items-center justify-center text-brand shrink-0 shadow-2xs">
                        <Store size={18} strokeWidth={2.3} />
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0">
                        <h2 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight whitespace-nowrap shrink-0">
                            Inventario
                        </h2>
                        <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-1.5 sm:px-2 py-0.5 rounded-full shrink-0">
                            {products.length.toLocaleString('es-VE')}
                            <span className="hidden sm:inline"> {products.length === 1 ? 'producto' : 'productos'}</span>
                        </span>
                    </div>

                    {/* Chip de Valoración Financiera (desktop/tablet; en móvil va compacto junto a Alertas) */}
                    {canViewCost && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowFinancials(!showFinancials);
                                triggerHaptic && triggerHaptic();
                            }}
                            className={`hidden sm:flex min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl items-center gap-1.5 cursor-pointer transition-all border shadow-2xs active:scale-95 ${
                                showFinancials
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                    : 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                            }`}
                            title="Ver desglose de costos, ganancias y márgenes"
                        >
                            <TrendingUp size={12} strokeWidth={2.5} />
                            <span>Valoración: ${totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            {showFinancials ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </button>
                    )}
                </div>

                {/* LADO DERECHO: Conteo + Movimientos + Herramientas en Lote + Toggle Vista + Botón Nuevo */}
                <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto">
                    {canCountInventory && onOpenInventoryCount && (
                        <button
                            type="button"
                            data-testid="toolbar-open-inventory-count"
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenInventoryCount(); }}
                            className="relative min-h-[40px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-brand/30 bg-brand-light/60 dark:bg-brand/15 text-brand-dark dark:text-brand hover:bg-brand hover:text-white text-xs font-black inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer"
                            title="Conteo de mercancía"
                            aria-label="Conteo de mercancía"
                        >
                            <ClipboardCheck size={15} className="shrink-0" />
                            <span className="hidden sm:inline">Conteo</span>
                            {pendingCountReview > 0 && (
                                <span
                                    data-testid="toolbar-count-pending-badge"
                                    className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white leading-none"
                                >
                                    {pendingCountReview}
                                </span>
                            )}
                        </button>
                    )}
                    {canViewStock && onOpenMovements && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenMovements(); }}
                            className="min-h-[40px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-brand/50 hover:text-brand text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer"
                            title="Ver movimientos de inventario"
                            aria-label="Movimientos de inventario"
                        >
                            <History size={15} className="shrink-0" />
                            <span className="hidden sm:inline">Movimientos</span>
                        </button>
                    )}
                    {!isCajero && (
                        <div className="relative" ref={toolsMenuRef}>
                            <button
                                type="button"
                                onClick={() => {
                                    toggleToolsMenu();
                                    triggerHaptic && triggerHaptic();
                                }}
                                className={`min-h-[40px] sm:min-h-[38px] flex items-center gap-1.5 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all border shadow-2xs active:scale-95 cursor-pointer ${
                                    showToolsMenu
                                        ? 'bg-slate-200/90 dark:bg-slate-700 text-slate-900 dark:text-white border-slate-300 dark:border-slate-600'
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                                }`}
                                title="Herramientas y acciones masivas"
                            >
                                <Wrench size={14} className="text-slate-500 dark:text-slate-400" />
                                <span className="hidden sm:inline">Herramientas</span>
                                <ChevronDown size={13} className={`text-slate-400 transition-transform duration-200 ${showToolsMenu ? 'rotate-180' : ''}`} />
                            </button>

                            {/* Dropdown Menu */}
                            {showToolsMenu && (
                                <div
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className="fixed z-[90] w-64 max-w-[calc(100vw-1rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-1.5 animate-in fade-in zoom-in-95 duration-150"
                                    style={toolsMenuPos || undefined}
                                >
                                    <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                        Acciones de Inventario
                                    </div>

                                    {/* Cargar por Foto (IA) o Excel */}
                                    {onOpenInvoiceImport && (
                                        <button
                                            type="button"
                                            data-testid="toolbar-open-invoice-import"
                                            onClick={() => {
                                                setShowToolsMenu(false);
                                                triggerHaptic && triggerHaptic();
                                                onOpenInvoiceImport();
                                            }}
                                            className="w-full flex items-start gap-2.5 p-2 rounded-xl text-left hover:bg-brand/5 dark:hover:bg-brand/15 transition-colors cursor-pointer group"
                                        >
                                            <div className="w-8 h-8 rounded-lg bg-brand/10 text-brand flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                                                <Sparkles size={16} strokeWidth={2.2} />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-1">
                                                    <p className="text-xs font-black text-slate-800 dark:text-white">Foto de factura o Excel</p>
                                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-brand text-white">Nuevo</span>
                                                </div>
                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">Carga rápida con IA o lista Excel</p>
                                            </div>
                                        </button>
                                    )}

                                    {/* Stock Batch */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowToolsMenu(false);
                                            triggerHaptic && triggerHaptic();
                                            setIsStockBatchOpen(true);
                                        }}
                                        className="w-full flex items-start gap-2.5 p-2 rounded-xl text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                                            <Boxes size={16} strokeWidth={2} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold text-slate-800 dark:text-white">Entrada / Salida por lote</p>
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">Ingreso o egreso masivo de mercancía</p>
                                        </div>
                                    </button>

                                    {/* Bulk Price Adjust */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowToolsMenu(false);
                                            triggerHaptic && triggerHaptic();
                                            setIsBulkPriceOpen(true);
                                        }}
                                        className="w-full flex items-start gap-2.5 p-2 rounded-xl text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                                            <Percent size={16} strokeWidth={2.2} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold text-slate-800 dark:text-white">Ajuste Masivo de Precios</p>
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">Subir o bajar precios en % o dólares ($)</p>
                                        </div>
                                    </button>

                                    {/* Limpiar y fusionar duplicados */}
                                    {onOpenDuplicateMerge && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowToolsMenu(false);
                                                triggerHaptic && triggerHaptic();
                                                onOpenDuplicateMerge();
                                            }}
                                            className="w-full flex items-start gap-2.5 p-2 rounded-xl text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer group"
                                        >
                                            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                                                <GitMerge size={16} strokeWidth={2.2} />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-1">
                                                    <p className="text-xs font-bold text-slate-800 dark:text-white">Limpiar Duplicados</p>
                                                    {duplicateGroupCount > 0 && (
                                                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                                            {duplicateGroupCount}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">Fusionar artículos con igual código o nombre</p>
                                            </div>
                                        </button>
                                    )}

                                    <div className="h-px bg-slate-100 dark:bg-slate-800 my-1 mx-1" />

                                    {/* Delete All (Danger) */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowToolsMenu(false);
                                            triggerHaptic && triggerHaptic();
                                            setIsDeleteAllModalOpen(true);
                                        }}
                                        className="w-full flex items-start gap-2.5 p-2 rounded-xl text-left hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors cursor-pointer group"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-500 dark:text-red-400 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                                            <Trash2 size={16} strokeWidth={2} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold text-red-600 dark:text-red-400">Borrar Todo el Inventario</p>
                                            <p className="text-[10px] text-red-500/70 dark:text-red-400/70 leading-tight">Eliminar todos los productos registrados</p>
                                        </div>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Toggle Vista: Tarjetas vs Tabla compacta (solo tablet/PC) */}
                    {onChangeViewMode && (
                        <div
                            className="hidden sm:inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700"
                            role="group"
                            aria-label="Cambiar vista de inventario"
                        >
                            <button
                                type="button"
                                data-testid="inventory-view-toggle-grid"
                                aria-pressed={viewMode === 'grid'}
                                onClick={() => {
                                    onChangeViewMode('grid');
                                    triggerHaptic && triggerHaptic();
                                }}
                                title="Vista de tarjetas"
                                className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                    viewMode === 'grid'
                                        ? 'bg-white dark:bg-slate-900 text-brand shadow-2xs'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                }`}
                            >
                                <LayoutGrid size={13} />
                                <span className="hidden md:inline">Tarjetas</span>
                            </button>
                            <button
                                type="button"
                                data-testid="inventory-view-toggle-table"
                                aria-pressed={viewMode === 'table'}
                                onClick={() => {
                                    onChangeViewMode('table');
                                    triggerHaptic && triggerHaptic();
                                }}
                                title="Vista de tabla compacta"
                                className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                    viewMode === 'table'
                                        ? 'bg-white dark:bg-slate-900 text-brand shadow-2xs'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                }`}
                            >
                                <List size={13} />
                                <span className="hidden md:inline">Tabla</span>
                            </button>
                        </div>
                    )}

                    {/* Botón Primario: + Nuevo Producto */}
                    {!isCajero && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); setIsModalOpen(true); }}
                            className="min-h-[40px] sm:min-h-[38px] flex items-center gap-1.5 px-3 sm:px-3.5 py-2 bg-brand hover:bg-brand-dark text-white rounded-xl shadow-sm hover:shadow-brand/20 transition-all active:scale-95 font-bold text-xs cursor-pointer"
                            title="Agregar nuevo producto al catálogo"
                        >
                            <Plus size={15} strokeWidth={2.5} />
                            <span>Nuevo</span>
                        </button>
                    )}
                </div>
            </div>

            {/* ═══════════════════════════════════════════════════════════════════
                NIVEL 1B: CINTA DE SALUD Y ALERTAS (Ordenadas por gravedad; compactas en móvil junto a Valoración)
            ═══════════════════════════════════════════════════════════════════ */}
            {hasAnyAlert && (
                <>
                    {/* Tablet y PC: franja dedicada de filtros de salud */}
                    <div data-testid="inventory-alerts-strip" className="hidden sm:flex flex-wrap items-center gap-1.5">
                        {alertChipsContent}
                    </div>
                </>
            )}

            {/* Celular (< 640px): Valoración + Resumen de alertas en 1 sola fila compacta */}
            {(canViewCost || hasAnyAlert) && (
                <div className="sm:hidden space-y-1.5">
                    <div className="flex items-center gap-1.5">
                        {canViewCost && (
                            <button
                                type="button"
                                onClick={() => {
                                    setShowFinancials(!showFinancials);
                                    triggerHaptic && triggerHaptic();
                                }}
                                className={`min-h-[34px] text-[11px] font-bold px-2.5 py-1 rounded-xl inline-flex items-center gap-1 cursor-pointer transition-all border shadow-2xs active:scale-95 shrink-0 ${
                                    showFinancials
                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                        : 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/40'
                                }`}
                                title="Ver desglose de costos, ganancias y márgenes"
                            >
                                <TrendingUp size={12} strokeWidth={2.5} className="shrink-0" />
                                <span>${totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</span>
                                {showFinancials ? <ChevronUp size={12} className="shrink-0" /> : <ChevronDown size={12} className="shrink-0" />}
                            </button>
                        )}
                        {hasAnyAlert && (
                            <button
                                type="button"
                                data-testid="inventory-mobile-alerts-toggle"
                                aria-expanded={showMobileAlerts || isAnyAlertFilterActive}
                                onClick={() => {
                                    setShowMobileAlerts((v) => !v);
                                    triggerHaptic && triggerHaptic();
                                }}
                                className={`flex-1 min-w-0 min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                                    criticalAlertCount > 0
                                        ? 'bg-red-50/80 dark:bg-red-950/20 border-red-200/80 dark:border-red-900/40 text-red-700 dark:text-red-300'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                                }`}
                            >
                                <span className="flex items-center gap-1.5 min-w-0 truncate">
                                    <AlertTriangle size={12} className={criticalAlertCount > 0 ? 'text-red-500 shrink-0' : 'text-amber-500 shrink-0'} />
                                    <span className="truncate">
                                        {criticalAlertCount > 0
                                            ? `${criticalAlertCount.toLocaleString('es-VE')} ${criticalAlertCount === 1 ? 'urgente' : 'urgentes'} · ver (${totalAlertTypes})`
                                            : `Alertas (${totalAlertTypes} ${totalAlertTypes === 1 ? 'tipo' : 'tipos'})`}
                                    </span>
                                </span>
                                {(showMobileAlerts || isAnyAlertFilterActive) ? <ChevronUp size={13} className="shrink-0" /> : <ChevronDown size={13} className="shrink-0" />}
                            </button>
                        )}
                    </div>
                    {hasAnyAlert && (showMobileAlerts || isAnyAlertFilterActive) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            {alertChipsContent}
                        </div>
                    )}
                </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════════
                BANNER FINANCIERO DESPLEGABLE (Métricas Bento Grid)
            ═══════════════════════════════════════════════════════════════════ */}
            {showFinancials && canViewCost && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-sm my-2 grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Valor Total (PVP)</span>
                        <p className="text-base sm:text-lg font-bold text-slate-800 dark:text-white mt-0.5">
                            ${totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        {copEnabled && tasaCop > 0 ? (
                            <p className="text-[9.5px] font-semibold text-slate-400 truncate">{formatCop(totalRetailUsd * tasaCop)} COP · {formatBs(totalRetailUsd * effectiveRate)} Bs</p>
                        ) : (
                            <p className="text-[9.5px] font-semibold text-slate-400 truncate">{formatBs(totalRetailUsd * effectiveRate)} Bs</p>
                        )}
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Inversión (Costo)</span>
                        <p className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-200 mt-0.5">
                            ${totalCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        {copEnabled && tasaCop > 0 ? (
                            <p className="text-[9.5px] font-semibold text-slate-400 truncate">{formatCop(totalCostUsd * tasaCop)} COP · {formatBs(totalCostUsd * effectiveRate)} Bs</p>
                        ) : (
                            <p className="text-[9.5px] font-semibold text-slate-400 truncate">{formatBs(totalCostUsd * effectiveRate)} Bs</p>
                        )}
                    </div>

                    <div className="bg-emerald-50/60 dark:bg-emerald-950/20 p-2.5 rounded-xl border border-emerald-100/80 dark:border-emerald-900/30">
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Ganancia Proyectada</span>
                        <p className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            +${totalProfitUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        {copEnabled && tasaCop > 0 ? (
                            <p className="text-[9.5px] font-semibold text-emerald-500/80 truncate">+{formatCop(totalProfitUsd * tasaCop)} COP · {formatBs(totalProfitUsd * effectiveRate)} Bs</p>
                        ) : (
                            <p className="text-[9.5px] font-semibold text-emerald-500/80 truncate">+{formatBs(totalProfitUsd * effectiveRate)} Bs</p>
                        )}
                    </div>

                    <div className="bg-cyan-50/60 dark:bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-100/80 dark:border-cyan-900/30">
                        <span className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider block">Margen de Ganancia</span>
                        <p className="text-base sm:text-lg font-bold text-cyan-600 dark:text-cyan-400 mt-0.5">
                            {marginPct.toFixed(1)}% <span className="text-xs font-bold text-slate-400">Margen</span>
                        </p>
                        <p className="text-[9.5px] font-semibold text-cyan-500/80 truncate">{markupPct.toFixed(1)}% Ganancia sobre costo</p>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════════
                NIVEL 2: BARRA OPERATIVA (Buscador ancho en móvil + Selección + Orden + Categorías)
            ═══════════════════════════════════════════════════════════════════ */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-0.5 w-full">
                {/* Bloque Búsqueda + Selección + Orden */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto shrink-0">
                    {/* Buscador con Botón Limpiar (ancho completo en celular) */}
                    <div className="relative w-full sm:w-60 md:w-72 xl:w-80">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            placeholder="Buscar producto..."
                            value={searchTerm}
                            onChange={(e) => handleSetSearchTerm(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && onScanCode?.(searchTerm)) e.preventDefault(); }}
                            className="w-full min-h-[44px] sm:min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-16 text-xs text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-all shadow-2xs placeholder:text-slate-400"
                        />
                        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                            {searchTerm && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleSetSearchTerm('');
                                        triggerHaptic && triggerHaptic();
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                                    title="Limpiar búsqueda"
                                >
                                    <X size={13} />
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    triggerHaptic && triggerHaptic();
                                    setShowCameraScanner(true);
                                }}
                                className="p-1.5 rounded-lg bg-brand/10 text-brand hover:bg-brand hover:text-white active:scale-95 transition-all"
                                title="Escanear código con cámara"
                                aria-label="Escanear código con cámara"
                            >
                                <ScanBarcode size={15} />
                            </button>
                        </div>
                        {showCameraScanner && (
                            <BarcodeCameraModal
                                isOpen={showCameraScanner}
                                onScan={(code) => {
                                    setShowCameraScanner(false);
                                    if (!code) return;
                                    handleSetSearchTerm(code);
                                    onScanCode?.(code);
                                }}
                                onClose={() => setShowCameraScanner(false)}
                            />
                        )}
                    </div>

                    {/* Botón Seleccionar Todo / Deseleccionar */}
                    <button
                        type="button"
                        onClick={() => {
                            triggerHaptic && triggerHaptic();
                            if (isAllSelected) {
                                setSelectedIds(new Set());
                            } else {
                                setSelectedIds(new Set(products.map(p => p.id)));
                                onSelectAllToast && onSelectAllToast();
                            }
                        }}
                        className={`min-h-[42px] sm:min-h-[38px] shrink-0 px-2.5 py-2 rounded-xl text-[11px] font-bold border transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs ${
                            isAllSelected
                                ? 'bg-brand text-white border-brand shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-brand-light hover:text-brand'
                        }`}
                        title={isAllSelected ? "Deseleccionar todos los productos" : "Seleccionar todos los productos visibles para acciones en lote"}
                    >
                        <CheckSquare size={13} strokeWidth={2} />
                        <span className="hidden md:inline">{isAllSelected ? 'Deseleccionar todo' : 'Seleccionar todo'}</span>
                        <span className="md:hidden">{isAllSelected ? 'Ninguno' : 'Todos'}</span>
                    </button>

                    {/* Selector de Ordenamiento */}
                    {onChangeSort && (
                        <CustomSelect
                            ariaLabel="Ordenar productos"
                            value={sortValue}
                            onChange={(val) => {
                                onChangeSort(val);
                                triggerHaptic && triggerHaptic();
                            }}
                            icon={<ArrowUpDown size={13} className="text-slate-400" />}
                            className="flex-1 sm:flex-none shrink-0"
                            buttonClassName="!min-h-[38px] !bg-white dark:!bg-slate-900 !border-slate-200 dark:!border-slate-800 !rounded-xl !py-1.5 !px-2.5 !text-[11px] !font-bold !text-slate-600 dark:!text-slate-300 !shadow-2xs"
                            menuClassName="min-w-[185px]"
                            options={[
                                { value: 'name:asc', label: 'Nombre (A–Z)' },
                                { value: 'name:desc', label: 'Nombre (Z–A)' },
                                { value: 'updatedAt:desc', label: 'Últimos modificados' },
                                { value: 'createdAt:desc', label: 'Más nuevos' },
                                ...(canViewStock ? [
                                    { value: 'stock:asc', label: 'Menor existencia' },
                                    { value: 'stock:desc', label: 'Mayor existencia' },
                                ] : []),
                                { value: 'price:asc', label: 'Menor precio' },
                                { value: 'price:desc', label: 'Mayor precio' },
                                ...(canViewCost ? [
                                    { value: 'margin:asc', label: 'Menor margen' },
                                    { value: 'margin:desc', label: 'Mayor margen' },
                                ] : []),
                            ]}
                        />
                    )}

                    {/* Toggle Lista / Tarjetas exclusivo de celular (< 640px) */}
                    {onChangeMobileLayout && (
                        <div
                            className="sm:hidden inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0"
                            role="group"
                            aria-label="Cambiar vista móvil"
                        >
                            <button
                                type="button"
                                data-testid="inventory-mobile-layout-list"
                                aria-pressed={mobileLayout === 'list'}
                                onClick={() => {
                                    onChangeMobileLayout('list');
                                    triggerHaptic && triggerHaptic();
                                }}
                                title="Lista compacta"
                                aria-label="Vista de lista compacta"
                                className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                                    mobileLayout === 'list'
                                        ? 'bg-white dark:bg-slate-900 text-brand shadow-2xs'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <List size={15} />
                            </button>
                            <button
                                type="button"
                                data-testid="inventory-mobile-layout-grid"
                                aria-pressed={mobileLayout === 'grid'}
                                onClick={() => {
                                    onChangeMobileLayout('grid');
                                    triggerHaptic && triggerHaptic();
                                }}
                                title="Tarjetas en 2 columnas"
                                aria-label="Vista de tarjetas"
                                className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                                    mobileLayout === 'grid'
                                        ? 'bg-white dark:bg-slate-900 text-brand shadow-2xs'
                                        : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <LayoutGrid size={15} />
                            </button>
                        </div>
                    )}
                </div>

                {/* Divisor Vertical sutil en pantallas medianas/grandes */}
                <div className="hidden sm:block h-6 w-px bg-slate-200/80 dark:bg-slate-800 shrink-0 mx-0.5" />

                {/* Carrusel Horizontal de Categorías */}
                <div className="relative flex-1 min-w-0 flex items-center gap-1">
                    {showLeftFade && !isCategoriesExpanded && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); scrollCategoriesBy(-240); }}
                            className="hidden md:flex shrink-0 items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm text-slate-600 dark:text-slate-300 hover:text-brand hover:border-brand transition-all active:scale-95 z-10"
                            title="Desplazar categorías a la izquierda"
                            aria-label="Desplazar categorías a la izquierda"
                        >
                            <ChevronLeft size={15} />
                        </button>
                    )}

                    <div className="relative flex-1 min-w-0">
                    <div
                        ref={categoryScrollRef}
                        className={`flex items-center gap-1.5 py-1 pl-0.5 pr-4 ${
                            isCategoriesExpanded
                                ? 'flex-wrap max-h-40 overflow-y-auto'
                                : 'overflow-x-auto scrollbar-hide scroll-smooth flex-nowrap'
                        }`}
                        onScroll={handleScroll}
                    >
                        {/* Pestaña 'Todos' */}
                        <button
                            type="button"
                            onClick={() => {
                                handleSetActiveCategory('todos');
                                triggerHaptic && triggerHaptic();
                            }}
                            className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors border shadow-2xs ${
                                activeCategory === 'todos'
                                    ? 'bg-brand text-white border-brand shadow-xs'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 active:scale-95'
                            }`}
                        >
                            Todos
                            <span className={`ml-1.5 text-[9.5px] ${activeCategory === 'todos' ? 'text-white/85' : 'text-slate-400 dark:text-slate-500'}`}>
                                · {getCategoryProductCount('todos')}
                            </span>
                        </button>

                        {/* Categorías dinámicas (evitar duplicar 'todos') */}
                        {categories.filter(cat => cat.id !== 'todos').map(cat => {
                            const count = getCategoryProductCount(cat.id);
                            const isActive = activeCategory === cat.id;
                            const catColorClass = CATEGORY_COLORS[cat.color] || 'bg-brand text-white border-brand';

                            return (
                                <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => {
                                        handleSetActiveCategory(cat.id);
                                        triggerHaptic && triggerHaptic();
                                    }}
                                    className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors border shadow-2xs ${
                                        isActive
                                            ? `${catColorClass} shadow-xs border-transparent`
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 active:scale-95'
                                    }`}
                                >
                                    {cat.label}
                                    <span className={`ml-1.5 text-[9.5px] ${isActive ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'}`}>
                                        · {count}
                                    </span>
                                </button>
                            );
                        })}

                        {/* Botón Gestionar Categorías integrado en el carril (elimina el botón flotante desalineado) */}
                        {!isCajero && (
                            <button
                                type="button"
                                onClick={() => {
                                    triggerHaptic && triggerHaptic();
                                    setIsCategoryManagerOpen(true);
                                }}
                                className="shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-all flex items-center gap-1 border border-dashed border-slate-300 dark:border-slate-700 active:scale-95 shadow-2xs"
                                title="Editar nombres, colores o crear nuevas categorías"
                            >
                                <Pencil size={11} />
                                <span>Categorías</span>
                            </button>
                        )}

                        {/* Espaciador final para permitir scroll completo */}
                        <div className="shrink-0 w-3 h-px" />
                    </div>

                    {/* Desvanecimiento izquierdo si hay scroll */}
                    {showLeftFade && !isCategoriesExpanded && (
                        <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-surface-50 dark:from-surface-950 to-transparent z-10 animate-in fade-in duration-200" />
                    )}

                    {/* Desvanecimiento derecho */}
                    {showRightFade && !isCategoriesExpanded && (
                        <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-surface-50 dark:from-surface-950 to-transparent z-10" />
                    )}
                    </div>

                    {showRightFade && !isCategoriesExpanded && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); scrollCategoriesBy(240); }}
                            className="hidden md:flex shrink-0 items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm text-slate-600 dark:text-slate-300 hover:text-brand hover:border-brand transition-all active:scale-95 z-10"
                            title="Desplazar categorías a la derecha"
                            aria-label="Desplazar categorías a la derecha"
                        >
                            <ChevronRight size={15} />
                        </button>
                    )}

                    {categories.length > 5 && (
                        <button
                            type="button"
                            data-testid="inventory-toggle-all-categories"
                            onClick={() => { setIsCategoriesExpanded((v) => !v); triggerHaptic && triggerHaptic(); }}
                            className="hidden md:flex shrink-0 items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95"
                            title={isCategoriesExpanded ? 'Plegar categorías' : 'Ver todas las categorías'}
                        >
                            {isCategoriesExpanded ? <ChevronUp size={13} /> : <Grid size={13} />}
                            <span>{isCategoriesExpanded ? 'Plegar' : 'Ver todas'}</span>
                        </button>
                    )}

                    {(activeCategory !== 'todos' || Boolean(searchTerm?.trim())) && (
                        <button
                            type="button"
                            data-testid="inventory-clear-filters"
                            onClick={() => {
                                triggerHaptic && triggerHaptic();
                                handleSetActiveCategory('todos');
                                if (searchTerm?.trim()) handleSetSearchTerm('');
                            }}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-brand/10 text-brand-dark dark:text-brand border border-brand/25 hover:bg-brand/20 transition-all active:scale-95"
                            title="Limpiar categoría y búsqueda activas"
                        >
                            <X size={12} />
                            <span>Limpiar</span>
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ProductsToolbar;
