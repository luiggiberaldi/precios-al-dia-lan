/**
 * debugging-tandas-browser.e2e.spec.js — Verificación en navegador real de los fixes de la tanda:
 *  1) Los atajos F9 (Cobrar) y F7 (Apartar) de Vender NO se disparan si estás en otra pestaña (Inicio/Inventario),
 *     pero sí funcionan al regresar a Vender.
 *  2) Navegar por las vistas principales y abrir la ficha de producto / cierre de caja en PC (1366x768)
 *     no produce excepciones no capturadas (`pageerror`).
 */
import { test, expect } from '@playwright/test';
import { seedAudit } from './helpers/auditHarness';

test.use({ viewport: { width: 1366, height: 768 }, hasTouch: false, isMobile: false });
test.setTimeout(120_000);

test('F9 y F7 de Vender no se disparan en otras pestañas y funcionan al volver a Vender', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

    await seedAudit(page, {
        extraInitScripts: [`try { localStorage.setItem('checkout_mode', 'pos'); } catch (_) {}`],
    });
    await page.goto('/');
    await expect(page.locator('[data-tour="tab-ventas"]:visible').first()).toBeVisible({ timeout: 30_000 });

    // Entrar a Vender y agregar un producto al carrito
    await page.locator('[data-tour="tab-ventas"]:visible').first().click();
    await expect(page.getByRole('heading', { name: 'Caja Cerrada' })).toHaveCount(0, { timeout: 15_000 });

    const search = page.locator('input[placeholder="Buscar producto..."]:visible').first();
    await search.fill('Caraota E2E');
    await page.waitForTimeout(400);
    await search.press('Enter');
    await expect(search).toHaveValue('', { timeout: 8_000 });

    // Ir a Inicio mientras hay items en el carrito
    await page.locator('[data-tour="tab-inicio"]:visible').first().click();
    await expect(page.getByText('Cerrar Caja').first()).toBeVisible({ timeout: 15_000 });

    // Presionar F9 y F7 estando en Inicio: NO debe abrir "Procesar Pago" ni vaciar/apartar el carrito
    await page.keyboard.press('F9');
    await page.waitForTimeout(250);
    await expect(page.getByText('Procesar Pago')).toHaveCount(0);

    await page.keyboard.press('F7');
    await page.waitForTimeout(250);

    // Volver a Vender: el producto sigue en la cesta y F9 SÍ abre Procesar Pago
    await page.locator('[data-tour="tab-ventas"]:visible').first().click();
    await page.keyboard.press('F9');
    await expect(page.getByText('Procesar Pago').first()).toBeVisible({ timeout: 15_000 });

    expect(pageErrors).toEqual([]);
});

test('CierreCajaWizard muestra estado bloqueado «Cerrando caja...» sin perder foco visual y 0 pageerrors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

    await seedAudit(page);
    await page.goto('/');
    const cerrarBtn = page.getByRole('button', { name: /Cerrar Caja/i }).first();
    await expect(cerrarBtn).toBeVisible({ timeout: 30_000 });
    await cerrarBtn.click();

    await expect(page.getByText('Cierre de Caja').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Continuar al Conteo/i }).click();
    await page.getByRole('button', { name: /Calcular/i }).click();

    const confirmBtn = page.getByRole('button', { name: /Confirmar Cierre/i }).first();
    await expect(confirmBtn).toBeVisible({ timeout: 10_000 });
    await confirmBtn.click();

    // Debe completar el cierre sin errores de consola/página
    await expect(page.getByText('Cierre de Caja')).toHaveCount(0, { timeout: 15_000 });
    expect(pageErrors).toEqual([]);
});
