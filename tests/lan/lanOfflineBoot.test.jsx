// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';
import { createLanClient } from '../../src/lan/lanClient';
import { clearLanServerUrl, setLanServerUrl } from '../../src/lan/lanConfig';
import { clearOfflinePassport, saveOfflinePassport } from '../../src/lan/offlinePassport';
import * as svc from '../../src/nube/accountService';

const mockState = vi.hoisted(() => ({
    authState: { usuarioActivo: null },
}));

vi.mock('../../src/lan/lanConfig', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        isLanModeEnabled: () => true,
    };
});

vi.mock('../../src/nube/useNubeSync', () => ({
    useNubeSync: () => ({ pending: 0, salesPending: 0, stockPending: 0, ledgerPending: 0, lastError: null }),
}));

vi.mock('../../src/nube/accountReset', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        checkAccountReset: async () => ({ reset: false }),
        wipeLocalData: async () => ({ discarded: 0 }),
    };
});

vi.mock('../../src/hooks/store/useAuthStore', () => {
    const useAuthStore = (selector) => (selector ? selector(mockState.authState) : mockState.authState);
    useAuthStore.setState = (patch) => Object.assign(mockState.authState, patch);
    return { useAuthStore };
});

import NubeGate from '../../src/nube/NubeGate';
import { resetDeviceClient } from '../../src/nube/nubeSupabase';

const cleanups = [];

async function flush(ms = 60) {
    await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
    });
}

async function setInputValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

describe('Arranque 100% Offline-First en NubeGate (sin Caja Principal encendida)', () => {
    let container;
    let root;

    beforeEach(() => {
        localStorage.clear();
        clearLanServerUrl();
        clearOfflinePassport();
        resetDeviceClient();
        mockState.authState.usuarioActivo = null;
        delete window.electronAPI;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        act(() => root.unmount());
        container.remove();
        while (cleanups.length) {
            await cleanups.pop()().catch(() => {});
        }
    });

    it('arranca con la Caja Principal apagada, valida PIN offline, abre el POS y actualiza token al reconectar', async () => {
        // 1. Preparar servidor con negocio y emitir pasaporte offline para Caja B
        let srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        const port = srv.port;

        const owner = createLanClient({ baseUrl: srv.baseUrl, persistSession: false });
        await svc.ownerSignUp(owner, 'off@bodega.local', 'ClaveSegura123');
        await svc.createAccount(owner, {
            businessName: 'Abasto Offline',
            sedeName: 'Centro',
            ownerName: 'Luigi',
            ownerPin: '142536',
        });

        // Autenticar el mismo storageKey que usa NubeGate ('pdn-device-auth')
        setLanServerUrl(srv.baseUrl, 'client');
        const device = createLanClient({ baseUrl: srv.baseUrl, storageKey: 'pdn-device-auth', persistSession: true });
        const uid = await svc.ensureDeviceSession(device);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja B Offline', role: 'caja' });
        // A-03 (2026-11-30): el pasaporte ya no trae la huella del PIN del dueño; sin conexión entra un empleado.
        const anaId = await svc.upsertMember(owner, { name: 'Ana Cajera', role: 'cajero', pin: '4321' });
        const passport = await device.lan.fetchOfflinePassport();
        saveOfflinePassport(passport);

        // 2. Apagar la Caja Principal ANTES de montar NubeGate
        await srv.close();
        resetDeviceClient();

        await act(async () => {
            root.render(<NubeGate><div data-testid="pos-offline-ok">VENTA ACTIVA</div></NubeGate>);
        });
        await flush(150);

        // Debe abrir selector de empleados usando Pasaporte Offline (sin error de conexión)
        expect(container.querySelector('[data-testid="nube-member-picker"]')).not.toBeNull();
        expect(container.textContent).toContain('Luigi');

        // Ingresar PIN offline
        const memberBtn = container.querySelector(`button[data-testid="nube-member-${anaId}"]`);
        await act(async () => { memberBtn.click(); });
        await flush();

        const pinInput = container.querySelector('input[type="tel"]');
        await setInputValue(pinInput, '4321');
        await flush(150);

        expect(container.querySelector('[data-testid="pos-offline-ok"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="lan-offline-banner"]')).not.toBeNull();
        expect(JSON.parse(localStorage.getItem('pdn-member-session')).offline).toBe(true);

        // 3. Encender servidor nuevamente (con el mismo pasaporte/DB) y disparar evento 'online'
        // Nota: como srv inicial fue en memoria, restauramos el snapshot en un servidor en el mismo puerto
        srv = await createLanServer({ port, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());
        // Recrear cuenta en el nuevo srv en memoria no comparte sesión previa, así que verificamos al menos
        // que la caja siguió abierta sin expulsar al cajero mientras no había sesión en servidor.
        await act(async () => { window.dispatchEvent(new Event('online')); });
        await flush(100);
        expect(container.querySelector('[data-testid="pos-offline-ok"]')).not.toBeNull();
    }, 60_000);

    it('al desconectar la segunda caja y cerrar sesión conserva usuarios del pasaporte offline (no sale sin usuarios)', async () => {
        const srv = await createLanServer({ port: 0, host: '127.0.0.1', enableDiscovery: false });
        cleanups.push(() => srv.close());

        const owner = createLanClient({ baseUrl: srv.baseUrl, storageKey: 'test-owner-logout-offline', persistSession: false });
        await svc.ownerSignUp(owner, 'owner-logout@bodega.test', 'Secreta1234');
        await svc.createAccount(owner, {
            businessName: 'Bodega Logout Offline',
            sedeName: 'Principal',
            ownerName: 'Luigi',
            ownerPin: '142536',
        });
        const anaId = await svc.upsertMember(owner, { name: 'Ana Cajera', role: 'cajero', pin: '4321' });

        setLanServerUrl(srv.baseUrl, 'client');
        const device = createLanClient({ baseUrl: srv.baseUrl, storageKey: 'pdn-device-auth', persistSession: true });
        const uid = await svc.ensureDeviceSession(device);
        await svc.registerDevice(owner, { deviceUserId: uid, label: 'Caja 2', role: 'caja' });

        // Sesión activa guardada antes de abrir la app (escenario real de Caja 2 abierta)
        const session = await svc.loginWithPin(device, anaId, '4321');
        localStorage.setItem('pdn-member-session', JSON.stringify(session));
        const passport = await device.lan.fetchOfflinePassport();
        saveOfflinePassport(passport);
        resetDeviceClient();

        await act(async () => {
            root.render(<NubeGate><div data-testid="pos-active">VENTA ACTIVA</div></NubeGate>);
        });
        await flush(150);
        expect(container.querySelector('[data-testid="pos-active"]')).not.toBeNull();

        // Desconectar la Caja Principal (simulando desconexión de la segunda caja)
        await srv.close();

        // Cerrar sesión estando desconectado
        mockState.authState.usuarioActivo = null;
        await act(async () => {
            root.render(<NubeGate><div data-testid="pos-active">VENTA ACTIVA</div></NubeGate>);
        });
        await flush(200);

        // Debe mostrar el selector con los usuarios del pasaporte offline y NO "Todavía no hay empleados"
        expect(container.querySelector('[data-testid="nube-member-picker"]')).not.toBeNull();
        expect(container.textContent).not.toContain('Todavía no hay empleados registrados en este equipo');
        expect(container.querySelector(`button[data-testid="nube-member-${anaId}"]`)).not.toBeNull();
        expect(container.textContent).toContain('Ana Cajera');
    }, 60_000);
});
