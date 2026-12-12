import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ClipboardCheck, Search, X, Plus, Minus, Check, EyeOff, Eye,
    Camera, Package, ListChecks, CheckCircle2, XCircle, Send, UserCheck,
    Pencil, Trash2, RefreshCw, Clock,
} from 'lucide-react';
import { matchesSearch as matchesSearchFields } from '../../utils/searchMatch';
import { findProductAndPresentationByCode } from '../../utils/barcodeAssign';
import {
    adjustStockValue,
    formatStockDisplay,
    granelStockUnitLabel,
    isGranelProduct,
    isLowStockProduct,
    parseStockInput,
} from '../../utils/granel';
import {
    COUNT_STATUS,
    computeApprovalAdjustments,
    createCountRecord,
    deleteInventoryCount,
    isSameLocalDay,
    markAssignedListCounted,
    readInventoryCounts,
    renameInventoryCount,
    reviewCountRecord,
    submitAssignedCount,
    upsertInventoryCount,
    upsertInventoryCountsBatch,
} from '../../services/inventoryCountService';
import { showToast } from '../Toast';
import BarcodeCameraModal from './BarcodeCameraModal';

const CATALOG_PAGE_SIZE = 60;
const formatIntVe = (n) => new Intl.NumberFormat('es-VE').format(Number(n) || 0);
const formatUsd = (n) => `$${Math.abs(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function formatDateTime(iso) {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleString('es-VE', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return String(iso).slice(0, 16);
    }
}

export default function InventoryCountModal({
    isOpen,
    onClose,
    products = [],
    categories = [],
    currentUser = null,
    isBoss = false,
    countMode = 'blind',
    onApplyApprovedCount,
    onCountsChanged,
    triggerHaptic,
}) {
    const [viewTab, setViewTab] = useState('count'); // 'count' | 'assigned' | 'review'
    const [mobilePane, setMobilePane] = useState('catalog'); // 'catalog' | 'tray'
    const [counts, setCounts] = useState([]);
    const [activeAssigned, setActiveAssigned] = useState(null);
    const isBlind = !isBoss && (countMode === 'blind' || activeAssigned?.mode === 'blind');
    const isEmployeeAssignedMode = !isBoss && Boolean(activeAssigned);
    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [search, setSearch] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('todos');
    const [onlyLowStock, setOnlyLowStock] = useState(false);
    const [visibleCatalogCount, setVisibleCatalogCount] = useState(CATALOG_PAGE_SIZE);
    const [selectedIds, setSelectedIds] = useState([]);
    const [countedValues, setCountedValues] = useState({});
    const [busy, setBusy] = useState(false);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [reviewNotes, setReviewNotes] = useState({});
    const [renamingId, setRenamingId] = useState(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const titleInputRef = useRef(null);

    const allProducts = useMemo(() => (products || []).filter((p) => !p?.isCombo), [products]);
    const productsById = useMemo(() => new Map(allProducts.map((p) => [String(p.id), p])), [allProducts]);

    const reloadCounts = useCallback(async () => {
        const list = await readInventoryCounts();
        setCounts(list);
        onCountsChanged?.(list);
    }, [onCountsChanged]);

    useEffect(() => {
        if (!isOpen) return;
        reloadCounts();
    }, [isOpen, reloadCounts]);

    useEffect(() => {
        setVisibleCatalogCount(CATALOG_PAGE_SIZE);
    }, [search, selectedCategory, onlyLowStock, isOpen]);

    const assignedCounts = useMemo(
        () => counts.filter((c) => c.status === COUNT_STATUS.ASSIGNED),
        [counts],
    );
    const pendingReviewCounts = useMemo(
        () => counts.filter((c) => c.status === COUNT_STATUS.PENDING_REVIEW),
        [counts],
    );
    const reviewList = useMemo(() => {
        const rank = {
            [COUNT_STATUS.PENDING_REVIEW]: 0,
            [COUNT_STATUS.APPROVED]: 1,
            [COUNT_STATUS.REJECTED]: 2,
        };
        return counts
            .filter((c) => c.status !== COUNT_STATUS.ASSIGNED)
            .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(b.submittedAt || b.createdAt || '').localeCompare(String(a.submittedAt || a.createdAt || '')));
    }, [counts]);

    const catalogProducts = useMemo(() => (
        allProducts
            .filter((p) => {
                if (onlyLowStock && !isLowStockProduct(p)) return false;
                const matchesCat = selectedCategory === 'todos' || p.category === selectedCategory;
                const matchesSearch = matchesSearchFields([p.name, p.barcode], search);
                return matchesCat && matchesSearch;
            })
            .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')))
    ), [allProducts, onlyLowStock, selectedCategory, search]);

    const selectedProducts = useMemo(() => (
        selectedIds
            .map((id) => productsById.get(String(id)))
            .filter(Boolean)
    ), [selectedIds, productsById]);

    const visibleTrayProducts = useMemo(() => {
        if (!isEmployeeAssignedMode || !search.trim()) return selectedProducts;
        return selectedProducts.filter((p) => matchesSearchFields([p.name, p.barcode], search));
    }, [isEmployeeAssignedMode, selectedProducts, search]);

    const resetDraft = () => {
        setActiveAssigned(null);
        setTitle('');
        setNote('');
        setSelectedIds([]);
        setCountedValues({});
        setSearch('');
        setSelectedCategory('todos');
        setOnlyLowStock(false);
    };

    const toggleProduct = (productId) => {
        const id = String(productId);
        triggerHaptic?.();
        setSelectedIds((prev) => {
            if (prev.includes(id)) {
                setCountedValues((vals) => {
                    const next = { ...vals };
                    delete next[id];
                    return next;
                });
                return prev.filter((x) => x !== id);
            }
            return [id, ...prev];
        });
    };

    const addByCodeOrQuery = (rawCode) => {
        const term = String(rawCode || '').trim();
        if (!term) return false;
        const pool = isEmployeeAssignedMode ? selectedProducts : allProducts;
        const barcodeHit = findProductAndPresentationByCode(pool, term);
        const fallbackList = isEmployeeAssignedMode ? visibleTrayProducts : catalogProducts;
        const target = barcodeHit?.product || (fallbackList.length === 1 ? fallbackList[0] : null);
        if (!target) return false;
        const id = String(target.id);
        triggerHaptic?.();
        if (!isEmployeeAssignedMode) {
            setSelectedIds((prev) => (prev.includes(id) ? prev : [id, ...prev]));
        }
        setCountedValues((prev) => {
            const cur = prev[id];
            const base = cur === '' || cur === undefined || cur === null ? 0 : (Number(cur) || 0);
            const step = barcodeHit?.presentation?.factorToBase || 1;
            const next = adjustStockValue(base, step, isGranelProduct(target));
            return { ...prev, [id]: String(next) };
        });
        setSearch('');
        showToast(`Contado: ${target.name}`, 'success');
        return true;
    };

    const handleSearchKeyDown = (e) => {
        if (e.key !== 'Enter') return;
        if (!search.trim()) return;
        e.preventDefault();
        addByCodeOrQuery(search);
    };

    const addFilteredCategoryToTray = () => {
        const toAdd = catalogProducts.slice(0, 120).map((p) => String(p.id));
        if (!toAdd.length) {
            showToast('No hay artículos en este filtro para agregar', 'warning');
            return;
        }
        setSelectedIds((prev) => {
            const set = new Set(prev);
            for (const id of toAdd) set.add(id);
            return Array.from(set);
        });
        showToast(`${toAdd.length} artículo(s) agregados a la lista`, 'success');
        setMobilePane('tray');
    };

    const startAssignedCount = (record) => {
        const ids = (record.items || []).map((it) => String(it.productId));
        setActiveAssigned(record);
        setTitle(record.title || '');
        setNote(record.note || '');
        setSelectedIds(ids);
        // Al iniciar una lista reutilizable siempre arranca limpia para el conteo nuevo
        setCountedValues({});
        setViewTab('count');
        setMobilePane('tray');
    };

    const buildNormalizedCountMap = () => {
        const map = {};
        for (const p of selectedProducts) {
            const id = String(p.id);
            const raw = countedValues[id];
            if (raw === '' || raw === undefined || raw === null) continue;
            const parsed = parseStockInput(raw, isGranelProduct(p));
            if (parsed !== null && parsed >= 0) map[id] = parsed;
        }
        return map;
    };

    const countedReadyCount = useMemo(() => (
        selectedProducts.filter((p) => {
            const raw = countedValues[String(p.id)];
            return raw !== '' && raw !== undefined && raw !== null && Number.isFinite(Number(raw)) && Number(raw) >= 0;
        }).length
    ), [selectedProducts, countedValues]);

    const handleAssignForEmployee = async () => {
        if (!selectedProducts.length) {
            showToast('Agrega al menos 1 artículo para armar la lista de conteo', 'warning');
            return;
        }
        if (!String(title || '').trim()) {
            showToast('Ponle un nombre a la lista antes de guardarla (ej. Conteo diario de bebidas)', 'warning');
            setMobilePane('tray');
            setTimeout(() => titleInputRef.current?.focus(), 60);
            return;
        }
        setBusy(true);
        try {
            const record = createCountRecord({
                title,
                status: COUNT_STATUS.ASSIGNED,
                mode: 'blind',
                reusable: true,
                products: selectedProducts,
                countedMap: {},
                user: currentUser,
                assignedBy: currentUser,
                note,
            });
            const next = await upsertInventoryCount(record);
            setCounts(next);
            onCountsChanged?.(next);
            showToast(`Lista reutilizable «${record.title}» guardada (${selectedProducts.length} artículos)`, 'success');
            resetDraft();
            setViewTab('assigned');
        } finally {
            setBusy(false);
        }
    };

    const handleSaveRename = async (listId) => {
        const clean = String(renameDraft || '').trim();
        if (!clean) {
            showToast('Escribe un nombre para la lista', 'warning');
            return;
        }
        setBusy(true);
        try {
            const next = await renameInventoryCount(listId, clean);
            setCounts(next);
            onCountsChanged?.(next);
            setRenamingId(null);
            setRenameDraft('');
            showToast(`Lista renombrada a «${clean}»`, 'success');
        } catch (err) {
            showToast(err?.message || 'No se pudo renombrar la lista', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleDeleteAssigned = async (listId, listTitle) => {
        setBusy(true);
        try {
            const next = await deleteInventoryCount(listId);
            setCounts(next);
            onCountsChanged?.(next);
            setConfirmDeleteId(null);
            showToast(`Lista «${listTitle}» eliminada`, 'info');
        } catch (err) {
            showToast(err?.message || 'No se pudo eliminar la lista', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleSubmitCount = async ({ applyImmediately = false } = {}) => {
        if (!selectedProducts.length) {
            showToast('Agrega al menos 1 artículo para contar', 'warning');
            return;
        }
        const countedMap = buildNormalizedCountMap();
        if (Object.keys(countedMap).length === 0) {
            showToast('Ingresa la cantidad física contada en al menos 1 artículo', 'warning');
            return;
        }
        setBusy(true);
        try {
            let record;
            if (activeAssigned) {
                record = submitAssignedCount(activeAssigned, {
                    productsById,
                    countedMap,
                    user: currentUser,
                    mode: isBlind ? 'blind' : 'visible',
                    note,
                });
                if (applyImmediately && isBoss) {
                    record = reviewCountRecord(record, { decision: 'approve', user: currentUser, reviewNote: 'Aplicado directo por jefe' });
                }
            } else {
                record = createCountRecord({
                    title,
                    status: applyImmediately && isBoss ? COUNT_STATUS.APPROVED : COUNT_STATUS.PENDING_REVIEW,
                    mode: isBlind ? 'blind' : 'visible',
                    products: selectedProducts,
                    countedMap,
                    user: currentUser,
                    note,
                });
            }

            if (applyImmediately && isBoss && onApplyApprovedCount) {
                await onApplyApprovedCount(record);
            }

            let next;
            if (activeAssigned && activeAssigned.reusable !== false) {
                const updatedTemplate = markAssignedListCounted(activeAssigned, record);
                next = await upsertInventoryCountsBatch([record, updatedTemplate]);
            } else {
                next = await upsertInventoryCount(record);
            }
            setCounts(next);
            onCountsChanged?.(next);
            showToast(
                applyImmediately && isBoss
                    ? `Conteo aplicado al inventario (${record.summary.countedItems} artículos)`
                    : 'Conteo enviado para revisión del jefe',
                'success',
            );
            resetDraft();
            setViewTab('review');
        } catch (err) {
            showToast(err?.message || 'No se pudo guardar el conteo', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleReviewDecision = async (record, decision) => {
        if (!isBoss || busy) return;
        setBusy(true);
        try {
            const updated = reviewCountRecord(record, {
                decision,
                user: currentUser,
                reviewNote: reviewNotes[record.id] || '',
            });
            if (decision === 'approve' && onApplyApprovedCount) {
                await onApplyApprovedCount(updated);
            }
            let next;
            const parentTemplate = updated.sourceListId
                ? counts.find((c) => c.id === updated.sourceListId && c.status === COUNT_STATUS.ASSIGNED)
                : null;
            if (parentTemplate && parentTemplate.lastCountId === updated.id) {
                const updatedTemplate = { ...parentTemplate, lastCountStatus: updated.status };
                next = await upsertInventoryCountsBatch([updated, updatedTemplate]);
            } else {
                next = await upsertInventoryCount(updated);
            }
            setCounts(next);
            onCountsChanged?.(next);
            showToast(
                decision === 'approve'
                    ? `Conteo «${record.title}» aprobado e inventario actualizado`
                    : `Conteo «${record.title}» rechazado (sin cambios en inventario)`,
                decision === 'approve' ? 'success' : 'info',
            );
        } catch (err) {
            showToast(err?.message || 'No se pudo procesar la revisión', 'error');
        } finally {
            setBusy(false);
        }
    };

    if (!isOpen) return null;

    const modalNode = (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Conteo de Mercancía"
            data-testid="inventory-count-modal"
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in duration-200"
        >
            <div className="absolute inset-0" onClick={onClose} />

            <div
                data-testid="inventory-count-modal-card"
                className="relative bg-white dark:bg-slate-900 w-full max-w-md md:max-w-3xl lg:max-w-5xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/70 dark:border-slate-800 flex flex-col overflow-hidden h-[92dvh] sm:h-[85vh] max-h-[820px]"
            >
                {/* Header */}
                <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-3 bg-slate-50/70 dark:bg-slate-800/50 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-brand-light text-brand flex items-center justify-center shrink-0">
                            <ClipboardCheck size={20} strokeWidth={2.4} />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                                    Conteo de Mercancía
                                </h3>
                                <span
                                    data-testid="inventory-count-mode-badge"
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                        isBlind
                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    }`}
                                >
                                    {isBlind ? <EyeOff size={11} /> : <Eye size={11} />}
                                    {isBlind ? 'Conteo ciego' : 'Conteo visible'}
                                </span>
                            </div>
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                                {isBlind
                                    ? 'Cuenta físicamente y envía el resultado; el jefe revisará las diferencias.'
                                    : isBoss
                                        ? 'Cuenta artículos, asigna listas al equipo o revisa conteos pendientes.'
                                        : 'Cuenta artículos con referencia del sistema y envía para aprobación del jefe.'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Cerrar conteo de mercancía"
                        onClick={onClose}
                        className="w-11 h-11 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer shrink-0"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Pestañas principales */}
                <div className="px-4 sm:px-6 pt-2.5 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto scrollbar-hide shrink-0 bg-white dark:bg-slate-900">
                    <button
                        type="button"
                        data-testid="count-tab-count"
                        onClick={() => setViewTab('count')}
                        className={`px-3 py-2 rounded-xl text-xs font-black transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                            viewTab === 'count'
                                ? 'bg-brand text-white shadow-xs'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70'
                        }`}
                    >
                        <ClipboardCheck size={14} />
                        {activeAssigned ? `Contando: ${activeAssigned.title}` : 'Nuevo conteo'}
                    </button>
                    <button
                        type="button"
                        data-testid="count-tab-assigned"
                        onClick={() => setViewTab('assigned')}
                        className={`px-3 py-2 rounded-xl text-xs font-black transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                            viewTab === 'assigned'
                                ? 'bg-brand text-white shadow-xs'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70'
                        }`}
                    >
                        <ListChecks size={14} />
                        Listas asignadas ({assignedCounts.length})
                    </button>
                    <button
                        type="button"
                        data-testid="count-tab-review"
                        onClick={() => setViewTab('review')}
                        className={`px-3 py-2 rounded-xl text-xs font-black transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                            viewTab === 'review'
                                ? 'bg-brand text-white shadow-xs'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70'
                        }`}
                    >
                        <UserCheck size={14} />
                        {isBoss ? 'Revisión y resultados' : 'Mis envíos'}
                        {pendingReviewCounts.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                                {pendingReviewCounts.length}
                            </span>
                        )}
                    </button>
                </div>

                {/* VISTA 1: NUEVO CONTEO / CONTANDO LISTA */}
                {viewTab === 'count' && (
                    <>
                        {/* Sub-tabs móvil Catálogo / Bandeja (oculto cuando el cajero cuenta una lista asignada) */}
                        {!isEmployeeAssignedMode && (
                        <div className="flex lg:hidden border-b border-slate-100 dark:border-slate-800 px-4 shrink-0 bg-white dark:bg-slate-900">
                            <button
                                type="button"
                                onClick={() => setMobilePane('catalog')}
                                className={`flex-1 min-h-[38px] text-xs font-bold border-b-2 cursor-pointer ${
                                    mobilePane === 'catalog' ? 'border-brand text-brand font-black' : 'border-transparent text-slate-400'
                                }`}
                            >
                                Catálogo ({formatIntVe(catalogProducts.length)})
                            </button>
                            <button
                                type="button"
                                onClick={() => setMobilePane('tray')}
                                className={`flex-1 min-h-[38px] text-xs font-bold border-b-2 cursor-pointer ${
                                    mobilePane === 'tray' ? 'border-brand text-brand font-black' : 'border-transparent text-slate-400'
                                }`}
                            >
                                En conteo ({selectedProducts.length})
                            </button>
                        </div>
                        )}

                        <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
                            {/* IZQUIERDA: CATÁLOGO (oculto cuando el cajero cuenta una lista cerrada asignada por el jefe) */}
                            {!isEmployeeAssignedMode && (
                            <div className={`${mobilePane === 'catalog' ? 'flex' : 'hidden lg:flex'} flex-col lg:col-span-6 p-4 sm:p-5 lg:border-r border-slate-100 dark:border-slate-800 min-h-0 gap-3`}>
                                <div className="flex items-center gap-2 shrink-0">
                                    <div className="relative flex-1">
                                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                        <input
                                            type="text"
                                            data-testid="count-search-input"
                                            placeholder="Buscar o escanear (+Enter suma 1)..."
                                            value={search}
                                            onChange={(e) => setSearch(e.target.value)}
                                            onKeyDown={handleSearchKeyDown}
                                            className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-2 pl-10 pr-9 text-xs sm:text-sm text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand"
                                        />
                                        {search && (
                                            <button
                                                type="button"
                                                aria-label="Limpiar búsqueda"
                                                onClick={() => setSearch('')}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                                            >
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setScannerOpen(true)}
                                        aria-label="Escanear código con cámara"
                                        title="Escanear código con cámara"
                                        className="min-h-[42px] px-3 rounded-2xl bg-brand-light text-brand border border-brand/20 hover:bg-brand hover:text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                                    >
                                        <Camera size={15} />
                                        <span className="hidden sm:inline">Escanear</span>
                                    </button>
                                </div>

                                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide shrink-0">
                                    {!isBlind && (
                                        <button
                                            type="button"
                                            onClick={() => setOnlyLowStock((v) => !v)}
                                            className={`shrink-0 min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer ${
                                                onlyLowStock
                                                    ? 'bg-amber-500 text-white border-amber-500'
                                                    : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                                            }`}
                                        >
                                            Por agotarse
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setSelectedCategory('todos')}
                                        className={`shrink-0 min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer ${
                                            selectedCategory === 'todos'
                                                ? 'bg-brand text-white border-brand font-black'
                                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                                        }`}
                                    >
                                        Todos ({formatIntVe(allProducts.length)})
                                    </button>
                                    {categories.filter((c) => c.id !== 'todos').map((cat) => (
                                        <button
                                            key={cat.id}
                                            type="button"
                                            onClick={() => setSelectedCategory(cat.id)}
                                            className={`shrink-0 min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer ${
                                                selectedCategory === cat.id
                                                    ? 'bg-brand text-white border-brand font-black'
                                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                                            }`}
                                        >
                                            {cat.label}
                                        </button>
                                    ))}
                                </div>

                                {(selectedCategory !== 'todos' || onlyLowStock || search.trim()) && catalogProducts.length > 0 && (
                                    <button
                                        type="button"
                                        data-testid="count-add-filtered-btn"
                                        onClick={addFilteredCategoryToTray}
                                        className="shrink-0 w-full py-1.5 px-3 rounded-xl bg-slate-100 hover:bg-brand-light hover:text-brand dark:bg-slate-800 text-[11px] font-black text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                    >
                                        + Agregar todos los filtrados ({Math.min(catalogProducts.length, 120)}) a la lista
                                    </button>
                                )}

                                <div className="flex-1 min-h-0 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 scrollbar-hide">
                                    {catalogProducts.length === 0 ? (
                                        <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-xs text-slate-400">
                                            <Package size={24} className="mb-2 opacity-40" />
                                            Sin productos que coincidan
                                        </div>
                                    ) : (
                                        <>
                                            {catalogProducts.slice(0, visibleCatalogCount).map((p) => {
                                                const id = String(p.id);
                                                const isSelected = selectedIds.includes(id);
                                                return (
                                                    <div
                                                        key={id}
                                                        data-testid={`count-catalog-row-${id}`}
                                                        onClick={() => toggleProduct(id)}
                                                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer border-b border-slate-100 dark:border-slate-800/50 transition-colors ${
                                                            isSelected
                                                                ? 'bg-brand-light/40 dark:bg-brand/10 border-l-4 border-l-brand'
                                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                                        }`}
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 truncate">{p.name}</p>
                                                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                                {!isBlind && (
                                                                    <span
                                                                        data-testid={`count-catalog-stock-${id}`}
                                                                        className="text-[10px] font-mono tabular-nums font-black px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                                                    >
                                                                        Existencia: {formatStockDisplay(p.stock ?? 0, isGranelProduct(p))}
                                                                    </span>
                                                                )}
                                                                {p.barcode && (
                                                                    <span className="text-[10px] font-mono text-slate-400">{p.barcode}</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                                            isSelected ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                                                        }`}>
                                                            {isSelected ? <Check size={15} strokeWidth={3} /> : <Plus size={15} strokeWidth={2.5} />}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                            {catalogProducts.length > visibleCatalogCount && (
                                                <div className="p-3 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => setVisibleCatalogCount((c) => c + CATALOG_PAGE_SIZE)}
                                                        className="px-4 py-1.5 rounded-xl text-xs font-black text-brand bg-brand-light/70 border border-brand/20 cursor-pointer"
                                                    >
                                                        Ver más ({formatIntVe(catalogProducts.length - visibleCatalogCount)} restantes)
                                                    </button>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                            )}

                            {/* DERECHA: BANDEJA DE CONTEO */}
                            <div className={`${isEmployeeAssignedMode ? 'flex lg:col-span-12' : (mobilePane === 'tray' ? 'flex lg:col-span-6' : 'hidden lg:flex lg:col-span-6')} flex-col p-4 sm:p-5 bg-slate-50/50 dark:bg-slate-950/40 min-h-0 gap-3`}>
                                {isEmployeeAssignedMode ? (
                                    <div className="space-y-2 shrink-0">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="min-w-0">
                                                <p className="text-xs font-black text-slate-800 dark:text-white truncate">
                                                    Lista asignada: {activeAssigned.title}
                                                </p>
                                                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                                    Cuenta físicamente cada artículo de esta lista y envíala al jefe.
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => { resetDraft(); setViewTab('assigned'); }}
                                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-slate-500 hover:text-slate-800 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                                            >
                                                Salir de esta lista
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="relative flex-1">
                                                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                                <input
                                                    type="text"
                                                    data-testid="count-assigned-search-input"
                                                    placeholder="Filtrar o escanear artículo de esta lista (+Enter suma 1)..."
                                                    value={search}
                                                    onChange={(e) => setSearch(e.target.value)}
                                                    onKeyDown={handleSearchKeyDown}
                                                    className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-8 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand"
                                                />
                                                {search && (
                                                    <button
                                                        type="button"
                                                        aria-label="Limpiar filtro"
                                                        onClick={() => setSearch('')}
                                                        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                                                    >
                                                        <X size={14} />
                                                    </button>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setScannerOpen(true)}
                                                aria-label="Escanear código con cámara"
                                                className="min-h-[40px] px-3 rounded-xl bg-brand-light text-brand border border-brand/20 hover:bg-brand hover:text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                                            >
                                                <Camera size={15} />
                                                <span className="hidden sm:inline">Escanear</span>
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                <div className="flex items-center gap-2 shrink-0">
                                    <input
                                        ref={titleInputRef}
                                        type="text"
                                        data-testid="count-title-input"
                                        placeholder="Nombre de la lista (ej. Conteo diario, Nevera 1)"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        className="flex-1 min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
                                    />
                                    {selectedProducts.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={resetDraft}
                                            className="text-[11px] font-bold text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                                        >
                                            Limpiar
                                        </button>
                                    )}
                                </div>
                                )}

                                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 scrollbar-hide pr-0.5">
                                    {selectedProducts.length === 0 ? (
                                        <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-slate-400">
                                            <ClipboardCheck size={28} className="mb-2 opacity-40" />
                                            <p className="text-xs font-black text-slate-500">Agrega artículos para contar</p>
                                            <p className="text-[11px] mt-1 max-w-[260px]">
                                                Toca artículos en el catálogo, selecciona una categoría o escanea códigos de barras.
                                            </p>
                                        </div>
                                    ) : visibleTrayProducts.map((p) => {
                                        const id = String(p.id);
                                        const granel = isGranelProduct(p);
                                        const rawVal = countedValues[id] ?? '';
                                        const hasVal = rawVal !== '' && Number.isFinite(Number(rawVal));
                                        const expected = Number(p.stock ?? 0) || 0;
                                        const diff = hasVal ? Math.round((Number(rawVal) - expected) * 1000) / 1000 : 0;

                                        return (
                                            <div
                                                key={id}
                                                data-testid={`count-tray-row-${id}`}
                                                className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-2.5"
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">{p.name}</p>
                                                    {!isBlind ? (
                                                        <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                                            Sistema: <strong>{formatStockDisplay(expected, granel)}</strong>
                                                            {hasVal && (
                                                                <span className={`ml-2 font-black ${
                                                                    diff < 0 ? 'text-rose-600' : diff > 0 ? 'text-emerald-600' : 'text-slate-400'
                                                                }`}>
                                                                    {diff === 0 ? 'Cuadra' : (diff > 0 ? `+${diff}` : diff)}
                                                                </span>
                                                            )}
                                                        </p>
                                                    ) : (
                                                        <p className="text-[10px] font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                                                            Anota lo que hay físicamente ({granel ? granelStockUnitLabel(p) : 'unidades'})
                                                        </p>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        aria-label={`Restar conteo de ${p.name}`}
                                                        onClick={() => {
                                                            const cur = hasVal ? Number(rawVal) : 0;
                                                            const next = Math.max(0, adjustStockValue(cur, -1, granel));
                                                            setCountedValues((prev) => ({ ...prev, [id]: String(next) }));
                                                        }}
                                                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                                    >
                                                        <Minus size={14} />
                                                    </button>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step={granel ? 'any' : '1'}
                                                        inputMode={granel ? 'decimal' : 'numeric'}
                                                        data-testid={`count-input-${id}`}
                                                        aria-label={`Cantidad contada de ${p.name}`}
                                                        placeholder="?"
                                                        value={rawVal}
                                                        onChange={(e) => setCountedValues((prev) => ({ ...prev, [id]: e.target.value }))}
                                                        className="w-16 h-9 text-center font-mono tabular-nums text-sm font-black bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand text-slate-900 dark:text-white"
                                                    />
                                                    <button
                                                        type="button"
                                                        aria-label={`Sumar conteo de ${p.name}`}
                                                        onClick={() => {
                                                            const cur = hasVal ? Number(rawVal) : 0;
                                                            const next = adjustStockValue(cur, 1, granel);
                                                            setCountedValues((prev) => ({ ...prev, [id]: String(next) }));
                                                        }}
                                                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                                                    >
                                                        <Plus size={14} />
                                                    </button>
                                                    {!isEmployeeAssignedMode && (
                                                    <button
                                                        type="button"
                                                        aria-label={`Quitar ${p.name} del conteo`}
                                                        onClick={() => toggleProduct(id)}
                                                        className="w-8 h-8 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                                                    >
                                                        <X size={14} />
                                                    </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {selectedProducts.length > 0 && (
                                    <input
                                        type="text"
                                        placeholder="Observación opcional (ej. estante 2, mercancía abierta)..."
                                        value={note}
                                        onChange={(e) => setNote(e.target.value)}
                                        className="shrink-0 w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-white outline-none focus:border-brand"
                                    />
                                )}
                            </div>
                        </div>

                        {/* Pie de acciones */}
                        <div className="px-4 py-3 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
                            <span className="text-xs font-bold text-slate-500">
                                {countedReadyCount} de {selectedProducts.length} contados
                                {isEmployeeAssignedMode && countedReadyCount < selectedProducts.length && (
                                    <span className="ml-1.5 text-amber-700 dark:text-amber-400">
                                        · Faltan {selectedProducts.length - countedReadyCount}
                                    </span>
                                )}
                            </span>
                            <div className="flex items-center gap-2 flex-wrap">
                                {isBoss && !activeAssigned && (
                                    <button
                                        type="button"
                                        data-testid="count-assign-btn"
                                        disabled={busy || selectedProducts.length === 0}
                                        onClick={handleAssignForEmployee}
                                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black disabled:opacity-40 cursor-pointer"
                                    >
                                        Asignar lista a empleado
                                    </button>
                                )}
                                {isBoss ? (
                                    <button
                                        type="button"
                                        data-testid="count-apply-direct-btn"
                                        disabled={busy || countedReadyCount === 0}
                                        onClick={() => handleSubmitCount({ applyImmediately: true })}
                                        className="min-h-[42px] px-4 py-2 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black shadow-sm disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <CheckCircle2 size={15} />
                                        Aplicar al inventario ({countedReadyCount})
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        data-testid="count-submit-review-btn"
                                        disabled={busy || countedReadyCount === 0}
                                        onClick={() => handleSubmitCount({ applyImmediately: false })}
                                        className="min-h-[42px] px-4 py-2 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black shadow-sm disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Send size={14} />
                                        Enviar al jefe para revisión ({countedReadyCount})
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}

                {/* VISTA 2: LISTAS ASIGNADAS */}
                {viewTab === 'assigned' && (
                    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-3" data-testid="count-assigned-list">
                        {assignedCounts.length === 0 ? (
                            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-400">
                                <ListChecks size={32} className="mb-2 opacity-40" />
                                <p className="text-sm font-black text-slate-600 dark:text-slate-300">No hay listas asignadas pendientes</p>
                                <p className="text-xs mt-1 max-w-sm">
                                    {isBoss
                                        ? 'Desde «Nuevo conteo» puedes seleccionar artículos o una categoría y pulsar «Asignar lista a empleado».'
                                        : 'Puedes iniciar un conteo libre desde «Nuevo conteo» o esperar que el jefe asigne una lista.'}
                                </p>
                            </div>
                        ) : assignedCounts.map((cnt) => {
                            const countedToday = isSameLocalDay(cnt.lastCountedAt);
                            const isRenaming = renamingId === cnt.id;
                            const isConfirmingDel = confirmDeleteId === cnt.id;
                            const lastBy = cnt.lastCountedBy?.name || 'Equipo';
                            const statusChip = (() => {
                                if (!cnt.lastCountedAt) {
                                    return {
                                        cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                                        text: 'Sin conteos aún',
                                        icon: Clock,
                                    };
                                }
                                if (countedToday && cnt.lastCountStatus === COUNT_STATUS.APPROVED) {
                                    return {
                                        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
                                        text: `Contada hoy · ${formatDateTime(cnt.lastCountedAt)} (${lastBy})`,
                                        icon: CheckCircle2,
                                    };
                                }
                                if (countedToday && cnt.lastCountStatus === COUNT_STATUS.PENDING_REVIEW) {
                                    return {
                                        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
                                        text: `Enviada hoy · ${formatDateTime(cnt.lastCountedAt)} (${lastBy}) · En revisión`,
                                        icon: Clock,
                                    };
                                }
                                if (countedToday && cnt.lastCountStatus === COUNT_STATUS.REJECTED) {
                                    return {
                                        cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
                                        text: `Rechazada hoy · Volver a contar`,
                                        icon: XCircle,
                                    };
                                }
                                return {
                                    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                                    text: `Último conteo: ${formatDateTime(cnt.lastCountedAt)} (${lastBy})`,
                                    icon: Clock,
                                };
                            })();
                            const StatusIcon = statusChip.icon;
                            const doneToday = countedToday && cnt.lastCountStatus !== COUNT_STATUS.REJECTED;

                            return (
                            <div
                                key={cnt.id}
                                data-testid={`count-assigned-card-${cnt.id}`}
                                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
                            >
                                <div className="min-w-0 flex-1 space-y-1">
                                    {isRenaming ? (
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <input
                                                type="text"
                                                autoFocus
                                                data-testid={`count-rename-input-${cnt.id}`}
                                                value={renameDraft}
                                                onChange={(e) => setRenameDraft(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleSaveRename(cnt.id);
                                                    if (e.key === 'Escape') { setRenamingId(null); setRenameDraft(''); }
                                                }}
                                                className="flex-1 min-w-[160px] min-h-[34px] px-2.5 py-1 rounded-xl border border-brand bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                            <button
                                                type="button"
                                                data-testid={`count-rename-save-${cnt.id}`}
                                                disabled={busy}
                                                onClick={() => handleSaveRename(cnt.id)}
                                                className="px-2.5 py-1.5 rounded-lg bg-brand text-white text-[11px] font-black cursor-pointer"
                                            >
                                                Guardar
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => { setRenamingId(null); setRenameDraft(''); }}
                                                className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px] font-bold cursor-pointer"
                                            >
                                                Cancelar
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <p className="text-sm font-black text-slate-900 dark:text-white truncate">{cnt.title}</p>
                                            {cnt.reusable !== false && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-brand-light text-brand">
                                                    <RefreshCw size={10} /> Reutilizable
                                                </span>
                                            )}
                                        </div>
                                    )}
                                    <p className="text-xs text-slate-500">
                                        Asignada por <strong>{cnt.assignedBy?.name || 'Jefe'}</strong> · {(cnt.items || []).length} artículos
                                        {cnt.countRuns > 0 && ` · ${cnt.countRuns} conteo${cnt.countRuns === 1 ? '' : 's'} hecho${cnt.countRuns === 1 ? '' : 's'}`}
                                    </p>
                                    <div className="pt-0.5">
                                        <span
                                            data-testid={`count-assigned-status-${cnt.id}`}
                                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black ${statusChip.cls}`}
                                        >
                                            <StatusIcon size={11} />
                                            {statusChip.text}
                                        </span>
                                    </div>
                                    {cnt.note && <p className="text-[11px] text-slate-400">{cnt.note}</p>}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                    {isBoss && !isRenaming && (
                                        <>
                                            <button
                                                type="button"
                                                data-testid={`count-rename-btn-${cnt.id}`}
                                                aria-label={`Renombrar lista ${cnt.title}`}
                                                title="Cambiar nombre de la lista"
                                                onClick={() => { setRenamingId(cnt.id); setRenameDraft(cnt.title || ''); setConfirmDeleteId(null); }}
                                                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                            >
                                                <Pencil size={14} />
                                            </button>
                                            {isConfirmingDel ? (
                                                <button
                                                    type="button"
                                                    data-testid={`count-delete-confirm-${cnt.id}`}
                                                    disabled={busy}
                                                    onClick={() => handleDeleteAssigned(cnt.id, cnt.title)}
                                                    className="px-2.5 h-9 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black cursor-pointer"
                                                >
                                                    ¿Eliminar?
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    data-testid={`count-delete-btn-${cnt.id}`}
                                                    aria-label={`Eliminar lista ${cnt.title}`}
                                                    title="Eliminar lista"
                                                    onClick={() => setConfirmDeleteId(cnt.id)}
                                                    className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            )}
                                        </>
                                    )}
                                    <button
                                        type="button"
                                        data-testid={`count-start-assigned-${cnt.id}`}
                                        onClick={() => startAssignedCount(cnt)}
                                        className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer shrink-0 transition-colors ${
                                            doneToday
                                                ? 'bg-brand-light text-brand border border-brand/30 hover:bg-brand hover:text-white'
                                                : 'bg-brand hover:bg-brand-dark text-white'
                                        }`}
                                    >
                                        {doneToday ? 'Contar de nuevo' : 'Empezar a contar'}
                                    </button>
                                </div>
                            </div>
                            );
                        })}
                    </div>
                )}

                {/* VISTA 3: REVISIÓN Y RESULTADOS */}
                {viewTab === 'review' && (
                    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-3" data-testid="count-review-list">
                        {reviewList.length === 0 ? (
                            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-400">
                                <ClipboardCheck size={32} className="mb-2 opacity-40" />
                                <p className="text-sm font-black text-slate-600 dark:text-slate-300">Todavía no hay conteos enviados</p>
                            </div>
                        ) : reviewList.map((cnt) => {
                            const sum = cnt.summary || {};
                            const isPending = cnt.status === COUNT_STATUS.PENDING_REVIEW;
                            const isApproved = cnt.status === COUNT_STATUS.APPROVED;
                            const allowNeg = typeof window !== 'undefined' && localStorage.getItem('allow_negative_stock') === 'true';
                            const livePreview = isBoss && isPending
                                ? computeApprovalAdjustments(cnt, productsById, { allowNegative: allowNeg })
                                : null;
                            const liveAdjById = livePreview
                                ? new Map(livePreview.adjustments.map((a) => [a.productId, a]))
                                : null;
                            return (
                                <div
                                    key={cnt.id}
                                    data-testid={`count-review-card-${cnt.id}`}
                                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 shadow-2xs"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h4 className="text-sm font-black text-slate-900 dark:text-white">{cnt.title}</h4>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                                    isPending
                                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                                        : isApproved
                                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                                }`}>
                                                    {isPending ? 'Pendiente de revisión' : isApproved ? 'Aprobado' : 'Rechazado'}
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                    {cnt.mode === 'blind' ? 'Ciego' : 'Visible'}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                Contó: <strong>{cnt.countedBy?.name || '—'}</strong> · {formatDateTime(cnt.submittedAt || cnt.createdAt)} · {sum.countedItems ?? 0} artículos
                                            </p>
                                        </div>
                                        {isBoss && (
                                            <div className="text-right text-[11px] font-bold">
                                                <p className="text-slate-700 dark:text-slate-200">
                                                    {(sum.shortageItems || 0) > 0 && <span className="text-rose-600 mr-2">{sum.shortageItems} faltante(s)</span>}
                                                    {(sum.surplusItems || 0) > 0 && <span className="text-emerald-600">{sum.surplusItems} sobrante(s)</span>}
                                                    {(sum.shortageItems || 0) === 0 && (sum.surplusItems || 0) === 0 && <span className="text-emerald-600">Todo cuadra exacto</span>}
                                                </p>
                                                {(Number(sum.netDiffCostUsd) || 0) !== 0 && (
                                                    <p className="text-[10px] text-slate-500 font-mono tabular-nums">
                                                        Dif. costo: {sum.netDiffCostUsd > 0 ? '+' : '-'}{formatUsd(sum.netDiffCostUsd)}
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Aviso si hubo ventas/movimientos entre el conteo y la revisión del jefe */}
                                    {livePreview?.hasLiveDrift && (
                                        <div
                                            data-testid={`count-live-drift-${cnt.id}`}
                                            className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] font-bold text-amber-900 dark:text-amber-200"
                                        >
                                            Hubo movimientos en {livePreview.movedItemsCount} artículo(s) después del conteo (ej. ventas en caja). Al aprobar se aplicará solo la diferencia encontrada para no borrar las ventas recientes.
                                        </div>
                                    )}

                                    {/* Tabla detallada (si es jefe o si el empleado NO es ciego) */}
                                    {(isBoss || !isBlind) && (cnt.items || []).length > 0 && (
                                        <div className="rounded-xl border border-slate-100 dark:border-slate-800 overflow-x-auto">
                                            <table className="w-full text-xs">
                                                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-slate-500 font-black">
                                                    <tr>
                                                        <th className="text-left px-3 py-2">Artículo</th>
                                                        <th className="text-right px-2.5 py-2">Sistema</th>
                                                        <th className="text-right px-2.5 py-2">Contado</th>
                                                        <th className="text-right px-3 py-2">Diferencia</th>
                                                        {livePreview?.hasLiveDrift && (
                                                            <th className="text-right px-3 py-2">Quedará</th>
                                                        )}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                                                    {(cnt.items || []).map((it) => {
                                                        const diff = Number(it.diffQty) || 0;
                                                        const liveAdj = liveAdjById?.get(String(it.productId));
                                                        return (
                                                            <tr key={it.productId}>
                                                                <td className="px-3 py-2 font-bold text-slate-800 dark:text-slate-100">
                                                                    {it.name}
                                                                    {liveAdj?.hasMoved && (
                                                                        <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                                            Ahora en sistema: {liveAdj.liveStock} ({liveAdj.movedSinceCount > 0 ? `+${liveAdj.movedSinceCount}` : liveAdj.movedSinceCount} desde conteo)
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-500">{it.expectedQty}</td>
                                                                <td className="px-2.5 py-2 text-right font-mono tabular-nums font-black text-slate-900 dark:text-white">
                                                                    {it.countedQty === null || it.countedQty === undefined ? '—' : it.countedQty}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-mono tabular-nums font-black ${
                                                                    diff < 0 ? 'text-rose-600' : diff > 0 ? 'text-emerald-600' : 'text-slate-400'
                                                                }`}>
                                                                    {it.countedQty === null || it.countedQty === undefined ? '—' : (diff > 0 ? `+${diff}` : diff)}
                                                                </td>
                                                                {livePreview?.hasLiveDrift && (
                                                                    <td className="px-3 py-2 text-right font-mono tabular-nums font-black text-brand">
                                                                        {liveAdj ? liveAdj.finalStock : '—'}
                                                                    </td>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}

                                    {isBoss && isPending && (
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <input
                                                type="text"
                                                placeholder="Nota de revisión (opcional)..."
                                                value={reviewNotes[cnt.id] || ''}
                                                onChange={(e) => setReviewNotes((prev) => ({ ...prev, [cnt.id]: e.target.value }))}
                                                className="flex-1 min-w-[180px] min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs outline-none focus:border-brand"
                                            />
                                            <button
                                                type="button"
                                                data-testid={`count-reject-${cnt.id}`}
                                                disabled={busy}
                                                onClick={() => handleReviewDecision(cnt, 'reject')}
                                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black flex items-center gap-1 cursor-pointer"
                                            >
                                                <XCircle size={14} /> Rechazar
                                            </button>
                                            <button
                                                type="button"
                                                data-testid={`count-approve-${cnt.id}`}
                                                disabled={busy}
                                                onClick={() => handleReviewDecision(cnt, 'approve')}
                                                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 shadow-xs cursor-pointer"
                                            >
                                                <CheckCircle2 size={14} /> Aprobar y actualizar mercancía
                                            </button>
                                        </div>
                                    )}

                                    {cnt.reviewNote && (
                                        <p className="text-[11px] text-slate-500">
                                            <strong>Revisión ({cnt.reviewedBy?.name || 'Jefe'}):</strong> {cnt.reviewNote}
                                        </p>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <BarcodeCameraModal
                isOpen={scannerOpen}
                onClose={() => setScannerOpen(false)}
                onDetected={(code) => {
                    setScannerOpen(false);
                    if (!addByCodeOrQuery(code)) {
                        setSearch(code);
                        showToast(`Código ${code} no encontrado en catálogo`, 'warning');
                    }
                }}
            />
        </div>
    );

    if (typeof document === 'undefined') return modalNode;
    return createPortal(modalNode, document.body);
}
