"""
Generador de efectos de sonido de estudio (44.1 kHz, estéreo, 16-bit WAV)
para Precios al Día LAN / POS.

Principios aplicados (audio-ui-pro):
- Cero ondas planas (sine/square crudos): cada sonido combina transiente físico
  (ruido filtrado pasa-banda) + cuerpo resonante con armónicos reales.
- Espacio estéreo natural (reverb de sala corta con retardos primos asimétricos L/R).
- Normalización segura (pico 0.68-0.85, nunca 1.0) y fade-out limpio sin clics.
"""

import os
import wave
import numpy as np

SR = 44100
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "public", "sounds")


def bandpass_noise(n_samples, low_hz, high_hz, seed=42):
    """Genera ruido blanco filtrado por banda en dominio de frecuencia (FFT)."""
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n_samples)
    freqs = np.fft.rfftfreq(n_samples, 1.0 / SR)
    spec = np.fft.rfft(noise)
    # Transición suave en los bordes de banda para evitar ringing metálico
    mask = np.zeros_like(freqs)
    in_band = (freqs >= low_hz) & (freqs <= high_hz)
    mask[in_band] = 1.0
    # Suavizado en bordes (15% del ancho de banda)
    bw = max(high_hz - low_hz, 100.0)
    roll = bw * 0.15
    low_ramp = (freqs >= max(20.0, low_hz - roll)) & (freqs < low_hz)
    if np.any(low_ramp):
        mask[low_ramp] = 0.5 * (1 - np.cos(np.pi * (freqs[low_ramp] - (low_hz - roll)) / roll))
    high_ramp = (freqs > high_hz) & (freqs <= high_hz + roll)
    if np.any(high_ramp):
        mask[high_ramp] = 0.5 * (1 + np.cos(np.pi * (freqs[high_ramp] - high_hz) / roll))
    filtered = np.fft.irfft(spec * mask, n=n_samples)
    peak = np.max(np.abs(filtered)) + 1e-12
    return filtered / peak


def exp_env(t, attack_s, decay_s):
    """Envolvente con ataque lineal suave y decaimiento exponencial."""
    atk = np.clip(t / max(attack_s, 1e-5), 0.0, 1.0)
    dec = np.exp(-np.maximum(t - attack_s, 0.0) / max(decay_s, 1e-5))
    return atk * dec


def add_stereo_reverb(mono, mix=0.18, decay=0.45):
    """Reverb de sala corta estéreo con líneas de retardo primos asimétricos L/R."""
    n = len(mono)
    left = mono.copy()
    right = mono.copy()
    # Retardos en muestras (primos ~7ms a ~37ms, asimétricos L vs R)
    taps_l = [(313, 0.52), (577, 0.36), (941, 0.24), (1399, 0.15), (1693, 0.09)]
    taps_r = [(359, 0.50), (631, 0.34), (1013, 0.22), (1481, 0.14), (1787, 0.08)]

    wet_l = np.zeros(n)
    wet_r = np.zeros(n)
    for delay, gain in taps_l:
        if delay < n:
            wet_l[delay:] += mono[:-delay] * (gain * decay)
    for delay, gain in taps_r:
        if delay < n:
            wet_r[delay:] += mono[:-delay] * (gain * decay)

    # Filtro pasa-bajo suave en la cola de reverb para calidez
    kernel = np.array([0.2, 0.6, 0.2])
    wet_l = np.convolve(wet_l, kernel, mode="same")
    wet_r = np.convolve(wet_r, kernel, mode="same")

    out_l = (1.0 - mix) * left + mix * wet_l
    out_r = (1.0 - mix) * right + mix * wet_r
    return np.stack([out_l, out_r], axis=1)


