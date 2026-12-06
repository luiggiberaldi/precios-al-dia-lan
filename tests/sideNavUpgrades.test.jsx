// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Home, ShoppingCart, Store } from 'lucide-react';

const mockCart = { cart: [] };
vi.mock('../src/context/CartContext', () => ({
    useCart: () => mockCart,
}));

vi.mock('../src/hooks/useFullscreen', () => ({
    useFullscreen: () => ({ supported: true, active: false, byF11: false, toggle: vi.fn() }),
}));

const { default: SideNav } = await import('../src/app/SideNav.jsx');

const TABS = [
    { id: 'inicio', label: 'Inicio', icon: Home },
    { id: 'ventas', label: 'Vender', icon: ShoppingCart },
    { id: 'catalogo', label: 'Inventario', icon: Store },
];

describe('SideNav · mejoras UX barra lateral', () => {
    beforeEach(() => {
        mockCart.cart = [];
    });

    afterEach(() => {
        cleanup();
    });

    it('en modo plegado muestra micro-etiquetas cortas bajo cada ícono (Inicio, Vender, Inventario)', () => {
        render(
            <SideNav
                tabs={TABS}
                activeTab="ventas"
                setActiveTab={vi.fn()}
                triggerHaptic={vi.fn()}
                collapsed={true}
                onToggle={vi.fn()}
                requireLogin={true}
                usuarioActivo={{ nombre: 'prueba', rol: 'CAJERO' }}
                logout={vi.fn()}
            />,
        );

        expect(screen.getByText('Inicio')).toBeTruthy();
        expect(screen.getByText('Vender')).toBeTruthy();
        expect(screen.getByText('Inventario')).toBeTruthy();
    });

    it('protege Cerrar sesión cuando hay productos en la cesta pidiendo confirmación', () => {
        mockCart.cart = [{ id: 'p1', name: 'Harina', qty: 1 }, { id: 'p2', name: 'Arroz', qty: 2 }];
        const logout = vi.fn();

        render(
            <SideNav
                tabs={TABS}
                activeTab="ventas"
                setActiveTab={vi.fn()}
                triggerHaptic={vi.fn()}
                collapsed={false}
                onToggle={vi.fn()}
                requireLogin={true}
                usuarioActivo={{ nombre: 'prueba', rol: 'CAJERO' }}
                logout={logout}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
        expect(logout).not.toHaveBeenCalled();
        expect(screen.getByText('Tienes productos en la cesta')).toBeTruthy();
        expect(screen.getByText(/Hay 2 productos sin cobrar/)).toBeTruthy();

        const botonesCerrar = screen.getAllByRole('button', { name: 'Cerrar sesión' });
        fireEvent.click(botonesCerrar[botonesCerrar.length - 1]);
        expect(logout).toHaveBeenCalledTimes(1);
    });

    it('cierra sesión directo sin modal cuando la cesta está vacía', () => {
        mockCart.cart = [];
        const logout = vi.fn();

        render(
            <SideNav
                tabs={TABS}
                activeTab="ventas"
                setActiveTab={vi.fn()}
                triggerHaptic={vi.fn()}
                collapsed={false}
                onToggle={vi.fn()}
                requireLogin={true}
                usuarioActivo={{ nombre: 'prueba', rol: 'CAJERO' }}
                logout={logout}
            />,
        );

        const botonesCerrar = screen.getAllByRole('button', { name: 'Cerrar sesión' });
        fireEvent.click(botonesCerrar[botonesCerrar.length - 1]);
        expect(logout).toHaveBeenCalledTimes(1);
    });

    it('muestra el indicador semáforo de conexión y reacciona al evento offline', () => {
        render(
            <SideNav
                tabs={TABS}
                activeTab="ventas"
                setActiveTab={vi.fn()}
                triggerHaptic={vi.fn()}
                collapsed={false}
                onToggle={vi.fn()}
                requireLogin={false}
                usuarioActivo={null}
                logout={vi.fn()}
            />,
        );

        expect(screen.getByTestId('sidenav-connection-status')).toBeTruthy();
        fireEvent(window, new Event('offline'));
        expect(screen.getByText('Sin internet')).toBeTruthy();
    });
});
