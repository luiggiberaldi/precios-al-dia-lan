/**
 * Panel del dueño / Modo Supervisor (F7 + Edición en vivo).
 * Funciona tanto en PC (Windows) como en navegador móvil (Android / iOS), en red local
 * o conectado vía puente de internet. Compatible con las pruebas de solo lectura de F7.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
    RefreshCw, LogOut, Loader2, Plus, PackagePlus, AlertTriangle,
    Wallet, DollarSign, Wifi, WifiOff, CheckCircle2, Search, X, ChevronRight, History,
} from 'lucide-react';
import { NUBE_BRAND } from './brand';
import { keepChannel } from './realtimeChannel';
import SafeImg, { APP_ICON_SRC } from '../components/SafeImg';
import CustomSelect from '../components/CustomSelect';
import { calculateInventoryMetrics } from '../services/supervisorMetrics';
import { loadProductDraft, clearProductDraft, formatDraftAge } from '../utils/productDraftStorage';
import SupervisorNav from './supervisor/SupervisorNav';
import SupervisorTodayPanel from './supervisor/SupervisorTodayPanel';
import SupervisorClosuresPanel from './supervisor/SupervisorClosuresPanel';
import SupervisorSuppliersPanel from './supervisor/SupervisorSuppliersPanel';
import SupervisorBatchStockModal from './supervisor/SupervisorBatchStockModal';
import SupervisorControlPanel from './supervisor/SupervisorControlPanel';
import SupervisorLanProductModal from './supervisor/SupervisorLanProductModal';
import SupervisorSaleDetailModal from './supervisor/SupervisorSaleDetailModal';
import SupervisorProductCard from './supervisor/SupervisorProductCard';
import SupervisorStockMoveModal from './supervisor/SupervisorStockMoveModal';
import SupervisorShoppingListPanel from './supervisor/SupervisorShoppingListPanel';
import { LoadMoreFooter, PAGE_SIZE, usd, bs, hora } from './supervisor/SupervisorPagination';
import {
    loadDaySummary,
    loadRecentSales,
    loadStock,
    loadCustomers,
    loadDiscrepancies,
    loadSupervisorProducts,
    loadSupervisorCustomers,
    loadSupervisorClosures,
    loadSupervisorSuppliers,
    loadSupervisorControl,
    loadCurrentRate,
    saveSupervisorProduct,
    deleteSupervisorProduct,
    adjustSupervisorStock,
    adjustSupervisorStockBatch,
    updateSupervisorRate,
    voidSupervisorSale,
    recordSupervisorCustomerPayment,
    resolveSupervisorDiscrepancy,
} from './ownerDashboard';

const TAB_STALE_MS = 25_000;
const CLOUD_POLL_MS = 30_000;
const COMPANION_STALE_MS = 60_000;
const APP_VERSION = import.meta.env.VITE_APP_VERSION || '2.0.6';

function ModalFrame({ title, onClose, children }) {
    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
            <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl border border-slate-100 dark:border-slate-800 max-h-[90vh] overflow-y-auto overflow-x-hidden">
                <div className="flex items-center justify-between gap-2 mb-4">
                    <h2 className="text-base font-black text-slate-800 dark:text-white truncate">{title}</h2>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">
                        <X size={18} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}

const INPUT = 'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand';
const BTN_PRIMARY = 'w-full rounded-xl bg-brand hover:bg-brand-dark text-white font-black py-3 text-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer';

const EMPTY_LOADERS = {};

export default function NubeOwnerDashboard({
    client,
    accountName,
    memberName,
    memberRole = null,
    sessionToken = null,
    sedeId = null,
    onLogout,
    loaders = EMPTY_LOADERS,
}) {
    const L = useMemo(() => ({
        loadDaySummary,
        loadRecentSales,
        loadStock,
        loadCustomers,
        loadDiscrepancies,
        loadSupervisorProducts,
        loadSupervisorCustomers,
        loadSupervisorClosures,
        loadSupervisorSuppliers,
        loadSupervisorControl,
        loadCurrentRate,
        saveSupervisorProduct,
        deleteSupervisorProduct,
        adjustSupervisorStock,
        adjustSupervisorStockBatch,
        updateSupervisorRate,
        voidSupervisorSale,
        recordSupervisorCustomerPayment,
        resolveSupervisorDiscrepancy,
        ...loaders,
    }), [loaders]);

    const canEdit = memberRole ? ['dueno', 'administrador'].includes(memberRole) : true;
    const hasCustomLoaders = Boolean(loaders.loadCustomers);
    const [tab, setTab] = useState(() => {
        if (typeof window === 'undefined') return 'hoy';
        try {
            const p = new URLSearchParams(window.location.search).get('tab');
            if (p && ['hoy', 'compras', 'catalogo', 'clientes', 'control'].includes(p)) return p;
        } catch { /* noop */ }
        return 'hoy';
    });
    const [data, setData] = useState({});
    const dataRef = useRef({});
    dataRef.current = data;
    const loadedAtRef = useRef({});
    const [busy, setBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [liveUp, setLiveUp] = useState(false);
    const [connectionLost, setConnectionLost] = useState(false);
    const [lastSyncedAt, setLastSyncedAt] = useState(null);
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [stockFilter, setStockFilter] = useState('all'); // all | low | out
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [customerFilter, setCustomerFilter] = useState('all'); // all | debt | credit
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [modal, setModal] = useState(null);
    const [savedProductDraft, setSavedProductDraft] = useState(() => loadProductDraft('supervisor'));
    const [syncFeedback, setSyncFeedback] = useState({ pendingCount: 0, productStates: {} });
    const [rateDraft, setRateDraft] = useState({ rateMode: 'bcv', customRate: '', copEnabled: false, tasaCop: '' });
    const rateDirtyRef = useRef(false);
    const noticeTimerRef = useRef(null);

    const refreshSavedDraft = useCallback(() => {
        setSavedProductDraft(loadProductDraft('supervisor'));
    }, []);

    useEffect(() => {
        if (!modal) refreshSavedDraft();
    }, [modal, refreshSavedDraft]);

    const refreshSyncFeedback = useCallback(() => {
        if (typeof client?.getSyncFeedback === 'function') {
            setSyncFeedback(client.getSyncFeedback());
        }
    }, [client]);

    const showTimedNotice = useCallback((msg, durationMs = 5000) => {
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
        setNotice(msg || null);
        if (msg && durationMs > 0) {
            noticeTimerRef.current = setTimeout(() => {
                setNotice((cur) => (cur === msg ? null : cur));
            }, durationMs);
        }
    }, []);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [tab, deferredSearch, stockFilter, categoryFilter, customerFilter]);

    const fetchTabData = useCallback((which, opts) => {
        const fnMap = {
            hoy: () => L.loadDaySummary(client, opts),
            ventas: () => L.loadRecentSales(client, opts),
            cierres: () => L.loadSupervisorClosures(client, opts),
            productos: () => L.loadSupervisorProducts(client, opts),
            comprar: () => L.loadSupervisorProducts(client, opts),
            inventario: () => L.loadStock(client, opts),
            clientes: () => (hasCustomLoaders || typeof client?.rpc !== 'function' ? L.loadCustomers(client, opts) : L.loadSupervisorCustomers(client, opts)),
            proveedores: () => L.loadSupervisorSuppliers(client, opts),
            control: () => L.loadSupervisorControl(client, opts),
            tasa: async () => {
                const r = await L.loadCurrentRate(client, opts);
                if (opts?.forceRateReset || !rateDirtyRef.current) {
                    rateDirtyRef.current = false;
                    setRateDraft({
                        rateMode: r.rateMode || 'bcv',
                        customRate: r.customRate || '',
                        copEnabled: Boolean(r.copEnabled),
                        tasaCop: r.tasaCop || '',
                    });
                }
                return r;
            },
            diferencias: () => L.loadDiscrepancies(client, opts),
        };
        const fn = fnMap[which];
        return fn ? fn() : Promise.resolve(undefined);
    }, [L, client, hasCustomLoaders]);

    const load = useCallback(async (which, { forceRateReset = false, force = false } = {}) => {
        if (!force && dataRef.current[which] !== undefined && (Date.now() - (loadedAtRef.current[which] || 0)) < TAB_STALE_MS) {
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const value = await fetchTabData(which, { force, forceRateReset });
            if (value !== undefined) {
                const now = Date.now();
                loadedAtRef.current[which] = now;
                setLastSyncedAt(now);
                setData((d) => ({ ...d, [which]: value }));
            }
            refreshSyncFeedback();
            setConnectionLost(false);
            if (client?.isCloudSupervisor) setLiveUp(true);
        } catch (e) {
            setConnectionLost(true);
            if (client?.isCloudSupervisor) setLiveUp(false);
            setError(e?.message || 'No se pudieron cargar los datos.');
        } finally {
            setBusy(false);
        }
    }, [fetchTabData, refreshSyncFeedback]);

    useEffect(() => {
        load(tab);
        const canQuery = typeof client?.from === 'function';
        const background = tab === 'hoy'
            ? [
                ['ventas', Boolean(loaders.loadRecentSales || canQuery)],
                ['productos', Boolean(loaders.loadSupervisorProducts || canQuery)],
                ['clientes', Boolean(loaders.loadCustomers || loaders.loadSupervisorCustomers || canQuery)],
                ['diferencias', Boolean(loaders.loadDiscrepancies || canQuery)],
                ['tasa', Boolean(loaders.loadCurrentRate || canQuery)],
                ['control', Boolean(loaders.loadSupervisorControl || canQuery)],
            ]
            : tab === 'productos' || tab === 'comprar'
                ? [
                    ['tasa', Boolean(loaders.loadCurrentRate || canQuery)],
                    ...(tab === 'comprar' ? [['ventas', Boolean(loaders.loadRecentSales || canQuery)]] : []),
                ]
                : [];
        for (const [bgTab, allowed] of background) {
            if (!allowed) continue;
            if (dataRef.current[bgTab] !== undefined && (Date.now() - (loadedAtRef.current[bgTab] || 0)) < TAB_STALE_MS) {
                continue;
            }
            fetchTabData(bgTab, { force: false })
                .then((value) => {
                    if (value !== undefined) {
                        loadedAtRef.current[bgTab] = Date.now();
                        setData((d) => ({ ...d, [bgTab]: value }));
                    }
                })
                .catch(() => {});
        }
    }, [load, tab, client, loaders, fetchTabData]);

    const tabRef = useRef(tab);
    const loadRef = useRef(load);
    const loadersRef = useRef(loaders);
    const modalRef = useRef(modal);
    const syncFeedbackPendingRef = useRef(0);
    const fetchTabDataRef = useRef(fetchTabData);
    const refreshSyncFeedbackRef = useRef(refreshSyncFeedback);
    tabRef.current = tab;
    loadRef.current = load;
    loadersRef.current = loaders;
    modalRef.current = modal;
    syncFeedbackPendingRef.current = syncFeedback.pendingCount || 0;
    fetchTabDataRef.current = fetchTabData;
    refreshSyncFeedbackRef.current = refreshSyncFeedback;

    useEffect(() => () => {
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    }, []);

    // Actualización silenciosa en vivo para Modo Supervisor por Internet (cada 12 s;
    // consulta condicional por pushed_at para no re-descargar megas si no hubo cambios)
    useEffect(() => {
        if (!client?.isCloudSupervisor) return undefined;
        let disposed = false;
        let inFlight = false;

        const silentPoll = async () => {
            if (disposed || inFlight) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            if (modalRef.current !== null || savingRef.current || syncFeedbackPendingRef.current > 0) return;

            inFlight = true;
            try {
                const activeTab = tabRef.current;
                const primaryValue = await fetchTabDataRef.current(activeTab, { force: true });
                if (disposed) return;

                const updates = {};
                if (primaryValue !== undefined) {
                    loadedAtRef.current[activeTab] = Date.now();
                    updates[activeTab] = primaryValue;
                }

                const canQuery = typeof client?.from === 'function';
                const ld = loadersRef.current || EMPTY_LOADERS;
                const hasTabLoader = {
                    hoy: Boolean(ld.loadDaySummary || canQuery),
                    ventas: Boolean(ld.loadRecentSales || canQuery),
                    cierres: Boolean(ld.loadSupervisorClosures || canQuery),
                    productos: Boolean(ld.loadSupervisorProducts || canQuery),
                    inventario: Boolean(ld.loadStock || canQuery),
                    clientes: Boolean(ld.loadCustomers || ld.loadSupervisorCustomers || canQuery),
                    proveedores: Boolean(ld.loadSupervisorSuppliers || canQuery),
                    control: Boolean(ld.loadSupervisorControl || canQuery),
                    tasa: Boolean(ld.loadCurrentRate || canQuery),
                    diferencias: Boolean(ld.loadDiscrepancies || canQuery),
                };

                const nowMs = Date.now();
                const companionTabs = (
                    activeTab === 'hoy'
                        ? ['ventas', 'productos', 'clientes', 'diferencias', 'tasa']
                        : ['diferencias', 'tasa'].filter((t) => t !== activeTab)
                ).filter((t) => hasTabLoader[t] && (nowMs - (loadedAtRef.current[t] || 0)) >= COMPANION_STALE_MS);

                if (companionTabs.length > 0) {
                    const bgResults = await Promise.allSettled(
                        companionTabs.map((t) => fetchTabDataRef.current(t, { force: false })),
                    );
                    if (disposed) return;
                    bgResults.forEach((res, idx) => {
                        if (res.status === 'fulfilled' && res.value !== undefined) {
                            const t = companionTabs[idx];
                            loadedAtRef.current[t] = Date.now();
                            updates[t] = res.value;
                        }
                    });
                }

                if (Object.keys(updates).length > 0) {
                    setLastSyncedAt(Date.now());
                    setData((d) => ({ ...d, ...updates }));
                }
                refreshSyncFeedbackRef.current?.();
                setConnectionLost(false);
                setLiveUp(true);
            } catch {
                if (!disposed) {
                    setLiveUp(false);
                    setConnectionLost(true);
                }
            } finally {
                inFlight = false;
            }
        };

        const interval = setInterval(silentPoll, CLOUD_POLL_MS);
        return () => {
            disposed = true;
            clearInterval(interval);
        };
    }, [client]);

    useEffect(() => {
        if (!client?.isCloudSupervisor || syncFeedback.pendingCount <= 0) return undefined;
        let attempts = 0;
        const interval = setInterval(async () => {
            attempts += 1;
            if (attempts > 12) {
                clearInterval(interval);
                return;
            }
            loadedAtRef.current = {};
            await loadRef.current?.(tabRef.current, { force: true });
            const outcome = client?.consumeOutcome?.();
            if (outcome?.status === 'applied') {
                setError(null);
                showTimedNotice(outcome.message || 'Confirmado: cambio aplicado en la Caja Principal.', 5000);
            } else if (outcome?.status === 'failed') {
                setNotice(null);
                setError(outcome.message || 'No se pudo aplicar el cambio en la Caja Principal.');
            } else {
                const rollbackErr = client?.consumeRollbackError?.();
                if (rollbackErr) {
                    setNotice(null);
                    setError(rollbackErr);
                }
            }
        }, 2500);
        return () => clearInterval(interval);
    }, [client, syncFeedback.pendingCount, showTimedNotice]);

    useEffect(() => {
        if (typeof window === 'undefined' && typeof document === 'undefined') return undefined;
        const refreshOnWake = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            loadedAtRef.current = {};
            loadRef.current?.(tabRef.current, { force: true });
        };
        const handleOffline = () => {
            setLiveUp(false);
            setConnectionLost(true);
        };
        window?.addEventListener?.('online', refreshOnWake);
        window?.addEventListener?.('offline', handleOffline);
        document?.addEventListener?.('visibilitychange', refreshOnWake);
        return () => {
            window?.removeEventListener?.('online', refreshOnWake);
            window?.removeEventListener?.('offline', handleOffline);
            document?.removeEventListener?.('visibilitychange', refreshOnWake);
        };
    }, []);

    // Actualización en vivo por SSE / Realtime cuando alguna caja registra cambios.
    useEffect(() => {
        if (typeof client?.channel !== 'function') return undefined;
        let timer = null;
        const scheduleReload = (table, collection = null) => {
            loadedAtRef.current = {};
            if (tabRef.current === 'tasa' && (table !== 'account_sync_state' || (collection && collection !== 'settings'))) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(async () => {
                const activeTab = tabRef.current;
                await loadRef.current?.(activeTab, { force: true });
                const canQuery = typeof client?.from === 'function';
                const ld = loadersRef.current || EMPTY_LOADERS;
                const extraTabs = activeTab === 'hoy'
                    ? [
                        ['ventas', Boolean(ld.loadRecentSales || canQuery)],
                        ['productos', Boolean(ld.loadSupervisorProducts || canQuery)],
                        ['clientes', Boolean(ld.loadCustomers || ld.loadSupervisorCustomers || canQuery)],
                        ['diferencias', Boolean(ld.loadDiscrepancies || canQuery)],
                        ['tasa', Boolean(ld.loadCurrentRate || canQuery)],
                    ]
                    : [
                        ...(table === 'stock_discrepancies' && activeTab !== 'diferencias' ? [['diferencias', Boolean(ld.loadDiscrepancies || canQuery)]] : []),
                        ...(collection === 'settings' && activeTab !== 'tasa' ? [['tasa', Boolean(ld.loadCurrentRate || canQuery)]] : []),
                    ];
                for (const [extraTab, allowed] of extraTabs) {
                    if (!allowed) continue;
                    fetchTabDataRef.current(extraTab, { force: true })
                        .then((value) => {
                            if (value !== undefined) {
                                loadedAtRef.current[extraTab] = Date.now();
                                setData((d) => ({ ...d, [extraTab]: value }));
                            }
                        })
                        .catch(() => {});
                }
            }, 250);
        };
        const channelCtrl = keepChannel(
            client,
            'supervisor-dashboard-live',
            (ch) => ch
                .on('postgres_changes', { event: '*', schema: 'public', table: 'account_sync_state' }, (payload) => scheduleReload('account_sync_state', payload?.new?.collection))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_levels' }, () => scheduleReload('stock_levels'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_balances' }, () => scheduleReload('customer_balances'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_balances' }, () => scheduleReload('supplier_balances'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'account_devices' }, () => scheduleReload('account_devices'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_discrepancies' }, () => scheduleReload('stock_discrepancies')),
            {
                onUp: ({ reconnected } = {}) => {
                    setLiveUp(true);
                    setConnectionLost(false);
                    if (reconnected) {
                        loadedAtRef.current = {};
                        loadRef.current?.(tabRef.current, { force: true });
                    }
                },
                onDown: () => {
                    setLiveUp(false);
                    setConnectionLost(true);
                },
            },
        );
        return () => {
            if (timer) clearTimeout(timer);
            channelCtrl?.dispose?.();
        };
    }, [client]);

    const runAction = async (fn, successMsg, refreshTabs = [tab]) => {
        if (savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            await fn();
            loadedAtRef.current = {};
            for (const t of refreshTabs) {
                await load(t, { force: true });
            }
            refreshSyncFeedback();
            const outcome = client?.consumeOutcome?.();
            const immediateRollback = outcome?.status === 'failed' ? outcome.message : client?.consumeRollbackError?.();
            if (immediateRollback) {
                setError(immediateRollback);
                setModal(null);
                return;
            }
            setModal(null);
            if (outcome?.status === 'applied') {
                showTimedNotice(outcome.message || successMsg || 'Cambio aplicado en la Caja Principal.', 5000);
            } else if (client?.isCloudSupervisor) {
                showTimedNotice(successMsg ? `${successMsg} Esperando confirmación de Caja Principal…` : 'Enviado · esperando confirmación de Caja Principal…', 6000);
            } else if (successMsg) {
                showTimedNotice(`${successMsg} Aplicado en tiempo real.`, 4500);
            }
        } catch (e) {
            setError(e?.message || 'No se pudo completar la operación.');
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const current = data[tab];

    const productCategories = useMemo(() => {
        if (tab !== 'productos' || !current?.products) return [];
        const cats = new Set();
        for (const p of current.products) {
            if (p.category) cats.add(p.category);
        }
        return [...cats].sort((a, b) => a.localeCompare(b));
    }, [tab, current]);

    const inventoryValuation = useMemo(() => {
        if (tab !== 'productos' || !current?.products) return null;
        return calculateInventoryMetrics(
            current.products.map((p) => ({
                id: p.id,
                name: p.name,
                stock: Number(p.totalStock) || 0,
                priceUsd: Number(p.priceUsd) || 0,
                costUsd: Number(p.costUsd) || 0,
                lowStockAlert: Number(p.lowStockAlert ?? 5),
                unitsPerPackage: Number(p.unitsPerPackage) || 1,
            })),
        );
    }, [tab, current]);

    const filteredProducts = useMemo(() => {
        if (tab !== 'productos' || !current?.products) return [];
        const q = deferredSearch.trim().toLowerCase();
        return current.products.filter((p) => {
            if (stockFilter === 'out' && (Number(p.totalStock) || 0) > 0) return false;
            if (stockFilter === 'low') {
                const st = Number(p.totalStock) || 0;
                const alert = Number(p.lowStockAlert ?? 5);
                if (st <= 0 || st > alert) return false;
            }
            if (categoryFilter !== 'all' && (p.category || 'otros') !== categoryFilter) return false;
            if (q && !(p.searchText ?? `${p.name} ${p.barcode || ''}`.toLowerCase()).includes(q)) return false;
            return true;
        });
    }, [tab, current, deferredSearch, stockFilter, categoryFilter]);

    const filteredInventory = useMemo(() => {
        if (tab !== 'inventario' || !current?.products) return [];
        const q = deferredSearch.trim().toLowerCase();
        if (!q) return current.products;
        return current.products.filter((p) =>
            (p.searchText ?? String(p.name || '').toLowerCase()).includes(q),
        );
    }, [tab, current, deferredSearch]);

    const customerTotals = useMemo(() => {
        if (tab !== 'clientes' || !Array.isArray(current)) return { totalDebt: 0, totalCredit: 0, debtorsCount: 0 };
        let totalDebt = 0;
        let totalCredit = 0;
        let debtorsCount = 0;
        for (const c of current) {
            const bal = Number(c.balance) || 0;
            if (bal < 0) {
                totalDebt += -bal;
                debtorsCount += 1;
            } else if (bal > 0) {
                totalCredit += bal;
            }
        }
        return { totalDebt, totalCredit, debtorsCount };
    }, [tab, current]);

    const filteredCustomers = useMemo(() => {
        if (tab !== 'clientes' || !Array.isArray(current)) return [];
        const q = deferredSearch.trim().toLowerCase();
        return current.filter((c) => {
            const bal = Number(c.balance) || 0;
            if (customerFilter === 'debt' && bal >= 0) return false;
            if (customerFilter === 'credit' && bal <= 0) return false;
            if (q && !(c.searchText ?? `${c.name} ${c.phone || ''}`.toLowerCase()).includes(q)) return false;
            return true;
        });
    }, [tab, current, deferredSearch, customerFilter]);

    const showMore = useCallback(() => {
        setVisibleCount((c) => c + PAGE_SIZE);
    }, []);

    const handleJumpTab = useCallback((nextTab, nextFilter = null) => {
        rateDirtyRef.current = false;
        setSearch('');
        setNotice(null);
        if (nextTab === 'productos' && (nextFilter === 'low' || nextFilter === 'out')) {
            setStockFilter(nextFilter);
        } else {
            setStockFilter('all');
        }
        setCategoryFilter('all');
        setCustomerFilter('all');
        setTab(nextTab);
    }, []);

    const discrepanciesCount = Array.isArray(data.diferencias) ? data.diferencias.length : 0;
    const rateRaw = data.tasa?.raw || {};
    const autoRates = rateRaw.autoRates || {};
    const resolvedRates = {
        bcv: Number(autoRates.bcv || rateRaw.bcvRate) || 0,
        euro: Number(autoRates.euro || rateRaw.euroRate) || 0,
        usdt: Number(autoRates.usdt || rateRaw.usdtRate) || 0,
        manual: Number(rateDraft.customRate || data.tasa?.customRate) || 0,
    };
    const activeModeRate = resolvedRates[data.tasa?.rateMode] || 0;
    const rateChipNum = activeModeRate || Number(rateRaw.effectiveRate || resolvedRates.bcv || resolvedRates.manual) || 0;
    const rateChipMode = ({ bcv: 'BCV', euro: 'Euro', usdt: 'USDT', manual: 'Manual' })[data.tasa?.rateMode] || 'Tasa';

    return (
        <div className="min-h-screen overflow-x-clip bg-slate-50 dark:bg-slate-950 pb-24 sm:pb-10">
            <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-100 dark:border-slate-800 px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-2">
                <div className="order-1 shrink-0 flex items-center">
                    <img src={APP_ICON_SRC} alt={NUBE_BRAND.name} className="h-8 w-8 rounded-xl object-contain sm:hidden select-none" />
                    <SafeImg
                        src="./logo.png"
                        alt={NUBE_BRAND.name}
                        className="hidden sm:block h-8 w-auto object-contain dark:hidden select-none"
                        fallback={<img src={APP_ICON_SRC} alt={NUBE_BRAND.name} className="h-8 w-8 rounded-xl object-contain" />}
                    />
                    <SafeImg
                        src="./logodark.png"
                        alt={NUBE_BRAND.name}
                        className="hidden sm:dark:block h-8 w-auto object-contain select-none"
                        fallback={<img src={APP_ICON_SRC} alt={NUBE_BRAND.name} className="h-8 w-8 rounded-xl object-contain" />}
                    />
                </div>
                <div className="order-2 flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-widest text-brand">Supervisor</span>
                        <span
                            data-testid="supervisor-app-version"
                            title={`Versión instalada: v${APP_VERSION}`}
                            className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-bold px-2 py-0.5 tabular-nums"
                        >
                            v{APP_VERSION}
                        </span>
                        {liveUp ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-black px-2 py-0.5" data-testid="supervisor-live-badge">
                                <Wifi size={10} />En vivo
                            </span>
                        ) : connectionLost && lastSyncedAt && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-black px-2 py-0.5" data-testid="supervisor-offline-badge">
                                <WifiOff size={10} />Sin señal · {hora(new Date(lastSyncedAt).toISOString())}
                            </span>
                        )}
                    </div>
                    <p className="text-xs sm:text-sm font-black text-slate-800 dark:text-white truncate">{accountName} · {memberName}</p>
                </div>
                <div className="order-3 sm:order-4 flex items-center gap-2 shrink-0">
                    <button type="button" aria-label="Actualizar" onClick={() => { rateDirtyRef.current = false; load(tab, { forceRateReset: true, force: true }); }} className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0">
                        {busy ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
                    </button>
                    <button type="button" aria-label="Salir" data-testid="supervisor-logout-btn" onClick={() => setModal({ kind: 'confirmLogout' })} className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-slate-800 cursor-pointer shrink-0">
                        <LogOut size={18} />
                    </button>
                </div>
                <div className="order-4 sm:order-3 w-full sm:w-auto flex flex-wrap items-center gap-1.5 pt-1.5 sm:pt-0 border-t border-slate-100 dark:border-slate-800/70 sm:border-0">
                    <button
                        type="button"
                        onClick={() => handleJumpTab('tasa')}
                        data-testid="owner-tab-tasa"
                        className={`px-2.5 py-1 rounded-full text-[11px] font-black flex items-center gap-1 shrink-0 max-w-full cursor-pointer border transition-colors ${
                            tab === 'tasa'
                                ? 'bg-brand text-white border-brand'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-slate-700 hover:border-brand/50'
                        }`}
                        title="Configurar tasa compartida"
                    >
                        <DollarSign size={12} className={tab === 'tasa' ? 'text-white' : 'text-brand'} />
                        <span className="truncate tabular-nums">
                            <span className="sm:hidden text-slate-400 font-bold mr-1">Tasa:</span>
                            {rateChipNum > 0 ? bs(rateChipNum) : rateChipMode}
                        </span>
                    </button>
                </div>
            </header>

            <SupervisorNav
                activeLeaf={tab}
                discrepanciesCount={discrepanciesCount}
                sedesCount={data.productos?.sedes?.length ?? 0}
                onSelectTab={handleJumpTab}
            />

            <main className="p-3 sm:p-4 max-w-4xl mx-auto">
                {savedProductDraft && modal?.kind !== 'product' && canEdit && (
                    <div
                        role="region"
                        aria-label="Borrador pendiente"
                        data-testid="supervisor-draft-banner"
                        className="text-xs sm:text-sm bg-brand-light/60 dark:bg-slate-900 border border-brand/30 rounded-2xl px-3.5 py-2.5 mb-3 flex flex-wrap items-center justify-between gap-2.5"
                    >
                        <div className="flex items-center gap-2 min-w-0">
                            <History size={16} className="shrink-0 text-brand" />
                            <div className="min-w-0">
                                <p className="font-black text-slate-800 dark:text-white truncate">
                                    Borrador pendiente · «{savedProductDraft.productName || (savedProductDraft.mode === 'edit' ? 'Producto en edición' : 'Nuevo producto')}»
                                </p>
                                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    {savedProductDraft.mode === 'edit' ? 'Edición sin guardar' : 'Producto nuevo sin guardar'} · {formatDraftAge(savedProductDraft.savedAt)}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                data-testid="supervisor-resume-draft"
                                onClick={() => {
                                    const list = data.productos?.products || [];
                                    const matched = savedProductDraft.productId
                                        ? (list.find((p) => p.id === savedProductDraft.productId) || { id: savedProductDraft.productId, name: savedProductDraft.productName || 'Producto' })
                                        : null;
                                    setModal({
                                        kind: 'product',
                                        product: matched,
                                        sedeId: savedProductDraft.sedeId || '',
                                        resumeDraft: savedProductDraft,
                                    });
                                }}
                                className="px-3 py-1.5 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black cursor-pointer"
                            >
                                Continuar borrador
                            </button>
                            <button
                                type="button"
                                data-testid="supervisor-discard-draft"
                                onClick={() => {
                                    clearProductDraft('supervisor');
                                    refreshSavedDraft();
                                }}
                                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                            >
                                Descartar
                            </button>
                        </div>
                    </div>
                )}
                {syncFeedback.pendingCount > 0 && (
                    <div
                        role="status"
                        data-testid="supervisor-pending-sync-banner"
                        className="text-xs sm:text-sm font-black text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl px-3.5 py-2.5 mb-3 flex items-center justify-between gap-2"
                    >
                        <span className="flex items-center gap-2 min-w-0">
                            <Loader2 size={15} className="animate-spin shrink-0 text-amber-600" />
                            <span className="truncate">
                                Esperando confirmación de la Caja Principal ({syncFeedback.pendingCount} cambio{syncFeedback.pendingCount === 1 ? '' : 's'} pendiente{syncFeedback.pendingCount === 1 ? '' : 's'})…
                            </span>
                        </span>
                    </div>
                )}
                {error && (
                    <div role="alert" className="text-sm font-bold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200/80 dark:border-red-900/50 rounded-2xl px-3.5 py-2.5 mb-3 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                            <AlertTriangle size={16} className="shrink-0" />
                            <span>{error}</span>
                        </span>
                        <button type="button" aria-label="Cerrar error" onClick={() => setError(null)} className="p-1 rounded-full hover:bg-red-100 dark:hover:bg-red-900/40 shrink-0 cursor-pointer">
                            <X size={14} />
                        </button>
                    </div>
                )}
                {notice && (
                    <div role="status" className="text-sm font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl px-3.5 py-2.5 mb-3 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                            <CheckCircle2 size={16} className="shrink-0" />
                            <span>{notice}</span>
                        </span>
                        <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)} className="p-1 rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-900/40 shrink-0 cursor-pointer">
                            <X size={14} />
                        </button>
                    </div>
                )}

                {!current && busy && <div className="flex justify-center py-10 text-brand"><Loader2 className="animate-spin" /></div>}

                {tab === 'hoy' && current && (
                    <SupervisorTodayPanel
                        daySummary={current}
                        devices={data.control?.devices || []}
                        sales={data.ventas || []}
                        products={data.productos?.products || []}
                        customers={Array.isArray(data.clientes) ? data.clientes : []}
                        bcvRate={rateChipNum}
                        discrepanciesCount={Array.isArray(data.diferencias) ? data.diferencias.length : 0}
                        onJumpTab={handleJumpTab}
                        onInspectSale={(sale) => setModal({ kind: 'saleDetail', sale })}
                    />
                )}

                {tab === 'cierres' && current && (
                    <SupervisorClosuresPanel closures={current} />
                )}

                {tab === 'proveedores' && current && (
                    <SupervisorSuppliersPanel data={current} search={search} onSearchChange={setSearch} />
                )}

                {tab === 'ventas' && current && (current.length ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
                        {current.map((s) => {
                            const p = s.payload && typeof s.payload === 'object' ? s.payload : {};
                            const itemsCount = Array.isArray(p.items) ? p.items.length : 0;
                            const customerName = p.customerName || p.cliente || '';
                            return (
                                <li
                                    key={s.id}
                                    onClick={() => setModal({ kind: 'saleDetail', sale: s })}
                                    data-testid={`supervisor-sale-row-${s.id}`}
                                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                                >
                                    <div className="min-w-0 flex-1">
                                        <span className="font-black text-slate-800 dark:text-white block truncate">{s.number}{s.offline ? ' · sin internet' : ''}</span>
                                        <span className="block text-slate-400 text-xs truncate">
                                            {hora(s.server_at)}
                                            {itemsCount > 0 ? ` · ${itemsCount} prod.` : ''}
                                            {customerName ? ` · ${customerName}` : ''}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={`font-bold tabular-nums ${s.status === 'anulada' ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-200'}`}>
                                            {usd(s.total_usd)}
                                        </span>
                                        {s.status === 'anulada' && (
                                            <span
                                                title={s.void_reason || ''}
                                                data-testid={`supervisor-voided-${s.id}`}
                                                className={`text-[10px] font-black uppercase px-2 py-1 rounded-full ${s.voided_offline ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}
                                            >
                                                {s.voided_offline
                                                    ? `Anulada sin conexión${s.void_auth_method === 'badge' ? ' · carnet' : s.void_auth_method === 'pin' ? ' · PIN' : ''}`
                                                    : 'Anulada'}
                                            </span>
                                        )}
                                        <ChevronRight size={15} className="text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true" />
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                ) : <Empty text="Todavía no hay ventas registradas." />)}

                {tab === 'productos' && current && (
                    <div className="space-y-3" data-testid="supervisor-products-panel">
                        {inventoryValuation && (
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5" data-testid="supervisor-inventory-valuation">
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Costo total</p>
                                    <p className="text-base font-black text-slate-800 dark:text-white mt-0.5">{usd(inventoryValuation.totalCost)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Valor venta</p>
                                    <p className="text-base font-black text-brand mt-0.5">{usd(inventoryValuation.totalRetail)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Ganancia esperada</p>
                                    <p className="text-base font-black text-emerald-600 mt-0.5">{usd(inventoryValuation.expectedProfit)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Unidades / Catálogo</p>
                                    <p className="text-base font-black text-slate-800 dark:text-white mt-0.5">
                                        {inventoryValuation.totalQty} <span className="text-xs font-bold text-slate-400">({inventoryValuation.count} prod.)</span>
                                    </p>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Buscar producto o código de barras…"
                                    className={`${INPUT} pl-9`}
                                    data-testid="supervisor-product-search"
                                />
                            </div>
                            {canEdit && (
                                <div className="flex gap-2 shrink-0">
                                    <button
                                        type="button"
                                        data-testid="supervisor-batch-stock-btn"
                                        onClick={() => setModal({ kind: 'batchStock' })}
                                        className="rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-black px-3.5 py-2.5 text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                                    >
                                        <PackagePlus size={16} />Ajustar varios
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="supervisor-add-product"
                                        onClick={() => setModal({
                                            kind: 'product',
                                            product: null,
                                            name: '',
                                            priceUsd: '',
                                            costUsd: '',
                                            barcode: '',
                                            category: 'otros',
                                            unit: 'unidad',
                                            unitsPerPackage: '1',
                                            lowStockAlert: '5',
                                            initialStock: '',
                                            sedeId: current.sedes?.[0]?.id || sedeId || '',
                                        })}
                                        className="rounded-xl bg-brand hover:bg-brand-dark text-white font-black px-4 py-2.5 text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                                    >
                                        <Plus size={16} />Nuevo producto
                                    </button>
                                </div>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex gap-1.5 flex-wrap">
                                {[
                                    ['all', `Todos (${current.products.length})`, 'supervisor-filter-all'],
                                    ['low', `Por acabarse (${inventoryValuation?.lowStockCount || 0})`, 'supervisor-filter-low'],
                                    ['out', `Agotados (${inventoryValuation?.outOfStockCount || 0})`, 'supervisor-filter-out'],
                                ].map(([id, label, tid]) => (
                                    <button
                                        key={id}
                                        type="button"
                                        data-testid={tid}
                                        onClick={() => setStockFilter(id)}
                                        className={`px-3 py-1.5 rounded-full text-xs font-black cursor-pointer ${
                                            stockFilter === id
                                                ? 'bg-brand text-white'
                                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {productCategories.length > 1 && (
                                <CustomSelect
                                    value={categoryFilter}
                                    onChange={setCategoryFilter}
                                    testId="supervisor-filter-category"
                                    ariaLabel="Filtrar por categoría"
                                    className="min-w-[175px] max-w-full"
                                    buttonClassName="!rounded-xl !border-slate-200 dark:!border-slate-700 !bg-white dark:!bg-slate-900 !px-3 !py-1.5 !text-xs !font-bold !text-slate-700 dark:!text-slate-200 !shadow-none"
                                    options={[
                                        { value: 'all', label: 'Todas las categorías' },
                                        ...productCategories.map((cat) => ({ value: cat, label: cat })),
                                    ]}
                                />
                            )}
                        </div>

                        {filteredProducts.length ? (
                            <>
                                <ul className="space-y-2.5">
                                    {filteredProducts.slice(0, visibleCount).map((p) => (
                                        <SupervisorProductCard
                                            key={p.id}
                                            product={p}
                                            sedes={current.sedes || []}
                                            bcvRate={rateChipNum}
                                            canEdit={canEdit}
                                            syncState={syncFeedback.productStates?.[p.id] || null}
                                            onOpenStockModal={(prod) => setModal({
                                                kind: 'stock',
                                                product: prod,
                                                reason: 'COMPRA',
                                                qty: '',
                                                note: '',
                                                sedeId: current.sedes?.[0]?.id || sedeId || '',
                                            })}
                                            onQuickStock={(prod, targetQty) => {
                                                const currentQty = Number(prod.totalStock) || 0;
                                                const delta = Math.round((targetQty - currentQty) * 10000) / 10000;
                                                if (!Number.isFinite(delta) || delta === 0) return;
                                                runAction(
                                                    () => L.adjustSupervisorStock(client, sessionToken, {
                                                        productId: prod.id,
                                                        reason: 'AJUSTE',
                                                        qty: delta,
                                                        note: `Edición rápida desde Supervisor (${currentQty} → ${targetQty})`,
                                                        sedeId: current.sedes?.[0]?.id || sedeId || null,
                                                    }),
                                                    `Existencia de «${prod.name}» ajustada (${delta > 0 ? `+${delta}` : delta}).`,
                                                    ['productos'],
                                                );
                                            }}
                                            onEdit={(prod) => setModal({
                                                kind: 'product',
                                                product: prod,
                                                name: prod.name,
                                                priceUsd: String(prod.priceUsd),
                                                costUsd: prod.costUsd ? String(prod.costUsd) : '',
                                                barcode: prod.barcode || '',
                                                category: prod.category || 'otros',
                                                unit: prod.unit || 'unidad',
                                                unitsPerPackage: String(prod.unitsPerPackage ?? 1),
                                                lowStockAlert: String(prod.lowStockAlert ?? 5),
                                                initialStock: '',
                                                sedeId: current.sedes?.[0]?.id || sedeId || '',
                                            })}
                                        />
                                    ))}
                                </ul>
                                <LoadMoreFooter
                                    shown={Math.min(visibleCount, filteredProducts.length)}
                                    total={filteredProducts.length}
                                    noun="productos"
                                    testId="supervisor-load-more-products"
                                    onLoadMore={showMore}
                                />
                            </>
                        ) : <Empty text="No hay productos que coincidan con el filtro." />}
                    </div>
                )}

                {tab === 'comprar' && (data.comprar || data.productos) && (
                    <SupervisorShoppingListPanel
                        products={(data.comprar || data.productos)?.products || []}
                        rotationByProductId={(data.comprar || data.productos)?.rotationByProductId || null}
                        recentSales={data.ventas || []}
                        bcvRate={rateChipNum}
                        accountName={accountName}
                    />
                )}

                {tab === 'inventario' && current && (current.products.length ? (
                    <div className="space-y-3">
                        <div className="relative">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Filtrar inventario…"
                                className={`${INPUT} pl-9`}
                                data-testid="supervisor-inventory-search"
                            />
                        </div>
                        {/* Móvil (< sm): tarjetas por producto y sede sin scroll horizontal */}
                        <ul className="sm:hidden space-y-2">
                            {filteredInventory.slice(0, visibleCount).map((p) => (
                                <li key={p.productId} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 space-y-2">
                                    <div className="flex items-center justify-between gap-2 min-w-0">
                                        <span className="font-bold text-xs text-slate-800 dark:text-white truncate">{p.name}</span>
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black shrink-0 tabular-nums ${p.total <= 0 ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
                                            Total: {p.total}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {current.sedes.map((s) => (
                                            <span key={s} className={`rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2 py-1 text-[11px] font-bold tabular-nums ${(p.sedes[s] ?? 0) < 0 ? 'text-rose-600' : 'text-slate-600 dark:text-slate-300'}`}>
                                                {s}: {p.sedes[s] ?? 0}
                                            </span>
                                        ))}
                                    </div>
                                </li>
                            ))}
                        </ul>
                        {/* Escritorio (sm+): tabla comparativa por sede */}
                        <div className="hidden sm:block overflow-x-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="text-slate-400 text-left">
                                        <th className="p-2.5">Producto</th>
                                        {current.sedes.map((s) => <th key={s} className="text-right p-2.5">{s}</th>)}
                                        <th className="text-right p-2.5">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredInventory.slice(0, visibleCount).map((p) => (
                                        <tr key={p.productId} className="border-t border-slate-100 dark:border-slate-800">
                                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-200">{p.name}</td>
                                            {current.sedes.map((s) => <td key={s} className={`text-right p-2.5 ${p.sedes[s] < 0 ? 'text-red-600 font-black' : ''}`}>{p.sedes[s] ?? 0}</td>)}
                                            <td className="text-right p-2.5 font-black">{p.total}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <LoadMoreFooter
                            shown={Math.min(visibleCount, filteredInventory.length)}
                            total={filteredInventory.length}
                            noun="productos"
                            testId="supervisor-load-more-inventory"
                            onLoadMore={showMore}
                        />
                    </div>
                ) : <Empty text="Todavía no hay stock cargado. Importa tu respaldo o haz un conteo." />)}

                {tab === 'clientes' && current && (
                    <div className="space-y-3" data-testid="supervisor-customers-panel">
                        {Array.isArray(current) && current.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5" data-testid="supervisor-customers-kpis">
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Por cobrar</p>
                                    <p className="text-lg font-black text-rose-600 mt-0.5 tabular-nums truncate">{usd(customerTotals.totalDebt)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">A favor</p>
                                    <p className="text-lg font-black text-emerald-600 mt-0.5 tabular-nums truncate">{usd(customerTotals.totalCredit)}</p>
                                </div>
                                <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Deudores</p>
                                    <p className="text-lg font-black text-slate-800 dark:text-white mt-0.5 tabular-nums">{customerTotals.debtorsCount}</p>
                                </div>
                            </div>
                        )}
                        <div className="space-y-2">
                            <div className="relative">
                                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Buscar cliente…"
                                    className={`${INPUT} pl-9`}
                                    data-testid="supervisor-customer-search"
                                />
                            </div>
                            <div className="flex gap-1.5 flex-wrap">
                                {[
                                    ['all', 'Todos', 'supervisor-customer-filter-all'],
                                    ['debt', 'Deben', 'supervisor-customer-filter-debt'],
                                    ['credit', 'A favor', 'supervisor-customer-filter-credit'],
                                ].map(([id, label, tid]) => (
                                    <button
                                        key={id}
                                        type="button"
                                        data-testid={tid}
                                        onClick={() => setCustomerFilter(id)}
                                        className={`px-3 py-1.5 rounded-full text-xs font-black cursor-pointer ${
                                            customerFilter === id
                                                ? 'bg-brand text-white'
                                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {filteredCustomers.length ? (
                            <>
                                <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    {filteredCustomers.slice(0, visibleCount).map((c) => (
                                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                                            <div className="min-w-0 flex-1">
                                                <span className="font-bold text-slate-700 dark:text-slate-200 block truncate">{c.name}</span>
                                                {c.phone && <span className="block text-xs text-slate-400 truncate">{c.phone}</span>}
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className={`font-black ${c.balance < 0 ? 'text-red-600' : c.balance > 0 ? 'text-emerald-600' : 'text-slate-400'}`}>
                                                    {c.balance < 0 ? `Debe ${usd(-c.balance)}` : c.balance > 0 ? `A favor ${usd(c.balance)}` : 'Sin saldo'}
                                                </span>
                                                {canEdit && typeof client?.rpc === 'function' && (
                                                    <button
                                                        type="button"
                                                        data-testid={`supervisor-abono-${c.id}`}
                                                        onClick={() => setModal({
                                                            kind: 'abono',
                                                            customer: c,
                                                            amountUsd: c.balance < 0 ? String(-c.balance) : '',
                                                            note: '',
                                                        })}
                                                        className="px-2.5 py-1.5 rounded-xl bg-brand/10 hover:bg-brand/20 text-brand text-xs font-black flex items-center gap-1 cursor-pointer"
                                                    >
                                                        <Wallet size={13} />Abono
                                                    </button>
                                                )}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                                <LoadMoreFooter
                                    shown={Math.min(visibleCount, filteredCustomers.length)}
                                    total={filteredCustomers.length}
                                    noun="clientes"
                                    testId="supervisor-load-more-customers"
                                    onLoadMore={showMore}
                                />
                            </>
                        ) : <Empty text="Ningún cliente debe ni tiene saldo a favor." />}
                    </div>
                )}

                {tab === 'tasa' && current && (
                    <form
                        data-testid="supervisor-rate-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(async () => {
                                await L.updateSupervisorRate(client, sessionToken, rateDraft);
                                rateDirtyRef.current = false;
                            }, 'Tasa actualizada en todas las cajas.');
                        }}
                        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-5 space-y-4 max-w-md"
                    >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                                <DollarSign size={18} className="text-brand" />
                                <h2 className="text-sm font-black text-slate-800 dark:text-white">Tasa compartida del negocio</h2>
                            </div>
                            {autoRates.updatedAt && (
                                <span className="text-[11px] font-bold text-slate-400">
                                    Actualizada {hora(autoRates.updatedAt)}
                                </span>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            {[
                                ['bcv', 'BCV Dólar'],
                                ['euro', 'BCV Euro'],
                                ['usdt', 'USDT / Paralela'],
                                ['manual', 'Tasa Manual'],
                            ].map(([mode, label]) => {
                                const val = resolvedRates[mode] || 0;
                                return (
                                    <button
                                        key={mode}
                                        type="button"
                                        data-testid={`supervisor-rate-mode-${mode}`}
                                        onClick={() => { rateDirtyRef.current = true; setRateDraft((d) => ({ ...d, rateMode: mode })); }}
                                        className={`rounded-xl border-2 px-3 py-2.5 text-left cursor-pointer transition-colors ${rateDraft.rateMode === mode ? 'border-brand bg-brand-light text-brand' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                                    >
                                        <span className="block text-[11px] font-bold opacity-85">{label}</span>
                                        <span
                                            data-testid={`supervisor-rate-value-${mode}`}
                                            className="block text-sm font-black tabular-nums mt-0.5"
                                        >
                                            {val > 0 ? bs(val) : (mode === 'manual' ? 'Personalizada' : 'Sin sincronizar')}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        {rateDraft.rateMode === 'manual' && (
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1">Valor en Bs por $1</label>
                                <input
                                    type="number"
                                    step="any"
                                    min="0.01"
                                    required
                                    data-testid="supervisor-custom-rate"
                                    value={rateDraft.customRate}
                                    onChange={(e) => { rateDirtyRef.current = true; setRateDraft((d) => ({ ...d, customRate: e.target.value })); }}
                                    placeholder="Ej. 95.50"
                                    className={INPUT}
                                />
                            </div>
                        )}
                        <div className="pt-1">
                            <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={rateDraft.copEnabled}
                                    onChange={(e) => { rateDirtyRef.current = true; setRateDraft((d) => ({ ...d, copEnabled: e.target.checked })); }}
                                />
                                Habilitar Peso Colombiano (COP)
                            </label>
                            {rateDraft.copEnabled && (
                                <input
                                    type="number"
                                    step="any"
                                    min="1"
                                    value={rateDraft.tasaCop}
                                    onChange={(e) => { rateDirtyRef.current = true; setRateDraft((d) => ({ ...d, tasaCop: e.target.value })); }}
                                    placeholder="COP por $1 (ej. 4100)"
                                    className={`${INPUT} mt-2`}
                                />
                            )}
                        </div>
                        {canEdit && (
                            <button type="submit" disabled={saving} data-testid="supervisor-rate-save" className={BTN_PRIMARY}>
                                {saving && <Loader2 size={16} className="animate-spin" />}
                                Guardar tasa en todas las cajas
                            </button>
                        )}
                    </form>
                )}

                {tab === 'diferencias' && current && (current.length ? (
                    <ul className="space-y-2">
                        {current.map((d) => (
                            <li key={d.id} className="bg-white dark:bg-slate-900 rounded-2xl px-4 py-3 text-sm flex items-center justify-between gap-3 border border-slate-100 dark:border-slate-800">
                                <div className="min-w-0 flex-1">
                                    <p className="font-black text-slate-800 dark:text-white truncate">{d.name}</p>
                                    <p className="text-xs text-slate-500 break-words">Se vendieron {Number(d.sold_qty)} sin internet cuando había {Number(d.expected_qty)} · {hora(d.created_at)}</p>
                                </div>
                                {canEdit && typeof client?.rpc === 'function' && (
                                    <button
                                        type="button"
                                        data-testid={`supervisor-resolve-${d.id}`}
                                        onClick={() => setModal({ kind: 'discrepancy', discrepancy: d, note: '' })}
                                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black shrink-0 cursor-pointer"
                                    >
                                        Resolver
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                ) : <Empty text="No hay diferencias pendientes. Todo cuadra." />)}

                {tab === 'control' && current && (
                    <SupervisorControlPanel
                        data={current}
                        canEdit={canEdit && typeof client?.rpc === 'function'}
                        onResolveDiscrepancy={(d) => setModal({ kind: 'discrepancy', discrepancy: d, note: '' })}
                        onResolveAllDiscrepancies={(list) => setModal({
                            kind: 'resolveAllDiscrepancies',
                            discrepancies: list,
                            note: 'Diferencias revisadas y limpiadas desde Supervisor',
                        })}
                        onReviewCount={typeof L.reviewSupervisorInventoryCount === 'function'
                            ? async ({ countId, decision, reviewNote }) => {
                                await L.reviewSupervisorInventoryCount(client, sessionToken, { countId, decision, reviewNote });
                                await load('control', { force: true });
                            }
                            : undefined}
                    />
                )}
            </main>

            <SupervisorLanProductModal
                isOpen={modal?.kind === 'product'}
                productToEdit={modal?.kind === 'product' && modal.product
                    ? { ...(modal.product.raw || {}), id: modal.product.id, name: modal.product.name, priceUsd: modal.product.priceUsd, costUsd: modal.product.costUsd, barcode: modal.product.barcode, category: modal.product.category, unit: modal.product.unit, unitsPerPackage: modal.product.unitsPerPackage, lowStockAlert: modal.product.lowStockAlert, stock: modal.product.totalStock, image: modal.product.image || modal.product.raw?.image || null }
                    : null}
                products={data.productos?.products || []}
                categories={data.productos?.categories}
                sedes={data.productos?.sedes || []}
                defaultSedeId={modal?.sedeId || data.productos?.sedes?.[0]?.id || sedeId || ''}
                rateInfo={data.tasa}
                saving={saving}
                resumeDraft={modal?.kind === 'product' ? (modal.resumeDraft || null) : null}
                onDraftChange={refreshSavedDraft}
                onDelete={canEdit ? (prod) => setModal({ kind: 'deleteProduct', product: prod }) : null}
                onClose={() => setModal(null)}
                onSave={(payload) => runAction(
                    async () => {
                        const res = await L.saveSupervisorProduct(client, sessionToken, payload);
                        clearProductDraft('supervisor');
                        refreshSavedDraft();
                        return res;
                    },
                    modal?.product ? 'Producto actualizado.' : 'Producto creado.',
                    ['productos'],
                )}
            />

            {modal?.kind === 'batchStock' && (
                <SupervisorBatchStockModal
                    products={data.productos?.products || []}
                    sedes={data.productos?.sedes || []}
                    defaultSedeId={data.productos?.sedes?.[0]?.id || sedeId || ''}
                    saving={saving}
                    onClose={() => setModal(null)}
                    onSubmit={(payload) => runAction(
                        () => L.adjustSupervisorStockBatch(client, sessionToken, payload),
                        'Lote de inventario aplicado.',
                        ['productos'],
                    )}
                />
            )}

            {modal?.kind === 'stock' && (
                <SupervisorStockMoveModal
                    product={modal.product}
                    sedes={data.productos?.sedes || []}
                    defaultSedeId={modal.sedeId || data.productos?.sedes?.[0]?.id || sedeId || ''}
                    saving={saving}
                    onClose={() => setModal(null)}
                    onSubmit={({ reason, qty, note, sedeId: targetSedeId }) => runAction(
                        () => L.adjustSupervisorStock(client, sessionToken, {
                            productId: modal.product.id,
                            reason,
                            qty,
                            note,
                            sedeId: targetSedeId || sedeId || null,
                        }),
                        'Inventario actualizado.',
                        ['productos'],
                    )}
                />
            )}

            {modal?.kind === 'deleteProduct' && (
                <ModalFrame title={`¿Eliminar «${modal.product.name}»?`} onClose={() => setModal(null)}>
                    <p className="text-xs text-slate-500 mb-4">Desaparecerá del catálogo en todas las cajas. Su historial de ventas y stock queda guardado.</p>
                    <button
                        type="button"
                        disabled={saving}
                        data-testid="supervisor-delete-confirm"
                        onClick={() => runAction(() => L.deleteSupervisorProduct(client, sessionToken, modal.product), 'Producto eliminado.', ['productos'])}
                        className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black py-3 text-sm cursor-pointer"
                    >
                        Eliminar producto
                    </button>
                </ModalFrame>
            )}

            {modal?.kind === 'saleDetail' && (
                <SupervisorSaleDetailModal
                    sale={modal.sale}
                    products={data.productos?.products || []}
                    canEdit={canEdit && typeof client?.rpc === 'function'}
                    onClose={() => setModal(null)}
                    onVoid={(sale) => setModal({ kind: 'void', sale, reason: '' })}
                />
            )}

            {modal?.kind === 'void' && (
                <ModalFrame title={`Anular venta ${modal.sale.number}`} onClose={() => setModal(null)}>
                    <form
                        data-testid="supervisor-void-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(() => L.voidSupervisorSale(client, sessionToken, {
                                saleId: modal.sale.id,
                                reason: modal.reason,
                            }), `Venta ${modal.sale.number} anulada y stock devuelto.`, ['ventas']);
                        }}
                        className="space-y-3"
                    >
                        <p className="text-xs text-slate-500">Se devolverá el inventario a su sede y la venta quedará marcada como anulada ({usd(modal.sale.total_usd)}).</p>
                        <input
                            required
                            placeholder="Motivo de la anulación"
                            value={modal.reason}
                            onChange={(e) => setModal((m) => ({ ...m, reason: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-void-reason"
                        />
                        <button type="submit" disabled={saving} data-testid="supervisor-void-confirm" className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black py-3 text-sm cursor-pointer">
                            Confirmar anulación
                        </button>
                    </form>
                </ModalFrame>
            )}

            {modal?.kind === 'abono' && (
                <ModalFrame title={`Registrar abono · ${modal.customer.name}`} onClose={() => setModal(null)}>
                    <form
                        data-testid="supervisor-abono-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(() => L.recordSupervisorCustomerPayment(client, sessionToken, {
                                customerId: modal.customer.id,
                                amountUsd: modal.amountUsd,
                                note: modal.note,
                            }), 'Abono registrado.', ['clientes']);
                        }}
                        className="space-y-3"
                    >
                        <input
                            required
                            type="number"
                            step="any"
                            min="0.01"
                            placeholder="Monto del abono ($ USD)"
                            value={modal.amountUsd}
                            onChange={(e) => setModal((m) => ({ ...m, amountUsd: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-abono-amount"
                        />
                        <input
                            placeholder="Nota (ej. Pago Móvil recibido)"
                            value={modal.note}
                            onChange={(e) => setModal((m) => ({ ...m, note: e.target.value }))}
                            className={INPUT}
                        />
                        <p className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300 leading-snug">
                            Este abono rebaja la deuda del cliente como cobro directo del dueño (no suma billetes a las cajas del local).
                        </p>
                        <button type="submit" disabled={saving} data-testid="supervisor-abono-save" className={BTN_PRIMARY}>
                            {saving && <Loader2 size={16} className="animate-spin" />}
                            Registrar abono
                        </button>
                    </form>
                </ModalFrame>
            )}

            {modal?.kind === 'confirmLogout' && (
                <ModalFrame title="¿Cerrar sesión de Supervisor?" onClose={() => setModal(null)}>
                    <p className="text-xs text-slate-500 mb-4">Tendrás que ingresar de nuevo tu PIN de 6 dígitos para volver a entrar.</p>
                    <div className="flex gap-2.5">
                        <button
                            type="button"
                            onClick={() => setModal(null)}
                            className="flex-1 min-h-11 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm cursor-pointer"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            data-testid="supervisor-logout-confirm"
                            onClick={() => {
                                setModal(null);
                                onLogout?.();
                            }}
                            className="flex-1 min-h-11 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-sm cursor-pointer"
                        >
                            Cerrar sesión
                        </button>
                    </div>
                </ModalFrame>
            )}

            {modal?.kind === 'resolveAllDiscrepancies' && (
                <ModalFrame title={`Resolver ${modal.discrepancies.length} diferencias`} onClose={() => setModal(null)}>
                    <form
                        data-testid="supervisor-resolve-all-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            const items = Array.isArray(modal.discrepancies) ? modal.discrepancies : [];
                            const cleanNote = String(modal.note || '').trim() || 'Diferencias revisadas desde Supervisor';
                            runAction(async () => {
                                for (const d of items) {
                                    await L.resolveSupervisorDiscrepancy(client, sessionToken, {
                                        discrepancyId: d.id,
                                        note: cleanNote,
                                    });
                                }
                            }, `${items.length} diferencias marcadas como resueltas.`, ['control', 'diferencias']);
                        }}
                        className="space-y-3"
                    >
                        <p className="text-xs text-slate-500">
                            Se marcarán como resueltas las {modal.discrepancies.length} diferencias pendientes. Esto no cambia las existencias actuales; solo limpia los avisos revisados.
                        </p>
                        <input
                            required
                            placeholder="Nota de cierre (ej. Conteo verificado)"
                            value={modal.note}
                            onChange={(e) => setModal((m) => ({ ...m, note: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-resolve-all-note"
                        />
                        <button type="submit" disabled={saving} data-testid="supervisor-resolve-all-confirm" className={BTN_PRIMARY}>
                            {saving && <Loader2 size={16} className="animate-spin" />}
                            Resolver todas ({modal.discrepancies.length})
                        </button>
                    </form>
                </ModalFrame>
            )}

            {modal?.kind === 'discrepancy' && (
                <ModalFrame title={`Resolver diferencia · ${modal.discrepancy.name}`} onClose={() => setModal(null)}>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(() => L.resolveSupervisorDiscrepancy(client, sessionToken, {
                                discrepancyId: modal.discrepancy.id,
                                note: modal.note,
                            }), 'Diferencia marcada como resuelta.', [tab === 'control' ? 'control' : 'diferencias']);
                        }}
                        className="space-y-3"
                    >
                        <input
                            required
                            placeholder="Nota de cierre (ej. Conteo verificado)"
                            value={modal.note}
                            onChange={(e) => setModal((m) => ({ ...m, note: e.target.value }))}
                            className={INPUT}
                        />
                        <button type="submit" disabled={saving} className={BTN_PRIMARY}>
                            Marcar como resuelta
                        </button>
                    </form>
                </ModalFrame>
            )}
        </div>
    );
}

function Empty({ text }) {
    return <p className="text-sm text-slate-500 text-center py-10">{text}</p>;
}
