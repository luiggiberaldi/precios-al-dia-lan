/**
 * Enlace liviano para huella digital / biometría en Android APK (Capacitor).
 * En navegadores web o Windows Electron devuelve null sin afectar el flujo normal.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeBiometric = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
    ? registerPlugin('BiometricAuth')
    : null;

export function isAndroidBiometricSupported() {
    return Boolean(NativeBiometric);
}

export async function checkBiometricAvailability() {
    if (!NativeBiometric) return false;
    try {
        const res = await NativeBiometric.isAvailable();
        return Boolean(res?.available);
    } catch {
        return false;
    }
}

export async function isProfileBiometricEnrolled(userId) {
    if (!NativeBiometric || !userId) return false;
    try {
        const res = await NativeBiometric.hasProfilePin({ userId: String(userId) });
        return Boolean(res?.enrolled);
    } catch {
        return false;
    }
}

export async function enrollProfileBiometric(userId, pin) {
    if (!NativeBiometric || !userId || !pin) return false;
    try {
        const res = await NativeBiometric.saveProfilePin({ userId: String(userId), pin: String(pin) });
        return Boolean(res?.ok);
    } catch {
        return false;
    }
}

export async function clearProfileBiometric() {
    if (!NativeBiometric) return;
    try {
        await NativeBiometric.clearProfilePin();
    } catch { /* noop */ }
}

export async function promptBiometricPin({ userId, userName }) {
    if (!NativeBiometric || !userId) return { ok: false };
    try {
        return await NativeBiometric.authenticateAndGetPin({
            userId: String(userId),
            title: `Entrar como ${userName || 'Usuario'}`,
            subtitle: 'Usa tu huella digital para abrir tu turno',
            cancelText: 'Usar PIN',
        });
    } catch (err) {
        return { ok: false, error: err?.message };
    }
}
