import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createLanDb } from '../../desktop/server/lanDb.mjs';
import { parsePromoCode, generatePromoCode } from '../../desktop/server/promoCodes.mjs';

describe('parsePromoCode (catálogo extensible de códigos promocionales)', () => {
    it('valida códigos de Ruleta con sello verificador (5/7/10/14 días) y rechaza códigos inventados', () => {
        const valid7 = generatePromoCode(7, 'AB');
        const valid14 = generatePromoCode(14, 'K9');
        expect(parsePromoCode(valid7.toLowerCase())).toMatchObject({
            valid: true,
            code: valid7,
            days: 7,
            campaign: 'ruleta_web',
        });
        expect(parsePromoCode(`  ${valid14}  `)).toMatchObject({
            valid: true,
            code: valid14,
            days: 14,
        });
        // Códigos inventados al azar (sin sello verificador válido) deben ser rechazados
        expect(parsePromoCode('PAD-14D-AAAA').valid).toBe(false);
        expect(parsePromoCode('PAD-7D-AB23').valid).toBe(false);
        expect(parsePromoCode('PAD-30D-AB23').valid).toBe(false);
        expect(parsePromoCode('PAD-7D-0000').valid).toBe(false);
        expect(parsePromoCode('INVALIDO').valid).toBe(false);
        expect(parsePromoCode('').valid).toBe(false);
    });
});

describe('Prueba base de 5 días y canje único en servidor LAN', () => {
    let lanDb;

    beforeEach(async () => {
        lanDb = await createLanDb({ dataDir: null });
    }, 30000);

    afterEach(async () => {
        if (lanDb) await lanDb.close();
    });

    it('crea negocios nuevos con 5 días de prueba base, suma días con 1 código promocional y bloquea un segundo canje', async () => {
        const owner = await lanDb.signUpOwner('dueno@bodega.test', 'Clave1234!');
        const rpcRes = await lanDb.runRpc(owner.user, 'create_account', {
            p_name: 'Bodega Promo',
            p_sede_name: 'Principal',
            p_owner_name: 'Luigi',
            p_owner_pin: '123456',
        });
        const accountId = typeof rpcRes === 'string' ? rpcRes : rpcRes?.data;

        const licBefore = (await lanDb.db.query(
            'select status, max_cajas, max_sedes, expires_at from public.account_licenses where account_id = $1',
            [accountId],
        )).rows[0];

        expect(licBefore.status).toBe('trial');
        expect(licBefore.max_cajas).toBe(2);
        const daysBefore = (new Date(licBefore.expires_at).getTime() - Date.now()) / 86_400_000;
        expect(daysBefore).toBeGreaterThan(4.5);
        expect(daysBefore).toBeLessThan(5.5);

        // Primer canje: +10 días (total ~15 días)
        const code10 = generatePromoCode(10, 'A2');
        const code14 = generatePromoCode(14, 'K9');
        const code5 = generatePromoCode(5, 'K9');
        const redeemed = await lanDb.redeemPromoCode(owner.user, code10);
        expect(redeemed.promo.code).toBe(code10);
        expect(redeemed.promo.days).toBe(10);
        expect(redeemed.license.status).toBe('trial');

        const daysAfter = (new Date(redeemed.license.expires_at).getTime() - Date.now()) / 86_400_000;
        expect(daysAfter).toBeGreaterThan(14.5);
        expect(daysAfter).toBeLessThan(15.5);

        // Estado consultable
        const status = await lanDb.getRedeemedPromoCode();
        expect(status?.code).toBe(code10);

        // Segundo canje debe ser rechazado (1 solo canje por negocio)
        await expect(
            lanDb.redeemPromoCode(owner.user, code14),
        ).rejects.toThrow(/ya canjeó un código promocional/i);

        // Respaldar y restaurar conserva el bloqueo de canje único
        const snap = await lanDb.exportJsonSnapshot();
        expect(snap.promoCodeRedeemed?.code).toBe(code10);
        await lanDb.restoreJsonSnapshot(snap);
        await expect(
            lanDb.redeemPromoCode(owner.user, code5),
        ).rejects.toThrow(/ya canjeó un código promocional/i);
    }, 30000);

    it('rechaza canje si el negocio ya tiene licencia activa pagada', async () => {
        const owner = await lanDb.signUpOwner('pagado@bodega.test', 'Clave1234!');
        const rpcRes = await lanDb.runRpc(owner.user, 'create_account', {
            p_name: 'Bodega Activa',
            p_sede_name: 'Principal',
            p_owner_name: 'Luigi',
            p_owner_pin: '123456',
        });
        const accountId = typeof rpcRes === 'string' ? rpcRes : rpcRes?.data;
        await lanDb.setAccountLicense(accountId, { status: 'active', maxCajas: 3, maxSedes: 1, expiresAt: null });

        await expect(
            lanDb.redeemPromoCode(owner.user, generatePromoCode(7, 'A2')),
        ).rejects.toThrow(/ya cuenta con una licencia activa/i);
    }, 30000);
});
