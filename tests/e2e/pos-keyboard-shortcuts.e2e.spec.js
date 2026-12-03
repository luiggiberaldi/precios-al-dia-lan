import { test, expect } from '@playwright/test';
import {
    SEED_INDEXEDDB_SNIPPET,
    SEED_LOCALSTORAGE_SNIPPET,
    neutralizeExternalNetwork,
} from './helpers/seedBrowserState';

test.use({
    viewport: { width: 1366, height: 768 },
});

test.beforeEach(async ({ page }) => {
    await neutralizeExternalNetwork(page);
    await page.addInitScript(SEED_LOCALSTORAGE_SNIPPET);
    await page.addInitScript(() => localStorage.setItem('allow_cash_advance', 'true'));
    await page.addInitScript(SEED_INDEXEDDB_SNIPPET);
});

test('PC Caja: Opción A (sin Avance Efectivo redundante) y atajos ?, Esc, F3, F7, F8 y F2', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await page.getByTestId('header-vender').click();

    // Esperar que cargue el buscador de caja
    const searchInput = page.locator('input[placeholder*="Buscar producto"]');
    await expect(searchInput).toBeVisible({ timeout: 15_000 });

    // 1. Opción A: en desktop NO debe aparecer el chip "Avance Efectivo" junto a "Monto Libre",
    //    pero sí dentro del menú Acciones.
    await expect(page.getByRole('button', { name: 'Monto Libre' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Avance Efectivo', exact: true })).toBeHidden();

    const actionsBtn = page.getByTestId('pos-actions-menu-btn');
    await expect(actionsBtn).toBeVisible();
    await actionsBtn.click();
    await expect(page.getByTestId('pos-action-advance')).toBeVisible();
    await actionsBtn.click(); // cerrar menú

    // Quitar foco del buscador para probar atajos globales sin escribir
    await page.evaluate(() => document.activeElement?.blur?.());

    // 2. Tecla '?' abre KeyboardHelpModal con los 3 grupos y sin scroll en 1366×768
    await page.keyboard.press('?');
    const helpModal = page.getByTestId('keyboard-help-modal');
    await expect(helpModal).toBeVisible();
    await expect(helpModal).toContainText('Venta rápida');
    await expect(helpModal).toContainText('Cesta');
    await expect(helpModal).toContainText('Turno y ayuda');
    await expect(helpModal).toContainText('F3');
    await expect(helpModal).toContainText('F7');
    await expect(helpModal).toContainText('F10');

    // 3. Tecla Escape cierra KeyboardHelpModal
    await page.keyboard.press('Escape');
    await expect(helpModal).toBeHidden();

    // 4. Tecla F3 abre Monto Libre -> agregamos $5 a la cesta
    await page.keyboard.press('F3');
    const customAmountInput = page.locator('input[inputmode="decimal"]').first();
    await expect(customAmountInput).toBeVisible();
    await customAmountInput.fill('5');
    await page.getByRole('button', { name: /Agregar/i }).click();
    await expect(page.getByText('Cesta (1)')).toBeVisible();

    // Quitar foco de cualquier input
    await page.evaluate(() => document.activeElement?.blur?.());

    // 5. Tecla F7 estaciona la venta actual -> cesta vacía y aparece EN ESPERA (1)
    await page.keyboard.press('F7');
    await expect(page.getByText('Cesta (0)')).toBeVisible();
    await expect(page.getByRole('button', { name: /EN ESPERA \(1\)/i })).toBeVisible();

    // 6. Tecla F8 abre el modal de ventas en espera
    await page.keyboard.press('F8');
    await expect(page.getByText(/Ventas en Espera|En Espera/i).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // 7. Tecla F2 enfoca el buscador
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press('F2');
    await expect(searchInput).toBeFocused();
});
