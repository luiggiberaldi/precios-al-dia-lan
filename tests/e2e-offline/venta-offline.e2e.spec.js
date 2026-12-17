import { test, expect } from '@playwright/test';
import { seedAudit, startApp, navTab, goTo, readIdb } from '../e2e/helpers/auditHarness.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('venta sin internet sigue registrada una sola vez al reabrir la aplicación', async ({ page, context }) => {
    await seedAudit(page, { reseedOnReload: false });
    await startApp(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect(navTab(page, 'inicio')).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(navTab(page, 'inicio')).toBeVisible();
    await goTo(page, 'ventas');
    const search = page.locator('input[placeholder="Buscar producto..."]:visible').first();
    for (const name of ['Cafe E2E', 'Harina E2E']) {
        await search.fill(name);
        await search.press('Enter');
        await expect(search).toHaveValue('');
    }
    await page.getByText('Ver Cesta', { exact: true }).click();
    await page.getByRole('button', { name: /COBRAR/ }).click();
    await page.locator('input[inputmode="decimal"][placeholder="0.00"]:visible').first().fill('3.00');
    await page.getByRole('button', { name: /CONFIRMAR VENTA/ }).click();
    await expect(page.getByText('Tasa BCV Aplicada')).toBeVisible();
    const ventas = async (tab) => (await readIdb(tab, 'bodega_sales_v1')).filter((s) => s.tipo === 'VENTA');
    await expect.poll(() => ventas(page)).toHaveLength(1);
    const [sale] = await ventas(page);
    expect(Number(sale.totalUsd)).toBe(3);
    expect(sale.items).toHaveLength(2);
    const nueva = await context.newPage();
    await page.close();
    await nueva.goto('/');
    await expect(navTab(nueva, 'inicio')).toBeVisible();
    expect(await ventas(nueva)).toEqual([sale]);
    const productos = await readIdb(nueva, 'bodega_products_v1');
    expect(productos.find((p) => p.id === 'p_cafe').stock).toBe(49);
    expect(productos.find((p) => p.id === 'p_harina').stock).toBe(29);
});
