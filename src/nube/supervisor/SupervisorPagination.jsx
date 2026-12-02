import { useEffect, useRef } from 'react';

export const PAGE_SIZE = 40;

export const usd = (n) => `$${(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const bs = (n) => `${(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs`;
export const hora = (iso) => (iso ? new Date(iso).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function LoadMoreFooter({ shown, total, noun, testId, onLoadMore }) {
    const sentinelRef = useRef(null);
    const hasMore = shown < total;

    useEffect(() => {
        if (!hasMore || typeof IntersectionObserver === 'undefined') return undefined;
        const el = sentinelRef.current;
        if (!el) return undefined;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) onLoadMore();
            },
            { rootMargin: '200px' },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [hasMore, onLoadMore]);

    return (
        <div ref={sentinelRef} className="flex flex-col items-center gap-2 pt-2">
            <p className="text-[11px] font-bold text-slate-400" data-testid={`${testId}-count`}>
                Mostrando {shown} de {total} {noun}
            </p>
            {hasMore && (
                <button
                    type="button"
                    data-testid={testId}
                    onClick={onLoadMore}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs font-black text-brand cursor-pointer"
                >
                    Mostrar más {noun} ({Math.min(PAGE_SIZE, total - shown)} más)
                </button>
            )}
        </div>
    );
}
