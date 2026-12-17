import { useCallback, useEffect, useState } from 'react';
import SplashScreenPlayer from '../remotion/SplashScreenPlayer';
import { getLocalISODate } from '../utils/dateHelpers';
import { NUBE_BRAND } from './brand';

/** Colores y textos de la animación de inicio oficial de Precios al Día. */
export const NUBE_SPLASH_BRAND = Object.freeze({
    primaryColor: NUBE_BRAND.themeColor, // #01696f
    secondaryColor: '#00494e',           // --color-primary-700
    title: 'PRECIOS AL DÍA',
    subtitle: 'ACTUALIZADO DONDE VAYAS',
});

const LAST_SPLASH_KEY = 'pda_last_splash_date';

// Se monta una sola vez, ante la puerta de acceso o directamente en la caja local.
export default function NubeSplash({ children, loading = false }) {
    const [splash, setSplash] = useState(() => {
        try {
            return { show: true, mode: localStorage.getItem(LAST_SPLASH_KEY) !== getLocalISODate() ? 'full' : 'express' };
        } catch {
            return { show: true, mode: 'express' };
        }
    });
    const hide = useCallback(() => setSplash((prev) => ({ ...prev, show: false })), []);

    useEffect(() => {
        if (splash.mode !== 'full') return;
        try { localStorage.setItem(LAST_SPLASH_KEY, getLocalISODate()); } catch { /* sin localStorage */ }
    }, [splash.mode]);

    useEffect(() => {
        if (!splash.show) return undefined;
        // Red de seguridad por si la animación no avisa al terminar.
        const timer = setTimeout(hide, loading ? 8000 : splash.mode === 'express' ? 2100 : 3600);
        const onKey = (e) => { if (e.key === 'Escape') hide(); };
        window.addEventListener('keydown', onKey);
        return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey); };
    }, [splash.show, splash.mode, loading, hide]);

    return (
        <>
            {children}
            {splash.show && (
                <div
                    onClick={hide}
                    className="fixed inset-0 z-[9999] cursor-pointer"
                    role="status"
                    aria-label={`Cargando ${NUBE_BRAND.name}`}
                >
                    <SplashScreenPlayer mode={splash.mode} loading={loading} onComplete={hide} />
                </div>
            )}
        </>
    );
}
