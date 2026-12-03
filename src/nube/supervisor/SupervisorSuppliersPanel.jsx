import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Truck, ShoppingBag, Search } from 'lucide-react';
import { LoadMoreFooter, PAGE_SIZE, usd, hora } from './SupervisorPagination';

const INPUT = 'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand';

export default function SupervisorSuppliersPanel({ data, search, onSearchChange }) {
    const [subTab, setSubTab] = useState('proveedores'); // proveedores | compras
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const deferredSearch = useDeferredValue(search);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [subTab, deferredSearch]);

    const suppliers = useMemo(() => (Array.isArray(data?.suppliers) ? data.suppliers : []), [data]);
    const purchases = useMemo(() => (Array.isArray(data?.purchases) ? data.purchases : []), [data]);
    const totalDebtUsd = Number(data?.totalDebtUsd) || 0;
    const debtorsCount = useMemo(() => suppliers.filter((s) => s.debtUsd > 0).length, [suppliers]);

    const filteredSuppliers = useMemo(() => {
        const q = String(deferredSearch || '').trim().toLowerCase();
        if (!q) return suppliers;
        return suppliers.filter((s) => (s.searchText ?? String(s.name || '').toLowerCase()).includes(q));
    }, [suppliers, deferredSearch]);

    const filteredPurchases = useMemo(() => {
        const q = String(deferredSearch || '').trim().toLowerCase();
        if (!q) return purchases;
        return purchases.filter((p) => (p.searchText ?? String(p.supplierName || '').toLowerCase()).includes(q));
    }, [purchases, deferredSearch]);

    const showMore = useCallback(() => setVisibleCount((n) => n + PAGE_SIZE), []);

    return (
        <div className="space-y-3" data-testid="supervisor-suppliers-panel">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Por pagar</p>
                    <p className="text-lg font-black text-rose-600 mt-0.5 tabular-nums truncate">{usd(totalDebtUsd)}</p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Con deuda</p>
                    <p className="text-lg font-black text-slate-800 dark:text-white mt-0.5 tabular-nums">{debtorsCount}</p>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3 min-w-0">
                    <p className="text-[10px] font-black uppercase text-slate-400 truncate">Compras rec.</p>
                    <p className="text-lg font-black text-brand mt-0.5 tabular-nums">{purchases.length}</p>
                </div>
            </div>

            <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                    type="button"
                    data-testid="supervisor-suppliers-tab"
                    onClick={() => setSubTab('proveedores')}
                    className={`flex-1 py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer ${
                        subTab === 'proveedores' ? 'bg-white dark:bg-slate-900 text-brand shadow-sm' : 'text-slate-500'
                    }`}
                >
                    <Truck size={14} /> Proveedores ({suppliers.length})
                </button>
                <button
                    type="button"
                    data-testid="supervisor-purchases-tab"
                    onClick={() => setSubTab('compras')}
                    className={`flex-1 py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer ${
                        subTab === 'compras' ? 'bg-white dark:bg-slate-900 text-brand shadow-sm' : 'text-slate-500'
                    }`}
                >
                    <ShoppingBag size={14} /> Compras ({purchases.length})
                </button>
            </div>

            <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                    type="search"
                    value={search}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder={subTab === 'proveedores' ? 'Buscar proveedor o RIF…' : 'Buscar compra por proveedor…'}
                    className={`${INPUT} pl-9`}
                    data-testid="supervisor-suppliers-search"
                />
            </div>

            {subTab === 'proveedores' ? (
                filteredSuppliers.length ? (
                    <>
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                            {filteredSuppliers.slice(0, visibleCount).map((s) => (
                                <li key={s.id} className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                                    <div className="min-w-0">
                                        <p className="font-bold text-slate-800 dark:text-white truncate">{s.name}</p>
                                        {(s.phone || s.rif) && (
                                            <p className="text-xs text-slate-400 truncate">
                                                {[s.rif, s.phone].filter(Boolean).join(' · ')}
                                            </p>
                                        )}
                                    </div>
                                    <span className={`font-black shrink-0 ${s.debtUsd > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                        {s.debtUsd > 0 ? `Debe ${usd(s.debtUsd)}` : 'Al día'}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <LoadMoreFooter
                            shown={Math.min(visibleCount, filteredSuppliers.length)}
                            total={filteredSuppliers.length}
                            noun="proveedores"
                            testId="supervisor-load-more-suppliers"
                            onLoadMore={showMore}
                        />
                    </>
                ) : (
                    <p className="text-center py-8 text-sm font-bold text-slate-400">No hay proveedores registrados.</p>
                )
            ) : filteredPurchases.length ? (
                <>
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
                        {filteredPurchases.slice(0, visibleCount).map((p) => (
                            <li key={p.id} className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-800 dark:text-white truncate">{p.supplierName}</p>
                                    <p className="text-xs text-slate-400 truncate">
                                        {hora(p.date)}{p.itemsCount > 0 ? ` · ${p.itemsCount} ítems` : ''}{p.note ? ` · ${p.note}` : ''}
                                    </p>
                                </div>
                                <span className="font-black text-slate-800 dark:text-white shrink-0">{usd(p.totalUsd)}</span>
                            </li>
                        ))}
                    </ul>
                    <LoadMoreFooter
                        shown={Math.min(visibleCount, filteredPurchases.length)}
                        total={filteredPurchases.length}
                        noun="compras"
                        testId="supervisor-load-more-purchases"
                        onLoadMore={showMore}
                    />
                </>
            ) : (
                <p className="text-center py-8 text-sm font-bold text-slate-400">Todavía no hay compras registradas.</p>
            )}
        </div>
    );
}
