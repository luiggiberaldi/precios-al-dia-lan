import React, { useEffect, useState } from 'react';
import { AlertTriangle, KeyRound, MessageCircle, ShieldCheck, X } from 'lucide-react';
import { isLanModeEnabled, getLanServerUrl, isLocalMasterUrl, getSavedLanRole } from '../../lan/lanConfig';
import { getDeviceClient } from '../../nube/nubeSupabase';
import { readOfflinePassport } from '../../lan/offlinePassport';
import {
    getNubeLicense,
    isAccountLicenseValid,
    licenseExpiresAtMs,
    setNubeLicense,
    subscribeNubeLicense,
} from '../../nube/nubeLicense';
import { buildPlanUpgradeWhatsappUrl, evaluatePlanFeatures } from '../../config/planFeatures';
import { useAuthStore } from '../../hooks/store/useAuthStore';
import LanPairingModal from '../../lan/LanPairingModal';

function formatShortDateVe(ms) {
    try {
        return new Date(ms).toLocaleDateString('es-VE', {
            timeZone: 'America/Caracas',
            day: '2-digit',
            month: 'short',
        });
    } catch {
        return '';
    }
}

function getCalendarDaysLeftVe(expMs, nowMs = Date.now()) {
    try {
        const fmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Caracas',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        });
        const [ty, tm, td] = fmt.format(new Date(nowMs)).split('-').map(Number);
        const [ey, em, ed] = fmt.format(new Date(expMs)).split('-').map(Number);
        return Math.max(0, Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86_400_000));
    } catch {
        return Math.max(0, Math.floor((expMs - nowMs) / 86_400_000));
    }
}

/**
 * Aviso previo de vencimiento de licencia mensual (últimos 5 días).
 * - Faltan 5 a 2 días: franja ámbar suave (se puede ocultar por esta sesión).
 * - Vence hoy o mañana: franja roja clara siempre visible hasta renovar.
 * - Botón directo «Activar / Renovar» abre el modal de QR y archivo .pdalic.
 */
