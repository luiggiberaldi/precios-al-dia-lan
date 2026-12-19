import { useState, useMemo } from 'react';
import { matchesSearch as matchesSearchFields } from '../../utils/searchMatch';
import { 
    TrendingDown, 
    Search, 
    X, 
    Package, 
    Lightbulb, 
    Car, 
    User, 
    Wrench, 
    FileText, 
    CreditCard, 
    Calendar,
    Filter,
    Wallet,
    ShoppingBag,
    Truck
} from 'lucide-react';
import { formatBs, formatCop } from '../../utils/calculatorUtils';
import { buildSupplierPeriodSummary, rangeLabel } from '../../utils/supplierReportRange';
import { storageService } from '../../utils/storageService';
import { getPaymentIcon, getPaymentLabel } from '../../config/paymentMethods';
import EmptyState from '../EmptyState';
import CustomSelect from '../CustomSelect';

const CATEGORY_META = {
    insumos: { label: 'Insumos', icon: Package, bgIcon: 'bg-blue-100 dark:bg-blue-900/30 text-blue-500 dark:text-blue-400' },
    servicios: { label: 'Servicios', icon: Lightbulb, bgIcon: 'bg-amber-100 dark:bg-amber-900/30 text-amber-500 dark:text-amber-400' },
    transporte: { label: 'Transporte', icon: Car, bgIcon: 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400' },
    nomina: { label: 'Nómina (Pagos/Adelantos)', icon: Wallet, bgIcon: 'bg-teal-100 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400' },
    autoconsumo: { label: 'Autoconsumo', icon: ShoppingBag, bgIcon: 'bg-violet-100 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400' },
    mercancia_personal: { label: 'Mercancía Personal', icon: User, bgIcon: 'bg-violet-100 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400' },
    personal: { label: 'Personal', icon: User, bgIcon: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-500 dark:text-emerald-400' },
    mantenimiento: { label: 'Mantenimiento', icon: Wrench, bgIcon: 'bg-rose-100 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400' },
    proveedor: { label: 'Proveedor', icon: Truck, bgIcon: 'bg-orange-100 dark:bg-orange-900/30 text-orange-500 dark:text-orange-400' },
    otros: { label: 'Otros', icon: FileText, bgIcon: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400' }
};

export default function ReportsExpensesTab({ 
    expensesList = [], 
    expensesUsd = 0, 
    expensesBs = 0, 
    bcvRate = 0, 
    copEnabled = false, 
    copPrimary = false,
    tasaCop = 0,
    suppliers = [],
    supplierInvoices = [],
    from = '',
    to = '',
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all'); // all, insumos, servicios, etc.

    const supplierPayments = useMemo(
        () => expensesList.filter((expense) => expense.tipo === 'PAGO_PROVEEDOR'),
        [expensesList],
    );
    const supplierSummary = useMemo(
        () => buildSupplierPeriodSummary({ suppliers, invoices: supplierInvoices, payments: supplierPayments, desde: from, hasta: to }),
        [suppliers, supplierInvoices, supplierPayments, from, to],
    );
    const handleSupplierPdf = async () => {
        const [allSales, { generateGlobalSuppliersPDF }] = await Promise.all([
            storageService.getItem('bodega_sales_v1', []),
            import('../../utils/supplierReportGenerator'),
        ]);
        await generateGlobalSuppliersPDF({
            suppliers,
            invoices: supplierInvoices,
            allSales,
            desde: from,
            hasta: to,
            bcvRate,
            tasaCop,
            copEnabled,
        });
    };

    // Calculate currency sums
    const totalExpensesCop = useMemo(() => {
        return expensesUsd * tasaCop;
    }, [expensesUsd, tasaCop]);

    // Group expenses by category
    const categoryBreakdown = useMemo(() => {
        const breakdown = {};
        
        // Initialize all categories
        Object.keys(CATEGORY_META).forEach(cat => {
            breakdown[cat] = { key: cat, totalUsd: 0, totalBs: 0, count: 0 };
        });

        expensesList.forEach(g => {
            const isProveedor = g.tipo === 'PAGO_PROVEEDOR';
            const isStaffGoods = g.isPayroll && g.isAutoconsumo;
            const cat = isProveedor ? 'proveedor' : (isStaffGoods ? 'mercancia_personal' : (g.isAutoconsumo ? 'autoconsumo' : (g.category || 'otros')));
            
            if (!breakdown[cat]) {
                breakdown[cat] = { key: cat, totalUsd: 0, totalBs: 0, count: 0 };
            }
            
            breakdown[cat].totalUsd += Math.abs(g.totalUsd || 0);
            breakdown[cat].totalBs += Math.abs(g.totalBs || 0);
            breakdown[cat].count += 1;
        });

        // Filter out categories with zero expenses and sort by highest total USD
        return Object.values(breakdown)
            .filter(c => c.totalUsd > 0)
            .sort((a, b) => b.totalUsd - a.totalUsd);
    }, [expensesList]);

    const [visibleCount, setVisibleCount] = useState(30);

    // Filtered expenses list
    const filteredExpenses = useMemo(() => {
        return expensesList.filter(g => {
            const isProveedor = g.tipo === 'PAGO_PROVEEDOR';
            const isStaffGoods = g.isPayroll && g.isAutoconsumo;
            const catKey = isProveedor ? 'proveedor' : (isStaffGoods ? 'mercancia_personal' : (g.isAutoconsumo ? 'autoconsumo' : (g.category || 'otros')));
            
            const matchesCategory = categoryFilter === 'all' || categoryFilter === catKey;
            
            const matchesSearch = matchesSearchFields([g.description, g.note, g.retiroReasonLabel, g.employeeName, g.actor, g.authorizedBy, CATEGORY_META[catKey]?.label], searchQuery);

            return matchesCategory && matchesSearch;
        });
    }, [expensesList, categoryFilter, searchQuery]);

    const maxCategoryTotal = useMemo(() => {
        if (categoryBreakdown.length === 0) return 1;
        return categoryBreakdown[0].totalUsd;
    }, [categoryBreakdown]);

    return (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {/* Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
                    <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 flex items-center justify-center mb-2">
                        <TrendingDown size={16} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Total Egresos</p>
                    <p className="text-xl md:text-2xl font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {copEnabled && copPrimary && tasaCop > 0 ? `${formatCop(totalExpensesCop)} COP` : `$${expensesUsd.toFixed(2)}`}
                    </p>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                        {copEnabled && tasaCop > 0 ? (
                            copPrimary ? `$${expensesUsd.toFixed(2)} · ${formatBs(expensesBs)} Bs` : `${formatCop(totalExpensesCop)} COP · ${formatBs(expensesBs)} Bs`
                        ) : `${formatBs(expensesBs)} Bs`} · {expensesList.length} mov.
                    </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-2">
                        <Package size={16} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Caja Chica</p>
                    <p className="text-xl md:text-2xl font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {(() => {
                            const cajaChicaUsd = expensesList
                                .filter(g => g.tipo === 'GASTO_INTERNO' && g.isAutoconsumo !== true)
                                .reduce((sum, g) => sum + Math.abs(g.totalUsd || 0), 0);
                            return `$${cajaChicaUsd.toFixed(2)}`;
                        })()}
                    </p>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">Gastos de dinero</p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
                    <div className="w-8 h-8 rounded-lg bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 flex items-center justify-center mb-2">
                        <Truck size={16} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Proveedores</p>
                    <p className="text-xl md:text-2xl font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {(() => {
                            const proveedoresUsd = expensesList.filter(g => g.tipo === 'PAGO_PROVEEDOR').reduce((sum, g) => sum + Math.abs(g.totalUsd || 0), 0);
                            return `$${proveedoresUsd.toFixed(2)}`;
                        })()}
                    </p>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">Pagos de mercancía</p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
                    <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-400 flex items-center justify-center mb-2">
                        <ShoppingBag size={16} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase">Retiros Mercancía</p>
                    <p className="text-xl md:text-2xl font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {(() => {
                            const retirosUsd = expensesList
                                .filter(g => g.tipo === 'GASTO_INTERNO' && g.isAutoconsumo === true)
                                .reduce((sum, g) => sum + Math.abs(g.totalUsd || 0), 0);
                            return `$${retirosUsd.toFixed(2)}`;
                        })()}
                    </p>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">Solo inventario · sin caja</p>
                </div>
            </div>

            <section data-testid="supplier-period-report" className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white">Compras y pagos a proveedores</h3>
                        <p className="text-xs text-slate-500 mt-1">{rangeLabel(from, to)} · Las compras usan la fecha de factura; los pagos, la fecha en que se registraron.</p>
                    </div>
                    <button type="button" onClick={handleSupplierPdf} className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
                        <FileText size={14} /> PDF de compras y pagos
                    </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-900/20 p-3">
                        <p className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-300">Compras (facturas)</p>
                        <p className="text-lg font-black text-slate-900 dark:text-white">${supplierSummary.totalInvoicesUsd.toFixed(2)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-900/20 p-3">
                        <p className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-300">Pagos hechos</p>
                        <p className="text-lg font-black text-slate-900 dark:text-white">-${supplierSummary.totalPaymentsUsd.toFixed(2)}</p>
                    </div>
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 p-3">
                        <p className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-300">Saldo pendiente actual (todos los períodos)</p>
                        <p className="text-lg font-black text-slate-900 dark:text-white">${supplierSummary.currentDebtUsd.toFixed(2)}</p>
                    </div>
                </div>
                <p className="text-[11px] text-slate-500">El saldo pendiente es al día de hoy y puede incluir deudas anteriores al rango. Compras y pagos se muestran aparte porque no necesariamente corresponden a las mismas facturas.</p>
                {supplierSummary.rows.length > 0 ? (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead><tr className="text-left text-slate-500 border-b dark:border-slate-800"><th className="py-2">Proveedor</th><th className="py-2 text-right">Compras</th><th className="py-2 text-right">Pagos</th><th className="py-2 text-right">Saldo actual</th></tr></thead>
                            <tbody>{supplierSummary.rows.map((row) => (
                                <tr key={row.supplierId || row.supplierName} className="border-b last:border-0 dark:border-slate-800"><td className="py-2 font-bold text-slate-700 dark:text-slate-200">{row.supplierName}</td><td className="py-2 text-right">${row.invoicesUsd.toFixed(2)}</td><td className="py-2 text-right">${row.paymentsUsd.toFixed(2)}</td><td className="py-2 text-right">${row.currentDebtUsd.toFixed(2)}</td></tr>
                            ))}</tbody>
                        </table>
                    </div>
                ) : <p className="text-xs text-slate-400">No hay compras ni pagos de proveedores en este rango.</p>}
            </section>

            {/* Layout Grid: Breakdown on left, Detailed List on right */}
            <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] 2xl:grid-cols-[380px_1fr] gap-5 items-start">
                
                {/* Left Card: Category Breakdown */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                    <h3 className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                        Distribución de Egresos
                    </h3>
                    
                    {categoryBreakdown.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-6">Sin distribución disponible</p>
                    ) : (
                        <div className="space-y-4">
                            {categoryBreakdown.map(({ key, totalUsd, totalBs, count }) => {
                                const meta = CATEGORY_META[key] || CATEGORY_META.otros;
                                const IconComp = meta.icon;
                                const pct = (totalUsd / maxCategoryTotal) * 100;
                                
                                return (
                                    <div key={key} className="space-y-1.5">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                                <div className={`w-5 h-5 rounded flex items-center justify-center text-[10px] ${meta.bgIcon}`}>
                                                    <IconComp size={11} />
                                                </div>
                                                {meta.label}
                                            </span>
                                            <span className="font-black text-slate-800 dark:text-white">
                                                ${totalUsd.toFixed(2)}
                                                <span className="text-[10px] font-normal text-slate-400 ml-1">({count})</span>
                                            </span>
                                        </div>
                                        <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                            <div 
                                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                                style={{ width: `${pct}%` }} 
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Right Area: List and Filters */}
                <div className="space-y-4">
                    {/* Filters Bar */}
                    <div className="flex flex-col sm:flex-row gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                        {/* Search Bar */}
                        <div className="flex-1 relative">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                placeholder="Buscar por concepto o nota..."
                                className="w-full pl-10 pr-11 py-2.5 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white text-xs font-bold transition-all focus:outline-none focus:ring-2 focus:ring-brand/35"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    aria-label="Limpiar búsqueda"
                                    className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                >
                                    <X size={16} />
                                </button>
                            )}
                        </div>

                        {/* Category Selector */}
                        <div className="flex items-center gap-2">
                            <Filter size={14} className="text-slate-400 shrink-0" />
                            <CustomSelect
                                value={categoryFilter}
                                onChange={setCategoryFilter}
                                ariaLabel="Filtrar por categoría"
                                className="min-w-[185px]"
                                buttonClassName="!px-3.5 !py-2.5 !rounded-xl !border-slate-200 dark:!border-slate-800 !bg-slate-50 dark:!bg-slate-900 !text-slate-800 dark:!text-white !text-xs !font-bold !shadow-none"
                                options={[
                                    { value: 'all', label: 'Todas las Categorías' },
                                    ...Object.entries(CATEGORY_META).map(([key, value]) => ({
                                        value: key,
                                        label: value.label,
                                    })),
                                ]}
                            />
                        </div>
                    </div>

                    {/* Expenses List */}
                    {filteredExpenses.length === 0 ? (
                        <div className="mt-4">
                            <EmptyState
                                icon={TrendingDown}
                                title="No se encontraron egresos"
                                description={expensesList.length === 0 
                                    ? "No hay gastos o egresos registrados en el rango de fechas seleccionado."
                                    : "Prueba ajustando los filtros de búsqueda o categoría."
                                }
                            />
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {filteredExpenses.slice(0, visibleCount).map(g => {
                                const d = new Date(g.timestamp);
                                const formattedDate = d.toLocaleString('es-VE', { 
                                    day: '2-digit', 
                                    month: 'short', 
                                    year: 'numeric',
                                    hour: '2-digit', 
                                    minute: '2-digit' 
                                });
                                
                                const isProveedor = g.tipo === 'PAGO_PROVEEDOR';
                                const isStaffGoods = g.isPayroll && g.isAutoconsumo;
                                const catKey = isProveedor ? 'proveedor' : (isStaffGoods ? 'mercancia_personal' : (g.isAutoconsumo ? 'autoconsumo' : (g.category || 'otros')));
                                const meta = CATEGORY_META[catKey] || CATEGORY_META.otros;
                                const IconComponent = meta.icon;
                                
                                const PaymentIcon = getPaymentIcon(g.paymentMethod) || CreditCard;

                                const formattedAmount = () => {
                                    if (g.payments && g.payments.length > 0) {
                                        const p = g.payments[0];
                                        if (p.currency === 'USD') return `$ ${Math.abs(p.amountUsd).toFixed(2)}`;
                                        if (p.currency === 'BS') return `Bs ${Math.abs(p.amountBs).toFixed(2)}`;
                                        if (p.currency === 'COP') return `$ ${Math.abs(p.amountCop).toLocaleString('es-CO')} COP`;
                                    }
                                    return `$ ${Math.abs(g.totalUsd || 0).toFixed(2)}`;
                                };

                                return (
                                    <div 
                                        key={g.id} 
                                        className="flex items-center justify-between p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800/80 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.bgIcon}`}>
                                                <IconComponent size={18} />
                                            </div>
                                            <div className="text-left min-w-0">
                                                <p className="text-xs font-black text-slate-800 dark:text-white truncate pr-2">
                                                    {g.description}
                                                </p>
                                                <div className="text-[10px] text-slate-400 dark:text-slate-500 font-bold mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded-md text-[9px] uppercase tracking-wider font-black">
                                                        {isProveedor ? 'Proveedor' : (g.isAutoconsumo && g.retiroReasonLabel ? g.retiroReasonLabel : meta.label)}
                                                    </span>
                                                    <span>·</span>
                                                    <span className="flex items-center gap-0.5">
                                                        <PaymentIcon size={10} className="shrink-0" />
                                                        {getPaymentLabel(g.paymentMethod) || g.paymentMethod}
                                                    </span>
                                                    <span>·</span>
                                                    <span>{formattedDate}</span>
                                                    {g.note && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="italic font-medium text-slate-400">"{g.note}"</span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        <span className="text-sm font-black text-rose-500 shrink-0 tabular-nums pl-4">
                                            -{formattedAmount()}
                                        </span>
                                    </div>
                                );
                            })}
                            {filteredExpenses.length > visibleCount && (
                                <div className="pt-2 flex justify-center">
                                    <button
                                        type="button"
                                        onClick={() => setVisibleCount(c => c + 30)}
                                        className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-brand hover:text-brand transition-colors shadow-sm"
                                    >
                                        Ver más gastos ({filteredExpenses.length - visibleCount} restantes)
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
