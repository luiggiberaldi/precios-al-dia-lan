import { describe, it, expect, beforeEach } from 'vitest';
import {
    SOUND_MUTED_KEY,
    SOUND_VOLUME_KEY,
    getSoundState,
    setSoundMuted,
    toggleSoundMuted,
    setSoundVolume,
    subscribeSoundState,
    playSound,
} from '../src/utils/soundEngine';

describe('soundEngine', () => {
    beforeEach(() => {
        localStorage.clear();
        setSoundMuted(false);
        setSoundVolume(0.8);
    });

    it('persiste el estado de silencio en localStorage y notifica suscriptores', () => {
        const events = [];
        const unsub = subscribeSoundState((st) => events.push({ ...st }));

        expect(getSoundState().muted).toBe(false);
        const afterToggle = toggleSoundMuted();
        expect(afterToggle).toBe(true);
        expect(localStorage.getItem(SOUND_MUTED_KEY)).toBe('true');
        expect(getSoundState().muted).toBe(true);
        expect(events[events.length - 1].muted).toBe(true);

        setSoundMuted(false);
        expect(localStorage.getItem(SOUND_MUTED_KEY)).toBe('false');
        expect(getSoundState().muted).toBe(false);

        unsub();
    });

    it('limita el volumen al rango seguro [0.1, 1.0] y lo guarda en localStorage', () => {
        setSoundVolume(0.5);
        expect(getSoundState().volume).toBe(0.5);
        expect(localStorage.getItem(SOUND_VOLUME_KEY)).toBe('0.5');

        setSoundVolume(5);
        expect(getSoundState().volume).toBe(1);

        setSoundVolume(-2);
        expect(getSoundState().volume).toBe(0.1);
    });

    it('no lanza error en entornos sin AudioContext al llamar playSound', () => {
        expect(() => playSound('scan')).not.toThrow();
        expect(() => playSound('checkout')).not.toThrow();
        expect(() => playSound('error')).not.toThrow();
        expect(() => playSound('unknown_sound')).not.toThrow();
    });
});
