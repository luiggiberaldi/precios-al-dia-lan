// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
    BOUND_ACCOUNT_KEY,
    PENDING_CHECK_KEY,
    inspectLocalDataConflict,
    markPendingLocalDataCheck,
    resolveLocalDataConflict,
} from '../../src/nube/localDataGuard';
import LocalDataConflictScreen from '../../src/nube/LocalDataConflictScreen';

function createMemStore(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        async getItem(k) { return map.has(k) ? map.get(k) : null; },
        async setItem(k, v) { map.set(k, v); return v; },
        async removeItem(k) { map.delete(k); },
        async keys() { return [...map.keys()]; },
        async clear() { map.clear(); },
        _map: map,
    };
}

function createFakeStorage() {
    const map = new Map();
    return {
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
        clear() { map.clear(); },
    };
}

function createServerClient(productIds = [], { fail = false } = {}) {
    return {
        from(table) {
            expect(table).toBe('account_records');
            return {
                select() { return this; },
                eq() { return this; },
                is() { return this; },
                order() { return this; },
                range(from, to) {
                    if (fail) return Promise.resolve({ data: null, error: { message: 'Sin conexión' } });
                    const slice = productIds.slice(from, to + 1).map((id) => ({ id }));
                    return Promise.resolve({ data: slice, error: null });
                },
            };
        },
    };
}

describe('localDataGuard — protección contra mezcla de inventarios', () => {
    it('detecta productos locales ajenos (p. ej. farmacia) al vincular con Caja Principal', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [
                    { id: 'farma-1', name: 'Acetaminofén 500mg' },
                    { id: 'farma-2', name: 'Ibuprofeno 400mg' },
                ],
                bodega_customers_v1: [{ id: 'c1', name: 'Paciente 1' }],
                bodega_suppliers_v1: [],
                bodega_sales_v1: [],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore(),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1', 'bodega-2', 'bodega-3']);

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(true);
        expect(res.localOnlyProductsCount).toBe(2);
        expect(res.serverProductsCount).toBe(3);
        expect(res.localCustomersCount).toBe(1);
        expect(res.sampleNames).toEqual(['Acetaminofén 500mg', 'Ibuprofeno 400mg']);
    });

    it('opción primary_only limpia los productos locales viejos y vincula la PC a la cuenta', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'farma-1', name: 'Acetaminofén 500mg' }],
                bodega_customers_v1: [{ id: 'c1', name: 'Paciente 1' }],
            }),
            shadowStore: createMemStore({ snap1: { ok: true } }),
            syncStore: createMemStore({ [PENDING_CHECK_KEY]: true }),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1']);

        await resolveLocalDataConflict('primary_only', 'acc-bodega', stores);

        expect(await stores.appStore.getItem('bodega_products_v1')).toEqual([]);
        expect(await stores.appStore.getItem('bodega_customers_v1')).toEqual([]);
        expect((await stores.syncStore.getItem(BOUND_ACCOUNT_KEY))?.accountId).toBe('acc-bodega');
        expect(await stores.syncStore.getItem(PENDING_CHECK_KEY)).toBeNull();

        // En la siguiente apertura ya no vuelve a preguntar.
        const again = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(again.hasConflict).toBe(false);
    });

    it('opción merge conserva los productos locales y vincula la PC para fusionar al sincronizar', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'local-1', name: 'Harina PAN' }],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore({ [PENDING_CHECK_KEY]: true }),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1']);

        await resolveLocalDataConflict('merge', 'acc-bodega', stores);

        expect(await stores.appStore.getItem('bodega_products_v1')).toEqual([{ id: 'local-1', name: 'Harina PAN' }]);
        expect((await stores.syncStore.getItem(BOUND_ACCOUNT_KEY))?.accountId).toBe('acc-bodega');

        const again = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(again.hasConflict).toBe(false);
    });

    it('en uso diario normal de una PC ya vinculada nunca interrumpe aunque haya productos nuevos sin subir', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'nuevo-offline', name: 'Refresco 2L' }],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore({
                [BOUND_ACCOUNT_KEY]: { accountId: 'acc-bodega', boundAt: '2026-12-05T10:00:00Z' },
            }),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1']);

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(false);
    });

    it('si una PC ya sincronizaba antes de esta actualización, se vincula en silencio sin falsa alarma', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'nuevo-offline', name: 'Refresco 2L' }],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore({
                pdn_sync_products_v1: { lastPulled: '2026-12-05T12:00:00Z', versions: { 'bodega-1': { v: 1 } } },
            }),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1']);

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(false);
        expect((await stores.syncStore.getItem(BOUND_ACCOUNT_KEY))?.accountId).toBe('acc-bodega');
    });

    it('al cambiar de cuenta o reasignar servidor con bandera pendiente, sí dispara la confirmación', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'farma-1', name: 'Losartán 50mg' }],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore({
                [BOUND_ACCOUNT_KEY]: { accountId: 'acc-farmacia', boundAt: '2026-12-01T10:00:00Z' },
            }),
            storage: createFakeStorage(),
        };
        await markPendingLocalDataCheck(stores);
        const client = createServerClient(['bodega-1']);

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(true);
        expect(res.localOnlyProductsCount).toBe(1);
    });

    it('PC nueva sin datos locales se vincula automáticamente sin mostrar pantalla', async () => {
        const stores = {
            appStore: createMemStore(),
            shadowStore: createMemStore(),
            syncStore: createMemStore(),
            storage: createFakeStorage(),
        };
        const client = createServerClient(['bodega-1']);

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(false);
        expect((await stores.syncStore.getItem(BOUND_ACCOUNT_KEY))?.accountId).toBe('acc-bodega');
    });

    it('si no hay conexión con la Caja Principal, omite sin borrar datos ni bloquear el arranque', async () => {
        const stores = {
            appStore: createMemStore({
                bodega_products_v1: [{ id: 'farma-1', name: 'Acetaminofén' }],
            }),
            shadowStore: createMemStore(),
            syncStore: createMemStore(),
            storage: createFakeStorage(),
        };
        const client = createServerClient([], { fail: true });

        const res = await inspectLocalDataConflict(client, 'acc-bodega', stores);
        expect(res.hasConflict).toBe(false);
        expect(res.skipped).toBe(true);
        expect(await stores.appStore.getItem('bodega_products_v1')).toHaveLength(1);
        expect(await stores.syncStore.getItem(BOUND_ACCOUNT_KEY)).toBeNull();
    });
});

