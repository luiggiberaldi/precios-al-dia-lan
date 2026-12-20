// v1.2.0: Rebrand al design system "Precios al Día" — shadow-tone-sm en cards, font-display en totales, text-accent para Bs (BCV-derived), reveal-on-scroll.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { processVoidSale } from '../utils/voidSaleProcessor';
import { useVoidImpact } from '../hooks/useVoidImpact';
import { storageService } from '../utils/storageService';
import { showToast } from '../components/Toast';
import { BarChart3, TrendingUp, Package, AlertTriangle, ShoppingCart, Settings, Wallet, LockIcon } from 'lucide-react';
import { formatBs, formatRate, formatCop } from '../utils/calculatorUtils';
import DashboardStats from '../components/Dashboard/DashboardStats';
import DashboardPaymentBreakdown from '../components/Dashboard/DashboardPaymentBreakdown';
import DashboardCashControls from '../components/Dashboard/DashboardCashControls';
import DashboardActionAlerts from '../components/Dashboard/DashboardActionAlerts';
import DashboardTopTodayCard from '../components/Dashboard/DashboardTopTodayCard';
import DashboardExecutiveSection from '../components/Dashboard/DashboardExecutiveSection';
import { FinancialEngine } from '../core/FinancialEngine';
import { sumR } from '../utils/dinero';
import AjusteRapidoTasaModal from '../components/Dashboard/AjusteRapidoTasaModal';
import SalesHistory from '../components/Dashboard/SalesHistory';
import ConfirmModal from '../components/ConfirmModal';
import CierreCajaWizard from '../components/Dashboard/CierreCajaWizard';
import CierreCajaSummaryModal from '../components/Dashboard/CierreCajaSummaryModal';
import { generateTicketPDF, printThermalTicket } from '../utils/ticketGenerator';
import { shareSaleWhatsApp } from '../utils/dashboardActions';
import { generateDailyClosePDF, printThermalDailyClose } from '../utils/dailyCloseGenerator';
import { useNotifications } from '../hooks/useNotifications';
import { useProductContext } from '../context/ProductContext';
import { useRateContext } from '../context/RateContext';
import { useCart } from '../context/CartContext';
import { useSecurity } from '../hooks/useSecurity';
import { useAudit } from '../hooks/useAudit';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../hooks/usePermissions';
import { readRbacConfig } from '../security/rbacConfig';
import PermissionPinPrompt from '../components/security/PermissionPinPrompt';
import { getDeviceClient, isNubeAccountsEnabled } from '../nube/nubeSupabase';
import { logoutMember } from '../nube/accountService';
import { getLocalISODate } from '../utils/dateHelpers';
import { CASH_SHIFT_TYPES, findOpenCashShift, isRecordInOpenCashShift } from '../utils/cashShift';
import { isSharedCashDrawerMode } from '../utils/cashDrawerMode';
import { closeSharedShiftRemote, getPendingSharedSyncCount, hasSharedCashShiftBridge } from '../nube/sharedCashShiftBridge';
import Skeleton from '../components/Skeleton';
import { useDashboardData } from '../hooks/useDashboardData';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { TicketClientModal, DeleteHistoryModal, RecycleOfferModal } from '../components/Dashboard/DashboardModals';
import { useReveal } from '../hooks/useReveal';
import MonitorView from './MonitorView';
import DashboardSummary from './dashboard/DashboardSummary';
import { useBrandLogo } from '../utils/brandLogo';
import { useOfflineQueue } from '../hooks/useOfflineQueue';
import { useGastosInternos } from '../hooks/useGastosInternos';
import GastosInternosModal from '../components/GastosInternos/GastosInternosModal';
import SmartImage from '../components/SmartImage';
import { withLock } from '../utils/withLock';
import { buildAporteCajaRecord } from '../utils/cajaAporte';
import AporteCajaModal from '../components/Sales/AporteCajaModal';
import DashboardPorCaja from '../components/Dashboard/DashboardPorCaja';
import { isNubeSyncActive, useNubeSyncActive } from '../nube/localWriteHook';
import { appendCustomerLocked } from '../utils/customerHistory';
import { computeSupplierDueAlerts } from '../utils/supplierDueAlerts';
import { onlySalesHistory } from '../nube/allCajasSales';
import { formatSaleCode } from '../utils/saleHistoryInfo';
import { useAllCajasDashboard } from '../nube/useAllCajasDashboard';

const SALES_KEY = 'bodega_sales_v1';

// Helper para extraer todos los avances (tanto tipo AVANCE_EFECTIVO como los embebidos en VENTA)
const extractAdvancesFromSales = (salesArray) => {
    const list = [];
    salesArray.forEach(s => {
        if (s.status === 'ANULADA') return;
        if (s.tipo === 'AVANCE_EFECTIVO') {
            list.push({
                id: s.id,
                currency: s.currency || 'BS',
                montoEfectivo: s.montoEfectivo || 0,
                montoComision: s.montoComision || 0,
                comisionPct: s.comisionPct || 10,
                totalCobrado: s.totalCobrado || 0,
                timestamp: s.timestamp
            });
        } else if (s.items && s.items.length > 0) {
            s.items.forEach((item, index) => {
                if (item.isCashAdvance) {
                    list.push({
                        id: `${s.id}_adv_${index}`,
                        currency: item.currency || 'BS',
                        montoEfectivo: item.montoEfectivo || 0,
                        montoComision: item.montoComision || 0,
                        comisionPct: item.comisionPct || 10,
                        totalCobrado: item.montoEfectivo + item.montoComision,
                        timestamp: s.timestamp
                    });
                }
            });
        }
    });
    return list;
};

