/**
 * Modal de la Caja Principal para:
 *   · conectar otra caja PC o abrir Supervisor móvil/PC (QR + IP + código 6 dígitos),
 *   · exportar o restaurar un respaldo completo (F-21),
 *   · activar licencia offline RSA para 3+ cajas (F-22).
 */
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, RefreshCw, Download, Upload, Wifi, Loader2, CheckCircle2, KeyRound, Smartphone, Globe, Copy, ShieldCheck, AlertTriangle, ClipboardPaste, MessageCircle, Tag, Clock } from 'lucide-react';
import { NubeModal, ConfirmModal, PinInput } from '../nube/NubeTeamUI';
import { NubeError } from '../nube/NubeScreens';
import { getNubeLicense, setNubeLicense } from '../nube/nubeLicense';
import { buildCloudSupervisorUrl, getLanCloudBridgeConfig } from './cloudSupervisorClient';
import { getElectronLanApi } from './lanConfig';

const ESTACION_ACTIVATION_ORIGIN = 'https://estacion-precios-al-dia.preciosaldiaoficial.workers.dev';

/** Extrae un token firmado `base64.base64` desde texto pegado (WhatsApp, .pdalic JSON o token directo). */
function extractLicenseToken(rawInput) {
    const trimmed = String(rawInput ?? '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed?.token === 'string' && parsed.token.trim()) {
                return parsed.token.trim().replace(/\s+/g, '');
            }
        } catch {
            // Continuar con extracción por patrón
        }
    }
    const direct = trimmed.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=_-]{16,}\.[A-Za-z0-9+/=_-]{16,}$/.test(direct)) {
        return direct;
    }
    const match = trimmed.match(/[A-Za-z0-9+/=_-]{20,}\.[A-Za-z0-9+/=_-]{20,}/);
    return match ? match[0].trim() : trimmed;
}

/** Decodifica solo la cabecera visible del token para mostrar vista previa antes de activar (la firma RSA se valida en el servidor). */
function previewLicenseToken(rawInput) {
    const token = extractLicenseToken(rawInput);
    if (!token || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    try {
        const b64 = parts[0].replace(/-/g, '+').replace(/_/g, '/');
        const jsonStr = decodeURIComponent(escape(atob(b64)));
        const payload = JSON.parse(jsonStr);
        if (!payload || typeof payload !== 'object') return null;
        return {
            accountId: payload.accountId ?? payload.account_id ?? null,
            maxCajas: Number(payload.maxCajas ?? payload.max_cajas ?? 0) || null,
            maxSedes: Number(payload.maxSedes ?? payload.max_sedes ?? 0) || null,
            perpetual: payload.perpetual === true,
            expiresAt: payload.expiresAt ?? payload.expires_at ?? null,
            status: payload.status || 'active',
        };
    } catch {
        return null;
    }
}

function formatRelativeSync(iso) {
    if (!iso) return { text: 'Aún sin envíos confirmados', stale: true };
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return { text: 'Fecha desconocida', stale: true };
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    const exact = new Date(ms).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
    let rel;
    if (diffSec < 60) rel = 'hace menos de 1 min';
    else if (diffSec < 3600) rel = `hace ${Math.floor(diffSec / 60)} min`;
    else if (diffSec < 86400) rel = `hace ${Math.floor(diffSec / 3600)} h`;
    else rel = `hace ${Math.floor(diffSec / 86400)} d`;
    return { text: `${rel} (${exact})`, stale: diffSec > 15 * 60 };
}

function summarizeLanSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    const rawDate = snap.exportedAt || snap.createdAt || snap.timestamp || null;
    let dateLabel = null;
    if (rawDate) {
        const d = new Date(rawDate);
        if (!Number.isNaN(d.getTime())) {
            dateLabel = d.toLocaleString('es-VE', { dateStyle: 'medium', timeStyle: 'short' });
        }
    }
    const tables = snap.tables && typeof snap.tables === 'object' ? snap.tables : null;
    const bizName = tables?.['public.accounts']?.[0]?.name || snap.accountName || snap.businessName || null;
    const parts = [];
    if (tables) {
        const sales = Array.isArray(tables['public.sales']) ? tables['public.sales'].length : 0;
        const members = Array.isArray(tables['public.account_members']) ? tables['public.account_members'].length : 0;
        const devices = Array.isArray(tables['public.account_devices']) ? tables['public.account_devices'].length : 0;
        const records = Array.isArray(tables['public.account_records']) ? tables['public.account_records'].length : 0;
        if (records) parts.push(`${records} registro(s)`);
        if (sales) parts.push(`${sales} venta(s)`);
        if (devices) parts.push(`${devices} equipo(s)`);
        if (members) parts.push(`${members} empleado(s)`);
    }
    return { dateLabel, bizName, summary: parts.length ? parts.join(', ') : null };
}

