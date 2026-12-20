import React, { useEffect } from 'react';
import { X, Keyboard } from 'lucide-react';

const SHORTCUT_GROUPS = [
    {
        title: 'Venta rápida',
        items: [
            { keys: ['F2', 'Enter'], action: 'Enfocar buscador', desc: 'Buscar o agregar producto' },
            { keys: ['F3'], action: 'Monto libre', desc: 'Agregar importe manual' },
            { keys: ['F9'], action: 'Procesar cobro', desc: 'Abre pago / confirma cobro' },
            { keys: ['F10'], action: 'Último ticket', desc: 'Reimprimir · En cobro: cobra e imprime' },
        ],
    },
    {
        title: 'Cesta',
        items: [
            { keys: ['↑', '↓'], action: 'Navegar cesta', desc: 'Mueve la selección verde' },
            { keys: ['+', '-'], action: 'Ajustar cantidad', desc: 'Suma o resta del ítem' },
            { keys: ['Supr'], action: 'Eliminar ítem', desc: 'Quita el seleccionado' },
            { keys: ['F4'], action: 'Vaciar cesta', desc: 'Pide confirmación' },
            { keys: ['F6'], action: 'Descuento', desc: 'Aplica rebaja a la venta' },
        ],
    },
    {
        title: 'Turno y ayuda',
        items: [
            { keys: ['F7'], action: 'Estacionar venta', desc: 'Guarda la cesta en espera' },
            { keys: ['F8'], action: 'Ventas en espera', desc: 'Recuperar cesta estacionada' },
            { keys: ['Esc'], action: 'Cerrar / Limpiar', desc: 'Cierra modal o limpia búsqueda' },
            { keys: ['?'], action: 'Esta ayuda', desc: 'Abre o cierra los atajos' },
        ],
    },
];

export default function KeyboardHelpModal({ isOpen, onClose }) {
    useEffect(() => {
        if (!isOpen) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopImmediatePropagation();
                onClose?.();
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div
            data-testid="keyboard-help-modal"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-sm animate-in fade-in"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Atajos de Teclado (PC)"
                className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
                    <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <div className="bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand p-1.5 rounded-lg">
                            <Keyboard size={18} />
                        </div>
                        Atajos de Teclado (PC)
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar atajos"
                        className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Content — compacto en 2 columnas para caber en laptop sin scroll */}
                <div className="p-4 max-h-[75vh] overflow-y-auto space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {SHORTCUT_GROUPS.map((group) => (
                            <div
                                key={group.title}
                                className={`rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3 space-y-1.5 ${
                                    group.title === 'Turno y ayuda' ? 'md:col-span-2' : ''
                                }`}
                            >
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1">
                                    {group.title}
                                </p>
                                <div className={`grid gap-1.5 ${group.title === 'Turno y ayuda' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                                    {group.items.map((s) => (
                                        <div
                                            key={s.action}
                                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800"
                                        >
                                            <div className="min-w-0">
                                                <div className="font-bold text-slate-700 dark:text-slate-200 text-xs leading-tight">
                                                    {s.action}
                                                </div>
                                                <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                                                    {s.desc}
                                                </div>
                                            </div>
                                            <div className="shrink-0 flex items-center gap-1">
                                                {s.keys.map((k) => (
                                                    <kbd
                                                        key={k}
                                                        className="min-w-[28px] text-center inline-block px-1.5 py-0.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md shadow-2xs text-[11px] font-mono font-extrabold text-slate-700 dark:text-slate-200"
                                                    >
                                                        {k}
                                                    </kbd>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 font-medium">
                        Pulsa <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300">Esc</kbd> para cerrar
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 min-h-[44px] bg-brand-light hover:bg-brand-light/80 dark:bg-brand/15 dark:hover:bg-brand/25 text-brand-dark dark:text-brand font-bold text-xs rounded-xl transition-colors cursor-pointer"
                    >
                        Entendido
                    </button>
                </div>
            </div>
        </div>
    );
}
