import { useCallback, useState } from 'react';
import { FileText, CheckCircle2, AlertTriangle } from 'lucide-react';
import { LoadMoreFooter, PAGE_SIZE, usd, bs, hora } from './SupervisorPagination';

export default function SupervisorClosuresPanel({ closures = [] }) {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const list = Array.isArray(closures) ? closures : [];
    const totalClosedUsd = list.reduce((sum, c) => sum + (Number(c.totalUsd) || 0), 0);
    const showMore = useCallback(() => setVisibleCount((n) => n + PAGE_SIZE), []);

    if (!list.length) {
        return (
            <p className="text-center py-10 text-sm font-bold text-slate-400" data-testid="supervisor-closures-empty">
                Todavía no hay cierres de caja registrados.
            </p>
        );
    }

    return (
        <div className="space-y-3" data-testid="supervisor-closures-panel">
            <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <p className="text-[11px] font-black uppercase text-slate-400 flex items-center gap-1.5">
                        <FileText size={13} className="text-brand" /> Cierres registrados
                    </p>
                    <p className="text-xl font-black text-slate-800 dark:text-white mt-1">{list.length}</p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <p className="text-[11px] font-black uppercase text-slate-400">Total cerrado</p>
                    <p className="text-xl font-black text-brand mt-1">{usd(totalClosedUsd)}</p>
                </div>
            </div>

            <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                {list.slice(0, visibleCount).map((c) => {
                    const hasDiff = c.diffUsd != null && Math.abs(c.diffUsd) >= 0.01;
                    return (
                        <li key={c.id} className="p-3.5 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="font-black text-sm text-slate-800 dark:text-white">
                                        {c.cierreNumber ? `Cierre #${c.cierreNumber}` : 'Cierre de caja'}
                                        {c.deviceLabel ? ` · ${c.deviceLabel}` : ''}
                                    </p>
                                    <p className="text-xs text-slate-400">
                                        {hora(c.timestamp)} · {c.cashier}{c.salesCount > 0 ? ` · ${c.salesCount} ítems/ventas` : ''}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className="font-black text-sm text-slate-800 dark:text-white">{usd(c.totalUsd)}</p>
                                    {c.totalBs > 0 && <p className="text-[11px] font-bold text-slate-400">{bs(c.totalBs)}</p>}
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {c.diffUsd != null && (
                                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                        hasDiff
                                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                    }`}>
                                        {hasDiff ? <AlertTriangle size={11} /> : <CheckCircle2 size={11} />}
                                        {hasDiff ? `Diferencia arqueo: ${usd(c.diffUsd)}` : 'Arqueo cuadrado'}
                                    </span>
                                )}
                                {c.profitUsd > 0 && (
                                    <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                        Ganancia: {usd(c.profitUsd)}
                                    </span>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            <LoadMoreFooter
                shown={Math.min(visibleCount, list.length)}
                total={list.length}
                noun="cierres"
                testId="supervisor-load-more-closures"
                onLoadMore={showMore}
            />
        </div>
    );
}
