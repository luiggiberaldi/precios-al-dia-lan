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
});
