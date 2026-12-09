import React, { useEffect, useMemo, useState } from 'react';
import { matchesSearch as matchesSearchFields } from '../../utils/searchMatch';
import { Truck, Plus, Search, CheckCircle2, Phone, FileText, AlertTriangle, ChevronRight } from 'lucide-react';
import { formatUsd, formatBs, formatCop } from '../../utils/calculatorUtils';
import { sumR, mulR } from '../../utils/dinero';
import EmptyState from '../EmptyState';
import SwipeableItem from '../SwipeableItem';
import PaginationBar from '../PaginationBar';
import { usePagination } from '../../hooks/usePagination';
import { SupplierReportRangeModal } from './SupplierModals';

export default function SuppliersList({
    suppliers,
    invoices = [],
    bcvRate,
    tasaCop,
    copEnabled,
    copPrimary,
    triggerHaptic,
    isAdmin,
    onAddSupplier,
    onSelectSupplier,
    onDeleteSupplier
}) {
    const [searchTerm, setSearchTerm] = useState('');
    const [filterType, setFilterType] = useState('all'); // 'all' | 'deuda' | 'vencidas'
    // Rango para reportes (YYYY-MM-DD local). Vacío = todo el historial.
    // Datos del selector de período del PDF global (null = cerrado).
    const [reportPicker, setReportPicker] = useState(null);

    const overdueSupplierIds = useMemo(() => {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const ids = new Set();
        const debtById = new Map(suppliers.map(s => [s.id, Number(s.deuda) || 0]));
        for (const inv of invoices || []) {
            if (!inv?.dueDate || !inv?.supplierId) continue;
            if ((debtById.get(inv.supplierId) || 0) <= 0.01) continue;
            if (inv.status === 'PAGADA' || inv.status === 'ANULADA') continue;
            const due = new Date(`${inv.dueDate}T12:00:00`);
            if (!Number.isNaN(due.getTime()) && due < todayStart) {
                ids.add(inv.supplierId);
            }
        }
        return ids;
    }, [invoices, suppliers]);

    const filteredSuppliers = suppliers.filter(s => {
        const matchesSearch = matchesSearchFields([s.name, s.phone, s.rif, s.documentId], searchTerm);
        if (!matchesSearch) return false;
        if (filterType === 'deuda') return s.deuda > 0.01;
        if (filterType === 'vencidas') return overdueSupplierIds.has(s.id);
        return true;
    });

    const totalDebtUsd = sumR(suppliers.map(s => s.deuda || 0));

    const {
        currentPage,
        totalPages,
        paginatedItems: paginatedSuppliers,
        goNext,
        goPrev,
        resetPage,
        hasNext,
        hasPrev,
        startIndex,
        endIndex,
        totalItems,
    } = usePagination(filteredSuppliers, 10);

    useEffect(() => {
        resetPage();
    }, [searchTerm, filterType]);

    return (
        <div className="flex flex-col h-full overflow-y-auto scrollbar-hide">
            {/* Banner de Cuentas por Pagar (Premium) */}
            <div className="px-3 sm:px-6 pt-3 shrink-0">
                <div className="bg-gradient-to-br from-brand to-brand-dark rounded-3xl p-5 text-white shadow-xl shadow-primary/20 relative overflow-hidden group">
                    <div className="absolute -top-10 -right-10 opacity-10 group-hover:scale-110 transition-transform duration-700">
                        <Truck size={160} />
                    </div>
                    <div className="relative z-10 flex justify-between items-start">
                        <div>
                            <p className="text-sm font-medium text-cyan-100/90 flex items-center gap-1.5 mb-1">
                                Cuentas por Pagar
                            </p>
                            <h3 className="text-4xl font-black font-mono tracking-tight">
                                {copEnabled && copPrimary && tasaCop > 0
                                    ? `${formatCop(mulR(totalDebtUsd, tasaCop))} COP`
                                    : `$${formatUsd(totalDebtUsd)}`}
                            </h3>
                            <div className="flex flex-col mt-1">
                                {copEnabled && copPrimary && tasaCop > 0 && <p className="text-sm font-bold font-mono text-cyan-100/90">${formatUsd(totalDebtUsd)}</p>}
                                {copEnabled && !copPrimary && tasaCop > 0 && <p className="text-sm font-bold font-mono text-cyan-100/90">{formatCop(mulR(totalDebtUsd, tasaCop))} COP</p>}
                                {bcvRate > 0 && <p className="text-sm font-bold font-mono text-cyan-100/90">{formatBs(mulR(totalDebtUsd, bcvRate))} Bs</p>}
                            </div>
                        </div>
                        {isAdmin && (
                            <button
                                onClick={() => { triggerHaptic && triggerHaptic(); onAddSupplier(); }}
                                className="bg-white hover:bg-cyan-50 text-brand-dark rounded-xl px-3 py-2 shadow-md active:scale-95 transition-all flex items-center gap-1.5 text-xs font-black whitespace-nowrap"
                            >
                                <Plus size={16} aria-hidden="true" />
                                Nuevo proveedor
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Búsqueda y Filtros (ocultos en primer día vacío para pantalla limpia) */}
            {suppliers.length > 0 && (
            <div className="mt-5 px-3 sm:px-6 shrink-0 flex flex-col gap-3">
                <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                    <input
                        type="text"
                        placeholder="Buscar proveedor..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl py-3.5 pl-11 pr-4 text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/50 shadow-sm"
                    />
                </div>
                {/* Filtros tipo Chips y Botón Reporte */}
                <div className="flex items-center justify-between gap-2 overflow-x-auto scrollbar-hide pb-1">
                    <div className="flex items-center gap-2">
                        <button 
                            onClick={() => { setFilterType('all'); triggerHaptic && triggerHaptic(); }}
                            className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors ${filterType === 'all' ? 'bg-brand text-white shadow-sm shadow-primary/30' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'}`}
                        >
                            Todos
                        </button>
                        <button 
                            onClick={() => { setFilterType('deuda'); triggerHaptic && triggerHaptic(); }}
                            className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'deuda' ? 'bg-red-500 text-white shadow-sm shadow-red-500/30' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'}`}
                        >
                            <div className={`w-2 h-2 rounded-full ${filterType === 'deuda' ? 'bg-white' : 'bg-red-500'}`}></div>
                            Con Deuda
                        </button>
                        {overdueSupplierIds.size > 0 && (
                            <button
                                onClick={() => { setFilterType('vencidas'); triggerHaptic && triggerHaptic(); }}
                                data-testid="suppliers-filter-vencidas"
                                className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'vencidas' ? 'bg-amber-600 text-white shadow-sm' : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'}`}
                            >
                                <AlertTriangle size={14} aria-hidden="true" />
                                Vencidas ({overdueSupplierIds.size})
                            </button>
                        )}
                    </div>

                    {suppliers.length > 0 && (
                        <button
                            onClick={async () => {
                                triggerHaptic && triggerHaptic();
                                try {
                                    const { storageService } = await import('../../utils/storageService');
                                    const allSales = await storageService.getItem('bodega_sales_v1', []);
                                    const payments = allSales.filter(sale => sale.tipo === 'PAGO_PROVEEDOR' && sale.status !== 'ANULADA');
                                    setReportPicker({ allSales, history: [...invoices, ...payments] });
                                } catch (e) {
                                    console.error('Error al preparar el reporte global de proveedores:', e);
                                }
                            }}
                            className="px-4 py-2 min-h-[40px] rounded-full text-sm font-bold bg-brand hover:bg-brand-dark text-white shadow-sm shadow-brand/20 flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                        >
                            <FileText size={14} /> Reporte Global
                        </button>
                    )}
                </div>
            </div>
            )}

            {/* Listado */}
            <div className="flex-1 space-y-3 mt-4 px-3 sm:px-6 pb-20 lg:pb-6">
                {suppliers.length === 0 ? (
                    <EmptyState
                        icon={Truck}
                        title="Sin Proveedores"
                        description="Registra a tus distribuidores y proveedores para llevar control de cuentas por pagar."
                        actionLabel={isAdmin ? 'Nuevo proveedor' : undefined}
                        onAction={isAdmin ? () => { triggerHaptic && triggerHaptic(); onAddSupplier(); } : undefined}
                    />
                ) : filteredSuppliers.length === 0 ? (
                    <EmptyState
                        icon={Search}
                        title="Sin resultados"
                        description={`No encontramos ningún proveedor con el término "${searchTerm}".`}
                        secondaryActionLabel="Limpiar Búsqueda"
                        onSecondaryAction={() => { setSearchTerm(''); triggerHaptic && triggerHaptic(); }}
                    />
                ) : (
                    <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {paginatedSuppliers.map(supplier => (
                        <SwipeableItem
                            key={supplier.id}
                            onDelete={isAdmin ? () => onDeleteSupplier && onDeleteSupplier(supplier) : undefined}
                            triggerHaptic={triggerHaptic}
                        >
                            <div 
                                onClick={() => { triggerHaptic && triggerHaptic(); onSelectSupplier(supplier); }}
                                className="bg-white dark:bg-slate-900 rounded-2xl px-4 py-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm transition-all active:scale-[0.98] flex items-center gap-3 relative cursor-pointer hover:border-brand/40 dark:hover:border-brand/50 group"
                            >
                                <div className="w-12 h-12 rounded-full bg-brand-dark dark:bg-brand-dark/20 group-hover:bg-brand-dark dark:group-hover:bg-brand-dark/40 flex items-center justify-center shrink-0 border border-surface-200 dark:border-surface-700 transition-colors">
                                    <span className="text-xl font-black text-white dark:text-brand">
                                        {supplier.name.charAt(0).toUpperCase()}
                                    </span>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-black text-slate-800 dark:text-white text-sm truncate">{supplier.name}</h3>
                                    <div className="flex items-center gap-2 mt-1">
                                        {supplier.documentId && (
                                            <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700">
                                                {supplier.documentId}
                                            </p>
                                        )}
                                        {supplier.phone && (
                                            <p className="text-[10px] text-slate-600 dark:text-slate-400 flex items-center gap-1 font-medium">
                                                <Phone size={10} /> {supplier.phone}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <div className="text-right shrink-0">
                                    {supplier.deuda > 0 ? (
                                        <>
                                            <p className={`text-sm font-black font-mono ${copEnabled && copPrimary ? 'text-amber-600 dark:text-amber-400' : 'text-red-500'} leading-tight`}>
                                                {copEnabled && copPrimary && tasaCop > 0
                                                    ? `-${formatCop(mulR(supplier.deuda, tasaCop))} COP`
                                                    : `-$${formatUsd(supplier.deuda)}`}
                                            </p>
                                            {copEnabled && copPrimary && <p className="text-[10px] font-bold font-mono text-red-600 dark:text-red-400">-${formatUsd(supplier.deuda)}</p>}
                                            {copEnabled && !copPrimary && tasaCop > 0 && <p className="text-[10px] font-bold font-mono text-red-600 dark:text-red-400">-{formatCop(mulR(supplier.deuda, tasaCop))} COP</p>}
                                            {bcvRate > 0 && <p className="text-[10px] font-bold font-mono text-red-600 dark:text-red-400">-{formatBs(mulR(supplier.deuda, bcvRate))} Bs</p>}
                                            {overdueSupplierIds.has(supplier.id) ? (
                                                <p className="text-[9px] font-black text-amber-800 bg-amber-100 dark:bg-amber-900/40 dark:text-amber-300 px-1.5 py-0.5 rounded inline-flex items-center gap-1 mt-0.5 uppercase tracking-wider">
                                                    <AlertTriangle size={9} aria-hidden="true" /> Vencida
                                                </p>
                                            ) : (
                                                <p className="text-[9px] font-bold text-red-500 bg-red-50 dark:bg-red-900/30 px-1.5 py-0.5 rounded inline-block mt-0.5 uppercase tracking-wider">Deuda</p>
                                            )}
                                        </>
                                    ) : (
                                        <p className="text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800/30 px-2 py-1 rounded-lg flex items-center gap-1">
                                            <CheckCircle2 size={12} className="text-emerald-500" /> Solvente
                                        </p>
                                    )}
                                </div>
                                <ChevronRight size={16} className="text-slate-300 shrink-0" aria-hidden="true" />
                            </div>
                        </SwipeableItem>
                    ))}
                    </div>
                    <PaginationBar
                        currentPage={currentPage}
                        totalPages={totalPages}
                        totalItems={totalItems}
                        startIndex={startIndex}
                        endIndex={endIndex}
                        onNext={goNext}
                        onPrev={goPrev}
                        hasNext={hasNext}
                        hasPrev={hasPrev}
                        label="proveedores"
                    />
                    </>
                )}
            </div>
            {reportPicker && (
                <SupplierReportRangeModal
                    supplierName="todos los proveedores"
                    historyData={reportPicker.history}
                    onClose={() => setReportPicker(null)}
                    onGenerate={async ({ desde, hasta }) => {
                        const { generateGlobalSuppliersPDF } = await import('../../utils/supplierReportGenerator');
                        await generateGlobalSuppliersPDF({
                            suppliers,
                            invoices,
                            allSales: reportPicker.allSales,
                            bcvRate,
                            tasaCop,
                            copEnabled,
                            desde,
                            hasta,
                        });
                        setReportPicker(null);
                    }}
                />
            )}
        </div>
    );
}
