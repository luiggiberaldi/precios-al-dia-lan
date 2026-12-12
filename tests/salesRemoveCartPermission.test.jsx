import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
    PERMISSIONS,
    ROLES,
    ROLE_PERMISSIONS,
    DEFAULT_ROLE_APPROVAL_PERMISSIONS,
    can,
    permissionMode,
    isApprovablePermission,
} from '../src/security/permissions';
import {
    RBAC_CONFIG_KEY,
    setRolePermissionMode,
    resetRolePermissions,
} from '../src/security/rbacConfig';
import CartPanel from '../src/components/Sales/CartPanel';

describe('Permiso editable: Eliminar artículos de la cesta (SALES_REMOVE_CART_ITEM)', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('viene activo de fábrica para CAJERO y ENCARGADO y soporta los 3 estados (SÍ / CARNET / NO)', () => {
        expect(isApprovablePermission(PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe(true);
        expect(can({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe(true);
        expect(permissionMode({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe('allow');
        expect(can({ id: 'e1', rol: 'ENCARGADO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe(true);
    });

    it('se mantiene activo por defecto en tiendas que ya tenían permisos personalizados de CAJERO, y respeta cuando el dueño lo cambia a CARNET o NO', () => {
        // Simula tienda existente que guardó una matriz de CAJERO antes de que existiera sales.remove_cart_item
        localStorage.setItem(RBAC_CONFIG_KEY, JSON.stringify({
            rolePermissions: {
                CAJERO: [PERMISSIONS.TAB_SALES, PERMISSIONS.SALES_CREATE],
            },
            roleApprovalPermissions: {
                CAJERO: [PERMISSIONS.SALES_VOID],
            },
            allowQuickAuth: true,
        }));

        expect(permissionMode({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe('allow');

        // Dueño lo cambia a CARNET
        setRolePermissionMode(
            ROLES.CAJERO,
            PERMISSIONS.SALES_REMOVE_CART_ITEM,
            'approval',
            ROLE_PERMISSIONS[ROLES.CAJERO],
            DEFAULT_ROLE_APPROVAL_PERMISSIONS[ROLES.CAJERO],
        );
        expect(permissionMode({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe('approval');

        // Dueño lo cambia a NO
        setRolePermissionMode(
            ROLES.CAJERO,
            PERMISSIONS.SALES_REMOVE_CART_ITEM,
            'deny',
            ROLE_PERMISSIONS[ROLES.CAJERO],
            DEFAULT_ROLE_APPROVAL_PERMISSIONS[ROLES.CAJERO],
        );
        expect(permissionMode({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe('deny');
        expect(can({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe(false);

        // Al restaurar valores de fábrica vuelve a SÍ
        resetRolePermissions();
        expect(permissionMode({ id: 'c1', rol: 'CAJERO' }, PERMISSIONS.SALES_REMOVE_CART_ITEM)).toBe('allow');
    });

    it('CartPanel oculta eliminar/vaciar y bloquea bajar de 1 a 0 cuando canRemoveItems=false', () => {
        const updateQty = vi.fn();
        const removeFromCart = vi.fn();
        const onClearCart = vi.fn();
        const cart = [{ id: 'p1', name: 'Harina PAN 1Kg', priceUsd: 1.5, qty: 1 }];

        render(
            <CartPanel
                cart={cart}
                effectiveRate={50}
                cartSubtotalUsd={1.5}
                cartSubtotalBs={75}
                cartBaseUsd={1.5}
                cartIvaUsd={0}
                cartTotalUsd={1.5}
                cartTotalBs={75}
                cartTotalCop={0}
                cartItemCount={1}
                discountData={{ hasDiscount: false, discountUsd: 0 }}
                updateQty={updateQty}
                removeFromCart={removeFromCart}
                canRemoveItems={false}
                removeRequiresAuth={false}
                onCheckout={vi.fn()}
                onClearCart={onClearCart}
                cartSelectedIndex={-1}
            />
        );

        expect(screen.queryByRole('button', { name: 'Eliminar del carrito' })).toBeNull();
        expect(screen.queryByText('Vaciar')).toBeNull();
        const minusBtn = screen.getByRole('button', { name: 'Quitar uno' });
        expect(minusBtn.disabled).toBe(true);
    });

    it('CartPanel muestra candado y no dispara banner Deshacer prematuro cuando requiere Carnet/PIN', () => {
        const removeFromCart = vi.fn(() => false);
        const onRestoreItem = vi.fn();
        const cart = [{ id: 'p1', name: 'Harina PAN 1Kg', priceUsd: 1.5, qty: 2 }];

        render(
            <CartPanel
                cart={cart}
                effectiveRate={50}
                cartSubtotalUsd={3}
                cartSubtotalBs={150}
                cartBaseUsd={3}
                cartIvaUsd={0}
                cartTotalUsd={3}
                cartTotalBs={150}
                cartTotalCop={0}
                cartItemCount={2}
                discountData={{ hasDiscount: false, discountUsd: 0 }}
                updateQty={vi.fn()}
                removeFromCart={removeFromCart}
                onRestoreItem={onRestoreItem}
                canRemoveItems={true}
                removeRequiresAuth={true}
                onCheckout={vi.fn()}
                onClearCart={vi.fn()}
                cartSelectedIndex={-1}
            />
        );

        const removeBtn = screen.getByRole('button', { name: 'Eliminar del carrito' });
        expect(removeBtn.getAttribute('title')).toContain('Carnet/PIN');
        fireEvent.click(removeBtn);
        expect(removeFromCart).toHaveBeenCalledWith('p1');
        expect(screen.queryByText(/Deshacer/i)).toBeNull();
    });
});
