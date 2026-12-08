import React, { useState, useEffect } from 'react';
import { Modal } from '../Modal';
import ProductFormQuick from '../Products/ProductFormQuick';
import { useProductContext } from '../../context/ProductContext';
import { buildProductPayload, derivePricingFromEdit, roundDerivedPrice, formatPriceUsdInput } from '../../utils/productProcessor';
import { buildPresetPresentations, validatePresentationCoherence } from '../../utils/presentations';
import { prepareProductFormState } from '../../hooks/useProductForm';
import { getGranelUnitMode } from '../../utils/granel';
import { showToast } from '../Toast';
import { findOtherProductWithCode } from '../../utils/barcodeAssign';
import {
    searchProductImages,
    resolveImageChoiceToDataUri,
} from '../../services/productImageSearchService';
import { Save } from 'lucide-react';
import { SUPERVISOR_REMOTE_PRODUCTS_ENABLED } from '../../config/supervisorPolicy';
import { sendSupervisorCommand } from '../../services/supervisorCommandService';
import { trackSupervisorCommand } from '../../services/supervisorCommandTracker';
import { reportSupervisorCommandOutcome } from '../../services/supervisorCommandDiagnostics';
import { buildProductRevision, extractEditableProductPatch } from '../../services/supervisorContracts';

