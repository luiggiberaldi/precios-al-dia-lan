import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    Camera,
    CheckCircle2,
    Download,
    FileSpreadsheet,
    Loader2,
    Lock,
    Package,
    Plus,
    RefreshCw,
    Sparkles,
    Trash2,
    Upload,
    WifiOff,
    X,
    ZoomIn,
} from 'lucide-react';
import CustomSelect from '../CustomSelect';
import SmartImage from '../SmartImage';
import PlanLockModal from '../common/PlanLockModal';
import { usePlanFeatures } from '../../hooks/usePlanFeatures';
import { formatUsd } from '../../utils/calculatorUtils';
import { round2, mulR } from '../../utils/dinero';
import { perUnitCostUsd, perUnitRetailUsd, packageFactor } from '../../utils/inventoryValuation';
import { isGranelProduct, granelStockUnitLabel } from '../../utils/granel';
import { resolveProductPresentations } from '../../utils/presentations';
import {
    buildCatalogMatchProfiles,
    buildImportTemplateCsv,
    parseDelimitedSpreadsheet,
    rankProductsForImportRow,
    recomputeImportRow,
    reconcileImportItems,
    summarizeImportBatch,
} from '../../utils/invoiceImportEngine';
import {
    compressInvoiceImageFile,
    enrichRowsWithAutoPhotos,
    parseInvoicePhoto,
} from '../../services/invoiceImportService';
import { showToast } from '../Toast';

/**
 * InvoiceImportModal — Función Estrella: Cargar mercancía por Foto (IA Groq) o Excel (sin internet).
 *
 * Principios UX (NN/g + Baymard):
 *  - Nunca guarda a ciegas: siempre pasa por tabla de revisión humana.
 *  - Muestra la foto original junto a los datos y marca en amarillo filas dudosas o saltos de costo.
 *  - Cruza automáticamente contra el catálogo actual (Reponer vs Nuevo) y precarga fotos locales en 0 s.
 *  - Opcionalmente registra la factura en Proveedores en el mismo toque.
 */
