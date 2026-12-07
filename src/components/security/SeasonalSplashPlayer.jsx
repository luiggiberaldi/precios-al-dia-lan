/**
 * Animación de entrada/recarga estacional (integrada con NubeSplash).
 *
 * Se activa automáticamente cuando la plantilla vigente define `theme.splash`.
 * Si el usuario desactiva las plantillas o no hay fecha especial, NubeSplash usa
 * el SplashScreenPlayer oficial de Remotion.
 */
import { useEffect } from 'react';
import NubeLogo from '../../nube/NubeLogo';
import SeasonalSnowCanvas from './SeasonalSnowCanvas';
import { SantaHatOverlay } from './SeasonalBackdrop';

const resolvePublicAsset = (file) => {
    if (!file) return null;
    const base = import.meta.env.BASE_URL || '/';
    return `${base}${String(file).replace(/^\/+/, '')}`;
};

export default function SeasonalSplashPlayer({ theme, mode = 'express', onComplete }) {
    useEffect(() => {
        if (!onComplete) return undefined;
        const durationMs = mode === 'full' ? 2500 : 1450;
        const timer = window.setTimeout(onComplete, durationMs);
        return () => window.clearTimeout(timer);
    }, [mode, onComplete]);

    const cornerSrc = resolvePublicAsset(theme?.cornerArt?.file);
    const greeting = theme?.splash?.greeting || theme?.greeting || '¡Feliz Navidad!';
    const style = theme?.greetingStyle || {};

    return (
        <div
            className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden select-none"
            data-testid="seasonal-splash-player"
            data-seasonal-splash={theme?.id || 'navidad'}
        >
            {/* Halos cálidos de fondo */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                <div className="absolute -top-[20%] -left-[10%] w-[460px] h-[460px] rounded-full blur-[120px] bg-orange-300/20 dark:bg-amber-600/14" />
                <div className="absolute -bottom-[20%] -right-[10%] w-[480px] h-[480px] rounded-full blur-[120px] bg-amber-300/20 dark:bg-amber-500/12" />
            </div>

            {/* Copos de nieve cozy suaves */}
            {theme?.particles?.variant && <SeasonalSnowCanvas variant={theme.particles.variant} />}

            {/* Ramitas sticker discretas en las esquinas */}
            {cornerSrc && (
                <>
                    <img
                        src={cornerSrc}
                        alt=""
                        draggable={false}
                        className="pointer-events-none absolute -top-2 -left-2 w-[135px] sm:w-[210px] opacity-85 dark:opacity-70 seasonal-splash-fade"
                    />
                    <img
                        src={cornerSrc}
                        alt=""
                        draggable={false}
                        className="pointer-events-none hidden sm:block absolute -top-2 -right-2 w-[185px] opacity-80 dark:opacity-65 -scale-x-100 seasonal-splash-fade"
                    />
                </>
            )}

            {/* Composición central animada */}
            <div className="relative z-10 flex flex-col items-center px-6 text-center">
                <div className="relative inline-flex items-center justify-center seasonal-splash-pop">
                    <NubeLogo className="h-16 sm:h-24 md:h-28 drop-shadow-md" />
                    {theme?.avatarAccessory === 'santa-hat' && (
                        <div className="seasonal-splash-hat absolute -top-5 -right-5 sm:-top-6 sm:-right-6">
                            <SantaHatOverlay className="!static !rotate-0" />
                        </div>
                    )}
                </div>

                {/* Separador dorado expansivo + saludo editorial */}
                <div className="mt-5 flex items-center justify-center gap-3">
                    <span
                        className={`seasonal-splash-line origin-right h-px w-10 sm:w-16 bg-gradient-to-r ${style.lineGradientLeft || 'from-transparent via-[#d99b38]/55 to-[#a22b29]/50'}`}
                        aria-hidden="true"
                    />
                    <span className="seasonal-splash-fade inline-flex items-center gap-2">
                        <svg width="11" height="11" viewBox="0 0 16 16" className={`${style.starClass || 'text-[#d99b38]'} shrink-0`} aria-hidden="true">
                            <path d="M8 0 Q8 8 16 8 Q8 8 8 16 Q8 8 0 8 Q8 8 8 0 Z" fill="currentColor" />
                        </svg>
                        <span
                            className={`italic text-xl sm:text-2xl leading-none tracking-[0.04em] ${style.textClass || 'text-[#7c2925] dark:text-amber-100'}`}
                            style={{ fontFamily: 'var(--font-display), Georgia, serif' }}
                        >
                            {greeting}
                        </span>
                        <svg width="11" height="11" viewBox="0 0 16 16" className={`${style.starClass || 'text-[#d99b38]'} shrink-0`} aria-hidden="true">
                            <path d="M8 0 Q8 8 16 8 Q8 8 8 16 Q8 8 0 8 Q8 8 8 0 Z" fill="currentColor" />
                        </svg>
                    </span>
                    <span
                        className={`seasonal-splash-line origin-left h-px w-10 sm:w-16 bg-gradient-to-l ${style.lineGradientRight || 'from-transparent via-[#d99b38]/55 to-[#a22b29]/50'}`}
                        aria-hidden="true"
                    />
                </div>
            </div>
        </div>
    );
}
