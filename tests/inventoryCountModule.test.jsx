// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { PERMISSIONS, ROLES } from '../src/security/permissions';
import {
    getMemberCountMode,
    getRoleCountMode,
    setMemberCountMode,
    setRoleCountMode,
} from '../src/security/rbacConfig';
import {
    COUNT_STATUS,
    computeApprovalAdjustments,
    createCountRecord,
    INVENTORY_COUNTS_KEY,
} from '../src/services/inventoryCountService';
import InventoryCountModal from '../src/components/Products/InventoryCountModal';
import SupervisorControlPanel from '../src/nube/supervisor/SupervisorControlPanel';

const mockStorage = new Map();

vi.mock('../src/utils/storageService', () => ({
    storageService: {
        getItem: vi.fn(async (key, fallback) => (mockStorage.has(key) ? mockStorage.get(key) : fallback)),
        setItem: vi.fn(async (key, val) => { mockStorage.set(key, val); }),
    },
}));

vi.mock('../src/components/Toast', () => ({
    showToast: vi.fn(),
}));

const SAMPLE_PRODUCTS = [
    { id: 'p-1', name: 'Harina PAN 1Kg', barcode: '75910001', category: 'alimentos', stock: 30, lowStockAlert: 5, priceUsd: 1.5, costUsd: 1.0 },
    { id: 'p-2', name: 'Aceite 1L', barcode: '75910002', category: 'alimentos', stock: 12, lowStockAlert: 5, priceUsd: 3.0, costUsd: 2.2 },
];

