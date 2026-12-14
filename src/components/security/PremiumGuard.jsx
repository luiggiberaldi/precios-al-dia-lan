import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { Lock, ShieldAlert, Download, Copy, Check, Star, Sparkles, Send, Store, CreditCard, Gift, BarChart3, Bell, Volume2, Search, Cloud, Package, FileText, Share2, Users, KeyRound, RefreshCw, Loader2, QrCode, ClipboardPaste } from 'lucide-react';
import { useSecurity } from '../../hooks/useSecurity';
import { Modal } from '../Modal';
import { isNubeAccountsEnabled, getDeviceClient } from '../../nube/nubeSupabase';
import { setNubeLicense, isAccountLicenseValid, normalizeSuspensionReason } from '../../nube/nubeLicense';
import { isLanModeEnabled, getLanServerUrl, isLocalMasterUrl, getSavedLanRole } from '../../lan/lanConfig';
import { readOfflinePassport } from '../../lan/offlinePassport';
import LanPairingModal from '../../lan/LanPairingModal';

const ESTACION_ACTIVATION_ORIGIN = 'https://estacion-precios-al-dia.preciosaldiaoficial.workers.dev';

function extractOfflineLicenseCode(rawInput) {
    const trimmed = String(rawInput ?? '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed?.token === 'string' && parsed.token.trim()) {
                return parsed.token.trim().replace(/\s+/g, '');
            }
        } catch {
            // Continuar con extracción directa
        }
    }
    const direct = trimmed.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=_-]{16,}\.[A-Za-z0-9+/=_-]{16,}$/.test(direct)) {
        return direct;
    }
    const match = trimmed.match(/[A-Za-z0-9+/=_-]{20,}\.[A-Za-z0-9+/=_-]{20,}/);
    return match ? match[0].trim() : trimmed;
}

