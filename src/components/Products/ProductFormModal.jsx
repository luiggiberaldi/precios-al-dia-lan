import React, { useState, useEffect } from 'react';
import { Loader2, ShoppingCart } from 'lucide-react';
import { Modal } from '../Modal';
import ProductFormQuick from './ProductFormQuick';
import ProductFormWizard from './ProductFormWizard';
import { showToast } from '../Toast';
import {
    searchProductImages,
    resolveImageChoiceToDataUri,
} from '../../services/productImageSearchService';

export default function ProductFormModal({
    isOpen,
    onClose,
    isEditing,
    editingId = null,
    isSaving = false,

    image, setImage,
    name, setName,
    barcode, setBarcode,
    category, setCategory,
    unit, setUnit,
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

    unitsPerPackage, setUnitsPerPackage,
    sellByUnit, setSellByUnit,
    unitPriceUsd, setUnitPriceUsd,
    unitPriceCop, setUnitPriceCop,

    packagingType, setPackagingType,
    packagingMode, setPackagingMode,
    presentations, setPresentations,
    costSourceLevel, setCostSourceLevel,
    stockByLevel, setStockByLevel,
    stockInLotes, setStockInLotes,
    ivaMode, setIvaMode,
    granelUnit, setGranelUnit,
    effectiveRate,
    copEnabled,
    copPrimary,
    tasaCop,
    isFormShaking,

    handleImageUpload,
    handleSave,
    onSaveAndSell = null,
    categories
}) {
    const [formMode, setFormMode] = useState('quick'); // 'quick' o 'wizard'
    const [wizardStep, setWizardStep] = useState(1);
    const [isSearchingImage, setIsSearchingImage] = useState(false);
    const [selectingImageUri, setSelectingImageUri] = useState('');
    const [imageMatches, setImageMatches] = useState([]);

    const handleLoadImageFromUrl = async (url) => {
        if (!url || !url.trim().startsWith('http')) {
            showToast('Ingresa un enlace de imagen válido', 'warning');
            return;
        }
        setIsSearchingImage(true);
        try {
            const compressed = await resolveImageChoiceToDataUri(url.trim());
            setImage(compressed);
            showToast('¡Imagen cargada y guardada para uso sin internet!', 'success');
        } catch (error) {
            console.error('[LoadImageFromUrl] Error:', error);
            showToast(error?.message || 'No se pudo descargar la imagen', 'error');
        } finally {
            setIsSearchingImage(false);
        }
    };

    const handleAutoSearchImage = async (productName, options = {}) => {
        const cleanName = String(productName || '').trim();
        const cleanBarcode = String(options?.barcode || barcode || '').replace(/\D/g, '');
        const forceWeb = Boolean(options?.forceWeb);
        if (cleanName.length < 2 && cleanBarcode.length < 8) {
            showToast('Escribe el nombre del producto o su código de barras para buscar la foto', 'warning');
            return;
        }
        setIsSearchingImage(true);

        try {
            const matches = await searchProductImages(cleanName, { barcode: cleanBarcode, forceWeb });
            if (matches.length > 0) {
                setImageMatches(matches);
                showToast(
                    forceWeb
                        ? `Encontramos ${matches.length} opciones en internet. Elige la correcta.`
                        : `Se encontraron ${matches.length} opciones de foto. Elige la correcta.`,
                    'info',
                );
            } else {
                setImageMatches([]);
                const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
                showToast(
                    isOffline
                        ? 'Sin internet: solo buscamos en las 1.143 fotos guardadas. Puedes subir una foto o intentar cuando vuelva el internet.'
                        : 'No encontramos foto para este nombre. Prueba con marca y tipo (ej: Harina Pan).',
                    'info',
                );
            }
        } catch (error) {
            console.error('[AutoSearchImage] Error:', error);
            showToast('Error al buscar foto automática del producto', 'error');
        } finally {
            setIsSearchingImage(false);
        }
    };

    const handleSelectImage = async (rawChoice) => {
        setSelectingImageUri(rawChoice);
        try {
            const compressed = await resolveImageChoiceToDataUri(rawChoice);
            setImage(compressed);
            setImageMatches([]);
            showToast('¡Foto lista! Se verá en todas las cajas incluso sin internet.', 'success');
        } catch (err) {
            console.error('[SelectImage] Error:', err);
            setImageMatches((prev) => prev.filter((m) => m.dataUri !== rawChoice));
            showToast(err?.message || 'No se pudo cargar esa foto; elige otra opción.', 'error');
        } finally {
            setSelectingImageUri('');
        }
    };

    // Resetear paso, modo y resultados previos al abrir/cambiar de artículo
    useEffect(() => {
        if (isOpen) {
            setWizardStep(1);
            setFormMode('quick');
            setImageMatches([]);
            setIsSearchingImage(false);
            setSelectingImageUri('');
        }
    }, [isOpen, isEditing, editingId]);

    if (!isOpen) return null;

    // Validación paso a paso
    const canAdvance = () => {
        if (wizardStep === 1) {
            return name && name.trim().length >= 3;
        }
        if (wizardStep === 2) {
            if (packagingMode === 'multilevel') {
                return Array.isArray(presentations) && presentations.length >= 2 && presentations.every((l) => l.level === 1 || (Number(l.containsQty) || 0) >= 2);
            }
            if (packagingType === 'lote') {
                return (parseInt(unitsPerPackage) || 0) > 0;
            }
            return true;
        }
        if (wizardStep === 3) {
            if (packagingMode !== 'granel' && Array.isArray(presentations) && presentations.length > 0) {
                return presentations.some((l) => l.sellable && ((Number(l.priceUsd) || 0) > 0 || (Number(l.priceCop) || 0) > 0));
            }
            return (parseFloat(priceUsd) || 0) > 0 || (parseFloat(priceBs) || 0) > 0 || (parseFloat(priceCop) || 0) > 0;
        }
        return true;
    };

    const wizardDisabledReason = () => {
        if (wizardStep === 1 && !(name && name.trim().length >= 3)) {
            return 'Escribe un nombre de al menos 3 letras para continuar.';
        }
        if (wizardStep === 2 && !canAdvance()) {
            return 'Completa los niveles de empaque (mínimo 2 unidades por nivel).';
        }
        if (wizardStep === 3 && !canAdvance()) {
            return 'Ingresa un precio de venta mayor a 0 para continuar.';
        }
        return '';
    };

    const quickMissingHint = (() => {
        if (!name || !name.trim()) return 'Falta el nombre del producto.';
        const hasValidPrice = (packagingMode !== 'granel' && Array.isArray(presentations) && presentations.length > 0)
            ? presentations.some((l) => l.sellable && ((Number(l.priceUsd) || 0) > 0 || (Number(l.priceCop) || 0) > 0))
            : ((parseFloat(priceUsd) || 0) > 0 || (parseFloat(priceBs) || 0) > 0 || (parseFloat(priceCop) || 0) > 0);
        if (!hasValidPrice) return 'Falta indicar un precio mayor a $0.';
        return '';
    })();

    const saveCtaButton = (
        <div className="space-y-2">
            {quickMissingHint && (
                <p data-testid="product-quick-validation-hint" className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 rounded-xl px-3 py-1.5 text-center">
                    {quickMissingHint}
                </p>
            )}
            <button
                type="button"
                disabled={isSaving}
                onClick={() => { if (!isSaving) handleSave(); }}
                className="w-full min-h-[48px] bg-brand hover:bg-brand-dark disabled:opacity-60 text-white py-3.5 rounded-2xl font-black uppercase tracking-wider shadow-lg shadow-brand/20 active:scale-95 transition-all text-sm cursor-pointer flex items-center justify-center gap-2"
            >
                {isSaving && <Loader2 size={16} className="animate-spin" />}
                {isSaving ? 'Guardando...' : (isEditing ? 'Actualizar Producto' : 'Guardar Producto')}
            </button>
            {!isEditing && typeof onSaveAndSell === 'function' && (
                <button
                    type="button"
                    disabled={isSaving}
                    data-testid="product-save-and-sell-btn"
                    onClick={() => { if (!isSaving) onSaveAndSell(); }}
                    className="w-full min-h-[44px] bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/35 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 disabled:opacity-60 py-2.5 rounded-2xl font-black uppercase tracking-wider active:scale-95 transition-all text-xs cursor-pointer flex items-center justify-center gap-2"
                >
                    <ShoppingCart size={15} aria-hidden="true" />
                    <span>Guardar y vender</span>
                </button>
            )}
        </div>
    );

    const commonProps = {
        editingId,
        image, setImage,
        name, setName,
        barcode, setBarcode,
        category, setCategory,
        unit, setUnit,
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
        unitsPerPackage, setUnitsPerPackage,
        sellByUnit, setSellByUnit,
        unitPriceUsd, setUnitPriceUsd,
        unitPriceCop, setUnitPriceCop,
        packagingType, setPackagingType,
        packagingMode, setPackagingMode,
        presentations, setPresentations,
        costSourceLevel, setCostSourceLevel,
        stockByLevel, setStockByLevel,
        stockInLotes, setStockInLotes,
        granelUnit, setGranelUnit,
        ivaMode, setIvaMode,
        effectiveRate,
        copEnabled,
        copPrimary,
        tasaCop,
        handleImageUpload,
        categories,
        isSearchingImage,
        selectingImageUri,
        handleLoadImageFromUrl,
        handleAutoSearchImage,
        imageMatches,
        setImageMatches,
        handleSelectImage,
        footerAction: saveCtaButton,
        onQuickSubmit: () => { if (!isSaving) handleSave(); },
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isEditing ? 'Editar Producto' : 'Nuevo Producto'}
            size="max-w-md md:max-w-5xl"
            className={isFormShaking ? 'animate-shake border-red-500 shadow-xl shadow-red-500/20' : ''}
        >
            <div className="space-y-4">
                
                {/* ─── TABS / CONMUTADOR DE MODO (Solo si no es edición) ─── */}
                {!isEditing && (
                    <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl mb-4 text-xs font-bold select-none">
                        <button
                            type="button"
                            onClick={() => setFormMode('quick')}
                            className={`flex-1 py-2 rounded-lg transition-all ${
                                formMode === 'quick'
                                    ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                            }`}
                        >
                            Vista Rápida
                        </button>
                        <button
                            type="button"
                            onClick={() => setFormMode('wizard')}
                            className={`flex-1 py-2 rounded-lg transition-all ${
                                formMode === 'wizard'
                                    ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                            }`}
                        >
                            Con Asistente (Pasos)
                        </button>
                    </div>
                )}

                {/* ─── INDICADOR DE PASOS (Solo en Asistente) ─── */}
                {formMode === 'wizard' && (
                    <div className="flex items-start justify-between px-3 sm:px-6 mb-4 select-none">
                        {[
                            { step: 1, label: 'Producto' },
                            { step: 2, label: 'Empaque' },
                            { step: 3, label: 'Precio' },
                            { step: 4, label: 'Stock' },
                        ].map(({ step, label }) => {
                            const isActive = wizardStep === step;
                            const isCompleted = wizardStep > step;
                            return (
                                <React.Fragment key={step}>
                                    <div className="flex flex-col items-center gap-1">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                                            isActive
                                                ? 'bg-emerald-500 text-white ring-4 ring-emerald-500/20'
                                                : isCompleted
                                                ? 'bg-emerald-100 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                        }`}>
                                            {step}
                                        </div>
                                        <span className={`text-[10px] font-bold leading-none ${
                                            isActive
                                                ? 'text-emerald-700 dark:text-emerald-400'
                                                : isCompleted
                                                ? 'text-slate-600 dark:text-slate-300'
                                                : 'text-slate-400 dark:text-slate-500'
                                        }`}>
                                            {label}
                                        </span>
                                    </div>
                                    {step < 4 && (
                                        <div className={`flex-1 h-0.5 mx-2 mt-3.5 transition-all ${
                                            wizardStep > step ? 'bg-emerald-300' : 'bg-slate-200 dark:bg-slate-700'
                                        }`} />
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </div>
                )}

                {/* ─── RENDERING DE FORMULARIO SEGÚN MODO ─── */}
                {formMode === 'quick' ? (
                    <ProductFormQuick {...commonProps} />
                ) : (
                    <ProductFormWizard wizardStep={wizardStep} {...commonProps} />
                )}

                {/* ─── BOTONES DE ACCIÓN / NAVEGACIÓN (fijos abajo en móvil) ─── */}
                {formMode === 'quick' ? (
                    <div className="lg:hidden sticky bottom-0 -mx-4 sm:-mx-6 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 z-20">
                        {saveCtaButton}
                    </div>
                ) : (
                    <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 space-y-2 z-20">
                        {wizardStep < 4 && wizardDisabledReason() && (
                            <p data-testid="wizard-step-hint" className="text-xs font-semibold text-amber-700 dark:text-amber-300 text-center">
                                {wizardDisabledReason()}
                            </p>
                        )}
                        <div className="flex gap-3">
                        {wizardStep > 1 && (
                            <button
                                type="button"
                                onClick={() => setWizardStep(prev => prev - 1)}
                                className="flex-1 py-4 rounded-2xl font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 active:scale-95 transition-all text-sm border border-slate-200 dark:border-slate-700"
                            >
                                Atrás
                            </button>
                        )}
                        {wizardStep < 4 ? (
                            <button
                                type="button"
                                disabled={!canAdvance()}
                                onClick={() => setWizardStep(prev => prev + 1)}
                                className="flex-[2] py-4 rounded-2xl font-black bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 text-white disabled:text-slate-500 active:scale-95 transition-all text-sm shadow-lg shadow-emerald-500/10"
                            >
                                Siguiente
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => { if (!isSaving) handleSave(); }}
                                className="flex-[2] py-4 rounded-2xl font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white active:scale-95 transition-all text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2"
                            >
                                {isSaving && <Loader2 size={16} className="animate-spin" />}
                                {isSaving ? 'Guardando...' : 'Guardar Producto'}
                            </button>
                        )}
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
