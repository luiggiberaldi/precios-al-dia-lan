import React, { useState, useMemo, useDeferredValue } from 'react';
import { Clock, Send, Ban, ChevronDown, ChevronUp, Shuffle, RotateCcw, Receipt, Printer, LockIcon, CornerDownLeft, Smartphone, DollarSign, HandCoins, Wallet, Search, X, Layers, ShoppingBag, Store, RefreshCw, Banknote, FileText } from 'lucide-react';
import { formatBs, formatCop } from '../../utils/calculatorUtils';
import { getPaymentLabel, getPaymentMethod, PAYMENT_ICONS, toTitleCase, getPaymentIcon } from '../../config/paymentMethods';
import EmptyState from '../EmptyState';
import CustomSelect from '../CustomSelect';
import { printerSerial } from '../../services/PrinterSerial';
import { showToast } from '../Toast';
import CasheaIcon from '../CasheaIcon';
import { filterHistoryByKind } from '../../utils/receivablesReport';
import { formatSaleItemQuantity } from '../../utils/granel';
import { usePagination } from '../../hooks/usePagination';
import PaginationBar from '../PaginationBar';
import { normalizeSearchText } from '../../utils/searchMatch';
import { searchSalesHistory } from '../../utils/salesHistorySearch';
import { sumR, round2, mulR } from '../../utils/dinero';
import { isNubeSyncActive, useNubeSyncActive } from '../../nube/localWriteHook';
import { useAllCajasSales } from '../../nube/useAllCajasSales';
import { onlySalesHistory } from '../../nube/allCajasSales';
import { saleSellerName, saleNubeNumber, formatSaleDateTime } from '../../utils/saleHistoryInfo';

function isCasheaSale(sale) {
    if (!sale) return false;
    return sale.tipo === 'VENTA_CASHEA'
        || (sale.casheaUsd > 0)
        || (Array.isArray(sale.payments) && sale.payments.some((p) => (
            p.isCashea
            || (p.methodId && p.methodId.toLowerCase().includes('cashea'))
            || (p.methodLabel && p.methodLabel.toLowerCase().includes('cashea'))
        )));
}

function getSaleCajaLabel(sale) {
    if (!sale) return '';
    if (sale._cajaName) return String(sale._cajaName);
    if (sale._caja) return `Caja ${sale._caja}`;
    return '';
}

