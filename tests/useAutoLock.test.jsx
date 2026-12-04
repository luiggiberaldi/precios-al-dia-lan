/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, render, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { logEventMock } = vi.hoisted(() => ({
    logEventMock: vi.fn(),
}));

vi.mock('../src/services/auditService', () => ({
    logEvent: logEventMock,
}));

import { useAuthStore } from '../src/hooks/store/useAuthStore';
import { useAutoLock } from '../src/hooks/useAutoLock';

function Harness() {
    useAutoLock();
    return null;
}

function setDocumentHidden(hidden) {
    Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => hidden,
    });
}

describe('useAutoLock — prevención de spam SESION_BLOQUEADA en bitácora', () => {
    beforeEach(() => {
        logEventMock.mockReset();
        setDocumentHidden(false);
        useAuthStore.setState({
            usuarioActivo: null,
            requireLogin: true,
            requireCajeroPin: true,
        });
    });

    afterEach(() => {
        cleanup();
        setDocumentHidden(false);
    });

    it('no registra SESION_BLOQUEADA en sesiones Nube/LAN gestionadas por NubeGate', () => {
        useAuthStore.setState({
            usuarioActivo: { id: 'm1', nombre: 'LU', rol: 'ADMIN', nube: true },
            requireLogin: true,
        });

        render(<Harness />);

        act(() => {
            setDocumentHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
            setDocumentHidden(false);
            document.dispatchEvent(new Event('visibilitychange'));
            setDocumentHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
        });

        expect(logEventMock).not.toHaveBeenCalled();
    });

    it('en sesiones legadas solo registra SESION_BLOQUEADA una vez aunque la ventana se oculte repetidamente', () => {
        useAuthStore.setState({
            usuarioActivo: { id: 'local-1', nombre: 'Admin Local', rol: 'ADMIN' },
            requireLogin: true,
        });

        render(<Harness />);

        act(() => {
            setDocumentHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
            setDocumentHidden(false);
            document.dispatchEvent(new Event('visibilitychange'));
            setDocumentHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
            setDocumentHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
        });

        expect(logEventMock).toHaveBeenCalledTimes(1);
        expect(logEventMock).toHaveBeenCalledWith(
            'AUTH',
            'SESION_BLOQUEADA',
            'Bloqueo de seguridad: app_minimizada',
            expect.objectContaining({ id: 'local-1' }),
        );
    });
});
