import { LayoutDashboard, Package, Users, Truck, SlidersHorizontal } from 'lucide-react';

export const PRIMARY_TABS = [
    { id: 'resumen', label: 'Resumen', icon: LayoutDashboard, defaultLeaf: 'hoy', testId: 'owner-primary-resumen' },
    { id: 'productos', label: 'Productos', icon: Package, defaultLeaf: 'productos', testId: 'owner-tab-productos' },
    { id: 'clientes', label: 'Clientes', icon: Users, defaultLeaf: 'clientes', testId: 'owner-tab-clientes' },
    { id: 'proveedores', label: 'Proveedores', icon: Truck, defaultLeaf: 'proveedores', testId: 'owner-tab-proveedores' },
    { id: 'control', label: 'Control', icon: SlidersHorizontal, defaultLeaf: 'control', testId: 'owner-tab-control' },
];

export const SUB_TABS = {
    resumen: [
        { id: 'hoy', label: 'Hoy', testId: 'owner-tab-hoy' },
        { id: 'ventas', label: 'Ventas', testId: 'owner-tab-ventas' },
        { id: 'cierres', label: 'Cierres', testId: 'owner-tab-cierres' },
    ],
    productos: [
        { id: 'productos', label: 'Catálogo', testId: 'owner-subtab-catalogo' },
        { id: 'inventario', label: 'Por sede', testId: 'owner-tab-inventario' },
    ],
    control: [
        { id: 'control', label: 'Cajas y órdenes', testId: 'owner-subtab-cajas' },
        { id: 'tasa', label: 'Tasa', testId: 'owner-tab-tasa-sub' },
        { id: 'diferencias', label: 'Diferencias', testId: 'owner-tab-diferencias' },
    ],
};

export function getPrimaryTabForLeaf(leaf) {
    if (leaf === 'hoy' || leaf === 'ventas' || leaf === 'cierres') return 'resumen';
    if (leaf === 'productos' || leaf === 'inventario') return 'productos';
    if (leaf === 'clientes') return 'clientes';
    if (leaf === 'proveedores') return 'proveedores';
    if (leaf === 'control' || leaf === 'tasa' || leaf === 'diferencias') return 'control';
    return 'resumen';
}

export default function SupervisorNav({ activeLeaf, discrepanciesCount = 0, sedesCount = 0, onSelectTab }) {
    const activePrimary = getPrimaryTabForLeaf(activeLeaf);
    const hideProductosSub = activePrimary === 'productos' && sedesCount === 1 && activeLeaf === 'productos';
    const subs = hideProductosSub ? null : (SUB_TABS[activePrimary] || null);

    return (
        <>
            <nav
                aria-label="Navegación Supervisor"
                data-testid="supervisor-primary-nav"
                className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-lg flex justify-around sm:static sm:z-auto sm:border-0 sm:shadow-sm sm:max-w-2xl sm:mx-auto sm:mt-3 sm:p-1 sm:rounded-2xl sm:bg-slate-200/60 sm:dark:bg-slate-900/60"
            >
                {PRIMARY_TABS.map(({ id, label, icon: Icon, defaultLeaf, testId }) => {
                    const selected = activePrimary === id;
                    const showBadge = id === 'control' && discrepanciesCount > 0;
                    return (
                        <button
                            key={id}
                            type="button"
                            onClick={() => onSelectTab(defaultLeaf)}
                            data-testid={testId}
                            className={`relative min-w-0 sm:shrink-0 min-h-12 sm:min-h-11 flex-1 py-1.5 sm:py-2 px-1 sm:px-3 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[10px] sm:text-xs font-black rounded-xl transition-all whitespace-nowrap cursor-pointer active:scale-95 ${
                                selected
                                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                        >
                            <span className="relative">
                                <Icon size={17} className={selected ? 'text-brand' : 'text-slate-400'} />
                                {showBadge && (
                                    <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" aria-hidden="true" />
                                )}
                            </span>
                            <span className="max-w-full truncate">{label}</span>
                        </button>
                    );
                })}
            </nav>

            {subs && (
                <div className="max-w-4xl mx-auto px-3 sm:px-4 pt-3">
                    <div
                        className="inline-flex flex-wrap max-w-full gap-1 rounded-2xl bg-slate-200/60 dark:bg-slate-900/70 p-1"
                        data-testid={`supervisor-subnav-${activePrimary}`}
                    >
                        {subs.map((sub) => {
                            const selected = activeLeaf === sub.id;
                            const showSubBadge = sub.id === 'diferencias' && discrepanciesCount > 0;
                            return (
                                <button
                                    key={sub.id}
                                    type="button"
                                    onClick={() => onSelectTab(sub.id)}
                                    data-testid={sub.testId}
                                    className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                                        selected
                                            ? 'bg-white dark:bg-slate-800 text-brand shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <span>{sub.label}</span>
                                    {showSubBadge && (
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                            {discrepanciesCount}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </>
    );
}