describe('Módulo de Conteo de Mercancía (ciego/visible, revisión jefe y PWA Supervisor)', () => {
    beforeEach(() => {
        localStorage.clear();
        mockStorage.clear();
    });

    afterEach(() => {
        cleanup();
    });

    it('RBAC countModes: Dueño siempre visible; puestos/empleados no-jefe eligen Ciego o Visible con precedencia empleado > puesto', () => {
        expect(getMemberCountMode({ id: 'u-boss', rol: ROLES.DUENO })).toBe('visible');
        expect(getRoleCountMode(ROLES.CAJERO)).toBe('blind');
        expect(getMemberCountMode({ id: 'u-c1', rol: ROLES.CAJERO })).toBe('blind');

        setRoleCountMode(ROLES.CAJERO, 'visible');
        expect(getRoleCountMode(ROLES.CAJERO)).toBe('visible');
        expect(getMemberCountMode({ id: 'u-c1', rol: ROLES.CAJERO })).toBe('visible');

        // Override individual para un cajero puntual en modo ciego
        setMemberCountMode('u-c1', 'blind');
        expect(getMemberCountMode({ id: 'u-c1', rol: ROLES.CAJERO })).toBe('blind');
        expect(getMemberCountMode({ id: 'u-c2', rol: ROLES.CAJERO })).toBe('visible');
        expect(PERMISSIONS.INVENTORY_COUNT).toBe('inventory.count');
    });

    it('empleado en modo ciego NO ve la existencia del sistema y envía el conteo como Pendiente de revisión', async () => {
        const onApplyApprovedCount = vi.fn(async () => {});
        render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={SAMPLE_PRODUCTS}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'c1', nombre: 'María', rol: 'CAJERO' }}
                isBoss={false}
                countMode="blind"
                onApplyApprovedCount={onApplyApprovedCount}
            />,
        );

        expect(screen.getByTestId('inventory-count-mode-badge').textContent).toContain('Conteo ciego');
        // No debe mostrar existencia del sistema en catálogo
        expect(screen.queryByTestId('count-catalog-stock-p-1')).toBeNull();
        expect(document.body.textContent).not.toContain('Existencia: 30');

        fireEvent.click(screen.getByTestId('count-catalog-row-p-1'));
        const input = screen.getByTestId('count-input-p-1');
        fireEvent.change(input, { target: { value: '28' } });

        // En la bandeja tampoco revela el 30 del sistema
        expect(screen.getByTestId('count-tray-row-p-1').textContent).not.toContain('Sistema: 30');

        await act(async () => {
            fireEvent.click(screen.getByTestId('count-submit-review-btn'));
        });

        await waitFor(() => {
            const saved = mockStorage.get(INVENTORY_COUNTS_KEY) || [];
            expect(saved).toHaveLength(1);
            expect(saved[0].status).toBe(COUNT_STATUS.PENDING_REVIEW);
            expect(saved[0].mode).toBe('blind');
            expect(saved[0].items[0].expectedQty).toBe(30);
            expect(saved[0].items[0].countedQty).toBe(28);
            expect(saved[0].items[0].diffQty).toBe(-2);
            expect(saved[0].summary.shortageItems).toBe(1);
        });
        expect(onApplyApprovedCount).not.toHaveBeenCalled();
    });

    it('el jefe revisa el conteo pendiente, ve las diferencias y al aprobar aplica el ajuste al stock', async () => {
        const pendingRecord = createCountRecord({
            id: 'cnt-test-1',
            title: 'Conteo tarde',
            status: COUNT_STATUS.PENDING_REVIEW,
            mode: 'blind',
            products: [SAMPLE_PRODUCTS[0]],
            countedMap: { 'p-1': 28 },
            user: { id: 'c1', nombre: 'María', rol: 'CAJERO' },
        });
        mockStorage.set(INVENTORY_COUNTS_KEY, [pendingRecord]);

        const onApplyApprovedCount = vi.fn(async () => {});
        render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={SAMPLE_PRODUCTS}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' }}
                isBoss
                countMode="visible"
                onApplyApprovedCount={onApplyApprovedCount}
            />,
        );

        await waitFor(() => expect(screen.getByTestId('count-tab-review').textContent).toContain('1'));
        fireEvent.click(screen.getByTestId('count-tab-review'));

        const card = await screen.findByTestId('count-review-card-cnt-test-1');
        expect(card.textContent).toContain('Harina PAN 1Kg');
        expect(card.textContent).toContain('1 faltante');
        expect(card.textContent).toContain('-2');

        await act(async () => {
            fireEvent.click(screen.getByTestId('count-approve-cnt-test-1'));
        });

        await waitFor(() => expect(onApplyApprovedCount).toHaveBeenCalledTimes(1));
        expect(mockStorage.get(INVENTORY_COUNTS_KEY)[0].status).toBe(COUNT_STATUS.APPROVED);
    });

    it('SupervisorControlPanel (PWA) muestra el resultado del conteo al jefe con detalle desplegable', () => {
        const countRecord = createCountRecord({
            id: 'cnt-pwa-1',
            title: 'Conteo bebidas',
            status: COUNT_STATUS.PENDING_REVIEW,
            mode: 'blind',
            products: [SAMPLE_PRODUCTS[0], SAMPLE_PRODUCTS[1]],
            countedMap: { 'p-1': 28, 'p-2': 14 },
            user: { id: 'c1', nombre: 'María', rol: 'CAJERO' },
        });

        render(
            <SupervisorControlPanel
                data={{
                    devices: [],
                    discrepancies: [],
                    inventoryCounts: [countRecord],
                    recentCommands: [],
                }}
            />,
        );

        const section = screen.getByTestId('supervisor-control-counts');
        expect(section.textContent).toContain('Conteo bebidas');
        expect(section.textContent).toContain('Ciego');
        expect(section.textContent).toContain('Contó: María');
        expect(section.textContent).toContain('1 faltante');
        expect(section.textContent).toContain('1 sobrante');

        // Desplegar detalle artículo por artículo
        fireEvent.click(screen.getByText('Conteo bebidas'));
        expect(section.textContent).toContain('Harina PAN 1Kg');
        expect(section.textContent).toContain('Aceite 1L');
        expect(section.textContent).toContain('-2');
        expect(section.textContent).toContain('+2');
    });

    it('ajuste por diferencia (Delta): si hubo ventas después del conteo, aplica solo la diferencia y avisa al jefe', async () => {
        // Al momento del conteo el sistema decía 30 y el cajero contó 28 (faltante -2).
        const pendingRecord = createCountRecord({
            id: 'cnt-delta-1',
            title: 'Conteo con tienda abierta',
            status: COUNT_STATUS.PENDING_REVIEW,
            mode: 'blind',
            products: [SAMPLE_PRODUCTS[0]],
            countedMap: { 'p-1': 28 },
            user: { id: 'c1', nombre: 'María', rol: 'CAJERO' },
        });
        mockStorage.set(INVENTORY_COUNTS_KEY, [pendingRecord]);

        // Antes de que el jefe apruebe, se vendieron 3 unidades: existencia actual = 27.
        const liveProducts = [{ ...SAMPLE_PRODUCTS[0], stock: 27 }];
        const res = computeApprovalAdjustments(pendingRecord, new Map([['p-1', liveProducts[0]]]));
        expect(res.hasLiveDrift).toBe(true);
        expect(res.movedItemsCount).toBe(1);
        expect(res.adjustments[0]).toMatchObject({
            productId: 'p-1',
            expectedAtCount: 30,
            countedQty: 28,
            diffQty: -2,
            liveStock: 27,
            movedSinceCount: -3,
            finalStock: 25, // 27 + (-2) = 25, sin borrar las 3 ventas
        });

        render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={liveProducts}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' }}
                isBoss
                countMode="visible"
                onApplyApprovedCount={vi.fn(async () => {})}
            />,
        );

        await waitFor(() => expect(screen.getByTestId('count-tab-review').textContent).toContain('1'));
        fireEvent.click(screen.getByTestId('count-tab-review'));

        const driftBanner = await screen.findByTestId('count-live-drift-cnt-delta-1');
        expect(driftBanner.textContent).toContain('Hubo movimientos en 1 artículo(s)');
        const card = screen.getByTestId('count-review-card-cnt-delta-1');
        expect(card.textContent).toContain('25');
    });

    it('lista asignada en modo ciego mantiene oculto el stock aunque el empleado tenga conteo visible', async () => {
        const assignedRecord = createCountRecord({
            id: 'cnt-assigned-blind',
            title: 'Pasillo 1 ciego',
            status: COUNT_STATUS.ASSIGNED,
            mode: 'blind',
            products: [SAMPLE_PRODUCTS[0]],
            countedMap: {},
            user: { id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' },
            assignedBy: { id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' },
        });
        mockStorage.set(INVENTORY_COUNTS_KEY, [assignedRecord]);

        render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={SAMPLE_PRODUCTS}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'c1', nombre: 'María', rol: 'CAJERO' }}
                isBoss={false}
                countMode="visible"
                onApplyApprovedCount={vi.fn(async () => {})}
            />,
        );

        await waitFor(() => expect(screen.getByTestId('count-tab-assigned').textContent).toContain('1'));
        fireEvent.click(screen.getByTestId('count-tab-assigned'));
        fireEvent.click(await screen.findByTestId('count-start-assigned-cnt-assigned-blind'));

        expect(screen.getByTestId('inventory-count-mode-badge').textContent).toContain('Conteo ciego');
        expect(screen.getByTestId('count-tray-row-p-1').textContent).not.toContain('Sistema: 30');
        // En lista asignada el cajero ve vista enfocada sin catálogo completo ni botón de quitar artículo
        expect(screen.queryByTestId('count-search-input')).toBeNull();
        expect(screen.getByTestId('count-assigned-search-input')).toBeTruthy();
        expect(screen.queryByLabelText('Quitar Harina PAN 1Kg del conteo')).toBeNull();
        expect(screen.getByTestId('count-submit-review-btn').textContent).toContain('Enviar al jefe para revisión');
    });

    it('lista asignada reutilizable conserva la plantilla tras contar, marca "Enviada hoy" y permite renombrar', async () => {
        const assignedRecord = createCountRecord({
            id: 'cnt-reuse-1',
            title: 'Nevera bebidas',
            status: COUNT_STATUS.ASSIGNED,
            mode: 'blind',
            reusable: true,
            products: [SAMPLE_PRODUCTS[0]],
            countedMap: {},
            user: { id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' },
            assignedBy: { id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' },
        });
        mockStorage.set(INVENTORY_COUNTS_KEY, [assignedRecord]);

        const { unmount } = render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={SAMPLE_PRODUCTS}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'c1', nombre: 'María', rol: 'CAJERO' }}
                isBoss={false}
                countMode="blind"
                onApplyApprovedCount={vi.fn(async () => {})}
            />,
        );

        await waitFor(() => expect(screen.getByTestId('count-tab-assigned').textContent).toContain('1'));
        fireEvent.click(screen.getByTestId('count-tab-assigned'));
        expect(screen.getByTestId('count-assigned-status-cnt-reuse-1').textContent).toContain('Sin conteos aún');

        // Empezar a contar y enviar
        fireEvent.click(screen.getByTestId('count-start-assigned-cnt-reuse-1'));
        fireEvent.change(screen.getByTestId('count-input-p-1'), { target: { value: '29' } });
        await act(async () => {
            fireEvent.click(screen.getByTestId('count-submit-review-btn'));
        });

        // La lista asignada sigue existiendo y aparece marcada como Enviada hoy
        fireEvent.click(screen.getByTestId('count-tab-assigned'));
        await waitFor(() => {
            expect(screen.getByTestId('count-assigned-status-cnt-reuse-1').textContent).toContain('Enviada hoy');
            expect(screen.getByTestId('count-start-assigned-cnt-reuse-1').textContent).toContain('Contar de nuevo');
        });
        const stored = mockStorage.get(INVENTORY_COUNTS_KEY) || [];
        expect(stored.some((r) => r.id === 'cnt-reuse-1' && r.status === COUNT_STATUS.ASSIGNED && r.countRuns === 1)).toBe(true);
        expect(stored.some((r) => r.sourceListId === 'cnt-reuse-1' && r.status === COUNT_STATUS.PENDING_REVIEW)).toBe(true);
        unmount();

        // El jefe puede renombrar la lista reutilizable inline
        render(
            <InventoryCountModal
                isOpen
                onClose={vi.fn()}
                products={SAMPLE_PRODUCTS}
                categories={[{ id: 'alimentos', label: 'Alimentos' }]}
                currentUser={{ id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' }}
                isBoss
                countMode="visible"
                onApplyApprovedCount={vi.fn(async () => {})}
            />,
        );
        await waitFor(() => expect(screen.getByTestId('count-tab-assigned').textContent).toContain('1'));
        fireEvent.click(screen.getByTestId('count-tab-assigned'));
        fireEvent.click(screen.getByTestId('count-rename-btn-cnt-reuse-1'));
        fireEvent.change(screen.getByTestId('count-rename-input-cnt-reuse-1'), { target: { value: 'Conteo diario bebidas' } });
        await act(async () => {
            fireEvent.click(screen.getByTestId('count-rename-save-cnt-reuse-1'));
        });
        await waitFor(() => {
            expect(screen.getByTestId('count-assigned-card-cnt-reuse-1').textContent).toContain('Conteo diario bebidas');
        });
    });

    it('SupervisorControlPanel (PWA) permite filtrar solo diferencias, ver listas reutilizables y aprobar/rechazar desde el celular', async () => {
        const pendingWithZero = createCountRecord({
            id: 'cnt-pwa-review',
            title: 'Conteo nevera',
            status: COUNT_STATUS.PENDING_REVIEW,
            mode: 'blind',
            products: [SAMPLE_PRODUCTS[0], SAMPLE_PRODUCTS[1]],
            // p-1 tiene faltante (-2), p-2 cuadra exacto (12 === 12)
            countedMap: { 'p-1': 28, 'p-2': 12 },
            user: { id: 'c1', nombre: 'María', rol: 'CAJERO' },
        });
        const reusableList = {
            ...createCountRecord({
                id: 'cnt-list-1',
                title: 'Nevera diaria',
                status: COUNT_STATUS.ASSIGNED,
                mode: 'blind',
                reusable: true,
                products: [SAMPLE_PRODUCTS[0]],
                countedMap: {},
                user: { id: 'boss-1', nombre: 'Luigi', rol: 'DUENO' },
            }),
            lastCountedAt: new Date().toISOString(),
            lastCountedBy: { id: 'c1', nombre: 'María', role: 'CAJERO' },
            lastCountStatus: COUNT_STATUS.APPROVED,
        };
        const onReviewCount = vi.fn(async () => {});

        render(
            <SupervisorControlPanel
                data={{
                    devices: [],
                    discrepancies: [],
                    inventoryCounts: [pendingWithZero, reusableList],
                    recentCommands: [],
                }}
                canEdit
                onReviewCount={onReviewCount}
            />,
        );

        // Listas reutilizables se muestran aparte con estado "Contada hoy"
        expect(screen.getByTestId('supervisor-reusable-lists').textContent).toContain('Nevera diaria');
        expect(screen.getByTestId('supervisor-reusable-lists').textContent).toContain('Contada hoy');

        // Al abrir el conteo pendiente, por defecto muestra solo los artículos con diferencia
        fireEvent.click(screen.getByText('Conteo nevera'));
        const row = screen.getByTestId('supervisor-count-row-cnt-pwa-review');
        expect(row.textContent).toContain('Harina PAN 1Kg');
        expect(row.textContent).not.toContain('Aceite 1L');

        // Al tocar "Ver todos (2)" aparece también el que cuadró exacto
        fireEvent.click(screen.getByTestId('supervisor-count-toggle-diffs-cnt-pwa-review'));
        expect(row.textContent).toContain('Aceite 1L');

        // Aprobar directo desde la PWA
        await act(async () => {
            fireEvent.click(screen.getByTestId('supervisor-count-approve-cnt-pwa-review'));
        });
        expect(onReviewCount).toHaveBeenCalledWith({
            countId: 'cnt-pwa-review',
            decision: 'approve',
            reviewNote: '',
        });
    });
});