def finalize_stereo(stereo, target_peak=0.78, fade_out_ms=12.0):
    """Normaliza pico seguro y aplica fade-in de 2ms y fade-out limpio."""
    n = stereo.shape[0]
    out = stereo.copy()
    fade_in = min(int(SR * 0.002), n // 4)
    if fade_in > 1:
        ramp_in = np.linspace(0.0, 1.0, fade_in)[:, None]
        out[:fade_in] *= ramp_in
    fade_out = min(int(SR * (fade_out_ms / 1000.0)), n // 2)
    if fade_out > 1:
        ramp_out = np.linspace(1.0, 0.0, fade_out)[:, None]
        out[-fade_out:] *= ramp_out
    peak = np.max(np.abs(out)) + 1e-12
    out = out * (target_peak / peak)
    return np.clip(out, -0.98, 0.98)


def save_wav(filename, stereo):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, filename)
    pcm = (stereo * 32767.0).astype(np.int16)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    size_kb = os.path.getsize(path) / 1024.0
    dur_ms = (len(stereo) / SR) * 1000.0
    print(f"  [OK] {filename:14s} | {dur_ms:6.0f} ms | {size_kb:6.1f} KB")


def marimba_note(t, freq, attack_s=0.003, decay_s=0.09, noise_seed=1):
    """Nota cálida de marimba/madera: transiente de mazo + armónicos 1.0, 2.0, 3.98."""
    body = (
        1.00 * np.sin(2 * np.pi * freq * t) * exp_env(t, attack_s, decay_s)
        + 0.38 * np.sin(2 * np.pi * (freq * 2.0) * t) * exp_env(t, attack_s, decay_s * 0.55)
        + 0.14 * np.sin(2 * np.pi * (freq * 3.98) * t) * exp_env(t, attack_s, decay_s * 0.28)
    )
    mallet = bandpass_noise(len(t), 700, 3400, seed=noise_seed) * exp_env(t, 0.001, 0.009) * 0.22
    return body + mallet


def build_scan():
    """Escaneo de código de barras: nítido, instantáneo y cristalino (75 ms)."""
    dur = 0.075
    n = int(SR * dur)
    t = np.arange(n) / SR
    # Cuerpo óptico agudo (2349 Hz D7 + 2do armónico) sin estridencia
    tone = (
        1.0 * np.sin(2 * np.pi * 2349.3 * t) * exp_env(t, 0.0015, 0.024)
        + 0.30 * np.sin(2 * np.pi * 4698.6 * t) * exp_env(t, 0.001, 0.012)
        + 0.18 * np.sin(2 * np.pi * 1174.7 * t) * exp_env(t, 0.002, 0.028)
    )
    click = bandpass_noise(n, 2400, 6200, seed=11) * exp_env(t, 0.0008, 0.005) * 0.28
    stereo = add_stereo_reverb(tone + click, mix=0.12, decay=0.35)
    return finalize_stereo(stereo, target_peak=0.76, fade_out_ms=10.0)


def build_add():
    """Agregar producto manual a la cesta: doble toque cálido ascendente (95 ms)."""
    dur = 0.095
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    out += marimba_note(t, 784.0, attack_s=0.002, decay_s=0.032, noise_seed=21) * 0.82
    offset = int(SR * 0.032)
    t2 = np.arange(n - offset) / SR
    out[offset:] += marimba_note(t2, 1046.5, attack_s=0.002, decay_s=0.036, noise_seed=22)
    stereo = add_stereo_reverb(out, mix=0.16, decay=0.40)
    return finalize_stereo(stereo, target_peak=0.76, fade_out_ms=12.0)


def build_remove():
    """Quitar / restar producto: doble toque cálido descendente (95 ms)."""
    dur = 0.095
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    out += marimba_note(t, 659.25, attack_s=0.002, decay_s=0.030, noise_seed=31) * 0.85
    offset = int(SR * 0.034)
    t2 = np.arange(n - offset) / SR
    out[offset:] += marimba_note(t2, 493.88, attack_s=0.002, decay_s=0.036, noise_seed=32) * 0.90
    stereo = add_stereo_reverb(out, mix=0.14, decay=0.38)
    return finalize_stereo(stereo, target_peak=0.72, fade_out_ms=12.0)


def build_checkout():
    """Caja registradora de estudio (cha-ching): golpe gaveta + campana latón inarmónica (1.12 s)."""
    dur = 1.12
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)

    # 1. Golpe mecánico de gaveta / pestillo (0 - 95 ms)
    drawer_thump = (
        np.sin(2 * np.pi * 185.0 * t) * exp_env(t, 0.002, 0.022) * 0.55
        + np.sin(2 * np.pi * 340.0 * t) * exp_env(t, 0.001, 0.014) * 0.30
    )
    mech_foley = bandpass_noise(n, 1400, 5400, seed=41) * exp_env(t, 0.002, 0.018) * 0.42
    out += drawer_thump + mech_foley

    # 2. Monedas / arrastre metálico breve (48 ms)
    c_off = int(SR * 0.048)
    tc = np.arange(n - c_off) / SR
    coin_shimmer = (
        bandpass_noise(len(tc), 3800, 9200, seed=42) * exp_env(tc, 0.002, 0.025) * 0.24
        + np.sin(2 * np.pi * 3136.0 * tc) * exp_env(tc, 0.001, 0.045) * 0.16
    )
    out[c_off:] += coin_shimmer

    # 3. Campana de latón real con ratios inarmónicos (90 ms)
    b_off = int(SR * 0.090)
    tb = np.arange(n - b_off) / SR
    f0 = 1975.5  # B6 brillante y cálida
    ratios = [(1.0, 1.00, 0.42), (2.002, 0.46, 0.28), (2.756, 0.24, 0.19), (4.070, 0.12, 0.12), (5.404, 0.06, 0.08)]
    bell = np.zeros_like(tb)
    for ratio, amp, dec in ratios:
        # Doble modo ligeramente desafinado (+2.4 Hz) para brillo metálico real
        bell += amp * (
            0.65 * np.sin(2 * np.pi * (f0 * ratio) * tb)
            + 0.35 * np.sin(2 * np.pi * (f0 * ratio + 2.4) * tb)
        ) * exp_env(tb, 0.0015, dec)
    # Transiente del martillo metálico sobre la campana
    striker = bandpass_noise(len(tb), 2800, 8000, seed=43) * exp_env(tb, 0.0008, 0.006) * 0.35
    # Base armónica cálida (B5) para redondear el cuerpo
    warm_base = np.sin(2 * np.pi * 987.77 * tb) * exp_env(tb, 0.003, 0.26) * 0.25
    out[b_off:] += (bell + striker + warm_base) * 0.85

    stereo = add_stereo_reverb(out, mix=0.24, decay=0.52)
    return finalize_stereo(stereo, target_peak=0.84, fade_out_ms=65.0)


