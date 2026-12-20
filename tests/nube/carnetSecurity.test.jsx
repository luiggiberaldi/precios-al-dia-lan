import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import EmployeeBadgeModal, { escapeHtml, maskBadgeCode } from '../../src/components/Settings/EmployeeBadgeModal';
import { authorizeNube } from '../../src/nube/nubeAuthorize';
import { createMemberBadge, saveBadgeVerifiers } from '../../src/nube/badgeAuth';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import * as svc from '../../src/nube/accountService';

const cleanups = [];
afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    while (cleanups.length) await cleanups.pop()().catch(() => {});
});

function memStorage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
    };
}

describe('Seguridad del Carnet de Acceso (EmployeeBadgeModal)', () => {
    it('enmascara el código y escapa HTML peligroso', () => {
        expect(maskBadgeCode('PDA-A1B2C3D4E5F6')).toBe('ID ••••E5F6');
        expect(escapeHtml('<img src=x onerror="alert(1)"> & "test"'))
            .toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;test&quot;');
    });

    it('oculta el código completo en pantalla, bloquea clic fuera con carnet visible y usa scroll interno', () => {
        const onClose = vi.fn();
        const code = 'PDA-11223344ABCD';
        const { container } = render(
            <EmployeeBadgeModal
                isOpen
                user={{ id: 'u1', nombre: 'Elena', rol: 'ADMIN' }}
                badgeCode={code}
                onClose={onClose}
                onGenerate={vi.fn()}
                onRevoke={vi.fn()}
            />,
        );

        expect(screen.getByTestId('badge-masked-code').textContent).toBe('ID ••••ABCD');
        expect(container.textContent).not.toContain(code);
        expect(container.querySelector('.overflow-y-auto')).toBeTruthy();

        // Clic en el fondo oscuro NO cierra mientras hay carnet recién generado
        fireEvent.click(screen.getByRole('dialog'));
        expect(onClose).not.toHaveBeenCalled();

        // Clic en botón Cerrar SÍ cierra
        fireEvent.click(screen.getByLabelText('Cerrar'));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('escapa nombres en la impresión, agrega cierre automático y avisa si el popup es bloqueado', () => {
        const written = [];
        const openSpy = vi.spyOn(window, 'open').mockReturnValueOnce({
            document: {
                write: (html) => written.push(html),
                close: vi.fn(),
            },
        });
        const code = 'PDA-AABBCCDDEE99';
        render(
            <EmployeeBadgeModal
                isOpen
                user={{ id: 'u1', nombre: '<script>alert(1)</script>', rol: 'ADMIN' }}
                badgeCode={code}
                onClose={vi.fn()}
                onGenerate={vi.fn()}
                onRevoke={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByText(/Imprimir \/ PDF/i));
        expect(written.length).toBe(1);
        expect(written[0]).not.toContain('<script>alert(1)</script>');
        expect(written[0]).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(written[0]).not.toContain(code);
        expect(written[0]).toContain('ID ••••EE99');
        expect(written[0]).toContain('window.onafterprint');

        // Si el navegador bloquea window.open, muestra aviso en vez de fallar en silencio
        openSpy.mockReturnValueOnce(null);
        fireEvent.click(screen.getByText(/Imprimir \/ PDF/i));
        expect(screen.getByText(/No se pudo abrir la ventana de impresión/i)).toBeTruthy();
    });
});

describe('Seguridad del Carnet en LAN (revocación inmediata y eventos SSE)', () => {
    it('emite evento badges al crear/revocar y authorizeNube rechaza al instante un carnet revocado con caché vieja', async () => {
        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'sec@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, { businessName: 'Bodega Sec', sedeName: 'Centro', ownerName: 'Dueño', ownerPin: '142536' });

        const caja = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        const uid = await svc.ensureDeviceSession(caja);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja 2', role: 'caja' });
        const adminId = await svc.upsertMember(owner, { name: 'Elena', role: 'administrador', pin: '246801' });

        // Crear carnet desde owner y guardar verificador en caché de Caja 2
        const cajaStorage = memStorage();
        const created = await createMemberBadge(owner, { memberId: adminId, storage: memStorage() });
        const list = await caja.rpc('list_badge_verifiers', {});
        saveBadgeVerifiers(list.data, cajaStorage);

        // Revocar desde owner en la Principal
        const ownerSession = (await owner.auth.getSession()).data.session;
        const revokeRpc = await srv.lanDb.runRpc(
            ownerSession.user,
            'revoke_member_badge',
            { p_session: null, p_member_id: adminId },
        );
        expect(revokeRpc.error).toBeNull();
        expect(revokeRpc.events.some((e) => e.table === 'account_sync_state' && e.new?.collection === 'badges')).toBe(true);

        // Aunque Caja 2 todavía tenía la caché vieja, al estar en línea authorizeNube refresca y rechaza
        const res = await authorizeNube(created.code, 'sales.discount', {
            client: caja,
            storage: cajaStorage,
        });
        expect(res.ok).toBe(false);
        expect(res.error).toMatch(/no reconocido o revocado/i);
    }, 60_000);
});
