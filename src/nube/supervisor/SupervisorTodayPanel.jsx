import { useMemo, useState } from 'react';
import {
    TrendingUp, DollarSign, Receipt, Wallet, AlertTriangle, PackageX,
    Clock, ShoppingBag, ChevronRight, ChevronDown, Users,
} from 'lucide-react';
import { round2, sumR, subR } from '../../utils/dinero';
import { DaySummary } from '../NubeScreens';
import { calculateSalesProfit } from '../../services/supervisorMetrics';
import { calculateSupervisorPaymentBreakdown } from '../../services/supervisorFinancials';
import { usd, bs, hora } from './SupervisorPagination';

function isTodayIso(iso) {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    const now = new Date();
    return d.getFullYear() === now.getFullYear()
        && d.getMonth() === now.getMonth()
        && d.getDate() === now.getDate();
}

export default function SupervisorTodayPanel({
    daySummary = [],
    devices = [],
    sales = [],
    products = [],
    customers = [],
    bcvRate = 0,
    discrepanciesCount = 0,
    onJumpTab,
    onInspectSale,
}) {
    const metrics = useMemo(() => {
        const rows = Array.isArray(daySummary) ? daySummary : [];
        const txCount = rows.reduce((s, r) => s + (Number(r.ventas) || 0), 0);
        const daySalesUsd = rows.reduce((s, r) => s + (Number(r.ventas_usd) || 0), 0);
        const cobrosUsd = rows.reduce((s, r) => s + (Number(r.cobros_usd) || 0), 0);
        const egresosUsd = rows.reduce((s, r) => s + (Number(r.egresos_usd) || 0), 0);
        const openRegisters = rows.filter((r) => Boolean(r.caja_abierta));

        const activeSales = (Array.isArray(sales) ? sales : []).filter((s) => {
            const st = String(s?.status || '').toLowerCase();
            return st !== 'anulada' && isTodayIso(s?.device_at || s?.server_at);
        });
        const saleInputs = activeSales.map((s) => {
            const p = s?.payload && typeof s.payload === 'object' ? s.payload : {};
            return {
                ...p,
                tipo: p.tipo || 'VENTA',
                status: 'COMPLETADA',
                totalUsd: Number(s.total_usd ?? p.totalUsd ?? 0) || 0,
                totalBs: Number(s.total_bs ?? p.totalBs ?? 0) || 0,
                rate: Number(s.rate ?? p.rate ?? bcvRate ?? 1) || 1,
                items: Array.isArray(p.items) ? p.items : [],
                payments: Array.isArray(p.payments) ? p.payments : undefined,
            };
        });

        const effectiveRate = Number(activeSales.find((s) => Number(s.rate) > 0)?.rate || bcvRate || 0);
        const catalogForProfit = (Array.isArray(products) ? products : []).map((p) => ({
            id: p.id,
            name: p.name,
            stock: Number(p.totalStock) || 0,
            priceUsd: Number(p.priceUsd) || 0,
            costUsd: Number(p.costUsd) || 0,
        }));
        const hasDetailedItems = saleInputs.some((s) => s.items.length > 0);
        const profitStats = hasDetailedItems
            ? calculateSalesProfit(saleInputs, catalogForProfit, effectiveRate > 0 ? effectiveRate : 1)
            : { profitUsd: 0, revenueUsd: daySalesUsd, revenueBs: 0 };

        const totalSalesUsd = daySalesUsd > 0 ? daySalesUsd : profitStats.revenueUsd;
        const computedSalesBs = saleInputs.reduce((sum, s) => sum + (Number(s.totalBs) || 0), 0);
        const totalSalesBs = computedSalesBs > 0 ? computedSalesBs : (effectiveRate > 0 ? totalSalesUsd * effectiveRate : 0);
        // Margen calculado sobre el ingreso de las MISMAS ventas detalladas (evita caída artificial si hay más ventas que el límite).
        const marginBaseUsd = profitStats.revenueUsd > 0 ? profitStats.revenueUsd : totalSalesUsd;
        const marginPct = marginBaseUsd > 0 && hasDetailedItems
            ? Math.round((profitStats.profitUsd / marginBaseUsd) * 1000) / 10
            : 0;
        const isPartialProfitSample = hasDetailedItems && txCount > activeSales.length && activeSales.length > 0;
        const avgTicketUsd = txCount > 0 ? totalSalesUsd / txCount : 0;

        // Dinero neto que realmente entró hoy: descuenta ventas fiadas / Cashea (no cobradas hoy)
        // para no duplicar cuando el cliente abona su deuda el mismo día.
        const creditSalesUsd = round2(sumR(saleInputs.map((s) => {
            if (s.tipo === 'VENTA_FIADA') return Number(s.fiadoUsd ?? s.totalUsd ?? 0) || 0;
            if (s.tipo === 'VENTA_CASHEA') return Number(s.casheaUsd ?? 0) || 0;
            return 0;
        })));
        const collectedSalesUsd = Math.max(0, subR(totalSalesUsd, Math.min(totalSalesUsd, creditSalesUsd)));
        const netFlowUsd = round2(subR(sumR([collectedSalesUsd, cobrosUsd]), egresosUsd));

        const hasPaymentDetails = saleInputs.some((s) => (s.payments && s.payments.length > 0) || s.paymentMethod || s.metodoPago);
        const paymentBreakdown = hasPaymentDetails
            ? calculateSupervisorPaymentBreakdown(saleInputs, effectiveRate > 0 ? effectiveRate : 1)
            : [];
        const totalPaymentsUsd = paymentBreakdown.reduce((sum, [, item]) => sum + Math.max(0, Number(item.totalUsd) || 0), 0);

        const productMap = new Map((Array.isArray(products) ? products : []).map((p) => [p.id, p]));
        const topMap = new Map();
        for (const s of activeSales) {
            const items = Array.isArray(s?.payload?.items) ? s.payload.items : [];
            for (const it of items) {
                const pid = it.productId || it.product_id || it.id || it.name;
                if (!pid) continue;
                const prod = productMap.get(pid);
                const qty = Number(it.qty ?? it.quantity ?? 0) || 0;
                const unitPrice = Number(it.priceUsd ?? it.price_usd ?? it.unitPrice ?? prod?.priceUsd ?? 0) || 0;
                const cur = topMap.get(pid) || {
                    id: String(pid),
                    name: it.name || prod?.name || String(pid),
                    qty: 0,
                    revenueUsd: 0,
                };
                cur.qty += qty;
                cur.revenueUsd += qty * unitPrice;
                topMap.set(pid, cur);
            }
        }
        const topProducts = [...topMap.values()]
            .sort((a, b) => b.revenueUsd - a.revenueUsd || b.qty - a.qty)
            .slice(0, 5);

        const prodList = Array.isArray(products) ? products : [];
        let outOfStockCount = 0;
        let lowStockCount = 0;
        for (const p of prodList) {
            const st = Number(p.totalStock) || 0;
            const alert = Number(p.lowStockAlert ?? 5);
            if (st <= 0) outOfStockCount += 1;
            else if (st <= alert) lowStockCount += 1;
        }

        let receivablesUsd = 0;
        for (const c of (Array.isArray(customers) ? customers : [])) {
            const bal = Number(c?.balance) || 0;
            if (bal < 0) receivablesUsd += -bal;
        }

        return {
            txCount,
            totalSalesUsd,
            totalSalesBs,
            effectiveRate,
            cobrosUsd,
            egresosUsd,
            creditSalesUsd,
            netFlowUsd,
            openRegisters,
            hasDetailedItems,
            isPartialProfitSample,
            activeSalesCount: activeSales.length,
            profitUsd: profitStats.profitUsd,
            marginPct,
            avgTicketUsd,
            paymentBreakdown,
            totalPaymentsUsd,
            topProducts,
            latestSales: activeSales.slice(0, 5),
            outOfStockCount,
            lowStockCount,
            receivablesUsd,
        };
    }, [daySummary, sales, products, customers, bcvRate]);

    const [showTopProducts, setShowTopProducts] = useState(false);
    const [showLatestSales, setShowLatestSales] = useState(false);

    const resolveCajaName = (r) => {
        const matched = Array.isArray(devices)
            ? devices.find((d) => (r.device_id && d.id === r.device_id) || (r.caja_letter && d.caja_letter === r.caja_letter))
            : null;
        const lbl = String(matched?.label || '').trim();
        return lbl || `Caja ${r.caja_letter || '—'}`;
    };

    const hasAlerts = metrics.outOfStockCount > 0 || metrics.lowStockCount > 0 || discrepanciesCount > 0 || metrics.receivablesUsd > 0;
    const shiftOpen = metrics.openRegisters.length > 0;

    return (
        <div className="space-y-3.5">
            {/* Capa 1 (Arriba, sin scroll): Estado de cajas + 2 cifras clave + alertas */}
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2" data-testid="supervisor-today-shift-bar">
                <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${shiftOpen ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true" />
                    <div className="min-w-0">
                        <p className="text-xs font-black text-slate-800 dark:text-white truncate">
                            {shiftOpen
                                ? `Turno en curso (${metrics.openRegisters.map(resolveCajaName).join(', ')})`
                                : 'Sin turno activo en cajas'}
                        </p>
                        <p className="text-[11px] text-slate-400 font-medium truncate">
                            {metrics.txCount} venta{metrics.txCount === 1 ? '' : 's'} hoy
                            {metrics.effectiveRate > 0 ? ` · Tasa: ${bs(metrics.effectiveRate)}` : ''}
                        </p>
                    </div>
                </div>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider shrink-0 ${
                    shiftOpen
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                }`}>
                    <Clock size={11} />
                    {shiftOpen ? 'Abierta' : 'Cerrada'}
                </span>
            </div>

            <div className="space-y-2.5" data-testid="supervisor-today-kpis">
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 min-w-0">
                        <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                            <span className="truncate">Ventas hoy</span>
                            <DollarSign size={15} className="text-brand shrink-0" />
                        </div>
                        <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums truncate">{usd(metrics.totalSalesUsd)}</p>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                            {metrics.totalSalesBs > 0 ? bs(metrics.totalSalesBs) : `${metrics.txCount} venta${metrics.txCount === 1 ? '' : 's'}`}
                        </p>
                    </div>

                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 min-w-0">
                        <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                            <span className="truncate">Ganancia est.</span>
                            <TrendingUp size={15} className="text-emerald-600 shrink-0" />
                        </div>
                        <p className="text-2xl font-black text-emerald-600 mt-1 tabular-nums truncate">
                            {metrics.hasDetailedItems ? usd(metrics.profitUsd) : '—'}
                        </p>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {metrics.hasDetailedItems
                                ? (metrics.isPartialProfitSample
                                    ? `Margen: ${metrics.marginPct}% (últ. ${metrics.activeSalesCount})`
                                    : `Margen: ${metrics.marginPct}%`)
                                : 'Según ventas con detalle'}
                        </p>
                    </div>
                </div>

                {/* Franja secundaria compacta: Venta promedio + Cobros/Egresos */}
                <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 min-w-0 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase text-slate-400 truncate">Venta promedio</p>
                            <p className="text-sm font-black text-slate-800 dark:text-white tabular-nums truncate">{usd(metrics.avgTicketUsd)}</p>
                        </div>
                        <Receipt size={15} className="text-sky-600 shrink-0" />
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 min-w-0">
                        <div className="flex items-center justify-between text-slate-400 text-[10px] font-black uppercase">
                            <span className="truncate">Dinero neto hoy</span>
                            <Wallet size={13} className="text-amber-600 shrink-0" />
                        </div>
                        <p className="text-sm font-black text-slate-800 dark:text-white tabular-nums truncate">{usd(metrics.netFlowUsd)}</p>
                        {(metrics.cobrosUsd > 0 || metrics.egresosUsd > 0 || metrics.creditSalesUsd > 0) && (
                            <p className="text-[10px] font-bold text-slate-400 tabular-nums truncate">
                                {[
                                    metrics.cobrosUsd > 0 ? `+${usd(metrics.cobrosUsd)} cobros` : null,
                                    metrics.egresosUsd > 0 ? `-${usd(metrics.egresosUsd)} egresos` : null,
                                    metrics.creditSalesUsd > 0 ? `sin ${usd(metrics.creditSalesUsd)} fiado` : null,
                                ].filter(Boolean).join(' · ')}
                            </p>
                        )}
                    </div>
                </div>
            </div>

            {hasAlerts && (
                <div className="flex flex-wrap gap-2" data-testid="supervisor-today-alerts">
                    {metrics.outOfStockCount > 0 && (
                        <button
                            type="button"
                            onClick={() => onJumpTab?.('productos', 'out')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-black text-rose-700 dark:text-rose-300 cursor-pointer"
                        >
                            <PackageX size={13} /> {metrics.outOfStockCount} agotado{metrics.outOfStockCount === 1 ? '' : 's'}
                        </button>
                    )}
                    {metrics.lowStockCount > 0 && (
                        <button
                            type="button"
                            onClick={() => onJumpTab?.('productos', 'low')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-1.5 text-xs font-black text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                            <AlertTriangle size={13} /> {metrics.lowStockCount} por acabarse
                        </button>
                    )}
                    {discrepanciesCount > 0 && (
                        <button
                            type="button"
                            onClick={() => onJumpTab?.('control')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 px-3 py-1.5 text-xs font-black text-indigo-700 dark:text-indigo-300 cursor-pointer"
                        >
                            <AlertTriangle size={13} /> {discrepanciesCount} diferencia{discrepanciesCount === 1 ? '' : 's'}
                        </button>
                    )}
                    {metrics.receivablesUsd > 0 && (
                        <button
                            type="button"
                            onClick={() => onJumpTab?.('clientes')}
                            data-testid="supervisor-today-receivables"
                            className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 px-3 py-1.5 text-xs font-black text-sky-700 dark:text-sky-300 cursor-pointer"
                        >
                            <Users size={13} /> Por cobrar: {usd(metrics.receivablesUsd)}
                        </button>
                    )}
                </div>
            )}

            {/* Capa 2 (1 deslizamiento): Cómo pagaron hoy + Resumen por caja */}
            {metrics.paymentBreakdown.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-today-payments">
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Cómo pagaron hoy</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {metrics.paymentBreakdown.map(([id, item]) => {
                            const pct = metrics.totalPaymentsUsd > 0 && item.totalUsd > 0
                                ? Math.round((item.totalUsd / metrics.totalPaymentsUsd) * 100)
                                : 0;
                            return (
                                <div key={id} className="rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs space-y-1.5 min-w-0">
                                    <div className="flex items-center justify-between gap-2 min-w-0">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                            {item.label} <span className="text-slate-400">({item.count}{pct > 0 ? ` · ${pct}%` : ''})</span>
                                        </span>
                                        <div className="text-right shrink-0 tabular-nums">
                                            <span className="font-black text-slate-800 dark:text-white">{usd(item.totalUsd)}</span>
                                            {item.totalBs > 0 && (
                                                <span className="block text-[10px] font-bold text-slate-400">{bs(item.totalBs)}</span>
                                            )}
                                        </div>
                                    </div>
                                    {pct > 0 && (
                                        <div className="h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, pct)}%` }} />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {daySummary.length ? (
                <DaySummary rows={daySummary} devices={devices} />
            ) : (
                <p className="text-center py-8 text-sm font-bold text-slate-400">Todavía no hay cajas registradas.</p>
            )}

            {/* Capa 3 (Bajo demanda): Lo más vendido + Últimas ventas colapsables en móvil */}
            {(metrics.topProducts.length > 0 || metrics.latestSales.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {metrics.topProducts.length > 0 && (
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 min-w-0" data-testid="supervisor-today-top-products">
                            <button
                                type="button"
                                onClick={() => setShowTopProducts((v) => !v)}
                                aria-expanded={showTopProducts}
                                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                    <ShoppingBag size={13} className="text-brand" /> Lo más vendido hoy ({metrics.topProducts.length})
                                </span>
                                <ChevronDown size={15} className={`text-slate-400 transition-transform lg:hidden ${showTopProducts ? 'rotate-180' : ''}`} />
                            </button>
                            <ul className={`divide-y divide-slate-100 dark:divide-slate-800 mt-2.5 ${showTopProducts ? 'block' : 'hidden lg:block'}`}>
                                {metrics.topProducts.map((tp, idx) => (
                                    <li key={tp.id} className="py-2 flex items-center justify-between gap-2 text-xs min-w-0">
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <span className="w-5 h-5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-black text-slate-500 flex items-center justify-center shrink-0">
                                                {idx + 1}
                                            </span>
                                            <span className="font-bold text-slate-800 dark:text-white truncate">{tp.name}</span>
                                        </div>
                                        <div className="text-right shrink-0 tabular-nums">
                                            <span className="font-black text-slate-800 dark:text-white">{usd(tp.revenueUsd)}</span>
                                            <span className="block text-[10px] text-slate-400 font-bold">{tp.qty} u.</span>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {metrics.latestSales.length > 0 && (
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 min-w-0" data-testid="supervisor-today-recent-sales">
                            <div className="flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowLatestSales((v) => !v)}
                                    aria-expanded={showLatestSales}
                                    className="flex-1 flex items-center gap-1.5 text-left cursor-pointer"
                                >
                                    <Receipt size={13} className="text-brand shrink-0" />
                                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                                        Últimas ventas hoy ({metrics.latestSales.length})
                                    </span>
                                    <ChevronDown size={15} className={`text-slate-400 transition-transform lg:hidden ${showLatestSales ? 'rotate-180' : ''}`} />
                                </button>
                                {onJumpTab && (
                                    <button
                                        type="button"
                                        onClick={() => onJumpTab('ventas')}
                                        className="text-[11px] font-black text-brand hover:underline cursor-pointer shrink-0"
                                    >
                                        Ver todas
                                    </button>
                                )}
                            </div>
                            <ul className={`divide-y divide-slate-100 dark:divide-slate-800 mt-2.5 ${showLatestSales ? 'block' : 'hidden lg:block'}`}>
                                {metrics.latestSales.map((sale) => (
                                    <li key={sale.id}>
                                        <button
                                            type="button"
                                            data-testid={`supervisor-today-sale-${sale.id}`}
                                            onClick={() => onInspectSale?.(sale)}
                                            className="w-full py-2 flex items-center justify-between gap-2 text-xs text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-1 transition-colors cursor-pointer"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <span className="font-black text-slate-800 dark:text-white block truncate">{sale.number}</span>
                                                <span className="text-[10px] text-slate-400 block truncate">{hora(sale.server_at)}</span>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="font-black text-brand tabular-nums">{usd(sale.total_usd)}</span>
                                                <ChevronRight size={13} className="text-slate-300 dark:text-slate-600" aria-hidden="true" />
                                            </div>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
