import React from 'react';
import { DollarSign, User, TrendingUp, Clock } from 'lucide-react';
import { formatBs } from '../../utils/calculatorUtils';

export default function CajaCerradaOverlay({
    cartCount = 0,
    onOpenApertura,
    usuarioActivo = null,
    effectiveRate = 0,
    rateMode = 'bcv',
    lastShift = null,
}) {
    const showBcvLabel = rateMode === 'bcv' || rateMode === 'euro';
    const lastShiftTime = lastShift?.timestamp
        ? (() => {
            try {
                const d = new Date(lastShift.timestamp);
                if (isNaN(d.getTime())) return null;
                return d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short' })
                    + ' · '
                    + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
            } catch {
                return null;
            }
        })()
        : null;

    return (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center animate-in fade-in slide-in-from-bottom-4 duration-500 overflow-y-auto min-h-0">
            <div className="w-20 h-20 sm:w-24 sm:h-24 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center mb-5 shadow-sm border-4 border-white dark:border-slate-900">
                <DollarSign size={40} className="text-emerald-500" />
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 mb-2 tracking-tight">
                Caja Cerrada
            </h2>
            <p className="text-slate-500 dark:text-slate-400 max-w-sm mb-5 text-sm leading-relaxed">
                Para comenzar a registrar ventas o escanear productos, primero debes aperturar la caja indicando el fondo inicial del turno.
            </p>

            {/* Contexto del turno antes de abrir */}
            {(usuarioActivo?.nombre || effectiveRate > 0 || lastShiftTime) && (
                <div
                    data-testid="caja-cerrada-context"
                    className="flex flex-wrap items-center justify-center gap-2 mb-6 max-w-md"
                >
                    {usuarioActivo?.nombre && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 shadow-2xs">
                            <User size={13} className="text-slate-400 shrink-0" />
                            <span>{usuarioActivo.nombre}</span>
                        </span>
                    )}
                    {effectiveRate > 0 && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-xs font-bold text-emerald-700 dark:text-emerald-400 shadow-2xs">
                            <TrendingUp size={13} className="text-emerald-500 shrink-0" />
                            <span>
                                {showBcvLabel ? `BCV ${formatBs(effectiveRate)} Bs` : `${formatBs(effectiveRate)} Bs`}
                            </span>
                        </span>
                    )}
                    {lastShiftTime && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 shadow-2xs">
                            <Clock size={13} className="text-slate-400 shrink-0" />
                            <span>Último turno: {lastShiftTime}</span>
                        </span>
                    )}
                </div>
            )}

            <button
                type="button"
                onClick={onOpenApertura}
                className="bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white px-8 md:px-10 py-3.5 md:py-4 rounded-2xl font-bold shadow-lg shadow-emerald-500/30 transition-all flex items-center gap-2.5 text-base md:text-lg"
            >
                <DollarSign size={22} />
                <span>Aperturar Caja Ahora</span>
            </button>
            {cartCount > 0 && (
                <p
                    data-testid="caja-cerrada-cart-note"
                    className="mt-6 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-800/40 px-4 py-2 rounded-xl"
                >
                    Nota: Tienes {cartCount} {cartCount === 1 ? 'producto' : 'productos'} en espera en el carrito.
                </p>
            )}
        </div>
    );
}
