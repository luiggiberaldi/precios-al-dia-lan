import { useEffect, useRef } from 'react';
import { RotateCw } from 'lucide-react';

export default function ManageStatus({ devices, summary, liveDeviceIds, currentDeviceId,
    onRefresh, refreshing, updatedAt, stale, section, onReview, paused }) {
    const refresh = useRef(onRefresh);
    useEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
    const lastUpdate = useRef(updatedAt);
    useEffect(() => { lastUpdate.current = updatedAt; }, [updatedAt]);
    const enabled = Boolean(onRefresh) && !paused && section !== 'empleados';
    useEffect(() => {
        if (!enabled) return;
        const update = () => {
            if (!document.hidden) refresh.current();
        };
        if (lastUpdate.current && Date.now() - lastUpdate.current >= 30000) update();
        const timer = setInterval(update, 30000);
        document.addEventListener('visibilitychange', update);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', update);
        };
    }, [enabled]);
    if (section === 'empleados') return null;
    const cajas = devices.filter(d => d.role === 'caja');
    const online = cajas.filter(d => d.id === currentDeviceId || liveDeviceIds?.includes(d.id)).length;
    const verified = Array.isArray(liveDeviceIds) && !stale;
    const missing = cajas.length - online;
    const names = cajas.filter(d => d.id !== currentDeviceId && !liveDeviceIds?.includes(d.id))
        .map(d => d.label || 'Caja ' + d.caja_letter).join(', ');
    const time = updatedAt && new Date(updatedAt).toLocaleString('es-VE', {
        timeZone: 'America/Caracas', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    return (
        <div className="space-y-2 mb-4">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600 dark:text-slate-300">
                <span>{time ? 'Último resumen recibido · ' + time : 'Actividad de las cajas'}</span>
                {onRefresh && <button type="button" onClick={() => onRefresh()} disabled={refreshing}
                    className="inline-flex gap-2 items-center min-h-[44px] px-3 font-bold text-brand rounded-xl hover:bg-brand/10 disabled:opacity-60">
                    <RotateCw size={15} className={refreshing ? 'animate-spin' : ''} />
                    {refreshing ? 'Actualizando…' : stale || !verified ? 'Reintentar' : 'Actualizar'}
                </button>}
            </div>
            {section === 'resumen' && <div className="grid grid-cols-3 gap-2">
                {[['En línea', verified ? online + ' de ' + cajas.length : '—'],
                    ['Sin señal', verified ? missing : '—'],
                    ['Turnos abiertos', !stale && summary ? summary.filter(r => r.caja_abierta).length : '—'],
                ].map(([label, count]) => <div key={label} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2 sm:p-4 flex flex-col gap-1">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</span>
                    <strong className="mt-auto text-xl tabular-nums text-slate-900 dark:text-white">{count}</strong>
                </div>)}
            </div>}
            {(stale || !verified || missing > 0) && <div role="status" className="flex flex-wrap items-center justify-between rounded-xl px-3 py-2 text-sm break-words bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                {stale ? (summary ? 'No se pudo actualizar. Mostramos el último resumen recibido.' : 'Resumen no disponible. Vuelve a intentarlo.')
                    : !verified ? 'Conexión sin verificar. Pueden faltar movimientos.'
                        : 'Sin señal: ' + names + '. Pueden faltar ventas, cobros y egresos.'}
                {section === 'resumen' && <button type="button" onClick={onReview} className="min-h-[44px] font-bold underline">Revisar equipos</button>}
            </div>}
        </div>
    );
}