export default function SalesHistory({
    sales = [],
    recentSales = [],
    todaySales = [],
    bcvRate,
    totalSalesCount,
    onVoidSale,
    onShareWhatsApp,
    onDownloadPDF,
    onRequestClientForTicket,
    onRecycleSale,
    onPrintTicket,
    isAdmin,
    canVoidDirect = null,
    copEnabled,
    copPrimary,
    tasaCop,
    // Nube (dueño / administrador): ventas de HOY de todas las cajas, ya juntadas por el Inicio.
    daySales = null,
    daySalesStatus = null,
    // Filtro opcional desde Medios de Pago (clic en un método para ver sus ventas).
    paymentMethodFilter = null,
    onClearPaymentMethodFilter = null,
}) {
    const [expandedSaleId, setExpandedSaleId] = useState(null);
    const [printingId, setPrintingId] = useState(null);
    const [historyTabState, setHistoryTabState] = useState(null); // null (auto: 'dia' en multi-caja, si no 'turno') | 'turno' | 'dia' | 'general' | 'cajas'
    // Nube: cuando el Inicio ya entrega daySales + recentSales consolidados de todas las cajas,
    // la 4ta pestaña «Todas las cajas» es redundante y se oculta para dejar 3 pestañas limpias.
    const nubeSyncActive = useNubeSyncActive();
    // Solo admin puede ver ventas generales; si el rol cambia, cae a 'turno' sin depender del estado.
    const showDaySales = Boolean(isAdmin) && Array.isArray(daySales);
    const showAllCajas = Boolean(isAdmin) && nubeSyncActive && !showDaySales;
    // Ventas del turno (caja abierta actual, sin gastos internos ni ajustes)
    const shiftSales = useMemo(() => {
        const base = (todaySales && todaySales.length > 0) ? todaySales : (recentSales || []);
        return onlySalesHistory(base).filter(s => !s.cajaCerrada);
    }, [todaySales, recentSales]);

    const cleanDaySales = useMemo(() => (showDaySales ? onlySalesHistory(daySales) : []), [showDaySales, daySales]);
    const daySalesCount = useMemo(() => (showDaySales ? filterHistoryByKind(cleanDaySales, 'ventas').length : 0), [showDaySales, cleanDaySales]);
    const defaultAutoTab = showDaySales && (daySalesCount > 0 || shiftSales.length === 0) ? 'dia' : 'turno';
    const resolvedTab = historyTabState ?? defaultAutoTab;
    const historyTab = !isAdmin ? 'turno'
        : (resolvedTab === 'cajas' && !showAllCajas ? 'general'
            : resolvedTab === 'dia' && !showDaySales ? 'turno' : resolvedTab);
    const isAllCajas = historyTab === 'cajas';
    const isDaySales = historyTab === 'dia';
    const cajas = useAllCajasSales(isAllCajas);
    // Sin ajustes de inventario, aperturas/cierres ni gastos internos: no son ventas.
    const cajasSales = useMemo(() => onlySalesHistory(cajas.sales), [cajas.sales]);
    const setHistoryTab = (nextTab) => {
        setHistoryTabState(nextTab);
        setCajaFilter('todas');
    };
    const [searchTerm, setSearchTerm] = useState('');
    const deferredSearchTerm = useDeferredValue(searchTerm);
    const [statusFilter, setStatusFilter] = useState('todas'); // 'todas' | 'fiadas' | 'cashea' | 'anuladas'
    const [cajaFilter, setCajaFilter] = useState('todas');

    // Ventas generales (historial acumulado, sin gastos internos ni ajustes)
    const allSales = useMemo(() => {
        return onlySalesHistory(recentSales || []);
    }, [recentSales]);

    // FIA-REPORT-001 (H3): las cobranzas (COBRO_DEUDA / COBRO_CASHEA) no son ventas.
    // Antes se mezclaban con las transacciones de venta en esta lista; ahora se
    // separan por tipo y el default las excluye.
    const [kindFilter, setKindFilter] = useState('ventas'); // 'ventas' | 'cobranzas' | 'todo'

    const tabSales = historyTab === 'turno' ? shiftSales : isAllCajas ? cajasSales : isDaySales ? cleanDaySales : allSales;

    const collectionCount = useMemo(() => filterHistoryByKind(tabSales, 'cobranzas').length, [tabSales]);

    const currentBaseSales = useMemo(() => {
        const byKind = filterHistoryByKind(tabSales, kindFilter);
        if (!paymentMethodFilter?.id) return byKind;
        const targetId = normalizeSearchText(paymentMethodFilter.id);
        const targetLabel = normalizeSearchText(paymentMethodFilter.label || '');
        return byKind.filter((sale) => {
            if (Array.isArray(sale.payments) && sale.payments.length > 0) {
                return sale.payments.some((p) => {
                    const pid = normalizeSearchText(p.methodId || '');
                    const plabel = normalizeSearchText(p.methodLabel || '');
                    return pid === targetId || (targetLabel && plabel === targetLabel) || pid.includes(targetId);
                });
            }
            const legacy = normalizeSearchText(sale.paymentMethod || '');
            return legacy === targetId || (targetLabel && legacy.includes(targetLabel));
        });
    }, [tabSales, kindFilter, paymentMethodFilter]);

    const quickFilterCounts = useMemo(() => {
        let fiadas = 0;
        let cashea = 0;
        let anuladas = 0;
        const cajasSet = new Set();
        for (const s of currentBaseSales) {
            if (s.tipo === 'VENTA_FIADA') fiadas += 1;
            if (isCasheaSale(s)) cashea += 1;
            if (s.status === 'ANULADA') anuladas += 1;
            const label = getSaleCajaLabel(s);
            if (label) cajasSet.add(label);
        }
        return {
            fiadas,
            cashea,
            anuladas,
            cajas: [...cajasSet].sort((a, b) => a.localeCompare(b, 'es')),
        };
    }, [currentBaseSales]);

    const effectiveCajaFilter = quickFilterCounts.cajas.includes(cajaFilter) ? cajaFilter : 'todas';

    const statusAndCajaSales = useMemo(() => {
        return currentBaseSales.filter((s) => {
            if (statusFilter === 'fiadas' && s.tipo !== 'VENTA_FIADA') return false;
            if (statusFilter === 'cashea' && !isCasheaSale(s)) return false;
            if (statusFilter === 'anuladas' && s.status !== 'ANULADA') return false;
            if (effectiveCajaFilter !== 'todas' && getSaleCajaLabel(s) !== effectiveCajaFilter) return false;
            return true;
        });
    }, [currentBaseSales, statusFilter, effectiveCajaFilter]);

    // Motor de búsqueda inteligente unificado (correlativo, cliente, producto, pago, monto, vendedor y caja)
    const filteredSales = useMemo(() => {
        return searchSalesHistory(statusAndCajaSales, deferredSearchTerm);
    }, [statusAndCajaSales, deferredSearchTerm]);

    const hasActiveFilters = Boolean(searchTerm.trim())
        || statusFilter !== 'todas'
        || effectiveCajaFilter !== 'todas'
        || Boolean(paymentMethodFilter?.id);

    const filteredTotals = useMemo(() => {
        if (!hasActiveFilters || filteredSales.length === 0) {
            return { usd: 0, bs: 0, validCount: 0, voidedCount: 0 };
        }
        const includeVoided = statusFilter === 'anuladas';
        let validCount = 0;
        let voidedCount = 0;
        const usdList = [];
        const bsList = [];
        for (const s of filteredSales) {
            const isVoid = s.status === 'ANULADA';
            if (isVoid) voidedCount += 1;
            else validCount += 1;
            if (!includeVoided && isVoid) continue;
            const u = Number(s.totalUsd) || 0;
            const b = Number(s.totalBs) || mulR(u, Number(s.rate) || Number(bcvRate) || 0);
            usdList.push(u);
            bsList.push(b);
        }
        return {
            usd: round2(sumR(usdList)),
            bs: round2(sumR(bsList)),
            validCount,
            voidedCount,
        };
    }, [hasActiveFilters, filteredSales, statusFilter, bcvRate]);

    const clearAllFilters = () => {
        setSearchTerm('');
        setStatusFilter('todas');
        setCajaFilter('todas');
        if (onClearPaymentMethodFilter) onClearPaymentMethodFilter();
    };

    const {
        currentPage,
        totalPages,
        paginatedItems: paginatedSales,
        goNext,
        goPrev,
        hasNext,
        hasPrev,
        startIndex,
        endIndex,
        totalItems,
    } = usePagination(filteredSales, 10);

    const handleThermalPrint = async (e, sale) => {
        e.stopPropagation();
        if (!printerSerial.isSupported()) {
            showToast('Tu navegador no soporta impresoras seriales. Usa Chrome o Edge.', 'error');
            return;
        }
        try {
            if (!printerSerial.isConnected()) {
                const connected = await printerSerial.connect();
                if (!connected) return;
            }
            setPrintingId(sale.id);
            await printerSerial.printTicket(sale, bcvRate);
            showToast('Ticket impreso correctamente', 'success');
        } catch (err) {
            showToast('Error al imprimir: ' + (err.message || 'desconocido'), 'error');
        } finally {
            setPrintingId(null);
        }
    };

    return (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 shadow-sm mb-20 lg:mb-4">
            {/* Encabezado con Título */}
            <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-slate-400 uppercase flex items-center gap-1.5 tracking-wider">
                    <Clock size={14} className="text-slate-400" /> Historial de Ventas
                </h3>
            </div>

            {/* Pestañas limpias: Mi turno · Hoy · Histórico */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl mb-3 overflow-x-auto scrollbar-hide">
                <button
                    onClick={() => { setHistoryTab('turno'); }}
                    className={`flex-1 shrink-0 whitespace-nowrap min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-extrabold transition-all ${
                        historyTab === 'turno'
                            ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                >
                    <ShoppingBag size={14} />
                    <span>Mi turno</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        historyTab === 'turno'
                            ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                        {shiftSales.length}
                    </span>
                </button>

                {showDaySales && (
                <button
                    data-testid="history-tab-dia"
                    onClick={() => { setHistoryTab('dia'); }}
                    className={`flex-1 shrink-0 whitespace-nowrap min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-extrabold transition-all ${
                        historyTab === 'dia'
                            ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                >
                    <Store size={14} />
                    <span>Hoy</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        historyTab === 'dia'
                            ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                        {daySalesCount}
                    </span>
                </button>
                )}

                {isAdmin && (
                <button
                    onClick={() => { setHistoryTab('general'); }}
                    className={`flex-1 shrink-0 whitespace-nowrap min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-extrabold transition-all ${
                        historyTab === 'general'
                            ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                >
                    <Layers size={14} />
                    <span>Histórico</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        historyTab === 'general'
                            ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                        {allSales.length}
                    </span>
                </button>
                )}

                {showAllCajas && (
                <button
                    data-testid="history-tab-cajas"
                    onClick={() => { setHistoryTab('cajas'); }}
                    className={`flex-1 shrink-0 whitespace-nowrap min-h-[44px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-extrabold transition-all ${
                        historyTab === 'cajas'
                            ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                >
                    <Store size={14} />
                    <span>Todas las cajas</span>
                </button>
                )}
            </div>

            {paymentMethodFilter?.id && (
                <div
                    data-testid="sales-history-payment-filter"
                    className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-xl bg-brand/10 dark:bg-brand/20 border border-brand/25 text-xs"
                >
                    <span className="font-bold text-brand-dark dark:text-brand truncate">
                        Filtrado por método: {paymentMethodFilter.label || paymentMethodFilter.id} ({filteredSales.length})
                    </span>
                    {onClearPaymentMethodFilter && (
                        <button
                            type="button"
                            onClick={onClearPaymentMethodFilter}
                            aria-label="Quitar filtro de método de pago"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 hover:text-rose-600 font-bold transition-colors shrink-0"
                        >
                            <X size={12} /> Quitar
                        </button>
                    )}
                </div>
            )}

            {isDaySales && (
                <div data-testid="history-dia-status" className="flex items-center justify-between gap-2 mb-3 px-1 text-xs text-slate-600 dark:text-slate-400">
                    <span>
                        {daySalesStatus?.loading && !daySalesStatus?.loadedAt && (!daySales || daySales.length === 0)
                            ? 'Leyendo las ventas de todas las cajas…'
                            : daySalesStatus?.error
                                ? `No se pudo leer las otras cajas: ${daySalesStatus.error}`
                                : 'Ventas del día calendario de hoy (todas las cajas) · las de otras cajas son solo lectura'}
                    </span>
                    {daySalesStatus?.refresh && (
                        <button
                            onClick={daySalesStatus.refresh}
                            disabled={daySalesStatus.loading}
                            className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg text-brand font-bold hover:bg-brand/10 transition-colors disabled:opacity-50 shrink-0"
                        >
                            <RefreshCw size={12} className={daySalesStatus.loading ? 'animate-spin' : ''} /> Actualizar
                        </button>
                    )}
                </div>
            )}

            {isAllCajas && (
                <div data-testid="history-cajas-status" className="flex items-center justify-between gap-2 mb-3 px-1 text-[11px] text-slate-500">
                    <span>
                        {cajas.loading && !cajas.loadedAt && cajasSales.length === 0
                            ? 'Leyendo las ventas de todas las cajas…'
                            : cajas.error
                                ? `No se pudo leer el historial: ${cajas.error}`
                                : `${cajasSales.length} registros de todas las cajas · solo lectura`}
                    </span>
                    <button
                        onClick={cajas.refresh}
                        disabled={cajas.loading}
                        className="flex items-center gap-1 text-brand font-bold hover:underline disabled:opacity-50"
                    >
                        <RefreshCw size={12} className={cajas.loading ? 'animate-spin' : ''} /> Actualizar
                    </button>
                </div>
            )}

            {(collectionCount > 0 || kindFilter !== 'ventas') && (
                <div className="flex items-center gap-1.5 mb-3 flex-wrap">
                    {[
                        { id: 'ventas', label: 'Ventas' },
                        { id: 'cobranzas', label: `Cobranzas${collectionCount > 0 ? ` (${collectionCount})` : ''}` },
                        { id: 'todo', label: 'Todo' },
                    ].map(option => (
                        <button
                            key={option.id}
                            type="button"
                            onClick={() => setKindFilter(option.id)}
                            className={`px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold transition-all ${
                                kindFilter === option.id
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
            )}

            {/* Barra de Búsqueda Inteligente */}
            <div className="relative mb-3">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar ticket, cliente o producto..."
                    className="w-full pl-9 pr-11 py-2.5 min-h-[44px] bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/30 dark:focus:ring-brand/20 transition-all"
                />
                {searchTerm && (
                    <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        aria-label="Limpiar búsqueda"
                        className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        title="Limpiar búsqueda"
                    >
                        <X size={16} />
                    </button>
                )}
            </div>

            {/* Chips rápidos de 1 toque + filtro por caja */}
            {(quickFilterCounts.fiadas > 0 || quickFilterCounts.cashea > 0 || quickFilterCounts.anuladas > 0 || statusFilter !== 'todas' || quickFilterCounts.cajas.length > 1) && (
                <div data-testid="sales-history-quick-filters" className="flex items-center gap-1.5 mb-3 flex-wrap">
                    {(quickFilterCounts.fiadas > 0 || quickFilterCounts.cashea > 0 || quickFilterCounts.anuladas > 0 || statusFilter !== 'todas') && (
                        <>
                            {[
                                { id: 'todas', label: 'Todas', count: null, activeCls: 'bg-brand text-white dark:bg-[#1ce2ee] dark:text-slate-950' },
                                ...(quickFilterCounts.fiadas > 0 || statusFilter === 'fiadas'
                                    ? [{ id: 'fiadas', label: 'Fiadas', count: quickFilterCounts.fiadas, activeCls: 'bg-amber-500 text-white' }]
                                    : []),
                                ...(quickFilterCounts.cashea > 0 || statusFilter === 'cashea'
                                    ? [{ id: 'cashea', label: 'Cashea', count: quickFilterCounts.cashea, activeCls: 'bg-purple-600 text-white' }]
                                    : []),
                                ...(quickFilterCounts.anuladas > 0 || statusFilter === 'anuladas'
                                    ? [{ id: 'anuladas', label: 'Anuladas', count: quickFilterCounts.anuladas, activeCls: 'bg-rose-600 text-white' }]
                                    : []),
                            ].map((chip) => (
                                <button
                                    key={chip.id}
                                    type="button"
                                    data-testid={`history-chip-${chip.id}`}
                                    onClick={() => setStatusFilter(chip.id)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold transition-all ${
                                        statusFilter === chip.id
                                            ? `${chip.activeCls} shadow-sm`
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                                    }`}
                                >
                                    <span>{chip.label}</span>
                                    {chip.count != null && (
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                                            statusFilter === chip.id
                                                ? 'bg-white/20 text-current'
                                                : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}>
                                            {chip.count}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </>
                    )}

                    {quickFilterCounts.cajas.length > 1 && (
                        <CustomSelect
                            testId="history-caja-select"
                            ariaLabel="Filtrar por caja"
                            value={effectiveCajaFilter}
                            onChange={setCajaFilter}
                            icon={<Store size={13} className="text-slate-400" />}
                            className="min-w-[155px] ml-auto"
                            buttonClassName="!py-2 !px-3 !min-h-[44px] !rounded-xl !text-xs !bg-slate-100 dark:!bg-slate-800 border !border-slate-200/70 dark:!border-slate-700/70"
                            options={[
                                { value: 'todas', label: 'Todas las cajas' },
                                ...quickFilterCounts.cajas.map((c) => ({ value: c, label: c })),
                            ]}
                        />
                    )}
                </div>
            )}

            {/* Resumen con total de resultados cuando hay búsqueda o filtro activo */}
            {hasActiveFilters && (
                <div data-testid="sales-history-filtered-summary" className="flex flex-wrap items-center justify-between gap-2 mb-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                            {filteredSales.length === 1 ? '1 resultado' : `${filteredSales.length} resultados`}
                        </span>
                        {filteredSales.length > 0 && (
                            <>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="font-black text-brand dark:text-[#1ce2ee] tabular-nums">
                                    {copEnabled && copPrimary && tasaCop > 0
                                        ? `${formatCop(mulR(filteredTotals.usd, tasaCop))} COP`
                                        : `$${filteredTotals.usd.toFixed(2)}`}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                                    ({formatBs(filteredTotals.bs)} Bs{statusFilter === 'anuladas' ? ' · anuladas' : ''})
                                </span>
                            </>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={clearAllFilters}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] text-brand hover:bg-brand/10 font-bold transition-colors"
                    >
                        <X size={12} /> Limpiar filtros
                    </button>
                </div>
            )}

            {/* Estado de carga (evita mostrar un vacío falso mientras llegan las ventas de la nube) */}
            {((isDaySales && daySalesStatus?.loading && !daySalesStatus?.loadedAt && filteredSales.length === 0)
                || (isAllCajas && cajas.loading && !cajas.loadedAt && filteredSales.length === 0)) ? (
                <div data-testid="sales-history-loading" className="py-10 min-h-[180px] text-center flex flex-col items-center justify-center space-y-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-brand/10 flex items-center justify-center text-brand">
                        <RefreshCw size={22} className="animate-spin" />
                    </div>
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Cargando ventas de las cajas…
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                        Consultando los registros más recientes antes de mostrar el resumen.
                    </p>
                </div>
            ) : filteredSales.length === 0 ? (
                <div className="py-10 text-center flex flex-col items-center justify-center space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center text-slate-400">
                        {hasActiveFilters ? <Search size={22} /> : <Receipt size={22} />}
                    </div>
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        {searchTerm
                            ? `No hay coincidencias para "${searchTerm}"`
                            : hasActiveFilters
                                ? 'No hay ventas con estos filtros'
                                : historyTab === 'turno'
                                    ? 'No hay ventas registradas en el turno activo'
                                    : isDaySales ? 'Hoy no hay ventas en ninguna caja'
                                    : 'Aún no hay ventas en el historial general'}
                    </p>
                    <p className="text-[11px] text-slate-400 max-w-xs leading-relaxed">
                        {hasActiveFilters
                            ? 'Prueba buscando por ticket, producto, cliente, vendedor, caja o limpia los filtros activos.'
                            : historyTab === 'turno'
                                ? 'Las ventas que realices durante este turno aparecerán aquí.'
                                : 'Las ventas facturadas se acumularán en esta sección.'}
                    </p>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearAllFilters}
                            className="mt-2 min-h-[44px] text-xs text-brand font-bold bg-brand/10 hover:bg-brand/20 px-4 py-2 rounded-xl transition-colors"
                        >
                            Limpiar filtros
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-3">
                {paginatedSales.map(s => {
                    const hasCashea = (s.payments && s.payments.some(p => 
                        (p.methodId && p.methodId.toLowerCase().includes('cashea')) || 
                        (p.methodLabel && p.methodLabel.toLowerCase().includes('cashea')) || 
                        p.isCashea
                    )) || (s.casheaUsd > 0) || (s.tipo === 'VENTA_CASHEA');

                    let methodLabel = 'Efectivo';
                    let PayMethodIcon = PAYMENT_ICONS['efectivo_bs'];

                    if (s.tipo === 'VENTA_FIADA') {
                        methodLabel = 'Por Cobrar';
                        PayMethodIcon = Clock;
                    } else if (s.payments && s.payments.length > 1) {
                        methodLabel = hasCashea ? 'Mixto (Cashea)' : 'Pago Mixto';
                        PayMethodIcon = Shuffle;
                    } else if (s.tipo === 'VENTA_CASHEA' || hasCashea) {
                        methodLabel = 'Cashea';
                        PayMethodIcon = Smartphone;
                    } else if (s.payments && s.payments.length === 1) {
                        methodLabel = toTitleCase(s.payments[0].methodLabel);
                        const m = getPaymentMethod(s.payments[0].methodId);
                        if (m) PayMethodIcon = getPaymentIcon(m.id) || m.Icon || null;
                    } else if (s.paymentMethod) {
                        const m = getPaymentMethod(s.paymentMethod);
                        if (m) {
                            methodLabel = toTitleCase(m.label);
                            PayMethodIcon = getPaymentIcon(m.id) || m.Icon || null;
                        }
                    }

                    const isCanceled = s.status === 'ANULADA';
                    const isExpanded = expandedSaleId === s.id;
                    const sellerName = saleSellerName(s);
                    const nubeNumber = saleNubeNumber(s);
                    const saleCode = nubeNumber || (s.saleNumber ? `#${String(s.saleNumber).padStart(7, '0')}` : '');

                    return (
                        <div key={s.id} className={`rounded-xl border transition-all ${isCanceled ? 'bg-red-50/50 border-red-100/50 dark:bg-red-900/10 dark:border-red-900/20' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/60 dark:border-slate-700/60'} overflow-hidden`}>
                            <div
                                className="flex items-center gap-3 p-3 cursor-pointer select-none active:bg-slate-100 dark:active:bg-slate-800"
                                onClick={() => setExpandedSaleId(isExpanded ? null : s.id)}
                            >
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                                    isCanceled 
                                        ? 'bg-red-100 opacity-50' 
                                        : hasCashea
                                            ? 'bg-purple-150 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800'
                                            : 'bg-white dark:bg-slate-700 shadow-sm'
                                }`}>
                                    {isCanceled ? (
                                        <Ban size={20} className="text-red-400" />
                                    ) : (s.tipo === 'VENTA_CASHEA' || (hasCashea && !(s.payments && s.payments.length > 1))) ? (
                                        <CasheaIcon size={24} />
                                    ) : PayMethodIcon ? (
                                        <PayMethodIcon size={20} className="text-slate-500 dark:text-slate-400" />
                                    ) : (
                                        <Banknote size={20} className="text-slate-500 dark:text-slate-400" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className={`text-sm font-bold flex items-center gap-1.5 truncate ${isCanceled ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'}`}>
                                        {s.tipo === 'AVANCE_EFECTIVO' ? 'Avance de Efectivo' : (s.customerName || 'Consumidor Final')} 
                                        {s.tipo === 'VENTA_FIADA' && <span className="text-[9px] bg-amber-100 text-amber-600 px-1 rounded uppercase font-black">Fiado</span>}
                                        {hasCashea && <span className="text-[9px] bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded uppercase font-black flex items-center gap-0.5"><CasheaIcon size={10} /> Cashea</span>}
                                        {(isDaySales || historyTab === 'general') && s._cajaName && <span data-testid="caja-name-badge" className="text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 rounded uppercase font-black truncate max-w-[40%]">{s._cajaName}</span>}
                                        {!isDaySales && historyTab !== 'general' && s._caja && <span data-testid="caja-badge" className="text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 rounded uppercase font-black">Caja {s._caja}</span>}
                                        {s.remoteSale && <span data-testid="remote-sale-badge" title="Vendida desde el Supervisor" className="text-[9px] bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 rounded uppercase font-black truncate max-w-[45%]">Remota · {s.remoteSale.sellerName}</span>}
                                    </p>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-1">
                                        {saleCode && (
                                            <span
                                                data-testid={nubeNumber ? 'nube-number' : 'sale-number'}
                                                className="font-black text-slate-500 dark:text-slate-300"
                                            >
                                                {saleCode}
                                            </span>
                                        )}
                                        {saleCode && <span>·</span>}
                                        <span data-testid="sale-datetime">{formatSaleDateTime(s.timestamp)}</span> ·
                                        <span>{methodLabel}</span>
                                        {sellerName && <><span>·</span><span data-testid="sale-seller" className="font-semibold text-slate-600 dark:text-slate-300 truncate">{sellerName}</span></>}
                                    </p>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className={`text-sm font-black ${isCanceled ? 'text-slate-400' : copEnabled && copPrimary ? 'text-amber-600 dark:text-amber-400' : 'text-slate-800 dark:text-white'}`}>
                                        {copEnabled && copPrimary
                                            ? `${formatCop((s.totalUsd || 0) * tasaCop)} COP`
                                            : (s.totalUsd || 0) < 0
                                                ? `-$${Math.abs(s.totalUsd || 0).toFixed(2)}`
                                                : `$${(s.totalUsd || 0).toFixed(2)}`}
                                    </p>
                                    {copEnabled && tasaCop > 0 && (
                                        <p className="text-[10px] font-medium">
                                            {copPrimary
                                                ? <><span className="text-slate-500 dark:text-slate-400">${(s.totalUsd || 0).toFixed(2)}</span><span className="text-slate-300 mx-0.5">|</span></>
                                                : <><span className="text-amber-600 dark:text-amber-400">{formatCop((s.totalUsd || 0) * tasaCop)} COP</span><span className="text-slate-300 mx-0.5">|</span></>}
                                            <span className="text-brand dark:text-brand">{formatBs((s.totalBs || (s.totalUsd || 0) * (s.rate || bcvRate)))} Bs</span>
                                        </p>
                                    )}
                                    <div className="flex justify-end mt-0.5">
                                        {isExpanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                                    </div>
                                </div>
                            </div>

                            {/* Expanded details */}
                            {isExpanded && (
                                <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-slate-700/50 text-sm animate-in fade-in slide-in-from-top-1">
                                    {/* Datos de la venta: quién, cuándo, a quién y con qué correlativo */}
                                    <div data-testid="sale-info" className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2 mb-3 text-[11px] text-slate-500 dark:text-slate-400">
                                        <span>Fecha: <strong className="text-slate-700 dark:text-slate-200">{formatSaleDateTime(s.timestamp)}</strong></span>
                                        <span>Vendedor: <strong className="text-slate-700 dark:text-slate-200">{sellerName || 'Sin registro'}</strong></span>
                                        {saleCode && <span>Comprobante: <strong className="text-slate-700 dark:text-slate-200">{saleCode}</strong></span>}
                                        {(s._cajaName || s._caja) && <span>Caja: <strong className="text-slate-700 dark:text-slate-200">{s._cajaName || `Caja ${s._caja}`}</strong></span>}
                                        <span>Cliente: <strong className="text-slate-700 dark:text-slate-200">{s.customerName || 'Consumidor Final'}</strong></span>
                                        {s.customerDocument && <span>Cédula/RIF: <strong className="text-slate-700 dark:text-slate-200">{s.customerDocument}</strong></span>}
                                        {s.customerPhone && <span>Teléfono: <strong className="text-slate-700 dark:text-slate-200">{s.customerPhone}</strong></span>}
                                        {s.discountAmountUsd > 0 && <span>Descuento: <strong className="text-slate-700 dark:text-slate-200">-${Number(s.discountAmountUsd).toFixed(2)}{s.discountType === 'percentage' && s.discountValue ? ` (${s.discountValue}%)` : ''}</strong></span>}
                                        {isCanceled && <span className="col-span-2 text-red-500 font-bold">Anulada{s.voidReason ? ` · ${s.voidReason}` : ''}</span>}
                                    </div>
                                    {s.tipo === 'AVANCE_EFECTIVO' ? (
                                        <div className="space-y-1 mb-3 pt-2">
                                            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Detalles del Avance</p>
                                            <div className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-400">
                                                <span>Efectivo Entregado:</span>
                                                <strong className="font-bold text-slate-800 dark:text-white">
                                                    {s.currency === 'BS' ? `${formatBs(s.montoEfectivo)} Bs` : `$${s.montoEfectivo.toFixed(2)}`}
                                                </strong>
                                            </div>
                                            <div className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-400">
                                                <span>Comisión Recargada ({s.comisionPct}%):</span>
                                                <strong className="font-bold text-emerald-600 dark:text-emerald-450">
                                                    {s.currency === 'BS' ? `+${formatBs(s.montoComision)} Bs` : `+$${s.montoComision.toFixed(2)}`}
                                                </strong>
                                            </div>
                                            <div className="flex justify-between items-center text-xs text-slate-700 dark:text-slate-200 pt-1 border-t border-slate-200/50 dark:border-slate-800/50">
                                                <span>Total Cobrado:</span>
                                                <strong className="font-black text-brand">
                                                    {s.currency === 'BS' ? `${formatBs(s.totalCobrado)} Bs` : `$${s.totalCobrado.toFixed(2)}`}
                                                </strong>
                                            </div>
                                        </div>
                                    ) : s.items && s.items.length > 0 ? (
                                        <div className="space-y-1 mb-3 pt-2">
                                            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Productos ({s.items.length})</p>
                                            {s.items.map((item, i) => (
                                                <div key={i} className={`flex justify-between items-center text-xs ${isCanceled ? 'text-slate-400 line-through' : 'text-slate-600 dark:text-slate-300'}`}>
                                                    <span className="truncate pr-2">
                                                        {formatSaleItemQuantity(item, s.granelUnitMode)} {item.name}
                                                        {(item.isWeight || item.qty !== 1) && (
                                                            <span className="text-[10px] text-slate-400 font-normal ml-1">
                                                                ({item.isWeight ? '' : 'c/u '}{copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(item.priceCop || Math.round(item.priceUsd * tasaCop))} COP` : `$${item.priceUsd.toFixed(2)}`})
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="font-medium text-right">
                                                        {copEnabled && copPrimary
                                                            ? <span className="text-amber-600 dark:text-amber-400">{formatCop((item.priceCop || Math.round(item.priceUsd * tasaCop)) * item.qty)} COP</span>
                                                            : <span>${(item.priceUsd * item.qty).toFixed(2)}</span>}
                                                        {copEnabled && tasaCop > 0
                                                            ? <span className="text-slate-400 font-normal ml-1">
                                                                {copPrimary
                                                                    ? <>${(item.priceUsd * item.qty).toFixed(2)} · <span className="text-brand dark:text-brand">{formatBs(item.priceUsd * item.qty * (s.rate || bcvRate))} Bs</span></>
                                                                    : <>{formatCop((item.priceCop || Math.round(item.priceUsd * tasaCop)) * item.qty)} COP · <span className="text-brand dark:text-brand">{formatBs(item.priceUsd * item.qty * (s.rate || bcvRate))} Bs</span></>}
                                                              </span>
                                                            : <span className="text-slate-400 font-normal ml-1">· {formatBs(item.priceUsd * item.qty * (s.rate || bcvRate))} Bs</span>}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-400 mb-3 pt-2">Pago de Deudas (Sin productos)</p>
                                    )}

                                    {s.payments && s.payments.length > 0 && (
                                        <div className="space-y-1 mb-3 pt-2 border-t border-dashed border-slate-200 dark:border-slate-700/50">
                                            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Detalle de Pago</p>
                                            {s.payments.map((p, i) => {
                                                const pIsCop = p.currency === 'COP';
                                                const isBs = !pIsCop && (p.currency ? p.currency !== 'USD' : (p.methodId?.includes('_bs') || p.methodId === 'pago_movil'));
                                                const val = pIsCop
                                                    ? 'COP ' + (p.amountInput || (p.amountUsd * (s.tasaCop || tasaCop || 1))).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                                    : isBs
                                                    ? 'Bs ' + formatBs(p.amountBs || (p.amountUsd * (s.rate || bcvRate)))
                                                    : `$${(p.amountUsd || 0).toFixed(2)}`;
                                                
                                                const isCashea = p.methodId === 'cashea';
                                                
                                                return (
                                                    <div key={i} className={`flex justify-between items-center text-xs ${isCanceled ? 'text-slate-400 line-through' : isCashea ? 'text-purple-650 dark:text-purple-400 font-bold' : 'text-slate-600 dark:text-slate-350'}`}>
                                                        <span className="flex items-center gap-1.5">
                                                            {isCashea && <CasheaIcon size={12} />}
                                                            {p.methodLabel || 'Pago'}
                                                        </span>
                                                        <span className="font-semibold">{val} {p.methodId !== 'cashea' && p.amountUsd > 0 && <span className="text-[10px] font-normal text-slate-450">(${(p.amountUsd || 0).toFixed(2)})</span>}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {(() => {
                                        const allocation = s.changeAllocation;
                                        const tipUsd = s.tipDonated?.amountUsd || allocation?.keptInCashUsd || 0;
                                        const tipBs = s.tipDonated?.amountBs || 0;
                                        const monederoUsd = s.vueltoParaMonedero || allocation?.creditedUsd || 0;

                                        let deliveredUsd = 0;
                                        let deliveredBs = 0;

                                        if (allocation) {
                                            deliveredUsd = allocation.deliveredUsd || 0;
                                            deliveredBs = allocation.deliveredBs || 0;
                                        } else {
                                            const rawChangeUsd = s.changeUsd || 0;
                                            const remainingDelivered = Math.max(0, rawChangeUsd - tipUsd - monederoUsd);
                                            if (remainingDelivered > 0.009) {
                                                deliveredUsd = remainingDelivered;
                                                deliveredBs = s.changeBs || 0;
                                            } else if (rawChangeUsd > 0.009 && tipUsd === 0 && monederoUsd === 0) {
                                                deliveredUsd = rawChangeUsd;
                                                deliveredBs = s.changeBs || 0;
                                            }
                                        }

                                        const hasExtraInfo = s.casheaUsd > 0 || deliveredUsd > 0 || deliveredBs > 0 || monederoUsd > 0 || tipUsd > 0;

                                        return (
                                            <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 rounded-xl p-2.5 mb-3 space-y-2">
                                                {/* Tasa y referencia */}
                                                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-slate-600 dark:text-slate-300">Tasa:</span>
                                                        <span>{formatBs(s.rate || bcvRate)} Bs/$</span>
                                                        <span className="text-slate-300 dark:text-slate-700">•</span>
                                                        <span>Ref: <strong className="font-bold text-slate-700 dark:text-slate-300">{formatBs(s.totalBs)} Bs</strong></span>
                                                        {s.tasaCop > 0 && (
                                                            <>
                                                                <span className="text-slate-300 dark:text-slate-700">•</span>
                                                                <span>COP: {(s.totalCop || (s.totalUsd * s.tasaCop)).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Badges de distribución de vuelto / Cashea */}
                                                {hasExtraInfo && (
                                                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                                                        {/* Cashea */}
                                                        {s.casheaUsd > 0 && (
                                                            <div className="inline-flex items-center gap-1 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 font-black px-2 py-1 rounded-lg border border-purple-200 dark:border-purple-800/60 text-[10px]">
                                                                <CasheaIcon size={11} />
                                                                <span>Cashea: Inicial ${((s.totalUsd || 0) - (s.casheaUsd || 0)).toFixed(2)} · Financia ${s.casheaUsd.toFixed(2)}</span>
                                                            </div>
                                                        )}

                                                        {/* Vuelto Entregado */}
                                                        {(deliveredUsd > 0 || deliveredBs > 0) && (
                                                            <div className="inline-flex items-center gap-1.5 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-black px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800/60 text-[10px]">
                                                                <CornerDownLeft size={11} className="text-blue-600 dark:text-blue-400 shrink-0" />
                                                                <span>
                                                                    Vuelto entregado:{' '}
                                                                    {deliveredUsd > 0 ? `$${deliveredUsd.toFixed(2)}` : ''}
                                                                    {deliveredUsd > 0 && deliveredBs > 0 ? ' + ' : ''}
                                                                    {deliveredBs > 0 ? `Bs ${formatBs(deliveredBs)}` : ''}
                                                                </span>
                                                            </div>
                                                        )}

                                                        {/* Dejado en caja / Propina */}
                                                        {tipUsd > 0 && (
                                                            <div className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-black px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/60 text-[10px]">
                                                                <HandCoins size={11} className="text-emerald-600 shrink-0" />
                                                                <span>
                                                                    Dejado en caja: {s.tipDonated?.currency === 'BS' ? `Bs ${formatBs(tipBs || tipUsd * (s.rate || bcvRate))}` : `$${tipUsd.toFixed(2)}`}
                                                                </span>
                                                            </div>
                                                        )}

                                                        {/* Saldo a Favor / Billetera */}
                                                        {['VENTA', 'VENTA_CASHEA'].includes(s.tipo) && monederoUsd > 0 && (
                                                            <div className={`inline-flex items-center gap-1.5 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 font-black px-2 py-1 rounded-lg border border-cyan-200 dark:border-cyan-800/60 text-[10px] ${isCanceled ? 'line-through opacity-70' : ''}`}>
                                                                <Wallet size={11} className="text-cyan-600 shrink-0" />
                                                                <span>
                                                                    {isCanceled ? 'Saldo a favor revertido' : 'Acreditado a billetera'}: +${monederoUsd.toFixed(2)}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    <div className="flex flex-wrap items-center gap-2 mt-2">
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!s.customerName || s.customerName === 'Consumidor Final') {
                                                    onRequestClientForTicket(s);
                                                } else {
                                                    onShareWhatsApp(s);
                                                }
                                            }}
                                            className="flex-1 min-w-[120px] min-h-[44px] whitespace-nowrap py-2.5 px-3 font-bold rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-200 hover:dark:bg-emerald-900/50 active:scale-95">
                                            <Send size={14} /> Enviar Ticket
                                        </button>
                                        {onDownloadPDF && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); onDownloadPDF(s); }}
                                                className="min-h-[44px] py-2.5 px-3 bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand hover:bg-brand-light hover:dark:bg-surface-800/50 font-bold rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95">
                                                <FileText size={14} />
                                                <span>PDF</span>
                                            </button>
                                        )}
                                        {onPrintTicket && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); onPrintTicket(s); }}
                                                className="min-h-[44px] py-2.5 px-3 bg-slate-800 dark:bg-slate-700 text-white hover:bg-slate-700 dark:hover:bg-slate-600 font-bold rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95"
                                                title="Imprimir ticket"
                                            >
                                                <Printer size={14} />
                                                <span>Imprimir</span>
                                            </button>
                                        )}

                                        {!isAllCajas && !s._deviceId && !isCanceled && !s.cajaCerrada && onVoidSale && (() => {
                                            const directVoid = canVoidDirect !== null ? Boolean(canVoidDirect) : Boolean(isAdmin);
                                            return (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); onVoidSale(s); }}
                                                    title={directVoid ? 'Anular venta' : 'Anular venta (requiere PIN o carnet de encargado)'}
                                                    className="min-h-[44px] py-2.5 px-3 bg-slate-100 dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 hover:dark:bg-red-900/30 font-bold rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs border border-slate-200 dark:border-slate-800 shadow-sm active:scale-95">
                                                    {directVoid ? <Ban size={14} /> : <LockIcon size={13} />} Anular
                                                </button>
                                            );
                                        })()}
                                        {!isCanceled && s.cajaCerrada && (
                                            <div title="Venta protegida por Cierre de Caja" className="min-h-[44px] py-2.5 px-3 bg-slate-50 dark:bg-slate-900 text-slate-400 font-bold rounded-xl flex justify-center items-center gap-1.5 text-[10px] uppercase border border-slate-100 dark:border-slate-800 tracking-wider cursor-not-allowed">
                                                <LockIcon size={12} /> Cerrada
                                            </div>
                                        )}
                                        {!isAllCajas && !s._deviceId && <button
                                            onClick={(e) => { e.stopPropagation(); onRecycleSale(s); }}
                                            title="Cargar estos productos de nuevo en la caja"
                                            className="min-h-[44px] py-2.5 px-3 bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand hover:bg-brand-light hover:dark:bg-surface-800/50 font-bold rounded-xl transition-colors flex justify-center items-center gap-1.5 text-xs shadow-sm active:scale-95">
                                            <RotateCcw size={14} />
                                            <span>Repetir</span>
                                        </button>}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
            )}

            {filteredSales.length > 0 && (
                <PaginationBar
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    startIndex={startIndex}
                    endIndex={endIndex}
                    onNext={goNext}
                    onPrev={goPrev}
                    hasNext={hasNext}
                    hasPrev={hasPrev}
                    label="ventas"
                />
            )}
        </div>
    );
}
