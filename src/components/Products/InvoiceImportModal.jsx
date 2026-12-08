import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    Camera,
    CheckCircle2,
    Download,
    FileSpreadsheet,
    Loader2,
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
import { formatUsd } from '../../utils/calculatorUtils';
import { round2, mulR } from '../../utils/dinero';
import {
    buildImportTemplateCsv,
    parseDelimitedSpreadsheet,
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
    const [busy, setBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [photoPreview, setPhotoPreview] = useState('');
    const [photoZoomOpen, setPhotoZoomOpen] = useState(false);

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
    const excelInputRef = useRef(null);
    const abortRef = useRef(null);

    useEffect(() => {
        if (!isOpen) {
            try { abortRef.current?.abort(); } catch { /* noop */ }
            setBusy(false);
            setSaving(false);
            setErrorMsg('');
            setPhotoPreview('');
            setPhotoZoomOpen(false);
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

    const applyReconciliation = async (items, { curr, rate, margin }) => {
        const reconciled = reconcileImportItems(items, products, {
            currency: curr,
            rate: Number(rate) > 0 ? Number(rate) : (effectiveRate || 1),
            defaultMarginPct: Number(margin) >= 0 ? Number(margin) : 30,
        });
        setRows(reconciled);
        // Auto-foto en 0 s (catálogo local de 1.266 productos VE, sin internet)
        const withPhotos = await enrichRowsWithAutoPhotos(reconciled);
        setRows(withPhotos);
    };

    const handlePhotoSelected = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setErrorMsg('');
        setBusy(true);
        triggerHaptic?.();

        try {
            const compressedUri = await compressInvoiceImageFile(file);
            setPhotoPreview(compressedUri);

            abortRef.current = new AbortController();
            const parsed = await parseInvoicePhoto(compressedUri, { signal: abortRef.current.signal });

            const nextCurr = parsed.currency === 'BS' ? 'BS' : 'USD';
            setCurrency(nextCurr);
            setInvoiceTotal(Number(parsed.invoiceTotal) || 0);
            setInvoiceNumber(parsed.invoiceNumber || '');
            setDetectedSupplierName(parsed.supplierName || '');

            // Intentar preseleccionar proveedor si coincide el nombre
            if (parsed.supplierName && suppliers.length > 0) {
                const needle = parsed.supplierName.toLowerCase();
                const foundSup = suppliers.find((s) => (s.name || '').toLowerCase().includes(needle) || needle.includes((s.name || '').toLowerCase()));
                if (foundSup) {
                    setSelectedSupplierId(String(foundSup.id));
                    setRegisterSupplierInvoice(true);
                }
            }

            if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
                setRawItems([]);
                setRows([]);
                setErrorMsg('No logramos detectar productos claros en esa foto. Intenta tomarla más de cerca y con buena luz, o agrega filas manualmente.');
            } else {
                setRawItems(parsed.items);
                await applyReconciliation(parsed.items, {
                    curr: nextCurr,
                    rate: invoiceRate || effectiveRate || 1,
                    margin: defaultMarginPct,
                });
                showToast(`Leímos ${parsed.items.length} artículos. Revisa y confirma.`, 'success');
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
                setPhotoPreview('');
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

    const updateRow = (rowId, patch) => {
        setRows((prev) => prev.map((r) => {
            if (r.rowId !== rowId) return r;
            const next = { ...r, ...patch };
            const qty = Math.max(0, Number(next.qty) || 0);
            const upp = Math.max(1, Math.trunc(Number(next.unitsPerPackage) || 1));
            const cost = Math.max(0, Number(next.unitCostUsd) || 0);
            next.totalUnits = round2(mulR(qty, upp));
            next.lineTotalUsd = round2(mulR(next.totalUnits, cost));
            // Si el usuario editó manualmente, limpiamos el estado de alerta si ya tiene datos válidos
            if (next.name.trim() && qty > 0 && cost > 0) {
                next.needsReview = false;
            }
            return next;
        }));
    };

    const removeRow = (rowId) => {
        setRows((prev) => prev.filter((r) => r.rowId !== rowId));
    };

    const handleMarginChange = (nextVal) => {
        setDefaultMarginPct(nextVal);
        const pct = Number(nextVal);
        if (!Number.isFinite(pct) || pct < 0) return;
        const factor = 1 + pct / 100;
        setRows((prev) => prev.map((r) => {
            if (r.action !== 'create' || Number(r.unitCostUsd) <= 0) return r;
            return { ...r, salePriceUsd: round2(mulR(Number(r.unitCostUsd), factor)) };
        }));
    };

    const handleLinkRowProduct = (rowId, productId) => {
        if (!productId) {
            setRows((prev) => prev.map((r) => (
                r.rowId === rowId
                    ? { ...r, action: 'create', matchedProductId: null, matchedProductName: '', matchedCurrentStock: 0 }
                    : r
            )));
            return;
        }
        const found = products.find((p) => String(p.id) === String(productId));
        if (!found) return;
        setRows((prev) => prev.map((r) => (
            r.rowId === rowId
                ? {
                    ...r,
                    action: 'restock',
                    matchedProductId: found.id,
                    matchedProductName: found.name,
                    matchedCurrentStock: Number(found.stock) || 0,
                    salePriceUsd: Number(found.priceUsd) > 0 ? round2(Number(found.priceUsd)) : r.salePriceUsd,
                    autoImage: found.image || r.autoImage,
                }
                : r
        )));
    };

    const existingProductOptions = useMemo(() => {
        const sorted = [...(Array.isArray(products) ? products : [])]
            .filter((p) => p && p.name)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
        return [
            { value: '', label: 'Crear como producto nuevo' },
            ...sorted.map((p) => ({
                value: String(p.id),
                label: `Reponer: ${p.name} (${Number(p.stock) || 0} uds)`,
            })),
        ];
    }, [products]);
    const addEmptyRow = () => {
        const newRow = {
            rowId: `manual_${Date.now()}`,
            selected: true,
            name: '',
            barcode: '',
            category: 'Viveres',
            qty: 1,
            unitsPerPackage: 1,
            totalUnits: 1,
            unitCostUsd: 0,
            lineTotalUsd: 0,
            salePriceUsd: 0,
            action: 'create',
            matchedProductId: null,
            matchedProductName: '',
            matchedCurrentStock: 0,
            matchType: 'none',
            confidence: 'high',
            needsReview: true,
            warnings: ['Completa nombre y costo'],
            autoImage: '',
        };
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
            await onConfirmImport?.({
                rows: selectedRows,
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
                                {photoPreview ? (
                                    <button
                                        type="button"
                                        onClick={() => setPhotoZoomOpen(true)}
                                        className="relative group w-28 h-28 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0 shadow-sm"
                                        title="Ver foto grande para verificar números"
                                    >
                                        <img src={photoPreview} alt="Factura escaneada" className="w-full h-full object-cover" />
                                        <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                            <ZoomIn size={20} />
                                        </span>
                                    </button>
                                ) : (
                                    <div className="w-14 h-14 rounded-2xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                                        <Camera size={26} />
                                    </div>
                                )}

                                <div className="flex-1 text-center sm:text-left min-w-0">
                                    <p className="text-sm font-black text-slate-800 dark:text-white">
                                        {photoPreview ? 'Foto lista — puedes revisar los números abajo' : 'Toma o sube una foto clara de la factura'}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        La achicamos automáticamente para gastar pocos datos. Funciona con facturas en Bolívares o en Dólares.
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    data-testid="import-pick-photo"
                                    disabled={busy || !isOnline}
                                    onClick={() => photoInputRef.current?.click()}
                                    className="w-full sm:w-auto px-4 py-3 min-h-[46px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-45 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all shrink-0"
                                >
                                    {busy ? <Loader2 size={17} className="animate-spin" /> : <Camera size={17} />}
                                    {busy ? 'Leyendo factura…' : photoPreview ? 'Tomar otra foto' : 'Elegir o tomar foto'}
                                </button>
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
                                    <div
                                        key={row.rowId}
                                        className={`rounded-2xl p-3 border transition-colors ${
                                            !row.selected
                                                ? 'opacity-50 bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                                                : row.needsReview
                                                    ? 'bg-amber-50/50 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/70'
                                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                                        }`}
                                    >
                                        <div className="flex items-start gap-2.5">
                                            <input
                                                type="checkbox"
                                                checked={row.selected}
                                                onChange={(e) => updateRow(row.rowId, { selected: e.target.checked })}
                                                className="mt-2.5 w-4 h-4 accent-brand rounded cursor-pointer shrink-0"
                                            />

                                            {/* Miniatura auto-foto */}
                                            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 mt-0.5">
                                                {row.autoImage ? (
                                                    <SmartImage
                                                        src={row.autoImage}
                                                        product={{ image: row.autoImage }}
                                                        alt={row.name}
                                                        className="w-full h-full object-contain p-0.5"
                                                        fallbackIcon={<Package size={16} className="text-slate-400" />}
                                                    />
                                                ) : (
                                                    <Package size={16} className="text-slate-400" />
                                                )}
                                            </div>

                                            <div className="flex-1 min-w-0 space-y-2">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {row.action === 'restock' && row.matchedProductId ? (
                                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                                            Reponer · Tenías {row.matchedCurrentStock || 0} → Quedan {round2((row.matchedCurrentStock || 0) + (row.totalUnits || 0))} uds
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-brand/15 text-brand">
                                                            Producto nuevo
                                                        </span>
                                                    )}
                                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                                                        +{row.totalUnits} uds
                                                    </span>
                                                    {row.warnings.map((w, wi) => (
                                                        <span key={wi} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                                                            {w}
                                                        </span>
                                                    ))}
                                                </div>

                                                {products.length > 0 && (
                                                    <div className="max-w-sm">
                                                        <CustomSelect
                                                            value={row.action === 'restock' && row.matchedProductId ? String(row.matchedProductId) : ''}
                                                            onChange={(val) => handleLinkRowProduct(row.rowId, val)}
                                                            options={existingProductOptions}
                                                        />
                                                    </div>
                                                )}

                                                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                                                    <div className="col-span-2 sm:col-span-5">
                                                        <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Nombre</label>
                                                        <input
                                                            type="text"
                                                            value={row.name}
                                                            onChange={(e) => updateRow(row.rowId, { name: e.target.value })}
                                                            placeholder="Nombre del producto"
                                                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white"
                                                        />
                                                    </div>
                                                    <div className="col-span-1 sm:col-span-2">
                                                        <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Cantidad</label>
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            value={row.qty}
                                                            onChange={(e) => updateRow(row.rowId, { qty: e.target.value })}
                                                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                                                        />
                                                    </div>
                                                    <div className="col-span-1 sm:col-span-1">
                                                        <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5" title="Unidades por bulto o caja">U/emp</label>
                                                        <input
                                                            type="number"
                                                            inputMode="numeric"
                                                            min={1}
                                                            value={row.unitsPerPackage}
                                                            onChange={(e) => updateRow(row.rowId, { unitsPerPackage: e.target.value })}
                                                            className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                                                        />
                                                    </div>
                                                    <div className="col-span-1 sm:col-span-2">
                                                        <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Costo ud. ($)</label>
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            value={row.unitCostUsd}
                                                            onChange={(e) => updateRow(row.rowId, { unitCostUsd: e.target.value })}
                                                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white tabular-nums"
                                                        />
                                                    </div>
                                                    <div className="col-span-1 sm:col-span-2">
                                                        <label className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Venta ud. ($)</label>
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            value={row.salePriceUsd}
                                                            onChange={(e) => updateRow(row.rowId, { salePriceUsd: e.target.value })}
                                                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => removeRow(row.rowId)}
                                                aria-label="Quitar fila"
                                                className="p-2 text-slate-400 hover:text-rose-500 rounded-lg transition-colors shrink-0"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </div>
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
            {photoZoomOpen && photoPreview && (
                <div
                    onClick={() => setPhotoZoomOpen(false)}
                    className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-4"
                >
                    <button
                        type="button"
                        onClick={() => setPhotoZoomOpen(false)}
                        className="absolute top-4 right-4 p-3 rounded-full bg-white/15 text-white hover:bg-white/25"
                        aria-label="Cerrar vista ampliada"
                    >
                        <X size={22} />
                    </button>
                    <img
                        src={photoPreview}
                        alt="Factura ampliada"
                        className="max-w-full max-h-[90vh] rounded-2xl shadow-2xl object-contain"
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            )}
        </div>
    );
}