export default function LicenseExpiryBanner() {
    const lanMode = isLanModeEnabled();
    const isMasterDevice = lanMode && isLocalMasterUrl(getLanServerUrl()) && getSavedLanRole() !== 'client';
    const usuarioActivo = useAuthStore((s) => s.usuarioActivo);
    const isOwnerOrAdmin = !usuarioActivo?.rol || ['dueno', 'admin'].includes(String(usuarioActivo.rol).toLowerCase());
    const [license, setLicense] = useState(getNubeLicense);
    const [dismissed, setDismissed] = useState(false);
    const [showModal, setShowModal] = useState(false);

    useEffect(() => subscribeNubeLicense(setLicense), []);

    if (!lanMode || !license) return null;
    if (!isAccountLicenseValid(license)) return null;
    if (license.status !== 'active') return null;

    const expMs = licenseExpiresAtMs(license);
    if (!expMs) {
        // P-026: licencia permanente — aviso suave al dueño en Caja Principal si el soporte anual vence en <= 15 días
        if (!isMasterDevice || !isOwnerOrAdmin || dismissed) return null;
        const planCaps = evaluatePlanFeatures(license);
        if (!planCaps.supportExpiresAtMs || planCaps.supportStatus === 'active') return null;
        const supDaysLeft = getCalendarDaysLeftVe(planCaps.supportExpiresAtMs);
        if (planCaps.supportStatus !== 'expired' && supDaysLeft > 15) return null;
        const supDateLabel = formatShortDateVe(planCaps.supportExpiresAtMs);
        const supHeadline = planCaps.supportStatus === 'expired'
            ? `Tu año de Soporte Técnico y Respaldo en línea venció (${supDateLabel})`
            : supDaysLeft === 0
                ? `Tu año de Soporte Técnico y Respaldo en línea vence hoy (${supDateLabel})`
                : supDaysLeft === 1
                    ? `Tu año de Soporte Técnico y Respaldo en línea vence mañana (${supDateLabel})`
                    : `Tu año de Soporte Técnico y Respaldo en línea vence en ${supDaysLeft} días (${supDateLabel})`;
        const waUrl = buildPlanUpgradeWhatsappUrl({
            currentTier: planCaps.tier,
            accountId: license?.account_id || readOfflinePassport()?.account?.id || null,
            isRenewal: true,
        });
        return (
            <div
                data-testid="support-expiry-banner"
                role="status"
                className="mx-2 sm:mx-3 mt-2 mb-1 px-3.5 py-2 rounded-2xl border bg-sky-50/90 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800/60 text-sky-900 dark:text-sky-100 flex flex-wrap items-center justify-between gap-2 shrink-0"
            >
                <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck size={16} className="shrink-0 text-sky-600 dark:text-sky-400" />
                    <p className="text-xs font-extrabold leading-snug">
                        {supHeadline}
                        <span className="font-medium opacity-85">
                            {' '}· Tu caja seguirá vendiendo normal sin apagarse.
                        </span>
                    </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    <a
                        href={waUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 transition-colors"
                    >
                        <MessageCircle size={13} />
                        Renovar soporte
                    </a>
                    <button
                        type="button"
                        onClick={() => setDismissed(true)}
                        aria-label="Ocultar aviso por hoy"
                        className="p-1.5 rounded-lg hover:bg-sky-200/60 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 cursor-pointer"
                    >
                        <X size={14} />
                    </button>
                </div>
            </div>
        );
    }

    const daysLeft = getCalendarDaysLeftVe(expMs);
    if (daysLeft > 5) return null;

    const isCritical = daysLeft <= 1;
    if (dismissed && !isCritical) return null;

    const dateLabel = formatShortDateVe(expMs);
    const headline = daysLeft === 0
        ? `Tu licencia mensual vence hoy (${dateLabel})`
        : daysLeft === 1
            ? `Tu licencia mensual vence mañana (${dateLabel})`
            : `Tu licencia mensual vence en ${daysLeft} días (${dateLabel})`;

    return (
        <>
            <div
                data-testid="license-expiry-banner"
                role="status"
                className={`mx-2 sm:mx-3 mt-2 mb-1 px-3.5 py-2 rounded-2xl border flex flex-wrap items-center justify-between gap-2 shrink-0 ${
                    isCritical
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
                }`}
            >
                <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle
                        size={16}
                        className={`shrink-0 ${isCritical ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}
                    />
                    <p className="text-xs font-extrabold leading-snug">
                        {headline}
                        <span className="font-medium opacity-85">
                            {' '}· Renuévala a tiempo para seguir vendiendo sin pausas.
                        </span>
                    </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {isMasterDevice ? (
                        <button
                            type="button"
                            onClick={() => setShowModal(true)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] rounded-xl text-xs font-black text-white cursor-pointer transition-colors ${
                                isCritical
                                    ? 'bg-rose-600 hover:bg-rose-700'
                                    : 'bg-brand hover:bg-brand-dark'
                            }`}
                        >
                            <KeyRound size={13} />
                            Activar / Renovar
                        </button>
                    ) : (
                        <span className="text-[11px] font-bold opacity-80 px-2">
                            Renovar en Caja Principal
                        </span>
                    )}
                    {!isCritical && (
                        <button
                            type="button"
                            onClick={() => setDismissed(true)}
                            aria-label="Ocultar aviso por hoy"
                            className="p-1.5 rounded-lg hover:bg-amber-200/50 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>
            </div>
            {isMasterDevice && showModal && (
                <LanPairingModal
                    client={getDeviceClient()}
                    accountId={license?.account_id || readOfflinePassport()?.account?.id || null}
                    initialTab="licencia"
                    onLicenseApplied={(nextLic) => {
                        if (nextLic) setNubeLicense(nextLic);
                        setShowModal(false);
                    }}
                    onClose={() => setShowModal(false)}
                />
            )}
        </>
    );
}