// Nube / LAN: la licencia es del negocio y la administra la Estación Maestra.
function NubeLicenseBlocked({ license }) {
    const lanMode = isLanModeEnabled();
    const isMasterDevice = lanMode && isLocalMasterUrl(getLanServerUrl()) && getSavedLanRole() !== 'client';
    const [showBackupModal, setShowBackupModal] = useState(false);
    const [showCodeBox, setShowCodeBox] = useState(false);
    const [manualCode, setManualCode] = useState('');
    const [manualBusy, setManualBusy] = useState(false);
    const [copiedCode, setCopiedCode] = useState(false);
    const [qrActivation, setQrActivation] = useState(null);
    const [qrBusy, setQrBusy] = useState(false);
    const [qrSecondsLeft, setQrSecondsLeft] = useState(0);
    const [checking, setChecking] = useState(false);
    const [checkMsg, setCheckMsg] = useState(null);
    const [actionErr, setActionErr] = useState(null);
    const checkingRef = useRef(false);
    const suspended = license?.status === 'suspended';
    const suspensionReason = normalizeSuspensionReason(license);
    const isTosRevoked = suspensionReason === 'tos';
    const isClockRollback = suspensionReason === 'clock_rollback';
    const isPaymentSuspended = suspensionReason === 'payment';
    const accountId = license?.account_id || (lanMode ? readOfflinePassport()?.account?.id : null) || null;
    const businessCode = accountId
        ? (String(accountId).toUpperCase().startsWith('PDL-')
            ? String(accountId).toUpperCase()
            : `PDL-${String(accountId).toUpperCase()}`)
        : null;

    const applySignedCode = async (rawToken) => {
        const client = getDeviceClient();
        const clean = extractOfflineLicenseCode(rawToken);
        if (!clean || !client?.lan?.applyLicense) return;
        setManualBusy(true);
        setActionErr(null);
        setCheckMsg(null);
        try {
            const res = await client.lan.applyLicense(clean);
            if (res?.license) setNubeLicense(res.license);
            setManualCode('');
            if (isAccountLicenseValid(res?.license)) {
                setCheckMsg('¡Licencia reactivada! Cargando tu negocio…');
                setTimeout(() => window.location.reload(), 450);
            } else {
                setCheckMsg('Licencia actualizada.');
            }
        } catch (err) {
            setActionErr(err?.message || 'No se pudo activar ese código.');
        } finally {
            setManualBusy(false);
        }
    };

    const handleCopyBusinessCode = async () => {
        if (!businessCode) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(businessCode);
            }
            setCopiedCode(true);
            setTimeout(() => setCopiedCode(false), 2000);
        } catch {
            // Ignorar si el navegador bloquea el portapapeles
        }
    };

    const handlePasteManualCode = async () => {
        setActionErr(null);
        try {
            const text = await navigator.clipboard?.readText?.();
            if (!text || !text.trim()) {
                setActionErr('El portapapeles está vacío. Copia primero el código de un solo uso.');
                return;
            }
            setManualCode(extractOfflineLicenseCode(text));
        } catch {
            setActionErr('No se pudo leer el portapapeles. Pégalo con Ctrl+V en el cuadro.');
        }
    };

    const handleStartInlineQr = async () => {
        if (!businessCode || qrBusy) return;
        setQrBusy(true);
        setActionErr(null);
        setCheckMsg(null);
        try {
            const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || 'Mi Negocio') : 'Mi Negocio';
            const resp = await fetch(`${ESTACION_ACTIVATION_ORIGIN}/api/activation/request`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: businessCode, businessName: bizName }),
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data?.requestId || !data?.qrUrl) {
                throw new Error(data?.error || 'No se pudo generar el QR de activación.');
            }
            const qrDataUrl = await QRCode.toDataURL(data.qrUrl, { width: 220, margin: 1 });
            const expiresAtMs = Date.parse(data.expiresAt) || (Date.now() + 180_000);
            setQrActivation({
                requestId: data.requestId,
                pollSecret: data.pollSecret,
                expiresAtMs,
                qrDataUrl,
                status: 'pending',
            });
            setQrSecondsLeft(Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 1000)));
        } catch (err) {
            setActionErr(err?.message || 'Sin internet para generar el QR. Usa la opción de código de un solo uso abajo.');
        } finally {
            setQrBusy(false);
        }
    };

    useEffect(() => {
        if (!qrActivation || qrActivation.status !== 'pending') return undefined;
        let cancelled = false;
        const tick = () => {
            const left = Math.max(0, Math.ceil((qrActivation.expiresAtMs - Date.now()) / 1000));
            setQrSecondsLeft(left);
            if (left <= 0) {
                setQrActivation((prev) => (prev ? { ...prev, status: 'expired' } : null));
            }
        };
        tick();
        const cdTimer = setInterval(tick, 1000);
        const pollTimer = setInterval(async () => {
            if (cancelled) return;
            try {
                const resp = await fetch(`${ESTACION_ACTIVATION_ORIGIN}/api/activation/poll`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        requestId: qrActivation.requestId,
                        pollSecret: qrActivation.pollSecret,
                    }),
                });
                const data = await resp.json().catch(() => ({}));
                if (cancelled) return;
                if (data?.status === 'fulfilled' && data?.token) {
                    clearInterval(pollTimer);
                    clearInterval(cdTimer);
                    setQrActivation((prev) => (prev ? { ...prev, status: 'fulfilled' } : null));
                    await applySignedCode(data.token);
                } else if (data?.status === 'expired') {
                    clearInterval(pollTimer);
                    clearInterval(cdTimer);
                    setQrActivation((prev) => (prev ? { ...prev, status: 'expired' } : null));
                }
            } catch {
                // Reintentar en el siguiente ciclo
            }
        }, 3000);
        return () => {
            cancelled = true;
            clearInterval(pollTimer);
            clearInterval(cdTimer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [qrActivation?.requestId, qrActivation?.pollSecret, qrActivation?.status, qrActivation?.expiresAtMs]);

    const handleCheckNow = async ({ silent = false } = {}) => {
        const client = getDeviceClient();
        if (!client?.lan?.checkLicenseNow || checkingRef.current) return;
        checkingRef.current = true;
        if (!silent) {
            setChecking(true);
            setCheckMsg(null);
            setActionErr(null);
        }
        try {
            const res = await client.lan.checkLicenseNow();
            if (res?.license) setNubeLicense(res.license);
            if (isAccountLicenseValid(res?.license)) {
                setCheckMsg('¡Licencia reactivada! Cargando tu negocio…');
                setTimeout(() => window.location.reload(), 400);
            } else if (!silent) {
                if (res?.offline) {
                    setCheckMsg('Sin internet en este momento. Conéctate o usa un código de un solo uso en la Caja Principal.');
                } else {
                    setCheckMsg(
                        isTosRevoked
                            ? 'La cuenta sigue suspendida en nuestro sistema. Comunícate con soporte.'
                            : 'Aún figura inactiva en nuestro sistema. Verifica con soporte.'
                    );
                }
            }
        } catch (err) {
            if (!silent) {
                setCheckMsg(err?.message || 'No se pudo comprobar la licencia.');
            }
        } finally {
            checkingRef.current = false;
            if (!silent) setChecking(false);
        }
    };

    useEffect(() => {
        if (!lanMode) return undefined;
        handleCheckNow({ silent: true });
        const onWake = () => {
            if (document.visibilityState === 'visible') {
                handleCheckNow({ silent: true });
            }
        };
        window.addEventListener('focus', onWake);
        document.addEventListener('visibilitychange', onWake);
        return () => {
            window.removeEventListener('focus', onWake);
            document.removeEventListener('visibilitychange', onWake);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lanMode]);

    const title = !license
        ? 'Sin conexión con la licencia'
        : isTosRevoked
            ? 'Cuenta suspendida por Términos y Condiciones'
            : isClockRollback
                ? 'Fecha y hora desajustadas'
                : isPaymentSuspended
                    ? 'Licencia suspendida por falta de pago'
                    : suspended
                        ? 'Licencia suspendida'
                        : 'Tu licencia venció';

    const text = !license
        ? (lanMode
            ? 'No se pudo leer la licencia de tu negocio en la Caja Principal.'
            : 'No se pudo leer la licencia de tu negocio. Conéctate a internet y vuelve a abrir la app.')
        : isTosRevoked
            ? 'Esta licencia fue suspendida o revocada por incumplimiento de los Términos y Condiciones del servicio. Tus datos locales siguen resguardados; si crees que se trata de un error, comunícate con soporte para revisión.'
            : isClockRollback
                ? 'Se detectó un retroceso en el reloj de la Caja Principal con la licencia vencida. Corrige la fecha y hora del equipo o activa una licencia vigente.'
                : isPaymentSuspended
                    ? (lanMode && !isMasterDevice
                        ? 'Las operaciones están pausadas por pago pendiente. Pide al administrador que regularice y reactive la licencia desde la Caja Principal.'
                        : 'Las operaciones de tu negocio están pausadas temporalmente por pago pendiente. Tus datos están seguros; regulariza el pago para reactivar el servicio al instante.')
                    : suspended
                        ? (lanMode && !isMasterDevice
                            ? 'La licencia de este negocio está suspendida. Pide al administrador que la revise o reactive desde la Caja Principal.'
                            : 'La licencia de tu negocio está suspendida temporalmente. Tus datos están a salvo; comunícate con soporte para reactivarla.')
                        : (lanMode
                            ? (isMasterDevice
                                ? 'La licencia de tu negocio venció. Actívala en segundos con el QR o con tu código de un solo uso.'
                                : 'La licencia de tu negocio venció. Pide al administrador que la renueve desde la Caja Principal; esta caja se desbloqueará sola.')
                            : 'La licencia de tu negocio venció.');

    const openWhatsApp = (phone = '584124340546') => {
        const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || '') : '';
        const firstLine = isTosRevoked
            ? 'Hola, mi licencia de Precios al Día aparece suspendida por Términos y Condiciones y deseo solicitar una revisión.'
            : isPaymentSuspended
                ? 'Hola! Quiero regularizar el pago para reactivar mi licencia de Precios al Día.'
                : suspended
                    ? 'Hola! Mi licencia de Precios al Día aparece suspendida y necesito ayuda para reactivarla.'
                    : (lanMode
                        ? 'Hola! Quiero renovar la licencia de Precios al Día.'
                        : `Hola! Quiero renovar la licencia de Precios al Día. ${text}`);
        const parts = [firstLine];
        if (bizName) parts.push(`Negocio: ${bizName}`);
        if (businessCode) parts.push(`Código del negocio: ${businessCode}`);
        if (license?.max_cajas) parts.push(`Cajas actuales: ${license.max_cajas}`);
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(parts.join('\n'))}`, '_blank');
    };

    const whatsappLabel = isTosRevoked
        ? 'Contactar a soporte (WhatsApp)'
        : isPaymentSuspended
            ? 'Regularizar pago por WhatsApp'
            : suspended
                ? 'Contactar a soporte por WhatsApp'
                : 'Renovar por WhatsApp';

    return (
        <div className="flex flex-col items-center justify-center h-full p-4 text-center overflow-y-auto">
            <div className="w-full max-w-sm rounded-[2rem] p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-tone-lg space-y-3 my-auto">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${
                    isTosRevoked || suspended
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}>
                    {isTosRevoked || suspended
                        ? <ShieldAlert className="text-rose-600 dark:text-rose-400" size={24} />
                        : <Lock className="text-brand" size={24} />}
                </div>
                <h2 className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                    {title}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{text}</p>
                {businessCode && (
                    <button
                        type="button"
                        onClick={handleCopyBusinessCode}
                        data-testid="license-blocked-copy-code"
                        title="Toca para copiar el código del negocio"
                        className={`w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left cursor-pointer transition-colors ${
                            copiedCode
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-800/60 hover:border-brand border-slate-200/80 dark:border-slate-700/70 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <span className="font-mono text-[11px] font-bold break-all leading-snug">
                            {copiedCode ? '¡Código copiado!' : businessCode}
                        </span>
                        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-black">
                            {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copiedCode ? 'Listo' : 'Copiar'}</span>
                        </span>
                    </button>
                )}
                <div className="space-y-2 pt-1">
                    {lanMode && isMasterDevice && !isTosRevoked && businessCode && (
                        !qrActivation ? (
                            <button
                                type="button"
                                disabled={qrBusy}
                                onClick={handleStartInlineQr}
                                data-testid="license-blocked-qr-btn"
                                className="w-full min-h-[46px] bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-black py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-sm cursor-pointer transition-colors"
                            >
                                {qrBusy ? <Loader2 size={16} className="animate-spin" /> : <QrCode size={16} />}
                                <span>{qrBusy ? 'Generando QR…' : 'Activar con QR (con internet)'}</span>
                            </button>
                        ) : qrActivation.status === 'pending' ? (
                            <div className="rounded-2xl border border-brand/25 bg-slate-50/70 dark:bg-slate-800/50 p-3 flex flex-col items-center gap-2" data-testid="license-blocked-qr-box">
                                <div className="w-full flex items-center justify-between text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                                    <span>Escanea desde soporte</span>
                                    <span className="font-mono text-brand tabular-nums">
                                        {Math.floor(qrSecondsLeft / 60)}:{String(qrSecondsLeft % 60).padStart(2, '0')}
                                    </span>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-2">
                                    <img
                                        src={qrActivation.qrDataUrl}
                                        alt="QR de activación de licencia"
                                        className="w-40 h-40 block"
                                        style={{ imageRendering: 'pixelated' }}
                                    />
                                </div>
                                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                    <Loader2 size={12} className="animate-spin text-brand" />
                                    Esperando activación…
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setQrActivation(null)}
                                    className="text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 cursor-pointer"
                                >
                                    Ocultar QR
                                </button>
                            </div>
                        ) : qrActivation.status === 'expired' ? (
                            <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2">
                                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 text-left">
                                    El QR venció (3 min).
                                </span>
                                <button
                                    type="button"
                                    disabled={qrBusy}
                                    onClick={handleStartInlineQr}
                                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 text-[11px] font-black cursor-pointer"
                                >
                                    <RefreshCw size={11} /> Nuevo QR
                                </button>
                            </div>
                        ) : null
                    )}

                    {lanMode && (
                        <button
                            type="button"
                            disabled={checking}
                            onClick={() => handleCheckNow()}
                            data-testid="license-blocked-check-btn"
                            className="w-full min-h-[44px] bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-extrabold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs cursor-pointer transition-colors disabled:opacity-50"
                        >
                            {checking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                            <span>{checking ? 'Comprobando…' : 'Comprobar licencia en línea'}</span>
                        </button>
                    )}

                    {lanMode && isMasterDevice && isTosRevoked && (
                        <button
                            type="button"
                            onClick={() => setShowBackupModal(true)}
                            data-testid="license-blocked-backup-btn"
                            className="w-full min-h-[44px] bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs cursor-pointer transition-colors"
                        >
                            <Download size={14} /> <span>Descargar respaldo de mis datos</span>
                        </button>
                    )}

                    {actionErr && (
                        <p role="alert" className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-xl px-3 py-2">
                            {actionErr}
                        </p>
                    )}
                    {checkMsg && (
                        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2">
                            {checkMsg}
                        </p>
                    )}

                    <button
                        type="button"
                        onClick={() => openWhatsApp('584124340546')}
                        className={`w-full min-h-[44px] font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-sm cursor-pointer transition-colors ${
                            isTosRevoked
                                ? 'bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900'
                                : lanMode
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50'
                                    : 'bg-brand hover:bg-brand-dark text-white'
                        }`}
                    >
                        <Send size={16} /> <span>{whatsappLabel}</span>
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Soporte alterno:{' '}
                        <button
                            type="button"
                            onClick={() => openWhatsApp('584124051793')}
                            className="font-bold text-brand hover:underline cursor-pointer"
                        >
                            +58 412-4051793
                        </button>
                    </p>

                    {lanMode && isMasterDevice && (
                        <div className="pt-1">
                            <button
                                type="button"
                                onClick={() => { setShowCodeBox((v) => !v); setActionErr(null); }}
                                data-testid="license-blocked-activate-btn"
                                className="w-full min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-brand hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                            >
                                <KeyRound size={14} />
                                <span>
                                    {isTosRevoked
                                        ? '¿Ya recibiste un código de reactivación? Ingresarlo aquí'
                                        : '¿Sin internet? Ingresar código de un solo uso'}
                                </span>
                            </button>
                            {showCodeBox && (
                                <form
                                    onSubmit={(e) => { e.preventDefault(); applySignedCode(manualCode); }}
                                    className="mt-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2 text-left"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                            Código de activación (un solo uso)
                                        </span>
                                        <button
                                            type="button"
                                            onClick={handlePasteManualCode}
                                            disabled={manualBusy}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-brand hover:border-brand cursor-pointer disabled:opacity-50"
                                        >
                                            <ClipboardPaste size={12} /> Pegar
                                        </button>
                                    </div>
                                    <textarea
                                        rows={2}
                                        spellCheck={false}
                                        autoCorrect="off"
                                        autoCapitalize="off"
                                        value={manualCode}
                                        onChange={(e) => setManualCode(e.target.value)}
                                        placeholder="Pega aquí el código enviado por soporte"
                                        data-testid="license-blocked-code-input"
                                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs font-mono outline-none focus:border-brand"
                                    />
                                    <button
                                        type="submit"
                                        disabled={manualBusy || !manualCode.trim()}
                                        data-testid="license-blocked-code-submit"
                                        className="w-full min-h-[42px] rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                                    >
                                        {manualBusy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                                        <span>{manualBusy ? 'Activando…' : 'Activar licencia'}</span>
                                    </button>
                                </form>
                            )}
                        </div>
                    )}
                </div>
            </div>
            {lanMode && isMasterDevice && showBackupModal && (
                <LanPairingModal
                    client={getDeviceClient()}
                    accountId={accountId}
                    initialTab="respaldo"
                    isLicenseSuspended={suspended}
                    onClose={() => setShowBackupModal(false)}
                />
            )}
        </div>
    );
}