export default function DashboardView({ rates, triggerHaptic, onNavigate, theme, toggleTheme, isActive, isDemo, demoTimeLeft, onLogoClick }) {
    const [selectedPaymentFilter, setSelectedPaymentFilter] = useState(null);
    // Logo del negocio (Ajustes › Negocio) o, si no hay, el de fábrica claro/oscuro.
    const { logoSrc, isCustom: logoIsCustom } = useBrandLogo({ dark: theme === 'dark' });
    const { notifyCierrePendiente, requestPermission } = useNotifications();
    const { deviceId } = useSecurity();
    const requireLogin = useAuthStore(s => s.requireLogin);
    const usuarioActivo = useAuthStore(s => s.usuarioActivo);
    const { can, canWithApproval, needsApproval, isCajero, isManager, canViewStock } = usePermissions();
    const isAdmin = isManager;
    const canManageCash = can(PERMISSIONS.CASH_MANAGE);
    const canRegisterExpenses = canWithApproval(PERMISSIONS.CASH_EXPENSES);
    const needsExpensesApproval = needsApproval(PERMISSIONS.CASH_EXPENSES);
    const canEditRate = canWithApproval(PERMISSIONS.RATES_ADJUST);
    const needsRateApproval = needsApproval(PERMISSIONS.RATES_ADJUST);
    const canViewProfit = can(PERMISSIONS.REPORTS_PROFIT);
    const canViewAllCajas = can(PERMISSIONS.SALES_VIEW_ALL_CAJAS);
    const canViewSuppliers = can(PERMISSIONS.TAB_SUPPLIERS);
    const [pendingDashboardAuth, setPendingDashboardAuth] = useState(null);
    const { log: auditLog } = useAudit();
    const { products, setProducts, isLoadingProducts, effectiveRate: bcvRate, copEnabled, copPrimary, tasaCop } = useProductContext();
    const { rateMode } = useRateContext();
    const { loadCart } = useCart();

    // Data loading
    const { sales, setSales, customers, setCustomers, isLoadingLocal, refreshData } = useDashboardData(isActive, requestPermission);
    const isLoading = isLoadingProducts || isLoadingLocal;
    const [suppliersList, setSuppliersList] = useState([]);
    const [supplierInvoices, setSupplierInvoices] = useState([]);

    // Alertas de facturas de proveedores vencidas o por vencer en 5 días (solo roles con acceso a Proveedores)
    useEffect(() => {
        if (isActive === false || !canViewSuppliers) return undefined;
        let alive = true;
        const loadSuppliersDue = async () => {
            try {
                const [savedSuppliers, savedInvoices] = await Promise.all([
                    storageService.getItem('bodega_suppliers_v1', []),
                    storageService.getItem('bodega_supplier_invoices_v1', []),
                ]);
                if (!alive) return;
                setSuppliersList(Array.isArray(savedSuppliers) ? savedSuppliers : []);
                setSupplierInvoices(Array.isArray(savedInvoices) ? savedInvoices : []);
            } catch {
                // Silencioso: no debe bloquear el Dashboard
            }
        };
        loadSuppliersDue();
        const onStorage = (e) => {
            const key = e?.detail?.key;
            if (key === 'bodega_suppliers_v1' || key === 'bodega_supplier_invoices_v1') {
                loadSuppliersDue();
            }
        };
        window.addEventListener('app_storage_update', onStorage);
        return () => {
            alive = false;
            window.removeEventListener('app_storage_update', onStorage);
        };
    }, [isActive, canViewSuppliers]);

    const supplierDueAlerts = useMemo(
        () => (canViewSuppliers ? computeSupplierDueAlerts(suppliersList, supplierInvoices, sales) : { totalCount: 0, overdueCount: 0, dueSoonCount: 0, totalRemainingUsd: 0, items: [] }),
        [canViewSuppliers, suppliersList, supplierInvoices, sales]
    );

    // UI state
    const [isRateModalOpen, setIsRateModalOpen] = useState(false);
    const { isOnline } = useOfflineQueue();
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [voidSaleTarget, setVoidSaleTarget] = useState(null);
    const [pendingVoidAuthSale, setPendingVoidAuthSale] = useState(null);
    // CASO-011: quién autorizó la anulación (carnet o PIN, con o sin conexión) y el motivo.
    const [voidAuth, setVoidAuth] = useState(null);
    const [voidReason, setVoidReason] = useState('');
    // F3: cómo queda la cuenta del cliente si se anula (se muestra en la confirmación).
    const voidImpactLines = useVoidImpact(voidSaleTarget, bcvRate);
    const [isCashReconOpen, setIsCashReconOpen] = useState(false);
    const [isAporteOpen, setIsAporteOpen] = useState(false);
    const [ticketPendingSale, setTicketPendingSale] = useState(null);
    const [ticketClientName, setTicketClientName] = useState('');
    const [ticketClientPhone, setTicketClientPhone] = useState('');
    const [ticketClientDocument, setTicketClientDocument] = useState('');
    const [recycleOffer, setRecycleOffer] = useState(null);
    const [pullDistance, setPullDistance] = useState(0);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [selectedChartDate, setSelectedChartDate] = useState(null);
    const [showTopDeudas, setShowTopDeudas] = useState(false);
    const [isExportingWeekly, setIsExportingWeekly] = useState(false);
    const weeklyExportBusyRef = useRef(false);
    const [isScrolled, setIsScrolled] = useState(false);

    const [showCierreSummary, setShowCierreSummary] = useState(false);
    const [cierreSummaryData, setCierreSummaryData] = useState(null);
    const touchStartY = useRef(0);
    const scrollRef = useRef(null);
    const scrollBoundElRef = useRef(null);
    const handlePaneScroll = useRef((e) => {
        const el = e?.currentTarget;
        if (el) setIsScrolled(el.scrollTop > 10);
    }).current;
    // v1.2.0: reveal-on-scroll para cards de stats y secciones principales.
    const revealRef = useReveal();
    // Combina scrollRef (pull-to-refresh + borde sticky) + revealRef en un solo nodo.
    const setRootRef = (node) => {
        if (scrollBoundElRef.current && scrollBoundElRef.current !== node) {
            scrollBoundElRef.current.removeEventListener('scroll', handlePaneScroll);
        }
        scrollRef.current = node;
        revealRef.current = node;
        scrollBoundElRef.current = node;
        if (node) {
            node.addEventListener('scroll', handlePaneScroll, { passive: true });
        }
    };

    // Reloj digital y fecha: solo re-renderiza cuando cambia el minuto y la pestaña está visible
    const [currentTime, setCurrentTime] = useState(() => new Date());
    useEffect(() => {
        if (isActive === false) return undefined;
        const tickIfMinuteChanged = () => {
            const now = new Date();
            setCurrentTime((prev) => (
                prev.getMinutes() === now.getMinutes() && prev.getHours() === now.getHours() && prev.getDate() === now.getDate()
                    ? prev
                    : now
            ));
        };
        tickIfMinuteChanged();
        const timer = setInterval(tickIfMinuteChanged, 10000);
        return () => clearInterval(timer);
    }, [isActive]);

    // Atajo F1: desde el inicio abre Vender (traído de Farmacia).
    useEffect(() => {
        if (!isActive) return undefined;
        const handleKeyDown = (e) => {
            const tag = document.activeElement?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === 'F1') {
                e.preventDefault();
                if (onNavigate) {
                    triggerHaptic && triggerHaptic();
                    onNavigate('ventas');
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isActive, onNavigate, triggerHaptic]);

    const timeString = currentTime.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true });
    const dateString = currentTime.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
    const formattedDate = dateString.charAt(0).toUpperCase() + dateString.slice(1);

    const currentDateKey = getLocalISODate(currentTime);

    // Metrics
    const {
        today, todaySales, todayCashFlow, todayApertura,
        todayTotalBs, todayTotalUsd, todayTotalCop, todayItemsSold,
        todayExpenses, todayExpensesUsd, todayGastos, todayGastosUsd, todayProfit, todayProfitUsd,
        yesterdayComparison,
        getRecentSales, weekData, outOfStockProducts, lowStockProducts,
        totalDeudas, topProducts, paymentBreakdown, fondoBreakdown, todayTopProducts, inventoryMetrics,
        todayReceivables,
    } = useDashboardMetrics(sales, customers, products, bcvRate, currentDateKey);

    // Nube: el dueño y el administrador ven en el Inicio lo del turno activo SUMADO de todas las cajas
    // (y «Por caja»). El cajero sigue viendo solo su turno. Cerrar caja y el efectivo esperado
    // de los controles siguen siendo de esta caja. Fuera de la nube no cambia nada.
    const nubeSyncActive = useNubeSyncActive();
    const isNubeManager = nubeSyncActive && canViewAllCajas;
    const allCajas = useAllCajasDashboard(isNubeManager, { localSales: sales, bcvRate, products, isActive, todayOverride: currentDateKey });
    const cajasTotals = isNubeManager ? allCajas.summary?.totals ?? null : null;
    const activeShiftOpening = useMemo(() => {
        if (isNubeManager && Array.isArray(allCajas.summary?.cajas)) {
            const openings = allCajas.summary.cajas.map((c) => c?.opening).filter(Boolean);
            if (openings.length > 0) {
                return openings.sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0))[0];
            }
        }
        return todayApertura || null;
    }, [isNubeManager, allCajas.summary, todayApertura]);
    const effectiveWeekData = (isNubeManager && allCajas.weekData) ? allCajas.weekData : weekData;
    const effectiveTopProducts = (isNubeManager && allCajas.topProducts) ? allCajas.topProducts : topProducts;
    const effectiveTodayTopProducts = (isNubeManager && allCajas.todayTopProducts) ? allCajas.todayTopProducts : todayTopProducts;
    const view = cajasTotals || {
        todaySales, todayTotalUsd, todayTotalBs, todayTotalCop, todayItemsSold,
        todayExpenses, todayExpensesUsd, todayGastosUsd, todayProfit, todayProfitUsd,
        paymentBreakdown, fondoBreakdown, todayReceivables,
    };

    // Gastos Internos
    const {
        isAddGastoOpen,
        setIsAddGastoOpen,
        registrarGasto,
        registrarAutoconsumo,
        anularGasto
    } = useGastosInternos({
        bcvRate,
        tasaCop,
        copEnabled,
        triggerHaptic,
        auditLog,
        sales,
        setSales
    });

    const handleSaveAporteFromDashboard = async (data) => {
        if (!can(PERMISSIONS.CASH_MANAGE)) {
            showToast('No tienes permiso para registrar aportes de efectivo.', 'error');
            return false;
        }

        let record;
        try {
            record = buildAporteCajaRecord({ ...data, bcvRate, tasaCop, usuario: usuarioActivo });
        } catch (err) {
            showToast(err.message, 'error');
            return false;
        }

        try {
            let blockedByClosedCash = false;
            await withLock('pos_write_lock', async () => {
                const existingSales = await storageService.getItem(SALES_KEY, []);
                const openShift = findOpenCashShift(existingSales);
                if (!openShift) {
                    blockedByClosedCash = true;
                    return;
                }
                const stamped = openShift.shiftId ? { ...record, shiftId: openShift.shiftId } : record;
                await storageService.setItem(SALES_KEY, [...existingSales, stamped]);
                setSales(prev => [stamped, ...prev]);
            });
            if (blockedByClosedCash) {
                showToast('Abre la caja antes de registrar un aporte de efectivo.', 'warning');
                return false;
            }
            showToast('Aporte de efectivo registrado en caja', 'success');
            auditLog('CAJA', 'APORTE_CAJA', `Aporte de efectivo registrado: $${record.aporteUsd || 0} / Bs ${record.aporteBs || 0}`);
            if (triggerHaptic) triggerHaptic();
            setIsAporteOpen(false);
            return true;
        } catch (error) {
            console.error('Error al registrar aporte de caja desde inicio:', error);
            showToast('Error al registrar el aporte', 'error');
            return false;
        }
    };

    const recentSales = useMemo(() => getRecentSales(selectedChartDate), [getRecentSales, selectedChartDate]);
    const effectiveRecentSales = useMemo(() => {
        if (!isNubeManager || !Array.isArray(allCajas.consolidatedSales)) return recentSales;
        const consolidated = onlySalesHistory(allCajas.consolidatedSales).filter(
            (s) => s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA',
        );
        if (!selectedChartDate) return consolidated;
        return consolidated.filter((s) => (s.timestamp ? getLocalISODate(new Date(s.timestamp)) : today) === selectedChartDate);
    }, [isNubeManager, allCajas.consolidatedSales, recentSales, selectedChartDate, today]);

    // Notificar cierre de caja pendiente (>7pm con ventas o cobros sin cerrar)
    useEffect(() => {
        if (todayCashFlow.length > 0) {
            const ventasHoy = todayCashFlow.filter(s => s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA');
            const deudasHoy = todayCashFlow.filter(s => s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA');
            notifyCierrePendiente({
                salesCount: ventasHoy.length || todayCashFlow.length,
                totalUsd: todayTotalUsd,
                totalBs: todayTotalBs,
                totalDeudas,
                deudasCount: deudasHoy.length,
            });
        }
    }, [todayCashFlow.length, notifyCierrePendiente, todayTotalUsd, todayTotalBs, totalDeudas]);

    // ── Funciones de Historial Avanzado ──
    // Si se abandona una autorización por PIN en línea, se cierra la sesión temporal del encargado.
    const dropVoidAuth = () => {
        const cred = voidAuth?.credential;
        if (cred?.method === 'session' && cred.token && isNubeAccountsEnabled()) {
            logoutMember(getDeviceClient(), cred.token).catch(() => {});
        }
        setVoidAuth(null);
    };

    const handleVoidSale = async (sale) => {
        dropVoidAuth();
        setVoidReason('');
        if (!can(PERMISSIONS.SALES_VOID)) {
            if (!needsApproval(PERMISSIONS.SALES_VOID)) {
                showToast('No tienes permiso para anular ventas.', 'error');
                return;
            }
            setPendingVoidAuthSale(sale);
            return;
        }
        setVoidSaleTarget(sale);
    };

    const confirmVoidSale = async () => {
        const sale = voidSaleTarget;
        if (!sale) return;
        setVoidSaleTarget(null);
        const auth = voidAuth?.credential;
        setVoidAuth(null);

        try {
            const res = await processVoidSale(sale, sales, products, { reason: voidReason.trim() || null, auth });
            setSales(res.updatedSales);
            setProducts(res.updatedProducts);
            setCustomers(res.updatedCustomers);
            setVoidReason('');
            if (res.offline?.pendingUpload) {
                showToast('Venta anulada sin conexión. Se sube sola cuando vuelva la Caja Principal.', 'success');
            } else {
                showToast('Venta anulada con éxito', 'success');
            }
            setRecycleOffer(sale);
        } catch (error) {
            if (error?.code === 'VOID_NEEDS_AUTH') {
                // Sin conexión: se pide carnet o PIN para firmar la anulación (y el motivo se conserva).
                showToast(error.message, 'info');
                setPendingVoidAuthSale(sale);
                return;
            }
            if (auth?.method === 'session' && auth.token && isNubeAccountsEnabled()) {
                logoutMember(getDeviceClient(), auth.token).catch(() => {});
            }
            console.error('Error anulando venta:', error);
            showToast(error?.message || 'Hubo un problema anulando la venta', 'error');
        }
    };

    const handleShareWhatsApp = (sale) => {
        const saleCustomer = sale.customerId ? customers.find(c => c.id === sale.customerId) : null;
        shareSaleWhatsApp(sale, saleCustomer, bcvRate);
    };

    const handleDownloadPDF = (sale) => {
        triggerHaptic();
        generateTicketPDF(sale, bcvRate);
    };

    const handlePrintTicket = (sale) => {
        triggerHaptic();
        printThermalTicket(sale, bcvRate);
    };

    // ── Envío rápido de ticket por WhatsApp (sin crear cliente) o eligiendo cliente guardado ──
    const handleQuickWhatsAppTicket = (phone) => {
        if (!ticketPendingSale) return;
        const sale = ticketPendingSale;
        setTicketPendingSale(null);
        setTicketClientName('');
        setTicketClientPhone('');
        setTicketClientDocument('');
        shareSaleWhatsApp(sale, phone ? { phone } : null, bcvRate);
    };

    const handleSelectExistingCustomerForTicket = async (customer) => {
        if (!customer || !ticketPendingSale) return;
        const updatedSale = {
            ...ticketPendingSale,
            customerId: customer.id,
            customerName: customer.name,
            customerPhone: customer.phone || '',
        };
        const updatedSales = await withLock('pos_write_lock', async () => {
            const freshSales = await storageService.getItem(SALES_KEY, []);
            const next = (Array.isArray(freshSales) ? freshSales : []).map(s => s.id === updatedSale.id ? updatedSale : s);
            await storageService.setItem(SALES_KEY, next);
            return next;
        });
        setSales(updatedSales);
        setTicketPendingSale(null);
        setTicketClientName('');
        setTicketClientPhone('');
        setTicketClientDocument('');
        shareSaleWhatsApp(updatedSale, customer, bcvRate);
    };

    // ── Registrar cliente para ticket ──
    const handleRegisterClientForTicket = async () => {
        if (!ticketClientName.trim() || !ticketPendingSale) return;

        // C9 (T12): crear cliente bajo pos_write_lock + mergeScreenList para no borrar
        // clientes creados en otras cajas.
        const { customer: newCustomer, customers: updatedCustomers } = await appendCustomerLocked(
            {
                name: ticketClientName.trim(),
                documentId: ticketClientDocument.trim() || '',
                phone: ticketClientPhone.trim() || '',
            },
            { baseCustomers: customers, storage: storageService },
        );
        setCustomers(updatedCustomers);

        const updatedSale = {
            ...ticketPendingSale,
            customerId: newCustomer.id,
            customerName: newCustomer.name,
            customerPhone: newCustomer.phone,
        };
        const updatedSales = await withLock('pos_write_lock', async () => {
            const freshSales = await storageService.getItem(SALES_KEY, []);
            const next = (Array.isArray(freshSales) ? freshSales : []).map(s => s.id === updatedSale.id ? updatedSale : s);
            await storageService.setItem(SALES_KEY, next);
            return next;
        });
        setSales(updatedSales);

        setTicketPendingSale(null);
        setTicketClientName('');
        setTicketClientPhone('');
        setTicketClientDocument('');
        handleShareWhatsApp(updatedSale);
    };

    // Handler: Descarga rápida de Reporte Semanal (últimos 7 días en 1 toque, solo dueño/admin)
    const handleDownloadWeeklyReport = async () => {
        if (weeklyExportBusyRef.current) return;
        weeklyExportBusyRef.current = true;
        setIsExportingWeekly(true);
        try {
            const [y, m, d] = String(today || '').split('-').map(Number);
            const endDate = (y && m && d) ? new Date(y, m - 1, d) : new Date();
            const startDate = new Date(endDate);
            startDate.setDate(startDate.getDate() - 6);
            const fromKey = getLocalISODate(startDate);
            const toKey = getLocalISODate(endDate);

            const sourceRecords = (isNubeManager && Array.isArray(allCajas.consolidatedSales) && allCajas.consolidatedSales.length > 0)
                ? allCajas.consolidatedSales
                : sales;
            const inRange = sourceRecords.filter((s) => {
                if (s.status === 'ANULADA') return false;
                const key = s.timestamp ? getLocalISODate(new Date(s.timestamp)) : today;
                return key >= fromKey && key <= toKey;
            });
            const weekSalesOnly = inRange.filter((s) => s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA');
            if (weekSalesOnly.length === 0) {
                showToast('No hay ventas en los últimos 7 días para generar el reporte.', 'info');
                return;
            }
            const totalUsd = sumR(weekSalesOnly.map((s) => s.totalUsd || 0));
            const totalBs = sumR(weekSalesOnly.map((s) => s.totalBs || 0));
            const totalItems = weekSalesOnly.reduce((acc, s) => acc + (Array.isArray(s.items) ? s.items.reduce((a, i) => a + (Number(i.qty) || 0), 0) : 0), 0);
            const profitBs = FinancialEngine.calculateAggregateProfit(weekSalesOnly, bcvRate, products);
            const breakdown = FinancialEngine.calculatePaymentBreakdown(inRange);

            await generateDailyClosePDF({
                sales: inRange,
                allSales: weekSalesOnly,
                bcvRate,
                paymentBreakdown: breakdown,
                topProducts: effectiveTopProducts,
                todayTotalUsd: totalUsd,
                todayTotalBs: totalBs,
                todayProfit: profitBs,
                todayItemsSold: totalItems,
                carteraUsd: totalDeudas?.totalUsd ?? null,
                from: fromKey,
                to: toKey,
                timeFilterLabel: 'Últimos 7 días',
                action: 'download',
            });
            showToast('Reporte semanal descargado en PDF.', 'success');
        } catch (err) {
            console.error('Error generando reporte semanal:', err);
            showToast('No se pudo generar el reporte semanal.', 'error');
        } finally {
            weeklyExportBusyRef.current = false;
            setIsExportingWeekly(false);
        }
    };

    // Handler: Cierre de Caja
    const handleDailyClose = () => {
        triggerHaptic && triggerHaptic();
        if (todayCashFlow.length === 0 && todaySales.length === 0) {
            showToast('No hay movimientos hoy para cerrar caja', 'error');
            return;
        }
        setIsCashReconOpen(true);
    };

    const handleConfirmCashRecon = async (reconData) => {
        let summaryObj = null;
        const activeUser = useAuthStore.getState().usuarioActivo;

        const isManualCloseRecord = (record) => {
            if (!record || record.cajaCerrada === true || !CASH_SHIFT_TYPES.has(record.tipo)) return false;
            if (todayApertura) return isRecordInOpenCashShift(record, todayApertura);
            const recordDay = record.timestamp
                ? getLocalISODate(new Date(record.timestamp))
                : today;
            return recordDay === today;
        };

        if (todayCashFlow.length > 0 || todaySales.length > 0) {
            // El resumen contiene toda la caja abierta, incluso movimientos
            // anteriores a medianoche. El cierre es manual, nunca por fecha.
            const allTodayForReport = sales.filter(s => (
                isManualCloseRecord(s)
                && s.tipo !== 'APERTURA_CAJA'
            ));
            const salesForPDF = todayCashFlow.filter(s => s.tipo !== 'APERTURA_CAJA');

            const todayAdvances = extractAdvancesFromSales(todayCashFlow);
            const totalAdvancesEfectivoBs = todayAdvances.filter(a => a.currency === 'BS').reduce((sum, a) => sum + (a.montoEfectivo || 0), 0);
            const totalAdvancesEfectivoUsd = todayAdvances.filter(a => a.currency === 'USD').reduce((sum, a) => sum + (a.montoEfectivo || 0), 0);
            const totalAdvancesComisionBs = todayAdvances.filter(a => a.currency === 'BS').reduce((sum, a) => sum + (a.montoComision || 0), 0);
            const totalAdvancesComisionUsd = todayAdvances.filter(a => a.currency === 'USD').reduce((sum, a) => sum + (a.montoComision || 0), 0);

            summaryObj = {
                sales: salesForPDF,
                allSales: allTodayForReport,
                bcvRate,
                paymentBreakdown,
                topProducts: effectiveTodayTopProducts,
                todayTotalUsd,
                todayTotalBs,
                todayProfit,
                todayProfitUsd,
                todayItemsSold,
                reconData,
                apertura: todayApertura,
                // FIA-CIERRE-001: la cartera al cierre (stock) no se puede derivar de
                // las ventas del día; se pasa desde las métricas de clientes.
                carteraUsd: totalDeudas?.totalUsd ?? null,
                copEnabled,
                tasaCop,
                advances: {
                    count: todayAdvances.length,
                    totalEfectivoBs: totalAdvancesEfectivoBs,
                    totalEfectivoUsd: totalAdvancesEfectivoUsd,
                    totalComisionBs: totalAdvancesComisionBs,
                    totalComisionUsd: totalAdvancesComisionUsd
                }
            };
            setCierreSummaryData(summaryObj);
        }

        const currentCierreId = new Date().getTime();
        const existingCloses = sales.filter(s => s.tipo === 'REGISTRO_CIERRE');
        const cierreNumber = existingCloses.reduce((mx, s) => Math.max(mx, s.cierreNumber || 0), 0) + 1;
        // Registrar el cierre formalmente en el log de transacciones para sincronización con el supervisor
        let registroCierre = null;
        if (summaryObj) {
            const todayAdvances = extractAdvancesFromSales(todayCashFlow);
            const totalAdvancesEfectivoBs = todayAdvances.filter(a => a.currency === 'BS').reduce((sum, a) => sum + (a.montoEfectivo || 0), 0);
            const totalAdvancesEfectivoUsd = todayAdvances.filter(a => a.currency === 'USD').reduce((sum, a) => sum + (a.montoEfectivo || 0), 0);
            const totalAdvancesComisionBs = todayAdvances.filter(a => a.currency === 'BS').reduce((sum, a) => sum + (a.montoComision || 0), 0);
            const totalAdvancesComisionUsd = todayAdvances.filter(a => a.currency === 'USD').reduce((sum, a) => sum + (a.montoComision || 0), 0);

            registroCierre = {
                id: `cierre_${currentCierreId}`,
                tipo: 'REGISTRO_CIERRE',
                cierreId: currentCierreId,
                cierreNumber: cierreNumber,
                timestamp: new Date().toISOString(),
                cajaCerrada: true,
                summary: {
                    todayTotalUsd,
                    todayTotalBs,
                    todayProfit,
                    todayProfitUsd,
                    todayItemsSold,
                    reconData,
                    copEnabled,
                    tasaCop,
                    cashier: {
                        nombre: activeUser?.nombre || 'Cajero',
                        rol: activeUser?.rol || 'CAJERO'
                    },
                    advances: {
                        count: todayAdvances.length,
                        totalEfectivoBs: totalAdvancesEfectivoBs,
                        totalEfectivoUsd: totalAdvancesEfectivoUsd,
                        totalComisionBs: totalAdvancesComisionBs,
                        totalComisionUsd: totalAdvancesComisionUsd
                    }
                }
            };
        }

        const sharedMode = isSharedCashDrawerMode();
        if (registroCierre && sharedMode) {
            registroCierre = {
                ...registroCierre,
                sharedDrawer: true,
                ...(todayApertura?.shiftId ? { shiftId: todayApertura.shiftId } : {}),
            };
        }

        let effectiveShiftId = todayApertura?.shiftId || '';
        if (sharedMode && hasSharedCashShiftBridge()) {
            const pendingSharedCount = await getPendingSharedSyncCount().catch(() => 0);
            if (pendingSharedCount > 0) {
                showToast(
                    `Faltan ${pendingSharedCount} venta(s) o anulación(es) por subir a la Caja Principal. Espera a que se envíen antes de cerrar la gaveta compartida.`,
                    'error'
                );
                return;
            }
            try {
                const remoteClose = await closeSharedShiftRemote(effectiveShiftId, registroCierre);
                if (remoteClose?.shift?.id) {
                    effectiveShiftId = String(remoteClose.shift.id);
                    if (registroCierre) {
                        registroCierre = { ...registroCierre, shiftId: effectiveShiftId };
                    }
                }
                if (remoteClose?.already_closed && remoteClose?.shift) {
                    const closedShiftId = String(remoteClose.shift.id || '');
                    const closedCierreId = remoteClose.shift.closed_at
                        ? new Date(remoteClose.shift.closed_at).getTime()
                        : currentCierreId;
                    const reconciled = await withLock('pos_write_lock', async () => {
                        const freshSales = await storageService.getItem(SALES_KEY, []);
                        const list = Array.isArray(freshSales) ? freshSales : [];
                        let dirty = false;
                        const next = list.map((s) => {
                            if (!s || s.cajaCerrada === true || !CASH_SHIFT_TYPES.has(s.tipo)) return s;
                            const matchesClosedShift = (closedShiftId && String(s.shiftId || '') === closedShiftId)
                                || isManualCloseRecord(s);
                            if (!matchesClosedShift) return s;
                            dirty = true;
                            return {
                                ...s,
                                cajaCerrada: true,
                                cierreId: s.cierreId ?? closedCierreId,
                                ...(closedShiftId && !s.shiftId ? { shiftId: closedShiftId } : {}),
                            };
                        });
                        if (dirty) {
                            await storageService.setItem(SALES_KEY, next);
                        }
                        return next;
                    });
                    setSales(reconciled);
                    setIsCashReconOpen(false);
                    showToast('La caja compartida ya fue cerrada desde otro equipo.', 'info');
                    return;
                }
            } catch (err) {
                console.warn('[DashboardView] No se pudo coordinar cierre compartido remoto:', err?.message || err);
                showToast(
                    'Sin conexión con la Caja Principal. Espera a reconectar para cerrar la gaveta compartida sin descuadres.',
                    'error'
                );
                return;
            }
        }

        // A7: serializar el cierre de caja bajo pos_write_lock leyendo bodega_sales_v1 fresco
        // para no pisar ventas registradas mientras el modal de arqueo estaba abierto.
        const updatedSales = await withLock('pos_write_lock', async () => {
            const freshSales = await storageService.getItem(SALES_KEY, []);
            const next = (Array.isArray(freshSales) ? freshSales : []).map(s => {
                if (isManualCloseRecord(s)) {
                    return {
                        ...s,
                        cajaCerrada: true,
                        cierreId: currentCierreId,
                        ...(effectiveShiftId && !s.shiftId ? { shiftId: effectiveShiftId } : {}),
                    };
                }
                return s;
            });
            if (registroCierre && !next.some(s => String(s?.id) === String(registroCierre.id))) {
                next.push(registroCierre);
            }
            await storageService.setItem(SALES_KEY, next);
            return next;
        });
        setSales(updatedSales);
        setIsCashReconOpen(false);

        if (summaryObj) {
            setShowCierreSummary(true);
        } else {
            showToast('Cierre de caja completado (Sin movimientos)', 'success');
        }

        auditLog('VENTA', 'CIERRE_CAJA', 'Cierre de caja completado');
    };

    if (isLoading) {
        return (
            <div className="flex-1 min-h-0 overflow-y-auto scroll-pane-stable p-3 sm:p-5 lg:p-6 xl:p-8 space-y-4">
                <Skeleton className="h-14 w-40 rounded-2xl" />
                <div className="grid grid-cols-3 gap-3">
                    <Skeleton className="h-24 rounded-2xl" />
                    <Skeleton className="h-24 rounded-2xl" />
                    <Skeleton className="h-24 rounded-2xl" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <Skeleton className="h-32 rounded-3xl" />
                    <Skeleton className="h-32 rounded-3xl" />
                </div>
                <Skeleton className="h-48 rounded-3xl" />
                <Skeleton className="h-24 rounded-2xl" />
            </div>
        );
    }

    // Pull-to-refresh handlers
    const handleTouchStart = (e) => {
        if (scrollRef.current?.scrollTop === 0) {
            touchStartY.current = e.touches[0].clientY;
        }
    };
    const handleTouchMove = (e) => {
        if (scrollRef.current?.scrollTop > 0) return;
        const diff = e.touches[0].clientY - touchStartY.current;
        if (diff > 0) setPullDistance(Math.min(diff * 0.4, 80));
    };
    const handleTouchEnd = async () => {
        if (pullDistance > 60) {
            setIsRefreshing(true);
            try {
                await refreshData();
                if (isNubeManager) allCajas.refresh();
            } catch (err) {
                console.warn('[DashboardView] Pull-to-refresh error:', err);
            } finally {
                setIsRefreshing(false);
            }
        }
        setPullDistance(0);
    };

    return (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-50 dark:bg-surface-950">
            {/* Encabezado persistente fuera del scroll: 0 fugas arriba del header, techo visual limpio (NN/g). */}
            <DashboardSummary {...{
                isScrolled, logoSrc, logoIsCustom, triggerHaptic, onLogoClick,
                onOpenRateModal: canEditRate
                    ? () => {
                        if (needsRateApproval) {
                            setPendingDashboardAuth({
                                permission: PERMISSIONS.RATES_ADJUST,
                                actionLabel: 'ajustar tasa manual',
                                summary: 'Cambiar la tasa de cambio manual',
                                onConfirm: () => setIsRateModalOpen(true),
                            });
                            return;
                        }
                        setIsRateModalOpen(true);
                    }
                    : null,
                canEditRate,
                bcvRate, rateMode, onNavigate,
                requireLogin, usuarioActivo, logout: () => useAuthStore.getState().logout(), timeString, formattedDate, copEnabled, tasaCop
            }} />

            <div
                ref={setRootRef}
                className="flex-1 min-h-0 overflow-y-auto scroll-pane-stable flex flex-col p-3 sm:p-5 lg:p-6 xl:p-8"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
            >
                {/* Pull-to-refresh indicator */}
                {(pullDistance > 0 || isRefreshing) && (
                    <div className="flex justify-center pb-3 transition-all" style={{ height: pullDistance > 0 ? pullDistance : 40 }}>
                        <div className={`w-6 h-6 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-brand ${isRefreshing || pullDistance > 60 ? 'animate-spin-slow' : ''}`}
                            style={{ opacity: Math.min(pullDistance / 60, 1), transform: `rotate(${pullDistance * 4}deg)` }}
                        />
                    </div>
                )}

            {/* Componente de historial de ventas reutilizable para Cajero y Admin */}
            {(() => {
                const salesHistoryComponent = (
                    <SalesHistory
                        sales={sales}
                        recentSales={effectiveRecentSales}
                        todaySales={todaySales}
                        bcvRate={bcvRate}
                        totalSalesCount={sales.filter(s => s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA').length}
                        isAdmin={!isCajero || canViewAllCajas}
                        canVoidDirect={can(PERMISSIONS.SALES_VOID)}
                        onVoidSale={canWithApproval(PERMISSIONS.SALES_VOID) ? handleVoidSale : null}
                        onShareWhatsApp={handleShareWhatsApp}
                        onDownloadPDF={handleDownloadPDF}
                        onOpenDeleteModal={() => setIsDeleteModalOpen(true)}
                        onRequestClientForTicket={(sale) => {
                            triggerHaptic && triggerHaptic();
                            setTicketPendingSale(sale);
                        }}
                        onRecycleSale={(sale) => {
                            triggerHaptic && triggerHaptic();
                            loadCart(sale.items);
                            if (onNavigate) onNavigate('ventas');
                        }}
                        onPrintTicket={handlePrintTicket}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        tasaCop={tasaCop}
                        daySales={isNubeManager ? allCajas.daySales : null}
                        daySalesStatus={isNubeManager ? { loading: allCajas.loading, loadedAt: allCajas.loadedAt, error: allCajas.error, refresh: allCajas.refresh } : null}
                        paymentMethodFilter={selectedPaymentFilter}
                        onClearPaymentMethodFilter={() => setSelectedPaymentFilter(null)}
                    />
                );

                return isCajero ? (
                    <div className="space-y-4 mb-8">
                        {/* Hero Card de Acción Rápida para el Cajero */}
                        <div className="p-4 sm:p-5 rounded-2xl border border-brand/20 dark:border-brand/30 bg-gradient-to-br from-brand/5 via-white to-brand/10 dark:from-surface-900 dark:via-surface-900 dark:to-surface-800 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5">
                                <div className="w-12 h-12 rounded-2xl bg-brand text-white flex items-center justify-center shadow-md shadow-brand/20 shrink-0">
                                    <ShoppingCart size={24} />
                                </div>
                                <div>
                                    <h2 className="text-base sm:text-lg font-bold text-slate-800 dark:text-white leading-snug">
                                        Caja Activa · {usuarioActivo?.nombre || 'Cajero'}
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Tasa oficial: <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">{formatRate(bcvRate)} Bs/$</span>
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                                <button
                                    onClick={() => { if (onNavigate) { triggerHaptic && triggerHaptic(); onNavigate('ventas'); } }}
                                    className="w-full sm:w-auto px-5 py-2.5 bg-[#01696f] hover:bg-[#00575d] dark:bg-[#1ce2ee] dark:hover:bg-[#0bc2cd] text-white dark:text-slate-950 font-extrabold text-sm rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-2"
                                >
                                    <ShoppingCart size={18} />
                                    <span>Ir a Caja / Vender</span>
                                </button>
                                {canRegisterExpenses && (
                                    <button
                                        type="button"
                                        onClick={() => { triggerHaptic && triggerHaptic(); setIsAddGastoOpen(true); }}
                                        className="w-full sm:w-auto px-4 py-2.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/50 font-extrabold text-sm rounded-xl shadow-xs transition-all active:scale-95 flex items-center justify-center gap-2"
                                    >
                                        <Wallet size={16} />
                                        <span>Registrar Gasto</span>
                                    </button>
                                )}
                                {(todayCashFlow.length > 0 || todaySales.length > 0) && (
                                    <button
                                        type="button"
                                        onClick={handleDailyClose}
                                        className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-extrabold text-sm rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-2"
                                    >
                                        <LockIcon size={18} />
                                        <span>Cerrar Caja</span>
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Resumen del Turno (Sin clase .reveal que causaba opacidad cero) */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="card !p-4 !rounded-2xl relative overflow-hidden bg-white dark:bg-surface-900 border border-slate-200/70 dark:border-slate-800 shadow-sm">
                                <div className="w-9 h-9 bg-brand-light dark:bg-surface-800/30 rounded-xl flex items-center justify-center mb-2">
                                    <ShoppingCart size={18} className="text-brand" />
                                </div>
                                <p className="text-3xl sm:text-4xl font-semibold text-surface-700 dark:text-surface-100 leading-none">{todaySales.length}</p>
                                <p className="text-[11px] font-medium text-surface-400 mt-1">{todaySales.length === 1 ? 'venta hoy' : 'ventas hoy'}</p>
                            </div>
                            <div className="card !p-4 !rounded-2xl relative overflow-hidden bg-white dark:bg-surface-900 border border-slate-200/70 dark:border-slate-800 shadow-sm">
                                <div className="w-9 h-9 bg-emerald-50 dark:bg-emerald-900/30 rounded-xl flex items-center justify-center mb-2">
                                    <Package size={18} className="text-emerald-500" />
                                </div>
                                <p className="text-3xl sm:text-4xl font-semibold text-surface-700 dark:text-surface-100 leading-none">{todayItemsSold}</p>
                                <p className="text-[11px] font-medium text-surface-400 mt-1">{todayItemsSold === 1 ? 'artículo vendido' : 'artículos vendidos'}</p>
                            </div>
                        </div>

                        {/* Historial de ventas del turno para reimprimir tickets */}
                        {salesHistoryComponent}
                    </div>
                ) : (
                    <div className="space-y-1">
                        {/* Zona 1 · Barra operativa compacta de caja */}
                        <DashboardCashControls
                            isAdmin={isAdmin}
                            canManageCash={canManageCash}
                            canRegisterExpenses={canRegisterExpenses}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            tasaCop={tasaCop}
                            todayCashFlow={todayCashFlow}
                            todayApertura={todayApertura}
                            todaySales={todaySales}
                            todayTotalUsd={todayTotalUsd}
                            todayTotalCop={todayTotalCop}
                            onDailyClose={handleDailyClose}
                            onOpenGasto={canRegisterExpenses ? () => setIsAddGastoOpen(true) : null}
                            onOpenAporte={canManageCash && todayApertura ? () => setIsAporteOpen(true) : null}
                            onDownloadWeeklyReport={isAdmin ? handleDownloadWeeklyReport : null}
                            isExportingWeekly={isExportingWeekly}
                            triggerHaptic={triggerHaptic}
                        />

                        {/* Zona 2 · Franja de 4 KPIs del día (Regla de los 5 Segundos) */}
                        <DashboardStats
                            isDemo={isDemo}
                            demoTimeLeft={demoTimeLeft}
                            deviceId={deviceId}
                            todayTotalUsd={view.todayTotalUsd}
                            todayTotalBs={view.todayTotalBs}
                            todayTotalCop={view.todayTotalCop}
                            todaySales={view.todaySales}
                            todayItemsSold={view.todayItemsSold}
                            todayExpenses={view.todayExpenses}
                            todayExpensesUsd={view.todayExpensesUsd}
                            todayGastosUsd={view.todayGastosUsd}
                            todayProfit={view.todayProfit}
                            todayProfitUsd={view.todayProfitUsd}
                            bcvRate={bcvRate}
                            triggerHaptic={triggerHaptic}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            tasaCop={tasaCop}
                            canViewProfit={canViewProfit}
                            canManageCash={canManageCash}
                            paymentBreakdown={paymentBreakdown}
                            fondoBreakdown={fondoBreakdown}
                            activeShiftOpening={activeShiftOpening}
                            todayDate={today}
                            yesterdayComparison={yesterdayComparison}
                        />

                        {/* Zona 3 · Centro operativo (2 columnas limpias) */}
                        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px] gap-4 xl:gap-5 items-start">
                            {/* Izquierda: Desglose de pagos + Actividad/Ventas de hoy */}
                            <div className="space-y-4 min-w-0">
                                <DashboardPaymentBreakdown
                                    paymentBreakdown={view.paymentBreakdown}
                                    fondoBreakdown={view.fondoBreakdown}
                                    receivables={view.todayReceivables}
                                    todayTotalBs={view.todayTotalBs}
                                    bcvRate={bcvRate}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    tasaCop={tasaCop}
                                    selectedMethodId={selectedPaymentFilter?.id || null}
                                    onSelectMethod={(next) => {
                                        triggerHaptic && triggerHaptic();
                                        setSelectedPaymentFilter(next);
                                    }}
                                />
                                {salesHistoryComponent}
                            </div>

                            {/* Derecha: Centro de alertas accionables + Multi-caja */}
                            <div className="min-w-0">
                                <DashboardActionAlerts
                                    outOfStockProducts={canViewStock ? outOfStockProducts : []}
                                    lowStockProducts={canViewStock ? lowStockProducts : []}
                                    totalDeudas={totalDeudas}
                                    supplierDueAlerts={supplierDueAlerts}
                                    showTopDeudas={showTopDeudas}
                                    setShowTopDeudas={setShowTopDeudas}
                                    bcvRate={bcvRate}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    tasaCop={tasaCop}
                                    onNavigate={onNavigate}
                                    onOpenSuppliers={() => {
                                        try { window.sessionStorage.setItem('gestion_target_tab', 'proveedores'); } catch { /* noop */ }
                                        onNavigate?.('clientes');
                                        window.dispatchEvent(new CustomEvent('gestion:open-tab', { detail: 'proveedores' }));
                                    }}
                                    triggerHaptic={triggerHaptic}
                                />

                                <DashboardTopTodayCard
                                    topProducts={effectiveTodayTopProducts}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    tasaCop={tasaCop}
                                    onViewAll={onNavigate ? () => onNavigate('reportes') : null}
                                    triggerHaptic={triggerHaptic}
                                />

                                {isNubeManager && allCajas.summary && (
                                    <DashboardPorCaja
                                        cajas={allCajas.summary.cajas}
                                        isSharedDrawer={Boolean(allCajas.summary.isSharedDrawer)}
                                        loading={allCajas.loading}
                                        loadedAt={allCajas.loadedAt}
                                        error={allCajas.error}
                                        onRefresh={allCajas.refresh}
                                        todayDate={today}
                                    />
                                )}
                            </div>
                        </div>

                        {/* Zona 4 · Divulgación progresiva: Análisis del negocio (colapsable) */}
                        <DashboardExecutiveSection
                            weekData={effectiveWeekData}
                            selectedChartDate={selectedChartDate}
                            onDayClick={(date) => {
                                triggerHaptic();
                                setSelectedChartDate(prev => prev === date ? null : date);
                            }}
                            inventoryMetrics={inventoryMetrics}
                            topProducts={effectiveTopProducts}
                            bcvRate={bcvRate}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            tasaCop={tasaCop}
                            onNavigate={onNavigate}
                            triggerHaptic={triggerHaptic}
                        />
                    </div>
                );
    })()}

            {/* Empty state */}
            {sales.length === 0 && (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-300 dark:text-slate-700 py-10 space-y-3">
                    <BarChart3 size={64} strokeWidth={1} />
                    <p className="text-sm font-medium">Sin datos aún</p>
                    <p className="text-xs text-slate-400">Las estadísticas aparecerán cuando hagas tu primera venta</p>
                </div>
            )}

            {/* Modals */}
            <TicketClientModal
                ticketPendingSale={ticketPendingSale}
                customers={customers}
                ticketClientName={ticketClientName}
                ticketClientPhone={ticketClientPhone}
                ticketClientDocument={ticketClientDocument}
                setTicketClientName={setTicketClientName}
                setTicketClientPhone={setTicketClientPhone}
                setTicketClientDocument={setTicketClientDocument}
                onClose={() => { setTicketPendingSale(null); setTicketClientName(''); setTicketClientPhone(''); setTicketClientDocument(''); }}
                onRegister={handleRegisterClientForTicket}
                onQuickWhatsApp={handleQuickWhatsAppTicket}
                onSelectExistingCustomer={handleSelectExistingCustomerForTicket}
            />

            <DeleteHistoryModal
                isOpen={isDeleteModalOpen}
                deleteConfirmText={deleteConfirmText}
                setDeleteConfirmText={setDeleteConfirmText}
                onClose={() => { setIsDeleteModalOpen(false); setDeleteConfirmText(''); }}
                onConfirm={async () => {
                    if (deleteConfirmText.trim().toUpperCase() === 'BORRAR') {
                        if (isNubeSyncActive()) {
                            showToast('Con la sincronización multi-caja activa, usa Ajustes → Reiniciar cuenta para borrar el historial en todas las cajas.', 'warning');
                            setIsDeleteModalOpen(false);
                            setDeleteConfirmText('');
                            return;
                        }
                        await storageService.setItem(SALES_KEY, []);
                        setIsDeleteModalOpen(false);
                        setDeleteConfirmText('');
                        window.location.reload();
                    }
                }}
            />

            <RecycleOfferModal
                recycleOffer={recycleOffer}
                onClose={() => setRecycleOffer(null)}
                onRecycle={() => {
                    loadCart(recycleOffer.items);
                    setRecycleOffer(null);
                    if (onNavigate) onNavigate('ventas');
                }}
            />

            {/* Modal Confirmación: Anular Venta */}
            <PermissionPinPrompt
                isOpen={!!pendingVoidAuthSale}
                onClose={() => setPendingVoidAuthSale(null)}
                requiredPermission={PERMISSIONS.SALES_VOID}
                actionLabel="anular venta"
                summary={pendingVoidAuthSale
                    ? `Anular venta ${formatSaleCode(pendingVoidAuthSale)} · $${Number(pendingVoidAuthSale.totalUsd || 0).toFixed(2)}`
                    : ''}
                keepCredential
                onAuthorized={({ authorizer, credential }) => {
                    const sale = pendingVoidAuthSale;
                    setPendingVoidAuthSale(null);
                    setVoidAuth(credential ? { credential, authorizer } : null);
                    showToast(`Autorizado por ${authorizer?.nombre || 'Encargado'}`, 'success');
                    if (sale) setVoidSaleTarget(sale);
                }}
            />

            <PermissionPinPrompt
                isOpen={Boolean(pendingDashboardAuth)}
                onClose={() => setPendingDashboardAuth(null)}
                requiredPermission={pendingDashboardAuth?.permission || PERMISSIONS.CASH_EXPENSES}
                actionLabel={pendingDashboardAuth?.actionLabel || 'esta acción'}
                summary={pendingDashboardAuth?.summary || ''}
                onAuthorized={({ authorizer }) => {
                    const action = pendingDashboardAuth;
                    setPendingDashboardAuth(null);
                    showToast(`Autorizado por ${authorizer?.nombre || 'Encargado'}`, 'success');
                    action?.onConfirm?.(authorizer);
                }}
            />

            <ConfirmModal
                isOpen={!!voidSaleTarget}
                onClose={() => { setVoidSaleTarget(null); if (voidAuth) dropVoidAuth(); }}
                onConfirm={confirmVoidSale}
                confirmDisabled={Boolean(voidAuth?.credential) && !voidReason.trim()}
                details={voidImpactLines}
                title={`Anular venta ${formatSaleCode(voidSaleTarget)}`}
                message={`Esta acción:\n• Marcará la venta como ANULADA\n• Devolverá la mercancía al inventario\n• Revertirá deudas o saldos a favor\n\nEsta acción no se puede deshacer.`}
                confirmText="Sí, anular"
                variant="danger"
            >
                <div className="-mt-2 mb-5">
                    {voidAuth?.authorizer && (
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 mb-2" data-testid="void-authorized-by">
                            Autoriza: {voidAuth.authorizer.nombre}
                        </p>
                    )}
                    <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1.5" htmlFor="void-reason">
                        Motivo{voidAuth?.credential ? ' (obligatorio)' : ' (opcional)'}
                    </label>
                    <input
                        id="void-reason"
                        data-testid="void-reason-input"
                        value={voidReason}
                        maxLength={300}
                        onChange={(e) => setVoidReason(e.target.value)}
                        placeholder="Ej.: se cobró dos veces, el cliente devolvió…"
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-700 focus:border-brand outline-none text-sm text-slate-800 dark:text-white"
                    />
                </div>
            </ConfirmModal>
            <CierreCajaWizard
                isOpen={isCashReconOpen}
                onClose={() => setIsCashReconOpen(false)}
                onConfirm={handleConfirmCashRecon}
                blindClose={!canManageCash}
                todaySales={todaySales}
                todayTotalUsd={todayTotalUsd}
                todayTotalBs={todayTotalBs}
                todayTotalCop={todayTotalCop}
                todayProfit={todayProfit}
                todayProfitUsd={todayProfitUsd}
                todayItemsSold={todayItemsSold}
                todayExpensesUsd={todayExpensesUsd}
                paymentBreakdown={paymentBreakdown}
                todayTopProducts={effectiveTodayTopProducts}
                bcvRate={bcvRate}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                tasaCop={tasaCop}
                todayCashFlow={todayCashFlow}
            />
            <CierreCajaSummaryModal
                isOpen={showCierreSummary}
                blindClose={!canManageCash}
                onClose={() => setShowCierreSummary(false)}
                summaryData={cierreSummaryData}
                onPrint={() => {
                    printThermalDailyClose(cierreSummaryData);
                }}
                onDownload={() => {
                    generateDailyClosePDF({ ...cierreSummaryData, action: 'download' });
                }}
                onShare={() => {
                    generateDailyClosePDF({ ...cierreSummaryData, action: 'share' });
                }}
            />
            <GastosInternosModal
                isOpen={isAddGastoOpen}
                onClose={() => setIsAddGastoOpen(false)}
                sales={sales}
                products={products}
                bcvRate={bcvRate}
                tasaCop={tasaCop}
                copEnabled={copEnabled}
                registrarGasto={(params) => {
                    if (!needsExpensesApproval) return registrarGasto(params);
                    return new Promise((resolve) => {
                        const desc = String(params?.description || 'Gasto de caja').trim();
                        const usd = Math.abs(Number(params?.amountUsd) || 0).toFixed(2);
                        setPendingDashboardAuth({
                            permission: PERMISSIONS.CASH_EXPENSES,
                            actionLabel: 'registrar gasto',
                            summary: `Gasto: «${desc}» · $${usd}`,
                            onConfirm: async (authorizer) => {
                                const ok = await registrarGasto({ ...params, approvedBy: authorizer || { nombre: 'Encargado' } });
                                resolve(ok);
                            },
                        });
                    });
                }}
                registrarAutoconsumo={(params) => {
                    if (!needsExpensesApproval) return registrarAutoconsumo(params);
                    return new Promise((resolve) => {
                        const desc = String(params?.description || 'Retiro de mercancía').trim();
                        const usd = Math.abs(Number(params?.totalUsd) || 0).toFixed(2);
                        setPendingDashboardAuth({
                            permission: PERMISSIONS.CASH_EXPENSES,
                            actionLabel: 'registrar retiro',
                            summary: `Retiro / Autoconsumo: «${desc}» · $${usd}`,
                            onConfirm: async (authorizer) => {
                                const ok = await registrarAutoconsumo({ ...params, approvedBy: authorizer || { nombre: 'Encargado' } });
                                resolve(ok);
                            },
                        });
                    });
                }}
                anularGasto={anularGasto}
                triggerHaptic={triggerHaptic}
            />
            <AporteCajaModal
                isOpen={isAporteOpen}
                onClose={() => setIsAporteOpen(false)}
                onConfirm={handleSaveAporteFromDashboard}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
            />
            <AjusteRapidoTasaModal
                isOpen={isRateModalOpen && canEditRate}
                onClose={() => setIsRateModalOpen(false)}
                triggerHaptic={triggerHaptic}
            />
            </div>
        </div>
    );
}