describe('LocalDataConflictScreen — UI de confirmación', () => {
    let container;
    let root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    it('preselecciona Usar solo la Caja Principal y permite confirmar o cambiar a Fusionar con advertencia', async () => {
        const onResolve = vi.fn();
        const conflict = {
            accountId: 'acc-bodega',
            accountName: 'Bodega Central',
            localProductsCount: 12,
            localOnlyProductsCount: 12,
            serverProductsCount: 250,
            localCustomersCount: 2,
            localSuppliersCount: 0,
            sampleNames: ['Acetaminofén 500mg', 'Ibuprofeno 400mg'],
        };

        await act(async () => {
            root.render(<LocalDataConflictScreen conflict={conflict} onResolve={onResolve} />);
        });

        expect(container.textContent).toContain('Acetaminofén 500mg');
        expect(container.textContent).toContain('Bodega Central');
        expect(container.querySelector('[data-testid="conflict-merge-warning"]')).toBeNull();

        // Confirmación directa usa primary_only por defecto
        await act(async () => {
            container.querySelector('[data-testid="conflict-confirm-btn"]').click();
        });
        expect(onResolve).toHaveBeenCalledWith('primary_only');

        // Al cambiar a Fusionar muestra advertencia y envía 'merge'
        await act(async () => {
            container.querySelector('[data-testid="conflict-choice-merge"]').click();
        });
        expect(container.querySelector('[data-testid="conflict-merge-warning"]')).not.toBeNull();

        await act(async () => {
            container.querySelector('[data-testid="conflict-confirm-btn"]').click();
        });
        expect(onResolve).toHaveBeenCalledWith('merge');
    });
});