export default function PremiumGuard({ children, featureName = "Esta función", isShop = false }) {
    const { deviceId, isPremium, loading, unlockApp, activateDemo, demoUsed, nubeLicense } = useSecurity();
    const [inputCode, setInputCode] = useState('');
    const [error, setError] = useState(false);
    const [success, setSuccess] = useState(false);
    const [copied, setCopied] = useState(false);
    const [demoLoading, setDemoLoading] = useState(false);
    const qrCanvasRef = useRef(null);

    useEffect(() => {
        if (deviceId && qrCanvasRef.current) {
            QRCode.toCanvas(
                qrCanvasRef.current,
                deviceId,
                {
                    width: 140,
                    margin: 1.5,
                    color: {
                        dark: '#1e293b', // slate-800
                        light: '#ffffff'
                    }
                },
                (err) => {
                    if (err) console.error('[PremiumGuard] QR canvas error:', err);
                }
            );
        }
    }, [deviceId, isPremium, loading]);

    // Estado para Modales
    const [messageModal, setMessageModal] = useState({ open: false, isSuccess: false, title: '', content: '' });

    if (loading) return <div className="p-10 text-center text-slate-400">Verificando licencia...</div>;
    if (isPremium) return children;
    if (isNubeAccountsEnabled()) return <NubeLicenseBlocked license={nubeLicense} />;

    // --- Handlers ---
    const handleUnlock = async (e) => {
        e.preventDefault();
        const result = await unlockApp(inputCode);
        if (result.success) {
            setSuccess(true);
            setError(false);
        } else {
            setError(true);
            if (navigator.vibrate) navigator.vibrate([50, 50, 50]);
            setTimeout(() => setError(false), 2000);
        }
    };

    const handleActivateDemo = async () => {
        setDemoLoading(true);
        const result = await activateDemo();
        setDemoLoading(false);

        if (result.success) {
            setMessageModal({
                open: true,
                isSuccess: true,
                title: 'Periodo de Prueba Activado',
                content: 'Disfruta de todas las funciones de la versión completa durante 3 días. Aprovecha al máximo la herramienta.'
            });
        } else if (result.status === 'DEMO_USED') {
            setMessageModal({
                open: true,
                isSuccess: false,
                title: 'Prueba no disponible',
                content: 'El periodo de prueba ya fue utilizado en este dispositivo. Contacta a soporte para adquirir tu licencia comercial.'
            });
        } else if (result.status === 'RPC_NOT_FOUND') {
            setMessageModal({
                open: true,
                isSuccess: false,
                title: 'Error de Configuración',
                content: 'Las funciones de activación no están instaladas en el servidor. Por favor contacta al administrador del sistema para resolver este problema.'
            });
        } else if (result.status === 'SERVER_ERROR') {
            setMessageModal({
                open: true,
                isSuccess: false,
                title: 'Sin Conexión',
                content: 'No se pudo conectar con el servidor de activación. Verifica tu conexión a internet e inténtalo de nuevo.'
            });
        }
    };

    const copyToClipboard = () => {
        if (typeof window !== 'undefined') {
            navigator.clipboard.writeText(deviceId);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const openWhatsApp = () => {
        const message = `Hola! Quiero adquirir una licencia Premium para PreciosAlDía Bodega. Mi ID de instalación es: ${deviceId}`;
        const url = `https://wa.me/584124340546?text=${encodeURIComponent(message)}`;
        window.open(url, '_blank');
    };

    // --- Config por variante ---
    let title, message, Icon, iconColor, benefits;

    if (isShop) {
        title = <span>PreciosAlDía <span className="text-brand dark:text-brand font-black">Business</span></span>;
        message = "Optimiza las ventas, el inventario y las cuentas de tu negocio.";
        Icon = Store;
        iconColor = "text-brand dark:text-brand animate-pulse";
        benefits = (
            <>
                <BenefitItem icon={<CreditCard size={15} className="text-brand" />} text="Punto de Venta Multimoneda ($, Bs, COP)" />
                <BenefitItem icon={<Package size={15} className="text-brand" />} text="Control de Inventario y Alertas de Stock" />
                <BenefitItem icon={<Users size={15} className="text-brand" />} text="Registro de Clientes y Cuentas por Cobrar" />
                <BenefitItem icon={<FileText size={15} className="text-brand" />} text="Arqueos de Caja y Reportes en PDF" />
                <BenefitItem icon={<Share2 size={15} className="text-brand" />} text="Envío de Recibos Digitales por WhatsApp" />
                <BenefitItem icon={<Cloud size={15} className="text-brand" />} text="Copia de seguridad automática en internet" />
            </>
        );
    } else {
        title = <span>PreciosAlDía <span className="text-brand dark:text-brand font-black">Premium</span></span>;
        message = <span>Se requiere una suscripción activa para usar <strong>{featureName}</strong>.</span>;
        Icon = Lock;
        iconColor = "text-brand";
        benefits = (
            <>
                <BenefitItem icon={<CreditCard size={15} className="text-brand" />} text="Acceso Completo al Punto de Venta" />
                <BenefitItem icon={<Package size={15} className="text-brand" />} text="Gestión de Inventario y Stock" />
                <BenefitItem icon={<Users size={15} className="text-brand" />} text="Registro de Cuentas de Clientes" />
                <BenefitItem icon={<FileText size={15} className="text-brand" />} text="Reportes Históricos en PDF" />
                <BenefitItem icon={<Cloud size={15} className="text-brand" />} text="Respaldo seguro de tus datos" />
                <BenefitItem icon={<Check size={15} className="text-emerald-500" />} text="Soporte Técnico de Alta Prioridad" />
            </>
        );
    }

    return (
        <div className="flex flex-col items-center justify-center h-full p-2 text-center overflow-hidden px-4">
            <style>{`
                @media (max-height: 600px) {
                    .benefits-list { display: none; }
                }
            `}</style>

            <div className="w-full max-w-[320px] sm:max-w-sm max-h-[95%] overflow-y-auto scrollbar-hide rounded-[2rem] p-4 pb-6 relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-tone-lg">

                {/* Decorative Background */}
                <div className="absolute top-0 right-0 -mr-16 -mt-16 w-32 h-32 bg-accent-500/10 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-32 h-32 bg-brand/10 dark:bg-brand/5 rounded-full blur-3xl pointer-events-none" />

                {/* Icon & Title */}
                <div className="mb-2 relative z-10">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 shadow-tone-sm">
                        <Icon className={iconColor} size={24} strokeWidth={2} />
                    </div>
                    <h2 className="text-xl font-black mb-1 tracking-tight text-slate-900 dark:text-white leading-tight">
                        {title}
                    </h2>
                    <p className="text-xs font-medium leading-tight text-slate-500 dark:text-slate-400 px-1">
                        {message}
                    </p>
                </div>

                {/* Benefits */}
                <div className="benefits-list space-y-1 mb-3 text-left relative z-10 px-1">
                    {benefits}
                </div>

                {/* CTA: Solicitar Licencia */}
                <button
                    onClick={openWhatsApp}
                    className="w-full bg-brand hover:bg-brand-dark text-white dark:text-slate-950 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 mb-2 transition-all shadow-lg shadow-brand/20 hover:-translate-y-0.5 active:scale-95 text-sm"
                >
                    <Send size={16} className="fill-white dark:fill-slate-950" />
                    <span>Solicitar Licencia</span>
                </button>

                {/* CTA: Probar gratis 3 días */}
                <button
                    onClick={handleActivateDemo}
                    disabled={demoUsed || demoLoading}
                    className={`w-full py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 mb-3 text-sm font-bold transition-all border active:scale-95
                        ${demoUsed
                            ? 'bg-slate-100 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 border-transparent cursor-not-allowed'
                            : 'bg-brand-light dark:bg-slate-800/20 text-brand-dark dark:text-brand border-brand/20 dark:border-slate-800/30 hover:bg-brand-light/70 dark:hover:bg-slate-800/30'
                        }`}
                >
                    <Gift size={16} />
                    <span>{demoUsed ? 'Demo ya utilizada' : demoLoading ? 'Activando...' : 'Probar gratis 3 días'}</span>
                </button>

                {/* Device ID */}
                <div className="bg-slate-50/50 dark:bg-slate-900/50 rounded-xl p-2.5 mb-3 border border-slate-200 dark:border-slate-800/60">
                    <p className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-0.5 font-bold leading-tight">Tu ID de Instalación</p>
                    <div className="flex items-center justify-between gap-2">
                        <code className="text-xs sm:text-sm font-mono font-bold text-slate-900 dark:text-slate-200 tracking-tight break-all pr-1 select-all">
                            {deviceId}
                        </code>
                        <button
                            onClick={copyToClipboard}
                            type="button"
                            className="p-1.5 bg-white dark:bg-slate-800 hover:scale-105 shadow-tone-sm border border-slate-200 dark:border-slate-750 rounded-lg transition-all text-slate-400 dark:text-slate-300 hover:text-brand hover:border-brand"
                            title="Copiar ID"
                        >
                            {copied ? <Check size={14} className="text-brand" /> : <Copy size={14} />}
                        </button>
                    </div>
                </div>

                {/* QR de Activación */}
                <div className="border-t border-slate-200 dark:border-slate-800/80 pt-3 flex flex-col items-center">
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mb-1.5 font-bold uppercase tracking-wider leading-tight">
                        Escanear para Activar o Verificar
                    </p>
                    <div className="p-2 bg-white border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm mb-1.5">
                        <canvas ref={qrCanvasRef} />
                    </div>
                    <p className="text-[9px] text-slate-400 leading-normal max-w-[240px]">
                        Escanea este código QR desde la estación maestra para activar la licencia de este dispositivo.
                    </p>
                </div>

                {/* Modal de Mensajes */}
                <Modal
                    isOpen={messageModal.open}
                    onClose={() => setMessageModal({ ...messageModal, open: false })}
                    title={messageModal.title}
                >
                    <div className="text-center py-4">
                        <p className="text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
                            {messageModal.content}
                        </p>
                        <button
                            onClick={() => {
                                setMessageModal({ ...messageModal, open: false });
                                if (messageModal.isSuccess) window.location.reload();
                            }}
                            className="w-full py-3 bg-brand hover:bg-brand-dark text-white dark:text-slate-950 font-bold rounded-xl shadow-lg shadow-brand/20 active:scale-95 transition-all"
                        >
                            Entendido
                        </button>
                    </div>
                </Modal>

            </div>
        </div>
    );
}

function BenefitItem({ icon, text }) {
    return (
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <div className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 shadow-sm">
                {icon}
            </div>
            <span>{text}</span>
        </div>
    );
}
