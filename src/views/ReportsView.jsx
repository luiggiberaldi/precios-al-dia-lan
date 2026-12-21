import { useState, useEffect, useMemo, useRef } from 'react';
// v1.2.0: useReveal hook para animaciones reveal-on-scroll (design system "Precios al Día")
import { useReveal } from '../hooks/useReveal';
import { AlertTriangle, BarChart3, Clock, Download, FileSpreadsheet, LockIcon, Receipt, Recycle, RefreshCw, ShoppingBag, TrendingDown, User, X } from 'lucide-react';
import { storageService } from '../utils/storageService';
import { formatBs } from '../utils/calculatorUtils';
import { useProductContext } from '../context/ProductContext';
import { useCart } from '../context/CartContext';
import ConfirmModal from '../components/ConfirmModal';
import PermissionPinPrompt from '../components/security/PermissionPinPrompt';
import { getLocalISODate, getDateRange } from '../utils/dateHelpers';
import { calculateReportsData, groupSalesByCierreId } from '../utils/reportsProcessor';
import { extractCashierOptions, filterSalesByTimeAndCashier } from '../utils/reportsFilters';
import CustomSelect from '../components/CustomSelect';
import { processVoidSale } from '../utils/voidSaleProcessor';
import { useVoidImpact } from '../hooks/useVoidImpact';
import { CUSTOMER_LEDGER_KEY } from '../utils/customerLedger';
import { rebuildAllCustomersFromLedger } from '../services/customerWalletService';
import { reconcileCustomersWithLedger } from '../utils/pocketReconciliation';
import { logEvent } from '../services/auditService';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../hooks/usePermissions';
import { can as canPerm } from '../security/permissions';
import ReconciliationNotice from '../components/Reports/ReconciliationNotice';
import { useReportExport } from '../hooks/useReportExport';
import PlanLockModal from '../components/common/PlanLockModal';
import { usePlanFeatures } from '../hooks/usePlanFeatures';
import ReportsMetricsTab from '../components/Reports/ReportsMetricsTab';
import ReportsHistoryTab from '../components/Reports/ReportsHistoryTab';
import ReportsExpensesTab from '../components/Reports/ReportsExpensesTab';
import ReportsPurchasesTab from '../components/Reports/ReportsPurchasesTab';
import { useMerchandisePurchases } from '../hooks/useMerchandisePurchases';
import { printThermalTicket } from '../utils/ticketGenerator';
import { showToast } from '../components/Toast';
import { isNubeSyncActive, useNubeSyncActive } from '../nube/localWriteHook';
import { getDeviceClient } from '../nube/nubeSupabase';
import { loadAllCajasSalesRange } from '../nube/allCajasSales';
import { mergeAllCajasRecords, readDeviceMeta } from '../nube/allCajasToday';

const SALES_KEY = 'bodega_sales_v1';

const RANGE_OPTIONS = [
    { id: 'today', label: 'Hoy' },
    { id: 'yesterday', label: 'Ayer' },
    { id: 'week', label: 'Esta Semana' },
    { id: 'month', label: 'Este Mes' },
    { id: 'lastMonth', label: 'Mes Anterior' },
    { id: 'custom', label: 'Personalizado' },
];

