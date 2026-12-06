import { useCallback, useEffect, useState } from 'react';
import {
    bindAudioUnlock,
    getSoundState,
    playSound,
    setSoundMuted,
    setSoundVolume,
    subscribeSoundState,
    toggleSoundMuted,
} from '../utils/soundEngine';

/**
 * Hook de sonidos de estudio (44.1 kHz estéreo precargados en AudioBuffer).
 * Retrocompatible con la API anterior y sincronizado con el botón de silencio global.
 */
export function useSounds() {
    const [soundState, setSoundState] = useState(getSoundState);

    useEffect(() => {
        bindAudioUnlock();
        return subscribeSoundState(setSoundState);
    }, []);

    /** Escaneo de código de barras exitoso */
    const playScan = useCallback(() => playSound('scan'), []);

    /** Agregar producto manual a la cesta */
    const playAdd = useCallback(() => playSound('add'), []);

    /** Quitar / restar producto o vaciar cesta */
    const playRemove = useCallback(() => playSound('remove'), []);

    /** Cobro exitoso — caja registradora (cha-ching) de estudio */
    const playCheckout = useCallback(() => playSound('checkout'), []);

    /** Error firme pero amable (sin stock, código no encontrado, error de cobro) */
    const playError = useCallback(() => playSound('error'), []);

    /** Alerta de atención (stock bajo, aviso importante) */
    const playWarning = useCallback(() => playSound('warning'), []);

    /** Confirmación premium (apertura de caja, aporte, abono, guardar) */
    const playSuccess = useCallback(() => playSound('success'), []);

    /** Toque táctil sutil de navegación/toggle */
    const playTap = useCallback(() => playSound('tap'), []);

    /** Guardar o recuperar cesta en espera */
    const playHold = useCallback(() => playSound('hold'), []);

    const setMuted = useCallback((val) => setSoundMuted(val), []);
    const toggleMuted = useCallback(() => {
        const nextMuted = toggleSoundMuted();
        if (!nextMuted) playSound('tap', { force: true });
        return nextMuted;
    }, []);
    const setVolume = useCallback((val) => setSoundVolume(val), []);

    return {
        playScan,
        playAdd,
        playRemove,
        playCheckout,
        playError,
        playWarning,
        playSuccess,
        playTap,
        playHold,
        muted: soundState.muted,
        volume: soundState.volume,
        setMuted,
        toggleMuted,
        setVolume,
    };
}
