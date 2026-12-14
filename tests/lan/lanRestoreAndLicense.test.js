import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';
import { IDB_KEYS, LS_KEYS } from '../../src/config/backupKeys';

const cleanups = [];

afterEach(async () => {
    while (cleanups.length) {
        await cleanups.pop()().catch(() => {});
    }
});

function signTestLicenseToken(payload, privateKeyPem) {
    const payloadStr = JSON.stringify(payload);
    const payloadB64 = Buffer.from(payloadStr, 'utf8').toString('base64');
    const sign = crypto.createSign('RSA-SHA256');
    sign.update(payloadStr, 'utf8');
    sign.end();
    const sigB64 = sign.sign(privateKeyPem, 'base64');
    return `${payloadB64}.${sigB64}`;
}

describe('F-21 Restauración de respaldo y F-22 Licencia RSA Offline', () => {
    it('F-21: exporta respaldo completo del servidor 1 y lo restaura idéntico en servidor 2', async () => {
        const srv1 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv1.close());

        const owner1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner1, 'bak@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner1, {
            businessName: 'Abasto Respaldo',
            sedeName: 'Principal',
            ownerName: 'Marta',
            ownerPin: '142536',
        });

        const caja1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false });
        const uid1 = await svc.ensureDeviceSession(caja1);
        await svc.registerDevice(owner1, { deviceUserId: uid1, label: 'Caja 1', role: 'caja' });
        const members1 = await svc.listMembers(caja1);
        const sess1 = await svc.loginWithPin(caja1, members1[0].id, '142536');

        await caja1.rpc('push_records_v2', {
            p_session: sess1.token,
            p_collection: 'products',
            p_records: [{ id: 'p-cafe', data: { id: 'p-cafe', name: 'Café 500g', priceUsd: 4.5 }, base_version: 0 }],
        });
        await caja1.rpc('process_stock_movements', {
            p_session: sess1.token,
            p_reason: 'INICIAL',
            p_movements: [{ id: randomUUID(), product_id: 'p-cafe', qty: 30 }],
        });
        await caja1.rpc('process_checkout', {
            p_session: sess1.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'p-cafe', qty: 4 }], total_usd: 18 },
            p_offline: false,
            p_allow_negative: false,
        });

        const snapshot = await owner1.lan.exportSnapshot();
        expect(snapshot.tables.sales).toHaveLength(1);

        // Levantar Servidor 2 completamente vacío y restaurar el snapshot
        const srv2 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv2.close());

        const restoreRes = await fetch(`${srv2.baseUrl}/lan/backup/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(snapshot),
        });
        const restoreJson = await restoreRes.json();
        expect(restoreRes.status).toBe(200);
        expect(restoreJson.ok).toBe(true);
        expect(restoreJson.summary.businessName).toBe('Abasto Respaldo');

        // Dueño entra con su misma clave en el Servidor 2 restaurado y verifica stock exacto (30 - 4 = 26)
        const owner2 = createLanClient({ baseUrl: srv2.baseUrl, persistSession: false });
        await svc.ownerSignIn(owner2, 'bak@bodega.local', 'ClaveSegura123');
        const { data: levels } = await owner2.from('stock_levels').select('product_id, qty');
        expect(Number(levels[0].qty)).toBe(26);
        const { data: sales2 } = await owner2.from('sales').select('number, total_usd');
        expect(sales2).toHaveLength(1);
        expect(sales2[0].number).toBe('#A-00001');
    }, 60_000);

    it('F-22: valida firma RSA de licencia offline para ampliar límite de cajas y rechaza tokens alterados', async () => {
        const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pubJwk = publicKey.export({ format: 'jwk' });
        const privPem = privateKey.export({ format: 'pem', type: 'pkcs8' });

        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const signup = await svc.ownerSignUp(owner, 'lic@bodega.local', 'ClaveSegura123');
        const licAccountId = await svc.createAccount(owner, {
            businessName: 'Bodega Multi',
            sedeName: 'Centro',
            ownerName: 'Pedro',
            ownerPin: '142536',
        });

        // Token adulterado (cambiando el payload manteniendo la firma anterior) debe fallar
        const signed = signTestLicenseToken({ maxCajas: 2 }, privPem);
        const [, sigPart] = signed.split('.');
        const tamperedPayload = Buffer.from(JSON.stringify({ maxCajas: 10 }), 'utf8').toString('base64');
        const fakeToken = `${tamperedPayload}.${sigPart}`;
        await expect(srv.lanDb.applyOfflineLicenseToken(signup.user, fakeToken, pubJwk)).rejects.toThrow();

        // Token válido firmado con la clave privada amplía a 5 cajas
        const goodToken = signTestLicenseToken(
            {
                product: 'lan',
                accountId: licAccountId,
                status: 'active',
                maxCajas: 5,
                maxSedes: 2,
                expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            },
            privPem,
        );
        const updated = await srv.lanDb.applyOfflineLicenseToken(signup.user, goodToken, pubJwk);
        expect(updated.max_cajas).toBe(5);
        expect(updated.status).toBe('active');

        // Ahora permite registrar 3 cajas sin error de límite
        for (const label of ['Caja 1', 'Caja 2', 'Caja 3']) {
            const dev = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
            const uid = await svc.ensureDeviceSession(dev);
            await svc.registerDevice(owner, { deviceUserId: uid, label, role: 'caja' });
        }
        const devices = await svc.listOwnerDevices(owner);
        expect(devices).toHaveLength(3);

        // SEC-LIC-02 (anti-replay): un código ya usado o anterior a una suspensión NO puede reactivar la licencia
        await expect(
            srv.lanDb.applyOfflineLicenseToken(signup.user, goodToken, pubJwk),
        ).rejects.toThrow(/ya fue utilizado/i);

        const t1 = new Date(Date.now() - 60_000).toISOString();
        const t2 = new Date(Date.now()).toISOString();
        const t3 = new Date(Date.now() + 60_000).toISOString();
        const oldActiveToken = signTestLicenseToken(
            {
                product: 'lan',
                accountId: licAccountId,
                status: 'active',
                perpetual: true,
                maxCajas: 5,
                maxSedes: 2,
                issuedAt: t1,
            },
            privPem,
        );
        const suspendedToken = signTestLicenseToken(
            {
                product: 'lan',
                accountId: licAccountId,
                status: 'suspended',
                reason: 'payment',
                perpetual: true,
                maxCajas: 5,
                maxSedes: 2,
                issuedAt: t2,
            },
            privPem,
        );
        const freshReactivationToken = signTestLicenseToken(
            {
                product: 'lan',
                accountId: licAccountId,
                status: 'active',
                perpetual: true,
                maxCajas: 5,
                maxSedes: 2,
                issuedAt: t3,
            },
            privPem,
        );

        const susp = await srv.lanDb.applyOfflineLicenseToken(
            null,
            suspendedToken,
            pubJwk,
            { allowLocalAdmin: true, allowExpired: true, fromHeartbeat: true },
        );
        expect(susp.status).toBe('suspended');
        expect(susp.reason).toBe('payment');

        // Reintentar con un código emitido ANTES de la suspensión debe fallar
        await expect(
            srv.lanDb.applyOfflineLicenseToken(signup.user, oldActiveToken, pubJwk),
        ).rejects.toThrow(/anterior a una actualización o suspensión/i);

        // Un código nuevo emitido DESPUÉS de la suspensión sí reactiva la licencia
        const reactivated = await srv.lanDb.applyOfflineLicenseToken(signup.user, freshReactivationToken, pubJwk);
        expect(reactivated.status).toBe('active');
    }, 60_000);

    it('T14 · C19: restoreJsonSnapshot funciona con discrepancias abiertas, incrementa reset_epoch, notifica SSE reset y preserva imágenes', async () => {
        const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-t14-1-'));
        const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pdn-t14-2-'));
        cleanups.push(async () => {
            fs.rmSync(tmp1, { recursive: true, force: true });
            fs.rmSync(tmp2, { recursive: true, force: true });
        });

        const srv1 = await createLanServer({
            port: 0,
            host: '127.0.0.1',
            imagesDir: path.join(tmp1, 'imgs'),
            backupsDir: path.join(tmp1, 'baks'),
            enableDiscovery: false,
        });
        cleanups.push(() => srv1.close());

        const owner1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner1, 'disc@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner1, {
            businessName: 'Abasto Discrepancia',
            sedeName: 'Principal',
            ownerName: 'Ana',
            ownerPin: '142536',
        });

        const caja1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false });
        const uid1 = await svc.ensureDeviceSession(caja1);
        await svc.registerDevice(owner1, { deviceUserId: uid1, label: 'Caja 1', role: 'caja' });
        const members1 = await svc.listMembers(caja1);
        const sess1 = await svc.loginWithPin(caja1, members1[0].id, '142536');

        // Subir imagen de prueba (1x1 PNG)
        const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        const imgUrl = await caja1.lan.uploadImage(tinyPng, 'p-img');
        expect(imgUrl).toContain('/lan/images/p-img.png');

        // Generar una discrepancia abierta (venta offline con stock 0 -> fila en stock_discrepancies)
        const checkoutRes = await caja1.rpc('process_checkout', {
            p_session: sess1.token,
            p_sale: { id: randomUUID(), items: [{ product_id: 'p-img', qty: 2 }], total_usd: 10 },
            p_offline: true,
            p_allow_negative: false,
        });
        expect(checkoutRes.error).toBeNull();

        const snapshot = await owner1.lan.exportSnapshot();
        expect(snapshot.tables.stock_discrepancies).toHaveLength(1);
        expect(snapshot.images?.['p-img.png']).toBeTruthy();

        // Servidor 2 recibe el restore -> NO debe abortar por diferencias_abiertas
        const srv2 = await createLanServer({
            port: 0,
            host: '127.0.0.1',
            imagesDir: path.join(tmp2, 'imgs'),
            backupsDir: path.join(tmp2, 'baks'),
            enableDiscovery: false,
        });
        cleanups.push(() => srv2.close());

        const restoreRes = await fetch(`${srv2.baseUrl}/lan/backup/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(snapshot),
        });
        const restoreJson = await restoreRes.json();
        expect(restoreRes.status).toBe(200);
        expect(restoreJson.ok).toBe(true);

        // Verificar que reset_epoch subió a >= 1 y la imagen fue restaurada en disco
        const owner2 = createLanClient({ baseUrl: srv2.baseUrl, persistSession: false });
        await svc.ownerSignIn(owner2, 'disc@bodega.local', 'ClaveSegura123');
        const { data: accs } = await owner2.from('accounts').select('reset_epoch');
        expect(Number(accs[0].reset_epoch)).toBeGreaterThanOrEqual(1);

        const imgFetch = await fetch(`${srv2.baseUrl}/lan/images/p-img.png`);
        expect(imgFetch.status).toBe(200);
    }, 60_000);

    it('T14 · A9: backupKeys incluye pdn_rate_v1, bodega_cashea_ledger_v1, bodega_rate_mode y tax_config_v1', () => {
        expect(IDB_KEYS).toContain('pdn_rate_v1');
        expect(IDB_KEYS).toContain('bodega_cashea_ledger_v1');
        expect(LS_KEYS).toContain('bodega_rate_mode');
        expect(LS_KEYS).toContain('tax_config_v1');
    });

    it('SEC-LIC-01: bloquea piratería editando account_licenses en un respaldo y preserva licencias con firma RSA válida', async () => {
        const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pubJwk = publicKey.export({ format: 'jwk' });
        const privPem = privateKey.export({ format: 'pem', type: 'pkcs8' });

        const srv1 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv1.close());

        const owner1 = createLanClient({ baseUrl: srv1.baseUrl, persistSession: false });
        const signup1 = await svc.ownerSignUp(owner1, 'anti@bodega.local', 'ClaveSegura123');
        const accId = await svc.createAccount(owner1, {
            businessName: 'Bodega Blindada',
            sedeName: 'Principal',
            ownerName: 'Luis',
            ownerPin: '142536',
        });

        // Caso A: respaldo adulterado sin token RSA intentando darse licencia perpetua de 100 cajas
        const rawSnapshot = await owner1.lan.exportSnapshot();
        const tamperedSnapshot = structuredClone(rawSnapshot);
        tamperedSnapshot.tables.account_licenses[0] = {
            ...tamperedSnapshot.tables.account_licenses[0],
            status: 'active',
            max_cajas: 100,
            max_sedes: 50,
            expires_at: null,
        };

        const srv2 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv2.close());

        const restoredTampered = await srv2.lanDb.restoreJsonSnapshot(tamperedSnapshot, { publicKeyJwk: pubJwk });
        expect(restoredTampered.licenseRequiresReactivation).toBe(true);
        const owner2 = createLanClient({ baseUrl: srv2.baseUrl, persistSession: false });
        await svc.ownerSignIn(owner2, 'anti@bodega.local', 'ClaveSegura123');
        const { data: licTampered } = await owner2.from('account_licenses').select('status, max_cajas, max_sedes');
        expect(licTampered[0].status).toBe('suspended');
        expect(licTampered[0].max_cajas).toBe(1);
        expect(licTampered[0].max_sedes).toBe(1);

        // Caso B: activar token RSA legítimo de 5 cajas, exportar respaldo, alterar tables.account_licenses a 99 cajas y restaurar
        const validToken = signTestLicenseToken(
            {
                product: 'lan',
                accountId: accId,
                status: 'active',
                maxCajas: 5,
                maxSedes: 2,
                expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            },
            privPem,
        );
        await srv1.lanDb.applyOfflineLicenseToken(signup1.user, validToken, pubJwk);
        const signedSnapshot = await owner1.lan.exportSnapshot();
        expect(signedSnapshot.licenseSignedToken?.token).toBe(validToken);

        // Incluso si alguien sube max_cajas a 99 en el JSON, prevalece lo firmado en el token RSA (5 cajas)
        signedSnapshot.tables.account_licenses[0].max_cajas = 99;

        const srv3 = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv3.close());
        const restoredSigned = await srv3.lanDb.restoreJsonSnapshot(signedSnapshot, { publicKeyJwk: pubJwk });
        expect(restoredSigned.licenseRequiresReactivation).toBe(false);
        const owner3 = createLanClient({ baseUrl: srv3.baseUrl, persistSession: false });
        await svc.ownerSignIn(owner3, 'anti@bodega.local', 'ClaveSegura123');
        const { data: licSigned } = await owner3.from('account_licenses').select('status, max_cajas, max_sedes');
        expect(licSigned[0].status).toBe('active');
        expect(licSigned[0].max_cajas).toBe(5);
        expect(licSigned[0].max_sedes).toBe(2);

        // SEC-LIC-03: suspender la cuenta -> restaurar respaldo antiguo o JSON editado a trial NO reactiva,
        // y el servidor local rechaza escrituras operativas (push_records_v2) con LICENSE_SUSPENDED.
        const suspAfter = signTestLicenseToken(
            {
                product: 'lan',
                accountId: signedSnapshot.tables.accounts[0].id,
                status: 'suspended',
                reason: 'payment',
                perpetual: true,
                maxCajas: 5,
                maxSedes: 2,
                issuedAt: new Date(Date.now() + 60_000).toISOString(),
            },
            privPem,
        );
        await srv3.lanDb.applyOfflineLicenseToken(
            null,
            suspAfter,
            pubJwk,
            { allowLocalAdmin: true, allowExpired: true, fromHeartbeat: true },
        );

        // 1) Bloqueo real en servidor local: push_records_v2 rechazado estando suspendido
        const blockedWrite = await srv3.lanDb.runRpc(signup1.user, 'push_records_v2', {
            p_session: null,
            p_collection: 'products',
            p_records: [{ id: 'p-blocked', data: { name: 'Intento suspendido' } }],
        });
        expect(blockedWrite.error?.code).toBe('LICENSE_SUSPENDED');

        // 2) Restaurar el respaldo antiguo (con token firmado anterior) NO borra la suspensión
        const replayRestore = await srv3.lanDb.restoreJsonSnapshot(signedSnapshot, { publicKeyJwk: pubJwk });
        expect(replayRestore.licenseRequiresReactivation).toBe(true);
        const licAfterReplay = await srv3.lanDb.db.query('select status from public.account_licenses limit 1');
        expect(licAfterReplay.rows[0].status).toBe('suspended');

        // 3) Editar respaldo quitando el token y poniendo trial +30 días NO otorga trial gratis
        const fakeTrialSnap = structuredClone(signedSnapshot);
        fakeTrialSnap.licenseSignedToken = null;
        fakeTrialSnap.tables.account_licenses[0].status = 'trial';
        fakeTrialSnap.tables.account_licenses[0].expires_at = new Date(Date.now() + 30 * 86_400_000).toISOString();
        const trialAttempt = await srv3.lanDb.restoreJsonSnapshot(fakeTrialSnap, { publicKeyJwk: pubJwk });
        expect(trialAttempt.licenseRequiresReactivation).toBe(true);
        const licAfterFakeTrial = await srv3.lanDb.db.query('select status from public.account_licenses limit 1');
        expect(licAfterFakeTrial.rows[0].status).toBe('suspended');
    }, 60_000);

    it('SEC-LIC-02: marca de agua temporal (High-Water Mark) bloquea revivir licencias atrasando el reloj', async () => {
        const { getMonotonicNowMs, isClockRollbackDetected, _resetClockGuardForTests } = await import('../../src/security/clockGuard');
        const { isAccountLicenseValid } = await import('../../src/nube/nubeLicense');

        _resetClockGuardForTests();
        const mem = new Map();
        const fakeStorage = {
            getItem: (k) => (mem.has(k) ? mem.get(k) : null),
            setItem: (k, v) => mem.set(k, String(v)),
        };

        const day10 = Date.parse('2026-12-10T12:00:00Z');
        const day08 = Date.parse('2026-12-08T12:00:00Z');
        const expDay09 = '2026-12-09T12:00:00Z';

        // Día 10: el sistema avanza su marca de agua
        expect(getMonotonicNowMs({ storage: fakeStorage, rawNow: day10, forcePersist: true })).toBe(day10);
        // Deriva benigna de 5 min no dispara alarma
        expect(isClockRollbackDetected({ storage: fakeStorage, rawNow: day10 - 5 * 60_000 })).toBe(false);

        // Usuario atrasa reloj al día 8 (antes del vencimiento día 9)
        expect(isClockRollbackDetected({ storage: fakeStorage, rawNow: day08 })).toBe(true);
        const effectiveNow = getMonotonicNowMs({ storage: fakeStorage, rawNow: day08 });
        expect(effectiveNow).toBe(day10);
        expect(isAccountLicenseValid({ status: 'active', expires_at: expDay09 }, effectiveNow)).toBe(false);
    });
});