export default function LanPairingModal({ client, accountId, initialTab = 'conectar', license = null, cajasCount = null, isLicenseSuspended = false, onRestored, onLicenseApplied, onClose }) {
    const effectiveLicense = license || getNubeLicense();
    const suspendedNow = Boolean(isLicenseSuspended || effectiveLicense?.status === 'suspended');
    const [tab, setTab] = useState(initialTab || 'conectar'); // conectar | internet | respaldo | licencia
    const [info, setInfo] = useState(null);
    const [pairingSecondsLeft, setPairingSecondsLeft] = useState(null);
    const [selectedUrl, setSelectedUrl] = useState('');
    const [qrDataUrl, setQrDataUrl] = useState('');
    const [supervisorQrUrl, setSupervisorQrUrl] = useState('');
    const [pwaInstallQrUrl, setPwaInstallQrUrl] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [statusMsg, setStatusMsg] = useState(null);
    const [copiedKey, setCopiedKey] = useState(null);
    const copyTimerRef = useRef(null);
    const [licenseToken, setLicenseToken] = useState('');
    const [promoCode, setPromoCode] = useState('');
    const [promoBusy, setPromoBusy] = useState(false);
    const [promoRedeemed, setPromoRedeemed] = useState(null);
    const [qrActivation, setQrActivation] = useState(null); // { requestId, pollSecret, expiresAtMs, qrDataUrl, status: 'pending'|'expired'|'fulfilled' }
    const [qrActivationBusy, setQrActivationBusy] = useState(false);
    const [qrSecondsLeft, setQrSecondsLeft] = useState(0);
    const [pendingRestoreFile, setPendingRestoreFile] = useState(null);
    const [autoStart, setAutoStart] = useState({ loaded: false, supported: false, enabled: false });
    const [autoStartBusy, setAutoStartBusy] = useState(false);

    useEffect(() => () => {
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    }, []);

    const copyText = async (key, value, label = 'Copiado al portapapeles.') => {
        if (!value) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(value);
            } else {
                const ta = document.createElement('textarea');
                ta.value = value;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopiedKey(key);
            setError(null);
            setStatusMsg(label);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
        } catch {
            setError('No se pudo copiar automáticamente; selecciona el texto manualmente.');
        }
    };
    const envCloud = getLanCloudBridgeConfig();
    const [bridgeStatus, setBridgeStatus] = useState(null);
    const [bridgeForm, setBridgeForm] = useState({
        cloudUrl: envCloud.url || '',
        cloudAnonKey: envCloud.key || '',
        ownerPin: '',
        supervisorCode: '',
    });

    const refreshBridge = async () => {
        if (!client?.lan?.getBridgeStatus) return;
        try {
            const st = await client.lan.getBridgeStatus();
            setBridgeStatus(st);
            setBridgeForm((f) => ({
                ...f,
                cloudUrl: st.cloudUrl || f.cloudUrl,
                supervisorCode: st.supervisorCode || f.supervisorCode,
            }));
        } catch {
            /* opcional */
        }
    };

    const generate = async () => {
        if (!client?.lan?.generatePairingCode) return;
        setBusy(true);
        setError(null);
        try {
            const data = await client.lan.generatePairingCode(accountId);
            setInfo(data);
            setSelectedUrl(data.primaryUrl || data.urls?.[0] || '');
        } catch (err) {
            setError(err?.message || 'No se pudo generar el código de conexión.');
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        let cancelled = false;
        const api = getElectronLanApi();
        if (api?.getAutoStart) {
            api.getAutoStart()
                .then((res) => {
                    if (cancelled || !res) return;
                    setAutoStart({
                        loaded: true,
                        supported: Boolean(res.supported),
                        enabled: Boolean(res.enabled),
                    });
                })
                .catch(() => {
                    if (!cancelled) setAutoStart({ loaded: true, supported: false, enabled: false });
                });
        }
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const activeUrl = selectedUrl || info?.primaryUrl;
        if (!info?.code || !activeUrl) {
            setQrDataUrl('');
            setSupervisorQrUrl('');
            return undefined;
        }
        const qrPayload = JSON.stringify({ url: activeUrl, code: info.code });
        Promise.all([
            QRCode.toDataURL(qrPayload, { width: 220, margin: 2 }),
            QRCode.toDataURL(`${activeUrl}/?supervisor=1`, { width: 220, margin: 2 }),
        ])
            .then(([img, supImg]) => {
                if (!cancelled) {
                    setQrDataUrl(img);
                    setSupervisorQrUrl(supImg);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setQrDataUrl('');
                    setSupervisorQrUrl('');
                }
            });
        return () => {
            cancelled = true;
        };
    }, [info?.code, info?.primaryUrl, selectedUrl]);

    useEffect(() => {
        generate();
        refreshBridge();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!info?.expiresAt) {
            setPairingSecondsLeft(null);
            return undefined;
        }
        const expMs = Date.parse(info.expiresAt);
        if (Number.isNaN(expMs)) {
            setPairingSecondsLeft(null);
            return undefined;
        }
        const tick = () => setPairingSecondsLeft(Math.max(0, Math.ceil((expMs - Date.now()) / 1000)));
        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }, [info?.expiresAt]);

    const cloudSupervisorLink = bridgeStatus?.enabled && bridgeStatus?.supervisorCode && envCloud.webUrl
        ? buildCloudSupervisorUrl(envCloud.webUrl, bridgeStatus.supervisorCode, { install: true })
        : '';
    const pwaInstallLink = cloudSupervisorLink
        || (envCloud.webUrl ? buildCloudSupervisorUrl(envCloud.webUrl, '', { install: true }) : '');
    const cloudQrUrl = cloudSupervisorLink ? pwaInstallQrUrl : '';

    useEffect(() => {
        let cancelled = false;
        if (!pwaInstallLink) {
            setPwaInstallQrUrl('');
            return undefined;
        }
        QRCode.toDataURL(pwaInstallLink, { width: 260, margin: 2, errorCorrectionLevel: 'M' })
            .then((img) => {
                if (!cancelled) setPwaInstallQrUrl(img);
            })
            .catch(() => {
                if (!cancelled) setPwaInstallQrUrl('');
            });
        return () => {
            cancelled = true;
        };
    }, [pwaInstallLink]);

    const downloadBackup = async () => {
        setBusy(true);
        setError(null);
        setStatusMsg(null);
        try {
            const snap = await client.lan.exportSnapshot();
            const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10);
            a.href = url;
            a.download = `respaldo-lan-${stamp}.json`;
            a.click();
            URL.revokeObjectURL(url);
            setStatusMsg('Respaldo descargado correctamente.');
        } catch (err) {
            setError(err?.message || 'No se pudo descargar el respaldo.');
        } finally {
            setBusy(false);
        }
    };

    const handleRestoreFile = async (file) => {
        if (!file) return;
        setError(null);
        setStatusMsg(null);
        try {
            const snap = JSON.parse(await file.text());
            if (!snap || typeof snap !== 'object') {
                setError('El archivo elegido no es un respaldo válido de Caja Principal.');
                return;
            }
            const meta = summarizeLanSnapshot(snap);
            setPendingRestoreFile({ file, snap, meta });
        } catch {
            setError('No se pudo leer el archivo JSON. Verifica que sea un respaldo válido.');
        }
    };

    const confirmRestoreFile = async () => {
        const pending = pendingRestoreFile;
        setPendingRestoreFile(null);
        if (!pending) return;
        setBusy(true);
        setError(null);
        setStatusMsg(null);
        try {
            const snap = pending.snap || JSON.parse(await pending.file.text());
            await client.lan.restoreSnapshot(snap);
            setStatusMsg('Respaldo restaurado y verificado. Todas las cajas verán los datos al reconectar.');
            onRestored?.();
        } catch (err) {
            setError(err?.message || 'No se pudo restaurar el respaldo.');
        } finally {
            setBusy(false);
        }
    };

    const applyLicenseValue = async (rawInput) => {
        const tokenToApply = extractLicenseToken(rawInput);
        if (!tokenToApply) return;
        setBusy(true);
        setError(null);
        setStatusMsg(null);
        try {
            const res = await client.lan.applyLicense(tokenToApply);
            if (res?.license) setNubeLicense(res.license);
            const max = res?.license?.max_cajas || '';
            setStatusMsg(`Licencia activada${max ? ` (${max} cajas permitidas)` : ''}.`);
            setLicenseToken('');
            onLicenseApplied?.(res?.license);
        } catch (err) {
            setError(err?.message || 'No se pudo activar ese código de licencia.');
        } finally {
            setBusy(false);
        }
    };

    const handlePasteLicense = async () => {
        setError(null);
        try {
            const text = await navigator.clipboard?.readText?.();
            if (!text || !text.trim()) {
                setError('El portapapeles está vacío. Copia el código de licencia primero.');
                return;
            }
            const extracted = extractLicenseToken(text);
            setLicenseToken(extracted);
            setStatusMsg('Código pegado. Revisa el resumen y pulsa Activar licencia.');
        } catch {
            setError('No se pudo leer el portapapeles automáticamente. Pégalo con Ctrl+V en el cuadro.');
        }
    };

    useEffect(() => {
        if (tab !== 'licencia' || !client?.lan?.getPromoStatus) return;
        let cancelled = false;
        client.lan.getPromoStatus()
            .then((res) => { if (!cancelled) setPromoRedeemed(res?.redeemed || null); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [tab, client]);

    const handleRedeemPromo = async () => {
        const clean = String(promoCode || '').trim().toUpperCase();
        if (!clean || !client?.lan?.redeemPromoCode) return;
        setPromoBusy(true);
        setError(null);
        setStatusMsg(null);
        try {
            const res = await client.lan.redeemPromoCode(clean);
            if (res?.license) setNubeLicense(res.license);
            setPromoRedeemed(res?.promo || { code: clean });
            setPromoCode('');
            const days = res?.promo?.days;
            setStatusMsg(`¡Código ${res?.promo?.code || clean} canjeado!${days ? ` Se sumaron +${days} días a tu prueba.` : ''}`);
            onLicenseApplied?.(res?.license);
        } catch (err) {
            setError(err?.message || 'No se pudo canjear el código promocional.');
        } finally {
            setPromoBusy(false);
        }
    };

    useEffect(() => {
        if (tab !== 'licencia' && qrActivation?.status === 'pending') {
            setQrActivation(null);
        }
    }, [tab, qrActivation?.status]);

    useEffect(() => {
        if (!qrActivation || qrActivation.status !== 'pending') return undefined;
        let cancelled = false;
        const tickCountdown = () => {
            const left = Math.max(0, Math.ceil((qrActivation.expiresAtMs - Date.now()) / 1000));
            setQrSecondsLeft(left);
            if (left <= 0) {
                setQrActivation((prev) => (prev ? { ...prev, status: 'expired' } : null));
            }
        };
        tickCountdown();
        const cdTimer = setInterval(tickCountdown, 1000);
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
                    await applyLicenseValue(data.token);
                } else if (data?.status === 'expired') {
                    clearInterval(pollTimer);
                    clearInterval(cdTimer);
                    setQrActivation((prev) => (prev ? { ...prev, status: 'expired' } : null));
                }
            } catch {
                // Reintentar en el siguiente ciclo si hay microcorte de internet
            }
        }, 3000);

        return () => {
            cancelled = true;
            clearInterval(pollTimer);
            clearInterval(cdTimer);
        };
    }, [qrActivation?.requestId, qrActivation?.pollSecret, qrActivation?.status, qrActivation?.expiresAtMs]);

    const handleStartQrActivation = async (lanBusinessCode) => {
        if (!lanBusinessCode) return;
        setQrActivationBusy(true);
        setError(null);
        setStatusMsg(null);
        try {
            const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || 'Mi Negocio') : 'Mi Negocio';
            const resp = await fetch(`${ESTACION_ACTIVATION_ORIGIN}/api/activation/request`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: lanBusinessCode, businessName: bizName }),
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
            setError(err?.message || 'Sin conexión a internet para generar el QR. Usa tu código de un solo uso abajo.');
        } finally {
            setQrActivationBusy(false);
        }
    };

    const handleActivateLicense = async (e) => {
        e.preventDefault();
        await applyLicenseValue(licenseToken);
    };

    return (
        <NubeModal title="Caja Principal · Red Local" onClose={onClose} testId="lan-pairing-modal">
            <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-4" role="tablist">
                {[
                    ['conectar', 'Conectar'],
                    ['internet', 'Internet'],
                    ['respaldo', 'Respaldos'],
                    ['licencia', 'Licencia'],
                ].map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={tab === id}
                        onClick={() => { setTab(id); setError(null); setStatusMsg(null); }}
                        className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${tab === id ? 'bg-white dark:bg-slate-900 text-brand shadow-sm' : 'text-slate-500'}`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <NubeError message={error} />
            {statusMsg && (
                <p role="status" className="text-xs font-bold text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2 mb-3 flex items-center gap-1.5">
                    <CheckCircle2 size={14} /> {statusMsg}
                </p>
            )}

            {tab === 'conectar' && (
                busy && !info ? (
                    <div className="flex justify-center py-8 text-brand">
                        <Loader2 size={24} className="animate-spin" />
                    </div>
                ) : info ? (
                    <div className="space-y-3">
                        {effectiveLicense && typeof cajasCount === 'number' && cajasCount >= Math.max(1, Number(effectiveLicense.max_cajas) || 1) && (
                            <div
                                role="note"
                                data-testid="lan-pairing-limit-notice"
                                className="rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed"
                            >
                                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                <span>
                                    <strong>Límite de cajas alcanzado ({cajasCount} de {effectiveLicense.max_cajas}):</strong>{' '}
                                    puedes usar este código para <strong>reconectar una caja ya registrada</strong> o vincular un equipo de <strong>solo consulta</strong>. Para añadir una caja nueva, expulsa una existente o amplía tu licencia en la pestaña{' '}
                                    <button type="button" onClick={() => setTab('licencia')} className="underline font-black cursor-pointer">Licencia</button>.
                                </span>
                            </div>
                        )}
                        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 p-3 space-y-3">
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                Para conectar otra <strong>Caja PC</strong>, escanea el QR o copia la dirección de red y el código de 6 dígitos (dura 10 minutos; al cerrar y reabrir se emite uno nuevo):
                            </p>

                            <div className="flex flex-col sm:flex-row items-center gap-3">
                                {qrDataUrl && (
                                    <div className="flex flex-col items-center gap-1 shrink-0">
                                        <div className="rounded-2xl border border-slate-200 bg-white p-2">
                                            <img src={qrDataUrl} alt="QR de conexión LAN" className="w-32 h-32 block" style={{ imageRendering: 'pixelated' }} />
                                        </div>
                                        <span className="text-xs font-bold text-slate-500">QR Caja PC</span>
                                    </div>
                                )}

                                <div className="w-full flex-1 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 p-3 text-center space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">Código temporal</p>
                                        {pairingSecondsLeft !== null && (
                                            <span
                                                data-testid="lan-pairing-countdown"
                                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-mono font-bold tabular-nums ${
                                                    pairingSecondsLeft === 0
                                                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                        : 'bg-brand/10 text-brand'
                                                }`}
                                            >
                                                <Clock size={11} aria-hidden="true" />
                                                {pairingSecondsLeft === 0
                                                    ? 'Vencido'
                                                    : `${Math.floor(pairingSecondsLeft / 60)}:${String(pairingSecondsLeft % 60).padStart(2, '0')}`}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center justify-center gap-2">
                                        <span className="text-3xl font-black tracking-[0.22em] text-brand font-mono select-all" data-testid="lan-pairing-code">
                                            {info.code}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        data-testid="lan-copy-pairing-code"
                                        onClick={() => copyText('pairing-code', info.code, 'Código temporal copiado.')}
                                        className={`w-full min-h-[40px] rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                            copiedKey === 'pairing-code'
                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand hover:text-brand'
                                        }`}
                                    >
                                        {copiedKey === 'pairing-code' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                                        {copiedKey === 'pairing-code' ? '¡Código copiado!' : 'Copiar código'}
                                    </button>
                                </div>
                            </div>

                            {(() => {
                                const availableUrls = (info.urls?.length ? info.urls : [info.primaryUrl]).filter(Boolean);
                                const activeUrl = selectedUrl || info.primaryUrl || availableUrls[0];
                                return (
                                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                                            <Wifi size={12} className="text-brand" /> Direcciones de esta Caja Principal
                                        </p>
                                        {availableUrls.length <= 1 ? (
                                            availableUrls.map((u) => {
                                                const key = `url-${u}`;
                                                const isCopied = copiedKey === key;
                                                return (
                                                    <div key={u} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => copyText(key, u, 'Dirección IP copiada.')}
                                                            title="Toca para copiar dirección IP"
                                                            className="min-w-0 flex-1 text-left text-xs font-mono font-bold text-slate-700 dark:text-slate-200 truncate hover:text-brand cursor-pointer"
                                                        >
                                                            {u}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid="lan-copy-primary-url"
                                                            onClick={() => copyText(key, u, 'Dirección IP copiada.')}
                                                            className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                                                                isCopied
                                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 hover:border-brand hover:text-brand'
                                                            }`}
                                                        >
                                                            {isCopied ? <CheckCircle2 size={12} /> : <Copy size={12} />}
                                                            {isCopied ? 'Copiado' : 'Copiar'}
                                                        </button>
                                                    </div>
                                                );
                                            })
                                        ) : (
                                            <div className="space-y-1.5">
                                                {availableUrls.map((u) => {
                                                    const isActive = u === activeUrl;
                                                    const key = `url-${u}`;
                                                    const isCopied = copiedKey === key;
                                                    return (
                                                        <div key={u} className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelectedUrl(u)}
                                                                aria-pressed={isActive}
                                                                data-testid={`lan-url-option-${u}`}
                                                                className={`min-w-0 flex-1 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-mono font-bold transition-colors cursor-pointer ${
                                                                    isActive
                                                                        ? 'bg-brand/10 text-brand border border-brand/30'
                                                                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                                                                }`}
                                                            >
                                                                <span className="truncate">{u}</span>
                                                                {isActive && (
                                                                    <span className="shrink-0 rounded bg-brand text-white px-1.5 py-0.5 text-[10px] font-sans font-black uppercase tracking-wide">
                                                                        En QR
                                                                    </span>
                                                                )}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                data-testid={`lan-copy-url-${u}`}
                                                                onClick={() => copyText(key, u, 'Dirección IP copiada.')}
                                                                title={`Copiar ${u}`}
                                                                className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                                                                    isCopied
                                                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 hover:border-brand hover:text-brand'
                                                                }`}
                                                            >
                                                                {isCopied ? <CheckCircle2 size={12} /> : <Copy size={12} />}
                                                                {isCopied ? 'Copiado' : 'Copiar'}
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            <button
                                type="button"
                                disabled={busy}
                                onClick={generate}
                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-200 flex items-center justify-center gap-1.5 hover:border-slate-300 cursor-pointer"
                            >
                                <RefreshCw size={14} /> Generar código nuevo
                            </button>
                        </div>

                        {pwaInstallLink && (
                            <div
                                data-testid="lan-connect-pwa-card"
                                className="rounded-2xl border border-brand/20 bg-brand-light/30 dark:bg-brand/10 p-3 space-y-2.5"
                            >
                                <div className="flex flex-col sm:flex-row items-center gap-3">
                                    {pwaInstallQrUrl && (
                                        <div className="rounded-xl border border-slate-200 bg-white p-2 shrink-0">
                                            <img
                                                src={pwaInstallQrUrl}
                                                alt="QR para instalar Supervisor"
                                                data-testid="lan-connect-pwa-qr"
                                                className="w-32 h-32 block"
                                                style={{ imageRendering: 'pixelated' }}
                                            />
                                        </div>
                                    )}
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                        <p className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                            <Smartphone size={13} className="text-brand shrink-0" />
                                            Instalar Supervisor en tu celular
                                        </p>
                                        {bridgeStatus?.enabled && bridgeStatus?.supervisorCode ? (
                                            <div className="space-y-1.5">
                                                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                                                    Escanea para instalar la app y conectar directo:
                                                </p>
                                                <button
                                                    type="button"
                                                    data-testid="lan-copy-pwa-code"
                                                    onClick={() => copyText('pwa-sup-code', bridgeStatus.supervisorCode, 'Código de Supervisor copiado.')}
                                                    title="Toca para copiar código de Supervisor"
                                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono font-black transition-colors cursor-pointer ${
                                                        copiedKey === 'pwa-sup-code'
                                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-700 dark:text-emerald-300'
                                                            : 'bg-white dark:bg-slate-900 border-sky-200 dark:border-sky-800 text-brand hover:border-brand'
                                                    }`}
                                                >
                                                    <span>{bridgeStatus.supervisorCode}</span>
                                                    {copiedKey === 'pwa-sup-code' ? <CheckCircle2 size={12} /> : <Copy size={12} />}
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                                                    Escanea para instalar la app en tu celular y conectarte desde cualquier lugar.
                                                </p>
                                                <button
                                                    type="button"
                                                    data-testid="lan-goto-internet-tab"
                                                    onClick={() => { setTab('internet'); setError(null); setStatusMsg(null); }}
                                                    className="inline-flex items-center gap-1 rounded-lg bg-brand text-white px-2.5 py-1 text-[11px] font-black cursor-pointer"
                                                >
                                                    <Globe size={12} /> Activar acceso por internet (código + PIN)
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {supervisorQrUrl && (
                                    <details className="rounded-xl border border-brand/20 bg-white/80 dark:bg-slate-900/60 px-3 py-2">
                                        <summary className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                                            ¿Prefieres abrir Supervisor solo por Wi-Fi local (sin instalar app)?
                                        </summary>
                                        <div className="pt-2.5 flex flex-col items-center gap-2">
                                            <div className="rounded-xl border border-slate-200 bg-white p-2">
                                                <img src={supervisorQrUrl} alt="QR Supervisor móvil" className="w-32 h-32 block" style={{ imageRendering: 'pixelated' }} />
                                            </div>
                                            {(() => {
                                                const supUrl = `${selectedUrl || info.primaryUrl}/?supervisor=1`;
                                                const isCopied = copiedKey === 'wifi-sup-url';
                                                return (
                                                    <button
                                                        type="button"
                                                        onClick={() => copyText('wifi-sup-url', supUrl, 'Enlace Wi-Fi copiado.')}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 hover:border-brand cursor-pointer"
                                                    >
                                                        <span className="truncate max-w-[210px]">{supUrl}</span>
                                                        {isCopied ? <CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> : <Copy size={12} className="shrink-0" />}
                                                    </button>
                                                );
                                            })()}
                                        </div>
                                    </details>
                                )}
                            </div>
                        )}

                        {getElectronLanApi()?.repairFirewall && (
                            <button
                                type="button"
                                data-testid="lan-repair-firewall-btn"
                                disabled={busy}
                                onClick={async () => {
                                    setBusy(true);
                                    setError(null);
                                    setStatusMsg(null);
                                    try {
                                        const res = await getElectronLanApi().repairFirewall();
                                        if (res?.ok) {
                                            setStatusMsg('Permiso de red local listo. Ya puedes conectar otras cajas y celulares.');
                                        } else {
                                            setError(res?.error || 'No se pudo aplicar el permiso de red en Windows.');
                                        }
                                    } catch (err) {
                                        setError(err?.message || 'Error al configurar el Firewall de Windows.');
                                    } finally {
                                        setBusy(false);
                                    }
                                }}
                                className="w-full rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                                <ShieldCheck size={15} aria-hidden="true" />
                                Reparar permiso de red (Firewall)
                            </button>
                        )}

                        {getElectronLanApi()?.setAutoStart && autoStart.supported && (
                            <label className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 px-3 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                        Iniciar Caja Principal con Windows
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                        Arranca la Caja Principal en segundo plano al encender esta PC y mantiene las cajas conectadas aunque cierres la ventana.
                                    </div>
                                </div>
                                <input
                                    type="checkbox"
                                    data-testid="lan-autostart-toggle"
                                    checked={autoStart.enabled}
                                    disabled={autoStartBusy}
                                    onChange={async (e) => {
                                        const nextEnabled = e.target.checked;
                                        setAutoStartBusy(true);
                                        setError(null);
                                        setStatusMsg(null);
                                        try {
                                            const res = await getElectronLanApi().setAutoStart({ enabled: nextEnabled });
                                            if (res?.ok) {
                                                setAutoStart((prev) => ({ ...prev, enabled: Boolean(res.enabled) }));
                                                setStatusMsg(
                                                    res.enabled
                                                        ? 'Inicio automático con Windows activado (en segundo plano).'
                                                        : 'Inicio automático con Windows desactivado.',
                                                );
                                            } else {
                                                setError(res?.error || 'No se pudo actualizar el inicio automático.');
                                            }
                                        } catch (err) {
                                            setError(err?.message || 'Error al configurar el inicio automático.');
                                        } finally {
                                            setAutoStartBusy(false);
                                        }
                                    }}
                                    className="h-4 w-4 shrink-0 accent-emerald-600 rounded"
                                />
                            </label>
                        )}
                    </div>
                ) : (
                    <div className="text-center py-6 text-xs text-slate-400 flex flex-col items-center gap-2">
                        <QrCode size={28} />
                        <span>No hay datos de vinculación disponibles.</span>
                    </div>
                )
            )}

            {tab === 'internet' && (
                <div className="space-y-3" data-testid="lan-bridge-tab">
                    <p className="text-xs text-slate-500 leading-relaxed">
                        Activa el puente para ver ventas y editar precios, mercancía o tasa desde <strong>Android, iOS o Windows</strong> fuera del local con internet.
                    </p>
                    {bridgeStatus?.enabled ? (() => {
                        const syncMeta = formatRelativeSync(bridgeStatus.lastSyncAt);
                        return (
                        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    <Globe size={14} /> Puente activo
                                </span>
                                {syncMeta.stale && !bridgeStatus.lastError && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-800 px-2 py-0.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                                        Sin envíos recientes
                                    </span>
                                )}
                            </div>
                            <div
                                data-testid="lan-bridge-sync-freshness"
                                className={`rounded-xl px-3 py-2 text-xs font-bold flex items-center gap-2 ${
                                    bridgeStatus.lastError
                                        ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                        : syncMeta.stale
                                            ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                            : 'bg-white/80 dark:bg-slate-900/60 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                                }`}
                            >
                                <Clock size={14} className="shrink-0" aria-hidden="true" />
                                <span>Último envío: {syncMeta.text}</span>
                            </div>
                            {bridgeStatus.lastError && (
                                <p role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 font-bold flex items-start gap-2">
                                    <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                                    <span>{bridgeStatus.lastError}</span>
                                </p>
                            )}
                            <div className="text-center py-1">
                                <p className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">Código del negocio</p>
                                <button
                                    type="button"
                                    data-testid="lan-bridge-code"
                                    onClick={() => copyText('bridge-code', bridgeStatus.supervisorCode, 'Código del negocio copiado.')}
                                    title="Copiar código del negocio"
                                    className="inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 bg-white/80 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 text-2xl font-black tracking-widest text-brand font-mono cursor-pointer transition-colors shadow-2xs"
                                >
                                    <span>{bridgeStatus.supervisorCode}</span>
                                    {copiedKey === 'bridge-code'
                                        ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                                        : <Copy size={18} className="text-slate-400 shrink-0" />}
                                </button>
                                <p className="text-xs font-bold mt-1 text-emerald-700 dark:text-emerald-300">
                                    {copiedKey === 'bridge-code' ? '¡Código copiado!' : 'Toca para copiar'}
                                </p>
                            </div>
                            {cloudSupervisorLink && (
                                <div className="rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 p-3 flex flex-col items-center gap-2">
                                    {cloudQrUrl && (
                                        <div className="rounded-xl border border-slate-200 bg-white p-2.5 shrink-0">
                                            <img
                                                src={cloudQrUrl}
                                                alt="QR Supervisor por internet"
                                                data-testid="lan-bridge-qr"
                                                className="w-40 h-40 block"
                                                style={{ imageRendering: 'pixelated' }}
                                            />
                                        </div>
                                    )}
                                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300 text-center">
                                        Escanea desde tu celular en cualquier red (4G / Wi-Fi)
                                    </p>
                                    <button
                                        type="button"
                                        data-testid="lan-bridge-url"
                                        onClick={() => copyText('bridge-url', cloudSupervisorLink, 'Enlace copiado al portapapeles.')}
                                        title="Toca para copiar enlace"
                                        className="w-full text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg px-2.5 py-1.5 break-all text-center cursor-pointer transition-colors"
                                    >
                                        {cloudSupervisorLink}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => copyText('bridge-url', cloudSupervisorLink, 'Enlace copiado al portapapeles.')}
                                        className="w-full rounded-xl border border-emerald-200 dark:border-emerald-800 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        {copiedKey === 'bridge-url' ? <CheckCircle2 size={13} /> : <Copy size={13} />}
                                        {copiedKey === 'bridge-url' ? '¡Enlace copiado!' : 'Copiar enlace'}
                                    </button>
                                </div>
                            )}
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                        setBusy(true); setError(null); setStatusMsg(null);
                                        try {
                                            const r = await client.lan.syncBridgeNow();
                                            setBridgeStatus(r.status);
                                            setStatusMsg('Actualizado con internet.');
                                        } catch (e) { setError(e?.message); } finally { setBusy(false); }
                                    }}
                                    className="flex-1 rounded-xl bg-brand hover:bg-brand-dark text-white py-2.5 text-xs font-black cursor-pointer transition-colors"
                                >
                                    Actualizar ahora
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                        setBusy(true); setError(null);
                                        try {
                                            const r = await client.lan.disableBridge();
                                            setBridgeStatus(r.status);
                                            setStatusMsg('Puente pausado. Tus cajas en red local siguen trabajando normalmente.');
                                        } catch (e) { setError(e?.message); } finally { setBusy(false); }
                                    }}
                                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                    Pausar
                                </button>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                                <strong>Pausar</strong> solo detiene el envío por internet al Supervisor remoto; tus cajas en red local siguen trabajando y no se borra ningún dato.
                            </p>
                        </div>
                        );
                    })() : (
                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                setBusy(true); setError(null); setStatusMsg(null);
                                try {
                                    const r = await client.lan.setupBridge(bridgeForm);
                                    setBridgeStatus(r.status);
                                    setBridgeForm((f) => ({ ...f, ownerPin: '', supervisorCode: r.status?.supervisorCode || f.supervisorCode }));
                                    setStatusMsg(`Puente activado. Usa el código ${r.status?.supervisorCode} desde tu celular o PC.`);
                                } catch (err) {
                                    setError(err?.message || 'No se pudo activar el puente.');
                                } finally {
                                    setBusy(false);
                                }
                            }}
                            className="space-y-2.5"
                        >
                            {!envCloud.available && (
                                <>
                                    <input
                                        type="url"
                                        required
                                        value={bridgeForm.cloudUrl}
                                        onChange={(e) => setBridgeForm((f) => ({ ...f, cloudUrl: e.target.value }))}
                                        placeholder="URL de Supabase puente (https://....supabase.co)"
                                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                                    />
                                    <input
                                        type="text"
                                        required
                                        value={bridgeForm.cloudAnonKey}
                                        onChange={(e) => setBridgeForm((f) => ({ ...f, cloudAnonKey: e.target.value }))}
                                        placeholder="Llave anon pública de Supabase"
                                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                                    />
                                </>
                            )}
                            <div>
                                <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                    PIN de supervisor remoto (6 dígitos)
                                </span>
                                <PinInput
                                    maxLength={6}
                                    testId="lan-bridge-pin-input"
                                    value={bridgeForm.ownerPin}
                                    onChange={(v) => setBridgeForm((f) => ({ ...f, ownerPin: v }))}
                                    placeholder="6 números"
                                />
                            </div>
                            <button
                                type="submit"
                                data-testid="lan-bridge-submit"
                                disabled={busy || !bridgeForm.cloudUrl || !bridgeForm.cloudAnonKey || bridgeForm.ownerPin.length !== 6}
                                className="w-full rounded-xl bg-brand hover:bg-brand-dark text-white py-3 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
                            >
                                {busy ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                                {busy ? 'Activando…' : 'Activar Modo Supervisor por internet'}
                            </button>
                        </form>
                    )}
                </div>
            )}

            {tab === 'respaldo' && (
                <div className="space-y-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Guarda una copia completa (productos, clientes, ventas y equipo) en un pendrive o recupera el negocio si cambiaste de computadora.
                    </p>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={downloadBackup}
                        data-testid="lan-download-backup"
                        className="w-full rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white py-3 text-xs font-black flex items-center justify-center gap-2 shadow-sm shadow-brand/20 cursor-pointer transition-colors"
                    >
                        {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                        {busy ? 'Generando respaldo…' : 'Descargar respaldo completo'}
                    </button>

                    <label className="w-full rounded-xl border-2 border-dashed border-brand/40 bg-brand-light/20 hover:bg-brand-light/40 text-brand py-3 text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors">
                        <Upload size={15} /> Restaurar respaldo desde archivo
                        <input
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            disabled={busy}
                            data-testid="lan-restore-input"
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                handleRestoreFile(f);
                            }}
                        />
                    </label>
                    <div className="rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/35 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                        <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>
                            <strong>Restaurar reemplaza por completo</strong> todos los datos actuales de la Caja Principal (productos, clientes, ventas y equipo) por los del archivo elegido. Verás un resumen antes de confirmar. Si solo deseas fusionar un catálogo sin borrar ventas, usa <strong>Traer datos</strong> en la pantalla anterior.
                        </span>
                    </div>
                </div>
            )}

            {tab === 'licencia' && (() => {
                const currentStatusLabel = effectiveLicense?.status === 'suspended'
                    ? 'Suspendida'
                    : effectiveLicense?.status === 'trial'
                        ? 'Prueba'
                        : effectiveLicense?.status === 'active'
                            ? (!effectiveLicense.expires_at ? 'Permanente' : 'Activa')
                            : (effectiveLicense?.status || null);
                const currentMaxCajas = effectiveLicense?.max_cajas ? Math.max(1, Number(effectiveLicense.max_cajas)) : null;
                const currentExpLabel = effectiveLicense?.expires_at
                    ? new Date(effectiveLicense.expires_at).toLocaleDateString('es-VE', { dateStyle: 'medium' })
                    : null;
                const lanBusinessCode = accountId
                    ? (String(accountId).trim().toUpperCase().startsWith('PDL-')
                        ? String(accountId).trim().toUpperCase()
                        : `PDL-${String(accountId).trim().toUpperCase()}`)
                    : '';
                const preview = previewLicenseToken(licenseToken);
                const previewAccountNorm = preview?.accountId
                    ? String(preview.accountId).trim().replace(/^PDL-/i, '').toLowerCase()
                    : null;
                const currentAccountNorm = lanBusinessCode
                    ? lanBusinessCode.replace(/^PDL-/i, '').toLowerCase()
                    : null;
                const isOtherBusiness = Boolean(previewAccountNorm && currentAccountNorm && previewAccountNorm !== currentAccountNorm);
                const openWhatsAppWithCode = () => {
                    const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || '') : '';
                    const bizPhone = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_phone') || '') : '';
                    const parts = ['Hola! Quiero activar o renovar mi licencia de Precios al Día.'];
                    if (bizName) parts.push(`Negocio: ${bizName}`);
                    if (lanBusinessCode) parts.push(`Código del negocio: ${lanBusinessCode}`);
                    if (bizPhone) parts.push(`Mi teléfono: ${bizPhone}`);
                    window.open(`https://wa.me/584124340546?text=${encodeURIComponent(parts.join('\n'))}`, '_blank');
                };
                return (
                <div className="space-y-4">
                {effectiveLicense && currentStatusLabel && (
                    <div
                        data-testid="lan-license-current-status"
                        className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-1.5"
                    >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                                Licencia actual: {currentStatusLabel}
                            </span>
                            {currentMaxCajas && (
                                <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums">
                                    {typeof cajasCount === 'number'
                                        ? `${cajasCount} de ${currentMaxCajas} ${currentMaxCajas === 1 ? 'caja' : 'cajas'} en uso`
                                        : `Hasta ${currentMaxCajas} ${currentMaxCajas === 1 ? 'caja' : 'cajas'}`}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {currentStatusLabel === 'Permanente'
                                ? 'Tu licencia permanente no vence. Usa las opciones de abajo solo si deseas ampliar el número de cajas o aplicar otro plan.'
                                : currentStatusLabel === 'Suspendida'
                                    ? 'Tu licencia está suspendida. Activa un código o QR nuevo abajo para reactivar todas las cajas.'
                                    : currentExpLabel
                                        ? `Vence el ${currentExpLabel}. Usa las opciones de abajo para renovar o ampliar el límite de cajas.`
                                        : 'Usa las opciones de abajo para activar tu licencia definitiva o ampliar el límite de cajas.'}
                        </p>
                    </div>
                )}
                {lanBusinessCode && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5" data-testid="lan-qr-activation-card">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                <QrCode size={14} className="text-brand shrink-0" />
                                Activar licencia por QR (con internet)
                            </span>
                            {qrActivation?.status === 'pending' && (
                                <span className="text-[11px] font-mono font-bold text-brand tabular-nums">
                                    {Math.floor(qrSecondsLeft / 60)}:{String(qrSecondsLeft % 60).padStart(2, '0')}
                                </span>
                            )}
                        </div>
                        {!qrActivation ? (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Genera un QR temporal para que soporte escanee desde su teléfono y active tu licencia al instante.
                                </p>
                                <button
                                    type="button"
                                    disabled={qrActivationBusy || busy}
                                    onClick={() => handleStartQrActivation(lanBusinessCode)}
                                    data-testid="lan-qr-activation-start"
                                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand hover:bg-brand-dark disabled:opacity-50 text-white px-3 py-2 text-xs font-black cursor-pointer transition-colors"
                                >
                                    {qrActivationBusy ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
                                    {qrActivationBusy ? 'Generando…' : 'Generar QR'}
                                </button>
                            </div>
                        ) : qrActivation.status === 'pending' ? (
                            <div className="flex flex-col items-center gap-2 py-1">
                                <div className="rounded-xl border border-slate-200 bg-white p-2">
                                    <img
                                        src={qrActivation.qrDataUrl}
                                        alt="QR de activación de licencia"
                                        className="w-44 h-44 block"
                                        style={{ imageRendering: 'pixelated' }}
                                    />
                                </div>
                                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 text-center flex items-center gap-1.5">
                                    <Loader2 size={12} className="animate-spin text-brand" />
                                    Esperando activación desde la Estación…
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setQrActivation(null)}
                                    className="text-[11px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                                >
                                    Cancelar QR
                                </button>
                            </div>
                        ) : qrActivation.status === 'expired' ? (
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2">
                                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                                    El QR venció (3 min). Genera uno nuevo para activar.
                                </span>
                                <button
                                    type="button"
                                    disabled={qrActivationBusy}
                                    onClick={() => handleStartQrActivation(lanBusinessCode)}
                                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 text-[11px] font-black cursor-pointer"
                                >
                                    <RefreshCw size={11} /> Nuevo QR
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={14} className="shrink-0" />
                                ¡Licencia recibida y activada por QR!
                            </div>
                        )}
                    </div>
                )}

                {!suspendedNow && (
                <div className="rounded-xl border border-brand/25 bg-brand-light/20 dark:bg-brand/10 p-3 space-y-2" data-testid="lan-promo-card">
                    <div className="flex items-center gap-1.5">
                        <Tag size={14} className="text-brand shrink-0" />
                        <span className="text-xs font-black text-slate-800 dark:text-white">
                            ¿Tienes un código promocional?
                        </span>
                    </div>
                    {promoRedeemed?.code ? (
                        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-2.5 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300" data-testid="lan-promo-redeemed">
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span>
                                Código canjeado: <strong className="font-mono">{promoRedeemed.code}</strong>
                                {promoRedeemed.days ? ` (+${promoRedeemed.days} días)` : ''}
                            </span>
                        </div>
                    ) : (
                        <>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                Canjea códigos de promociones o de la Ruleta de Precios al Día para sumar días gratis (1 canje por negocio).
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={promoCode}
                                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleRedeemPromo(); } }}
                                    placeholder="Ej. PAD-7D-XXXX"
                                    spellCheck={false}
                                    autoCapitalize="characters"
                                    disabled={promoBusy || busy}
                                    data-testid="lan-promo-input"
                                    className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold uppercase text-slate-800 dark:text-white outline-none focus:border-brand"
                                />
                                <button
                                    type="button"
                                    onClick={handleRedeemPromo}
                                    disabled={promoBusy || busy || !promoCode.trim()}
                                    data-testid="lan-promo-submit"
                                    className="shrink-0 rounded-lg bg-brand hover:bg-brand-dark disabled:opacity-50 text-white px-3.5 py-2 text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                                >
                                    {promoBusy ? <Loader2 size={13} className="animate-spin" /> : <Tag size={13} />}
                                    {promoBusy ? 'Canjeando…' : 'Canjear'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
                )}

                <form
                    onSubmit={handleActivateLicense}
                    className="space-y-3 rounded-2xl"
                >
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        Activa tu licencia una sola vez aquí en la Caja Principal; todas las cajas conectadas quedan cubiertas automáticamente usando solo tu router aunque se caiga el internet.
                    </p>
                    {lanBusinessCode && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2" data-testid="lan-license-account-id">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                    Código de tu negocio:
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => copyText('account-id', lanBusinessCode, 'Código del negocio copiado.')}
                                        data-testid="lan-copy-account-id"
                                        className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-brand cursor-pointer"
                                    >
                                        {copiedKey === 'account-id' ? <CheckCircle2 size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                        {copiedKey === 'account-id' ? 'Copiado' : 'Copiar'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={openWhatsAppWithCode}
                                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                                    >
                                        <MessageCircle size={12} />
                                        Pedir por WhatsApp
                                    </button>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => copyText('account-id', lanBusinessCode, 'Código del negocio copiado.')}
                                title="Toca para copiar código del negocio"
                                className="w-full text-left font-mono text-[11px] font-bold break-all text-slate-800 dark:text-slate-100 hover:text-brand cursor-pointer"
                            >
                                {lanBusinessCode}
                            </button>
                        </div>
                    )}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                ¿Sin internet? Pega tu código de un solo uso:
                            </span>
                            <button
                                type="button"
                                onClick={handlePasteLicense}
                                disabled={busy}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-brand hover:border-brand cursor-pointer disabled:opacity-50"
                            >
                                <ClipboardPaste size={12} />
                                Pegar código
                            </button>
                        </div>
                        <textarea
                            rows={3}
                            spellCheck={false}
                            autoCorrect="off"
                            autoCapitalize="off"
                            value={licenseToken}
                            onChange={(e) => setLicenseToken(e.target.value)}
                            placeholder="Pega aquí el código de activación enviado por WhatsApp"
                            data-testid="lan-license-input"
                            className="w-full rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs font-mono outline-none focus:border-brand"
                        />
                    </div>
                    {preview && (
                        <div className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-start gap-2 ${
                            isOtherBusiness
                                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        }`}>
                            {isOtherBusiness
                                ? <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                                : <ShieldCheck size={14} className="shrink-0 mt-0.5 text-emerald-600" />}
                            <div>
                                {isOtherBusiness ? (
                                    <span>Atención: este código pertenece a otro negocio y será rechazado al activar.</span>
                                ) : (
                                    <span>
                                        Licencia detectada: {preview.perpetual ? 'Permanente' : (preview.status === 'trial' ? 'Prueba' : 'Mensual')}
                                        {preview.maxCajas ? ` · ${preview.maxCajas} ${preview.maxCajas === 1 ? 'caja' : 'cajas'}` : ''}
                                        {!preview.perpetual && preview.expiresAt ? ` · Vence ${new Date(preview.expiresAt).toLocaleDateString('es-VE')}` : ''}
                                    </span>
                                )}
                            </div>
                        </div>
                    )}
                    <button
                        type="submit"
                        disabled={busy || !licenseToken.trim()}
                        data-testid="lan-license-submit"
                        className="w-full rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-50 text-white py-3 text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                        {busy ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                        {busy ? 'Activando…' : 'Activar licencia'}
                    </button>
                </form>
                </div>
                );
            })()}
            {pendingRestoreFile && (
                <ConfirmModal
                    danger
                    title="¿Restaurar este respaldo?"
                    message={`Archivo: «${pendingRestoreFile.file.name}»${pendingRestoreFile.meta?.bizName ? ` · Negocio: ${pendingRestoreFile.meta.bizName}` : ''}${pendingRestoreFile.meta?.dateLabel ? ` · Fecha: ${pendingRestoreFile.meta.dateLabel}` : ''}${pendingRestoreFile.meta?.summary ? ` · Contiene: ${pendingRestoreFile.meta.summary}` : ''}. Se reemplazarán por completo los datos actuales de la Caja Principal. Conviene descargar un respaldo antes si tienes ventas recientes.`}
                    confirmLabel="Sí, restaurar"
                    onClose={() => setPendingRestoreFile(null)}
                    onConfirm={confirmRestoreFile}
                />
            )}
        </NubeModal>
    );
}
