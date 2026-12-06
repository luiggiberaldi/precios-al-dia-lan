/**
 * Motor de audio UI de estudio — latencia cero con AudioBuffer.
 *
 * - Singleton compartido (1 solo AudioContext en toda la app).
 * - Desbloqueo automático en el primer gesto del usuario (política Autoplay).
 * - Precarga en memoria de los 9 archivos WAV (44.1 kHz estéreo) en public/sounds/.
 * - Variación orgánica de tono (±3% a ±4%) en sonidos repetitivos.
 * - Preferencias de silencio y volumen guardadas en localStorage.
 */

export const SOUND_MUTED_KEY = 'pda_sound_muted';
export const SOUND_VOLUME_KEY = 'pda_sound_volume';

export const SOUND_PROFILES = [
    { id: 'soft', label: 'Suave', value: 0.5 },
    { id: 'normal', label: 'Normal', value: 0.8 },
    { id: 'loud', label: 'Mostrador ruidoso', value: 1.0 },
];

const SOUND_CONFIG = {
    scan:     { file: 'scan.wav',     gain: 0.78, jitter: 0.025, minIntervalMs: 25 },
    add:      { file: 'add.wav',      gain: 0.76, jitter: 0.035, minIntervalMs: 25 },
    remove:   { file: 'remove.wav',   gain: 0.72, jitter: 0.030, minIntervalMs: 25 },
    checkout: { file: 'checkout.wav', gain: 0.90, jitter: 0.000, minIntervalMs: 120 },
    error:    { file: 'error.wav',    gain: 0.82, jitter: 0.000, minIntervalMs: 80 },
    warning:  { file: 'warning.wav',  gain: 0.76, jitter: 0.000, minIntervalMs: 120 },
    success:  { file: 'success.wav',  gain: 0.82, jitter: 0.000, minIntervalMs: 80 },
    tap:      { file: 'tap.wav',      gain: 0.58, jitter: 0.040, minIntervalMs: 20 },
    hold:     { file: 'hold.wav',     gain: 0.74, jitter: 0.020, minIntervalMs: 60 },
};

const SOUND_NAMES = Object.keys(SOUND_CONFIG);

let audioCtx = null;
const buffers = new Map();
const loadingPromises = new Map();
const lastPlayedAt = new Map();
const listeners = new Set();
let unlockBound = false;
let preloaded = false;

function readMuted() {
    try {
        return localStorage.getItem(SOUND_MUTED_KEY) === 'true';
    } catch {
        return false;
    }
}

function readVolume() {
    try {
        const stored = localStorage.getItem(SOUND_VOLUME_KEY);
        if (stored == null || stored === '') return 0.8;
        const raw = Number(stored);
        if (!Number.isFinite(raw)) return 0.8;
        return Math.min(1, Math.max(0.1, raw));
    } catch {
        return 0.8;
    }
}

let state = {
    muted: readMuted(),
    volume: readVolume(),
};

function emitChange() {
    for (const fn of listeners) {
        try { fn(state); } catch { /* noop */ }
    }
}

export function getSoundState() {
    return state;
}

export function subscribeSoundState(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function setSoundMuted(nextMuted) {
    const val = Boolean(nextMuted);
    state = { ...state, muted: val };
    try {
        localStorage.setItem(SOUND_MUTED_KEY, val ? 'true' : 'false');
    } catch { /* noop */ }
    emitChange();
    return val;
}

export function toggleSoundMuted() {
    return setSoundMuted(!state.muted);
}

export function setSoundVolume(nextVolume) {
    const parsed = Number(nextVolume);
    const val = Number.isFinite(parsed) ? Math.min(1, Math.max(0.1, parsed)) : 0.8;
    state = { ...state, volume: val };
    try {
        localStorage.setItem(SOUND_VOLUME_KEY, String(val));
    } catch { /* noop */ }
    emitChange();
    return val;
}

function getSoundUrl(filename) {
    const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}sounds/${filename}`;
}

function ensureAudioContext() {
    if (typeof window === 'undefined') return null;
    if (!audioCtx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        try {
            audioCtx = new Ctor();
        } catch {
            return null;
        }
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => { /* noop */ });
    }
    return audioCtx;
}

async function loadSoundBuffer(name) {
    if (buffers.has(name)) return buffers.get(name);
    if (loadingPromises.has(name)) return loadingPromises.get(name);

    const cfg = SOUND_CONFIG[name];
    if (!cfg) return null;

    const ctx = ensureAudioContext();
    if (!ctx || typeof fetch !== 'function') return null;

    const promise = (async () => {
        try {
            const res = await fetch(getSoundUrl(cfg.file));
            if (!res.ok) return null;
            const arrayBuf = await res.arrayBuffer();
            const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
            buffers.set(name, decoded);
            return decoded;
        } catch {
            return null;
        } finally {
            loadingPromises.delete(name);
        }
    })();

    loadingPromises.set(name, promise);
    return promise;
}

export function preloadAllSounds() {
    if (preloaded) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    preloaded = true;
    for (const name of SOUND_NAMES) {
        loadSoundBuffer(name);
    }
}

export function bindAudioUnlock() {
    if (unlockBound || typeof window === 'undefined') return;
    unlockBound = true;

    const onFirstGesture = () => {
        ensureAudioContext();
        preloadAllSounds();
        window.removeEventListener('pointerdown', onFirstGesture, true);
        window.removeEventListener('touchstart', onFirstGesture, true);
        window.removeEventListener('keydown', onFirstGesture, true);
    };

    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
}

function playDecodedBuffer(ctx, buffer, cfg) {
    try {
        const source = ctx.createBufferSource();
        const gainNode = ctx.createGain();
        source.buffer = buffer;

        if (cfg.jitter > 0) {
            const offset = (Math.random() * 2 - 1) * cfg.jitter;
            source.playbackRate.value = 1 + offset;
        }

        const effectiveGain = Math.min(1, Math.max(0.05, cfg.gain * state.volume));
        gainNode.gain.setValueAtTime(effectiveGain, ctx.currentTime);

        source.connect(gainNode);
        gainNode.connect(ctx.destination);
        source.start(0);
    } catch {
        /* noop */
    }
}

/**
 * Reproduce un sonido del catálogo con latencia cero si ya está precargado.
 * @param {'scan'|'add'|'remove'|'checkout'|'error'|'warning'|'success'|'tap'|'hold'} name
 * @param {{ force?: boolean }} [options]
 */
export function playSound(name, options = {}) {
    const cfg = SOUND_CONFIG[name];
    if (!cfg) return;
    if (state.muted && !options.force) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = lastPlayedAt.get(name) || 0;
    if (now - prev < cfg.minIntervalMs) return;
    lastPlayedAt.set(name, now);

    const ctx = ensureAudioContext();
    if (!ctx) return;

    const cached = buffers.get(name);
    if (cached) {
        playDecodedBuffer(ctx, cached, cfg);
        return;
    }

    // Si aún no terminó la precarga, cargar y reproducir de inmediato al estar listo
    loadSoundBuffer(name).then((decoded) => {
        if (decoded && (!state.muted || options.force)) {
            playDecodedBuffer(ctx, decoded, cfg);
        }
    });
}

// Auto-vincular desbloqueo en navegadores reales
if (typeof window !== 'undefined') {
    bindAudioUnlock();
}
