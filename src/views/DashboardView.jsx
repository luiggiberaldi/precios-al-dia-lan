// v1.2.0: Rebrand al design system "Precios al Día" — shadow-tone-sm en cards, font-display en totales, text-accent para Bs (BCV-derived), reveal-on-scroll.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { processVoidSale } from '../utils/voidSaleProcessor';
import { useVoidImpact } from '../hooks/useVoidImpact';
import { storageService } from '../utils/storageService';
import { showToast } from '../components/Toast';
import { BarChart3, TrendingUp, Package, AlertTriangle, ShoppingCart, Settings, Wallet, LockIcon } from 'lucide-react';
import { formatBs, formatCop } from '../utils/calculatorUtils';
import DashboardStats from '../components/Dashboard/DashboardStats';
import DashboardPaymentBreakdown from '../components/Dashboard/DashboardPaymentBreakdown';
import DashboardCashControls from '../components/Dashboard/DashboardCashControls';
import SalesHistory from '../components/Dashboard/SalesHistory';
import SalesChart from '../components/Dashboard/SalesChart';
import ConfirmModal from '../components/ConfirmModal';
import CierreCajaWizard from '../components/Dashboard/CierreCajaWizard';
import CierreCajaSummaryModal from '../components/Dashboard/CierreCajaSummaryModal';
import { generateTicketPDF, printThermalTicket } from '../utils/ticketGenerator';
import { shareSaleWhatsApp } from '../utils/dashboardActions';
import { generateDailyClosePDF, printThermalDailyClose } from '../utils/dailyCloseGenerator';
import { useNotifications } from '../hooks/useNotifications';
import { useProductContext } from '../context/ProductContext';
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
import { closeSharedShiftRemote, hasSharedCashShiftBridge } from '../nube/sharedCashShiftBridge';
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
import { onlySalesHistory } from '../nube/allCajasSales';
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

