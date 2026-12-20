import { forwardRef, useState, useEffect, useRef } from 'react';
import { Search, Mic, Package, X, Box, Keyboard, Hand, PlusCircle, ScanBarcode } from 'lucide-react';
import { BODEGA_CATEGORIES, CATEGORY_ICONS, CATEGORY_COLORS } from '../../config/categories';
import { formatCop, formatUsd, getCop, getUsd } from '../../utils/calculatorUtils';
import { mulR } from '../../utils/dinero';
import {
    parseMoneyAmount,
    bsToUsd,
    qtyFromMoneyAmount,
    formatStockDisplay,
    granelStockUnitLabel,
    isGranelProduct,
    getGranelTitle,
    getGranelQuickOptions,
    getGranelStep,
    getGranelDefaultQty,
    parseWeightInput,
    formatGranelDisplay,
    isLiquidProduct,
    isLowStockProduct,
    formatPresentationLabel,
    useGranelUnitMode,
} from '../../utils/granel';
import SmartImage from '../SmartImage';
import { showToast } from '../Toast';
import { getSellablePresentations, resolveProductPresentations, pluralizePresentationName } from '../../utils/presentations';

const formatBs = (n) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

const SearchBar = forwardRef(function SearchBar({
    searchTerm,
    onSearchChange,
    onKeyDown,
    onPasteBarcode,
    searchResults,
    selectedIndex,
    setSelectedIndex,
    effectiveRate,
    addToCart,
    isRecording,
    isProcessingAudio,
    startRecording,
    stopRecording,
    // Popups
    hierarchyPending,
    setHierarchyPending,
    weightPending,
    setWeightPending,
    // COP
    copEnabled,
    copPrimary,
    tasaCop,
    // Modos de vista del buscador: hybrid (desplegable + grid) | list (solo
    // desplegable) | grid (galería táctil, sin desplegable).
    posSearchViewMode = 'hybrid',
    onViewModeChange,
    onQuickCreateProduct = null,
    onOpenCameraScan = null,
    canViewStock = true,
    isSearchPending = false,
}, ref) {
    const scrollContainerRef = useRef(null);

    useEffect(() => {
        if (!scrollContainerRef.current) return;
        const selectedEl = scrollContainerRef.current.children[selectedIndex];
        if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
            selectedEl.scrollIntoView({ block: 'nearest' });
        }
    }, [selectedIndex]);

    // Atajos de teclado del selector "¿Cómo lo vendes?": Esc cierra, 1/2/3 elige presentación disponible
    useEffect(() => {
        if (!hierarchyPending) return undefined;
        const onKeyDownModal = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setHierarchyPending(null);
                return;
            }
            if (e.key === '1' || e.key === '2' || e.key === '3') {
                const idx = Number(e.key) - 1;
                const allLevels = resolveProductPresentations(hierarchyPending);
                const sellables = getSellablePresentations(allLevels);
                const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
                const stockNum = parseFloat(hierarchyPending.stock) || 0;
                if (sellables.length >= 2) {
                    const target = sellables[idx];
                    if (target && (allowNeg || stockNum >= (target.factorToBase || 1))) {
                        e.preventDefault();
                        addToCart(hierarchyPending, null, target.id);
                    }
                } else {
                    const legacyModes = [
                        { id: 'unit', factor: 1 },
                        { id: 'package', factor: hierarchyPending.unitsPerPackage || 1 },
                    ];
                    const target = legacyModes[idx];
                    if (target && (allowNeg || stockNum >= target.factor)) {
                        e.preventDefault();
                        addToCart(hierarchyPending, null, target.id);
                    }
                }
            }
        };
        window.addEventListener('keydown', onKeyDownModal);
        return () => window.removeEventListener('keydown', onKeyDownModal);
    }, [hierarchyPending, setHierarchyPending, addToCart]);

    return (
        <div className="relative">
            <Search size={20} className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
                ref={ref}
                type="text"
                value={searchTerm}
                onChange={e => onSearchChange(e.target.value)}
                onKeyDown={onKeyDown}
                onPaste={(e) => {
                    const pastedData = e.clipboardData.getData('Text').trim();
                    if (pastedData) {
                        onPasteBarcode?.(pastedData);
                    }
                }}
                placeholder="Buscar producto..."
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl py-3 pl-10 sm:pl-12 pr-[140px] sm:pr-[154px] text-slate-800 dark:text-white font-medium outline-none focus:ring-2 focus:ring-emerald-500/50 shadow-inner text-sm sm:text-base transition-all" />

            <div className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 flex items-center pr-1 gap-1">
                {onOpenCameraScan && (
                    <button
                        type="button"
                        onClick={onOpenCameraScan}
                        title="Escanear código de barras con cámara"
                        aria-label="Escanear código de barras con cámara"
                        className="p-2 rounded-xl bg-brand/10 text-brand hover:bg-brand hover:text-white active:scale-95 transition-all shrink-0"
                    >
                        <ScanBarcode size={16} />
                    </button>
                )}
                {/* Conmutador de modo de vista en caja */}
                <div className="flex items-center bg-slate-200/70 dark:bg-slate-800/80 p-0.5 rounded-lg shrink-0">
                    <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onViewModeChange?.('hybrid')}
                        title="Teclado y escáner: lista rápida al escribir + fichas"
                        aria-label="Modo teclado y escáner"
                        aria-pressed={posSearchViewMode === 'hybrid'}
                        className={`p-1.5 sm:p-2 rounded-md transition-all ${posSearchViewMode === 'hybrid'
                            ? 'bg-emerald-500 text-white shadow-xs font-bold'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                        }`}
                    >
                        <Keyboard size={15} />
                    </button>
                    <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onViewModeChange?.('grid')}
                        title="Pantalla táctil: solo fichas grandes para tocar"
                        aria-label="Modo pantalla táctil"
                        aria-pressed={posSearchViewMode === 'grid'}
                        className={`p-1.5 sm:p-2 rounded-md transition-all ${posSearchViewMode === 'grid'
                            ? 'bg-emerald-500 text-white shadow-xs font-bold'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                        }`}
                    >
                        <Hand size={15} />
                    </button>
                </div>

                {searchTerm && (
                    <button onClick={() => { onSearchChange(''); ref.current?.focus(); }} className="text-slate-400 hover:text-slate-600 p-1.5 transition-colors">
                        <X size={18} />
                    </button>
                )}
                {/* Sin startRecording (p. ej. Supervisor › Vender) no hay dictado por voz. */}
                {startRecording && (
                <button
                    type="button"
                    onPointerDown={(e) => {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        startRecording();
                    }}
                    onPointerUp={(e) => { e.preventDefault(); stopRecording(); }}
                    onPointerCancel={() => { if (isRecording) stopRecording(); }}
                    // Prevenir el menú contextual en móvil al mantener presionado
                    onContextMenu={(e) => e.preventDefault()}
                    className={`p-[13px] -m-[7px] rounded-full transition-all flex items-center justify-center select-none touch-none ${isRecording
                        ? 'bg-red-100 text-red-500 shadow-inner animate-pulse scale-110'
                        : isProcessingAudio
                            ? 'bg-amber-100 text-amber-500'
                            : 'text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/30'
                        }`}
                    title={isRecording ? "Suelta para buscar lo dicho" : "Mantén presionado para hablar"}
                    aria-label={isRecording ? "Suelta para buscar lo dicho" : "Mantén presionado para hablar"}
                >
                    {isProcessingAudio && !isRecording ? (
                        <div className="w-[18px] h-[18px] border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                    ) : (
                        <Mic size={18} className={isRecording ? 'animate-bounce' : ''} />
                    )}
                </button>
                )}
            </div>

            {/* Search Dropdown (oculto en modo galería: el grid es el buscador) */}
            {posSearchViewMode !== 'grid' && searchResults.length > 0 && (
                <div className="absolute top-full mt-2 left-0 right-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden flex flex-col">
                    <div
                        ref={scrollContainerRef}
                        data-testid="search-results-scroll-container"
                        className="max-h-[380px] overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/50"
                    >
                        {searchResults.map((p, index) => {
                            const isLowStock = isLowStockProduct(p); // BULTOS-001: umbral canónico
                            const isOutOfStock = (p.stock ?? 0) === 0;
                            const catInfo = BODEGA_CATEGORIES.find(c => c.id === p.category);
                            const catColor = catInfo ? CATEGORY_COLORS[catInfo.color] : null;
                            const CatIcon = catInfo ? CATEGORY_ICONS[catInfo.id] : null;
                            const isSelected = index === selectedIndex;
                            const rowSellables = isGranelProduct(p) ? [] : getSellablePresentations(p);
                            const isMultiPres = rowSellables.length > 1;
                            const baseSellable = isMultiPres ? rowSellables[0] : null;
                            const baseUsd = baseSellable ? (Number(baseSellable.priceUsd) || 0) : 0;
                            const baseCop = baseSellable ? (baseSellable.priceCop || Math.round(baseUsd * tasaCop)) : 0;
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => addToCart(p)}
                                    onMouseEnter={() => setSelectedIndex(index)}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 transition-colors
                                    ${isSelected
                                        ? 'bg-emerald-50 dark:bg-emerald-900/20 border-l-4 border-l-emerald-500'
                                        : 'bg-transparent border-l-4 border-l-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }
                                    ${isOutOfStock ? 'opacity-50' : ''}`}
                                >
                                    <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                                        <SmartImage
                                            src={p.image}
                                            product={p}
                                            alt={p.name}
                                            className="w-full h-full object-contain p-0.5 bg-white"
                                            fallbackIcon={
                                                CatIcon
                                                    ? <CatIcon size={20} className="text-slate-400" />
                                                    : <Package size={16} className="text-slate-400" />
                                            }
                                        />
                                    </div>
                                    <div className="flex-1 min-w-0 text-left">
                                        <p className={`text-sm font-bold break-words leading-tight ${isSelected ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'}`}>
                                            {p.name}
                                        </p>
                                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                            {catInfo && catInfo.id !== 'otros' && catInfo.id !== 'todos' && catColor && (
                                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${catColor}`}>
                                                    {catInfo.label}
                                                </span>
                                            )}
                                            {/* BULTOS-001: badge de presentación — distingue bulto / multinivel de unidad */}
                                            {(() => {
                                                const presBadge = formatPresentationLabel(p);
                                                if (isMultiPres) {
                                                    return (
                                                        <span className="flex items-center gap-0.5 text-[9px] font-black text-brand dark:text-brand">
                                                            <Package size={9} /> {rowSellables.map(l => l.name).join(' · ')}
                                                        </span>
                                                    );
                                                }
                                                if (presBadge) {
                                                    return (
                                                        <span className="flex items-center gap-0.5 text-[9px] font-black text-brand dark:text-brand">
                                                            <Package size={9} /> {presBadge}
                                                        </span>
                                                    );
                                                }
                                                return null;
                                            })()}
                                            {p.pricingMode === 'dual_usd' && p.priceBsUsdRef > 0 && (
                                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800/60">
                                                    Doble $: ${p.priceUsdt || p.priceUsd} / ${p.priceBsUsdRef} Ref
                                                </span>
                                            )}
                                            {(canViewStock || isOutOfStock) && (
                                                <span className={`text-[10px] font-medium flex items-center gap-1
                                                    ${isOutOfStock ? 'text-red-500' : isLowStock ? 'text-amber-500' : 'text-slate-400'}`}>
                                                    {canViewStock && isLowStock && !isOutOfStock && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />}
                                                    {isOutOfStock
                                                        ? 'Agotado'
                                                        : `Disponible: ${isGranelProduct(p) ? `${formatStockDisplay(p.stock ?? 0, true)} ${granelStockUnitLabel(p)}` : (p.stock ?? 0)}`}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                        {isMultiPres && baseUsd > 0 ? (
                                            <>
                                                <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                                    <span className="text-[10px] font-bold text-slate-400 mr-1">Desde</span>
                                                    {copEnabled && copPrimary && tasaCop > 0
                                                        ? `${formatCop(baseCop)} COP`
                                                        : `$${baseUsd.toFixed(2)}`}
                                                </p>
                                                <p className="text-[10px] font-medium text-slate-400 tabular-nums">
                                                    {copEnabled && tasaCop > 0 && !copPrimary
                                                        ? `${formatCop(baseCop)} COP /ud`
                                                        : `${formatBs(mulR(baseUsd, effectiveRate))} Bs /ud`}
                                                </p>
                                            </>
                                        ) : copEnabled && copPrimary && tasaCop > 0 ? (
                                            <>
                                                <p className="text-sm font-black text-amber-600 dark:text-amber-400">
                                                    {formatCop(getCop(p, tasaCop))} COP
                                                </p>
                                                <p className="text-[10px] font-medium text-slate-400">
                                                    ${getUsd(p, tasaCop).toFixed(2)}
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex items-center justify-end gap-1">
                                                    <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                                                        ${getUsd(p, tasaCop).toFixed(2)}
                                                    </p>
                                                    {p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0 && (
                                                        <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300 px-1 py-0.5 rounded border border-emerald-200/60 leading-none">
                                                            ${formatUsd(p.priceBsUsdRef)} Ref
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] font-medium text-slate-400">
                                                    {copEnabled && tasaCop > 0
                                                        ? `${formatCop(getCop(p, tasaCop))} COP`
                                                        : `${formatBs(
                                                            p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0
                                                                ? parseFloat(p.priceBsUsdRef) * effectiveRate
                                                                : (p.priceUsdt || p.priceUsd || 0) * effectiveRate
                                                        )} Bs ${p.pricingMode === 'dual_usd' && parseFloat(p.priceBsUsdRef) > 0 ? '(en Bs)' : ''}`
                                                    }
                                                </p>
                                            </>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
                        <span>
                            {searchResults.length} {searchResults.length === 1 ? 'coincidencia' : 'coincidencias'}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <span>Navega</span>
                            <span className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono text-slate-600 dark:text-slate-300">↓</span>
                            <span className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono text-slate-600 dark:text-slate-300">↑</span>
                            <span>Enter</span>
                            <span className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono text-slate-600 dark:text-slate-300">↵</span>
                        </span>
                    </div>
                </div>
            )}

            {/* Sin coincidencias: atajo directo para crear producto (solo cuando la consulta ya terminó y el rol tiene permiso) */}
            {typeof onQuickCreateProduct === 'function' && !isSearchPending && searchTerm.trim().length >= 2 && searchResults.length === 0 && !hierarchyPending && !weightPending && (
                <div className="absolute top-full mt-2 left-0 right-0 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl p-2.5">
                    <button
                        type="button"
                        data-testid="pos-search-quick-create"
                        onClick={() => onQuickCreateProduct(searchTerm.trim())}
                        className="w-full min-h-[44px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-brand/10 hover:bg-brand/15 text-brand dark:text-brand font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                    >
                        <span className="flex items-center gap-2 min-w-0">
                            <PlusCircle size={17} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">Crear «{searchTerm.trim()}» y agregar al carrito</span>
                        </span>
                        <span className="shrink-0 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg bg-brand text-white">
                            Rápido
                        </span>
                    </button>
                </div>
            )}

            {/* ─── POPUP JERARQUÍA CENTRADO: 2 o 3 Presentaciones ─── */}
            {hierarchyPending && (() => {
                const allLevels = resolveProductPresentations(hierarchyPending);
                const baseUnitName = allLevels[0]?.name || 'Unidad';
                const sellables = getSellablePresentations(allLevels);
                const hasCustomSellables = sellables.length >= 2;
                const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
                const stockNum = parseFloat(hierarchyPending.stock) || 0;

                return (
                    <div
                        data-testid="hierarchy-picker-modal"
                        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px] animate-in fade-in duration-150"
                        onClick={() => setHierarchyPending(null)}
                    >
                        <div
                            className="w-full max-w-md bg-white dark:bg-slate-900 border-2 border-surface-300 dark:border-surface-800 rounded-2xl shadow-2xl shadow-primary/15 overflow-hidden animate-in zoom-in-95 duration-150"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-3.5 bg-brand-light dark:bg-surface-800/30 border-b border-surface-200 dark:border-surface-800">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-brand-dark dark:text-brand uppercase tracking-wider">¿Cómo lo vendes?</p>
                                        <p className="text-sm text-slate-800 dark:text-slate-100 font-bold mt-0.5 break-words">{hierarchyPending.name}</p>
                                        {canViewStock && (
                                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                                Disponible: {stockNum} {pluralizePresentationName(baseUnitName, stockNum)}
                                            </p>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setHierarchyPending(null)}
                                        aria-label="Cerrar selector de presentación"
                                        className="min-h-9 min-w-9 flex items-center justify-center p-1.5 rounded-xl text-brand hover:bg-brand/10 hover:text-brand-dark cursor-pointer transition-colors shrink-0"
                                    >
                                        <X size={18} />
                                    </button>
                                </div>
                            </div>

                            {hasCustomSellables ? (
                                <div className={`grid gap-2.5 p-3.5 ${sellables.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
                                    {sellables.map((lvl, idx) => {
                                        const isBase = lvl.id === 'unit' || idx === 0;
                                        const isMid = idx === 1 && sellables.length === 3;
                                        const factor = lvl.factorToBase || 1;
                                        const unavailable = !allowNeg && stockNum < factor;
                                        const usdVal = Number(lvl.priceUsd) || 0;
                                        const copVal = lvl.priceCop || Math.round(usdVal * tasaCop);
                                        const priceLabel = copEnabled && copPrimary && tasaCop > 0
                                            ? `${formatCop(copVal)} COP`
                                            : `$${usdVal.toFixed(2)}`;
                                        return (
                                            <button
                                                key={lvl.id}
                                                type="button"
                                                data-testid={`hierarchy-option-${lvl.id}`}
                                                disabled={unavailable}
                                                onClick={() => {
                                                    if (unavailable) return;
                                                    addToCart(hierarchyPending, null, lvl.id);
                                                }}
                                                className={`relative min-h-[52px] flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl border-2 transition-all ${
                                                    unavailable
                                                        ? 'opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                                                        : isBase
                                                            ? 'bg-brand-light dark:bg-surface-800/30 border-brand/40 dark:border-brand/50 hover:border-brand active:scale-95 cursor-pointer'
                                                            : isMid
                                                                ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 hover:border-emerald-400 hover:bg-emerald-100/70 active:scale-95 cursor-pointer'
                                                                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:border-brand/60 active:scale-95 cursor-pointer'
                                                }`}
                                            >
                                                {!unavailable && (
                                                    <kbd className="hidden sm:inline-flex absolute top-2 right-2 px-1.5 py-0.5 text-[9px] font-mono font-black rounded bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-slate-500">
                                                        {idx + 1}
                                                    </kbd>
                                                )}
                                                {isBase
                                                    ? <Box size={22} className={unavailable ? 'text-slate-400' : 'text-brand-dark dark:text-brand'} aria-hidden="true" />
                                                    : <Package size={22} className={unavailable ? 'text-slate-400' : isMid ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'} aria-hidden="true" />
                                                }
                                                <span className={`text-xs font-black uppercase ${unavailable ? 'text-slate-400' : isBase ? 'text-brand-dark dark:text-brand' : isMid ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200'}`}>
                                                    {lvl.name}
                                                </span>
                                                <span className={`text-sm font-black font-mono tabular-nums ${unavailable ? 'text-slate-400' : isBase ? 'text-brand-dark dark:text-brand' : isMid ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'}`}>
                                                    {priceLabel}
                                                </span>
                                                {effectiveRate > 0 && usdVal > 0 && (
                                                    <span className="text-[11px] font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                                        {formatBs(mulR(usdVal, effectiveRate))} Bs
                                                    </span>
                                                )}
                                                <span className={`text-[10px] font-bold ${unavailable ? 'text-rose-500 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                                                    {unavailable
                                                        ? (canViewStock ? `No alcanza (quedan ${stockNum})` : 'No alcanza')
                                                        : `${factor} ${pluralizePresentationName(baseUnitName, factor)}`}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (() => {
                                const pkgFactor = hierarchyPending.unitsPerPackage || 1;
                                const pkgUnavailable = !allowNeg && stockNum < pkgFactor;
                                return (
                                <div className="grid grid-cols-2 gap-3 p-3.5">
                                    <button type="button" onClick={() => addToCart(hierarchyPending, null, 'unit')}
                                        className="relative min-h-[52px] flex flex-col items-center gap-1.5 p-4 rounded-xl bg-brand-light dark:bg-surface-800/30 border-2 border-brand/40 dark:border-brand/50 hover:border-brand transition-all active:scale-95 cursor-pointer">
                                        <kbd className="hidden sm:inline-flex absolute top-2 right-2 px-1.5 py-0.5 text-[9px] font-mono font-black rounded bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-slate-500">1</kbd>
                                        <Box size={24} className="text-brand-dark dark:text-brand" />
                                        <span className="text-xs font-black text-brand-dark dark:text-brand uppercase">Unidad</span>
                                        <span className="text-sm font-black text-brand-dark dark:text-brand font-mono tabular-nums">{copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(hierarchyPending.unitPriceUsd * tasaCop)} COP` : `$${hierarchyPending.unitPriceUsd?.toFixed(2)}`}</span>
                                        {effectiveRate > 0 && Number(hierarchyPending.unitPriceUsd) > 0 && (
                                            <span className="text-[11px] font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                                {formatBs(mulR(Number(hierarchyPending.unitPriceUsd), effectiveRate))} Bs
                                            </span>
                                        )}
                                        <span className="text-[10px] text-slate-500 font-bold">1 ud</span>
                                    </button>
                                    <button type="button" disabled={pkgUnavailable} onClick={() => !pkgUnavailable && addToCart(hierarchyPending, null, 'package')}
                                        className={`relative min-h-[52px] flex flex-col items-center gap-1.5 p-4 rounded-xl border-2 transition-all ${
                                            pkgUnavailable
                                                ? 'opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                                                : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 hover:border-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 active:scale-95 cursor-pointer'
                                        }`}>
                                        {!pkgUnavailable && (
                                            <kbd className="hidden sm:inline-flex absolute top-2 right-2 px-1.5 py-0.5 text-[9px] font-mono font-black rounded bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-slate-500">2</kbd>
                                        )}
                                        <Package size={24} className={pkgUnavailable ? 'text-slate-400' : 'text-emerald-600 dark:text-emerald-400'} />
                                        <span className={`text-xs font-black uppercase ${pkgUnavailable ? 'text-slate-400' : 'text-emerald-700 dark:text-emerald-300'}`}>Caja/Bulto</span>
                                        <span className={`text-sm font-black font-mono tabular-nums ${pkgUnavailable ? 'text-slate-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(getCop(hierarchyPending, tasaCop))} COP` : `$${hierarchyPending.priceUsdt?.toFixed(2)}`}</span>
                                        {effectiveRate > 0 && Number(hierarchyPending.priceUsdt) > 0 && (
                                            <span className="text-[11px] font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                                {formatBs(mulR(Number(hierarchyPending.priceUsdt), effectiveRate))} Bs
                                            </span>
                                        )}
                                        <span className={`text-[10px] font-bold ${pkgUnavailable ? 'text-rose-500' : 'text-slate-500'}`}>
                                            {pkgUnavailable ? (canViewStock ? `No alcanza (quedan ${stockNum})` : 'No alcanza') : `${pkgFactor} uds`}
                                        </span>
                                    </button>
                                </div>
                                );
                            })()}
                            <div className="hidden sm:flex items-center justify-between px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-400">
                                <span>Presiona <kbd className="px-1 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded font-mono text-slate-600 dark:text-slate-300">1</kbd>–<kbd className="px-1 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded font-mono text-slate-600 dark:text-slate-300">{hasCustomSellables ? sellables.length : 2}</kbd> para elegir rápido</span>
                                <span><kbd className="px-1 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded font-mono text-slate-600 dark:text-slate-300">Esc</kbd> cerrar</span>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* ─── POPUP PESAJE: Kg / Litro ─── */}
            {weightPending && (
                <WeightPopup
                    weightPending={weightPending}
                    setWeightPending={setWeightPending}
                    addToCart={addToCart}
                    effectiveRate={effectiveRate}
                    tasaCop={tasaCop}
                />
            )}
        </div>
    );
});

// ─── SUBCOMPONENTE DE PESAJE CON BORRADO AUTOMÁTICO AL PULSAR CLIC ───
function WeightPopup({ weightPending, setWeightPending, addToCart, effectiveRate = 0, tasaCop = 0 }) {
    const [granelUnitMode] = useGranelUnitMode();
    const isGramsMode = granelUnitMode === 'gr_ml';
    const isLiquid = isLiquidProduct(weightPending);

    const defaultQtyStr = getGranelDefaultQty(granelUnitMode);
    const [qty, setQty] = useState(defaultQtyStr);
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const prevQtyRef = useRef(defaultQtyStr);

    // GRANEL-MONEY: venta por monto ("dame 3$ de queso", "dame 5000 Bs de jabón")
    const [amountInput, setAmountInput] = useState('');
    const [amountCurrency, setAmountCurrency] = useState('usd'); // 'usd' | 'bs'

    // Reiniciar valores si cambia el producto a pesar o el modo
    useEffect(() => {
        const initial = getGranelDefaultQty(granelUnitMode);
        setQty(initial);
        setDraft('');
        setIsEditing(false);
        setAmountInput('');
        prevQtyRef.current = initial;
    }, [weightPending?.id, granelUnitMode]);

    // Al hacer clic o foco: borra el número inmediatamente y muestra el anterior como placeholder tenue
    const handleFocus = () => {
        if (isEditing) return;
        prevQtyRef.current = draft || qty || defaultQtyStr;
        setIsEditing(true);
        setDraft('');
    };

    const handleChange = (e) => {
        setDraft(e.target.value);
    };

    const handleBlur = () => {
        setIsEditing(false);
        if (!draft || draft.trim() === '') {
            setQty(prevQtyRef.current);
        } else {
            const parsedRes = parseWeightInput(draft, granelUnitMode);
            if (!parsedRes || parsedRes.canonicalKg <= 0) {
                setQty(prevQtyRef.current);
            } else {
                setQty(String(parsedRes.displayQty));
            }
        }
    };

    const handleStep = (delta) => {
        const raw = isEditing ? draft : qty;
        const parsed = parseWeightInput(raw, granelUnitMode);
        const currentVal = parsed ? parsed.displayQty : (Number(prevQtyRef.current) || (isGramsMode ? 1000 : 1));
        const nextRaw = currentVal + delta;
        const minVal = isGramsMode ? 10 : 0.01;
        const nextVal = isGramsMode ? Math.max(minVal, Math.round(nextRaw)) : Math.max(minVal, parseFloat(nextRaw.toFixed(3)));
        setQty(String(nextVal));
        setDraft(String(nextVal));
    };

    const handleSubmit = () => {
        const raw = isEditing ? draft : qty;
        const parsedRes = parseWeightInput(raw || prevQtyRef.current, granelUnitMode);
        if (parsedRes && parsedRes.canonicalKg > 0) {
            // Toda conversión gr -> kg se realiza antes de guardar: addToCart SIEMPRE recibe Kg/L canónicos
            addToCart(weightPending, parsedRes.canonicalKg);
            setWeightPending(null);
        } else {
            // Entrada inválida: alertar al cajero y restablecer a valor seguro previo
            showToast('Cantidad de pesaje inválida', 'warning');
            setQty(prevQtyRef.current);
            setDraft('');
            setIsEditing(false);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleSubmit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setWeightPending(null);
        }
    };

    const quickOptions = getGranelQuickOptions(weightPending, granelUnitMode);
    const titleText = getGranelTitle(weightPending, granelUnitMode);
    const canonicalUnitLabel = isLiquid ? 'lt' : 'kg';
    const stepDelta = getGranelStep(granelUnitMode);

    // ── GRANEL-MONEY: conversión monto → cantidad con preview en vivo ──
    const pricePerUnit = (weightPending.priceCop && tasaCop > 0)
        ? weightPending.priceCop / tasaCop
        : (parseFloat(weightPending.priceUsdt) || 0);
    const parsedAmount = parseMoneyAmount(amountInput);
    const amountUsdPreview = (parsedAmount != null && amountCurrency === 'bs')
        ? (effectiveRate > 0 ? bsToUsd(parsedAmount, effectiveRate) : null)
        : parsedAmount;
    const qtyPreview = (amountUsdPreview != null && amountUsdPreview > 0 && pricePerUnit > 0)
        ? qtyFromMoneyAmount(amountUsdPreview, 'usd', pricePerUnit, effectiveRate)
        : null;
    const amountHint = (() => {
        if (parsedAmount == null) return null;
        if (amountCurrency === 'bs' && !(effectiveRate > 0)) return 'Configura la tasa de cambio para vender en Bs';
        if (pricePerUnit <= 0) return 'Este producto no tiene precio unitario válido';
        if (qtyPreview == null) return `El monto no alcanza para la unidad mínima`;
        const formattedQty = formatGranelDisplay(qtyPreview, weightPending, granelUnitMode);
        return `= ${formattedQty} · $${formatUsd(amountUsdPreview)}${amountCurrency === 'bs' ? ` (${formatBs(parsedAmount)} Bs)` : ''}`;
    })();

    const handleAddByAmount = () => {
        if (qtyPreview == null) return;
        addToCart(weightPending, qtyPreview);
        setWeightPending(null);
    };

    return (
        <div className="absolute top-full mt-2 left-0 right-0 z-50 bg-white dark:bg-slate-900 border-2 border-amber-200 dark:border-amber-800 rounded-2xl shadow-2xl shadow-amber-500/10 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-100 dark:border-amber-800">
                <div className="flex items-center justify-between">
                    <div>
                        <p className="text-xs font-black text-amber-700 dark:text-amber-300 uppercase tracking-wider">
                            {titleText}
                        </p>
                        <p className="text-[11px] text-amber-500/70 dark:text-amber-400/50 font-medium mt-0.5">
                            {weightPending.name} · ${weightPending.priceUsdt?.toFixed(2)}/{canonicalUnitLabel}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setWeightPending(null)}
                        className="p-1 text-amber-400 hover:text-amber-600 transition-colors"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>
            <div className="p-3 space-y-3">
                {/* Botones rápidos */}
                <div className="grid grid-cols-4 gap-2">
                    {quickOptions.map(opt => (
                        <button
                            key={opt.displayQty}
                            type="button"
                            onClick={() => { addToCart(weightPending, opt.canonicalQty); setWeightPending(null); }}
                            className="py-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-sm font-black text-amber-700 dark:text-amber-300 hover:bg-amber-100 active:scale-95 transition-all"
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                {/* GRANEL-MONEY: venta por monto — "dame 3$ de queso" / "dame 5000 Bs" */}
                <div className="rounded-xl bg-amber-50/70 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/60 p-2 space-y-1.5">
                    <div className="flex items-center gap-2">
                        <div className="flex rounded-lg overflow-hidden border border-amber-200 dark:border-amber-700 shrink-0">
                            <button type="button" onClick={() => setAmountCurrency('usd')}
                                className={`px-3 py-2 text-xs font-black transition-colors ${amountCurrency === 'usd' ? 'bg-amber-500 text-white' : 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-700'}`}>
                                $
                            </button>
                            <button type="button" onClick={() => setAmountCurrency('bs')}
                                className={`px-3 py-2 text-xs font-black transition-colors ${amountCurrency === 'bs' ? 'bg-amber-500 text-white' : 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-700'}`}>
                                Bs
                            </button>
                        </div>
                        <div className="flex-1 min-w-0 flex items-center bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-700 rounded-lg px-2.5">
                            <span className="text-xs font-black text-amber-600 dark:text-amber-400 shrink-0">
                                {amountCurrency === 'bs' ? 'Bs' : '$'}
                            </span>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={amountInput}
                                onChange={(e) => setAmountInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') { e.preventDefault(); handleAddByAmount(); }
                                    else if (e.key === 'Escape') { e.preventDefault(); setWeightPending(null); }
                                }}
                                placeholder={amountCurrency === 'bs' ? 'Ej: 5000' : 'Ej: 3.00'}
                                className="flex-1 min-w-0 bg-transparent text-center py-2 font-bold text-slate-700 dark:text-white outline-none text-sm placeholder:text-slate-400/50"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={handleAddByAmount}
                            disabled={!qtyPreview}
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:bg-amber-200 dark:disabled:bg-amber-900/40 disabled:text-amber-400 dark:disabled:text-amber-700 disabled:cursor-not-allowed text-white rounded-lg font-black text-xs active:scale-95 transition-all shrink-0"
                        >
                            Agregar
                        </button>
                    </div>
                    {amountHint && (
                        <p className={`text-[11px] font-bold text-center ${qtyPreview != null ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                            {amountHint}
                        </p>
                    )}
                </div>
                {/* Input manual con borrado al pulsar clic */}
                <div className="flex gap-2 items-center">
                    <div className="flex-1 flex items-center bg-amber-50 dark:bg-slate-800 border border-amber-200 dark:border-amber-700 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-amber-500/50 transition-all">
                        <button
                            type="button"
                            onClick={() => handleStep(-stepDelta)}
                            className="px-4 py-3 text-amber-600 hover:bg-amber-100/30 active:bg-amber-200/30 transition-colors font-black text-base select-none"
                        >
                            -
                        </button>
                        <input
                            type="text"
                            inputMode="decimal"
                            value={isEditing ? draft : qty}
                            placeholder={prevQtyRef.current || defaultQtyStr}
                            onFocus={handleFocus}
                            onClick={handleFocus}
                            onChange={handleChange}
                            onBlur={handleBlur}
                            onKeyDown={handleKeyDown}
                            autoFocus
                            className="flex-1 bg-transparent text-center py-3 font-bold text-slate-700 dark:text-white outline-none text-sm placeholder:text-slate-400/50"
                        />
                        <button
                            type="button"
                            onClick={() => handleStep(stepDelta)}
                            className="px-4 py-3 text-amber-600 hover:bg-amber-100/30 active:bg-amber-200/30 transition-colors font-black text-base select-none"
                        >
                            +
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        className="px-5 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-sm active:scale-95 transition-all shrink-0 shadow-sm"
                    >
                        Agregar
                    </button>
                </div>
            </div>
        </div>
    );
}

export default SearchBar;