export default function ReportsView({ rates, triggerHaptic, onNavigate, isActive }) {
    // v1.2.0: reveal-on-scroll para header, tabs, y secciones principales.
    const revealRef = useReveal();
    const { products, setProducts, effectiveRate: bcvRate, copEnabled, copPrimary, tasaCop } = useProductContext();
    const { loadCart } = useCart();
    const [allSales, setAllSales] = useState([]);
    const [supplierInvoices, setSupplierInvoices] = useState([]);
    const [suppliers, setSuppliers] = useState([]);
    // FIA-REPORT-001: la cartera de clientes permite mostrar «Cartera al cierre»
    // (stock acumulado) sin confundirla con el flujo del período.
    const [customers, setCustomers] = useState([]);
    // FIA-REPORT-001 (H5): el ledger de movimientos es la tercera fuente de verdad.
    const [ledger, setLedger] = useState([]);
    const [isRepairingLedger, setIsRepairingLedger] = useState(false);
    const [activeTab, setActiveTab] = useState('metrics');
    const [selectedRange, setSelectedRange] = useState('week');
    const [customFrom, setCustomFrom] = useState('');
    const [customTo, setCustomTo] = useState('');
    const [customTimeFrom, setCustomTimeFrom] = useState('');
    const [customTimeTo, setCustomTimeTo] = useState('');
    const [selectedCashier, setSelectedCashier] = useState('all');
    const [isLoading, setIsLoading] = useState(true);
    const [showHistory, setShowHistory] = useState(false);
    const [expandedSaleId, setExpandedSaleId] = useState(null);
    const [visibleCount, setVisibleCount] = useState(30);
    const [historySearch, setHistorySearch] = useState('');
    const [historyFilter, setHistoryFilter] = useState('all'); // all, completed, voided
    const [voidSaleTarget, setVoidSaleTarget] = useState(null);
    const planCaps = usePlanFeatures();
    const [showFiscalPlanLock, setShowFiscalPlanLock] = useState(false);
    // T23: selector «Todas las cajas» vs «Esta caja» según permiso RBAC `sales.view_all_cajas`.
    const { can } = usePermissions();
    const canViewProfit = can(PERMISSIONS.REPORTS_PROFIT);
    const nubeSyncActive = useNubeSyncActive();
    const isNubeManager = nubeSyncActive && can(PERMISSIONS.SALES_VIEW_ALL_CAJAS);
    const [reportsScope, setReportsScope] = useState('all'); // 'all' | 'local'
    const [remoteCajasState, setRemoteCajasState] = useState({ sales: [], labels: {}, localDeviceId: null, loading: false, error: null });
    const [remoteRefreshTick, setRemoteRefreshTick] = useState(0);
    const lastLoadedRemoteKeyRef = useRef('');
    // F3: cómo queda la cuenta del cliente si se anula (se muestra en la confirmación).
    const voidImpactLines = useVoidImpact(voidSaleTarget, bcvRate);
    const [recycleOffer, setRecycleOffer] = useState(null);
    // CASO-011: sin conexión, la anulación se firma con carnet o PIN de un encargado.
    const [voidNeedsAuthSale, setVoidNeedsAuthSale] = useState(null);

    const { handleExportPDF, handleExportCSV, handleExportLibroVentas } = useReportExport({ triggerHaptic });
    const { purchases, savePurchase, deletePurchase } = useMerchandisePurchases({ enabled: isActive !== false });

    // ── Void Sale Handler ──
    const confirmVoidSale = async (saleArg = null, auth = undefined) => {
        const sale = saleArg || voidSaleTarget;
        if (!sale) return;
        setVoidSaleTarget(null);
        try {
            const { updatedSales, updatedProducts, updatedCustomers } = await processVoidSale(sale, allSales, products, auth
                ? { auth, reason: `Anulada desde Reportes sin conexión (autorizó ${auth.name || 'un encargado'})` }
                : {});
            setProducts(updatedProducts);
            setAllSales(updatedSales);
            // La anulación también cambia la cartera: sin esto la alerta de
            // conciliación comparaba clientes viejos con el ledger nuevo.
            if (Array.isArray(updatedCustomers)) setCustomers(updatedCustomers);
            setRecycleOffer(sale);
        } catch (error) {
            if (error?.code === 'VOID_NEEDS_AUTH') {
                showToast(error.message, 'info');
                setVoidNeedsAuthSale(sale);
                return;
            }
            console.error('Error anulando venta:', error);
            showToast(error?.message || 'Hubo un problema anulando la venta', 'error');
        }
    };

    useEffect(() => {
        if (isActive === false) return; // Si es explicitamente false, abortamos
        let mounted = true;
        const load = async () => {
            const [saved, savedCustomers, savedLedger, savedSuppliers, savedSupplierInvoices] = await Promise.all([
                storageService.getItem(SALES_KEY, []),
                storageService.getItem('bodega_customers_v1', []),
                storageService.getItem(CUSTOMER_LEDGER_KEY, []),
                storageService.getItem('bodega_suppliers_v1', []),
                storageService.getItem('bodega_supplier_invoices_v1', []),
            ]);
            if (mounted) {
                setAllSales(saved);
                setCustomers(Array.isArray(savedCustomers) ? savedCustomers : []);
                setLedger(Array.isArray(savedLedger) ? savedLedger : []);
                setSuppliers(Array.isArray(savedSuppliers) ? savedSuppliers : []);
                setSupplierInvoices(Array.isArray(savedSupplierInvoices) ? savedSupplierInvoices : []);
                setIsLoading(false);
            }
        };
        load();
        // Ventas remotas del supervisor y sincronización: refrescar sin recargar.
        let timer = null;
        const onStorageUpdate = (e) => {
            const key = e?.detail?.key;
            if (![SALES_KEY, 'bodega_customers_v1', CUSTOMER_LEDGER_KEY, 'bodega_suppliers_v1', 'bodega_supplier_invoices_v1'].includes(key)) return;
            clearTimeout(timer);
            timer = setTimeout(load, 50);
        };
        window.addEventListener('app_storage_update', onStorageUpdate);
        return () => {
            mounted = false;
            clearTimeout(timer);
            window.removeEventListener('app_storage_update', onStorageUpdate);
        };
    }, [isActive]);

    const { from, to } = useMemo(() => {
        if (selectedRange === 'custom') {
            return {
                from: customFrom || getLocalISODate(new Date()),
                to: customTo || getLocalISODate(new Date()),
            };
        }
        return getDateRange(selectedRange);
    }, [selectedRange, customFrom, customTo]);

    useEffect(() => {
        if (isActive === false || !isNubeManager || reportsScope !== 'all') return undefined;
        const queryKey = `${from}|${to}|${remoteRefreshTick}`;
        if (lastLoadedRemoteKeyRef.current === queryKey) return undefined;
        let alive = true;
        setRemoteCajasState((prev) => ({ ...prev, loading: true, error: null }));
        (async () => {
            try {
                const client = getDeviceClient();
                if (!client) {
                    if (alive) setRemoteCajasState((prev) => ({ ...prev, loading: false }));
                    return;
                }
                const [remoteSales, meta] = await Promise.all([
                    loadAllCajasSalesRange(client, { from, to }),
                    readDeviceMeta(client),
                ]);
                if (alive) {
                    lastLoadedRemoteKeyRef.current = queryKey;
                    setRemoteCajasState({
                        sales: remoteSales,
                        labels: meta.labels || {},
                        localDeviceId: meta.currentDeviceId || null,
                        loading: false,
                        error: null,
                    });
                }
            } catch (err) {
                if (alive) {
                    setRemoteCajasState((prev) => ({
                        ...prev,
                        loading: false,
                        error: err?.message || 'No se pudieron cargar las otras cajas',
                    }));
                }
            }
        })();
        return () => { alive = false; };
    }, [isActive, isNubeManager, reportsScope, from, to, remoteRefreshTick]);

    // Tiempo real: refrescar reportes multi-caja cuando otra caja cobra o anula.
    useEffect(() => {
        if (isActive === false || !isNubeManager || reportsScope !== 'all' || typeof window === 'undefined') return undefined;
        let timer = null;
        const onRemoteCash = () => {
            clearTimeout(timer);
            timer = setTimeout(() => setRemoteRefreshTick((n) => n + 1), 400);
        };
        window.addEventListener('pdn_remote_cash_updated', onRemoteCash);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('pdn_remote_cash_updated', onRemoteCash);
        };
    }, [isActive, isNubeManager, reportsScope]);

    const effectiveSales = useMemo(() => {
        if (!isNubeManager || reportsScope !== 'all') return allSales;
        return mergeAllCajasRecords({
            remoteSales: remoteCajasState.sales,
            localSales: allSales,
            localDeviceId: remoteCajasState.localDeviceId,
            labels: remoteCajasState.labels,
        });
    }, [isNubeManager, reportsScope, remoteCajasState, allSales]);

    const cashierOptions = useMemo(() => extractCashierOptions(effectiveSales), [effectiveSales]);

    const filteredEffectiveSales = useMemo(
        () => filterSalesByTimeAndCashier(effectiveSales, {
            timeFrom: selectedRange === 'custom' ? customTimeFrom : '',
            timeTo: selectedRange === 'custom' ? customTimeTo : '',
            cashier: selectedCashier,
        }),
        [effectiveSales, selectedRange, customTimeFrom, customTimeTo, selectedCashier]
    );

    const {
        salesForStats,
        salesForCashFlow,
        historySales,
        totalUsd,
        totalBs,
        totalCop,
        totalItems,
        profit,
        paymentBreakdown,
        receivables,
        receivablePayments,
        carteraUsd,
        topProducts,
        salesByDay,
        expensesList,
        expensesUsd,
        expensesBs
    } = useMemo(
        () => calculateReportsData(filteredEffectiveSales, from, to, bcvRate, products, customers),
        [filteredEffectiveSales, from, to, bcvRate, products, customers]
    );

    const groupedClosings = useMemo(() => {
        if (activeTab === 'history') {
            return groupSalesByCierreId(filteredEffectiveSales, from, to);
        }
        return [];
    }, [filteredEffectiveSales, from, to, activeTab]);

    const maxDayTotal = Math.max(...salesByDay.map(d => d.total), 1);

    // ── FIA-REPORT-001 (H5): la cartera guardada vs el ledger de movimientos ──
    const reconciliation = useMemo(
        () => reconcileCustomersWithLedger(customers, ledger),
        [customers, ledger]
    );
    // El botón de reparación está apagado por defecto: es una escritura sobre
    // cartera, así que exige (1) activarlo en Configuración y (2) rol no-cajero.
    const canRepairLedger = useMemo(() => {
        if (typeof localStorage === 'undefined') return false;
        if (localStorage.getItem('reportes_reparacion_ledger') !== 'true') return false;
        const { usuarioActivo, requireLogin } = useAuthStore.getState();
        return canPerm(usuarioActivo, PERMISSIONS.SETTINGS_CRITICAL, { requireLogin });
    }, []);

    const handleRepairLedger = async () => {
        setIsRepairingLedger(true);
        try {
            // ERR-016: la reparación lee clientes y ledger frescos dentro del
            // candado (no lo que esta pantalla tenga en memoria) y solo toca a
            // los descuadrados. NO borra ni modifica movimientos.
            const result = await rebuildAllCustomersFromLedger();
            setCustomers(result.customers);
            setLedger(result.ledger);
            logEvent(
                'CONFIG',
                'LEDGER_RECONCILED',
                `Cartera reconstruida desde el ledger (${result.repairedIds.length} clientes)`,
                useAuthStore.getState().usuarioActivo
            );
        } catch (error) {
            console.error('Error reconstruyendo cartera desde el ledger:', error);
        } finally {
            setIsRepairingLedger(false);
        }
    };

    const onExportPDF = () => {
        const cashierLabel = selectedCashier !== 'all' ? selectedCashier : '';
        const timeFilterLabel = selectedRange === 'custom' && (customTimeFrom || customTimeTo)
            ? `${customTimeFrom || '00:00'}–${customTimeTo || '23:59'}`
            : '';
        const businessName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || '') : '';
        const seenIds = new Set();
        const allPeriodTx = [...salesForCashFlow, ...historySales, ...expensesList].filter(tx => {
            if (!tx) return false;
            const key = tx.id || `${tx.timestamp}-${tx.tipo}-${tx.totalUsd}`;
            if (seenIds.has(key)) return false;
            seenIds.add(key);
            return true;
        }).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        handleExportPDF({
            salesForCashFlow,
            salesForStats: allPeriodTx,
            bcvRate,
            paymentBreakdown,
            topProducts,
            totalUsd,
            totalBs,
            profit,
            totalItems,
            carteraUsd,
            from,
            to,
            cashierLabel,
            timeFilterLabel,
            businessName,
        });
    };

    const handlePrintTicket = (sale) => {
        triggerHaptic && triggerHaptic();
        printThermalTicket(sale, bcvRate);
    };

    if (isLoading) {
        return (
            <div className="flex-1 p-3 sm:p-4 md:p-6 space-y-4">
                <div className="skeleton h-10 w-32" />
                <div className="flex gap-2">
                    <div className="skeleton h-9 w-20" />
                    <div className="skeleton h-9 w-24" />
                    <div className="skeleton h-9 w-20" />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="skeleton h-24" />
                    <div className="skeleton h-24" />
                    <div className="skeleton h-24" />
                    <div className="skeleton h-24" />
                </div>
                <div className="skeleton h-40" />
            </div>
        );
    }

    return (
        // v1.2.0: revealRef en contenedor raíz + bg-surface-50 (warm cream).
        <div className="flex-1 min-h-0 overflow-y-auto scroll-pane-stable p-3 sm:p-4 md:p-6 space-y-4 md:space-y-5 pb-32 lg:pb-8">
            {/* Header con min-h-[48px] fijo para que las pestañas no salten al ocultar el botón PDF en Gastos/Compras */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-h-[48px]">
                <h2 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight flex items-center gap-2">
                    <div className="bg-brand text-white p-1.5 md:p-2 rounded-xl shadow-primary-tone">
                        <BarChart3 size={20} aria-hidden="true" />
                    </div>
                    Reportes
                </h2>
                <div className="flex flex-wrap items-center gap-2 min-h-[48px]">
                    {isNubeManager && (
                        <div className="inline-flex bg-slate-200 dark:bg-surface-800 p-1 rounded-xl gap-1" role="group" aria-label="Alcance de cajas">
                            <button
                                type="button"
                                data-testid="reports-scope-all"
                                onClick={() => { triggerHaptic && triggerHaptic(); setReportsScope('all'); setRemoteRefreshTick((n) => n + 1); }}
                                className={`px-3 py-2 text-xs font-bold rounded-lg transition-colors duration-150 ${reportsScope === 'all' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 dark:text-surface-400'}`}
                            >
                                Todas las cajas
                            </button>
                            <button
                                type="button"
                                data-testid="reports-scope-local"
                                onClick={() => { triggerHaptic && triggerHaptic(); setReportsScope('local'); }}
                                className={`px-3 py-2 text-xs font-bold rounded-lg transition-colors duration-150 ${reportsScope === 'local' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 dark:text-surface-400'}`}
                            >
                                Esta caja
                            </button>
                        </div>
                    )}
                    {activeTab !== 'expenses' && activeTab !== 'purchases' && activeTab !== 'history' && (
                        <>
                            <button
                                type="button"
                                data-testid="reports-export-libro"
                                onClick={() => {
                                    if (!planCaps.canFiscalCsv) {
                                        setShowFiscalPlanLock(true);
                                        return;
                                    }
                                    handleExportLibroVentas({ sales: historySales, from, to, bcvRate });
                                }}
                                disabled={historySales.length === 0 && planCaps.canFiscalCsv}
                                title={historySales.length === 0 ? 'No hay ventas en este período para exportar' : 'Descargar Libro de Ventas fiscal (IVA, Exento, IGTF, RIF y Tasa BCV) para tu contador'}
                                className="flex items-center gap-2 px-3.5 py-2.5 min-h-[48px] bg-white dark:bg-surface-900 hover:bg-brand-light/40 dark:hover:bg-brand/15 border border-slate-300 dark:border-surface-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 font-bold rounded-xl text-sm shadow-2xs active:scale-95 transition-colors duration-150"
                            >
                                <Receipt size={16} className="text-brand" aria-hidden="true" /> Libro de Ventas
                            </button>
                            <button
                                type="button"
                                data-testid="reports-export-csv"
                                onClick={() => handleExportCSV({ sales: historySales, from, to, bcvRate })}
                                disabled={historySales.length === 0}
                                title={historySales.length === 0 ? 'No hay ventas en este período para exportar' : 'Descargar listado de ventas para Excel (CSV)'}
                                className="flex items-center gap-2 px-3.5 py-2.5 min-h-[48px] bg-white dark:bg-surface-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border border-slate-300 dark:border-surface-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 font-bold rounded-xl text-sm shadow-2xs active:scale-95 transition-colors duration-150"
                            >
                                <FileSpreadsheet size={16} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> Excel (CSV)
                            </button>
                            <button
                                onClick={onExportPDF}
                                disabled={salesForStats.length === 0 && salesForCashFlow.length === 0}
                                title={salesForStats.length === 0 && salesForCashFlow.length === 0 ? 'No hay ventas en este período para exportar' : 'Descargar resumen de ventas y caja en PDF'}
                                className="flex items-center gap-2 px-4 py-2.5 min-h-[48px] bg-brand hover:bg-brand-dark disabled:bg-slate-300 dark:disabled:bg-surface-700 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm shadow-primary-tone active:scale-95 transition-colors duration-150"
                            >
                                <Download size={16} aria-hidden="true" /> PDF de ventas y caja
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Tab Selector — 5 tabs (en móvil se desliza) */}
            <div className="flex bg-slate-200 dark:bg-surface-800 p-1 rounded-xl gap-1 overflow-x-auto scrollbar-hide">
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('metrics'); }}
                    className={`flex-1 shrink-0 sm:shrink px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'metrics' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 hover:text-slate-800 dark:text-surface-400'}`}
                >
                    <BarChart3 size={14} aria-hidden="true"/> Métricas
                </button>
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('sales_history'); }}
                    className={`flex-1 shrink-0 sm:shrink px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'sales_history' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 hover:text-slate-800 dark:text-surface-400'}`}
                >
                    <Receipt size={14} aria-hidden="true"/> Ventas
                </button>
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('expenses'); }}
                    className={`flex-1 shrink-0 sm:shrink px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'expenses' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 hover:text-slate-800 dark:text-surface-400'}`}
                >
                    <TrendingDown size={14} aria-hidden="true"/> Gastos
                </button>
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('purchases'); }}
                    className={`flex-1 shrink-0 sm:shrink px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'purchases' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 hover:text-slate-800 dark:text-surface-400'}`}
                >
                    <ShoppingBag size={14} aria-hidden="true"/> Compras
                </button>
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('history'); }}
                    className={`flex-1 shrink-0 sm:shrink px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'history' ? 'bg-white dark:bg-surface-900 text-brand-dark dark:text-brand shadow-tone-sm' : 'text-slate-600 hover:text-slate-800 dark:text-surface-400'}`}
                >
                    <LockIcon size={14} aria-hidden="true"/> Cierres
                </button>
            </div>

            {/* Range Selector + Filtro por Cajero */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
                    {RANGE_OPTIONS.map(opt => (
                        <button
                            key={opt.id}
                            onClick={() => { triggerHaptic && triggerHaptic(); setSelectedRange(opt.id); }}
                            className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors active:scale-95 ${
                                selectedRange === opt.id
                                    ? 'bg-brand text-white shadow-primary-tone'
                                    : 'bg-white dark:bg-surface-900 text-slate-700 dark:text-surface-400 border border-slate-300 dark:border-surface-800'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                {cashierOptions.length > 0 && activeTab !== 'purchases' && (
                    <div className="w-full sm:w-52 shrink-0" data-testid="reports-cashier-filter">
                        <CustomSelect
                            value={selectedCashier}
                            onChange={(val) => { triggerHaptic && triggerHaptic(); setSelectedCashier(val); }}
                            options={[
                                { value: 'all', label: 'Todos los cajeros', icon: <User size={14} className="text-slate-400" /> },
                                ...cashierOptions.map((name) => ({
                                    value: name,
                                    label: name,
                                    icon: <User size={14} className="text-brand" />,
                                })),
                            ]}
                        />
                    </div>
                )}
            </div>

            {/* Custom Date & Time Range */}
            {/* v1.2.0: surface tokens + border-surface-300 (warm border). */}
            {selectedRange === 'custom' && (
                <div className="bg-white dark:bg-surface-900 rounded-2xl p-4 border border-slate-200 dark:border-surface-800 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                            <label className="text-[10px] font-bold text-surface-500 dark:text-surface-400 uppercase mb-1 block">Desde (fecha)</label>
                            <input
                                type="date"
                                value={customFrom}
                                onChange={e => setCustomFrom(e.target.value)}
                                className="input w-full bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl text-sm font-bold text-surface-700 dark:text-white focus:ring-2 focus:ring-brand/30"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-surface-500 dark:text-surface-400 uppercase mb-1 block">Hasta (fecha)</label>
                            <input
                                type="date"
                                value={customTo}
                                onChange={e => setCustomTo(e.target.value)}
                                className="input w-full bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl text-sm font-bold text-surface-700 dark:text-white focus:ring-2 focus:ring-brand/30"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-surface-500 dark:text-surface-400 uppercase mb-1 flex items-center gap-1">
                                <Clock size={11} aria-hidden="true" /> Hora desde (opcional)
                            </label>
                            <input
                                type="time"
                                data-testid="reports-time-from"
                                value={customTimeFrom}
                                onChange={e => setCustomTimeFrom(e.target.value)}
                                className="input w-full bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl text-sm font-bold text-surface-700 dark:text-white focus:ring-2 focus:ring-brand/30"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-surface-500 dark:text-surface-400 uppercase mb-1 flex items-center gap-1">
                                <Clock size={11} aria-hidden="true" /> Hora hasta (opcional)
                            </label>
                            <input
                                type="time"
                                data-testid="reports-time-to"
                                value={customTimeTo}
                                onChange={e => setCustomTimeTo(e.target.value)}
                                className="input w-full bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl text-sm font-bold text-surface-700 dark:text-white focus:ring-2 focus:ring-brand/30"
                            />
                        </div>
                    </div>
                    {(customTimeFrom || customTimeTo) && (
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                            <span>Filtrando por turno horario: <strong>{customTimeFrom || '00:00'}</strong> a <strong>{customTimeTo || '23:59'}</strong></span>
                            <button
                                type="button"
                                onClick={() => { setCustomTimeFrom(''); setCustomTimeTo(''); }}
                                className="inline-flex items-center gap-1 font-bold text-brand hover:underline"
                            >
                                <X size={12} aria-hidden="true" /> Quitar horario
                            </button>
                        </div>
                    )}
                </div>
            )}

            {isNubeManager && reportsScope === 'all' && (remoteCajasState.loading || remoteCajasState.error) && (
                <div
                    role="status"
                    aria-live="polite"
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-bold border ${
                        remoteCajasState.error
                            ? 'bg-amber-50 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300'
                            : 'bg-brand-light/60 dark:bg-surface-800 border-brand/20 text-brand-dark dark:text-brand'
                    }`}
                >
                    <span className="flex items-center gap-2">
                        {remoteCajasState.error ? (
                            <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                        ) : (
                            <RefreshCw size={15} className="shrink-0 animate-spin" aria-hidden="true" />
                        )}
                        {remoteCajasState.error
                            ? `No se pudieron cargar las otras cajas (${remoteCajasState.error}). Mostrando solo esta caja.`
                            : 'Cargando ventas de las otras cajas…'}
                    </span>
                    {remoteCajasState.error && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); setRemoteRefreshTick((n) => n + 1); }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors"
                        >
                            <RefreshCw size={13} aria-hidden="true" /> Reintentar
                        </button>
                    )}
                </div>
            )}

            <ReconciliationNotice
                reconciliation={reconciliation}
                canRepair={canRepairLedger}
                onRepair={handleRepairLedger}
                isRepairing={isRepairingLedger}
            />

            {activeTab === 'metrics' && (
                <ReportsMetricsTab
                    salesForStats={salesForStats}
                    salesForCashFlow={salesForCashFlow}
                    historySales={historySales}
                    totalUsd={totalUsd}
                    totalBs={totalBs}
                    totalCop={totalCop}
                    totalItems={totalItems}
                    profit={profit}
                    paymentBreakdown={paymentBreakdown}
                    receivables={receivables}
                    receivablePayments={receivablePayments}
                    carteraUsd={carteraUsd}
                    topProducts={topProducts}
                    salesByDay={salesByDay}
                    maxDayTotal={maxDayTotal}
                    expensesList={expensesList}
                    expensesUsd={expensesUsd}
                    expensesBs={expensesBs}
                    bcvRate={bcvRate}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                    triggerHaptic={triggerHaptic}
                    expandedSaleId={expandedSaleId}
                    setExpandedSaleId={setExpandedSaleId}
                    showHistory={false}
                    setShowHistory={setShowHistory}
                    visibleCount={visibleCount}
                    setVisibleCount={setVisibleCount}
                    historySearch={historySearch}
                    setHistorySearch={setHistorySearch}
                    historyFilter={historyFilter}
                    setHistoryFilter={setHistoryFilter}
                    setVoidSaleTarget={setVoidSaleTarget}
                    setRecycleOffer={setRecycleOffer}
                    hideHistory={true}
                    onPrintTicket={handlePrintTicket}
                    canViewProfit={canViewProfit}
                />
            )}

            {activeTab === 'sales_history' && (
                <ReportsMetricsTab
                    salesForStats={salesForStats}
                    salesForCashFlow={salesForCashFlow}
                    historySales={historySales}
                    totalUsd={totalUsd}
                    totalBs={totalBs}
                    totalCop={totalCop}
                    totalItems={totalItems}
                    profit={profit}
                    paymentBreakdown={paymentBreakdown}
                    receivables={receivables}
                    receivablePayments={receivablePayments}
                    carteraUsd={carteraUsd}
                    topProducts={topProducts}
                    salesByDay={salesByDay}
                    maxDayTotal={maxDayTotal}
                    expensesList={expensesList}
                    expensesUsd={expensesUsd}
                    expensesBs={expensesBs}
                    bcvRate={bcvRate}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                    triggerHaptic={triggerHaptic}
                    expandedSaleId={expandedSaleId}
                    setExpandedSaleId={setExpandedSaleId}
                    showHistory={true}
                    setShowHistory={setShowHistory}
                    visibleCount={visibleCount}
                    setVisibleCount={setVisibleCount}
                    historySearch={historySearch}
                    setHistorySearch={setHistorySearch}
                    historyFilter={historyFilter}
                    setHistoryFilter={setHistoryFilter}
                    setVoidSaleTarget={setVoidSaleTarget}
                    setRecycleOffer={setRecycleOffer}
                    hideHistory={false}
                    onlyHistory={true}
                    onPrintTicket={handlePrintTicket}
                />
            )}

            {activeTab === 'expenses' && (
                <ReportsExpensesTab
                    expensesList={expensesList}
                    expensesUsd={expensesUsd}
                    expensesBs={expensesBs}
                    bcvRate={bcvRate}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                    suppliers={suppliers}
                    supplierInvoices={supplierInvoices}
                    from={from}
                    to={to}
                />
            )}

            {activeTab === 'purchases' && (
                <ReportsPurchasesTab
                    purchases={purchases}
                    supplierNames={suppliers.map((s) => s?.name).filter(Boolean)}
                    from={from}
                    to={to}
                    rate={bcvRate}
                    salesUsd={totalUsd}
                    businessName={localStorage.getItem('business_name') || ''}
                    onSave={savePurchase}
                    onDelete={deletePurchase}
                    onJumpToDate={(isoDate) => {
                        if (!isoDate) return;
                        const todayIso = getLocalISODate(new Date());
                        if (isoDate === todayIso) {
                            setSelectedRange('today');
                        } else if (isoDate.slice(0, 7) === todayIso.slice(0, 7)) {
                            setSelectedRange('month');
                        } else {
                            setSelectedRange('custom');
                            setCustomFrom(isoDate);
                            setCustomTo(isoDate);
                        }
                    }}
                    triggerHaptic={triggerHaptic}
                />
            )}

            {activeTab === 'history' && (
                <ReportsHistoryTab
                    groupedClosings={groupedClosings}
                    bcvRate={bcvRate}
                    products={products}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                />
            )}

            {/* Recycle Offer Modal */}
            {recycleOffer && (
                // v1.2.0: surface tokens + accent en botón Reciclar (text-accent / bg-accent).
                <div className="fixed inset-0 z-[100] bg-surface-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
                    onClick={() => setRecycleOffer(null)}>
                    <div className="bg-surface dark:bg-surface-900 w-full sm:max-w-xs sm:rounded-2xl rounded-t-[2rem] p-5 shadow-tone-lg animate-in slide-in-from-bottom-4 duration-200"
                        onClick={e => e.stopPropagation()}>
                        <div className="flex flex-col items-center gap-2 mb-4">
                            <div className="w-12 h-12 bg-brand-light dark:bg-surface-800/30 rounded-full flex items-center justify-center text-accent">
                                <Recycle size={28} aria-hidden="true" />
                            </div>
                            <h3 className="text-sm font-black text-surface-700 dark:text-white">Venta Anulada</h3>
                            <p className="text-[11px] text-surface-500 dark:text-surface-400 text-center">Puedes reciclar los productos de esta venta al carrito actual.</p>
                        </div>
                        <div className="flex gap-2">
                            {/* v1.2.0: touch targets ≥ 48px */}
                            <button
                                onClick={() => setRecycleOffer(null)}
                                className="flex-1 py-2.5 min-h-[48px] flex items-center justify-center text-xs font-bold text-surface-500 bg-surface-100 dark:bg-surface-800 rounded-xl transition-all active:scale-95"
                            >Cerrar</button>
                            <button
                                onClick={() => {
                                    loadCart(recycleOffer.items);
                                    setRecycleOffer(null);
                                    if (onNavigate) onNavigate('ventas');
                                }}
                                className="flex-1 py-2.5 min-h-[48px] flex items-center justify-center text-xs font-bold text-white bg-brand-dark rounded-xl shadow-primary-tone transition-all active:scale-95 gap-1.5"
                            ><Recycle size={16} aria-hidden="true" /> Reciclar</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirm Void Modal */}
            <ConfirmModal
                isOpen={!!voidSaleTarget}
                onClose={() => setVoidSaleTarget(null)}
                onConfirm={() => confirmVoidSale()}
                details={voidImpactLines}
                title={`Anular venta #${voidSaleTarget?.id?.substring(0, 6).toUpperCase() || ''}`}
                message={'Esta accion:\n- Marcara la venta como ANULADA\n- Devolvera el stock a la bodega\n- Revertira deudas o saldos a favor\n\nEsta accion no se puede deshacer.'}
                confirmText="Si, anular"
            />

            <PermissionPinPrompt
                isOpen={!!voidNeedsAuthSale}
                onClose={() => setVoidNeedsAuthSale(null)}
                requiredPermission={PERMISSIONS.SALES_VOID}
                actionLabel="anular venta sin conexión"
                keepCredential
                onAuthorized={({ credential }) => {
                    const sale = voidNeedsAuthSale;
                    setVoidNeedsAuthSale(null);
                    if (sale && credential) void confirmVoidSale(sale, credential);
                }}
            />
            <PlanLockModal
                isOpen={showFiscalPlanLock}
                onClose={() => setShowFiscalPlanLock(false)}
                featureLabel="Libro de Ventas para tu contador"
                requiredTier="pro"
                currentTier={planCaps.tier}
                accountId={planCaps.license?.account_id ?? null}
            />
        </div>
    );
}
