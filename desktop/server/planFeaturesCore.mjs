/**
 * planFeaturesCore.mjs — Copia espejo para el servidor local Electron (`desktop/server/`).
 * Debe mantenerse idéntico a `src/config/planFeatures.js` (verificado en tests/planFeatures.test.js).
 *
 * Módulo puro (sin I/O ni dependencias de navegador o Node).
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
        priceUsd: 120,
        renewalUsd: 35,
    }),
    comercial: Object.freeze({
        id: 'comercial',
        label: 'Plan Comercial',
        shortLabel: 'Comercial',
        defaultCajas: 3,
        priceUsd: 220,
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

export function normalizePackageTier(raw) {
    if (typeof raw !== 'string') return null;
    const clean = raw.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PACKAGE_TIERS, clean) ? clean : null;
}

export function supportExpiresAtMs(license) {
    const raw = license?.support_expires_at ?? license?.supportExpiresAt ?? null;
    if (!raw) return null;
    const ms = Date.parse(String(raw));
    return Number.isFinite(ms) ? ms : null;
}

export function evaluatePlanFeatures(license, nowMs = Date.now()) {
    const tier = normalizePackageTier(license?.tier);
    const supMs = supportExpiresAtMs(license);
    const status = String(license?.status || '').toLowerCase();
    const isTrial = status === 'trial';
    const isSuspended = status === 'suspended';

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
        canSharedDrawer: isComercialOrUp,
        canBlindCount: isComercialOrUp,
        canPayroll: isComercialOrUp,
        canFiscalCsv: isPro,
        canCloudBackup: isComercialOrUp && supportActive,
        canSupervisorRemote: isPro && supportActive,
        canInvoiceAi: isPro && supportActive,
    };
}
