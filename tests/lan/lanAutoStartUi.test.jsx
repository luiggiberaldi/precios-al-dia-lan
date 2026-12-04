/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LanPairingModal from '../../src/lan/LanPairingModal';

describe('LanPairingModal — toggle de inicio automático con Windows', () => {
    afterEach(() => {
        cleanup();
        delete window.electronAPI;
    });

    it('carga el estado actual y llama a setAutoStart al cambiar el interruptor', async () => {
        const getAutoStart = vi.fn(async () => ({ ok: true, supported: true, enabled: true }));
        const setAutoStart = vi.fn(async ({ enabled }) => ({ ok: true, supported: true, enabled }));

        window.electronAPI = {
            isElectron: true,
            lan: {
                getAutoStart,
                setAutoStart,
            },
        };

        const client = {
            lan: {
                generatePairingCode: vi.fn(async () => ({
                    code: '123456',
                    primaryUrl: 'http://192.168.1.7:47800',
                    urls: ['http://192.168.1.7:47800'],
                    expiresAt: new Date(Date.now() + 600_000).toISOString(),
                })),
            },
        };

        const { getByTestId } = render(
            <LanPairingModal client={client} accountId="acc-1" onClose={() => {}} />,
        );

        const toggle = await waitFor(() => getByTestId('lan-autostart-toggle'));
        expect(getAutoStart).toHaveBeenCalledTimes(1);
        expect(toggle.checked).toBe(true);

        fireEvent.click(toggle);

        await waitFor(() => {
            expect(setAutoStart).toHaveBeenCalledWith({ enabled: false });
            expect(toggle.checked).toBe(false);
        });
    });
});
