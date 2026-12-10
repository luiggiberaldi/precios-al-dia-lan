import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Save, History, Trash2 } from 'lucide-react';
import { Modal } from '../../components/Modal';
import CustomSelect from '../../components/CustomSelect';
import { showToast } from '../../components/Toast';
import {
    searchProductImages,
    resolveImageChoiceToDataUri,
} from '../../services/productImageSearchService';
import { ProductContext } from '../../context/ProductContext';
import ProductFormQuick from '../../components/Products/ProductFormQuick';
import {
    buildProductPayload,
    derivePricingFromEdit,
    roundDerivedPrice,
    formatPriceUsdInput,
} from '../../utils/productProcessor';
import {
    buildPresetPresentations,
    validatePresentationCoherence,
} from '../../utils/presentations';
import { prepareProductFormState } from '../../hooks/useProductForm';
import { getGranelUnitMode } from '../../utils/granel';
import { findOtherProductWithCode } from '../../utils/barcodeAssign';
import {
    saveProductDraft,
    loadProductDraft,
    clearProductDraft,
    hasMeaningfulDraftContent,
} from '../../utils/productDraftStorage';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_COMPRESSED_DIM = 400;
const MAX_DATA_URL_LENGTH = 155_000;

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
        reader.readAsDataURL(file);
    });
}

/** Comprime fotos locales a WebP/JPEG ≤400 px para guardarlas livianas en catálogo y nube. */
async function compressImageFileToDataUri(file) {
    const rawDataUrl = await readFileAsDataUrl(file);
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
        return rawDataUrl;
    }
    try {
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Imagen inválida.'));
            el.src = rawDataUrl;
        });
        const w = img.naturalWidth || img.width || MAX_COMPRESSED_DIM;
        const h = img.naturalHeight || img.height || MAX_COMPRESSED_DIM;
        const scale = Math.min(1, MAX_COMPRESSED_DIM / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return rawDataUrl;
        ctx.drawImage(img, 0, 0, targetW, targetH);

        for (const [mime, quality] of [
            ['image/webp', 0.78],
            ['image/jpeg', 0.78],
            ['image/jpeg', 0.6],
        ]) {
            const out = canvas.toDataURL(mime, quality);
            if (out && out.startsWith(`data:${mime}`) && out.length <= MAX_DATA_URL_LENGTH) {
                return out;
            }
        }
        return canvas.toDataURL('image/jpeg', 0.5);
    } catch {
        return rawDataUrl;
    }
}

function resolveEffectiveRate(rateInfo) {
    if (!rateInfo) return 1;
    const raw = rateInfo.raw || {};
    const candidates = [
        rateInfo.rateMode === 'manual' ? Number(rateInfo.customRate) : 0,
        Number(raw.bcvRate),
        Number(raw.effectiveRate),
        Number(rateInfo.customRate),
    ];
    for (const n of candidates) {
        if (Number.isFinite(n) && n > 0) return n;
    }
    return 1;
}

const EMPTY_LIST = [];

