import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CajaCerradaOverlay from '../src/components/Sales/CajaCerradaOverlay';
import CategoryBar from '../src/components/Sales/CategoryBar';
import CartPanel from '../src/components/Sales/CartPanel';
import AperturaCajaModal from '../src/components/Dashboard/AperturaCajaModal';
import { bumpHot } from '../src/utils/hotProducts';

vi.mock('../src/components/SmartImage', () => ({
    default: ({ alt, fallbackIcon }) => fallbackIcon || createElement('span', null, alt),
}));

describe('Zona de Caja POS — Fases 1, 2 y 3', () => {
    let container;
    let root;

    beforeEach(() => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        localStorage.clear();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
    });

    const click = async (el) => act(async () => { el.click(); });

    describe('Fase 1 › CajaCerradaOverlay', () => {
        it('muestra contexto (cajero, tasa con BCV solo en bcv/euro) y corrige singular/plural', async () => {
            await act(async () => {
                root.render(createElement(CajaCerradaOverlay, {
                    cartCount: 1,
                    onOpenApertura: vi.fn(),
                    usuarioActivo: { nombre: 'Ana Pérez' },
                    effectiveRate: 1084,
                    rateMode: 'usdt',
                    lastShift: { timestamp: '2026-12-02T14:30:00.000Z' },
                }));
            });

            const ctx = container.querySelector('[data-testid="caja-cerrada-context"]');
            expect(ctx.textContent).toContain('Ana Pérez');
            expect(ctx.textContent).toContain('1.084,00 Bs');
            expect(ctx.textContent).not.toContain('BCV');
            expect(ctx.textContent).toContain('Último turno:');

            const note = container.querySelector('[data-testid="caja-cerrada-cart-note"]');
            expect(note.textContent).toContain('1 producto en espera');
        });
    });

    describe('Fase 1 y 2 › CategoryBar (Agotados + Más vendidos)', () => {
        const products = [
            { id: 'p-out', name: 'Harina Agotada', stock: 0, priceUsd: 1.5, category: 'viveres' },
            { id: 'p-in-1', name: 'Arroz Disponible', stock: 10, priceUsd: 1.2, category: 'viveres' },
            { id: 'p-in-2', name: 'Aceite Popular', stock: 5, priceUsd: 3.0, category: 'viveres' },
        ];

        it('empuja AGOTADO al final por defecto y permite ocultarlos con el toggle', async () => {
            await act(async () => {
                root.render(createElement(CategoryBar, {
                    selectedCategory: 'todos',
                    setSelectedCategory: vi.fn(),
                    filteredByCategory: products,
                    products,
                    addToCart: vi.fn(),
                    effectiveRate: 400,
                }));
            });

            const cardsBefore = Array.from(container.querySelectorAll('[role="button"]')).map(el => el.textContent);
            expect(cardsBefore[0]).toContain('Arroz Disponible');
            expect(cardsBefore[cardsBefore.length - 1]).toContain('Harina Agotada');

            const toggleBtn = container.querySelector('[data-testid="pos-toggle-out-of-stock"]');
            expect(toggleBtn).not.toBeNull();
            await click(toggleBtn);

            const cardsAfter = Array.from(container.querySelectorAll('[role="button"]')).map(el => el.textContent);
            expect(cardsAfter.some(t => t.includes('Harina Agotada'))).toBe(false);
            expect(cardsAfter.length).toBe(2);
        });

        it('muestra la pestaña Más vendidos cuando hay productos frecuentes', async () => {
            bumpHot('p-in-2');
            await act(async () => {
                root.render(createElement(CategoryBar, {
                    selectedCategory: 'todos',
                    setSelectedCategory: vi.fn(),
                    filteredByCategory: products,
                    products,
                    addToCart: vi.fn(),
                    effectiveRate: 400,
                }));
            });

            const hotTab = container.querySelector('[data-testid="pos-hot-tab"]');
            expect(hotTab).not.toBeNull();
            await click(hotTab);

            const cards = Array.from(container.querySelectorAll('[role="button"]')).map(el => el.textContent);
            expect(cards.length).toBe(1);
            expect(cards[0]).toContain('Aceite Popular');
        });
    });

    describe('Fase 2 y 3 › CartPanel (Último ticket y Cliente compacto 0px)', () => {
        const customers = [
            { id: 'c1', name: 'Carlos Gómez', phone: '0414-123', deuda: 4.5, favor: 0 },
            { id: 'c2', name: 'María López', phone: '0424-999', deuda: 0, favor: 2 },
        ];

        it('permite seleccionar y quitar cliente desde el popover del encabezado y abrir último ticket', async () => {
            const setSelectedCustomerId = vi.fn();
            const onOpenLastReceipt = vi.fn();

            await act(async () => {
                root.render(createElement(CartPanel, {
                    cart: [],
                    effectiveRate: 400,
                    cartSubtotalUsd: 0,
                    cartSubtotalBs: 0,
                    cartTotalUsd: 0,
                    cartTotalBs: 0,
                    cartTotalCop: 0,
                    cartItemCount: 0,
                    updateQty: vi.fn(),
                    removeFromCart: vi.fn(),
                    onCheckout: vi.fn(),
                    lastSale: { id: 'sale-1', totalUsd: 5 },
                    onOpenLastReceipt,
                    customers,
                    selectedCustomerId: '',
                    setSelectedCustomerId,
                }));
            });

            const lastBtn = container.querySelector('[data-testid="cart-last-receipt-btn"]');
            expect(lastBtn).not.toBeNull();
            await click(lastBtn);
            expect(onOpenLastReceipt).toHaveBeenCalledTimes(1);

            const customerBtn = container.querySelector('[data-testid="cart-customer-btn"]');
            expect(customerBtn).not.toBeNull();
            await click(customerBtn);

            const popover = container.querySelector('[data-testid="cart-customer-popover"]');
            expect(popover).not.toBeNull();
            const carlosBtn = Array.from(popover.querySelectorAll('button')).find(b => b.textContent.includes('Carlos Gómez'));
            await click(carlosBtn);
            expect(setSelectedCustomerId).toHaveBeenCalledWith('c1');
        });

        it('muestra chip compacto del cliente seleccionado y permite limpiarlo', async () => {
            const setSelectedCustomerId = vi.fn();

            await act(async () => {
                root.render(createElement(CartPanel, {
                    cart: [],
                    effectiveRate: 400,
                    cartSubtotalUsd: 0,
                    cartSubtotalBs: 0,
                    cartTotalUsd: 0,
                    cartTotalBs: 0,
                    cartTotalCop: 0,
                    cartItemCount: 0,
                    updateQty: vi.fn(),
                    removeFromCart: vi.fn(),
                    onCheckout: vi.fn(),
                    customers,
                    selectedCustomerId: 'c2',
                    setSelectedCustomerId,
                }));
            });

            const chip = container.querySelector('[data-testid="cart-customer-chip"]');
            expect(chip).not.toBeNull();
            expect(chip.textContent).toContain('María López');

            await click(container.querySelector('[data-testid="cart-customer-clear"]'));
            expect(setSelectedCustomerId).toHaveBeenCalledWith('');
        });

        it('permite crear un cliente nuevo al vuelo desde el popover y lo selecciona automáticamente', async () => {
            const setSelectedCustomerId = vi.fn();
            const onCreateCustomer = vi.fn().mockResolvedValue({ id: 'c-new', name: 'Pedro Pérez' });

            await act(async () => {
                root.render(createElement(CartPanel, {
                    cart: [],
                    effectiveRate: 400,
                    cartSubtotalUsd: 0,
                    cartSubtotalBs: 0,
                    cartTotalUsd: 0,
                    cartTotalBs: 0,
                    cartTotalCop: 0,
                    cartItemCount: 0,
                    updateQty: vi.fn(),
                    removeFromCart: vi.fn(),
                    onCheckout: vi.fn(),
                    customers: [],
                    selectedCustomerId: '',
                    setSelectedCustomerId,
                    onCreateCustomer,
                }));
            });

            await click(container.querySelector('[data-testid="cart-customer-btn"]'));
            const searchInput = container.querySelector('[data-testid="cart-customer-popover"] input');
            await act(async () => {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                setter.call(searchInput, 'Pedro Pérez');
                searchInput.dispatchEvent(new Event('input', { bubbles: true }));
            });

            const createOpenBtn = container.querySelector('[data-testid="cart-customer-create-open"]');
            expect(createOpenBtn.textContent).toContain('Pedro Pérez');
            await click(createOpenBtn);

            const nameInput = container.querySelector('[data-testid="cart-customer-new-name"]');
            expect(nameInput.value).toBe('Pedro Pérez');

            const phoneInput = container.querySelector('[data-testid="cart-customer-new-phone"]');
            await act(async () => {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                setter.call(phoneInput, '0414-5550000');
                phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
            });

            await click(container.querySelector('[data-testid="cart-customer-create-submit"]'));
            expect(onCreateCustomer).toHaveBeenCalledWith('Pedro Pérez', '', '0414-5550000');
            expect(setSelectedCustomerId).toHaveBeenCalledWith('c-new');
        });
    });

    describe('Fase 3 › AperturaCajaModal (Repetir último fondo)', () => {
        it('rellena USD y Bs en 1 clic desde lastOpening', async () => {
            const onConfirm = vi.fn().mockResolvedValue(undefined);
            await act(async () => {
                root.render(createElement(AperturaCajaModal, {
                    isOpen: true,
                    onClose: vi.fn(),
                    onConfirm,
                    effectiveRate: 400,
                    lastOpening: { openingUsd: 15, openingBs: 2000 },
                }));
            });

            const repeatBtn = container.querySelector('[data-testid="apertura-repeat-last"]');
            expect(repeatBtn).not.toBeNull();
            await click(repeatBtn);

            const [usdInput, bsInput] = container.querySelectorAll('input[type="number"]');
            expect(usdInput.value).toBe('15');
            expect(bsInput.value).toBe('2000');
        });
    });
});
