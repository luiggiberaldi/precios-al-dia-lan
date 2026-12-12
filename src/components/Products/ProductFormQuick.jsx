import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Eye, CheckCircle, SlidersHorizontal, Camera, Sparkles, X, Layers, Banknote, Boxes } from 'lucide-react';
import { useGranelUnitMode } from '../../utils/granel';
import { computeFactorToBase } from '../../utils/presentations';
import { formatBs } from '../../utils/calculatorUtils';
import SimilarNameHint from './SimilarNameHint';
import ProductIdentitySection from './form/ProductIdentitySection';
import AutoPhotoGallery from './form/AutoPhotoGallery';
import PresentationHierarchyBuilder from './form/PresentationHierarchyBuilder';
import PricingLevelsMatrix from './form/PricingLevelsMatrix';
import StockBreakdownInput from './form/StockBreakdownInput';
import ProductLivePreviewPanel from './form/ProductLivePreviewPanel';
import { usePresentationFormSync } from './form/usePresentationFormSync';
import SmartImage from '../SmartImage';
import { showToast } from '../Toast';

export default function ProductFormQuick(props) {
    const {
        editingId = null,
        image, setImage,
        name, setName,
        barcode, setBarcode,
        category, setCategory,
        priceUsd, handlePriceUsdChange,
        priceBs, handlePriceBsChange,
        pricingMode, setPricingMode,
        priceBsUsdRef, setPriceBsUsdRef,
        handlePriceCopChange,
        priceCop,
        costUsd, handleCostUsdChange,
        costBs, handleCostBsChange,
        costCop, handleCostCopChange,
        costFactor, handleCostFactorChange,
        stock, setStock,
        lowStockAlert, setLowStockAlert,
        ivaMode, setIvaMode,
        granelUnit, setGranelUnit,
        effectiveRate,
        copEnabled,
        copPrimary,
        tasaCop,
        handleImageUpload,
        categories,
        isSearchingImage,
        selectingImageUri = '',
        handleAutoSearchImage,
        imageMatches,
        setImageMatches,
        handleSelectImage,
        footerAction = null,
        onQuickSubmit = null,
    } = props;

    const compactFileInputRef = useRef(null);

    const [granelMode] = useGranelUnitMode();
    const [showMobilePreview, setShowMobilePreview] = useState(false);

    const {
        packagingMode,
        presentations,
        costSourceLevel,
        stockByLevel,
        setStockByLevel,
        handleSelectMode,
        handleChangePresentations,
        handleChangeCostSourceLevel,
    } = usePresentationFormSync(props);

    const isCompactEligible = !editingId && packagingMode === 'simple';
    const [showMoreOptions, setShowMoreOptions] = useState(() => !isCompactEligible);
    const [quickPriceDraft, setQuickPriceDraft] = useState(null);
    const [openMobileSections, setOpenMobileSections] = useState(() => ({
        packaging: packagingMode !== 'simple',
        pricing: true,
        stock: Boolean(editingId),
    }));

    useEffect(() => {
        if (!isCompactEligible) {
            setShowMoreOptions(true);
        }
        if (packagingMode !== 'simple') {
            setOpenMobileSections((prev) => (prev.packaging ? prev : { ...prev, packaging: true }));
        }
        if (editingId) {
            setOpenMobileSections((prev) => (prev.stock ? prev : { ...prev, stock: true }));
        }
    }, [editingId, isCompactEligible, packagingMode]);

    const toggleMobileSection = (key) => {
        setOpenMobileSections((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const packagingSummary = packagingMode === 'granel'
        ? `A granel (${granelUnit || 'kg'})`
        : packagingMode === 'multilevel'
            ? `Presentaciones (${Array.isArray(presentations) ? presentations.length : 2} niveles)`
            : 'Unidad simple (1:1)';

    const pricingSummary = (() => {
        const p = Number(priceUsd) || 0;
        const c = Number(costUsd) || 0;
        if (p > 0 && c > 0) return `Costo $${c.toFixed(2)} · Venta $${p.toFixed(2)}`;
        if (p > 0) return `Venta $${p.toFixed(2)}`;
        return 'Sin precio';
    })();

    const stockSummary = (() => {
        const st = Number(stock) || 0;
        const al = Number(lowStockAlert) || 0;
        return `${st} uds · Alerta ${al}`;
    })();

    const useCompactView = isCompactEligible && !showMoreOptions;
    const isCopPrimaryMode = Boolean(copEnabled && copPrimary && tasaCop > 0);
    const safeRate = effectiveRate > 0 ? effectiveRate : 1;

    const handleQuickPriceChange = (rawVal) => {
        setQuickPriceDraft(rawVal);
        const cleaned = String(rawVal).replace(/,/g, '.');
        const parsed = cleaned === '' ? null : Number(cleaned);
        const validNum = parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        const levels = computeFactorToBase(presentations);
        const baseId = levels[0]?.id || 'unit';

        if (isCopPrimaryMode) {
            const nextUsd = validNum !== null ? Number((validNum / tasaCop).toFixed(4)) : null;
            const nextLevels = levels.map((l) => (
                l.id === baseId ? { ...l, priceCop: validNum, priceUsd: nextUsd } : l
            ));
            handleChangePresentations(nextLevels);
            handlePriceCopChange?.(rawVal);
            return;
        }

        const nextLevels = levels.map((l) => (
            l.id === baseId
                ? {
                    ...l,
                    priceUsd: validNum,
                    priceCop: copEnabled && tasaCop > 0 && validNum !== null ? Math.round(validNum * tasaCop) : (validNum === null ? null : l.priceCop),
                }
                : l
        ));
        handleChangePresentations(nextLevels);
        handlePriceUsdChange?.(rawVal);
    };

    const displayedQuickPrice = quickPriceDraft !== null
        ? quickPriceDraft
        : (isCopPrimaryMode ? (priceCop || '') : (priceUsd || ''));

    const quickUsdNum = isCopPrimaryMode
        ? ((parseFloat(String(displayedQuickPrice).replace(',', '.')) || 0) / (tasaCop || 1))
        : (parseFloat(String(displayedQuickPrice).replace(',', '.')) || 0);

    const handleQuickKeyDown = (e) => {
        if (e.key === 'Enter' && onQuickSubmit && name?.trim() && quickUsdNum > 0) {
            e.preventDefault();
            onQuickSubmit();
        }
    };

    const previewNode = (
        <ProductLivePreviewPanel
            name={name}
            barcode={barcode}
            image={image}
            packagingMode={packagingMode}
            presentations={presentations}
            stock={stock}
            stockByLevel={stockByLevel}
            priceUsd={priceUsd}
            effectiveRate={effectiveRate}
            copEnabled={copEnabled}
            copPrimary={copPrimary}
            tasaCop={tasaCop}
        />
    );

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Columna izquierda: formulario modular progresivo */}
            <div className="lg:col-span-7 space-y-5">
                {useCompactView ? (
                    <section className="space-y-4" aria-label="Datos esenciales del producto" data-testid="product-quick-essentials">
                        {/* Foto rápida + Nombre principal */}
                        <div className="flex items-start gap-3">
                            <div className="shrink-0 flex flex-col gap-1.5">
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => compactFileInputRef.current?.click()}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            compactFileInputRef.current?.click();
                                        }
                                    }}
                                    aria-label="Subir foto local del producto"
                                    className="w-[76px] h-[76px] bg-surface-50 dark:bg-surface-800 border-2 border-dashed border-surface-300 dark:border-surface-700 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 transition-colors relative overflow-hidden p-1 text-center"
                                >
                                    {image ? (
                                        <SmartImage
                                            src={image}
                                            product={{ image }}
                                            alt={name || 'Foto del producto'}
                                            className="w-full h-full object-cover rounded-xl"
                                        />
                                    ) : (
                                        <>
                                            <Camera size={18} className="text-surface-400 mb-0.5" aria-hidden="true" />
                                            <span className="text-[10px] font-bold text-surface-500 leading-tight">Foto</span>
                                        </>
                                    )}
                                    <input
                                        type="file"
                                        ref={compactFileInputRef}
                                        className="hidden"
                                        accept="image/*"
                                        onChange={handleImageUpload}
                                        aria-label="Seleccionar archivo de imagen"
                                    />
                                    {image && (
                                        <button
                                            type="button"
                                            aria-label="Quitar foto"
                                            onClick={(e) => { e.stopPropagation(); setImage(''); }}
                                            className="absolute top-1 right-1 min-w-6 min-h-6 w-6 h-6 bg-black/70 hover:bg-black/85 text-white rounded-full flex items-center justify-center cursor-pointer"
                                        >
                                            <X size={12} aria-hidden="true" />
                                        </button>
                                    )}
                                </div>
                                {typeof handleAutoSearchImage === 'function' && (
                                    <button
                                        type="button"
                                        data-testid="quick-auto-photo-btn"
                                        disabled={isSearchingImage || Boolean(selectingImageUri)}
                                        onClick={() => {
                                            const cleanName = String(name || '').trim();
                                            const cleanCode = String(barcode || '').replace(/\D/g, '');
                                            if (cleanName.length < 2 && cleanCode.length < 8) {
                                                showToast('Escribe el nombre del producto para buscar su foto', 'warning');
                                                return;
                                            }
                                            handleAutoSearchImage(cleanName, { barcode: cleanCode });
                                        }}
                                        className="min-h-[44px] px-2 rounded-xl border border-brand/35 dark:border-brand/45 bg-brand/10 dark:bg-brand/15 hover:bg-brand/20 text-brand-dark dark:text-brand text-[10px] font-black uppercase tracking-wide flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-60"
                                    >
                                        {isSearchingImage ? (
                                            <span className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-brand border-t-transparent" />
                                        ) : (
                                            <Sparkles size={12} aria-hidden="true" />
                                        )}
                                        <span>{isSearchingImage ? 'Buscando' : 'Auto-foto'}</span>
                                    </button>
                                )}
                            </div>

                            <div className="flex-1 min-w-0">
                                <label htmlFor="product-name-input" className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 mb-1 block uppercase tracking-wide">
                                    Nombre del Artículo
                                </label>
                                <div className="relative">
                                    <input
                                        id="product-name-input"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        autoFocus
                                        placeholder="Ej: Harina PAN 1kg"
                                        className="w-full min-h-[46px] bg-surface-50 dark:bg-surface-800 px-3.5 py-2.5 pr-10 rounded-xl font-bold text-surface-800 dark:text-white border border-surface-200 dark:border-surface-700 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 capitalize text-sm sm:text-base transition-all"
                                    />
                                    {name && name.trim().length >= 3 && (
                                        <CheckCircle size={18} aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-500" />
                                    )}
                                </div>
                                <SimilarNameHint name={name} exceptId={editingId} />
                            </div>
                        </div>

                        <AutoPhotoGallery
                            productName={name}
                            barcode={barcode}
                            matches={imageMatches}
                            isSearching={isSearchingImage}
                            selectingUri={selectingImageUri}
                            onSearch={handleAutoSearchImage}
                            onSelect={handleSelectImage}
                            onClose={() => setImageMatches?.([])}
                        />

                        {/* Precio de venta + Stock inicial lado a lado (sin scroll) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div>
                                <label htmlFor="product-quick-price" className="text-xs font-bold text-emerald-700 dark:text-emerald-400 ml-1 mb-1 block uppercase tracking-wide">
                                    {isCopPrimaryMode ? 'Precio de Venta (COP)' : 'Precio de Venta ($)'}
                                </label>
                                <div className="relative">
                                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-emerald-600 dark:text-emerald-400">
                                        {isCopPrimaryMode ? 'COP' : '$'}
                                    </span>
                                    <input
                                        id="product-quick-price"
                                        data-testid="product-quick-price-input"
                                        type="number"
                                        step="any"
                                        min="0"
                                        inputMode="decimal"
                                        value={displayedQuickPrice}
                                        onChange={(e) => handleQuickPriceChange(e.target.value)}
                                        onBlur={() => setQuickPriceDraft(null)}
                                        onKeyDown={handleQuickKeyDown}
                                        placeholder={isCopPrimaryMode ? '5000' : '0.00'}
                                        className={`w-full min-h-[46px] bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 ${isCopPrimaryMode ? 'pl-12' : 'pl-8'} rounded-xl font-mono font-black text-base text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 tabular-nums`}
                                    />
                                </div>
                                {quickUsdNum > 0 && effectiveRate > 0 && (
                                    <p className="text-[11px] font-mono font-bold text-brand mt-1 ml-1 tabular-nums">
                                        ≈ {formatBs(quickUsdNum * safeRate)} Bs
                                    </p>
                                )}
                            </div>

                            <div>
                                <label htmlFor="product-stock-single" className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 mb-1 block uppercase tracking-wide">
                                    Existencia Inicial (Unidades)
                                </label>
                                <input
                                    id="product-stock-single"
                                    data-testid="product-quick-stock-input"
                                    type="number"
                                    step="1"
                                    min="0"
                                    inputMode="numeric"
                                    value={stock}
                                    onChange={(e) => setStock(e.target.value)}
                                    onKeyDown={handleQuickKeyDown}
                                    placeholder="Ej: 10"
                                    className="w-full min-h-[46px] bg-surface-50 dark:bg-surface-800 px-3.5 py-2.5 rounded-xl font-mono font-bold text-base text-surface-800 dark:text-white border border-surface-200 dark:border-surface-700 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 tabular-nums"
                                />
                                <div className="flex gap-1.5 mt-1.5">
                                    {[1, 5, 10, 24].map((n) => (
                                        <button
                                            key={n}
                                            type="button"
                                            data-testid={`quick-stock-add-${n}`}
                                            onClick={() => {
                                                const current = Math.max(0, Math.round(Number(stock) || 0));
                                                setStock(String(current + n));
                                            }}
                                            className="flex-1 min-h-[40px] py-1.5 rounded-xl text-xs font-black bg-surface-100 dark:bg-surface-800 hover:bg-brand/10 hover:text-brand text-surface-700 dark:text-surface-200 transition-colors cursor-pointer active:scale-95"
                                        >
                                            +{n}
                                        </button>
                                    ))}
                                    {(Number(stock) || 0) > 0 && (
                                        <button
                                            type="button"
                                            aria-label="Limpiar existencia"
                                            title="Limpiar existencia"
                                            onClick={() => setStock('')}
                                            className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold bg-surface-100 dark:bg-surface-800 hover:bg-rose-50 hover:text-rose-600 text-surface-400 transition-colors cursor-pointer"
                                        >
                                            <X size={14} aria-hidden="true" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Botón para desplegar el formulario completo */}
                        <button
                            type="button"
                            data-testid="product-more-options-toggle"
                            onClick={() => {
                                setQuickPriceDraft(null);
                                setShowMoreOptions(true);
                            }}
                            className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-surface-300 dark:border-surface-700 bg-surface-50/70 dark:bg-surface-800/40 hover:border-brand/50 hover:bg-brand/5 text-left transition-colors cursor-pointer"
                        >
                            <span className="flex items-center gap-2 text-xs font-bold text-surface-600 dark:text-surface-300">
                                <SlidersHorizontal size={14} className="text-brand shrink-0" aria-hidden="true" />
                                <span>Más opciones (foto, código, categoría, costo, presentaciones)</span>
                            </span>
                            <ChevronDown size={15} className="text-surface-400 shrink-0" aria-hidden="true" />
                        </button>
                    </section>
                ) : (
                    <>
                        {isCompactEligible && (
                            <div className="flex justify-end -mb-1">
                                <button
                                    type="button"
                                    data-testid="product-less-options-toggle"
                                    onClick={() => setShowMoreOptions(false)}
                                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand/25 bg-brand/5 hover:bg-brand/10 text-xs font-bold text-brand dark:text-brand transition-colors cursor-pointer"
                                >
                                    <ChevronUp size={14} aria-hidden="true" />
                                    <span>Volver a vista compacta</span>
                                </button>
                            </div>
                        )}
                        <ProductIdentitySection
                            editingId={editingId}
                            image={image} setImage={setImage}
                            name={name} setName={setName}
                            barcode={barcode} setBarcode={setBarcode}
                            category={category} setCategory={setCategory}
                            categories={categories}
                            ivaMode={ivaMode} setIvaMode={setIvaMode}
                            handleImageUpload={handleImageUpload}
                            isSearchingImage={isSearchingImage}
                            selectingImageUri={selectingImageUri}
                            handleAutoSearchImage={handleAutoSearchImage}
                            imageMatches={imageMatches}
                            setImageMatches={setImageMatches}
                            handleSelectImage={handleSelectImage}
                        />

                        <MobileSectionAccordion
                            title="Modo de venta"
                            summary={packagingSummary}
                            icon={Layers}
                            isOpen={openMobileSections.packaging}
                            onToggle={() => toggleMobileSection('packaging')}
                            testId="mobile-accordion-packaging"
                        >
                            <PresentationHierarchyBuilder
                                editingId={editingId}
                                packagingMode={packagingMode}
                                onSelectMode={handleSelectMode}
                                presentations={presentations}
                                onChangePresentations={handleChangePresentations}
                                granelUnit={granelUnit}
                                setGranelUnit={setGranelUnit}
                                granelMode={granelMode}
                            />
                        </MobileSectionAccordion>

                        <MobileSectionAccordion
                            title="Costo y precios en Caja"
                            summary={pricingSummary}
                            icon={Banknote}
                            isOpen={openMobileSections.pricing}
                            onToggle={() => toggleMobileSection('pricing')}
                            testId="mobile-accordion-pricing"
                        >
                            <PricingLevelsMatrix
                                packagingMode={packagingMode}
                                presentations={presentations}
                                onChangePresentations={handleChangePresentations}
                                costSourceLevel={costSourceLevel}
                                onChangeCostSourceLevel={handleChangeCostSourceLevel}
                                priceUsd={priceUsd} handlePriceUsdChange={handlePriceUsdChange}
                                priceBs={priceBs} handlePriceBsChange={handlePriceBsChange}
                                priceCop={priceCop} handlePriceCopChange={handlePriceCopChange}
                                pricingMode={pricingMode} setPricingMode={setPricingMode}
                                priceBsUsdRef={priceBsUsdRef} setPriceBsUsdRef={setPriceBsUsdRef}
                                costUsd={costUsd} handleCostUsdChange={handleCostUsdChange}
                                costBs={costBs} handleCostBsChange={handleCostBsChange}
                                costCop={costCop} handleCostCopChange={handleCostCopChange}
                                costFactor={costFactor} handleCostFactorChange={handleCostFactorChange}
                                effectiveRate={effectiveRate}
                                copEnabled={copEnabled}
                                copPrimary={copPrimary}
                                tasaCop={tasaCop}
                                ivaMode={ivaMode}
                                granelUnit={granelUnit}
                            />
                        </MobileSectionAccordion>

                        <MobileSectionAccordion
                            title="Existencia y alerta mínima"
                            summary={stockSummary}
                            icon={Boxes}
                            isOpen={openMobileSections.stock}
                            onToggle={() => toggleMobileSection('stock')}
                            testId="mobile-accordion-stock"
                        >
                            <StockBreakdownInput
                                packagingMode={packagingMode}
                                presentations={presentations}
                                stock={stock}
                                setStock={setStock}
                                stockByLevel={stockByLevel}
                                setStockByLevel={setStockByLevel}
                                lowStockAlert={lowStockAlert}
                                setLowStockAlert={setLowStockAlert}
                                granelUnit={granelUnit}
                                granelMode={granelMode}
                            />
                        </MobileSectionAccordion>
                    </>
                )}

                {/* Acordeón móvil de Vista Previa */}
                <div className="lg:hidden border border-surface-200 dark:border-surface-800 rounded-2xl overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowMobilePreview(!showMobilePreview)}
                        className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 bg-surface-50 dark:bg-surface-800/60 text-xs font-bold text-surface-600 dark:text-surface-300 cursor-pointer"
                    >
                        <span className="flex items-center gap-1.5">
                            <Eye size={14} aria-hidden="true" /> Así se verá en Caja
                        </span>
                        {showMobilePreview ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
                    </button>
                    {showMobilePreview && <div className="p-2">{previewNode}</div>}
                </div>
            </div>

            {/* Columna derecha sticky (desktop): vista previa viva + CTA primario */}
            <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-2 space-y-4">
                {previewNode}
                {footerAction}
            </div>
        </div>
    );
}

function MobileSectionAccordion({ title, summary, icon: Icon, isOpen, onToggle, testId, children }) {
    return (
        <div className="border-t border-surface-200 dark:border-surface-800 pt-3 lg:pt-4">
            <button
                type="button"
                data-testid={testId}
                aria-expanded={isOpen}
                onClick={onToggle}
                className="lg:hidden w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-800/60 border border-surface-200/80 dark:border-surface-700/70 text-left cursor-pointer transition-colors hover:border-brand/40"
            >
                <span className="flex items-center gap-2 min-w-0">
                    {Icon && <Icon size={14} className="text-brand shrink-0" aria-hidden="true" />}
                    <span className="text-xs font-black text-surface-700 dark:text-surface-200 truncate">{title}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-bold text-surface-500 dark:text-surface-400 max-w-[140px] truncate">{summary}</span>
                    {isOpen ? <ChevronUp size={15} className="text-surface-400" aria-hidden="true" /> : <ChevronDown size={15} className="text-surface-400" aria-hidden="true" />}
                </span>
            </button>
            <div className={isOpen ? 'pt-3 lg:pt-0' : 'hidden lg:block'}>
                {children}
            </div>
        </div>
    );
}
