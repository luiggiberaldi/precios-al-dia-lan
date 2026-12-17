import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { X, Delete, Loader2, AlertCircle, Fingerprint } from 'lucide-react';
import LoginAvatar from './LoginAvatar';
import { PIN_POLICY } from '../../utils/securityConstants';
import {
  checkBiometricAvailability,
  isProfileBiometricEnrolled,
  enrollProfileBiometric,
  clearProfileBiometric,
  promptBiometricPin,
} from '../../lan/androidBiometric';

const isTouchDevice = () => {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
};

export default function LoginPinModal({ isOpen, onClose, user, onSubmit, subtitle, footer, pinLength: pinLengthProp }) {
  // SEC-017: Todos los roles requieren PIN de MIN_LENGTH (6) dígitos.
  // Nube: el cajero puede tener PIN de 4 (migración 012); quien llama lo indica.
  const pinLength = pinLengthProp || PIN_POLICY.MIN_LENGTH;
  const userId = user?.id ?? null;
  const userNameRaw = user?.nombre || 'Usuario';
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lockoutMsg, setLockoutMsg] = useState('');
  const [processing, setProcessing] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioEnrolled, setBioEnrolled] = useState(false);
  const [wantEnrollBio, setWantEnrollBio] = useState(false);
  const inputRef = useRef(null);
  const autoPromptedRef = useRef(false);

  const focusIfDesktop = useCallback(() => {
    if (!isTouchDevice()) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setError(false);
      setErrorMsg('');
      setLockoutMsg('');
      setProcessing(false);
      setWantEnrollBio(false);
      autoPromptedRef.current = false;
      focusIfDesktop();
    }
  }, [isOpen, focusIfDesktop]);

  const handleSubmit = useCallback(async (currentPin, fromBiometric = false) => {
    if (currentPin.length !== pinLength || processing) return;
    setProcessing(true);
    setLockoutMsg('');
    setErrorMsg('');

    const result = await onSubmit(currentPin, userId);

    if (result?.error && result.error.includes('Bloqueado')) {
      setLockoutMsg(result.error);
      setPin('');
      setProcessing(false);
      return;
    }

    if (!result?.success) {
      if (fromBiometric) {
        // Si el PIN cambió en el servidor, limpiamos la huella guardada para re-vincular
        await clearProfileBiometric();
        setBioEnrolled(false);
      }
      setError(true);
      setErrorMsg(result?.error || 'PIN incorrecto. Intenta de nuevo.');
      setPin('');
      setProcessing(false);
      setTimeout(() => setError(false), 500);
      focusIfDesktop();
      return;
    }

    if (!fromBiometric && wantEnrollBio && userId) {
      await enrollProfileBiometric(userId, currentPin);
      setBioEnrolled(true);
    }
  }, [pinLength, processing, onSubmit, userId, wantEnrollBio, focusIfDesktop]);

  const triggerBiometricLogin = useCallback(async () => {
    if (!userId || processing || lockoutMsg) return;
    const res = await promptBiometricPin({ userId, userName: userNameRaw });
    if (res?.ok && res?.pin) {
      handleSubmit(String(res.pin), true);
    }
  }, [userId, userNameRaw, processing, lockoutMsg, handleSubmit]);

  useEffect(() => {
    if (!isOpen || !userId) {
      setBioAvailable(false);
      setBioEnrolled(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const avail = await checkBiometricAvailability();
      if (cancelled || !avail) return;
      setBioAvailable(true);
      const enrolled = await isProfileBiometricEnrolled(userId);
      if (cancelled) return;
      setBioEnrolled(enrolled);
      if (enrolled && !autoPromptedRef.current) {
        autoPromptedRef.current = true;
        const res = await promptBiometricPin({ userId, userName: userNameRaw });
        if (!cancelled && res?.ok && res?.pin) {
          handleSubmit(String(res.pin), true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, userId, userNameRaw, handleSubmit]);

  useEffect(() => {
    if (pin.length === pinLength && !processing) {
      handleSubmit(pin);
    }
  }, [pin, pinLength, processing, handleSubmit]);

  const handlePadPress = useCallback((digit) => {
    if (processing || lockoutMsg) return;
    setLockoutMsg('');
    setErrorMsg('');
    setPin((prev) => (prev.length >= pinLength ? prev : prev + digit));
  }, [pinLength, processing, lockoutMsg]);

  const handleDelete = useCallback(() => {
    if (processing) return;
    setErrorMsg('');
    setPin((prev) => prev.slice(0, -1));
  }, [processing]);

  // Teclado físico blindado: funciona aunque el campo oculto pierda el foco, y cierra con Escape.
  useEffect(() => {
    if (!isOpen || !user) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.target === inputRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handlePadPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleDelete();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, user, onClose, handlePadPress, handleDelete]);

  if (!isOpen || !user) return null;

  const userName = (user.nombre || 'Usuario').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/55 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Ingresar PIN de ${userName}`}
        className="relative bg-white dark:bg-slate-900 rounded-3xl p-7 sm:p-8 w-full max-w-sm mx-4 shadow-2xl border border-slate-200/80 dark:border-white/10 animate-in zoom-in-95 duration-200"
        onClick={(e) => {
          e.stopPropagation();
          focusIfDesktop();
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute top-3 right-3 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors rounded-full hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
        >
          <X size={20} />
        </button>

        <div className="flex flex-col items-center mb-6">
          <div className="mb-3.5">
            <LoginAvatar user={user} showBadge />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">{userName}</h2>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1 text-center">
            {subtitle || `Ingresa tu PIN de ${pinLength} dígitos`}
          </p>
        </div>

        {/* PIN Dots */}
        <div className={`flex justify-center gap-3 mb-4 ${error ? 'animate-shake' : ''}`}>
          {Array.from({ length: pinLength }).map((_, i) => (
            <div
              key={i}
              className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                error
                  ? 'bg-rose-500 border-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.45)]'
                  : i < pin.length
                    ? 'bg-brand border-brand shadow-[0_0_10px_rgba(1,105,111,0.35)] scale-110'
                    : 'bg-slate-100 dark:bg-transparent border-slate-300 dark:border-slate-600'
              }`}
            />
          ))}
        </div>

        {lockoutMsg && (
          <div role="alert" className="mb-4 px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-center justify-center gap-2 text-center">
            <AlertCircle size={15} className="text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
            <p className="text-rose-700 dark:text-rose-300 text-xs font-bold">{lockoutMsg}</p>
          </div>
        )}

        {!lockoutMsg && errorMsg && (
          <div role="alert" data-testid="login-pin-error" className="mb-4 px-3.5 py-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-center justify-center gap-2 text-center">
            <AlertCircle size={14} className="text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
            <p className="text-rose-700 dark:text-rose-300 text-xs font-bold">{errorMsg}</p>
          </div>
        )}

        <input
          ref={inputRef}
          type="tel"
          maxLength={pinLength}
          value={pin}
          disabled={!!lockoutMsg}
          readOnly={isTouchDevice()}
          onChange={e => {
            if (lockoutMsg) return;
            setErrorMsg('');
            const val = e.target.value.replace(/\D/g, '').slice(0, pinLength);
            setPin(val);
          }}
          className="absolute opacity-0 w-0 h-0 pointer-events-none"
          autoComplete="off"
          inputMode="none"
        />

        {/* Numpad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[280px] mx-auto">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => (
            <button
              key={n}
              type="button"
              onClick={() => handlePadPress(String(n))}
              className="h-14 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 text-slate-900 dark:text-white text-xl font-black hover:bg-slate-200/80 dark:hover:bg-slate-700 active:scale-95 active:bg-brand/15 dark:active:bg-brand/30 transition-all duration-100 border border-slate-200/70 dark:border-white/5 shadow-2xs cursor-pointer"
            >
              {n}
            </button>
          ))}
          {bioAvailable && bioEnrolled ? (
            <button
              type="button"
              onClick={triggerBiometricLogin}
              aria-label="Entrar con huella digital"
              title="Entrar con huella digital"
              className="h-14 rounded-xl bg-brand/10 dark:bg-brand/20 text-brand flex items-center justify-center hover:bg-brand/20 active:scale-95 transition-all duration-100 border border-brand/25 cursor-pointer"
            >
              <Fingerprint size={24} />
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={() => handlePadPress('0')}
            className="h-14 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 text-slate-900 dark:text-white text-xl font-black hover:bg-slate-200/80 dark:hover:bg-slate-700 active:scale-95 active:bg-brand/15 dark:active:bg-brand/30 transition-all duration-100 border border-slate-200/70 dark:border-white/5 shadow-2xs cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDelete}
            aria-label="Borrar último dígito"
            className="h-14 rounded-xl bg-slate-100/60 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 flex items-center justify-center hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/20 dark:hover:text-rose-400 active:scale-95 transition-all duration-100 border border-slate-200/60 dark:border-white/5 cursor-pointer"
          >
            <Delete size={22} />
          </button>
        </div>

        {bioAvailable && !bioEnrolled && (
          <label className="mt-4 flex items-center justify-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none min-h-[36px]">
            <input
              type="checkbox"
              checked={wantEnrollBio}
              onChange={(e) => setWantEnrollBio(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer"
            />
            <Fingerprint size={15} className="text-brand shrink-0" />
            <span>Activar huella para entrar más rápido</span>
          </label>
        )}

        {footer && <div className="mt-5 text-center">{footer}</div>}

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cambiar de usuario
          </button>
        </div>

        {processing && (
          <div className="absolute inset-0 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs rounded-3xl flex items-center justify-center">
            <Loader2 className="animate-spin text-brand" size={32} />
          </div>
        )}
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-10px); }
          40% { transform: translateX(10px); }
          60% { transform: translateX(-6px); }
          80% { transform: translateX(6px); }
        }
        .animate-shake { animation: shake 0.4s ease-in-out; }
      `}</style>
    </div>
  );
}
