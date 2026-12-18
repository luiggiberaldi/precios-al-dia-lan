import React, { useState, useEffect } from 'react';
import { KeyRound, ShieldAlert, ShieldCheck, Clock, Calendar, Hash, Copy, Check, Monitor, Tag, Loader2, RefreshCw, CheckCircle2, Lock, MessageCircle } from 'lucide-react';
import { SectionCard } from '../../SettingsShared';
import { productPrice } from '../../../config/licensePolicy';
import { buildPlanUpgradeWhatsappUrl, evaluatePlanFeatures, PACKAGE_TIERS } from '../../../config/planFeatures';
import { isNubeAccountsEnabled, getDeviceClient } from '../../../nube/nubeSupabase';
import { isLanModeEnabled, getLanServerUrl, isLocalMasterUrl, getSavedLanRole } from '../../../lan/lanConfig';
import { getNubeLicense, setNubeLicense, subscribeNubeLicense, isAccountLicenseValid, licenseExpiresAtMs, normalizeSuspensionReason } from '../../../nube/nubeLicense';
import { readOfflinePassport } from '../../../lan/offlinePassport';
import LanPairingModal from '../../../lan/LanPairingModal';

// Precio de venta oficial: única fuente de verdad en config/licensePolicy.js.
// Antes el número estaba escrito a mano aquí (y decía otra cosa en la Estación).
const PERMANENT_PRICE_USD = productPrice('bodega', 'permanent');

function formatDateVe(dateValue) {
    if (!dateValue) return 'N/D';
    try {
        const date = new Date(dateValue);
        return date.toLocaleDateString('es-VE', {
            day: '2-digit',
            month: 'long',
            year: 'numeric'
        });
    } catch {
        return 'N/D';
    }
}

function getDaysRemainingMs(expiresAtMs) {
    if (!expiresAtMs) return 0;
    const diffTime = expiresAtMs - Date.now();
    return Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
}

