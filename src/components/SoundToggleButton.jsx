import { Volume2, VolumeX } from 'lucide-react';
import { useSounds } from '../hooks/useSounds';

/**
 * Botón discreto de silencio / activación de sonidos de caja.
 * Guarda la preferencia en localStorage y mantiene sincronizados todos los controles.
 */
export default function SoundToggleButton({
    className = '',
    iconSize = 18,
    showLabel = false,
    triggerHaptic,
}) {
    const { muted, toggleMuted } = useSounds();

    const handleClick = () => {
        triggerHaptic?.();
        toggleMuted();
    };

    const label = muted ? 'Sonido silenciado' : 'Sonido activo';

    return (
        <button
            type="button"
            onClick={handleClick}
            title={muted ? 'Activar sonidos de la caja' : 'Silenciar sonidos de la caja'}
            aria-label={muted ? 'Activar sonidos de la caja' : 'Silenciar sonidos de la caja'}
            aria-pressed={!muted}
            data-testid="sound-toggle-button"
            className={className}
        >
            {muted ? (
                <VolumeX size={iconSize} className="shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            ) : (
                <Volume2 size={iconSize} className="shrink-0 text-brand" aria-hidden="true" />
            )}
            {showLabel && <span className="text-xs font-bold">{label}</span>}
        </button>
    );
}