export default function DashboardView({ rates, triggerHaptic, onNavigate, theme, toggleTheme, isActive, isDemo, demoTimeLeft }) {
    // Logo del negocio (Ajustes › Negocio) o, si no hay, el de fábrica claro/oscuro.
    const { logoSrc, isCustom: logoIsCustom } = useBrandLogo({ dark: theme === 'dark' });
    const { notifyCierrePendiente, requestPermission } = useNotifications();
    const { deviceId } = useSecurity();
    const requireLogin = useAuthStore(s => s.requireLogin);
    const usuarioActivo = useAuthStore(s => s.usuarioActivo);
    const { can, isCajero, isManager } = usePermissions();
    const isAdmin = isManager;
    const canManageCash = can(PERMISSIONS.CASH_MANAGE);
    const canRegisterExpenses = can(PERMISSIONS.CASH_EXPENSES);
    const canEditRate = can(PERMISSIONS.RATES_ADJUST);
    const canViewProfit = can(PERMISSIONS.REPORTS_PROFIT);
    const canViewAllCajas = can(PERMISSIONS.SALES_VIEW_ALL_CAJAS);
    const { log: auditLog } = useAudit();
    const { products, setProducts, isLoadingProducts, effectiveRate: bcvRate, copEnabled, copPrimary, tasaCop } = useProductContext();
    const { loadCart } = useCart();

    // Data loading
    const { sales, setSales, customers, setCustomers, isLoadingLocal, refreshData } = useDashboardData(isActive, requestPermission);
    const isLoading = isLoadingProducts || isLoadingLocal;

    // UI state
    const [showMonitor, setShowMonitor] = useState(false);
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

    // Metrics
    const {
        today, todaySales, todayCashFlow, todayApertura,
        todayTotalBs, todayTotalUsd, todayTotalCop, todayItemsSold,
        todayExpenses, todayExpensesUsd, todayGastos, todayGastosUsd, todayProfit,
        getRecentSales, weekData, outOfStockProducts, lowStockProducts,
        totalDeudas, topProducts, paymentBreakdown, fondoBreakdown, todayTopProducts, inventoryMetrics,
        todayReceivables,
    } = useDashboardMetrics(sales, customers, products, bcvRate);

    // Nube: el dueño y el administrador ven en el Inicio lo de hoy SUMADO de todas las cajas
    // (y «Por caja»). El cajero sigue viendo solo su turno. Cerrar caja y el efectivo esperado
    // de los controles siguen siendo de esta caja. Fuera de la nube no cambia nada.
    const nubeSyncActive = useNubeSyncActive();
    const isNubeManager = nubeSyncActive && canViewAllCajas;
    const allCajas = useAllCajasDashboard(isNubeManager, { localSales: sales, bcvRate, products, isActive });
    const cajasTotals = isNubeManager ? allCajas.summary?.totals ?? null : null;
    const effectiveWeekData = (isNubeManager && allCajas.weekData) ? allCajas.weekData : weekData;
    const effectiveTopProducts = (isNubeManager && allCajas.topProducts) ? allCajas.topProducts : topProducts;
    const effectiveTodayTopProducts = (isNubeManager && allCajas.todayTopProducts) ? allCajas.todayTopProducts : todayTopProducts;
    const view = cajasTotals || {
        todaySales, todayTotalUsd, todayTotalBs, todayTotalCop, todayItemsSold,
        todayExpenses, todayExpensesUsd, todayGastosUsd, todayProfit,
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
            record = buildAporteCajaRecord({ ...data, usuario: usuarioActivo });
        } catch (err) {
            showToast(err.message, 'error');
            return false;
        }

        try {
            await withLock('pos_write_lock', async () => {
                const existingSales = await storageService.getItem(SALES_KEY, []);
                const openShift = findOpenCashShift(existingSales);
                const stamped = openShift?.shiftId ? { ...record, shiftId: openShift.shiftId } : record;
                await storageService.setItem(SALES_KEY, [...existingSales, stamped]);
                setSales(prev => [stamped, ...prev]);
            });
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
            if (!readRbacConfig().allowQuickAuth) {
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
                console.warn('[DashboardView] No se pudo coordinar cierre compartido remoto; cerrando local:', err?.message || err);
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
        <div
            ref={setRootRef}
            className="flex-1 min-h-0 overflow-y-auto scroll-pane-stable flex flex-col bg-surface-50 dark:bg-surface-950 p-3 sm:p-5 lg:p-6 xl:p-8"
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

            {/* Encabezado compacto (estilo Farmacia): hora + tasa BCV | logo | Vender (F1) + conexión + usuario.
                La navegación (Vender, Inventario, Clientes…) vive en la barra lateral en PC y abajo en el teléfono. */}
            <DashboardSummary {...{
                isScrolled, logoSrc, logoIsCustom, triggerHaptic, setShowMonitor, bcvRate, onNavigate,
                requireLogin, usuarioActivo, logout: () => useAuthStore.getState().logout(), timeString, formattedDate, copEnabled, tasaCop
            }} />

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
                        onVoidSale={handleVoidSale}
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
                                        Tasa oficial: <span className="font-semibold text-slate-700 dark:text-slate-200">{formatBs(bcvRate)} Bs/$</span>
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
                                <p className="font-outfit text-3xl sm:text-4xl font-semibold text-surface-700 dark:text-surface-100 leading-none">{todaySales.length}</p>
                                <p className="text-[11px] font-medium text-surface-400 mt-1">{todaySales.length === 1 ? 'venta hoy' : 'ventas hoy'}</p>
                            </div>
                            <div className="card !p-4 !rounded-2xl relative overflow-hidden bg-white dark:bg-surface-900 border border-slate-200/70 dark:border-slate-800 shadow-sm">
                                <div className="w-9 h-9 bg-emerald-50 dark:bg-emerald-900/30 rounded-xl flex items-center justify-center mb-2">
                                    <Package size={18} className="text-emerald-500" />
                                </div>
                                <p className="font-outfit text-3xl sm:text-4xl font-semibold text-surface-700 dark:text-surface-100 leading-none">{todayItemsSold}</p>
                                <p className="text-[11px] font-medium text-surface-400 mt-1">{todayItemsSold === 1 ? 'artículo vendido' : 'artículos vendidos'}</p>
                            </div>
                        </div>

                        {/* Historial de ventas del turno para reimprimir tickets */}
                        {salesHistoryComponent}
                    </div>
                ) : (
                    <div className={`${(outOfStockProducts.length > 0 || lowStockProducts.length > 0 || topProducts.length > 0 || (inventoryMetrics && inventoryMetrics.totalRetailUsd > 0)) ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-6 xl:items-start' : ''}`}>

                {/* LEFT: Resumen financiero + controles de caja + actividad */}
                <div>
                {/* Stats Cards */}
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
                    bcvRate={bcvRate}
                    totalDeudas={totalDeudas}
                    showTopDeudas={showTopDeudas}
                    setShowTopDeudas={setShowTopDeudas}
                    triggerHaptic={triggerHaptic}
                    copEnabled={copEnabled}
                    tasaCop={tasaCop}
                    canViewProfit={canViewProfit}
                />

                <DashboardCashControls
                    isAdmin={isAdmin}
                    canManageCash={canManageCash}
                    canRegisterExpenses={canRegisterExpenses}
                    canEditRate={canEditRate}
                    paymentBreakdown={paymentBreakdown}
                    fondoBreakdown={fondoBreakdown}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    tasaCop={tasaCop}
                    bcvRate={bcvRate}
                    todayCashFlow={todayCashFlow}
                    todayApertura={todayApertura}
                    todaySales={todaySales}
                    todayTotalUsd={todayTotalUsd}
                    todayTotalCop={todayTotalCop}
                    onDailyClose={handleDailyClose}
                    onOpenGasto={canRegisterExpenses ? () => setIsAddGastoOpen(true) : null}
                    onOpenAporte={canManageCash && todayApertura ? () => setIsAporteOpen(true) : null}
                    onTasaClick={() => setShowMonitor(true)}
                    triggerHaptic={triggerHaptic}
                />

                {isNubeManager && allCajas.summary && (
                    <DashboardPorCaja
                        cajas={allCajas.summary.cajas}
                        loading={allCajas.loading}
                        loadedAt={allCajas.loadedAt}
                        error={allCajas.error}
                        onRefresh={allCajas.refresh}
                    />
                )}

                {/* Resumen operativo en dos columnas cuando hay ancho suficiente. */}
                <div className={`grid grid-cols-1 ${(outOfStockProducts.length > 0 || lowStockProducts.length > 0 || topProducts.length > 0 || (inventoryMetrics && inventoryMetrics.totalRetailUsd > 0)) ? 'md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2' : 'md:grid-cols-2'} gap-4 mb-5 items-start`}>
                    <DashboardPaymentBreakdown
                        paymentBreakdown={view.paymentBreakdown}
                        fondoBreakdown={view.fondoBreakdown}
                        receivables={view.todayReceivables}
                        todayTotalBs={view.todayTotalBs}
                        bcvRate={bcvRate}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        tasaCop={tasaCop}
                    />
                    <div className={Object.keys(view.paymentBreakdown || {}).length === 0 ? 'col-span-full' : ''}>
                    <SalesChart
                        weekData={effectiveWeekData}
                        selectedDate={selectedChartDate}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        tasaCop={tasaCop}
                        bcvRate={bcvRate}
                        onDayClick={(date) => {
                            triggerHaptic();
                            setSelectedChartDate(prev => prev === date ? null : date);
                            setTimeout(() => {
                                window.scrollBy({ top: 150, behavior: 'smooth' });
                            }, 50);
                        }}
                    />
                    </div>
                </div>

                {/* Historial de ventas — integrado en la columna izquierda para eliminar espacios vacíos */}
                {salesHistoryComponent}

                </div>{/* end LEFT column */}

            {/* RIGHT: Inventory Valuation + Out of stock + Low stock + Top products */}
            <div>
            {/* Valoración del Inventario — Tarjeta Ejecutiva */}
            {inventoryMetrics && inventoryMetrics.totalRetailUsd > 0 && (
                <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-emerald-200 dark:border-emerald-800/30 shadow-tone-sm mb-5 relative overflow-hidden">
                    <div className="absolute -right-4 -top-4 w-16 h-16 bg-emerald-50 dark:bg-emerald-900/10 rounded-full blur-2xl"></div>
                    <div className="flex items-center justify-between mb-2 relative z-10">
                        <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black">
                                $
                            </div>
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase">Capital en Inventario</h3>
                                <p className="text-[10px] text-slate-400">Valoración total a PVP</p>
                            </div>
                        </div>
                        <span className="text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full">
                            {inventoryMetrics.marginPct.toFixed(1)}% Margen
                        </span>
                    </div>

                    <div className="mt-3 relative z-10">
                        <p className="text-2xl font-outfit font-black text-slate-800 dark:text-white">
                            ${inventoryMetrics.totalRetailUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        {copEnabled && tasaCop > 0 ? (
                            <p className="text-[10px] text-slate-400 mt-0.5">
                                {formatCop(inventoryMetrics.totalRetailUsd * tasaCop)} COP · {formatBs(inventoryMetrics.totalRetailUsd * bcvRate)} Bs
                            </p>
                        ) : (
                            <p className="text-[10px] text-slate-400 mt-0.5">{formatBs(inventoryMetrics.totalRetailUsd * bcvRate)} Bs</p>
                        )}

                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-2 text-[10px]">
                            <div>
                                <span className="text-slate-400 font-medium block">Costo Inversión:</span>
                                <span className="font-bold text-slate-600 dark:text-slate-300">
                                    ${inventoryMetrics.totalCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div>
                                <span className="text-emerald-500 font-medium block">Ganancia Proyectada:</span>
                                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                    +${inventoryMetrics.totalProfitUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Sin Stock — Tarjeta Roja */}
            {outOfStockProducts.length > 0 && (
                <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-red-200 dark:border-red-800/30 shadow-tone-sm mb-5">
                    <h3 className="text-xs font-bold text-red-500 uppercase mb-3 flex items-center gap-1">
                        <AlertTriangle size={12} className="text-red-500" /> Sin Stock ({outOfStockProducts.length})
                    </h3>
                    <div className="space-y-2">
                        {outOfStockProducts.map(p => (
                            <div key={p.id} className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                                    <SmartImage
                                        src={p.image}
                                        product={p}
                                        alt={p.name}
                                        className="w-full h-full object-contain"
                                        fallbackIcon={<Package size={14} className="text-slate-400" />}
                                    />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                                </div>
                                <span className="text-xs font-black px-2 py-0.5 rounded-full bg-red-100 text-red-600 dark:bg-red-900/20 dark:text-red-400">
                                    {p.stock ?? 0} {p.unit === 'kg' ? 'kg' : p.unit === 'litro' ? 'lt' : 'ud'}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Bajo Stock — Tarjeta Ámbar */}
            {lowStockProducts.length > 0 && (
                <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-amber-200 dark:border-amber-800/30 shadow-tone-sm mb-5">
                    <h3 className="text-xs font-bold text-amber-500 uppercase mb-3 flex items-center gap-1">
                        <AlertTriangle size={12} className="text-amber-500" /> Bajo Stock ({lowStockProducts.length})
                    </h3>
                    <div className="space-y-2">
                        {lowStockProducts.map(p => (
                            <div key={p.id} className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                                    <SmartImage
                                        src={p.image}
                                        product={p}
                                        alt={p.name}
                                        className="w-full h-full object-contain"
                                        fallbackIcon={<Package size={14} className="text-slate-400" />}
                                    />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                                </div>
                                <span className="text-xs font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400">
                                    {p.stock ?? 0} {p.unit === 'kg' ? 'kg' : p.unit === 'litro' ? 'lt' : 'ud'}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Top Productos — v1.2.0: reveal + shadow-tone-sm, text-accent para Bs (BCV-derived) */}
            {effectiveTopProducts.length > 0 && (
                <div className="bg-surface dark:bg-surface-100 rounded-2xl p-4 border border-surface-200 dark:border-surface-700 shadow-tone-sm mb-5">
                    <h3 className="text-xs font-bold text-slate-400 uppercase mb-3 flex items-center gap-1">
                        <TrendingUp size={12} /> Más Vendidos
                    </h3>
                    <div className="space-y-2">
                        {effectiveTopProducts.map((p, i) => (
                            <div key={p.name} className="flex items-center gap-3">
                                <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black ${i === 0 ? 'bg-amber-100 text-amber-600' : i === 1 ? 'bg-slate-200 text-slate-500' : 'bg-orange-50 text-orange-400'
                                    }`}>{i + 1}</span>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                                </div>
                                <div className="text-right">
                                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">{p.qty} vendidos</p>
                                    <p className={`text-[10px] ${copEnabled && copPrimary ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                                        {copEnabled && copPrimary && tasaCop > 0
                                            ? `${formatCop(p.revenue * tasaCop)} COP`
                                            : `$${p.revenue.toFixed(2)}`}
                                    </p>
                                    {/* v1.2.0: Bs (BCV-derived) destacado con text-accent-600 */}
                                    {copEnabled && tasaCop > 0
                                        ? <p className="text-[10px] text-accent-600 dark:text-accent-400">
                                            {copPrimary
                                                ? `$${p.revenue.toFixed(2)} · ${formatBs(p.revenue * bcvRate)} Bs`
                                                : `${formatCop(p.revenue * tasaCop)} COP · ${formatBs(p.revenue * bcvRate)} Bs`}
                                           </p>
                                        : <p className="text-[10px] text-accent-600 dark:text-accent-400">{formatBs(p.revenue * bcvRate)} Bs</p>
                                    }
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            </div>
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
                ticketClientName={ticketClientName}
                ticketClientPhone={ticketClientPhone}
                ticketClientDocument={ticketClientDocument}
                setTicketClientName={setTicketClientName}
                setTicketClientPhone={setTicketClientPhone}
                setTicketClientDocument={setTicketClientDocument}
                onClose={() => { setTicketPendingSale(null); setTicketClientName(''); setTicketClientPhone(''); setTicketClientDocument(''); }}
                onRegister={handleRegisterClientForTicket}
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
                keepCredential
                onAuthorized={({ authorizer, credential }) => {
                    const sale = pendingVoidAuthSale;
                    setPendingVoidAuthSale(null);
                    setVoidAuth(credential ? { credential, authorizer } : null);
                    showToast(`Autorizado por ${authorizer?.nombre || 'Encargado'}`, 'success');
                    if (sale) setVoidSaleTarget(sale);
                }}
            />

            <ConfirmModal
                isOpen={!!voidSaleTarget}
                onClose={() => { setVoidSaleTarget(null); if (voidAuth) dropVoidAuth(); }}
                onConfirm={confirmVoidSale}
                confirmDisabled={Boolean(voidAuth?.credential) && !voidReason.trim()}
                details={voidImpactLines}
                title={`Anular venta #${voidSaleTarget?.id?.substring(0, 6).toUpperCase() || ''}`}
                message={`Esta acción:\n• Marcará la venta como ANULADA\n• Devolverá el stock a la bodega\n• Revertirá deudas o saldos a favor\n\nEsta acción no se puede deshacer.`}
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
                registrarGasto={registrarGasto}
                registrarAutoconsumo={registrarAutoconsumo}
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
            {showMonitor && (
                <div className="fixed inset-0 z-[150] bg-[#080E1C] flex flex-col">
                    <MonitorView
                        rates={rates}
                        loading={false}
                        isOffline={!isOnline}
                        onRefresh={() => refreshData()}
                        toggleTheme={toggleTheme}
                        theme={theme}
                        addLog={console.log}
                        triggerHaptic={triggerHaptic}
                        onClose={() => setShowMonitor(false)}
                    />
                </div>
            )}
        </div>
    );
}