function AccountLicenseTab({ deviceId, isAdmin = true, triggerHaptic }) {
    const lanMode = isLanModeEnabled();
    const isMasterDevice = !lanMode || (isLocalMasterUrl(getLanServerUrl()) && getSavedLanRole() !== 'client');
    const canManageLicense = Boolean(isAdmin) && isMasterDevice;
    const [copied, setCopied] = useState(false);
    const [showLanLicenseModal, setShowLanLicenseModal] = useState(false);
    const [license, setLicense] = useState(getNubeLicense);
    const [promoInput, setPromoInput] = useState('');
    const [promoBusy, setPromoBusy] = useState(false);
    const [promoMsg, setPromoMsg] = useState(null);
    const [promoErr, setPromoErr] = useState(null);
    const [promoRedeemed, setPromoRedeemed] = useState(null);
    const [checkingLicense, setCheckingLicense] = useState(false);
    const [checkLicenseMsg, setCheckLicenseMsg] = useState(null);
    const [showComparePackages, setShowComparePackages] = useState(false);
    const [licenseAppliedMsg, setLicenseAppliedMsg] = useState(null);

    const handleCheckLicenseOnline = async () => {
        const client = getDeviceClient();
        if (!client?.lan?.checkLicenseNow || checkingLicense) return;
        setCheckingLicense(true);
        setCheckLicenseMsg(null);
        try {
            const res = await client.lan.checkLicenseNow();
            if (res?.license) setNubeLicense(res.license);
            if (res?.updated) {
                setCheckLicenseMsg(
                    res.license?.status === 'suspended'
                        ? 'Estado actualizado: esta licencia figura como suspendida.'
                        : '¡Licencia actualizada automáticamente!'
                );
            } else if (res?.offline) {
                setCheckLicenseMsg('Sin conexión a internet en este momento. Tu licencia local sigue vigente.');
            } else {
                setCheckLicenseMsg('Tu licencia ya está al día.');
            }
            triggerHaptic?.();
        } catch (err) {
            setCheckLicenseMsg(err?.message || 'No se pudo comprobar la licencia.');
        } finally {
            setCheckingLicense(false);
        }
    };

    useEffect(() => subscribeNubeLicense(setLicense), []);

    useEffect(() => {
        if (!lanMode) return;
        const client = getDeviceClient();
        if (!client?.lan) return;
        let cancelled = false;
        if (client.lan.getPromoStatus) {
            client.lan.getPromoStatus()
                .then((res) => { if (!cancelled) setPromoRedeemed(res?.redeemed || null); })
                .catch(() => {});
        }
        if (client.lan.checkLicenseNow) {
            client.lan.checkLicenseNow()
                .then((res) => { if (!cancelled && res?.license) setNubeLicense(res.license); })
                .catch(() => {});
        }
        return () => { cancelled = true; };
    }, [lanMode]);

    const handleRedeemPromoInline = async (e) => {
        e.preventDefault();
        const clean = String(promoInput || '').trim().toUpperCase();
        const client = getDeviceClient();
        if (!clean || !client?.lan?.redeemPromoCode) return;
        setPromoBusy(true);
        setPromoErr(null);
        setPromoMsg(null);
        try {
            const res = await client.lan.redeemPromoCode(clean);
            if (res?.license) setNubeLicense(res.license);
            setPromoRedeemed(res?.promo || { code: clean });
            setPromoInput('');
            const days = res?.promo?.days;
            setPromoMsg(`¡Código ${res?.promo?.code || clean} canjeado!${days ? ` Se sumaron +${days} días a tu prueba.` : ''}`);
            triggerHaptic?.();
        } catch (err) {
            setPromoErr(err?.message || 'No se pudo canjear el código promocional.');
        } finally {
            setPromoBusy(false);
        }
    };

    const accountId = license?.account_id || (lanMode ? readOfflinePassport()?.account?.id : null) || null;
    const expMs = licenseExpiresAtMs(license);
    const isValid = isAccountLicenseValid(license);
    const isPermanent = isValid && license?.status === 'active' && expMs === null;
    const isTrial = isValid && license?.status === 'trial';
    const isMonthly = isValid && license?.status === 'active' && expMs !== null;
    const isSuspended = license?.status === 'suspended';
    const suspensionReason = normalizeSuspensionReason(license);
    const isTosRevoked = suspensionReason === 'tos';
    const isPaymentSuspended = suspensionReason === 'payment';
    const isClockRollback = suspensionReason === 'clock_rollback';
    const daysLeft = expMs ? getDaysRemainingMs(expMs) : 0;
    const maxCajas = Number(license?.max_cajas) > 0 ? Number(license.max_cajas) : 1;
    const maxSedes = Number(license?.max_sedes) > 0 ? Number(license.max_sedes) : 1;
    const planCaps = evaluatePlanFeatures(license);
    const hasSupportDate = planCaps.supportExpiresAtMs !== null;
    const supportPreset = planCaps.tier ? PACKAGE_TIERS[planCaps.tier] : null;
    const inferredTierId = planCaps.tier
        || (isPermanent
            ? (maxCajas >= 5 ? 'pro' : maxCajas >= 3 ? 'comercial' : 'bodega')
            : null);
    const formattedBusinessCode = (accountId
        ? (String(accountId).trim().toUpperCase().startsWith('PDL-')
            ? String(accountId).trim().toUpperCase()
            : `PDL-${String(accountId).trim().toUpperCase()}`)
        : deviceId) || '...';

    const copyText = (text) => {
        if (!text) return;
        navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            triggerHaptic?.();
            setTimeout(() => setCopied(false), 2000);
        });
    };

    const badgeLabel = !license
        ? 'Sin Licencia'
        : isSuspended
            ? 'Suspendida'
            : !isValid
                ? 'Vencida'
                : isPermanent
                    ? 'Permanente'
                    : isTrial
                        ? 'Prueba'
                        : 'Activa';

    const badgeClass = isValid
        ? isTrial
            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400'
            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400'
        : 'bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400';

    const openWhatsApp = () => {
        triggerHaptic?.();
        const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || '') : '';
        const bizPhone = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_phone') || '') : '';
        const productLabel = 'Precios al Día';
        const parts = [
            isTosRevoked
                ? `Hola, mi licencia de ${productLabel} aparece suspendida por Términos y Condiciones y deseo solicitar una revisión.`
                : isPaymentSuspended
                    ? `Hola! Quiero regularizar el pago para reactivar mi licencia de ${productLabel} (${maxCajas} caja(s)).`
                    : `Hola! Quiero activar o ampliar mi licencia de ${productLabel} (${maxCajas} caja(s)).`,
        ];
        if (bizName) parts.push(`Negocio: ${bizName}`);
        const formattedCode = accountId
            ? (String(accountId).toUpperCase().startsWith('PDL-')
                ? String(accountId).toUpperCase()
                : `PDL-${String(accountId).toUpperCase()}`)
            : null;
        if (formattedCode) parts.push(`Código del negocio: ${formattedCode}`);
        if (bizPhone) parts.push(`Mi teléfono: ${bizPhone}`);
        window.open(`https://wa.me/584124340546?text=${encodeURIComponent(parts.join('\n'))}`, '_blank');
    };

    // Vista de solo lectura para cajeros/empleados o cajas secundarias
    if (!canManageLicense) {
        return (
            <div className="max-w-xl">
                <SectionCard
                    icon={Lock}
                    title="Licencia del Negocio"
                    subtitle="Solo el dueño puede gestionar la licencia desde la Caja Principal"
                    iconColor="text-slate-500"
                >
                    <div className="space-y-4">
                        <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-500">Estado</span>
                            <span className={`text-xs font-black px-2.5 py-1 rounded-lg ${badgeClass}`}>
                                {badgeLabel}
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1 flex items-center gap-1">
                                    <Monitor size={11} /> Cupo de Cajas
                                </span>
                                <span className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                                    {maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'}
                                </span>
                            </div>
                            <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1 flex items-center gap-1">
                                    <Calendar size={11} /> Licencia de Caja
                                </span>
                                <span className="text-sm font-black text-slate-800 dark:text-white block">
                                    {isPermanent ? 'Sin vencimiento' : expMs ? formatDateVe(expMs) : 'N/D'}
                                </span>
                            </div>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {!isAdmin
                                ? 'Para ver planes, renovar o cambiar la licencia, inicia sesión como Dueño o Administrador en la Caja Principal.'
                                : 'Estás en una caja secundaria. Para renovar o cambiar la licencia, hazlo desde la Caja Principal.'}
                        </p>
                    </div>
                </SectionCard>
            </div>
        );
    }

    const packageOptions = [
        {
            ...PACKAGE_TIERS.bodega,
            desc: '1 caja local · Todo lo básico para vender, cobrar e imprimir',
        },
        {
            ...PACKAGE_TIERS.comercial,
            desc: 'Hasta 3 cajas · Respaldo en línea, Conteo Ciego, Nómina y Gaveta compartida',
        },
        {
            ...PACKAGE_TIERS.pro,
            desc: 'Hasta 5 cajas · Todo + Supervisor remoto, Foto de factura (IA) y Libro de Ventas',
        },
    ];

    return (
        <div className="space-y-4">
        <div className="cq-grid items-start">
            <div>
                <SectionCard
                    icon={KeyRound}
                    title="Licencia del Negocio"
                    subtitle={lanMode ? 'Funciona en varias cajas aunque se caiga el internet' : 'Licencia activa de tu negocio'}
                    iconColor="text-brand"
                >
                    <div className="space-y-4">
                        <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-500">Estado</span>
                            <span className={`text-xs font-black px-2.5 py-1 rounded-lg ${badgeClass}`}>
                                {badgeLabel}
                            </span>
                        </div>

                        {supportPreset && (
                            <div className="flex justify-between items-center" data-testid="settings-active-package-row">
                                <span className="text-xs font-bold text-slate-500">Paquete actual</span>
                                <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-brand/10 text-brand border border-brand/20">
                                    {supportPreset.label}
                                </span>
                            </div>
                        )}

                        {isPermanent && (
                            <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-800/30 rounded-2xl flex gap-3 items-start">
                                <ShieldCheck className="text-emerald-600 shrink-0 mt-0.5" size={20} />
                                <div>
                                    <h4 className="text-sm font-black text-emerald-800 dark:text-emerald-400">
                                        {supportPreset ? `${supportPreset.label} · Permanente Activa` : 'Licencia Permanente Activa'}
                                    </h4>
                                    <p className="text-xs text-emerald-700 dark:text-emerald-500 leading-normal mt-1">
                                        Tu negocio cuenta con licencia sin vencimiento para hasta <strong>{maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'}</strong>.
                                    </p>
                                </div>
                            </div>
                        )}

                        {licenseAppliedMsg && (
                            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-xl flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={16} className="shrink-0" />
                                <span>{licenseAppliedMsg}</span>
                            </div>
                        )}

                        {isMonthly && (
                            <div className="p-4 bg-brand-light/50 dark:bg-surface-800/10 border border-brand/20 rounded-2xl flex gap-3 items-start">
                                <ShieldCheck className="text-brand shrink-0 mt-0.5" size={20} />
                                <div>
                                    <h4 className="text-sm font-black text-brand-dark dark:text-brand">Licencia Activa</h4>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-normal mt-1">
                                        Tu negocio está al día y cubre hasta <strong>{maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'}</strong> simultáneas.
                                    </p>
                                </div>
                            </div>
                        )}

                        {isTrial && (
                            <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-800/30 rounded-2xl flex gap-3 items-start">
                                <Clock className="text-amber-500 shrink-0 mt-0.5" size={20} />
                                <div>
                                    <h4 className="text-sm font-black text-amber-800 dark:text-amber-400">Período de Prueba</h4>
                                    <p className="text-xs text-amber-700 dark:text-amber-500 leading-normal mt-1">
                                        Tienes acceso completo con hasta <strong>{maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'}</strong> para evaluar el sistema.
                                    </p>
                                </div>
                            </div>
                        )}

                        {!isValid && (
                            <div className="p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-800/30 rounded-2xl flex gap-3 items-start">
                                <ShieldAlert className="text-rose-500 shrink-0 mt-0.5" size={20} />
                                <div>
                                    <h4 className="text-sm font-black text-rose-800 dark:text-rose-400">
                                        {isTosRevoked
                                            ? 'Cuenta Suspendida por Términos y Condiciones'
                                            : isClockRollback
                                                ? 'Fecha y Hora Desajustadas'
                                                : isPaymentSuspended
                                                    ? 'Licencia Suspendida por Falta de Pago'
                                                    : isSuspended
                                                        ? 'Licencia Suspendida'
                                                        : 'Licencia Vencida o Inactiva'}
                                    </h4>
                                    <p className="text-xs text-rose-700 dark:text-rose-500 leading-normal mt-1">
                                        {isTosRevoked
                                            ? 'Esta cuenta fue suspendida o revocada por incumplimiento de los Términos y Condiciones. Comunícate con soporte si deseas solicitar una revisión.'
                                            : isClockRollback
                                                ? 'Se detectó un cambio en el reloj del sistema con la licencia vencida. Ajusta la fecha y hora de Windows o activa tu licencia.'
                                                : isPaymentSuspended
                                                    ? 'Las ventas están pausadas temporalmente por pago pendiente. Regulariza el pago y comprueba tu licencia en línea o ingresa tu código de un solo uso en la Caja Principal.'
                                                    : lanMode
                                                        ? 'Solicita una renovación y actívala en la Caja Principal (pestaña Licencia) con QR o con tu código de un solo uso.'
                                                        : 'Contacta a soporte para reactivar o renovar la licencia de tu negocio.'}
                                    </p>
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1 flex items-center gap-1">
                                    <Monitor size={11} /> Cupo de Cajas
                                </span>
                                <span className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                                    {maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'}
                                </span>
                                <span className="block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {supportPreset ? `${supportPreset.label} · ` : ''}{maxSedes > 1 ? `${maxSedes} sedes · ` : ''}Supervisión desde tu celular
                                </span>
                            </div>
                            <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1 flex items-center gap-1">
                                    <Calendar size={11} /> Licencia de Caja
                                </span>
                                <span className="text-sm font-black text-slate-800 dark:text-white block">
                                    {isPermanent ? 'Sin vencimiento' : expMs ? formatDateVe(expMs) : 'N/D'}
                                </span>
                                {!isPermanent && expMs && isValid && (
                                    <span className="block text-[10px] text-slate-400 mt-0.5 tabular-nums">
                                        {daysLeft === 0 ? 'Vence hoy' : `${daysLeft} ${daysLeft === 1 ? 'día restante' : 'días restantes'}`}
                                    </span>
                                )}
                            </div>
                        </div>

                        {lanMode && (supportPreset || hasSupportDate) && !isSuspended && (
                            <div className={`p-4 rounded-2xl border flex gap-3 items-start ${
                                planCaps.supportStatus === 'expired'
                                    ? 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40'
                                    : planCaps.supportStatus === 'expiring_soon'
                                        ? 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40'
                                        : 'bg-sky-50/70 dark:bg-sky-950/20 border-sky-200/80 dark:border-sky-800/40'
                            }`}>
                                <ShieldCheck className={`shrink-0 mt-0.5 ${
                                    planCaps.supportStatus === 'expired'
                                        ? 'text-rose-500'
                                        : planCaps.supportStatus === 'expiring_soon'
                                            ? 'text-amber-500'
                                            : 'text-sky-600'
                                }`} size={20} />
                                <div className="min-w-0">
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                        Soporte Técnico y Respaldo en línea · {
                                            planCaps.supportStatus === 'expired'
                                                ? 'Vencido'
                                                : planCaps.supportStatus === 'expiring_soon'
                                                    ? `Por vencer (${planCaps.supportDaysLeft}d)`
                                                    : hasSupportDate
                                                        ? 'Vigente'
                                                        : supportPreset?.label || 'Incluido'
                                        }
                                    </h4>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-normal mt-1">
                                        {planCaps.supportStatus === 'expired'
                                            ? `Tu año de soporte venció el ${formatDateVe(planCaps.supportExpiresAtMs)}. Tu caja local sigue vendiendo normalmente; renueva para reactivar el soporte técnico, el respaldo en línea y el acceso remoto.`
                                            : hasSupportDate
                                                ? `Cubre soporte técnico, actualizaciones y respaldo en línea hasta el ${formatDateVe(planCaps.supportExpiresAtMs)}${planCaps.supportDaysLeft !== null ? ` (${planCaps.supportDaysLeft} días restantes)` : ''}.`
                                                : 'Tu paquete incluye las funciones locales de tu plan de forma permanente.'}
                                    </p>
                                </div>
                            </div>
                        )}

                        {lanMode && !isPermanent && !isMonthly && !isSuspended && (
                            <form onSubmit={handleRedeemPromoInline} className="rounded-2xl border border-brand/20 bg-brand-light/20 dark:bg-brand/10 p-3.5 space-y-2.5" data-testid="settings-promo-box">
                                <div className="flex items-center gap-1.5">
                                    <Tag size={14} className="text-brand shrink-0" />
                                    <h4 className="text-xs font-black text-slate-800 dark:text-white">Código promocional</h4>
                                </div>
                                {promoRedeemed?.code ? (
                                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                        Canjeado: <span className="font-mono">{promoRedeemed.code}</span>
                                        {promoRedeemed.days ? ` (+${promoRedeemed.days} días)` : ''}
                                    </p>
                                ) : (
                                    <>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                            ¿Tienes un código de promoción o de la Ruleta? Ingrésalo aquí para sumar días gratis (1 canje por negocio).
                                        </p>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                value={promoInput}
                                                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                                                placeholder="Ej. PAD-7D-XXXX"
                                                spellCheck={false}
                                                autoCapitalize="characters"
                                                disabled={promoBusy}
                                                data-testid="settings-promo-input"
                                                className="min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold uppercase text-slate-800 dark:text-white outline-none focus:border-brand"
                                            />
                                            <button
                                                type="submit"
                                                disabled={promoBusy || !promoInput.trim()}
                                                data-testid="settings-promo-submit"
                                                className="shrink-0 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-50 text-white px-3.5 py-2 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                                            >
                                                {promoBusy ? <Loader2 size={13} className="animate-spin" /> : <Tag size={13} />}
                                                Canjear
                                            </button>
                                        </div>
                                    </>
                                )}
                                {promoMsg && <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">{promoMsg}</p>}
                                {promoErr && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{promoErr}</p>}
                            </form>
                        )}

                        {lanMode && (
                            <div className="space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        data-testid="settings-open-lan-license"
                                        onClick={() => { triggerHaptic?.(); setShowLanLicenseModal(true); }}
                                        className="w-full py-2.5 px-3 min-h-[44px] bg-brand hover:bg-brand-dark text-white text-xs font-black rounded-xl transition-all shadow-sm shadow-brand/20 active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        <KeyRound size={15} aria-hidden="true" />
                                        {isPermanent ? 'Gestionar licencia' : 'Activar licencia (QR o código)'}
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="settings-check-lan-license"
                                        disabled={checkingLicense}
                                        onClick={handleCheckLicenseOnline}
                                        className="w-full py-2.5 px-3 min-h-[44px] bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold rounded-xl transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                    >
                                        {checkingLicense ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                                        {checkingLicense ? 'Comprobando…' : 'Comprobar en línea'}
                                    </button>
                                </div>
                                {checkLicenseMsg && (
                                    <p className="flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 py-0.5">
                                        <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                                        <span>{checkLicenseMsg}</span>
                                    </p>
                                )}
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed text-center">
                                    Al activarla en la Caja Principal, todas las cajas conectadas se actualizan solas aunque se caiga el internet.
                                </p>
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={openWhatsApp}
                                className={`flex-1 py-2.5 px-3 min-h-[44px] text-xs font-extrabold rounded-xl transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer ${
                                    isTosRevoked || isPaymentSuspended || !isValid
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20'
                                        : 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50'
                                }`}
                            >
                                <MessageCircle size={15} className="shrink-0" aria-hidden="true" />
                                {isTosRevoked
                                    ? 'Contactar a soporte por WhatsApp'
                                    : isPaymentSuspended
                                        ? 'Regularizar pago por WhatsApp'
                                        : planCaps.supportStatus === 'expired' || planCaps.supportStatus === 'expiring_soon'
                                            ? 'Renovar Soporte por WhatsApp'
                                            : isPermanent
                                                ? 'Ampliar cajas por WhatsApp'
                                                : 'Solicitar o renovar por WhatsApp'}
                            </button>

                            {lanMode && !isSuspended && (
                                <button
                                    type="button"
                                    data-testid="settings-compare-packages-toggle"
                                    onClick={() => setShowComparePackages((prev) => !prev)}
                                    className="sm:shrink-0 py-2.5 px-4 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                                >
                                    {showComparePackages ? 'Ocultar paquetes' : 'Comparar los 3 paquetes'}
                                </button>
                            )}
                        </div>
                    </div>
                </SectionCard>
            </div>

            <div>
                <SectionCard
                    icon={Hash}
                    title="Código del Negocio"
                    subtitle="Identificador único para emitir tu licencia"
                    iconColor="text-slate-500"
                >
                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800 p-3 rounded-xl">
                        <div className="min-w-0 flex-1">
                            {!accountId && (
                                <p className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 mb-1">
                                    ID de Instalación
                                </p>
                            )}
                            <p className="font-mono text-xs font-black text-slate-700 dark:text-slate-200 select-all break-all leading-relaxed">
                                {formattedBusinessCode}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => copyText(formattedBusinessCode)}
                            className="shrink-0 p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-brand hover:bg-brand/10 dark:hover:bg-teal-900/20 transition-all cursor-pointer"
                            title="Copiar código completo"
                            aria-label="Copiar código del negocio"
                        >
                            {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
                        </button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-normal mt-2">
                        Envía este código al solicitar o renovar tu licencia. Al restaurar un respaldo en otra computadora, este código se conserva junto con tu licencia.
                    </p>
                </SectionCard>
            </div>
        </div>

        {lanMode && !isSuspended && showComparePackages && (
            <div className="space-y-2.5" data-testid="settings-compare-packages-list">
                <div className="flex items-baseline justify-between gap-2 flex-wrap px-1">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white">
                        Compara los 3 paquetes
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        La licencia de caja es permanente · La renovación anual cubre solo soporte y respaldo en línea.
                    </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {packageOptions.map((pkg) => {
                        const isCurrent = inferredTierId === pkg.id;
                        const isIncludedLower = isPermanent && !isCurrent && maxCajas > pkg.defaultCajas;
                        return (
                            <div
                                key={pkg.id}
                                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                                    isCurrent
                                        ? 'bg-brand/5 border-brand/40 dark:bg-brand/10 shadow-sm'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                                }`}
                            >
                                <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                        <span className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                                            {pkg.label}
                                        </span>
                                        {isCurrent && (
                                            <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand text-white">
                                                Tu plan
                                            </span>
                                        )}
                                    </div>
                                    <div>
                                        <span className="text-xl font-black text-brand tabular-nums">
                                            ${pkg.priceUsd}
                                        </span>
                                        <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            Soporte y respaldo: ${pkg.renewalUsd}/año
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                                        {pkg.desc}
                                    </p>
                                </div>
                                {isCurrent ? (
                                    <span className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-brand/10 text-brand text-xs font-black">
                                        Plan actual ({maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'})
                                    </span>
                                ) : isIncludedLower ? (
                                    <span className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold">
                                        Incluido en tu licencia
                                    </span>
                                ) : (
                                    <a
                                        href={buildPlanUpgradeWhatsappUrl({
                                            featureLabel: pkg.label,
                                            requiredTier: pkg.id,
                                            currentTier: inferredTierId,
                                            accountId,
                                        })}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={() => triggerHaptic?.()}
                                        className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors"
                                    >
                                        <MessageCircle size={14} aria-hidden="true" />
                                        Consultar {pkg.label}
                                    </a>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        )}

            {lanMode && showLanLicenseModal && (
                <LanPairingModal
                    client={getDeviceClient()}
                    accountId={accountId}
                    initialTab="licencia"
                    isLicenseSuspended={isSuspended}
                    onLicenseApplied={(nextLic) => {
                        if (nextLic) setNubeLicense(nextLic);
                        setShowLanLicenseModal(false);
                        setLicenseAppliedMsg('¡Licencia actualizada correctamente!');
                        triggerHaptic?.();
                    }}
                    onClose={() => setShowLanLicenseModal(false)}
                />
            )}
        </div>
    );
}

function readCachedLicense() {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem('pda_license_cache');
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

export default function SettingsTabLicencia({ deviceId, isAdmin = true, triggerHaptic }) {
    if (isNubeAccountsEnabled()) {
        return <AccountLicenseTab deviceId={deviceId} isAdmin={isAdmin} triggerHaptic={triggerHaptic} />;
    }
    return <LegacyDeviceLicenseTab deviceId={deviceId} triggerHaptic={triggerHaptic} />;
}

function LegacyDeviceLicenseTab({ deviceId, triggerHaptic }) {
    const [idCopied, setIdCopied] = useState(false);
    const [license, setLicense] = useState(readCachedLicense);

    useEffect(() => {
        const loadLicense = () => setLicense(readCachedLicense());
        // Escuchar cambios locales si ocurre una activación en segundo plano
        window.addEventListener('storage', loadLicense);
        return () => window.removeEventListener('storage', loadLicense);
    }, []);

    const copyToClipboard = (text) => {
        navigator.clipboard.writeText(text).then(() => {
            setIdCopied(true);
            triggerHaptic?.();
            setTimeout(() => setIdCopied(false), 2000);
        });
    };

    const isPremium = license?.isActive && license?.type && license.type !== 'revoked' && license.type !== 'registered';

    // Formatear fechas
    const formatDate = (dateValue) => {
        if (!dateValue) return 'N/D';
        try {
            const date = new Date(dateValue);
            return date.toLocaleDateString('es-VE', {
                day: '2-digit',
                month: 'long',
                year: 'numeric'
            });
        } catch (e) {
            return 'N/D';
        }
    };

    // Calcular días restantes
    const getDaysRemaining = (expiresAt) => {
        if (!expiresAt) return 0;
        const diffTime = expiresAt - Date.now();
        return Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    };

    // Renderizar detalles de acuerdo al tipo de licencia
    const renderLicenseDetails = () => {
        if (!isPremium) {
            return (
                <div className="space-y-4">
                    <div className="p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-800/30 rounded-2xl flex gap-3 items-start">
                        <ShieldAlert className="text-rose-500 shrink-0 mt-0.5" size={20} />
                        <div>
                            <h4 className="text-sm font-black text-rose-800 dark:text-rose-400">Sin Licencia Activa</h4>
                            <p className="text-xs text-rose-700 dark:text-rose-500 leading-normal mt-1">
                                Este dispositivo no cuenta con una licencia activa de Precios al Día. Algunas herramientas avanzadas como el control de inventario y reportes completos pueden no estar disponibles.
                            </p>
                        </div>
                    </div>
                    <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/20 p-3.5 space-y-2">
                        <p className="text-xs font-bold text-slate-500">¿Cómo activar una licencia?</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            Copia tu ID de instalación y envíalo al administrador del sistema para activar una licencia.
                        </p>
                    </div>
                </div>
            );
        }

        const { type, expiresAt } = license;

        if (type === 'permanent') {
            return (
                <div className="space-y-4">
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-800/30 rounded-2xl flex gap-3 items-start">
                        <ShieldCheck className="text-emerald-500 shrink-0 mt-0.5" size={20} />
                        <div>
                            <h4 className="text-sm font-black text-emerald-800 dark:text-emerald-400">Licencia de por Vida</h4>
                            <p className="text-xs text-emerald-700 dark:text-emerald-500 leading-normal mt-1">
                                Disfrutas de acceso ilimitado a todas las herramientas de Precios al Día sin fecha de vencimiento.
                            </p>
                        </div>
                    </div>
                </div>
            );
        }

        if (type === 'demo7' || type === 'demo3') {
            const daysRemaining = getDaysRemaining(expiresAt);
            return (
                <div className="space-y-4">
                    <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-800/30 rounded-2xl flex gap-3 items-start">
                        <Clock className="text-amber-500 shrink-0 mt-0.5" size={20} />
                        <div>
                            <h4 className="text-sm font-black text-amber-800 dark:text-amber-400">Período de Demostración</h4>
                            <p className="text-xs text-amber-700 dark:text-amber-500 leading-normal mt-1">
                                Tienes acceso temporal a todas las funciones premium para evaluar el sistema.
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 max-w-sm">
                        <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                            <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400 block mb-1">Días Disponibles</span>
                            <span className="text-lg font-black text-slate-700 dark:text-white tabular-nums">{daysRemaining} {daysRemaining === 1 ? 'día' : 'días'}</span>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl">
                            <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400 block mb-1">Vence el</span>
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{formatDate(expiresAt)}</span>
                        </div>
                    </div>
                </div>
            );
        }

        if (type === 'monthly') {
            const daysRemaining = getDaysRemaining(expiresAt);
            // Si tiene fecha de vencimiento, estimar último pago como 30 días antes de expiresAt
            const estimatedLastPayment = expiresAt ? expiresAt - 30 * 24 * 60 * 60 * 1000 : null;

            return (
                <div className="space-y-4">
                    <div className="p-4 bg-brand-light/50 dark:bg-surface-800/10 border border-brand/20 rounded-2xl flex gap-3 items-start">
                        <ShieldCheck className="text-brand shrink-0 mt-0.5" size={20} />
                        <div>
                            <h4 className="text-sm font-black text-brand-dark dark:text-brand">Suscripción Mensual Activa</h4>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-normal mt-1">
                                Tu suscripción mensual está al día. Gracias por confiar en Precios al Día.
                            </p>
                        </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-3.5 rounded-2xl flex items-center justify-between">
                        <div>
                            <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400 block mb-0.5">Días Restantes</span>
                            <span className="text-lg font-black text-slate-700 dark:text-white tabular-nums">{daysRemaining} {daysRemaining === 1 ? 'día' : 'días'}</span>
                        </div>
                        <div className="bg-brand-light dark:bg-surface-800/30 text-brand font-black text-xs px-3 py-1.5 rounded-xl">
                            Mensual
                        </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 p-4 rounded-2xl space-y-3">
                        <div className="flex justify-between items-center text-xs">
                            <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><Calendar size={12} /> Fecha de Pago</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">{formatDate(estimatedLastPayment)}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                            <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><ShieldAlert size={12} /> Fecha de Corte</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">{formatDate(expiresAt)}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                            <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><KeyRound size={12} /> Próximo Pago</span>
                            <span className="font-bold text-brand-dark dark:text-brand">{formatDate(expiresAt)}</span>
                        </div>
                    </div>
                </div>
            );
        }

        return null;
    };

    return (
        <div className="cq-grid items-start">
            {/* Estado de Licencia */}
            <div>
                <SectionCard icon={KeyRound} title="Licencia de Software" subtitle="Detalles de activación de la app" iconColor="text-brand">
                    <div className="space-y-4">
                        <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-500">Tipo de Licencia</span>
                            <span className={`text-xs font-black px-2.5 py-1 rounded-lg ${
                                isPremium 
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400' 
                                    : 'bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400'
                            }`}>
                                {!isPremium ? 'Sin Licencia' : 
                                 license.type === 'permanent' ? 'Permanente' :
                                 (license.type === 'demo7' || license.type === 'demo3') ? 'Demo' : 'Mensual'}
                            </span>
                        </div>

                        {renderLicenseDetails()}

                        {(!license || license.type !== 'permanent') && (
                            <div className="mt-2 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                <div className="p-3.5 bg-brand-light/20 dark:bg-surface-800/5 border border-brand/10 rounded-2xl flex flex-col gap-2">
                                    <div className="flex justify-between items-center">
                                        <h4 className="text-xs font-black text-slate-800 dark:text-white">Adquirir Licencia Premium</h4>
                                        <span className="text-[10px] bg-emerald-500 text-white font-black px-2 py-0.5 rounded-lg">${PERMANENT_PRICE_USD} / Pago Único</span>
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                        Obtén tu licencia permanente por <strong>${PERMANENT_PRICE_USD}</strong>. Válido para <strong>solo 1 equipo (Caja)</strong> con el <strong>Modo Supervisor (Monitoreo en Vivo)</strong> incluido para tu celular.
                                    </p>
                                    <button 
                                        onClick={() => {
                                            triggerHaptic?.();
                                            const bizName = localStorage.getItem('business_name') || '';
                                            const bizPhone = localStorage.getItem('business_phone') || '';
                                            const parts = [`Hola! Quiero adquirir la licencia de $${PERMANENT_PRICE_USD} (1 equipo + modo supervisor). Mi ID es: ${deviceId || 'N/A'}`];
                                            if (bizName) parts.push(`Negocio: ${bizName}`);
                                            if (bizPhone) parts.push(`Mi teléfono: ${bizPhone}`);
                                            window.open(`https://wa.me/584124340546?text=${encodeURIComponent(parts.join('\n'))}`, '_blank');
                                        }}
                                        className="w-full mt-1 py-2.5 min-h-[44px] bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black rounded-xl transition-all shadow-sm shadow-emerald-500/20 active:scale-[0.97] text-center"
                                    >
                                        Solicitar por WhatsApp
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </SectionCard>
            </div>

            {/* Datos Técnicos de Licencia */}
            <div>
                <SectionCard icon={Hash} title="Identificación del Equipo" subtitle="ID asociado para licenciamiento" iconColor="text-slate-500">
                    <div className="flex items-start justify-between gap-2 bg-slate-50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800 p-3 rounded-xl">
                        <div className="min-w-0 flex-1">
                            <p className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 mb-1">ID de Instalación</p>
                            <p className="font-mono text-xs font-black text-slate-700 dark:text-slate-200 select-all break-all leading-relaxed">{deviceId || '...'}</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => copyToClipboard(deviceId)}
                            className="shrink-0 p-2.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-teal-500 hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-all"
                            title="Copiar ID completo"
                            aria-label="Copiar ID de instalación"
                        >
                            {idCopied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                        </button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-normal mt-1">Este ID identifica de manera única a este navegador y equipo. Es necesario para el registro de cualquier licencia.</p>
                </SectionCard>
            </div>
        </div>
    );
}