def build_error():
    """Error firme pero respetuoso con el cliente: doble golpe mate grave (230 ms)."""
    dur = 0.23
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)

    def dull_thud(ts, f, seed):
        body = (
            1.0 * np.sin(2 * np.pi * f * ts) * exp_env(ts, 0.003, 0.048)
            + 0.42 * np.sin(2 * np.pi * (f * 1.5) * ts) * exp_env(ts, 0.002, 0.026)
            + 0.20 * np.sin(2 * np.pi * (f * 2.02) * ts) * exp_env(ts, 0.002, 0.018)
        )
        tap = bandpass_noise(len(ts), 350, 1400, seed=seed) * exp_env(ts, 0.001, 0.008) * 0.26
        return body + tap

    out += dull_thud(t, 310.0, 51) * 0.90
    off2 = int(SR * 0.095)
    t2 = np.arange(n - off2) / SR
    out[off2:] += dull_thud(t2, 225.0, 52) * 1.00

    stereo = add_stereo_reverb(out, mix=0.12, decay=0.35)
    return finalize_stereo(stereo, target_peak=0.78, fade_out_ms=20.0)


def build_warning():
    """Alerta de atención / stock bajo: dos notas cálidas en cuarta (280 ms)."""
    dur = 0.28
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    out += marimba_note(t, 523.25, attack_s=0.004, decay_s=0.085, noise_seed=61) * 0.85
    off2 = int(SR * 0.105)
    t2 = np.arange(n - off2) / SR
    out[off2:] += marimba_note(t2, 698.46, attack_s=0.004, decay_s=0.110, noise_seed=62) * 0.92
    stereo = add_stereo_reverb(out, mix=0.20, decay=0.45)
    return finalize_stereo(stereo, target_peak=0.76, fade_out_ms=25.0)


