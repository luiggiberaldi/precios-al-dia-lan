import React, { useEffect } from 'react';
import { CornerDownLeft, Printer } from 'lucide-react';
import { getLogoSrc } from '../../utils/brandLogo';

const AUTO_CLOSE_MS = 1400;

/**
 * SaleSuccessOverlay — Confirmación rápida de venta exitosa para PC.
 *
 * Muestra el logo de Precios al Día (o marca blanca configurada), "VENTA EXITOSA",
 * el número de ticket y un botón LISTO (ENTER). Se cierra automáticamente en 1.4s
 * o al instante con Enter, Esc o clic para no frenar la caja.
 */
export default function SaleSuccessOverlay({ saleSuccess, onClose }) {
    useEffect(() => {
        if (!saleSuccess) return undefined;

        const timer = setTimeout(() => {
            onClose?.();
        }, AUTO_CLOSE_MS);

        const handleKeyDown = (e) => {
            if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onClose?.();
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [saleSuccess, onClose]);

    if (!saleSuccess) return null;

    const logoSrc = getLogoSrc({ dark: true });
    const saleNumber = saleSuccess.saleNumber
        ? `#${String(saleSuccess.saleNumber).padStart(7, '0')}`
        : (saleSuccess.id ? `#${String(saleSuccess.id).slice(0, 6).toUpperCase()}` : '#LISTO');

    return (
        <div
            role="status"
            aria-live="polite"
            aria-label="Venta exitosa"
            onClick={() => onClose?.()}
            className="fixed inset-0 z-[70] hidden lg:flex items-center justify-center bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-150 select-none cursor-pointer"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="flex flex-col items-center text-center px-10 py-8 max-w-md animate-in zoom-in-95 duration-200"
            >
                <img
                    src={logoSrc}
                    alt="Precios al Día"
                    className="h-20 max-w-[260px] object-contain mb-5 drop-shadow-[0_10px_28px_rgba(0,0,0,0.5)]"
                />

                <h2 className="text-4xl font-black tracking-tight uppercase leading-none mb-2.5 drop-shadow-sm">
                    <span className="text-white">VENTA </span>
                    <span className="text-emerald-400">EXITOSA</span>
                </h2>

                <div className="flex items-center gap-2.5 text-xs font-bold tracking-[0.18em] text-slate-300 uppercase mb-6 tabular-nums">
                    <span>TICKET {saleNumber}</span>
                    {saleSuccess.autoPrint && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 tracking-normal normal-case font-semibold">
                            <Printer size={12} /> Imprimiendo…
                        </span>
                    )}
                </div>

                <button
                    type="button"
                    onClick={() => onClose?.()}
                    className="relative overflow-hidden px-7 py-3 rounded-xl bg-brand hover:bg-brand-dark text-white font-black text-sm tracking-wide flex items-center gap-2.5 shadow-xl shadow-brand/35 transition-all active:scale-95"
                >
                    <span>LISTO (ENTER)</span>
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/20">
                        <CornerDownLeft size={14} strokeWidth={2.5} />
                    </span>
                </button>
            </div>
        </div>
    );
}