export default function RemoteProductFormModal({ isOpen, onClose, targetDeviceId, productToEdit = null, remoteAvailable = true, onOptimisticEcho = null }) {
    const { products = [], categories, effectiveRate: bcvRate, copEnabled, copPrimary, tasaCop } = useProductContext();

    // Form fields
    const [name, setName] = useState('');
    const [barcode, setBarcode] = useState('');
    const [category, setCategory] = useState('General');
    const [priceUsd, setPriceUsd] = useState('');
    const [priceBs, setPriceBs] = useState('');
    const [priceCop, setPriceCop] = useState('');
    const [pricingMode, setPricingMode] = useState('tasa_dia');
    const [priceBsUsdRef, setPriceBsUsdRef] = useState('');
    const [ivaMode, setIvaMode] = useState('');

    const [costUsd, setCostUsd] = useState('');
    const [costBs, setCostBs] = useState('');
    const [costCop, setCostCop] = useState('');
    // Factor de costo (igual que en la caja): Costo = Precio × factor.
    // Costo fijo: el % recalcula el precio y el precio recalcula el %.
    const [costFactor, setCostFactor] = useState('');

    const [stock, setStock] = useState('');
    const [lowStockAlert, setLowStockAlert] = useState('5');
    const [image, setImage] = useState(null);

    const [packagingType, setPackagingType] = useState('suelto');
    const [packagingMode, setPackagingMode] = useState('simple');
    const [presentations, setPresentations] = useState(() => buildPresetPresentations('simple'));
    const [costSourceLevel, setCostSourceLevel] = useState('unit');
    const [stockByLevel, setStockByLevel] = useState({ unit: 0 });
    const [unitsPerPackage, setUnitsPerPackage] = useState('1');
    const [stockInLotes, setStockInLotes] = useState('');
    const [granelUnit, setGranelUnit] = useState('kg');
    const [sellByUnit, setSellByUnit] = useState(false);
    const [unitPriceUsd, setUnitPriceUsd] = useState('');
    const [unitPriceCop, setUnitPriceCop] = useState('');

    const [isSearchingImage, setIsSearchingImage] = useState(false);
    const [selectingImageUri, setSelectingImageUri] = useState('');
    const [imageMatches, setImageMatches] = useState([]);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (productToEdit) {
            const formState = prepareProductFormState(productToEdit, bcvRate);
            setName(formState.name || '');
            setBarcode(formState.barcode || '');
            setCategory(formState.category || 'General');
            setPriceUsd(formState.priceUsd || '');
            setPriceBs(formState.priceBs || '');
            setPriceCop(productToEdit.priceCop != null ? String(productToEdit.priceCop) : '');
            setPricingMode(formState.pricingMode || 'tasa_dia');
            setPriceBsUsdRef(formState.priceBsUsdRef || '');
            setIvaMode(productToEdit.ivaRate === 0 ? 'exento' : '');

            setCostUsd(formState.costUsd || '');
            setCostBs(formState.costBs || '');
            setCostCop(productToEdit.costCop != null ? String(productToEdit.costCop) : '');
            setCostFactor(formState.costFactor != null ? String(formState.costFactor) : '');

            setStock(formState.stock !== undefined && formState.stock !== null ? String(formState.stock) : '0');
            setLowStockAlert(String(formState.lowStockAlert ?? 5));
            setImage(formState.image || null);
            setImageMatches([]);
            setIsSearchingImage(false);

            setPackagingType(formState.packagingType || 'suelto');
            setPackagingMode(formState.packagingMode || 'simple');
            setPresentations(Array.isArray(formState.presentations) ? formState.presentations : buildPresetPresentations('simple'));
            setCostSourceLevel(formState.costSourceLevel || 'unit');
            setStockByLevel(formState.stockByLevel || { unit: 0 });
            setUnitsPerPackage(formState.unitsPerPackage != null ? String(formState.unitsPerPackage) : '1');
            setStockInLotes(formState.stockInLotes != null ? String(formState.stockInLotes) : '0');
            setGranelUnit(formState.granelUnit || 'kg');
            setSellByUnit(Boolean(formState.sellByUnit));
            setUnitPriceUsd(formState.unitPriceUsd != null ? String(formState.unitPriceUsd) : '');
            setUnitPriceCop(productToEdit.unitPriceCop != null ? String(productToEdit.unitPriceCop) : '');
        } else {
            setName('');
            setBarcode('');
            setCategory('General');
            setPriceUsd('');
            setPriceBs('');
            setPriceCop('');
            setPricingMode('tasa_dia');
            setPriceBsUsdRef('');
            setIvaMode('');

            setCostUsd('');
            setCostBs('');
            setCostCop('');
            setCostFactor('');

            setStock('');
            setLowStockAlert('5');
            setImage(null);
            setImageMatches([]);
            setIsSearchingImage(false);

            setPackagingType('suelto');
            setPackagingMode('simple');
            setPresentations(buildPresetPresentations('simple'));
            setCostSourceLevel('unit');
            setStockByLevel({ unit: 0 });
            setUnitsPerPackage('1');
            setStockInLotes('');
            setGranelUnit('kg');
            setSellByUnit(false);
            setUnitPriceUsd('');
            setUnitPriceCop('');
        }
    }, [productToEdit, isOpen]);

    if (!isOpen) return null;

    // ─── Factor de costo: misma lógica que la caja ───
    // Costo fijo: el % recalcula el precio y el precio recalcula el % (ver derivePricingFromEdit).
    const applyPricingRule = (editedField, cost, price, factor) => {
        const result = derivePricingFromEdit(editedField, { cost, price, factor });
        if (!result.field) return;

        if (result.field === 'factor') {
            setCostFactor(result.value.toFixed(3));
        } else if (result.field === 'price') {
            // El precio se guarda a centavos: se muestra el precio, los Bs y el margen REALES tras redondear.
            const { price: sellPrice, factor: realFactor } = roundDerivedPrice(result.value, cost, factor);
            setPriceUsd(formatPriceUsdInput(sellPrice));
            if (bcvRate > 0) setPriceBs((sellPrice * bcvRate).toFixed(2));
            if (realFactor !== null) setCostFactor(realFactor.toFixed(3));
        } else {
            setCostUsd(result.value.toFixed(2));
            if (bcvRate > 0) setCostBs((result.value * bcvRate).toFixed(2));
        }
    };

    // Handlers for currency conversions
    const handlePriceUsdChange = (val) => {
        setPriceUsd(val);
        const usd = parseFloat(val) || 0;
        if (bcvRate > 0 && val) {
            const calculatedBs = (usd * bcvRate).toFixed(2);
            setPriceBs(calculatedBs);
        } else {
            setPriceBs('');
        }
        if (!val || usd <= 0) return;
        applyPricingRule('price', parseFloat(costUsd) || 0, usd, parseFloat(costFactor) || 0);
    };

    const handlePriceBsChange = (val) => {
        setPriceBs(val);
        const amountBs = parseFloat(val) || 0;
        if (bcvRate > 0 && val) {
            setPriceUsd(formatPriceUsdInput(amountBs / bcvRate));
        } else {
            setPriceUsd('');
        }
        if (!val || amountBs <= 0 || bcvRate <= 0) return;
        applyPricingRule('price', parseFloat(costUsd) || 0, amountBs / bcvRate, parseFloat(costFactor) || 0);
    };

    const handlePriceCopChange = (val) => {
        setPriceCop(val);
    };

    const handleCostUsdChange = (val) => {
        setCostUsd(val);
        const usd = parseFloat(val) || 0;
        if (bcvRate > 0 && val) {
            setCostBs((usd * bcvRate).toFixed(2));
        } else {
            setCostBs('');
        }
        if (!val || usd <= 0) return;
        applyPricingRule('cost', usd, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostBsChange = (val) => {
        setCostBs(val);
        const amountBs = parseFloat(val) || 0;
        if (bcvRate > 0 && val) {
            setCostUsd((amountBs / bcvRate).toFixed(2));
        } else {
            setCostUsd('');
        }
        if (!val || amountBs <= 0 || bcvRate <= 0) return;
        applyPricingRule('cost', amountBs / bcvRate, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostCopChange = (val) => {
        setCostCop(val);
    };

    const handleCostFactorChange = (val) => {
        setCostFactor(val);
        const factor = parseFloat(val) || 0;
        if (factor > 0) {
            applyPricingRule('factor', parseFloat(costUsd) || 0, parseFloat(priceUsd) || 0, factor);
        }
    };

    // Límite visible de la foto que viaja dentro del comando (data URL base64).
    const MAX_REMOTE_IMAGE_BYTES = 1024 * 1024;

    const handleImageUpload = (e) => {
        const file = e.target.files?.[0];
        if (file) {
            // Se mide el Blob antes de convertirlo: base64 aumenta ~33% el tamaño.
            if (file.size > MAX_REMOTE_IMAGE_BYTES) {
                showToast(`La imagen supera ${MAX_REMOTE_IMAGE_BYTES / (1024 * 1024)} MB; elige una más liviana`, 'warning');
                e.target.value = '';
                return;
            }
            const reader = new FileReader();
            reader.onloadend = () => setImage(reader.result);
            reader.readAsDataURL(file);
        }
    };

    // Convertir cualquier foto elegida o enlace externo a WebP liviano (~20 KB)
    // para que viaje autorizada dentro del comando remoto a la caja (< 1 MB)
    // y no se pierda por depender de una URL externa.
    const handleLoadImageFromUrl = async (url) => {
        const trimmedUrl = typeof url === 'string' ? url.trim() : '';
        if (!trimmedUrl.startsWith('http')) {
            showToast('Ingresa un enlace de imagen válido', 'warning');
            return;
        }
        setIsSearchingImage(true);
        try {
            const compressed = await resolveImageChoiceToDataUri(trimmedUrl);
            setImage(compressed);
            showToast('Imagen cargada correctamente', 'success');
        } catch (err) {
            console.error('[RemoteProductImage] Error cargando enlace:', err);
            showToast(err?.message || 'No se pudo descargar la imagen', 'error');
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
                showToast(`Encontramos ${matches.length} fotos. Elige la correcta.`, 'info');
            } else {
                setImageMatches([]);
                const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
                showToast(
                    isOffline
                        ? 'Sin internet: solo buscamos en las 1.143 fotos guardadas.'
                        : 'No encontramos una foto para este producto. Prueba con marca y tipo.',
                    'info',
                );
            }
        } catch (error) {
            console.error('[RemoteProductImage] Error buscando foto:', error);
            showToast(error?.message || 'No se pudo buscar la foto automáticamente', 'error');
        } finally {
            setIsSearchingImage(false);
        }
    };

    const handleSelectImage = async (imageUrl) => {
        if (!imageUrl) return;
        setSelectingImageUri(imageUrl);
        try {
            const compressed = await resolveImageChoiceToDataUri(imageUrl);
            setImage(compressed);
            setImageMatches([]);
            showToast('Foto seleccionada', 'success');
        } catch (err) {
            console.error('[RemoteProductImage] Error seleccionando foto:', err);
            setImageMatches((prev) => prev.filter((m) => m.dataUri !== imageUrl));
            showToast(err?.message || 'No se pudo procesar la foto elegida', 'error');
        } finally {
            setSelectingImageUri('');
        }
    };

    const handleSubmit = async (e) => {
        if (e) e.preventDefault();

        if (!remoteAvailable) {
            showToast('La caja está desconectada; no se puede enviar la orden', 'warning');
            return;
        }

        if (!SUPERVISOR_REMOTE_PRODUCTS_ENABLED) {
            showToast('La edición remota de productos todavía no está habilitada', 'warning');
            return;
        }

        if (!name.trim()) {
            showToast('El nombre del producto es obligatorio', 'error');
            return;
        }

        if (!targetDeviceId) {
            showToast('No hay conexión con la caja registradora', 'error');
            return;
        }

        // Mismo control que la caja: un código de barras no puede repetirse entre productos.
        // Solo se valida si el código es nuevo o cambió (no estorba al editar un producto ya cargado).
        const typedBarcode = String(barcode ?? '').trim();
        const savedBarcode = productToEdit ? String(productToEdit.barcode ?? '').trim() : '';
        const savedPresCodes = new Set(
            Array.isArray(productToEdit?.presentations)
                ? productToEdit.presentations.map((l) => String(l?.barcode ?? '').trim()).filter(Boolean)
                : [],
        );
        const codesToCheck = [
            ...(typedBarcode && typedBarcode !== savedBarcode ? [typedBarcode] : []),
            ...(packagingMode !== 'granel'
                ? presentations
                    .map((l) => String(l?.barcode ?? '').trim())
                    .filter((c) => c && !savedPresCodes.has(c) && c !== savedBarcode)
                : []),
        ];
        for (const candidateCode of codesToCheck) {
            const owner = findOtherProductWithCode(products, candidateCode, productToEdit?.id ?? null);
            if (owner) {
                showToast(`El código ${candidateCode} ya pertenece a «${owner.name}»`, 'warning');
                return;
            }
        }
        if (packagingMode !== 'granel') {
            const blocking = validatePresentationCoherence(presentations).find(
                (w) => w.type === 'duplicate_level_barcode' || w.type === 'no_sellable_level',
            );
            if (blocking) {
                showToast(blocking.message, 'warning');
                return;
            }
        }

        try {
            setIsSubmitting(true);

            const formData = {
                name,
                barcode,
                priceUsd,
                priceBs,
                priceCop,
                pricingMode,
                priceBsUsdRef,
                costUsd,
                costBs,
                costCop,
                costFactor,
                stock,
                stockInLotes,
                packagingType,
                packagingMode,
                presentations,
                costSourceLevel,
                stockByLevel,
                usePresentations: packagingMode !== 'granel',
                unitsPerPackage,
                granelUnit,
                sellByUnit,
                unitPriceUsd,
                unitPriceCop,
                category,
                lowStockAlert,
                lowStockAlertCanonical: true,
                ivaMode,
                granelUnitMode: getGranelUnitMode(),
            };

            const processed = buildProductPayload(formData, bcvRate);
            const isEdit = Boolean(productToEdit);

            // Allowlist canónica de campos maestros editables derivada de EDITABLE_PRODUCT_FIELDS.
            // Excluye expresamente stock, stock inicial, lotes, movimientos y timestamps.
            // En edición, pasar de Exento a General debe enviar null explícito (undefined se omitiría
            // y el producto conservaría ivaRate 0). Una tasa personalizada previa no se toca.
            const ivaRateForPatch = processed.ivaRate !== undefined
                ? processed.ivaRate
                : (productToEdit?.ivaRate === 0 ? null : productToEdit?.ivaRate);
            const patch = isEdit ? extractEditableProductPatch({
                ...processed,
                ivaRate: ivaRateForPatch,
                // Una URL remota no tiene ruta Storage autorizada en la caja: se excluye
                // del patch para conservar la imagen actual. Solo viajan fotos locales (data URL).
                image: typeof image === 'string' && image.startsWith('http') ? undefined : (image || null),
            }) : null;

            const productPayload = isEdit ? null : {
                ...processed,
                id: `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                image: typeof image === 'string' && image.startsWith('http') ? null : (image || null),
                updatedAt: new Date().toISOString()
            };

            const baseRevision = isEdit ? buildProductRevision(productToEdit) : null;

            const result = await sendSupervisorCommand({
                type: isEdit ? 'supervisor.product.update' : 'supervisor.product.create',
                targetDeviceId,
                payload: isEdit
                    ? {
                        productId: productToEdit.id,
                        baseRevision,
                        baseUpdatedAt: productToEdit.updatedAt || productToEdit.updated_at || null,
                        patch: {
                            ...patch,
                            baseRevision,
                        },
                    }
                    : { product: productPayload },
            });

            if (!result.ok) {
                reportSupervisorCommandOutcome({ commandId: result.commandId || null, type: isEdit ? 'supervisor.product.update' : 'supervisor.product.create', status: result.status || 'failed', error: result.error || null });
                showToast(result.error, result.status === 'disabled' ? 'warning' : 'error');
                return;
            }

            // "Confirma y sigue": el modal se cierra al quedar la orden
            // registrada; el resultado (éxito siempre, o error con motivo)
            // llega como aviso del tracker.
            trackSupervisorCommand({
                commandId: result.commandId,
                type: isEdit ? 'supervisor.product.update' : 'supervisor.product.create',
                payload: isEdit ? undefined : { product: productPayload },
                label: isEdit
                    ? `la edición de "${productToEdit?.name || name || 'producto'}"`
                    : `el alta de "${productPayload?.name || name || 'producto'}"`,
                ackPromise: result.ackPromise,
            });
            // Eco optimista: el catálogo del supervisor muestra el cambio al
            // instante mientras la caja confirma (se revierte solo si falla).
            onOptimisticEcho?.({
                action: isEdit ? 'edit' : 'create',
                productId: isEdit ? productToEdit.id : productPayload.id,
                patch: isEdit ? patch : null,
                product: isEdit ? null : productPayload,
                baseUpdatedAt: isEdit ? (productToEdit.updatedAt || productToEdit.updated_at || null) : null,
                commandId: result.commandId,
                ackPromise: result.ackPromise,
            });
            onClose();
        } catch (err) {
            console.error('[RemoteProductFormModal] Error enviando producto:', err);
            // Nunca un genérico solo: el motivo real del fallo llega a la UI.
            const errorText = err?.message || 'error desconocido';
            reportSupervisorCommandOutcome({ type: productToEdit ? 'supervisor.product.update' : 'supervisor.product.create', status: 'failed', error: errorText });
            showToast(`Error al enviar la orden de producto: ${errorText}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={productToEdit ? "Editar Producto Remoto" : "Nuevo Producto Remoto"}
            size="max-w-md md:max-w-5xl"
        >
            <div className="space-y-6">
                <ProductFormQuick
                    editingId={productToEdit?.id ?? null}
                    image={image} setImage={setImage}
                    name={name} setName={setName}
                    barcode={barcode} setBarcode={setBarcode}
                    category={category} setCategory={setCategory}
                    priceUsd={priceUsd} handlePriceUsdChange={handlePriceUsdChange}
                    priceBs={priceBs} handlePriceBsChange={handlePriceBsChange}
                    pricingMode={pricingMode} setPricingMode={setPricingMode}
                    priceBsUsdRef={priceBsUsdRef} setPriceBsUsdRef={setPriceBsUsdRef}
                    ivaMode={ivaMode} setIvaMode={setIvaMode}
                    handlePriceCopChange={handlePriceCopChange}
                    priceCop={priceCop}
                    costUsd={costUsd} handleCostUsdChange={handleCostUsdChange}
                    costBs={costBs} handleCostBsChange={handleCostBsChange}
                    costCop={costCop} handleCostCopChange={handleCostCopChange}
                    costFactor={costFactor}
                    handleCostFactorChange={handleCostFactorChange}
                    stock={stock} setStock={setStock}
                    lowStockAlert={lowStockAlert} setLowStockAlert={setLowStockAlert}
                    unitsPerPackage={unitsPerPackage} setUnitsPerPackage={setUnitsPerPackage}
                    sellByUnit={sellByUnit} setSellByUnit={setSellByUnit}
                    unitPriceUsd={unitPriceUsd} setUnitPriceUsd={setUnitPriceUsd}
                    unitPriceCop={unitPriceCop} setUnitPriceCop={setUnitPriceCop}
                    packagingType={packagingType} setPackagingType={setPackagingType}
                    packagingMode={packagingMode} setPackagingMode={setPackagingMode}
                    presentations={presentations} setPresentations={setPresentations}
                    costSourceLevel={costSourceLevel} setCostSourceLevel={setCostSourceLevel}
                    stockByLevel={stockByLevel} setStockByLevel={setStockByLevel}
                    stockInLotes={stockInLotes} setStockInLotes={setStockInLotes}
                    granelUnit={granelUnit} setGranelUnit={setGranelUnit}
                    effectiveRate={bcvRate}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                    handleImageUpload={handleImageUpload}
                    categories={categories || []}
                    isSearchingImage={isSearchingImage}
                    selectingImageUri={selectingImageUri}
                    handleLoadImageFromUrl={handleLoadImageFromUrl}
                    handleAutoSearchImage={handleAutoSearchImage}
                    imageMatches={imageMatches}
                    setImageMatches={setImageMatches}
                    handleSelectImage={handleSelectImage}
                />

                {/* Actions (Sticky footer para acceso táctil instantáneo) */}
                <div className="sticky bottom-0 -mx-4 -mb-8 sm:-mx-6 sm:-mb-10 px-4 py-3 sm:px-6 sm:py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 flex gap-2.5 sm:gap-3 z-10">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 min-h-11 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-sm transition-colors active:scale-98"
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={isSubmitting}
                        className="flex-1 min-h-11 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-blue-600/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        <Save className="w-4 h-4" />
                        <span>{isSubmitting ? 'Guardando en Caja...' : 'Guardar en Caja'}</span>
                    </button>
                </div>
            </div>
        </Modal>
    );
}
