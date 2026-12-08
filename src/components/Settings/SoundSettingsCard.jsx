import { Volume2, VolumeX, Play } from 'lucide-react';
import { SectionCard, Toggle } from '../SettingsShared';
import { useSounds } from '../../hooks/useSounds';
import { SOUND_PROFILES, playSound } from '../../utils/soundEngine';

const PREVIEW_SOUNDS = [
    { id: 'scan', label: 'Escaneo' },
    { id: 'checkout', label: 'Cobro' },
    { id: 'success', label: 'Confirmación' },
    { id: 'error', label: 'Error' },
];

/**
 * Configuración de sonidos de la caja por equipo (localStorage).
 * Permite silenciar, elegir nivel de volumen según el ambiente del local y probar cada sonido.
 */
export default function SoundSettingsCard({ triggerHaptic, showToast }) {
    const { muted, volume, setMuted, setVolume } = useSounds();

    const handleToggleSound = () => {
        const nextEnabled = muted;
        triggerHaptic?.();
        setMuted(!nextEnabled);
        if (nextEnabled) {
            playSound('success', { force: true });
            showToast?.('Sonidos de la caja activados', 'success');
        } else {
            showToast?.('Sonidos de la caja silenciados', 'info');
        }
    };

    const handleSelectProfile = (profile) => {
        triggerHaptic?.();
        setVolume(profile.value);
        if (muted) setMuted(false);
        playSound('add', { force: true });
        showToast?.(`Volumen de caja: ${profile.label}`, 'success');
    };

    return (
        <SectionCard
            icon={muted ? VolumeX : Volume2}
            title="Sonidos de la caja"
            subtitle="Avisos de escaneo, cobro y alertas en este equipo"
            iconColor={muted ? 'text-slate-400' : 'text-brand'}
        >
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Activar sonidos del sistema
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            También puedes silenciarlos con 1 toque desde la barra lateral o el encabezado de Caja.
                        </p>
                    </div>
                    <Toggle
                        enabled={!muted}
                        onChange={handleToggleSound}
                        aria-label="Activar sonidos del sistema"
                    />
                </div>

                {!muted && (
                    <>
                        <div className="space-y-1.5 pt-1">
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                Nivel según el ruido del local
                            </p>
                            <div role="group" aria-label="Nivel de volumen" className="flex flex-wrap gap-1.5">
                                {SOUND_PROFILES.map((profile) => {
                                    const isActive = Math.abs(volume - profile.value) < 0.08;
                                    return (
                                        <button
                                            key={profile.id}
                                            type="button"
                                            aria-pressed={isActive}
                                            onClick={() => handleSelectProfile(profile)}
                                            className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-black transition-colors cursor-pointer ${
                                                isActive
                                                    ? 'bg-brand text-white shadow-xs'
                                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                            }`}
                                        >
                                            {profile.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-1.5 pt-1">
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                Probar sonidos ahora
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {PREVIEW_SOUNDS.map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => {
                                            triggerHaptic?.();
                                            playSound(item.id, { force: true });
                                        }}
                                        className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-200 dark:border-slate-700 transition-colors cursor-pointer active:scale-95"
                                    >
                                        <Play size={11} className="text-brand fill-brand" aria-hidden="true" />
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </SectionCard>
    );
}
