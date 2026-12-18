/**
 * planFeatures.js — Fuente única de verdad para paquetes comerciales (tiers)
 * y vigencia anual de Servicio Técnico + Nube en Precios al Día LAN.
 *
 * Módulo puro (sin I/O ni dependencias de navegador o Node):
 * importable tanto desde React (`src/`) como desde la Caja Principal (`desktop/server/`).
 *
 * Regla de oro:
 * - Las licencias anteriores (sin `tier` ni `support_expires_at`) se clasifican como `legacy`
 *   y conservan exactamente el mismo acceso que ya tenían.
 * - Al vencer el año de Servicio Técnico (`support_expires_at`), la caja local NUNCA se apaga;
 *   solo se pausan las funciones que consumen servidores en internet: respaldo diario en R2,
 *   Modo Supervisor remoto y lectura de facturas con Foto (IA).
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const SUPPORT_EXPIRING_SOON_DAYS = 30;
export const SUPPORT_WHATSAPP_NUMBER = '584124340546';

export const PACKAGE_TIERS = Object.freeze({
    bodega: Object.freeze({
        id: 'bodega',
        label: 'Plan Bodega',
        shortLabel: 'Bodega',
        defaultCajas: 1,
        priceUsd: 100,
        renewalUsd: 35,
    }),
    comercial: Object.freeze({
        id: 'comercial',
        label: 'Plan Comercial',
        shortLabel: 'Comercial',
        defaultCajas: 3,
        priceUsd: 200,
        renewalUsd: 60,
    }),
    pro: Object.freeze({
        id: 'pro',
        label: 'Plan Dueño Total',
        shortLabel: 'Dueño Total',
        defaultCajas: 5,
        priceUsd: 350,
        renewalUsd: 90,
    }),
});

/**
 * Normaliza el nombre del paquete desde cualquier payload (camelCase o snake_case).
 * @param {string|null|undefined} raw
 * @returns {'bodega'|'comercial'|'pro'|null}
 */
export function normalizePackageTier(raw) {
    if (typeof raw !== 'string') return null;
    const clean = raw.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PACKAGE_TIERS, clean) ? clean : null;
}

/**
 * Extrae `supportExpiresAt` en ms desde la licencia, o null si no tiene fecha de soporte.
 * @param {object|null|undefined} license
 * @returns {number|null}
 */
export function supportExpiresAtMs(license) {
    const raw = license?.support_expires_at ?? license?.supportExpiresAt ?? null;
    if (!raw) return null;
    const ms = Date.parse(String(raw));
    return Number.isFinite(ms) ? ms : null;
}

/**
 * Evalúa qué funciones están abiertas para una licencia dada.
 * @param {object|null|undefined} license
 * @param {number} [nowMs]
 */
