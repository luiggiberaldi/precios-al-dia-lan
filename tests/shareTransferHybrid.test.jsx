// @vitest-environment jsdom
import React from 'react';
import { render, fireEvent, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    formatShareCodeInput,
    isValidShareCodeInput,
    uploadSharedPayloadByCode,
    fetchSharedPayloadByCode,
    normalizeSharedPayload,
} from '../src/utils/shareTransfer';

const mockGetItem = vi.fn();
const mockMarkBackupExported = vi.fn().mockResolvedValue(undefined);

vi.mock('../src/utils/storageService', () => ({
    storageService: {
        getItem: (...args) => mockGetItem(...args),
        setItem: vi.fn(),
    },
}));

vi.mock('../src/utils/backupReminder', async (orig) => ({
    ...(await orig()),
    markBackupExported: (...args) => mockMarkBackupExported(...args),
}));

vi.mock('../src/nube/nubeSupabase', () => ({
    isNubeAccountsEnabled: () => false,
    getDeviceClient: () => null,
}));

vi.mock('../src/nube/memberSession', () => ({
    readMemberSession: () => null,
}));

vi.mock('../src/nube/importBackup', () => ({
    importBackupToCloud: vi.fn(),
    importInitialStock: vi.fn(),
    importInitialBalances: vi.fn(),
}));

import ShareInventoryModal from '../src/components/ShareInventoryModal';

describe('shareTransfer helpers', () => {
    it('formatea códigos de 8 y 10 caracteres correctamente', () => {
        expect(formatShareCodeInput('abcd2345')).toBe('ABCD-2345');
        expect(formatShareCodeInput('ab-cd 2345')).toBe('ABCD-2345');
        expect(formatShareCodeInput('abcde12345')).toBe('ABCDE-12345');
        expect(isValidShareCodeInput('ABCD-2345')).toBe(true);
        expect(isValidShareCodeInput('ABCDE-12345')).toBe(true);
        expect(isValidShareCodeInput('ABCD-23')).toBe(false);
    });

    it('normaliza payload 2.0 y legado', () => {
        const res = normalizeSharedPayload({
            idb: { bodega_products_v1: [{ id: 1, name: 'Harina' }] },
            ls: { business_name: 'Mi Abasto' },
            includeStock: false,
        });
        expect(res.data.idb.bodega_products_v1).toHaveLength(1);
        expect(res.includeStock).toBe(false);
    });

    it('sube y recupera un paquete por código usando fetch', async () => {
        const stored = {};
        const fakeFetch = vi.fn(async (url, opts = {}) => {
            if (opts.method === 'POST') {
                stored['ABCD2345'] = JSON.parse(opts.body);
                return {
                    ok: true,
                    json: async () => ({ code: 'ABCD-2345', expiresIn: '24 horas' }),
                };
            }
            return {
                ok: true,
                json: async () => stored['ABCD2345'],
            };
        });

        const payload = {
            version: '2.0',
            app: 'PreciosAlDia',
            groups: ['inventory'],
            includeStock: true,
            data: { idb: { bodega_products_v1: [{ id: 'p1', name: 'Arroz', stock: 10 }] }, ls: {} },
        };

        const up = await uploadSharedPayloadByCode(payload, {
            counts: { inventory: 1 },
            deviceId: 'DEV-12345678',
            fetchImpl: fakeFetch,
        });
        expect(up.code).toBe('ABCD-2345');

        const down = await fetchSharedPayloadByCode('ABCD-2345', {
            deviceId: 'DEV-OTRO-9999',
            fetchImpl: fakeFetch,
        });
        expect(down.data.idb.bodega_products_v1).toHaveLength(1);
        expect(down.data.idb.bodega_products_v1[0].name).toBe('Arroz');
    });
});

describe('ShareInventoryModal híbrido (código y archivo)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetItem.mockImplementation(async (key) => {
            if (key === 'bodega_products_v1') return [{ id: '1', name: 'Harina PAN', stock: 5 }];
            if (key === 'bodega_customers_v1') return [{ id: 'c1', name: 'María' }];
            if (key === 'bodega_sales_v1') return [];
            return null;
        });
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('muestra ambos botones (Generar código y Descargar archivo) y genera código de 24h', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            json: async () => ({ code: 'K9M2-P4Q7', expiresIn: '24 horas' }),
        });

        render(<ShareInventoryModal isOpen onClose={vi.fn()} initialTab="export" deviceId="DEV-12345678" />);

        await waitFor(() => {
            expect(screen.getByTestId('share-export-code-btn').disabled).toBe(false);
        });
        expect(screen.getByTestId('share-export-file-btn').disabled).toBe(false);

        fireEvent.click(screen.getByTestId('share-export-code-btn'));

        await waitFor(() => {
            expect(screen.getByTestId('share-generated-code').textContent).toBe('K9M2-P4Q7');
        });
    });

    it('al descargar archivo marca el último respaldo y avisa al padre', async () => {
        const onBackupExported = vi.fn();
        const origCreateObjectURL = URL.createObjectURL;
        const origRevokeObjectURL = URL.revokeObjectURL;
        URL.createObjectURL = vi.fn(() => 'blob:mock');
        URL.revokeObjectURL = vi.fn();

        try {
            render(
                <ShareInventoryModal
                    isOpen
                    onClose={vi.fn()}
                    initialTab="export"
                    onBackupExported={onBackupExported}
                />
            );
            await waitFor(() => {
                expect(screen.getByTestId('share-export-file-btn').disabled).toBe(false);
            });
            fireEvent.click(screen.getByTestId('share-export-file-btn'));

            await waitFor(() => {
                expect(screen.getByTestId('share-file-result')).toBeTruthy();
            });
            expect(mockMarkBackupExported).toHaveBeenCalledTimes(1);
            expect(onBackupExported).toHaveBeenCalledTimes(1);
        } finally {
            URL.createObjectURL = origCreateObjectURL;
            URL.revokeObjectURL = origRevokeObjectURL;
        }
    });

    it('en pestaña Importar permite buscar por código y muestra vista previa sin jerga', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            json: async () => ({
                idb: {
                    bodega_products_v1: [{ id: '1', name: 'Café', stock: 0 }],
                    bodega_customers_v1: [{ id: 'c1', name: 'Luis' }],
                },
                ls: {},
                includeStock: false,
            }),
        });

        render(<ShareInventoryModal isOpen onClose={vi.fn()} initialTab="import" />);

        const input = screen.getByTestId('share-import-code-input');
        fireEvent.change(input, { target: { value: 'k9m2p4q7' } });
        expect(input.value).toBe('K9M2-P4Q7');

        fireEvent.click(screen.getByTestId('share-import-code-submit'));

        await waitFor(() => {
            expect(screen.getByTestId('share-import-preview')).toBeTruthy();
        });
        expect(screen.getByTestId('share-import-preview').textContent).toContain('cantidades en 0');
        expect(screen.getByTestId('share-import-preview').textContent).not.toContain('stock en 0');

        const balancesToggle = screen.getByTestId('share-import-include-balances-toggle');
        expect(balancesToggle.getAttribute('aria-checked')).toBe('true');
        expect(screen.getByTestId('share-import-preview').textContent).toContain('con deudas y saldos');

        fireEvent.click(balancesToggle);
        expect(balancesToggle.getAttribute('aria-checked')).toBe('false');
        expect(screen.getByTestId('share-import-preview').textContent).toContain('sin modificar deudas ni saldos');
    });
});
