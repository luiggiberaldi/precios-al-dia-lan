/**
 * Panel del dueño / Modo Supervisor (F7 + Edición en vivo).
 * Funciona tanto en PC (Windows) como en navegador móvil (Android / iOS), en red local
 * o conectado vía puente de internet. Compatible con las pruebas de solo lectura de F7.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
    Cloud, RefreshCw, LogOut, Loader2, Plus, Pencil, PackagePlus,
    Ban, Wallet, DollarSign, Wifi, CheckCircle2, Search, Trash2, X,
} from 'lucide-react';
import { NUBE_BRAND } from './brand';
import { keepChannel } from './realtimeChannel';
import { calculateInventoryMetrics } from '../services/supervisorMetrics';
import SupervisorTodayPanel from './supervisor/SupervisorTodayPanel';
import SupervisorClosuresPanel from './supervisor/SupervisorClosuresPanel';
import SupervisorSuppliersPanel from './supervisor/SupervisorSuppliersPanel';
import SupervisorBatchStockModal from './supervisor/SupervisorBatchStockModal';
import SupervisorControlPanel from './supervisor/SupervisorControlPanel';
import { LoadMoreFooter, PAGE_SIZE, usd, hora } from './supervisor/SupervisorPagination';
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

const BASE_TABS = [
    ['hoy', 'Hoy'],
    ['ventas', 'Ventas'],
    ['cierres', 'Cierres'],
    ['productos', 'Productos'],
    ['inventario', 'Inventario'],
    ['clientes', 'Clientes'],
    ['proveedores', 'Proveedores'],
    ['tasa', 'Tasa'],
    ['diferencias', 'Diferencias'],
    ['control', 'Control'],
];

const TAB_STALE_MS = 12_000;

function ModalFrame({ title, onClose, children }) {
    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
            <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-slate-100 dark:border-slate-800 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between gap-2 mb-4">
                    <h2 className="text-base font-black text-slate-800 dark:text-white">{title}</h2>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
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
    const [tab, setTab] = useState('hoy');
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
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [stockFilter, setStockFilter] = useState('all'); // all | low | out
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [customerFilter, setCustomerFilter] = useState('all'); // all | debt | credit
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [modal, setModal] = useState(null);
    const [rateDraft, setRateDraft] = useState({ rateMode: 'bcv', customRate: '', copEnabled: false, tasaCop: '' });
    const rateDirtyRef = useRef(false);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [tab, deferredSearch, stockFilter, categoryFilter, customerFilter]);

    const fetchTabData = useCallback((which, opts) => {
        const fnMap = {
            hoy: () => L.loadDaySummary(client, opts),
            ventas: () => L.loadRecentSales(client, opts),
            cierres: () => L.loadSupervisorClosures(client, opts),
            productos: () => L.loadSupervisorProducts(client, opts),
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
                loadedAtRef.current[which] = Date.now();
                setData((d) => ({ ...d, [which]: value }));
            }
        } catch (e) {
            setError(e?.message || 'No se pudieron cargar los datos.');
        } finally {
            setBusy(false);
        }
    }, [fetchTabData]);

    useEffect(() => {
        load(tab);
        if (tab === 'hoy') {
            const canQuery = typeof client?.from === 'function';
            const background = [
                ['ventas', Boolean(loaders.loadRecentSales || canQuery)],
                ['productos', Boolean(loaders.loadSupervisorProducts || canQuery)],
                ['diferencias', Boolean(loaders.loadDiscrepancies || canQuery)],
            ];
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
        }
    }, [load, tab, client, loaders, fetchTabData]);

    const tabRef = useRef(tab);
    const loadRef = useRef(load);
    tabRef.current = tab;
    loadRef.current = load;

    // Actualización en vivo por SSE / Realtime cuando alguna caja registra cambios.
    useEffect(() => {
        if (typeof client?.channel !== 'function') return undefined;
        let timer = null;
        const scheduleReload = (table, collection = null) => {
            loadedAtRef.current = {};
            if (tabRef.current === 'tasa' && (table !== 'account_sync_state' || (collection && collection !== 'settings'))) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { loadRef.current?.(tabRef.current, { force: true }); }, 250);
        };
        const channelCtrl = keepChannel(
            client,
            'supervisor-dashboard-live',
            (ch) => ch
                .on('postgres_changes', { event: '*', schema: 'public', table: 'account_sync_state' }, (payload) => scheduleReload('account_sync_state', payload?.new?.collection))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_levels' }, () => scheduleReload('stock_levels'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_balances' }, () => scheduleReload('customer_balances'))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_discrepancies' }, () => scheduleReload('stock_discrepancies')),
            {
                onUp: ({ reconnected } = {}) => {
                    setLiveUp(true);
                    if (reconnected) {
                        loadedAtRef.current = {};
                        loadRef.current?.(tabRef.current, { force: true });
                    }
                },
                onDown: () => setLiveUp(false),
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
            setModal(null);
            if (successMsg) setNotice(successMsg);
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

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-10">
            <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-100 dark:border-slate-800 px-4 py-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0">
                    <Cloud size={18} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-brand">{NUBE_BRAND.name}</p>
                        {liveUp && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-black px-2 py-0.5" data-testid="supervisor-live-badge">
                                <Wifi size={10} />En vivo
                            </span>
                        )}
                    </div>
                    <p className="text-sm font-black text-slate-800 dark:text-white truncate">{accountName} · {memberName}</p>
                </div>
                <button type="button" aria-label="Actualizar" onClick={() => { rateDirtyRef.current = false; load(tab, { forceRateReset: true, force: true }); }} className="p-2.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
                </button>
                <button type="button" aria-label="Salir" onClick={onLogout} className="p-2.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                    <LogOut size={18} />
                </button>
            </header>

            <nav className="flex gap-1.5 overflow-x-auto px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                {BASE_TABS.map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => handleJumpTab(id)}
                        data-testid={`owner-tab-${id}`}
                        className={`px-3.5 py-2 rounded-full text-xs font-black whitespace-nowrap min-h-[36px] cursor-pointer ${tab === id ? 'bg-brand text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                    >
                        {label}
                    </button>
                ))}
            </nav>

            <main className="p-4 max-w-4xl mx-auto">
                {error && <p role="alert" className="text-sm font-bold text-red-600 bg-red-50 dark:bg-red-950/30 rounded-xl px-3 py-2 mb-3">{error}</p>}
                {notice && (
                    <p role="status" className="text-sm font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl px-3 py-2 mb-3 flex items-center gap-2">
                        <CheckCircle2 size={16} />{notice}
                    </p>
                )}

                {!current && busy && <div className="flex justify-center py-10 text-brand"><Loader2 className="animate-spin" /></div>}

                {tab === 'hoy' && current && (
                    <SupervisorTodayPanel
                        daySummary={current}
                        sales={data.ventas || []}
                        products={data.productos?.products || []}
                        discrepanciesCount={Array.isArray(data.diferencias) ? data.diferencias.length : 0}
                        onJumpTab={handleJumpTab}
                    />
                )}

                {tab === 'cierres' && current && (
                    <SupervisorClosuresPanel closures={current} />
                )}

                {tab === 'proveedores' && current && (
                    <SupervisorSuppliersPanel data={current} search={search} onSearchChange={setSearch} />
                )}

                {tab === 'ventas' && current && (current.length ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                        {current.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                                <div>
                                    <span className="font-black text-slate-800 dark:text-white">{s.number}{s.offline ? ' · sin internet' : ''}</span>
                                    <span className="block text-slate-400 text-xs">{hora(s.server_at)}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`font-bold ${s.status === 'anulada' ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-200'}`}>
                                        {usd(s.total_usd)}
                                    </span>
                                    {s.status === 'anulada' ? (
                                        <span
                                            title={s.void_reason || ''}
                                            data-testid={`supervisor-voided-${s.id}`}
                                            className={`text-[10px] font-black uppercase px-2 py-1 rounded-full ${s.voided_offline ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}
                                        >
                                            {s.voided_offline
                                                ? `Anulada sin conexión${s.void_auth_method === 'badge' ? ' · carnet' : s.void_auth_method === 'pin' ? ' · PIN' : ''}`
                                                : 'Anulada'}
                                        </span>
                                    ) : canEdit && typeof client?.rpc === 'function' && (
                                        <button
                                            type="button"
                                            data-testid={`supervisor-void-${s.id}`}
                                            onClick={() => setModal({ kind: 'void', sale: s, reason: '' })}
                                            className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-black flex items-center gap-1 cursor-pointer"
                                        >
                                            <Ban size={13} />Anular
                                        </button>
                                    )}
                                </div>
                            </li>
                        ))}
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
                                        <PackagePlus size={16} />Lote stock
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
                                    ['low', `Stock bajo (${inventoryValuation?.lowStockCount || 0})`, 'supervisor-filter-low'],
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
                                <select
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                    data-testid="supervisor-filter-category"
                                    aria-label="Filtrar por categoría"
                                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-brand"
                                >
                                    <option value="all">Todas las categorías</option>
                                    {productCategories.map((cat) => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            )}
                        </div>

                        {filteredProducts.length ? (
                            <>
                                <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    {filteredProducts.slice(0, visibleCount).map((p) => {
                                        const st = Number(p.totalStock) || 0;
                                        const alert = Number(p.lowStockAlert ?? 5);
                                        const marginPct = p.costUsd > 0 && p.priceUsd > 0
                                            ? Math.round(((p.priceUsd - p.costUsd) / p.priceUsd) * 100)
                                            : null;
                                        return (
                                            <li key={p.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    {p.image && (
                                                        <img
                                                            src={p.image}
                                                            alt=""
                                                            loading="lazy"
                                                            className="w-10 h-10 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                                                        />
                                                    )}
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <p className="font-black text-sm text-slate-800 dark:text-white truncate">{p.name}</p>
                                                            {st <= 0 ? (
                                                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600">Agotado</span>
                                                            ) : st <= alert && (
                                                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700">Stock bajo</span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-slate-500">
                                                            Precio: <strong className="text-brand">{usd(p.priceUsd)}</strong>
                                                            {p.costUsd > 0 ? ` · Costo: ${usd(p.costUsd)}` : ''}
                                                            {marginPct !== null ? ` (${marginPct}%)` : ''}
                                                            {' · '}Stock total: <strong className={st <= 0 ? 'text-rose-600' : 'text-slate-700 dark:text-slate-200'}>{st}</strong>
                                                            {current.sedes?.length > 1 && ` (${current.sedes.map((s) => `${s.name}: ${p.stockBySedeId[s.id] ?? 0}`).join(', ')})`}
                                                        </p>
                                                    </div>
                                                </div>
                                                {canEdit && (
                                                    <div className="flex flex-wrap gap-1.5 shrink-0">
                                                        <button
                                                            type="button"
                                                            data-testid={`supervisor-stock-${p.id}`}
                                                            onClick={() => setModal({
                                                                kind: 'stock',
                                                                product: p,
                                                                reason: 'COMPRA',
                                                                qty: '',
                                                                note: '',
                                                                sedeId: current.sedes?.[0]?.id || sedeId || '',
                                                            })}
                                                            className="px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-black flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <PackagePlus size={14} />Stock
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid={`supervisor-edit-${p.id}`}
                                                            onClick={() => setModal({
                                                                kind: 'product',
                                                                product: p,
                                                                name: p.name,
                                                                priceUsd: String(p.priceUsd),
                                                                costUsd: p.costUsd ? String(p.costUsd) : '',
                                                                barcode: p.barcode || '',
                                                                category: p.category || 'otros',
                                                                unit: p.unit || 'unidad',
                                                                unitsPerPackage: String(p.unitsPerPackage ?? 1),
                                                                lowStockAlert: String(p.lowStockAlert ?? 5),
                                                                initialStock: '',
                                                                sedeId: current.sedes?.[0]?.id || sedeId || '',
                                                            })}
                                                            className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <Pencil size={14} />Editar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Eliminar ${p.name}`}
                                                            data-testid={`supervisor-delete-${p.id}`}
                                                            onClick={() => setModal({ kind: 'deleteProduct', product: p })}
                                                            className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })}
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
                        <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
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
                            <div className="grid grid-cols-3 gap-2.5" data-testid="supervisor-customers-kpis">
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Por cobrar</p>
                                    <p className="text-lg font-black text-rose-600 mt-0.5">{usd(customerTotals.totalDebt)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">A favor</p>
                                    <p className="text-lg font-black text-emerald-600 mt-0.5">{usd(customerTotals.totalCredit)}</p>
                                </div>
                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3">
                                    <p className="text-[10px] font-black uppercase text-slate-400">Deudores</p>
                                    <p className="text-lg font-black text-slate-800 dark:text-white mt-0.5">{customerTotals.debtorsCount}</p>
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
                                            <div>
                                                <span className="font-bold text-slate-700 dark:text-slate-200">{c.name}</span>
                                                {c.phone && <span className="block text-xs text-slate-400">{c.phone}</span>}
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
                        <div className="flex items-center gap-2">
                            <DollarSign size={18} className="text-brand" />
                            <h2 className="text-sm font-black text-slate-800 dark:text-white">Tasa compartida del negocio</h2>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            {[
                                ['bcv', 'BCV Dólar'],
                                ['euro', 'BCV Euro'],
                                ['usdt', 'USDT / Paralela'],
                                ['manual', 'Tasa Manual'],
                            ].map(([mode, label]) => (
                                <button
                                    key={mode}
                                    type="button"
                                    data-testid={`supervisor-rate-mode-${mode}`}
                                    onClick={() => { rateDirtyRef.current = true; setRateDraft((d) => ({ ...d, rateMode: mode })); }}
                                    className={`rounded-xl border-2 px-3 py-2.5 text-xs font-black text-left cursor-pointer ${rateDraft.rateMode === mode ? 'border-brand bg-brand-light text-brand' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                                >
                                    {label}
                                </button>
                            ))}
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
                                <div>
                                    <p className="font-black text-slate-800 dark:text-white">{d.name}</p>
                                    <p className="text-xs text-slate-500">Se vendieron {Number(d.sold_qty)} sin internet cuando había {Number(d.expected_qty)} · {hora(d.created_at)}</p>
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
                    />
                )}
            </main>

            {modal?.kind === 'product' && (() => {
                const pNum = Number(modal.priceUsd);
                const cNum = Number(modal.costUsd);
                const hasMargin = Number.isFinite(pNum) && pNum > 0 && Number.isFinite(cNum) && cNum > 0;
                const marginPct = hasMargin ? Math.round(((pNum - cNum) / pNum) * 100) : null;
                return (
                <ModalFrame title={modal.product ? `Editar «${modal.product.name}»` : 'Nuevo producto'} onClose={() => setModal(null)}>
                    <form
                        data-testid="supervisor-product-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(
                                () => L.saveSupervisorProduct(client, sessionToken, {
                                    id: modal.product?.id || null,
                                    name: modal.name,
                                    priceUsd: modal.priceUsd,
                                    costUsd: modal.costUsd,
                                    barcode: modal.barcode,
                                    category: modal.category,
                                    unit: modal.unit,
                                    unitsPerPackage: modal.unitsPerPackage,
                                    lowStockAlert: modal.lowStockAlert,
                                    initialStock: modal.product ? 0 : modal.initialStock,
                                    sedeId: modal.sedeId || sedeId || null,
                                }),
                                modal.product ? 'Producto actualizado.' : 'Producto creado.',
                                ['productos'],
                            );
                        }}
                        className="space-y-3"
                    >
                        <input
                            required
                            placeholder="Nombre del producto"
                            value={modal.name}
                            onChange={(e) => setModal((m) => ({ ...m, name: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-prod-name"
                        />
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                required
                                type="number"
                                step="any"
                                min="0"
                                placeholder="Precio USD ($)"
                                value={modal.priceUsd}
                                onChange={(e) => setModal((m) => ({ ...m, priceUsd: e.target.value }))}
                                className={INPUT}
                                data-testid="supervisor-prod-price"
                            />
                            <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="Costo USD ($)"
                                value={modal.costUsd}
                                onChange={(e) => setModal((m) => ({ ...m, costUsd: e.target.value }))}
                                className={INPUT}
                                data-testid="supervisor-prod-cost"
                            />
                        </div>
                        {marginPct !== null && (
                            <p
                                data-testid="supervisor-prod-margin"
                                className={`text-xs font-black px-2.5 py-1.5 rounded-xl ${
                                    marginPct >= 20
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700'
                                        : marginPct > 0
                                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700'
                                            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700'
                                }`}
                            >
                                Margen estimado: {marginPct}% ({usd(pNum - cNum)} por unidad)
                            </p>
                        )}
                        <input
                            placeholder="Código de barras (opcional)"
                            value={modal.barcode}
                            onChange={(e) => setModal((m) => ({ ...m, barcode: e.target.value }))}
                            className={INPUT}
                        />
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                placeholder="Categoría (ej. víveres)"
                                value={modal.category ?? 'otros'}
                                onChange={(e) => setModal((m) => ({ ...m, category: e.target.value }))}
                                className={INPUT}
                                data-testid="supervisor-prod-category"
                            />
                            <select
                                value={modal.unit || 'unidad'}
                                onChange={(e) => setModal((m) => ({ ...m, unit: e.target.value }))}
                                className={INPUT}
                                data-testid="supervisor-prod-unit"
                            >
                                <option value="unidad">Unidad</option>
                                <option value="kg">Kilogramo (kg)</option>
                                <option value="lt">Litro (lt)</option>
                                <option value="bulto">Bulto / Caja</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-[11px] font-bold text-slate-400 mb-1">Unidades por bulto</label>
                                <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={modal.unitsPerPackage ?? '1'}
                                    onChange={(e) => setModal((m) => ({ ...m, unitsPerPackage: e.target.value }))}
                                    className={INPUT}
                                    data-testid="supervisor-prod-upp"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-400 mb-1">Alerta stock bajo</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={modal.lowStockAlert ?? '5'}
                                    onChange={(e) => setModal((m) => ({ ...m, lowStockAlert: e.target.value }))}
                                    className={INPUT}
                                    data-testid="supervisor-prod-lowstock"
                                />
                            </div>
                        </div>
                        {!modal.product && (
                            <div className="grid grid-cols-2 gap-2">
                                <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    placeholder="Stock inicial (opcional)"
                                    value={modal.initialStock}
                                    onChange={(e) => setModal((m) => ({ ...m, initialStock: e.target.value }))}
                                    className={INPUT}
                                    data-testid="supervisor-prod-stock"
                                />
                                {data.productos?.sedes?.length > 1 && (
                                    <select
                                        value={modal.sedeId}
                                        onChange={(e) => setModal((m) => ({ ...m, sedeId: e.target.value }))}
                                        className={INPUT}
                                    >
                                        {data.productos.sedes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                    </select>
                                )}
                            </div>
                        )}
                        <button type="submit" disabled={saving} data-testid="supervisor-prod-save" className={BTN_PRIMARY}>
                            {saving && <Loader2 size={16} className="animate-spin" />}
                            {modal.product ? 'Guardar cambios' : 'Crear producto'}
                        </button>
                    </form>
                </ModalFrame>
                );
            })()}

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
                <ModalFrame title={`Mover stock · ${modal.product.name}`} onClose={() => setModal(null)}>
                    <form
                        data-testid="supervisor-stock-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            runAction(
                                () => L.adjustSupervisorStock(client, sessionToken, {
                                    productId: modal.product.id,
                                    reason: modal.reason,
                                    qty: modal.qty,
                                    note: modal.note,
                                    sedeId: modal.sedeId || sedeId || null,
                                }),
                                'Inventario actualizado.',
                                ['productos'],
                            );
                        }}
                        className="space-y-3"
                    >
                        <select
                            value={modal.reason}
                            onChange={(e) => setModal((m) => ({ ...m, reason: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-stock-reason"
                        >
                            <option value="COMPRA">Compra (sumar entrada)</option>
                            <option value="AJUSTE">Ajuste manual (+ o -)</option>
                            <option value="CONTEO">Conteo físico (cantidad real)</option>
                        </select>
                        {data.productos?.sedes?.length > 1 && (
                            <select
                                value={modal.sedeId}
                                onChange={(e) => setModal((m) => ({ ...m, sedeId: e.target.value }))}
                                className={INPUT}
                                data-testid="supervisor-stock-sede"
                            >
                                {data.productos.sedes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        )}
                        <input
                            required
                            type="number"
                            step="any"
                            placeholder={modal.reason === 'AJUSTE' ? 'Cantidad (+ suma, - resta)' : 'Cantidad'}
                            value={modal.qty}
                            onChange={(e) => setModal((m) => ({ ...m, qty: e.target.value }))}
                            className={INPUT}
                            data-testid="supervisor-stock-qty"
                        />
                        <input
                            placeholder="Nota (ej. Factura proveedor)"
                            value={modal.note}
                            onChange={(e) => setModal((m) => ({ ...m, note: e.target.value }))}
                            className={INPUT}
                        />
                        <button type="submit" disabled={saving} data-testid="supervisor-stock-save" className={BTN_PRIMARY}>
                            {saving && <Loader2 size={16} className="animate-spin" />}
                            Aplicar movimiento
                        </button>
                    </form>
                </ModalFrame>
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
                        <button type="submit" disabled={saving} data-testid="supervisor-abono-save" className={BTN_PRIMARY}>
                            {saving && <Loader2 size={16} className="animate-spin" />}
                            Registrar abono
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
