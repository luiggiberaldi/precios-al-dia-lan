import { useMemo } from 'react';
import { TrendingUp, DollarSign, Receipt, Wallet, AlertTriangle, PackageX } from 'lucide-react';
import { DaySummary } from '../NubeScreens';
import { calculateSalesProfit } from '../../services/supervisorMetrics';
import { calculateSupervisorPaymentBreakdown } from '../../services/supervisorFinancials';
import { usd, bs } from './SupervisorPagination';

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
    sales = [],
    products = [],
    discrepanciesCount = 0,
    onJumpTab,
}) {
    const metrics = useMemo(() => {
        const rows = Array.isArray(daySummary) ? daySummary : [];
        const txCount = rows.reduce((s, r) => s + (Number(r.ventas) || 0), 0);
        const daySalesUsd = rows.reduce((s, r) => s + (Number(r.ventas_usd) || 0), 0);
        const cobrosUsd = rows.reduce((s, r) => s + (Number(r.cobros_usd) || 0), 0);
        const egresosUsd = rows.reduce((s, r) => s + (Number(r.egresos_usd) || 0), 0);

        const activeSales = (Array.isArray(sales) ? sales : []).filter((s) => {
            const st = String(s?.status || '').toLowerCase();
            return st !== 'anulada' && isTodayIso(s?.server_at);
        });
        const saleInputs = activeSales.map((s) => {
            const p = s?.payload && typeof s.payload === 'object' ? s.payload : {};
            return {
                ...p,
                tipo: p.tipo || 'VENTA',
                status: 'COMPLETADA',
                totalUsd: Number(s.total_usd ?? p.totalUsd ?? 0) || 0,
                totalBs: Number(s.total_bs ?? p.totalBs ?? 0) || 0,
                rate: Number(s.rate ?? p.rate ?? 1) || 1,
                items: Array.isArray(p.items) ? p.items : [],
                payments: Array.isArray(p.payments) ? p.payments : undefined,
            };
        });

        const avgRate = activeSales.find((s) => Number(s.rate) > 0)?.rate || 1;
        const catalogForProfit = (Array.isArray(products) ? products : []).map((p) => ({
            id: p.id,
            name: p.name,
            stock: Number(p.totalStock) || 0,
            priceUsd: Number(p.priceUsd) || 0,
            costUsd: Number(p.costUsd) || 0,
        }));
        const hasDetailedItems = saleInputs.some((s) => s.items.length > 0);
        const profitStats = hasDetailedItems
            ? calculateSalesProfit(saleInputs, catalogForProfit, Number(avgRate) || 1)
            : { profitUsd: 0, revenueUsd: daySalesUsd, revenueBs: 0 };

        const totalSalesUsd = daySalesUsd > 0 ? daySalesUsd : profitStats.revenueUsd;
        const totalSalesBs = saleInputs.reduce((sum, s) => sum + (Number(s.totalBs) || 0), 0);
        const marginPct = totalSalesUsd > 0 && hasDetailedItems
            ? Math.round((profitStats.profitUsd / totalSalesUsd) * 1000) / 10
            : 0;
        const avgTicketUsd = txCount > 0 ? totalSalesUsd / txCount : 0;

        const hasPaymentDetails = saleInputs.some((s) => (s.payments && s.payments.length > 0) || s.paymentMethod || s.metodoPago);
        const paymentBreakdown = hasPaymentDetails
            ? calculateSupervisorPaymentBreakdown(saleInputs, Number(avgRate) || 1)
            : [];

        const prodList = Array.isArray(products) ? products : [];
        let outOfStockCount = 0;
        let lowStockCount = 0;
        for (const p of prodList) {
            const st = Number(p.totalStock) || 0;
            const alert = Number(p.lowStockAlert ?? 5);
            if (st <= 0) outOfStockCount += 1;
            else if (st <= alert) lowStockCount += 1;
        }

        return {
            txCount,
            totalSalesUsd,
            totalSalesBs,
            cobrosUsd,
            egresosUsd,
            hasDetailedItems,
            profitUsd: profitStats.profitUsd,
            marginPct,
            avgTicketUsd,
            paymentBreakdown,
            outOfStockCount,
            lowStockCount,
        };
    }, [daySummary, sales, products]);

    const hasAlerts = metrics.outOfStockCount > 0 || metrics.lowStockCount > 0 || discrepanciesCount > 0;

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="supervisor-today-kpis">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                        <span>Ventas hoy</span>
                        <DollarSign size={14} className="text-brand" />
                    </div>
                    <p className="text-xl font-black text-slate-800 dark:text-white mt-1">{usd(metrics.totalSalesUsd)}</p>
                    <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                        {metrics.totalSalesBs > 0 ? bs(metrics.totalSalesBs) : `${metrics.txCount} venta${metrics.txCount === 1 ? '' : 's'}`}
                    </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                        <span>Ganancia est.</span>
                        <TrendingUp size={14} className="text-emerald-600" />
                    </div>
                    <p className="text-xl font-black text-emerald-600 mt-1">
                        {metrics.hasDetailedItems ? usd(metrics.profitUsd) : '—'}
                    </p>
                    <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                        {metrics.hasDetailedItems ? `Margen: ${metrics.marginPct}%` : 'Según ventas con detalle'}
                    </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                        <span>Ticket prom.</span>
                        <Receipt size={14} className="text-sky-600" />
                    </div>
                    <p className="text-xl font-black text-slate-800 dark:text-white mt-1">{usd(metrics.avgTicketUsd)}</p>
                    <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                        {metrics.txCount} transacción{metrics.txCount === 1 ? '' : 'es'}
                    </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <div className="flex items-center justify-between text-slate-400 text-[11px] font-black uppercase">
                        <span>Cobros / Egresos</span>
                        <Wallet size={14} className="text-amber-600" />
                    </div>
                    <p className="text-sm font-black text-emerald-600 mt-1">+{usd(metrics.cobrosUsd)} cobros</p>
                    <p className="text-sm font-black text-rose-600">-{usd(metrics.egresosUsd)} egresos</p>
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
                            <AlertTriangle size={13} /> {metrics.lowStockCount} stock bajo
                        </button>
                    )}
                    {discrepanciesCount > 0 && (
                        <button
                            type="button"
                            onClick={() => onJumpTab?.('diferencias')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 px-3 py-1.5 text-xs font-black text-indigo-700 dark:text-indigo-300 cursor-pointer"
                        >
                            <AlertTriangle size={13} /> {discrepanciesCount} diferencia{discrepanciesCount === 1 ? '' : 's'}
                        </button>
                    )}
                </div>
            )}

            {metrics.paymentBreakdown.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-today-payments">
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Desglose por método de pago (hoy)</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {metrics.paymentBreakdown.map(([id, item]) => (
                            <div key={id} className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs">
                                <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                    {item.label} <span className="text-slate-400">({item.count})</span>
                                </span>
                                <div className="text-right shrink-0">
                                    <span className="font-black text-slate-800 dark:text-white">{usd(item.totalUsd)}</span>
                                    {item.totalBs > 0 && (
                                        <span className="block text-[10px] font-bold text-slate-400">{bs(item.totalBs)}</span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {daySummary.length ? (
                <DaySummary rows={daySummary} />
            ) : (
                <p className="text-center py-8 text-sm font-bold text-slate-400">Todavía no hay cajas registradas.</p>
            )}
        </div>
    );
}