export default function InvoiceImportModal({
    isOpen,
    onClose,
    products = [],
    suppliers = [],
    effectiveRate = 1,
    isOnline = true,
    onConfirmImport,
    triggerHaptic,
}) {
    const [mode, setMode] = useState('photo'); // 'photo' | 'excel'
    const planCaps = usePlanFeatures();
    const [showPlanLock, setShowPlanLock] = useState(false);
    const [busy, setBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [photoPreviews, setPhotoPreviews] = useState([]);
    const [activeZoomPhoto, setActiveZoomPhoto] = useState('');

    // Metadatos de factura
    const [currency, setCurrency] = useState('USD');
    const [invoiceRate, setInvoiceRate] = useState(String(effectiveRate || ''));
    const [defaultMarginPct, setDefaultMarginPct] = useState('30');
    const [invoiceTotal, setInvoiceTotal] = useState(0);
    const [invoiceNumber, setInvoiceNumber] = useState('');
    const [detectedSupplierName, setDetectedSupplierName] = useState('');
    const [registerSupplierInvoice, setRegisterSupplierInvoice] = useState(false);
    const [selectedSupplierId, setSelectedSupplierId] = useState('');
    const [invoiceIsCredit, setInvoiceIsCredit] = useState(true);
    const [creditDays, setCreditDays] = useState('15');

    // Filas crudas (para poder recalcular si cambia Bs/USD o tasa) y filas editables
    const [rawItems, setRawItems] = useState([]);
    const [rows, setRows] = useState([]);

    const photoInputRef = useRef(null);
    const appendPhotoRef = useRef(false);
    const excelInputRef = useRef(null);
    const abortRef = useRef(null);

    useEffect(() => {
        if (!isOpen) {
            try { abortRef.current?.abort(); } catch { /* noop */ }
            setBusy(false);
            setSaving(false);
            setErrorMsg('');
            setPhotoPreviews([]);
            setActiveZoomPhoto('');
            appendPhotoRef.current = false;
            setRawItems([]);
            setRows([]);
            setInvoiceTotal(0);
            setInvoiceNumber('');
            setDetectedSupplierName('');
            setRegisterSupplierInvoice(false);
            setSelectedSupplierId('');
        } else {
            setInvoiceRate(effectiveRate > 0 ? String(round2(effectiveRate)) : '');
        }
    }, [isOpen, effectiveRate]);

    const applyReconciliation = async (items, { curr, rate, margin, append = false }) => {
        const reconciled = reconcileImportItems(items, products, {
            currency: curr,
            rate: Number(rate) > 0 ? Number(rate) : (effectiveRate || 1),
            defaultMarginPct: Number(margin) >= 0 ? Number(margin) : 30,
        });
        if (append) {
            setRows((prev) => [...prev, ...reconciled]);
            const withPhotos = await enrichRowsWithAutoPhotos(reconciled);
            const photoById = new Map(withPhotos.map((r) => [r.rowId, r.autoImage]));
            setRows((prev) => prev.map((r) => (photoById.has(r.rowId) && !r.autoImage ? { ...r, autoImage: photoById.get(r.rowId) } : r)));
        } else {
            setRows(reconciled);
            // Auto-foto en 0 s (catálogo local de 1.266 productos VE, sin internet)
            const withPhotos = await enrichRowsWithAutoPhotos(reconciled);
            setRows(withPhotos);
        }
    };

    const handlePhotoSelected = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        if (!planCaps.canInvoiceAi) {
            setShowPlanLock(true);
            return;
        }

        const isAppending = appendPhotoRef.current && rows.length > 0;
        appendPhotoRef.current = false;

        setErrorMsg('');
        setBusy(true);
        triggerHaptic?.();

        try {
            const compressedUri = await compressInvoiceImageFile(file);
            setPhotoPreviews((prev) => (isAppending ? [...prev, compressedUri] : [compressedUri]));

            abortRef.current = new AbortController();
            const parsed = await parseInvoicePhoto(compressedUri, { signal: abortRef.current.signal });

            const nextCurr = isAppending ? currency : (parsed.currency === 'BS' ? 'BS' : 'USD');
            if (!isAppending) {
                setCurrency(nextCurr);
                setInvoiceTotal(Number(parsed.invoiceTotal) || 0);
                setInvoiceNumber(parsed.invoiceNumber || '');
                setDetectedSupplierName(parsed.supplierName || '');
            } else {
                if (Number(parsed.invoiceTotal) > 0) {
                    setInvoiceTotal((prev) => (prev > 0 ? Number(parsed.invoiceTotal) : Number(parsed.invoiceTotal)));
                }
                if (!invoiceNumber && parsed.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
                if (!detectedSupplierName && parsed.supplierName) setDetectedSupplierName(parsed.supplierName);
            }

            // Intentar preseleccionar proveedor si coincide el nombre
            if (!selectedSupplierId && parsed.supplierName && suppliers.length > 0) {
                const needle = parsed.supplierName.toLowerCase();
                const foundSup = suppliers.find((s) => (s.name || '').toLowerCase().includes(needle) || needle.includes((s.name || '').toLowerCase()));
                if (foundSup) {
                    setSelectedSupplierId(String(foundSup.id));
                    setRegisterSupplierInvoice(true);
                }
            }

            if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
                if (!isAppending) {
                    setRawItems([]);
                    setRows([]);
                }
                setErrorMsg('No logramos detectar productos claros en esa foto. Intenta tomarla más de cerca y con buena luz, o agrega filas manualmente.');
            } else {
                setRawItems((prev) => (isAppending ? [...prev, ...parsed.items] : parsed.items));
                await applyReconciliation(parsed.items, {
                    curr: nextCurr,
                    rate: invoiceRate || effectiveRate || 1,
                    margin: defaultMarginPct,
                    append: isAppending,
                });
                showToast(
                    isAppending
                        ? `Sumamos ${parsed.items.length} artículos de la página siguiente.`
                        : `Leímos ${parsed.items.length} artículos. Revisa y confirma.`,
                    'success'
                );
            }
        } catch (err) {
            if (err?.name !== 'AbortError') {
                setErrorMsg(err?.message || 'No se pudo leer la foto de la factura.');
            }
        } finally {
            setBusy(false);
        }
    };

    const handleExcelSelected = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setErrorMsg('');
        setBusy(true);
        triggerHaptic?.();

        try {
            const text = await file.text();
            const { items, detectedCurrency } = parseDelimitedSpreadsheet(text);
            if (items.length === 0) {
                setErrorMsg('El archivo no contiene filas válidas. Descarga la plantilla de ejemplo para ver el formato exacto.');
                setRawItems([]);
                setRows([]);
            } else {
                setPhotoPreviews([]);
                setCurrency(detectedCurrency);
                setInvoiceTotal(0);
                setRawItems(items);
                await applyReconciliation(items, {
                    curr: detectedCurrency,
                    rate: invoiceRate || effectiveRate || 1,
                    margin: defaultMarginPct,
                });
                showToast(`Cargamos ${items.length} artículos desde tu archivo.`, 'success');
            }
        } catch {
            setErrorMsg('No se pudo leer el archivo. Guárdalo en Excel como «CSV UTF-8» e intenta de nuevo.');
        } finally {
            setBusy(false);
        }
    };

    const handleDownloadTemplate = () => {
        triggerHaptic?.();
        const csv = buildImportTemplateCsv();
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'plantilla_inventario_precios_al_dia.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Plantilla descargada. Ábrela en Excel, llénala y súbela aquí.', 'success');
    };

    const handleRecalculateCurrency = async (nextCurr, nextRate) => {
        setCurrency(nextCurr);
        if (nextRate !== undefined) setInvoiceRate(nextRate);
        if (rawItems.length > 0) {
            await applyReconciliation(rawItems, {
                curr: nextCurr,
                rate: nextRate !== undefined ? nextRate : (invoiceRate || effectiveRate || 1),
                margin: defaultMarginPct,
            });
        }
    };

    const marginNum = useMemo(() => {
        const pct = Number(defaultMarginPct);
        return Number.isFinite(pct) && pct >= 0 ? pct : 30;
    }, [defaultMarginPct]);

    const updateRow = useCallback((rowId, patch) => {
        setRows((prev) => prev.map((r) => {
            if (r.rowId !== rowId) return r;
            const next = { ...r, ...patch, manualVerified: true };

            // Si el usuario editó Costo c/u ($) directo, actualizamos el costo del bulto proporcionalmente
            if (Object.prototype.hasOwnProperty.call(patch, 'unitCostUsd') && !Object.prototype.hasOwnProperty.call(patch, 'packageCostUsd')) {
                const editedUnit = Math.max(0, Number(patch.unitCostUsd) || 0);
                const upp = next.isGranel ? 1 : Math.max(1, Math.trunc(Number(next.unitsPerPackage) || 1));
                next.packageCostUsd = round2(mulR(editedUnit, upp));
            }
            // Si el usuario cambió U/bulto (ej. de 1 a 20), mantenemos packageCostUsd del papel
            // y recomputeImportRow divide automáticamente unitCostUsd = packageCostUsd / 20.
            if (Object.prototype.hasOwnProperty.call(patch, 'unitsPerPackage')) {
                const newUpp = Math.max(1, Math.trunc(Number(patch.unitsPerPackage) || 1));
                next.unitsPerPackage = newUpp;
                next.suggestedPackFactor = 0;
                if (next.action === 'create' && !next.isGranel && newUpp > 1 && r.unitsPerPackage <= 1) {
                    next.savePackPresentation = true;
                }
            }
            if (Object.prototype.hasOwnProperty.call(patch, 'isGranel') && patch.isGranel) {
                next.unitsPerPackage = 1;
                next.unitLabel = 'kg';
                next.savePackPresentation = false;
            }

            const recomputed = recomputeImportRow(next, { defaultMarginPct: marginNum });

            // En productos nuevos, si cambió el costo unitario o el empaque y el usuario no tocó manualmente el precio de venta,
            // actualizamos sugerido de venta automáticamente para no dejar precios desfasados.
            const touchedCostOrPack = (
                Object.prototype.hasOwnProperty.call(patch, 'packageCostUsd')
                || Object.prototype.hasOwnProperty.call(patch, 'unitCostUsd')
                || Object.prototype.hasOwnProperty.call(patch, 'unitsPerPackage')
            );
            if (touchedCostOrPack && next.action === 'create' && !Object.prototype.hasOwnProperty.call(patch, 'salePriceUsd') && recomputed.unitCostUsd > 0) {
                const autoSale = round2(mulR(recomputed.unitCostUsd, 1 + marginNum / 100));
                return recomputeImportRow({ ...recomputed, salePriceUsd: autoSale }, { defaultMarginPct: marginNum });
            }

            return recomputed;
        }));
    }, [marginNum]);

    const removeRow = useCallback((rowId) => {
        setRows((prev) => prev.filter((r) => r.rowId !== rowId));
    }, []);

    const handleMarginChange = (nextVal) => {
        setDefaultMarginPct(nextVal);
        const pct = Number(nextVal);
        if (!Number.isFinite(pct) || pct < 0) return;
        const factor = 1 + pct / 100;
        setRows((prev) => prev.map((r) => {
            const nextSale = r.action === 'create' && Number(r.unitCostUsd) > 0
                ? round2(mulR(Number(r.unitCostUsd), factor))
                : r.salePriceUsd;
            return recomputeImportRow({ ...r, salePriceUsd: nextSale }, { defaultMarginPct: pct });
        }));
    };

    const handleLinkRowProduct = useCallback((rowId, productId) => {
        if (!productId) {
            setRows((prev) => prev.map((r) => (
                r.rowId === rowId
                    ? recomputeImportRow({
                        ...r,
                        action: 'create',
                        matchedProductId: null,
                        matchedProductName: '',
                        matchedCurrentStock: 0,
                        prevUnitCostUsd: 0,
                        prevUnitRetailUsd: 0,
                        knownPackFactors: [],
                        suggestedPackFactor: 0,
                        matchType: 'none',
                        matchConfidence: 'none',
                        savePackPresentation: !r.isGranel && r.unitsPerPackage > 1,
                    }, { defaultMarginPct: marginNum })
                    : r
            )));
            return;
        }
        const found = products.find((p) => String(p.id) === String(productId));
        if (!found) return;
        const foundGranel = isGranelProduct(found);
        const prevUnitCost = round2(perUnitCostUsd(found));
        const prevUnitRetail = round2(perUnitRetailUsd(found));
        const factorSet = new Set();
        let packName = 'Bulto';
        if (!foundGranel && Array.isArray(found.presentations) && found.presentations.length > 0) {
            for (const lvl of resolveProductPresentations(found)) {
                if (lvl.factorToBase > 1) {
                    factorSet.add(Math.trunc(lvl.factorToBase));
                    if (lvl.name) packName = lvl.name;
                }
            }
        }
        const pf = Math.trunc(Number(packageFactor(found)) || 1);
        if (!foundGranel && pf > 1) factorSet.add(pf);
        const knownPackFactors = [...factorSet].sort((a, b) => a - b);
        const primaryFactor = knownPackFactors.length > 0 ? knownPackFactors[knownPackFactors.length - 1] : 1;

        setRows((prev) => prev.map((r) => {
            if (r.rowId !== rowId) return r;
            const suggestedPackFactor = (
                !foundGranel
                && r.unitsPerPackage === 1
                && primaryFactor > 1
                && prevUnitCost > 0
                && r.packageCostUsd >= prevUnitCost * primaryFactor * 0.6
            ) ? primaryFactor : 0;

            return recomputeImportRow({
                ...r,
                action: 'restock',
                matchedProductId: found.id,
                matchedProductName: found.name,
                matchedCurrentStock: Number(found.stock) || 0,
                prevUnitCostUsd: prevUnitCost,
                prevUnitRetailUsd: prevUnitRetail,
                isGranel: foundGranel,
                unitLabel: foundGranel ? granelStockUnitLabel(found) : 'unid.',
                unitsPerPackage: foundGranel ? 1 : r.unitsPerPackage,
                knownPackFactors,
                knownPackName: packName,
                suggestedPackFactor,
                savePackPresentation: false,
                matchType: 'manual',
                matchConfidence: 'manual',
                salePriceUsd: prevUnitRetail > 0 ? prevUnitRetail : r.salePriceUsd,
                autoImage: found.image || r.autoImage,
            }, { defaultMarginPct: marginNum });
        }));
    }, [products, marginNum]);

    const catalogProfiles = useMemo(
        () => buildCatalogMatchProfiles(products),
        [products]
    );

    const sortedCatalogOptions = useMemo(() => {
        const sorted = [...(Array.isArray(products) ? products : [])]
            .filter((p) => p && p.name)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
        return sorted.map((p) => {
            const unitTxt = isGranelProduct(p) ? granelStockUnitLabel(p) : 'unid.';
            return {
                value: String(p.id),
                label: `Reponer: ${p.name} (${Number(p.stock) || 0} ${unitTxt})`,
            };
        });
    }, [products]);
    const addEmptyRow = () => {
        const newRow = recomputeImportRow({
            rowId: `manual_${Date.now()}`,
            selected: true,
            name: '',
            invoiceRawName: '',
            barcode: '',
            category: 'Viveres',
            qty: 1,
            unitsPerPackage: 1,
            packageCostUsd: 0,
            salePriceUsd: 0,
            isGranel: false,
            unitLabel: 'unid.',
            savePackPresentation: false,
            knownPackFactors: [],
            knownPackName: 'Bulto',
            suggestedPackFactor: 0,
            prevUnitCostUsd: 0,
            prevUnitRetailUsd: 0,
            action: 'create',
            matchedProductId: null,
            matchedProductName: '',
            matchedCurrentStock: 0,
            matchType: 'none',
            confidence: 'high',
            manualVerified: false,
            autoImage: '',
        }, { defaultMarginPct: marginNum });
        setRows((prev) => [...prev, newRow]);
    };

    const summary = useMemo(
        () => summarizeImportBatch(rows, {
            invoiceTotal,
            currency,
            rate: Number(invoiceRate) > 0 ? Number(invoiceRate) : (effectiveRate || 1),
        }),
        [rows, invoiceTotal, currency, invoiceRate, effectiveRate]
    );

    const invalidSelectedCount = useMemo(
        () => rows.filter((r) => r.selected && (!r.name.trim() || Number(r.qty) <= 0)).length,
        [rows]
    );

    const handleConfirm = async () => {
        if (saving || summary.selectedCount === 0 || invalidSelectedCount > 0) return;
        setSaving(true);
        triggerHaptic?.();
        try {
            const selectedRows = rows.filter((r) => r.selected);
            const selectedSupObj = suppliers.find((s) => String(s.id) === String(selectedSupplierId));
            await onConfirmImport?.({
                rows: selectedRows,
                invoiceMeta: {
                    invoiceNumber: invoiceNumber.trim(),
                    supplierName: selectedSupObj?.name || detectedSupplierName.trim(),
                },
                supplierMeta: registerSupplierInvoice && selectedSupplierId
                    ? {
                        supplierId: selectedSupplierId,
                        invoiceNumber: invoiceNumber.trim(),
                        totalUsd: summary.totalCostUsd,
                        isPaid: !invoiceIsCredit,
                        creditDays: invoiceIsCredit ? Math.max(1, Math.trunc(Number(creditDays) || 15)) : 0,
                    }
                    : null,
            });
            onClose?.();
        } catch (err) {
            setErrorMsg(err?.message || 'No se pudo guardar el ingreso de mercancía.');
        } finally {
            setSaving(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-150"
            role="dialog"
            aria-modal="true"
            aria-label="Cargar mercancía por Foto IA o Excel"
        >
            <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[95dvh] sm:max-h-[90vh] overflow-hidden">
                {/* Cabecera fija */}
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                            <Sparkles size={20} />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
                                Cargar mercancía rápido
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                Toma foto a la factura del proveedor o sube tu archivo de Excel
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar"
                        className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Selector de 2 pestañas */}
                <div className="px-5 pt-3 shrink-0">
                    <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl gap-1">
                        <button
                            type="button"
                            data-testid="import-tab-photo"
                            onClick={() => { setMode('photo'); setErrorMsg(''); triggerHaptic?.(); }}
                            className={`flex-1 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                                mode === 'photo'
                                    ? 'bg-white dark:bg-slate-900 text-brand shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                            }`}
                        >
                            <Camera size={16} /> Foto de factura (IA)
                            {!planCaps.canInvoiceAi && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-[10px] font-black">
                                    <Lock size={10} />
                                    {planCaps.tier === 'pro' && planCaps.supportStatus === 'expired' ? 'Renovar' : 'Dueño Total'}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            data-testid="import-tab-excel"
                            onClick={() => { setMode('excel'); setErrorMsg(''); triggerHaptic?.(); }}
                            className={`flex-1 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                                mode === 'excel'
                                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                            }`}
                        >
                            <FileSpreadsheet size={16} /> Archivo Excel (sin internet)
                        </button>
                    </div>
                </div>

                {/* Cuerpo con scroll */}
                <div className="p-5 overflow-y-auto flex-1 space-y-4 min-h-0">
                    {/* Inputs ocultos */}
                    <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoSelected}
                        className="hidden"
                    />
                    <input
                        ref={excelInputRef}
                        type="file"
                        accept=".csv,.tsv,.txt"
                        onChange={handleExcelSelected}
                        className="hidden"
                    />

                    {/* Zona de carga según pestaña */}
                    {mode === 'photo' ? (
                        <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5">
                            {!isOnline && (
                                <div className="mb-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-3 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                                    <WifiOff size={16} className="shrink-0" />
                                    <span>Necesitas internet para leer la foto con IA. Mientras tanto puedes usar la pestaña «Archivo Excel» sin internet.</span>
                                </div>
                            )}

                            <div className="flex flex-col sm:flex-row items-center gap-4">
                                {photoPreviews.length > 0 ? (
                                    <div className="flex items-center gap-2 shrink-0">
                                        {photoPreviews.map((uri, idx) => (
                                            <button
                                                key={idx}
                                                type="button"
                                                onClick={() => setActiveZoomPhoto(uri)}
                                                className="relative group w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0 shadow-sm"
                                                title={`Ver página ${idx + 1} en grande`}
                                            >
                                                <img src={uri} alt={`Factura pág. ${idx + 1}`} className="w-full h-full object-cover" />
                                                <span className="absolute bottom-1 left-1 text-[9px] font-black px-1.5 py-0.5 rounded-md bg-slate-900/70 text-white">
                                                    Pág. {idx + 1}
                                                </span>
                                                <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                                    <ZoomIn size={18} />
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="w-14 h-14 rounded-2xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                                        <Camera size={26} />
                                    </div>
                                )}

                                <div className="flex-1 text-center sm:text-left min-w-0">
                                    <p className="text-sm font-black text-slate-800 dark:text-white">
                                        {photoPreviews.length > 0
                                            ? `${photoPreviews.length === 1 ? 'Foto lista' : `${photoPreviews.length} páginas listas`} — revisa los números abajo`
                                            : 'Toma o sube una foto clara de la factura'}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        La achicamos automáticamente para gastar pocos datos. Funciona con facturas en Bolívares o en Dólares.
                                    </p>
                                </div>

                                <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-center shrink-0">
                                    {photoPreviews.length > 0 && rows.length > 0 && (
                                        <button
                                            type="button"
                                            data-testid="import-append-photo"
                                            disabled={busy || (!isOnline && planCaps.canInvoiceAi)}
                                            onClick={() => {
                                                if (!planCaps.canInvoiceAi) {
                                                    setShowPlanLock(true);
                                                    return;
                                                }
                                                appendPhotoRef.current = true;
                                                photoInputRef.current?.click();
                                            }}
                                            className="w-full sm:w-auto px-3.5 py-3 min-h-[46px] rounded-xl bg-white dark:bg-slate-800 border border-brand/40 text-brand hover:bg-brand/5 disabled:opacity-45 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-95 transition-all shrink-0"
                                        >
                                            <Plus size={16} /> Sumar otra página
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        data-testid="import-pick-photo"
                                        disabled={busy || (!isOnline && planCaps.canInvoiceAi)}
                                        onClick={() => {
                                            if (!planCaps.canInvoiceAi) {
                                                setShowPlanLock(true);
                                                return;
                                            }
                                            appendPhotoRef.current = false;
                                            photoInputRef.current?.click();
                                        }}
                                        className="w-full sm:w-auto px-4 py-3 min-h-[46px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-45 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all shrink-0"
                                    >
                                        {busy ? <Loader2 size={17} className="animate-spin" /> : !planCaps.canInvoiceAi ? <Lock size={17} /> : <Camera size={17} />}
                                        {busy ? 'Leyendo factura…' : !planCaps.canInvoiceAi ? 'Desbloquear Foto (IA)' : photoPreviews.length > 0 ? 'Nueva factura' : 'Elegir o tomar foto'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-2xl border-2 border-dashed border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                                <FileSpreadsheet size={26} />
                            </div>
                            <div className="flex-1 text-center sm:text-left min-w-0">
                                <p className="text-sm font-black text-slate-800 dark:text-white">
                                    Sube tu lista desde Excel (funciona 100% sin internet)
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Guarda tu hoja de Excel como <strong>CSV</strong> o descarga nuestra plantilla lista con ejemplos venezolanos.
                                </p>
                            </div>
                            <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-center shrink-0">
                                <button
                                    type="button"
                                    data-testid="import-download-template"
                                    onClick={handleDownloadTemplate}
                                    className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 hover:bg-slate-50"
                                >
                                    <Download size={15} /> Descargar plantilla
                                </button>
                                <button
                                    type="button"
                                    data-testid="import-pick-excel"
                                    disabled={busy}
                                    onClick={() => excelInputRef.current?.click()}
                                    className="px-4 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95"
                                >
                                    {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                                    Subir archivo CSV
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Error */}
                    {errorMsg && (
                        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 px-3.5 py-3 flex items-start gap-2.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    {/* Controles de moneda, tasa y proveedor (solo cuando ya hay filas) */}
                    {rows.length > 0 && (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-3.5 border border-slate-200/70 dark:border-slate-800">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Moneda de la factura
                                    </label>
                                    <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 gap-1">
                                        {['USD', 'BS'].map((c) => (
                                            <button
                                                key={c}
                                                type="button"
                                                onClick={() => handleRecalculateCurrency(c)}
                                                className={`flex-1 py-1.5 rounded-lg text-xs font-black transition-colors ${
                                                    currency === c
                                                        ? 'bg-brand text-white'
                                                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                                                }`}
                                            >
                                                {c === 'USD' ? 'Dólares ($)' : 'Bolívares (Bs)'}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Tasa usada (Bs / $)
                                    </label>
                                    <div className="flex gap-1.5">
                                        <input
                                            type="number"
                                            inputMode="decimal"
                                            value={invoiceRate}
                                            onChange={(e) => setInvoiceRate(e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                        />
                                        {currency === 'BS' && rawItems.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => handleRecalculateCurrency('BS', invoiceRate)}
                                                title="Recalcular costos con esta tasa"
                                                className="px-2.5 rounded-xl bg-brand/10 text-brand hover:bg-brand/20"
                                            >
                                                <RefreshCw size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Ganancia sugerida en nuevos (%)
                                    </label>
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        value={defaultMarginPct}
                                        onChange={(e) => handleMarginChange(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                    />
                                </div>
                            </div>

                            {/* Aviso de cuadre con IVA o descuadre real contra el total impreso en la factura */}
                            {summary.isIvaDifference && (
                                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                    <CheckCircle2 size={16} className="shrink-0" />
                                    <span>
                                        Subtotal de líneas: <strong>${formatUsd(summary.totalCostUsd)}</strong> + IVA estimado: <strong>${formatUsd(summary.ivaEstimatedUsd)}</strong> = <strong>${formatUsd(summary.expectedInvoiceUsd)}</strong> (cuadra con el total de la factura).
                                    </span>
                                </div>
                            )}
                            {summary.hasInvoiceMismatch && (
                                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                                    <AlertTriangle size={16} className="shrink-0" />
                                    <span>
                                        Ojo: la suma de las líneas (${formatUsd(summary.totalCostUsd)}) difiere del total leído en la factura (${formatUsd(summary.expectedInvoiceUsd)}). Revisa las cantidades o costos antes de confirmar.
                                    </span>
                                </div>
                            )}

                            {/* Encabezado de tabla + botón agregar fila */}
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                        Revisión humana ({summary.selectedCount} seleccionados)
                                    </span>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
                                        {summary.restockCount} reponer
                                    </span>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand/10 text-brand">
                                        {summary.createCount} nuevos
                                    </span>
                                    {summary.reviewCount > 0 && (
                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                                            {summary.reviewCount} por revisar
                                        </span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={addEmptyRow}
                                    className="text-xs font-bold text-brand hover:underline inline-flex items-center gap-1"
                                >
                                    <Plus size={14} /> Agregar fila
                                </button>
                            </div>

                            {/* Lista editable de filas */}
                            <div className="space-y-2.5">
                                {rows.map((row) => (
                                    <InvoiceImportRowCard
                                        key={row.rowId}
                                        row={row}
                                        hasCatalog={products.length > 0}
                                        catalogProfiles={catalogProfiles}
                                        sortedCatalogOptions={sortedCatalogOptions}
                                        onUpdateRow={updateRow}
                                        onLinkProduct={handleLinkRowProduct}
                                        onRemoveRow={removeRow}
                                    />
                                ))}
                            </div>

                            {/* Opción: registrar también la factura en Proveedores */}
                            {suppliers.length > 0 && (
                                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
                                    <label className="flex items-center gap-2.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={registerSupplierInvoice}
                                            onChange={(e) => setRegisterSupplierInvoice(e.target.checked)}
                                            className="w-4 h-4 accent-brand rounded"
                                        />
                                        <span className="text-xs font-black text-slate-800 dark:text-white">
                                            Registrar también esta factura en Proveedores
                                            {detectedSupplierName ? ` (detectado: ${detectedSupplierName})` : ''}
                                        </span>
                                    </label>

                                    {registerSupplierInvoice && (
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Proveedor</label>
                                                <CustomSelect
                                                    value={selectedSupplierId}
                                                    onChange={setSelectedSupplierId}
                                                    options={[
                                                        { value: '', label: 'Elegir proveedor…' },
                                                        ...suppliers.map((s) => ({ value: String(s.id), label: s.name })),
                                                    ]}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">N° Factura (opcional)</label>
                                                <input
                                                    type="text"
                                                    value={invoiceNumber}
                                                    onChange={(e) => setInvoiceNumber(e.target.value)}
                                                    placeholder="Ej. F-00451"
                                                    className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Condición de pago</label>
                                                <div className="flex gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setInvoiceIsCredit(true)}
                                                        className={`flex-1 py-2 rounded-xl text-xs font-bold border ${invoiceIsCredit ? 'bg-amber-500 text-white border-amber-500' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700'}`}
                                                    >
                                                        A crédito
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setInvoiceIsCredit(false)}
                                                        className={`flex-1 py-2 rounded-xl text-xs font-bold border ${!invoiceIsCredit ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700'}`}
                                                    >
                                                        Pagada
                                                    </button>
                                                </div>
                                                {invoiceIsCredit && (
                                                    <div className="mt-1.5 flex items-center gap-1.5">
                                                        <span className="text-[10px] font-bold text-slate-500">Plazo (días):</span>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            value={creditDays}
                                                            onChange={(e) => setCreditDays(e.target.value)}
                                                            className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Pie fijo */}
                <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                        {summary.selectedCount > 0 ? (
                            <span>
                                Ingresarás <strong>{summary.selectedCount}</strong> {summary.selectedCount === 1 ? 'artículo' : 'artículos'} · Total costo:{' '}
                                <strong className="text-slate-900 dark:text-white tabular-nums">${formatUsd(summary.totalCostUsd)}</strong>
                                {invalidSelectedCount > 0 && (
                                    <span className="block text-rose-600 dark:text-rose-400 font-bold mt-0.5">
                                        Completa nombre y cantidad en {invalidSelectedCount} {invalidSelectedCount === 1 ? 'fila' : 'filas'} antes de guardar.
                                    </span>
                                )}
                            </span>
                        ) : (
                            <span>Sube una foto de factura o un archivo CSV para empezar.</span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 justify-end">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            data-testid="import-confirm-btn"
                            disabled={saving || summary.selectedCount === 0 || invalidSelectedCount > 0}
                            onClick={handleConfirm}
                            className="px-5 py-2.5 min-h-[44px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs sm:text-sm flex items-center gap-2 shadow-sm active:scale-95 transition-all"
                        >
                            {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                            {saving ? 'Guardando…' : 'Confirmar e ingresar'}
                        </button>
                    </div>
                </div>
            </div>

            {/* Lightbox de foto original para verificar números cómodamente */}
            {activeZoomPhoto && (
                <div
                    onClick={() => setActiveZoomPhoto('')}
                    className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-4"
                >
                    <button
                        type="button"
                        onClick={() => setActiveZoomPhoto('')}
                        className="absolute top-4 right-4 p-3 rounded-full bg-white/15 text-white hover:bg-white/25"
                        aria-label="Cerrar vista ampliada"
                    >
                        <X size={22} />
                    </button>
                    <img
                        src={activeZoomPhoto}
                        alt="Factura ampliada"
                        className="max-w-full max-h-[90vh] rounded-2xl shadow-2xl object-contain"
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            )}
            <PlanLockModal
                isOpen={showPlanLock}
                onClose={() => setShowPlanLock(false)}
                featureLabel="Carga de facturas con Foto (IA)"
                requiredTier="pro"
                currentTier={planCaps.tier}
                accountId={planCaps.license?.account_id ?? null}
                isRenewal={planCaps.tier === 'pro' && planCaps.supportStatus === 'expired'}
            />
        </div>
    );
}

const PACK_QUICK_SIZES = [6, 12, 20, 24];

const InvoiceImportRowCard = React.memo(function InvoiceImportRowCard({
    row,
    hasCatalog,
    catalogProfiles,
    sortedCatalogOptions,
    onUpdateRow,
    onLinkProduct,
    onRemoveRow,
}) {
    const { topSuggested, selectOptions } = useMemo(() => {
        if (!hasCatalog) {
            return { topSuggested: [], selectOptions: [] };
        }
        const ranked = rankProductsForImportRow(
            { name: row.invoiceRawName || row.name, barcode: row.barcode },
            catalogProfiles,
            { minScore: 0.28, topLimit: 5 }
        );
        const suggestedIds = new Set(ranked.topSuggested.map((entry) => String(entry.product.id)));
        const suggestedOptions = ranked.topSuggested.map(({ product, score }) => {
            const unitTxt = isGranelProduct(product) ? granelStockUnitLabel(product) : 'unid.';
            return {
                value: String(product.id),
                label: `Reponer: ${product.name} (${Number(product.stock) || 0} ${unitTxt})`,
                badge: `Parecido · ${Math.round(score * 100)}%`,
                highlight: true,
            };
        });
        const restOptions = sortedCatalogOptions.filter((opt) => !suggestedIds.has(opt.value));
        return {
            topSuggested: ranked.topSuggested,
            selectOptions: [
                { value: '', label: 'Crear como producto nuevo', keepOnSearch: true },
                ...suggestedOptions,
                ...restOptions,
            ],
        };
    }, [hasCatalog, row.invoiceRawName, row.name, row.barcode, catalogProfiles, sortedCatalogOptions]);

    const quickSuggestions = useMemo(
        () => (row.action !== 'restock' ? topSuggested.filter((s) => s.score >= 0.42).slice(0, 2) : []),
        [row.action, topSuggested]
    );

    const isRestock = row.action === 'restock' && Boolean(row.matchedProductId);
    const isPackMode = !row.isGranel && Number(row.unitsPerPackage) > 1;
    const unitTxt = row.unitLabel || (row.isGranel ? 'kg' : 'unid.');
    const saleAlert = row.saleAlert || { level: 'ok', marginPct: 0, suggestedUsd: 0, label: '' };

    const quickPackOptions = useMemo(() => {
        const known = Array.isArray(row.knownPackFactors) ? row.knownPackFactors : [];
        return [...new Set([...known, ...PACK_QUICK_SIZES])].sort((a, b) => a - b);
    }, [row.knownPackFactors]);

    return (
        <div
            className={`rounded-2xl p-3.5 border transition-colors ${
                !row.selected
                    ? 'opacity-50 bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                    : saleAlert.level === 'danger'
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300 dark:border-rose-800/70'
                        : row.needsReview
                            ? 'bg-amber-50/50 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/70'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
        >
            <div className="flex items-start gap-2.5">
                <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(e) => onUpdateRow(row.rowId, { selected: e.target.checked })}
                    className="mt-2.5 w-4 h-4 accent-brand rounded cursor-pointer shrink-0"
                />

                {/* Miniatura auto-foto */}
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 mt-0.5">
                    {row.autoImage ? (
                        <SmartImage
                            src={row.autoImage}
                            product={{ image: row.autoImage }}
                            alt={isRestock ? row.matchedProductName : row.name}
                            className="w-full h-full object-contain p-0.5"
                            fallbackIcon={<Package size={16} className="text-slate-400" />}
                        />
                    ) : (
                        <Package size={16} className="text-slate-400" />
                    )}
                </div>

                <div className="flex-1 min-w-0 space-y-2.5">
                    {/* Badges superiores */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isRestock ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                Reponer · Tenías {row.matchedCurrentStock || 0} → Quedan {round2((row.matchedCurrentStock || 0) + (row.totalUnits || 0))} {unitTxt}
                            </span>
                        ) : (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-brand/15 text-brand">
                                Producto nuevo
                            </span>
                        )}
                        {isRestock && row.matchConfidence === 'high' && row.matchType !== 'manual' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                Auto-detectado
                            </span>
                        )}
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                            +{row.totalUnits} {unitTxt}
                        </span>
                        {row.lineTotalUsd > 0 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                                Total línea: ${formatUsd(row.lineTotalUsd)}
                            </span>
                        )}
                        {row.warnings.map((w, wi) => (
                            <span key={wi} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                                {w}
                            </span>
                        ))}
                    </div>

                    {/* Sugerencia 1-toque si el producto existente tiene presentación Bulto x N y el costo calza */}
                    {row.suggestedPackFactor > 1 && Number(row.unitsPerPackage) === 1 && !row.isGranel && (
                        <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-xl bg-amber-100/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60">
                            <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                                Este producto usa {row.knownPackName || 'Bulto'} x{row.suggestedPackFactor}. ¿Dividir ${formatUsd(row.packageCostUsd)} entre {row.suggestedPackFactor}?
                            </span>
                            <button
                                type="button"
                                onClick={() => onUpdateRow(row.rowId, { unitsPerPackage: row.suggestedPackFactor })}
                                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black transition-colors active:scale-95"
                            >
                                Aplicar x{row.suggestedPackFactor}
                            </button>
                        </div>
                    )}

                    {/* Selector de vínculo con catálogo + sugerencias */}
                    {hasCatalog && (
                        <div className="space-y-1.5">
                            <div className="max-w-md">
                                <CustomSelect
                                    searchable
                                    searchPlaceholder="Buscar producto en inventario..."
                                    value={isRestock ? String(row.matchedProductId) : ''}
                                    onChange={(val) => onLinkProduct(row.rowId, val)}
                                    options={selectOptions}
                                />
                            </div>
                            {quickSuggestions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                        ¿Es parecido?
                                    </span>
                                    {quickSuggestions.map(({ product, score }) => (
                                        <button
                                            key={product.id}
                                            type="button"
                                            onClick={() => onLinkProduct(row.rowId, String(product.id))}
                                            className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 transition-colors cursor-pointer"
                                        >
                                            <span>Reponer: {product.name}</span>
                                            <span className="text-[10px] opacity-75">({Math.round(score * 100)}%)</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Nombre limpio (fijo si repone; editable si es producto nuevo) + selector de cómo viene en factura */}
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
                        <div className="flex-1 min-w-0">
                            {isRestock ? (
                                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                                    <p className="text-xs font-black text-slate-800 dark:text-white truncate">
                                        {row.matchedProductName}
                                    </p>
                                    {row.invoiceRawName && row.invoiceRawName.toLowerCase() !== row.matchedProductName.toLowerCase() && (
                                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                            En factura: {row.invoiceRawName}
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                        Nombre del producto nuevo
                                    </label>
                                    <input
                                        type="text"
                                        value={row.name}
                                        onChange={(e) => onUpdateRow(row.rowId, { name: e.target.value })}
                                        placeholder="Ej. Harina PAN 1 Kg"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                    />
                                </div>
                            )}
                        </div>

                        {/* Selector claro: Por Unidad | Por Bulto/Caja | Por Peso (Kg) */}
                        <div className="shrink-0">
                            <span className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">
                                En la factura viene por
                            </span>
                            <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/60 dark:border-slate-700 gap-0.5">
                                <button
                                    type="button"
                                    disabled={isRestock && row.isGranel}
                                    onClick={() => onUpdateRow(row.rowId, { isGranel: false, unitsPerPackage: 1 })}
                                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                                        !row.isGranel && !isPackMode
                                            ? 'bg-white dark:bg-slate-700 text-brand shadow-xs'
                                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 disabled:opacity-40'
                                    }`}
                                >
                                    Unidad
                                </button>
                                <button
                                    type="button"
                                    disabled={isRestock && row.isGranel}
                                    onClick={() => {
                                        const defaultPack = (row.knownPackFactors && row.knownPackFactors[row.knownPackFactors.length - 1]) || 12;
                                        onUpdateRow(row.rowId, {
                                            isGranel: false,
                                            unitsPerPackage: isPackMode ? row.unitsPerPackage : defaultPack,
                                        });
                                    }}
                                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                                        isPackMode
                                            ? 'bg-white dark:bg-slate-700 text-brand shadow-xs'
                                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 disabled:opacity-40'
                                    }`}
                                >
                                    Bulto / Caja
                                </button>
                                {!isRestock && (
                                    <button
                                        type="button"
                                        onClick={() => onUpdateRow(row.rowId, { isGranel: true, unitsPerPackage: 1, unitLabel: 'kg' })}
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                                            row.isGranel
                                                ? 'bg-white dark:bg-slate-700 text-brand shadow-xs'
                                                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                                        }`}
                                    >
                                        Peso (Kg)
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Atajos rápidos de unidades por bulto cuando está en modo Bulto/Caja */}
                    {isPackMode && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                Trae por bulto:
                            </span>
                            {quickPackOptions.map((sz) => (
                                <button
                                    key={sz}
                                    type="button"
                                    onClick={() => onUpdateRow(row.rowId, { unitsPerPackage: sz })}
                                    className={`px-2 py-0.5 rounded-lg text-[11px] font-black border transition-colors ${
                                        Number(row.unitsPerPackage) === sz
                                            ? 'bg-brand text-white border-brand'
                                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand/50'
                                    }`}
                                >
                                    x{sz}
                                </button>
                            ))}
                            {!isRestock && (
                                <label className="ml-auto inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(row.savePackPresentation)}
                                        onChange={(e) => onUpdateRow(row.rowId, { savePackPresentation: e.target.checked })}
                                        className="w-3.5 h-3.5 accent-brand rounded"
                                    />
                                    Guardar presentación Bulto x{row.unitsPerPackage}
                                </label>
                            )}
                        </div>
                    )}

                    {/* Grilla numérica clara y legible */}
                    <div className={`grid gap-2 ${isPackMode ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-3'}`}>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                {isPackMode ? 'Bultos' : (row.isGranel ? `Peso (${unitTxt})` : 'Cantidad')}
                            </label>
                            <input
                                type="number"
                                inputMode="decimal"
                                step={row.isGranel ? '0.05' : '1'}
                                value={row.qty}
                                onChange={(e) => onUpdateRow(row.rowId, { qty: e.target.value })}
                                className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                            />
                        </div>

                        {isPackMode && (
                            <>
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                        Unid. x bulto
                                    </label>
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        min={2}
                                        value={row.unitsPerPackage}
                                        onChange={(e) => onUpdateRow(row.rowId, { unitsPerPackage: e.target.value })}
                                        className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                        Costo bulto ($)
                                    </label>
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        step="0.01"
                                        value={row.packageCostUsd}
                                        onChange={(e) => onUpdateRow(row.rowId, { packageCostUsd: e.target.value })}
                                        className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-brand/40 dark:border-brand/50 text-xs font-black text-slate-900 dark:text-white tabular-nums"
                                    />
                                </div>
                            </>
                        )}

                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                {row.isGranel ? `Costo / ${unitTxt} ($)` : 'Costo c/u ($)'}
                            </label>
                            <input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={row.unitCostUsd}
                                onChange={(e) => onUpdateRow(row.rowId, { unitCostUsd: e.target.value })}
                                className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                            />
                        </div>

                        <div>
                            <div className="flex items-center justify-between gap-1 mb-0.5">
                                <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                                    {row.isGranel ? `Venta / ${unitTxt} ($)` : 'Venta c/u ($)'}
                                </label>
                                {saleAlert.level === 'ok' && saleAlert.label && (
                                    <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                        {saleAlert.label}
                                    </span>
                                )}
                            </div>
                            <input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                value={row.salePriceUsd}
                                onChange={(e) => onUpdateRow(row.rowId, { salePriceUsd: e.target.value })}
                                className={`w-full px-2.5 py-2 rounded-xl border text-xs font-black tabular-nums ${
                                    saleAlert.level === 'danger'
                                        ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-400 text-rose-700 dark:text-rose-300'
                                        : saleAlert.level === 'warn'
                                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 text-amber-800 dark:text-amber-200'
                                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400'
                                }`}
                            />
                        </div>
                    </div>

                    {/* Semáforo de precio de venta (alerta a pérdida o precio de bulto colado) con arreglo en 1 toque */}
                    {(saleAlert.level === 'danger' || saleAlert.level === 'warn') && (
                        <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[11px] font-bold ${
                            saleAlert.level === 'danger'
                                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                        }`}>
                            <span className="flex items-center gap-1.5">
                                <AlertTriangle size={13} className="shrink-0" />
                                {saleAlert.label}
                            </span>
                            {saleAlert.suggestedUsd > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onUpdateRow(row.rowId, { salePriceUsd: saleAlert.suggestedUsd })}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black text-white active:scale-95 transition-colors ${
                                        saleAlert.level === 'danger'
                                            ? 'bg-rose-600 hover:bg-rose-700'
                                            : 'bg-amber-600 hover:bg-amber-700'
                                    }`}
                                >
                                    Usar sugerido (${formatUsd(saleAlert.suggestedUsd)})
                                </button>
                            )}
                        </div>
                    )}
                </div>

                <button
                    type="button"
                    onClick={() => onRemoveRow(row.rowId)}
                    aria-label="Quitar fila"
                    className="p-2 text-slate-400 hover:text-rose-500 rounded-lg transition-colors shrink-0"
                >
                    <Trash2 size={15} />
                </button>
            </div>
        </div>
    );
});
