import { useEffect, useState } from 'react';
import SplashScreenPlayer from '../remotion/SplashScreenPlayer';
import SeasonalSplashPlayer from '../components/security/SeasonalSplashPlayer';
import { useSeasonalTheme } from '../theme/seasonalThemes';
import { getLocalISODate } from '../utils/dateHelpers';
import { NUBE_BRAND } from './brand';

/** Colores y textos de la animación de inicio oficial de Precios al Día. */
export const NUBE_SPLASH_BRAND = Object.freeze({
    primaryColor: NUBE_BRAND.themeColor, // #01696f
    secondaryColor: '#00494e',           // --color-primary-700
    title: 'PRECIOS AL DÍA',
    subtitle: 'ACTUALIZADO DONDE VAYAS',
});

// En oscuro, el turquesa brillante de la marca (brand.css .dark) para que no se apague sobre el fondo.
const NUBE_SPLASH_BRAND_DARK = Object.freeze({ ...NUBE_SPLASH_BRAND, primaryColor: '#1ce2ee', secondaryColor: '#01696f' });
const isDarkTheme = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

const LAST_SPLASH_KEY = 'pda_last_splash_date';

/**
 * Animación de inicio de Precios al Día Nube.
 * Sale al abrir la app, encima de la puerta de cuenta/PIN, que va cargando debajo.
 * Igual que Bodega: completa en la primera apertura del día, corta en las demás;
 * se salta con un toque o con Esc.
 */
export default function NubeSplash({ children }) {
    const { theme: seasonalTheme } = useSeasonalTheme();
    const [splash, setSplash] = useState(() => {
        try {
            return { show: true, mode: localStorage.getItem(LAST_SPLASH_KEY) !== getLocalISODate() ? 'full' : 'express' };
        } catch {
            return { show: true, mode: 'express' };
        }
    });
    const hide = () => setSplash((prev) => ({ ...prev, show: false }));

    useEffect(() => {
        if (splash.mode !== 'full') return;
        try { localStorage.setItem(LAST_SPLASH_KEY, getLocalISODate()); } catch { /* sin localStorage */ }
    }, [splash.mode]);

    useEffect(() => {
        if (!splash.show) return undefined;
        // Red de seguridad por si la animación no avisa al terminar.
        const timer = setTimeout(hide, splash.mode === 'express' ? 1400 : 2800);
        const onKey = (e) => { if (e.key === 'Escape') hide(); };
        window.addEventListener('keydown', onKey);
        return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey); };
    }, [splash.show, splash.mode]);

    const hasSeasonalSplash = Boolean(seasonalTheme?.splash);

    return (
        <>
            {children}
            {splash.show && (
                <div
                    onClick={hide}
                    className={`fixed inset-0 z-[9999] ${hasSeasonalSplash ? (seasonalTheme.splash.bgClass || 'bg-[#fbfaf7] dark:bg-[#1a1917]') : 'bg-white dark:bg-[#1a1917]'} flex flex-col items-center justify-center cursor-pointer animate-in fade-in`}
                    role="status"
                    aria-label={`Cargando ${NUBE_BRAND.name}`}
                    title="Toca o presiona Esc para saltar"
                >
                    {hasSeasonalSplash ? (
                        <SeasonalSplashPlayer theme={seasonalTheme} mode={splash.mode} onComplete={hide} />
                    ) : (
                        <div className="w-full h-full max-w-xl max-h-[720px] flex items-center justify-center p-4">
                            <SplashScreenPlayer {...(isDarkTheme() ? NUBE_SPLASH_BRAND_DARK : NUBE_SPLASH_BRAND)} loop={false} mode={splash.mode} onComplete={hide} />
                        </div>
                    )}
                    <span className="absolute bottom-6 z-20 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase select-none pointer-events-none opacity-75">
                        Toca o presiona Esc para saltar
                    </span>
                </div>
            )}
        </>
    );
}
