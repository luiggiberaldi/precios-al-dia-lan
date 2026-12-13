import { useMemo } from 'react';
import { Ban, CheckCircle2, CreditCard, Package, Receipt, User, WifiOff } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { calculateSalesProfit } from '../../services/supervisorMetrics';
import { bs, hora, usd } from './SupervisorPagination';

export default function SupervisorSaleDetailModal({
    sale,
    products = [],
    canEdit = false,
    onVoid = null,
    onClose,
}) {
    const details = useMemo(() => {
        if (!sale) return null;
        const p = sale.payload && typeof sale.payload === 'object' ? sale.payload : {};
        const productById = new Map((Array.isArray(products) ? products : []).map((prod) => [prod.id, prod]));

        const rawItems = Array.isArray(p.items) ? p.items : [];
        const items = rawItems.map((it, idx) => {
            const refId = it.productId || it.product_id || it.id;
            const prod = refId ? productById.get(refId) : null;
            const qty = Number(it.qty ?? it.quantity ?? 0) || 0;
            const priceUsd = Number(it.priceUsd ?? it.price_usd ?? it.unitPrice ?? prod?.priceUsd ?? 0) || 0;
            const costUsd = Number(it.costUsd ?? it.cost_usd ?? prod?.costUsd ?? 0) || 0;
            return {
                key: `${refId || it.name || 'item'}-${idx}`,
                name: it.name || prod?.name || refId || 'Producto',
                qty,
                priceUsd,
                costUsd,
                subtotalUsd: qty * priceUsd,
                isWeight: Boolean(it.isWeight),
            };
        });

        const totalUsd = Number(sale.total_usd ?? p.totalUsd ?? 0) || 0;
        const rate = Number(sale.rate ?? p.rate ?? 0) || 0;
        const totalBs = Number(sale.total_bs ?? p.totalBs ?? 0) || (rate > 0 ? totalUsd * rate : 0);

        const hasCosts = items.some((it) => it.costUsd > 0);
        let profitUsd = null;
        if (items.length > 0 && hasCosts && String(sale.status || '').toLowerCase() !== 'anulada') {
            const catalog = (Array.isArray(products) ? products : []).map((pr) => ({
                id: pr.id,
                name: pr.name,
                stock: Number(pr.totalStock) || 0,
                priceUsd: Number(pr.priceUsd) || 0,
                costUsd: Number(pr.costUsd) || 0,
            }));
            const calc = calculateSalesProfit([{
                ...p,
                tipo: p.tipo || 'VENTA',
                status: 'COMPLETADA',
                totalUsd,
                totalBs,
                rate: rate > 0 ? rate : 1,
                items: rawItems,
            }], catalog, rate > 0 ? rate : 1);
            profitUsd = calc.profitUsd;
        }

        const payments = Array.isArray(p.payments) ? p.payments : [];
        const fiadoUsd = Number(p.fiadoUsd ?? 0) || 0;
        const igtfUsd = Number(p.igtfUsd ?? 0) || 0;
        const igtfBs = Number(p.igtfBs ?? 0) || (rate > 0 && igtfUsd > 0 ? igtfUsd * rate : 0);
        const igtfRate = Number(p.igtfRate ?? 3) || 3;
        const changeUsd = Number(p.changeUsd ?? 0) || 0;
        const changeBs = Number(p.changeBs ?? 0) || 0;
        const customerName = p.customerName || p.cliente || 'Cliente general';
        const cashierObj = p.cashier;
        const cashierName = typeof cashierObj === 'string'
            ? cashierObj
            : (cashierObj?.nombre || cashierObj?.name || p.vendedor || '');

        return {
            items,
            totalUsd,
            totalBs,
            rate,
            profitUsd,
            payments,
            fiadoUsd,
            igtfUsd,
            igtfBs,
            igtfRate,
            changeUsd,
            changeBs,
            customerName,
            cashierName,
        };
    }, [sale, products]);

    if (!sale || !details) return null;

    const isVoided = String(sale.status || '').toLowerCase() === 'anulada';

    return (
        <Modal
            isOpen={Boolean(sale)}
            onClose={onClose}
            title={`Venta ${sale.number || ''}`}
            size="max-w-lg"
        >
            <div className="space-y-4" data-testid="supervisor-sale-detail-modal">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 border border-slate-100 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-300 space-y-0.5">
                        <p className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                            <User size={13} className="text-brand" />
                            <span>{details.customerName}</span>
                            {details.cashierName && <span className="text-slate-400 font-medium">· Caja: {details.cashierName}</span>}
                        </p>
                        <p className="text-[11px] text-slate-400">{hora(sale.server_at)}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                        {sale.offline && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-black px-2 py-0.5">
                                <WifiOff size={10} />Sin internet
                            </span>
                        )}
                        <span className={`inline-flex items-center gap-1 rounded-full text-[10px] font-black uppercase px-2.5 py-1 ${
                            isVoided
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        }`}>
                            {isVoided ? <Ban size={10} /> : <CheckCircle2 size={10} />}
                            {isVoided ? 'Anulada' : 'Completada'}
                        </span>
                    </div>
                </div>

                {isVoided && (
                    <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                        <p className="font-black">Motivo de anulación: {sale.void_reason || 'No especificado'}</p>
                        {sale.voided_offline && (
                            <p className="text-[11px] opacity-80 mt-0.5">
                                Anulada sin conexión{sale.void_auth_method ? ` (${sale.void_auth_method})` : ''}
                            </p>
                        )}
                    </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 tabular-nums">
                    <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-black uppercase text-slate-400">Total USD</p>
                        <p className={`text-lg font-black mt-0.5 ${isVoided ? 'line-through text-slate-400' : 'text-brand'}`}>
                            {usd(details.totalUsd)}
                        </p>
                        {details.igtfUsd > 0 && (
                            <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                Incluye IGTF ({details.igtfRate}%): {usd(details.igtfUsd)}
                            </p>
                        )}
                    </div>
                    <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-black uppercase text-slate-400">Total Bs</p>
                        <p className="text-base font-black text-slate-800 dark:text-white mt-0.5">
                            {details.totalBs > 0 ? bs(details.totalBs) : '—'}
                        </p>
                        {details.rate > 0 && (
                            <p className="text-[10px] font-bold text-slate-400">Tasa: {bs(details.rate)}</p>
                        )}
                    </div>
                    <div className="col-span-2 sm:col-span-1 rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-black uppercase text-slate-400">Ganancia est.</p>
                        <p className="text-base font-black text-emerald-600 mt-0.5">
                            {details.profitUsd !== null ? usd(details.profitUsd) : '—'}
                        </p>
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2" data-testid="supervisor-sale-items">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <Package size={14} className="text-brand" />Productos ({details.items.length})
                        </h3>
                    </div>
                    {details.items.length > 0 ? (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                            {details.items.map((it) => (
                                <li key={it.key} className="py-2 flex items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0">
                                        <p className="font-bold text-slate-800 dark:text-white truncate">{it.name}</p>
                                        <p className="text-[11px] text-slate-400 tabular-nums">
                                            {it.isWeight ? it.qty.toFixed(3) : it.qty} × {usd(it.priceUsd)}
                                        </p>
                                    </div>
                                    <span className="font-black text-slate-800 dark:text-white tabular-nums shrink-0">
                                        {usd(it.subtotalUsd)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-xs text-slate-400 py-1">Sin detalle de productos guardado.</p>
                    )}
                </div>

                <div className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2" data-testid="supervisor-sale-payments">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <CreditCard size={14} className="text-brand" />Pagos
                    </h3>
                    {details.payments.length > 0 ? (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                            {details.payments.map((pay, idx) => {
                                const label = pay.methodLabel || pay.label || pay.method || pay.methodId || 'Pago';
                                const amountUsd = Number(pay.amountUsd ?? 0) || 0;
                                const amountBs = Number(pay.amountBs ?? 0) || 0;
                                return (
                                    <li key={`${label}-${idx}`} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                        <span className="font-bold text-slate-700 dark:text-slate-200">{label}</span>
                                        <span className="font-black text-slate-800 dark:text-white tabular-nums">
                                            {amountUsd > 0 ? usd(amountUsd) : ''}
                                            {amountBs > 0 ? `${amountUsd > 0 ? ' · ' : ''}${bs(amountBs)}` : ''}
                                            {amountUsd <= 0 && amountBs <= 0 && pay.amount ? String(pay.amount) : ''}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="text-xs text-slate-400">
                            {details.fiadoUsd > 0 ? 'Venta a crédito (fiado).' : 'Sin desglose de métodos de pago.'}
                        </p>
                    )}
                    {details.fiadoUsd > 0 && (
                        <p className="text-xs font-black text-rose-600 bg-rose-50 dark:bg-rose-950/40 rounded-xl px-2.5 py-1.5 flex items-center justify-between">
                            <span>Saldo fiado</span>
                            <span className="tabular-nums">{usd(details.fiadoUsd)}</span>
                        </p>
                    )}
                    {(details.changeUsd > 0 || details.changeBs > 0) && (
                        <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                            <Receipt size={12} />Vuelto entregado: {details.changeUsd > 0 ? usd(details.changeUsd) : ''}
                            {details.changeBs > 0 ? `${details.changeUsd > 0 ? ' · ' : ''}${bs(details.changeBs)}` : ''}
                        </p>
                    )}
                </div>

                <div className="flex gap-2.5 pt-1">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 min-h-11 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold cursor-pointer transition-colors"
                    >
                        Cerrar
                    </button>
                    {canEdit && !isVoided && onVoid && (
                        <button
                            type="button"
                            data-testid="supervisor-detail-void"
                            onClick={() => onVoid(sale)}
                            className="flex-1 min-h-11 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                            <Ban size={15} />Anular venta
                        </button>
                    )}
                </div>
            </div>
        </Modal>
    );
}
