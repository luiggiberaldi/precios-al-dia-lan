import React, { useEffect, useMemo, useState } from 'react';
import { Calendar } from 'lucide-react';
import { Modal } from '../Modal';
import ReportsKardexTab from '../Reports/ReportsKardexTab';
import { getDateRange, getLocalISODate } from '../../utils/dateHelpers';

const RANGE_OPTIONS = [
    { id: 'today', label: 'Hoy' },
    { id: 'yesterday', label: 'Ayer' },
    { id: 'week', label: 'Esta Semana' },
    { id: 'month', label: 'Este Mes' },
    { id: 'lastMonth', label: 'Mes Anterior' },
    { id: 'custom', label: 'Personalizado' },
];

export default function InventoryMovementsModal({ isOpen, onClose, products = [], triggerHaptic }) {
    const [selectedRange, setSelectedRange] = useState('week');
    const [customFrom, setCustomFrom] = useState(() => getLocalISODate());
    const [customTo, setCustomTo] = useState(() => getLocalISODate());

    useEffect(() => {
        if (!isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    const { from, to } = useMemo(() => {
        if (selectedRange === 'custom') {
            const today = getLocalISODate();
            return { from: customFrom || today, to: customTo || today };
        }
        return getDateRange(selectedRange);
    }, [selectedRange, customFrom, customTo]);

    if (!isOpen) return null;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Movimientos de inventario"
            size="max-w-4xl"
        >
            <div className="space-y-4">
                {/* Selector de período */}
                <div className="space-y-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5">
                        {RANGE_OPTIONS.map((opt) => {
                            const active = selectedRange === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => { triggerHaptic?.(); setSelectedRange(opt.id); }}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                                        active
                                            ? 'bg-brand text-white border-brand shadow-sm'
                                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand/40'
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                    </div>

                    {selectedRange === 'custom' && (
                        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                            <div>
                                <label className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1 mb-1">
                                    <Calendar size={10} /> Desde
                                </label>
                                <input
                                    type="date"
                                    value={customFrom}
                                    max={customTo || getLocalISODate()}
                                    onChange={(e) => setCustomFrom(e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/30"
                                />
                            </div>
                            <div>
                                <label className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1 mb-1">
                                    <Calendar size={10} /> Hasta
                                </label>
                                <input
                                    type="date"
                                    value={customTo}
                                    min={customFrom}
                                    max={getLocalISODate()}
                                    onChange={(e) => setCustomTo(e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/30"
                                />
                            </div>
                        </div>
                    )}
                </div>

                {/* Contenido reutilizado de Movimientos (Kardex General + Exportar PDF) */}
                <ReportsKardexTab
                    from={from}
                    to={to}
                    products={products}
                    triggerHaptic={triggerHaptic}
                />
            </div>
        </Modal>
    );
}
