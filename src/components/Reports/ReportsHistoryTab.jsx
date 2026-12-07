import { useState } from 'react';
import { LockIcon } from 'lucide-react';
import EmptyState from '../EmptyState';
import CierreHistoryCard from './CierreHistoryCard';

const CLOSINGS_PAGE_SIZE = 30;

/**
 * History tab — displays grouped "cierre de caja" cards for the selected
 * date range, or an empty state when there are none.
 */
export default function ReportsHistoryTab({ groupedClosings, bcvRate, products, copEnabled, copPrimary, tasaCop }) {
    const [visibleCount, setVisibleCount] = useState(CLOSINGS_PAGE_SIZE);
    const visibleClosings = groupedClosings.slice(0, visibleCount);
    const remaining = groupedClosings.length - visibleClosings.length;

    return (
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
            {groupedClosings.length > 0 ? (
                <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                {visibleClosings.map((cierre, idx) => (
                    <CierreHistoryCard
                        key={cierre.cierreId}
                        cierre={cierre}
                        correlativo={groupedClosings.length - idx}
                        bcvRate={bcvRate}
                        products={products}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        tasaCop={tasaCop}
                    />
                ))}
                </div>
                {remaining > 0 && (
                    <div className="mt-4 flex justify-center">
                        <button
                            type="button"
                            onClick={() => setVisibleCount(c => c + CLOSINGS_PAGE_SIZE)}
                            className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-brand hover:text-brand transition-colors shadow-sm"
                        >
                            Ver más cierres ({remaining} restantes)
                        </button>
                    </div>
                )}
                </>
            ) : (
                <div className="mt-8">
                    <EmptyState
                        icon={LockIcon}
                        title="Sin cierres de caja registrados"
                        description="No se encontraron operaciones de cierre en el rango de fechas seleccionado."
                    />
                </div>
            )}
        </div>
    );
}
