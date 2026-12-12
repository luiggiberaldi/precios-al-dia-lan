import { useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle, ClipboardCheck, ChevronDown, ChevronUp, Clock, EyeOff, Eye, Monitor, RefreshCw } from 'lucide-react';
import { hora, usd } from './SupervisorPagination';
import SupervisorPushCard from './SupervisorPushCard';
import { isSameLocalDay } from '../../services/inventoryCountService';
import { showToast } from '../../components/Toast';

const QUICK_REJECT_CHIPS = [
    'Recontar depósito',
    'Revisar mercancía abierta',
    'Faltó un estante',
];

function roleLabel(role) {
    if (role === 'principal') return 'Caja principal';
    if (role === 'caja') return 'Caja secundaria';
    if (role === 'consulta') return 'Consulta';
    if (role === 'supervisor') return 'Supervisor';
    return role || 'Equipo';
}

function commandLabel(action) {
    const labels = {
        save_product: 'Guardar producto',
        delete_product: 'Eliminar producto',
        adjust_stock: 'Ajuste de existencia',
        update_rate: 'Actualizar tasa',
        void_sale: 'Anular venta',
        customer_payment: 'Abono de cliente',
        resolve_discrepancy: 'Resolver diferencia',
        review_inventory_count: 'Revisar conteo',
    };
    return labels[action] || action;
}

