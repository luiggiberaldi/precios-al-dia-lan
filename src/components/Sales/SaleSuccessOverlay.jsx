import React, { useEffect } from 'react';
import { CornerDownLeft, Printer } from 'lucide-react';
import { useBrandLogo } from '../../utils/brandLogo';
import { StandaloneLogoAnimation } from '../../remotion/StandaloneLogoAnimation';
import { NUBE_SPLASH_BRAND } from '../../nube/NubeSplash';

const AUTO_CLOSE_MS = 2000;

/**
 * SaleSuccessOverlay — Confirmación rápida y animada de venta exitosa para PC.
 *
 * Muestra la animación del logo de Precios al Día (igual que al abrir la app, o el
 * logo personalizado si el negocio configuró marca blanca), "VENTA EXITOSA", el
 * número de ticket y el botón LISTO (ENTER). Se cierra automáticamente en 2s o al
 * instante con Enter, Espacio, Esc o clic para no frenar la caja.
 */
export default function SaleSuccessOverlay({ saleSuccess, onClose }) {
    const { logoSrc, isCustom } = useBrandLogo({ dark: true });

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

    const saleKey = saleSuccess.id || saleSuccess.saleNumber || 'sale';
    const saleNumber = saleSuccess.saleNumber
        ? `#${String(saleSuccess.saleNumber).padStart(7, '0')}`
        : (saleSuccess.id ? `#${String(saleSuccess.id).slice(0, 6).toUpperCase()}` : '#LISTO');

    return (
        <div
            role="status"
            aria-live="polite"
            aria-label="Venta exitosa"
            onClick={() => onClose?.()}
            className="fixed inset-0 z-[70] hidden lg:flex items-center justify-center bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150 select-none cursor-pointer"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="relative flex flex-col items-center text-center px-10 py-8 max-w-md"
            >
                {/* Halo ambiental sutil detrás de la confirmación */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-12 rounded-full opacity-35 blur-3xl"
                    style={{
                        background: 'radial-gradient(circle, rgba(52,211,153,0.45) 0%, rgba(110,168,255,0.28) 45%, transparent 72%)',
                    }}
                />

                {/* Logo animado (misma animación vectorial del splash al abrir la app) o marca blanca */}
                <div className="relative z-10 mb-5 flex items-center justify-center">
                    {isCustom ? (
                        <img
                            src={logoSrc}
                            alt="Logo del negocio"
                            className="h-20 max-w-[260px] object-contain drop-shadow-[0_10px_28px_rgba(0,0,0,0.5)] animate-sale-rise"
                        />
                    ) : (
                        <div role="img" aria-label="Precios al Día">
                            <StandaloneLogoAnimation
                                key={saleKey}
                                primaryColor="#6ea8ff"
                                secondaryColor="#34d399"
                                backgroundColor="transparent"
                                subtitleColor="#cbd5e1"
                                title={NUBE_SPLASH_BRAND.title}
                                subtitle={NUBE_SPLASH_BRAND.subtitle}
                                compact
                                mode="express"
                                loop={false}
                            />
                        </div>
                    )}
                </div>

                <h2
                    className="relative z-10 text-4xl font-black tracking-tight uppercase leading-none mb-2.5 drop-shadow-sm animate-sale-rise"
                    style={{ animationDelay: '160ms' }}
                >
                    <span className="text-white">VENTA </span>
                    <span className="text-emerald-400">EXITOSA</span>
                </h2>

                <div
                    className="relative z-10 flex items-center gap-2.5 text-xs font-bold tracking-[0.18em] text-slate-300 uppercase mb-6 tabular-nums animate-sale-rise"
                    style={{ animationDelay: '240ms' }}
                >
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
                    className="relative z-10 overflow-hidden px-7 py-3 rounded-xl bg-brand hover:bg-brand-dark text-white font-black text-sm tracking-wide flex items-center gap-2.5 shadow-xl shadow-brand/35 transition-all active:scale-95 animate-sale-rise"
                    style={{ animationDelay: '300ms', '--sale-close-ms': `${AUTO_CLOSE_MS}ms` }}
                >
                    <span>LISTO (ENTER)</span>
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/20">
                        <CornerDownLeft size={14} strokeWidth={2.5} />
                    </span>
                    {/* Barra sutil de autocierre */}
                    <span
                        key={saleKey}
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-white/45 animate-sale-countdown"
                    />
                </button>
            </div>
        </div>
    );
}