export default function SupervisorLanProductModal({
    isOpen,
    productToEdit = null,
    products = EMPTY_LIST,
    categories = EMPTY_LIST,
    sedes = EMPTY_LIST,
    defaultSedeId = '',
    rateInfo = null,
    saving = false,
    resumeDraft = null,
    onDraftChange = null,
    onDelete = null,
    onSave,
    onClose,
}) {
    const bcvRate = resolveEffectiveRate(rateInfo);
    const copEnabled = Boolean(rateInfo?.copEnabled);
    const copPrimary = Boolean(rateInfo?.copPrimary);
    const tasaCop = Number(rateInfo?.tasaCop) || 0;

    const [name, setName] = useState('');
    const [barcode, setBarcode] = useState('');
    const [category, setCategory] = useState('general');
    const [priceUsd, setPriceUsd] = useState('');
    const [priceBs, setPriceBs] = useState('');
    const [priceCop, setPriceCop] = useState('');
    const [pricingMode, setPricingMode] = useState('tasa_dia');
    const [priceBsUsdRef, setPriceBsUsdRef] = useState('');
    const [ivaMode, setIvaMode] = useState('');

    const [costUsd, setCostUsd] = useState('');
    const [costBs, setCostBs] = useState('');
    const [costCop, setCostCop] = useState('');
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
    const [sedeId, setSedeId] = useState(defaultSedeId || sedes?.[0]?.id || '');

    const [localError, setLocalError] = useState(null);
    const [matchingDraftPrompt, setMatchingDraftPrompt] = useState(null);
    const [isSearchingImage, setIsSearchingImage] = useState(false);
    const [selectingImageUri, setSelectingImageUri] = useState('');
    const [imageMatches, setImageMatches] = useState([]);
    const initializedKeyRef = useRef(null);
    const isDirtyRef = useRef(false);
    const skipNextDirtyCheckRef = useRef(false);
    const initialSnapshotJsonRef = useRef('');

    const isOpenRef = useRef(isOpen);
    isOpenRef.current = isOpen;
    const productToEditRef = useRef(productToEdit);
    productToEditRef.current = productToEdit;
    const onDraftChangeRef = useRef(onDraftChange);
    onDraftChangeRef.current = onDraftChange;

    const productCtxValue = useMemo(() => ({
        products: products || [],
        categories: categories || [],
    }), [products, categories]);

    const applyDraftState = useCallback((st) => {
        if (!st || typeof st !== 'object') return;
        setName(st.name ?? '');
        setBarcode(st.barcode ?? '');
        setCategory(st.category || 'general');
        setPriceUsd(st.priceUsd ?? '');
        setPriceBs(st.priceBs ?? '');
        setPriceCop(st.priceCop ?? '');
        setPricingMode(st.pricingMode || 'tasa_dia');
        setPriceBsUsdRef(st.priceBsUsdRef ?? '');
        setIvaMode(st.ivaMode ?? '');

        setCostUsd(st.costUsd ?? '');
        setCostBs(st.costBs ?? '');
        setCostCop(st.costCop ?? '');
        setCostFactor(st.costFactor ?? '');

        setStock(st.stock ?? '');
        setLowStockAlert(st.lowStockAlert ?? '5');
        setImage(st.image ?? null);

        setPackagingType(st.packagingType || 'suelto');
        setPackagingMode(st.packagingMode || 'simple');
        setPresentations(Array.isArray(st.presentations) ? st.presentations : buildPresetPresentations('simple'));
        setCostSourceLevel(st.costSourceLevel || 'unit');
        setStockByLevel(st.stockByLevel || { unit: 0 });
        setUnitsPerPackage(st.unitsPerPackage != null ? String(st.unitsPerPackage) : '1');
        setStockInLotes(st.stockInLotes ?? '');
        setGranelUnit(st.granelUnit || 'kg');
        setSellByUnit(Boolean(st.sellByUnit));
        setUnitPriceUsd(st.unitPriceUsd ?? '');
        setUnitPriceCop(st.unitPriceCop ?? '');
        if (st.sedeId !== undefined) setSedeId(st.sedeId);
    }, []);

    useEffect(() => {
        if (!isOpen) {
            initializedKeyRef.current = null;
            isDirtyRef.current = false;
            setMatchingDraftPrompt(null);
            setImageMatches([]);
            setIsSearchingImage(false);
            setSelectingImageUri('');
            return;
        }
        const initKey = resumeDraft
            ? `resume:${resumeDraft.savedAt}:${resumeDraft.productId || 'new'}`
            : (productToEdit?.id ? `edit:${productToEdit.id}` : 'new');
        if (initializedKeyRef.current === initKey) return;
        initializedKeyRef.current = initKey;

        setLocalError(null);
        skipNextDirtyCheckRef.current = true;
        setSedeId(defaultSedeId || sedes?.[0]?.id || '');

        if (resumeDraft?.state) {
            applyDraftState(resumeDraft.state);
            isDirtyRef.current = true;
            setMatchingDraftPrompt(null);
            return;
        }

        isDirtyRef.current = false;
        if (productToEdit) {
            const formState = prepareProductFormState(productToEdit, bcvRate);
            setName(formState.name || '');
            setBarcode(formState.barcode || '');
            setCategory(formState.category || 'general');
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
            setCategory('general');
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

        const existing = loadProductDraft('supervisor');
        const matches = existing && (
            (productToEdit?.id && existing.productId === productToEdit.id)
            || (!productToEdit && existing.mode === 'new')
        );
        setMatchingDraftPrompt(matches ? existing : null);
    }, [productToEdit, isOpen, bcvRate, defaultSedeId, sedes, resumeDraft, applyDraftState]);

    const draftSnapshot = useMemo(() => ({
        name,
        barcode,
        category,
        priceUsd,
        priceBs,
        priceCop,
        pricingMode,
        priceBsUsdRef,
        ivaMode,
        costUsd,
        costBs,
        costCop,
        costFactor,
        stock,
        lowStockAlert,
        image,
        packagingType,
        packagingMode,
        presentations,
        costSourceLevel,
        stockByLevel,
        unitsPerPackage,
        stockInLotes,
        granelUnit,
        sellByUnit,
        unitPriceUsd,
        unitPriceCop,
        sedeId,
    }), [
        name, barcode, category, priceUsd, priceBs, priceCop, pricingMode, priceBsUsdRef, ivaMode,
        costUsd, costBs, costCop, costFactor, stock, lowStockAlert, image, packagingType,
        packagingMode, presentations, costSourceLevel, stockByLevel, unitsPerPackage, stockInLotes,
        granelUnit, sellByUnit, unitPriceUsd, unitPriceCop, sedeId,
    ]);

    const latestSnapshotRef = useRef(draftSnapshot);
    latestSnapshotRef.current = draftSnapshot;

    const flushDraftNow = useCallback(() => {
        if (!isOpenRef.current || !isDirtyRef.current) return;
        const snap = latestSnapshotRef.current;
        if (!hasMeaningfulDraftContent(snap)) return;
        saveProductDraft('supervisor', {
            mode: productToEditRef.current ? 'edit' : 'new',
            productId: productToEditRef.current?.id || null,
            productName: snap.name || productToEditRef.current?.name || '',
            sedeId: snap.sedeId || '',
            state: snap,
        });
        onDraftChangeRef.current?.();
    }, []);

    useEffect(() => {
        if (!isOpen) return undefined;
        const currentJson = JSON.stringify(draftSnapshot);
        if (skipNextDirtyCheckRef.current) {
            skipNextDirtyCheckRef.current = false;
            initialSnapshotJsonRef.current = currentJson;
            return undefined;
        }
        if (currentJson !== initialSnapshotJsonRef.current) {
            isDirtyRef.current = true;
            setMatchingDraftPrompt(null);
        }
        if (!isDirtyRef.current || !hasMeaningfulDraftContent(draftSnapshot)) return undefined;
        const timer = setTimeout(() => {
            flushDraftNow();
        }, 300);
        return () => clearTimeout(timer);
    }, [isOpen, draftSnapshot, flushDraftNow]);

    useEffect(() => {
        if (!isOpen || (typeof window === 'undefined' && typeof document === 'undefined')) return undefined;
        const handleVisibility = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                flushDraftNow();
            }
        };
        const handleBeforeUnload = () => {
            flushDraftNow();
        };
        document?.addEventListener?.('visibilitychange', handleVisibility);
        window?.addEventListener?.('beforeunload', handleBeforeUnload);
        return () => {
            document?.removeEventListener?.('visibilitychange', handleVisibility);
            window?.removeEventListener?.('beforeunload', handleBeforeUnload);
        };
    }, [isOpen, flushDraftNow]);

    const handleAutoSearchImage = useCallback(async (productName, options = {}) => {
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
                        : `Encontramos ${matches.length} fotos. Elige la correcta.`,
                    'info',
                );
            } else {
                setImageMatches([]);
                const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
                showToast(
                    isOffline
                        ? 'Sin internet: solo buscamos en las 1.143 fotos guardadas.'
                        : 'No encontramos foto para este nombre. Prueba con marca y tipo (ej: Harina Pan).',
                    'info',
                );
            }
        } catch (err) {
            console.error('[SupervisorAutoPhoto] Error:', err);
            showToast('No se pudo buscar la foto automáticamente', 'error');
        } finally {
            setIsSearchingImage(false);
        }
    }, [barcode]);

    const handleSelectImage = useCallback(async (rawChoice) => {
        if (!rawChoice) return;
        setSelectingImageUri(rawChoice);
        try {
            const compressed = await resolveImageChoiceToDataUri(rawChoice);
            setImage(compressed);
            setImageMatches([]);
            showToast('¡Foto lista! Se guardará liviana para todas las cajas.', 'success');
        } catch (err) {
            console.error('[SupervisorSelectPhoto] Error:', err);
            setImageMatches((prev) => prev.filter((m) => m.dataUri !== rawChoice));
            showToast(err?.message || 'No se pudo cargar esa foto; elige otra opción.', 'error');
        } finally {
            setSelectingImageUri('');
        }
    }, []);

    if (!isOpen) return null;

    const applyPricingRule = (editedField, cost, price, factor) => {
        const result = derivePricingFromEdit(editedField, { cost, price, factor });
        if (!result.field) return;

        if (result.field === 'factor') {
            setCostFactor(result.value.toFixed(3));
        } else if (result.field === 'price') {
            const { price: sellPrice, factor: realFactor } = roundDerivedPrice(result.value, cost, factor);
            setPriceUsd(formatPriceUsdInput(sellPrice));
            if (bcvRate > 0) setPriceBs((sellPrice * bcvRate).toFixed(2));
            if (realFactor !== null) setCostFactor(realFactor.toFixed(3));
        } else {
            setCostUsd(result.value.toFixed(2));
            if (bcvRate > 0) setCostBs((result.value * bcvRate).toFixed(2));
        }
    };

    const handlePriceUsdChange = (val) => {
        setPriceUsd(val);
        const usd = parseFloat(val) || 0;
        setPriceBs(bcvRate > 0 && val ? (usd * bcvRate).toFixed(2) : '');
        if (!val || usd <= 0) return;
        applyPricingRule('price', parseFloat(costUsd) || 0, usd, parseFloat(costFactor) || 0);
    };

    const handlePriceBsChange = (val) => {
        setPriceBs(val);
        const amountBs = parseFloat(val) || 0;
        setPriceUsd(bcvRate > 0 && val ? formatPriceUsdInput(amountBs / bcvRate) : '');
        if (!val || amountBs <= 0 || bcvRate <= 0) return;
        applyPricingRule('price', parseFloat(costUsd) || 0, amountBs / bcvRate, parseFloat(costFactor) || 0);
    };

    const handleCostUsdChange = (val) => {
        setCostUsd(val);
        const usd = parseFloat(val) || 0;
        setCostBs(bcvRate > 0 && val ? (usd * bcvRate).toFixed(2) : '');
        if (!val || usd <= 0) return;
        applyPricingRule('cost', usd, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostBsChange = (val) => {
        setCostBs(val);
        const amountBs = parseFloat(val) || 0;
        setCostUsd(bcvRate > 0 && val ? (amountBs / bcvRate).toFixed(2) : '');
        if (!val || amountBs <= 0 || bcvRate <= 0) return;
        applyPricingRule('cost', amountBs / bcvRate, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostFactorChange = (val) => {
        setCostFactor(val);
        const factor = parseFloat(val) || 0;
        if (factor > 0) {
            applyPricingRule('factor', parseFloat(costUsd) || 0, parseFloat(priceUsd) || 0, factor);
        }
    };

    const handleImageUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > MAX_UPLOAD_BYTES) {
            setLocalError('La imagen supera 5 MB; elige una más liviana.');
            e.target.value = '';
            return;
        }
        try {
            const compressed = await compressImageFileToDataUri(file);
            if (!compressed || compressed.length > MAX_DATA_URL_LENGTH) {
                setLocalError('La foto es demasiado pesada incluso comprimida; intenta con otra imagen.');
                return;
            }
            setLocalError(null);
            setImage(compressed);
        } catch (err) {
            setLocalError(err?.message || 'No se pudo procesar la foto.');
        } finally {
            e.target.value = '';
        }
    };

    const handleSubmit = (e) => {
        e?.preventDefault?.();
        setLocalError(null);
        if (!name.trim()) {
            setLocalError('Escribe el nombre del producto.');
            return;
        }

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
                setLocalError(`El código ${candidateCode} ya pertenece a «${owner.name}».`);
                return;
            }
        }
        if (packagingMode !== 'granel') {
            const blocking = validatePresentationCoherence(presentations).find(
                (w) => w.type === 'duplicate_level_barcode' || w.type === 'no_sellable_level',
            );
            if (blocking) {
                setLocalError(blocking.message);
                return;
            }
        }

        const processed = buildProductPayload({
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
        }, bcvRate);

        const ivaRateForSave = processed.ivaRate !== undefined
            ? processed.ivaRate
            : (productToEdit?.ivaRate === 0 ? null : productToEdit?.ivaRate);

        const fullPayload = {
            ...processed,
            ivaRate: ivaRateForSave,
            image: image || null,
        };

        onSave?.({
            id: productToEdit?.id || null,
            name: processed.name,
            priceUsd: processed.priceUsd,
            costUsd: processed.costUsd,
            barcode: processed.barcode,
            category: processed.category,
            unit: processed.unit || (processed.packagingMode === 'granel' ? processed.granelUnit : 'unidad'),
            unitsPerPackage: processed.unitsPerPackage || 1,
            lowStockAlert: processed.lowStockAlert ?? 5,
            initialStock: productToEdit ? 0 : (Number(processed.stock) || 0),
            sedeId: sedeId || defaultSedeId || null,
            fullPayload,
        });
    };

    const handleCloseWithDraft = () => {
        flushDraftNow();
        onClose?.();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleCloseWithDraft}
            title={productToEdit ? `Editar «${productToEdit.name}»` : 'Nuevo producto'}
            size="max-w-4xl"
        >
            <form onSubmit={handleSubmit} className="space-y-4 overflow-x-hidden" data-testid="supervisor-product-form">
                {matchingDraftPrompt && (
                    <div
                        data-testid="supervisor-modal-draft-prompt"
                        className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                        <span className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                            <History size={15} className="shrink-0 text-amber-600" />
                            Tienes un borrador guardado sin terminar para este producto.
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    skipNextDirtyCheckRef.current = true;
                                    applyDraftState(matchingDraftPrompt.state);
                                    isDirtyRef.current = true;
                                    setMatchingDraftPrompt(null);
                                }}
                                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
                            >
                                Restaurar borrador
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    clearProductDraft('supervisor');
                                    onDraftChangeRef.current?.();
                                    setMatchingDraftPrompt(null);
                                }}
                                className="px-2.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100/70 cursor-pointer"
                            >
                                Descartar
                            </button>
                        </div>
                    </div>
                )}

                {localError && (
                    <p role="alert" className="text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
                        {localError}
                    </p>
                )}

                {!productToEdit && sedes.length > 1 && (
                    <div>
                        <label htmlFor="supervisor-prod-sede" className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1 block">
                            Sede para stock inicial
                        </label>
                        <CustomSelect
                            id="supervisor-prod-sede"
                            value={sedeId}
                            onChange={setSedeId}
                            ariaLabel="Sede para stock inicial"
                            className="w-full sm:max-w-xs"
                            buttonClassName="!rounded-xl !border-slate-200 dark:!border-slate-700 !bg-white dark:!bg-slate-900 !px-3 !py-2 !text-sm !font-bold !text-slate-800 dark:!text-white !shadow-none"
                            options={sedes.map((s) => ({ value: s.id, label: s.name }))}
                        />
                    </div>
                )}

                <ProductContext.Provider value={productCtxValue}>
                    <ProductFormQuick
                        editingId={productToEdit?.id || null}
                    image={image} setImage={setImage}
                    name={name} setName={setName}
                    barcode={barcode} setBarcode={setBarcode}
                    category={category} setCategory={setCategory}
                    priceUsd={priceUsd} handlePriceUsdChange={handlePriceUsdChange}
                    priceBs={priceBs} handlePriceBsChange={handlePriceBsChange}
                    pricingMode={pricingMode} setPricingMode={setPricingMode}
                    priceBsUsdRef={priceBsUsdRef} setPriceBsUsdRef={setPriceBsUsdRef}
                    ivaMode={ivaMode} setIvaMode={setIvaMode}
                    handlePriceCopChange={setPriceCop}
                    priceCop={priceCop}
                    costUsd={costUsd} handleCostUsdChange={handleCostUsdChange}
                    costBs={costBs} handleCostBsChange={handleCostBsChange}
                    costCop={costCop} handleCostCopChange={setCostCop}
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
                    handleAutoSearchImage={handleAutoSearchImage}
                    imageMatches={imageMatches}
                    setImageMatches={setImageMatches}
                    handleSelectImage={handleSelectImage}
                    />
                </ProductContext.Provider>

                {productToEdit && onDelete && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                            type="button"
                            disabled={saving}
                            data-testid={`supervisor-delete-${productToEdit.id}`}
                            onClick={() => onDelete(productToEdit)}
                            className="w-full min-h-11 py-2.5 px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-300 font-black text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                        >
                            <Trash2 size={15} />
                            <span>Eliminar este producto del catálogo</span>
                        </button>
                    </div>
                )}

                <div className="sticky bottom-0 -mx-4 -mb-8 sm:-mx-6 sm:-mb-10 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-100 dark:border-slate-800 flex gap-2.5 sm:gap-3 z-10">
                    <button
                        type="button"
                        onClick={handleCloseWithDraft}
                        className="flex-1 min-h-11 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-sm transition-colors cursor-pointer"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        data-testid="supervisor-prod-save"
                        className="flex-1 min-h-11 py-2.5 bg-brand hover:bg-brand-dark text-white font-black rounded-xl text-sm transition-all shadow-lg shadow-brand/20 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        <span>{productToEdit ? 'Guardar cambios' : 'Crear producto'}</span>
                    </button>
                </div>
            </form>
        </Modal>
    );
}