export default function SupervisorControlPanel({ data, canEdit = true, onResolveDiscrepancy, onResolveAllDiscrepancies, onReviewCount }) {
    const devices = Array.isArray(data?.devices) ? data.devices : [];
    const discrepancies = Array.isArray(data?.discrepancies) ? data.discrepancies : [];
    const inventoryCounts = Array.isArray(data?.inventoryCounts) ? data.inventoryCounts : [];
    const recentCommands = Array.isArray(data?.recentCommands) ? data.recentCommands : [];
    const pushedAt = data?.pushedAt || null;

    const pendingCounts = inventoryCounts.filter((c) => c?.status === 'pending_review');
    const historyCounts = inventoryCounts.filter((c) => c?.status === 'approved' || c?.status === 'rejected');
    const reusableLists = inventoryCounts.filter((c) => c?.status === 'assigned');
    const reviewableCounts = [...pendingCounts, ...historyCounts];

    const [expandedCountId, setExpandedCountId] = useState(null);
    const [showAllItemsMap, setShowAllItemsMap] = useState({});
    const [reviewNotes, setReviewNotes] = useState({});
    const [reviewingId, setReviewingId] = useState(null);

    const handleReview = async (cnt, decision) => {
        if (!onReviewCount || reviewingId) return;
        setReviewingId(cnt.id);
        try {
            await onReviewCount({
                countId: cnt.id,
                decision,
                reviewNote: reviewNotes[cnt.id] || '',
            });
            showToast(
                decision === 'approve'
                    ? `Conteo «${cnt.title || 'Conteo'}» aprobado · se aplicará la diferencia en caja`
                    : `Conteo «${cnt.title || 'Conteo'}» rechazado · se pidió recuento`,
                decision === 'approve' ? 'success' : 'info',
            );
        } catch (err) {
            showToast(err?.message || 'No se pudo enviar la revisión del conteo', 'error');
        } finally {
            setReviewingId(null);
        }
    };

    const countStatusMeta = (status) => {
        if (status === 'approved') return { label: 'Aprobado', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' };
        if (status === 'rejected') return { label: 'Rechazado', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' };
        if (status === 'assigned') return { label: 'Asignado', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' };
        return { label: 'Pendiente', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' };
    };

    return (
        <div className="space-y-4" data-testid="supervisor-control-panel">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Conteos pendientes</p>
                    <p className={`text-lg font-black mt-0.5 tabular-nums ${pendingCounts.length > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {pendingCounts.length}
                    </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Cajas activas</p>
                    <p className="text-lg font-black text-slate-800 dark:text-white mt-0.5 tabular-nums">{devices.length}</p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Diferencias</p>
                    <p className={`text-lg font-black mt-0.5 tabular-nums ${discrepancies.length > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {discrepancies.length}
                    </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Última actualización</p>
                    <p className="text-sm font-black text-slate-800 dark:text-white mt-1 truncate">
                        {pushedAt ? hora(pushedAt) : 'En el local'}
                    </p>
                </div>
            </div>

            {/* BLOQUE PRIORITARIO: Conteos de mercancía (pendientes primero + aprobar/rechazar + listas reutilizables) */}
            <div className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 space-y-3 ${
                pendingCounts.length > 0
                    ? 'border-amber-200 dark:border-amber-800/60 shadow-xs'
                    : 'border-slate-100 dark:border-slate-800'
            }`} data-testid="supervisor-control-counts">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                        <ClipboardCheck size={16} className="text-brand" />
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                            Conteos de mercancía ({reviewableCounts.length})
                        </h3>
                        {pendingCounts.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                                {pendingCounts.length} por revisar
                            </span>
                        )}
                    </div>
                </div>

                {reviewableCounts.length > 0 ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {reviewableCounts.map((cnt) => {
                            const st = countStatusMeta(cnt.status);
                            const expanded = expandedCountId === cnt.id;
                            const isPending = cnt.status === 'pending_review';
                            const sum = cnt.summary || {};
                            const items = Array.isArray(cnt.items) ? cnt.items : [];
                            const diffItems = items.filter((it) => Math.abs(Number(it.diffQty) || 0) >= 0.0005);
                            const hasDiffs = diffItems.length > 0 && diffItems.length < items.length;
                            const showingAll = Boolean(showAllItemsMap[cnt.id]);
                            const visibleItems = (hasDiffs && !showingAll) ? diffItems : items;
                            const netDiff = Number(sum.netDiffUnits) || 0;
                            const netCost = Number(sum.netDiffCostUsd) || 0;
                            const isBusy = reviewingId === cnt.id;
                            return (
                                <li key={cnt.id} className="py-2.5 space-y-2.5" data-testid={`supervisor-count-row-${cnt.id}`}>
                                    <button
                                        type="button"
                                        onClick={() => setExpandedCountId(expanded ? null : cnt.id)}
                                        className="w-full text-left flex items-start justify-between gap-2 cursor-pointer"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-xs font-black text-slate-800 dark:text-white break-words">{cnt.title || 'Conteo'}</span>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${st.cls}`}>{st.label}</span>
                                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                    {cnt.mode === 'blind' ? <EyeOff size={10} /> : <Eye size={10} />}
                                                    {cnt.mode === 'blind' ? 'Ciego' : 'Visible'}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                {cnt.countedBy?.name ? `Contó: ${cnt.countedBy.name}` : `Creado por: ${cnt.createdBy?.name || '—'}`}
                                                {' · '}
                                                {hora(cnt.submittedAt || cnt.createdAt)}
                                                {' · '}
                                                {sum.countedItems ?? items.length}/{sum.totalItems ?? items.length} art.
                                            </p>
                                            <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] font-bold">
                                                {(sum.shortageItems || 0) > 0 && (
                                                    <span className="text-rose-600 dark:text-rose-400">{sum.shortageItems} faltante(s)</span>
                                                )}
                                                {(sum.surplusItems || 0) > 0 && (
                                                    <span className="text-emerald-600 dark:text-emerald-400">{sum.surplusItems} sobrante(s)</span>
                                                )}
                                                {(sum.shortageItems || 0) === 0 && (sum.surplusItems || 0) === 0 && (sum.countedItems || 0) > 0 && (
                                                    <span className="text-emerald-600 dark:text-emerald-400">Todo cuadra exacto</span>
                                                )}
                                                {netDiff !== 0 && (
                                                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                                        Dif: {netDiff > 0 ? `+${netDiff}` : netDiff} uds{netCost !== 0 ? ` (${netCost > 0 ? '+' : '-'}${usd(Math.abs(netCost))})` : ''}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <span className="text-slate-400 shrink-0 pt-0.5">
                                            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                        </span>
                                    </button>
                                    {expanded && items.length > 0 && (
                                        <div className="space-y-2">
                                            {hasDiffs && (
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[10px] font-bold text-slate-500">
                                                        {showingAll ? `Mostrando todos (${items.length})` : `Mostrando solo con diferencia (${diffItems.length} de ${items.length})`}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        data-testid={`supervisor-count-toggle-diffs-${cnt.id}`}
                                                        onClick={() => setShowAllItemsMap((prev) => ({ ...prev, [cnt.id]: !showingAll }))}
                                                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-black text-brand cursor-pointer"
                                                    >
                                                        {showingAll ? `Solo diferencias (${diffItems.length})` : `Ver todos (${items.length})`}
                                                    </button>
                                                </div>
                                            )}
                                            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 overflow-hidden">
                                                <table className="w-full text-[11px]">
                                                    <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-500 font-black">
                                                        <tr>
                                                            <th className="text-left px-2.5 py-1.5">Artículo</th>
                                                            <th className="text-right px-2 py-1.5">Sistema</th>
                                                            <th className="text-right px-2 py-1.5">Contado</th>
                                                            <th className="text-right px-2.5 py-1.5">Dif.</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                                                        {visibleItems.map((it) => {
                                                            const diff = Number(it.diffQty) || 0;
                                                            return (
                                                                <tr key={it.productId}>
                                                                    <td className="px-2.5 py-1.5 font-bold text-slate-700 dark:text-slate-200 break-words leading-snug">{it.name}</td>
                                                                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">{it.expectedQty}</td>
                                                                    <td className="px-2 py-1.5 text-right font-mono tabular-nums font-black text-slate-800 dark:text-white whitespace-nowrap">
                                                                        {it.countedQty === null || it.countedQty === undefined ? '—' : it.countedQty}
                                                                    </td>
                                                                    <td className={`px-2.5 py-1.5 text-right font-mono tabular-nums font-black whitespace-nowrap ${
                                                                        diff < 0 ? 'text-rose-600' : diff > 0 ? 'text-emerald-600' : 'text-slate-400'
                                                                    }`}>
                                                                        {it.countedQty === null || it.countedQty === undefined ? '—' : (diff > 0 ? `+${diff}` : diff)}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                                {(cnt.note || cnt.reviewNote) && (
                                                    <div className="px-2.5 py-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 space-y-0.5">
                                                        {cnt.note && <p><strong>Nota:</strong> {cnt.note}</p>}
                                                        {cnt.reviewNote && <p><strong>Revisión:</strong> {cnt.reviewNote}</p>}
                                                    </div>
                                                )}
                                            </div>

                                            {isPending && canEdit && onReviewCount && (
                                                <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/50 space-y-2">
                                                    <div className="flex flex-wrap gap-1">
                                                        {QUICK_REJECT_CHIPS.map((chip) => (
                                                            <button
                                                                key={chip}
                                                                type="button"
                                                                onClick={() => setReviewNotes((prev) => ({ ...prev, [cnt.id]: chip }))}
                                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                                                    reviewNotes[cnt.id] === chip
                                                                        ? 'bg-amber-600 text-white border-amber-600'
                                                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                                }`}
                                                            >
                                                                {chip}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <input
                                                        type="text"
                                                        placeholder="Nota de revisión (opcional)..."
                                                        value={reviewNotes[cnt.id] || ''}
                                                        onChange={(e) => setReviewNotes((prev) => ({ ...prev, [cnt.id]: e.target.value }))}
                                                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-brand"
                                                    />
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <button
                                                            type="button"
                                                            data-testid={`supervisor-count-reject-${cnt.id}`}
                                                            disabled={isBusy}
                                                            onClick={() => handleReview(cnt, 'reject')}
                                                            className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                                        >
                                                            <XCircle size={14} /> Rechazar / Recontar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid={`supervisor-count-approve-${cnt.id}`}
                                                            disabled={isBusy}
                                                            onClick={() => handleReview(cnt, 'approve')}
                                                            className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center justify-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
                                                        >
                                                            <CheckCircle2 size={14} /> {isBusy ? 'Enviando…' : 'Aprobar y actualizar'}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className="text-xs text-slate-400">Todavía no hay conteos enviados para revisar.</p>
                )}

                {reusableLists.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2" data-testid="supervisor-reusable-lists">
                        <div className="flex items-center gap-1.5">
                            <RefreshCw size={13} className="text-brand" />
                            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                                Listas reutilizables ({reusableLists.length})
                            </h4>
                        </div>
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                            {reusableLists.map((lst) => {
                                const doneToday = isSameLocalDay(lst.lastCountedAt);
                                const lastBy = lst.lastCountedBy?.name || 'Equipo';
                                const badgeText = !lst.lastCountedAt
                                    ? 'Sin conteos aún'
                                    : doneToday && lst.lastCountStatus === 'approved'
                                        ? `Contada hoy · ${hora(lst.lastCountedAt)} (${lastBy})`
                                        : doneToday && lst.lastCountStatus === 'pending_review'
                                            ? `Enviada hoy · ${hora(lst.lastCountedAt)} (${lastBy})`
                                            : doneToday && lst.lastCountStatus === 'rejected'
                                                ? 'Rechazada hoy · Volver a contar'
                                                : `Último: ${hora(lst.lastCountedAt)} (${lastBy})`;
                                const badgeCls = !lst.lastCountedAt
                                    ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                    : doneToday && lst.lastCountStatus === 'approved'
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                        : doneToday && lst.lastCountStatus === 'pending_review'
                                            ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                            : doneToday && lst.lastCountStatus === 'rejected'
                                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
                                return (
                                    <li key={lst.id} className="py-2 flex items-center justify-between gap-2 text-xs flex-wrap">
                                        <div className="min-w-0">
                                            <p className="font-black text-slate-800 dark:text-white">{lst.title}</p>
                                            <p className="text-[10px] text-slate-500">{(lst.items || []).length} artículos</p>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${badgeCls}`}>
                                            {badgeText}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}
            </div>

            <SupervisorPushCard />

            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-control-devices">
                <div className="flex items-center gap-2">
                    <Monitor size={16} className="text-brand" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Dispositivos vinculados</h3>
                </div>
                {devices.length > 0 ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {devices.map((dev) => (
                            <li key={dev.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="min-w-0 flex-1">
                                    <p className="font-black text-slate-800 dark:text-white truncate">{dev.label || dev.id}</p>
                                    <p className="text-[11px] text-slate-400 truncate">{roleLabel(dev.role)}</p>
                                </div>
                                <span className="text-[11px] font-bold text-slate-500 shrink-0">
                                    {dev.last_seen_at ? `Visto ${hora(dev.last_seen_at)}` : 'Registrado'}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-xs text-slate-400">No hay dispositivos registrados todavía.</p>
                )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-control-commands">
                <div className="flex items-center gap-2">
                    <Clock size={16} className="text-brand" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Cambios enviados a la caja</h3>
                </div>
                {recentCommands.length > 0 ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {recentCommands.slice(0, 15).map((cmd) => (
                            <li key={cmd.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-700 dark:text-slate-200 truncate">{commandLabel(cmd.action)}</p>
                                    {cmd.error && <p className="text-[11px] text-rose-600 truncate">{cmd.error}</p>}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {(() => {
                                        const isOk = cmd.status === 'done' || cmd.status === 'applied';
                                        const isErr = cmd.status === 'error' || cmd.status === 'failed';
                                        return (
                                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                                isOk
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700'
                                                    : isErr
                                                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700'
                                                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700'
                                            }`}>
                                                {isOk ? 'Aplicado' : isErr ? 'Error' : 'Pendiente'}
                                            </span>
                                        );
                                    })()}
                                    <span className="text-[11px] text-slate-400">{hora(cmd.created_at)}</span>
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-xs text-slate-400">Sin cambios pendientes por aplicar.</p>
                )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-2.5" data-testid="supervisor-control-discrepancies">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        {discrepancies.length > 0 ? (
                            <AlertTriangle size={16} className="text-amber-500" />
                        ) : (
                            <CheckCircle2 size={16} className="text-emerald-600" />
                        )}
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Diferencias de inventario pendientes</h3>
                    </div>
                    {canEdit && onResolveAllDiscrepancies && discrepancies.length > 1 && (
                        <button
                            type="button"
                            data-testid="supervisor-control-resolve-all"
                            onClick={() => onResolveAllDiscrepancies(discrepancies)}
                            className="px-3 py-1.5 rounded-xl bg-brand/10 hover:bg-brand/20 text-brand text-xs font-black shrink-0 cursor-pointer"
                        >
                            Resolver todas ({discrepancies.length})
                        </button>
                    )}
                </div>
                {discrepancies.length > 0 ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {discrepancies.map((d) => (
                            <li key={d.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                                <div className="min-w-0 flex-1">
                                    <p className="font-black text-slate-800 dark:text-white truncate">{d.name}</p>
                                    <p className="text-[11px] text-slate-500 break-words">
                                        Vendidos {Number(d.sold_qty)} cuando había {Number(d.expected_qty)} · {hora(d.created_at)}
                                    </p>
                                </div>
                                {canEdit && onResolveDiscrepancy && (
                                    <button
                                        type="button"
                                        data-testid={`supervisor-control-resolve-${d.id}`}
                                        onClick={() => onResolveDiscrepancy(d)}
                                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black shrink-0 cursor-pointer"
                                    >
                                        Resolver
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-xs text-slate-400">Todo el inventario cuadra sin diferencias.</p>
                )}
            </div>
        </div>
    );
}
