import { describe, it, expect } from 'vitest';
import { evaluatePlanFeatures as evalUi, PACKAGE_TIERS } from '../src/config/planFeatures';
import { evaluatePlanFeatures as evalServer } from '../desktop/server/planFeaturesCore.mjs';

const NOW = Date.parse('2026-12-18T12:00:00-04:00');
const IN_200_DAYS = '2027-07-06T23:59:59-04:00';
const IN_10_DAYS = '2026-12-28T23:59:59-04:00';
const PAST_5_DAYS = '2026-12-13T23:59:59-04:00';

describe('planFeatures — Paquetes comerciales y Servicio Técnico anual', () => {
    it('mantiene licencias legacy (sin tier ni soporte) con acceso completo', () => {
        const ui = evalUi({ status: 'active', expires_at: null, max_cajas: 2 }, NOW);
        const srv = evalServer({ status: 'active', expires_at: null, max_cajas: 2 }, NOW);
        expect(ui.isLegacy).toBe(true);
        expect(ui.canCloudBackup).toBe(true);
        expect(ui.canSupervisorRemote).toBe(true);
        expect(ui.canInvoiceAi).toBe(true);
        expect(ui.canSharedDrawer).toBe(true);
        expect(ui.canBlindCount).toBe(true);
        expect(ui.canPayroll).toBe(true);
        expect(ui.canFiscalCsv).toBe(true);
        expect(srv).toEqual(ui);
    });

    it('aplica los límites exactos de Plan Bodega (1 caja, solo local)', () => {
        const lic = { status: 'active', tier: 'bodega', support_expires_at: IN_200_DAYS, max_cajas: 1 };
        const ui = evalUi(lic, NOW);
        const srv = evalServer(lic, NOW);
        expect(ui.tierLabel).toBe(PACKAGE_TIERS.bodega.label);
        expect(ui.supportStatus).toBe('active');
        expect(ui.canSharedDrawer).toBe(false);
        expect(ui.canBlindCount).toBe(false);
        expect(ui.canPayroll).toBe(false);
        expect(ui.canFiscalCsv).toBe(false);
        expect(ui.canCloudBackup).toBe(false);
        expect(ui.canSupervisorRemote).toBe(false);
        expect(ui.canInvoiceAi).toBe(false);
        expect(srv).toEqual(ui);
    });

    it('aplica Plan Comercial vigente y pausa solo la nube al vencer el Año 1', () => {
        const vigente = evalUi({ status: 'active', tier: 'comercial', support_expires_at: IN_200_DAYS }, NOW);
        expect(vigente.canSharedDrawer).toBe(true);
        expect(vigente.canBlindCount).toBe(true);
        expect(vigente.canPayroll).toBe(true);
        expect(vigente.canCloudBackup).toBe(true);
        expect(vigente.canFiscalCsv).toBe(false);
        expect(vigente.canSupervisorRemote).toBe(false);
        expect(vigente.canInvoiceAi).toBe(false);

        const porVencer = evalUi({ status: 'active', tier: 'comercial', support_expires_at: IN_10_DAYS }, NOW);
        expect(porVencer.supportStatus).toBe('expiring_soon');
        expect(porVencer.canCloudBackup).toBe(true);

        const vencido = evalUi({ status: 'active', tier: 'comercial', support_expires_at: PAST_5_DAYS }, NOW);
        expect(vencido.supportStatus).toBe('expired');
        expect(vencido.canSharedDrawer).toBe(true);
        expect(vencido.canBlindCount).toBe(true);
        expect(vencido.canPayroll).toBe(true);
        expect(vencido.canCloudBackup).toBe(false);
        expect(evalServer({ status: 'active', tier: 'comercial', support_expires_at: PAST_5_DAYS }, NOW)).toEqual(vencido);
    });

    it('aplica Plan Dueño Total (pro) vigente y pausa Nube/Supervisor/IA al vencer soporte', () => {
        const vigente = evalUi({ status: 'active', tier: 'pro', support_expires_at: IN_200_DAYS }, NOW);
        expect(vigente.canFiscalCsv).toBe(true);
        expect(vigente.canCloudBackup).toBe(true);
        expect(vigente.canSupervisorRemote).toBe(true);
        expect(vigente.canInvoiceAi).toBe(true);

        const vencido = evalUi({ status: 'active', tier: 'pro', support_expires_at: PAST_5_DAYS }, NOW);
        expect(vencido.supportStatus).toBe('expired');
        expect(vencido.canFiscalCsv).toBe(true);
        expect(vencido.canSharedDrawer).toBe(true);
        expect(vencido.canCloudBackup).toBe(false);
        expect(vencido.canSupervisorRemote).toBe(false);
        expect(vencido.canInvoiceAi).toBe(false);
        expect(evalServer({ status: 'active', tier: 'pro', support_expires_at: PAST_5_DAYS }, NOW)).toEqual(vencido);
    });

    it('bloquea capacidades cuando la licencia está suspendida', () => {
        const ui = evalUi({ status: 'suspended', tier: 'pro', support_expires_at: IN_200_DAYS }, NOW);
        expect(ui.canCloudBackup).toBe(false);
        expect(ui.canSupervisorRemote).toBe(false);
        expect(ui.canInvoiceAi).toBe(false);
        expect(ui.canSharedDrawer).toBe(false);
        expect(evalServer({ status: 'suspended', tier: 'pro', support_expires_at: IN_200_DAYS }, NOW)).toEqual(ui);
    });
});