def build_success():
    """Confirmación premium tipo Apple Pay (E5 -> B5): apertura, abono, guardado (540 ms)."""
    dur = 0.54
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)

    def glass_chime(ts, freq, dec, seed):
        body = (
            1.0 * np.sin(2 * np.pi * freq * ts) * exp_env(ts, 0.003, dec)
            + 0.34 * np.sin(2 * np.pi * (freq * 2.0) * ts) * exp_env(ts, 0.002, dec * 0.6)
            + 0.12 * np.sin(2 * np.pi * (freq * 3.0) * ts) * exp_env(ts, 0.002, dec * 0.35)
        )
        air = bandpass_noise(len(ts), 1200, 4200, seed=seed) * exp_env(ts, 0.001, 0.009) * 0.14
        return body + air

    out += glass_chime(t, 659.25, 0.16, 71) * 0.85   # E5
    off2 = int(SR * 0.115)
    t2 = np.arange(n - off2) / SR
    out[off2:] += glass_chime(t2, 987.77, 0.24, 72) * 1.00  # B5
    stereo = add_stereo_reverb(out, mix=0.24, decay=0.50)
    return finalize_stereo(stereo, target_peak=0.80, fade_out_ms=45.0)


def build_tap():
    """Clic táctil UI físico de cavidad corta (42 ms)."""
    dur = 0.042
    n = int(SR * dur)
    t = np.arange(n) / SR
    click = bandpass_noise(n, 900, 4800, seed=81) * exp_env(t, 0.0008, 0.005) * 0.55
    cavity = (
        0.70 * np.sin(2 * np.pi * 760.0 * t) * exp_env(t, 0.001, 0.009)
        + 0.45 * np.sin(2 * np.pi * 1680.0 * t) * exp_env(t, 0.001, 0.006)
    )
    stereo = add_stereo_reverb(click + cavity, mix=0.10, decay=0.30)
    return finalize_stereo(stereo, target_peak=0.68, fade_out_ms=8.0)


def build_hold():
    """Cesta en espera / restaurar: deslizamiento suave en quinta (190 ms)."""
    dur = 0.19
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    out += marimba_note(t, 587.33, attack_s=0.003, decay_s=0.055, noise_seed=91) * 0.80
    off2 = int(SR * 0.062)
    t2 = np.arange(n - off2) / SR
    out[off2:] += marimba_note(t2, 880.0, attack_s=0.003, decay_s=0.075, noise_seed=92) * 0.88
    stereo = add_stereo_reverb(out, mix=0.18, decay=0.42)
    return finalize_stereo(stereo, target_peak=0.74, fade_out_ms=18.0)


def main():
    print(f"Generando sonidos de estudio en: {OUT_DIR}")
    save_wav("scan.wav", build_scan())
    save_wav("add.wav", build_add())
    save_wav("remove.wav", build_remove())
    save_wav("checkout.wav", build_checkout())
    save_wav("error.wav", build_error())
    save_wav("warning.wav", build_warning())
    save_wav("success.wav", build_success())
    save_wav("tap.wav", build_tap())
    save_wav("hold.wav", build_hold())
    print("Listo.")


if __name__ == "__main__":
    main()