export function evaluatePlanFeatures(license, nowMs = Date.now()) {
    const tier = normalizePackageTier(license?.tier);
    const supMs = supportExpiresAtMs(license);
    const status = String(license?.status || '').toLowerCase();
    const isTrial = status === 'trial';
    const isSuspended = status === 'suspended';

    // Sin paquete ni fecha de soporte (clientes existentes, demos o mensuales clásicos)
    const isLegacy = !tier && supMs === null;

    let supportStatus = 'legacy';
    let supportDaysLeft = null;
    if (supMs !== null) {
        if (supMs <= nowMs) {
            supportStatus = 'expired';
            supportDaysLeft = 0;
        } else {
            supportDaysLeft = Math.max(0, Math.floor((supMs - nowMs) / DAY_MS));
            supportStatus = supportDaysLeft <= SUPPORT_EXPIRING_SOON_DAYS ? 'expiring_soon' : 'active';
        }
    }

    const supportActive = supMs === null ? true : supMs > nowMs;

    if (isSuspended) {
        return {
            tier,
            tierLabel: tier ? PACKAGE_TIERS[tier].label : 'Licencia suspendida',
            shortLabel: tier ? PACKAGE_TIERS[tier].shortLabel : 'Suspendida',
            renewalUsd: tier ? PACKAGE_TIERS[tier].renewalUsd : null,
            isLegacy,
            isTrial,
            supportStatus,
            supportDaysLeft,
            supportExpiresAtMs: supMs,
            supportActive: false,
            canSharedDrawer: false,
            canBlindCount: false,
            canPayroll: false,
            canFiscalCsv: false,
            canCloudBackup: false,
            canSupervisorRemote: false,
            canInvoiceAi: false,
        };
    }

    // Licencias legacy y períodos de prueba mantienen todo abierto
    if (isLegacy || isTrial) {
        return {
            tier,
            tierLabel: isTrial ? 'Período de Prueba' : 'Licencia Completa',
            shortLabel: isTrial ? 'Prueba' : 'Completa',
            renewalUsd: tier ? PACKAGE_TIERS[tier].renewalUsd : null,
            isLegacy,
            isTrial,
            supportStatus: isTrial ? 'legacy' : supportStatus,
            supportDaysLeft: isTrial ? null : supportDaysLeft,
            supportExpiresAtMs: supMs,
            supportActive: isTrial ? true : supportActive,
            canSharedDrawer: true,
            canBlindCount: true,
            canPayroll: true,
            canFiscalCsv: true,
            canCloudBackup: isTrial ? true : supportActive,
            canSupervisorRemote: isTrial ? true : supportActive,
            canInvoiceAi: isTrial ? true : supportActive,
        };
    }

    const isComercialOrUp = tier === 'comercial' || tier === 'pro';
    const isPro = tier === 'pro';

    return {
        tier: tier || 'comercial',
        tierLabel: PACKAGE_TIERS[tier || 'comercial'].label,
        shortLabel: PACKAGE_TIERS[tier || 'comercial'].shortLabel,
        renewalUsd: PACKAGE_TIERS[tier || 'comercial'].renewalUsd,
        isLegacy: false,
        isTrial: false,
        supportStatus,
        supportDaysLeft,
        supportExpiresAtMs: supMs,
        supportActive,
        // Funciones locales del paquete (no dependen del año de soporte: nunca se apagan)
        canSharedDrawer: isComercialOrUp,
        canBlindCount: isComercialOrUp,
        canPayroll: isComercialOrUp,
        canFiscalCsv: isPro,
        // Funciones en la nube (dependen del paquete Y del año de Servicio Técnico vigente)
        canCloudBackup: isComercialOrUp && supportActive,
        canSupervisorRemote: isPro && supportActive,
        canInvoiceAi: isPro && supportActive,
    };
}

/**
 * Construye el enlace de WhatsApp para renovar soporte o subir de paquete.
 */
export function buildPlanUpgradeWhatsappUrl({
    featureLabel = '',
    requiredTier = 'comercial',
    currentTier = null,
    accountId = null,
    isRenewal = false,
} = {}) {
    const bizName = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_name') || '') : '';
    const bizPhone = typeof localStorage !== 'undefined' ? (localStorage.getItem('business_phone') || '') : '';
    const targetPreset = PACKAGE_TIERS[requiredTier] || PACKAGE_TIERS.comercial;
    const currentLabel = currentTier && PACKAGE_TIERS[currentTier] ? PACKAGE_TIERS[currentTier].label : 'mi plan actual';
    const lines = [
        isRenewal
            ? `Hola! Quiero renovar mi año de Servicio Técnico y Respaldo en línea en Precios al Día (${currentLabel}).`
            : `Hola! Me interesa subir a *${targetPreset.label}* para habilitar *${featureLabel || 'más funciones'}* en Precios al Día.`,
    ];
    if (bizName) lines.push(`Negocio: ${bizName}`);
    if (accountId) {
        const clean = String(accountId).trim().toUpperCase();
        lines.push(`Código del negocio: ${clean.startsWith('PDL-') ? clean : `PDL-${clean}`}`);
    }
    if (bizPhone) lines.push(`Mi teléfono: ${bizPhone}`);
    return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
}
