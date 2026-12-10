import { AlertTriangle, CheckCircle2, Clock, Monitor } from 'lucide-react';
import { hora } from './SupervisorPagination';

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
    };
    return labels[action] || action;
}

export default function SupervisorControlPanel({ data, canEdit = true, onResolveDiscrepancy, onResolveAllDiscrepancies }) {
    const devices = Array.isArray(data?.devices) ? data.devices : [];
    const discrepancies = Array.isArray(data?.discrepancies) ? data.discrepancies : [];
    const recentCommands = Array.isArray(data?.recentCommands) ? data.recentCommands : [];
    const pushedAt = data?.pushedAt || null;

    return (
        <div className="space-y-4" data-testid="supervisor-control-panel">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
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
                <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Última actualización</p>
                    <p className="text-sm font-black text-slate-800 dark:text-white mt-1 truncate">
                        {pushedAt ? hora(pushedAt) : 'En el local'}
                    </p>
                </div>
            </div>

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
