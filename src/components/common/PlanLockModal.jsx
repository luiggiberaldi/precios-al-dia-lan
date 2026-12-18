import React from 'react';
import { Lock, MessageCircle, X, ShieldCheck } from 'lucide-react';
import { buildPlanUpgradeWhatsappUrl, PACKAGE_TIERS } from '../../config/planFeatures';

export default function PlanLockModal({
    isOpen,
    onClose,
    featureLabel,
    description,
    requiredTier = 'comercial',
    currentTier = null,
    accountId = null,
    isRenewal = false,
}) {
    if (!isOpen) return null;

    const targetPreset = PACKAGE_TIERS[requiredTier] || PACKAGE_TIERS.comercial;
    const whatsappUrl = buildPlanUpgradeWhatsappUrl({
        featureLabel,
        requiredTier,
        currentTier,
        accountId,
        isRenewal,
    });

    return (
        <div
            className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={isRenewal ? 'Renovar Soporte Técnico y Respaldo en línea' : `Función de ${targetPreset.label}`}
                className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="h-11 w-11 rounded-2xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                            {isRenewal ? <ShieldCheck size={22} /> : <Lock size={20} />}
                        </div>
                        <div>
                            <h3 className="text-base font-black text-slate-900 dark:text-white leading-tight">
                                {isRenewal
                                    ? 'Renueva tu Soporte Técnico y Respaldo en línea'
                                    : `${featureLabel} (${targetPreset.label})`}
                            </h3>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                {isRenewal
                                    ? 'Tu caja local sigue vendiendo sin interrupción'
                                    : `Disponible desde ${targetPreset.label}`}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar aviso"
                        className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {description || (isRenewal
                        ? `Tu año de Soporte Técnico y Respaldo en línea venció. Tu negocio puede seguir cobrando e imprimiendo normalmente en la PC; renueva para reactivar ${featureLabel.toLowerCase()}.`
                        : `${featureLabel} forma parte del ${targetPreset.label} (${targetPreset.defaultCajas === 1 ? '1 caja' : `hasta ${targetPreset.defaultCajas} cajas`}). Escríbenos por WhatsApp para mejorar tu paquete sin perder ninguno de tus datos.`)}
                </p>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-colors"
                    >
                        <MessageCircle size={16} />
                        {isRenewal ? 'Renovar por WhatsApp' : `Mejorar a ${targetPreset.label}`}
                    </a>
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                        Ahora no
                    </button>
                </div>
            </div>
        </div>
    );
}
