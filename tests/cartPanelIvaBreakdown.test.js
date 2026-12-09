// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CartPanel from '../src/components/Sales/CartPanel';
import { setCartCompactMode } from '../src/config/salesFeatures';

const cart = [{ id: 'p1', name: 'Prestobarba', priceUsd: 1, qty: 1, exactBs: 877.9 }];

function render(overrides = {}) {
    return renderToStaticMarkup(
        React.createElement(CartPanel, {
            cart,
            effectiveRate: 877.9,
            cartSubtotalUsd: 1,
            cartSubtotalBs: 877.9,
            cartBaseUsd: 1,
            cartIvaUsd: 0,
            cartTotalUsd: 1,
            cartTotalBs: 877.9,
            cartTotalCop: 0,
            cartItemCount: 1,
            discountData: null,
            copEnabled: false,
            tasaCop: 0,
            cartSelectedIndex: -1,
            ...overrides,
        })
    );
}

describe('CartPanel desglose IVA y victorias rápidas UX', () => {
    it('no muestra Base ni IVA cuando el IVA es 0', () => {
        const html = render();
        expect(html).not.toContain('Base (sin IVA)');
        expect(html).not.toContain('>IVA<');
    });

    it('oculta la fila Subtotal cuando no hay descuento ni diferencia con el total', () => {
        const html = render();
        expect(html).not.toContain('>Subtotal<');
    });

    it('muestra la fila Subtotal cuando hay descuento activo', () => {
        const html = render({
            cartSubtotalUsd: 10,
            cartTotalUsd: 9,
            discountData: { active: true, type: 'percentage', value: 10, amountUsd: 1 },
        });
        expect(html).toContain('>Subtotal<');
    });

    it('muestra Base e IVA cuando hay IVA', () => {
        const html = render({ cartBaseUsd: 1, cartIvaUsd: 0.16, cartTotalUsd: 1.16 });
        expect(html).toContain('Base (sin IVA)');
        expect(html).toContain('$1.00');
        expect(html).toContain('>IVA<');
        expect(html).toContain('$0.16');
    });

    it('multiplica COP por cantidad en modo compacto cuando qty > 1', () => {
        setCartCompactMode('always');
        try {
            const html = render({
                cart: [{ id: 'p2', name: 'Harina', priceUsd: 2, qty: 3, priceCop: 8000 }],
                cartSubtotalUsd: 6,
                cartTotalUsd: 6,
                copEnabled: true,
                tasaCop: 4000,
            });
            expect(html).toContain('24.000 COP');
            expect(html).not.toContain('8.000 COP');
        } finally {
            setCartCompactMode('auto');
        }
    });

    it('incluye conmutador rápido Compacta ↔ Amplia en la cabecera', () => {
        const html = render();
        expect(html).toContain('data-testid="cart-density-toggle"');
    });

    it('en cesta amplia solo muestra franja de Subtotal de línea cuando qty > 1', () => {
        setCartCompactMode('never');
        try {
            const htmlQty1 = render({
                cart: [{ id: 'p1', name: 'Harina', priceUsd: 2, qty: 1 }],
                cartSubtotalUsd: 2,
                cartTotalUsd: 2,
            });
            expect(htmlQty1).toContain('data-testid="cart-row-wide"');
            expect(htmlQty1).not.toContain('>Subtotal<');

            const htmlQty2 = render({
                cart: [{ id: 'p1', name: 'Harina', priceUsd: 2, qty: 2 }],
                cartSubtotalUsd: 4,
                cartTotalUsd: 4,
            });
            expect(htmlQty2).toContain('>Subtotal<');
        } finally {
            setCartCompactMode('auto');
        }
    });

    it('muestra el motivo cuando COBRAR está deshabilitado y expone selector de cliente móvil', () => {
        const html = render({
            checkoutDisabled: true,
            checkoutDisabledReason: 'Sin conexión con Caja Principal',
            setSelectedCustomerId: () => {},
            customers: [],
        });
        expect(html).toContain('Sin conexión con Caja Principal');
        expect(html).toContain('data-testid="cart-mobile-customer-btn"');
    });
});
