/**
 * responsividad-apk.e2e.spec.js — Probador automático de responsividad real
 * para Android APK (360×800) y Monitor de Caja (1366×768).
 *
 * Detecta matemáticamente:
 *  1. Desborde horizontal del documento (scrollWidth > innerWidth).
 *  2. Botones recortados por un contenedor padre con overflow-hidden (ej. papelera cortada).
 *  3. Botones que se salen del borde derecho/izquierdo de la pantalla.
 *  4. En modales (Editar Producto), que el CTA principal quede visible dentro del viewport.
 *  5. Auto-Foto: respaldo directo cuando el proxy LAN falla en Android WebView.
 *
 * Guarda capturas en `test-results/responsive/` para revisión visual rápida.
 * Ejecutar: bun run test:responsive
 */
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
    SEED_INDEXEDDB_SNIPPET,
    SEED_LOCALSTORAGE_SNIPPET,
    neutralizeExternalNetwork,
} from './helpers/seedBrowserState';

const SHOTS_DIR = path.join(process.cwd(), 'test-results', 'responsive');

const VIEWPORTS = [
    { name: 'android-360x800', width: 360, height: 800, isMobile: true, hasTouch: true },
    { name: 'caja-1366x768', width: 1366, height: 768, isMobile: false, hasTouch: false },
];

const TABS = ['Inicio', 'Vender', 'Inventario', 'Gestión', 'Reportes', 'Ajustes'];

async function auditLayout(page, screenLabel) {
    const report = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const docOverflow = document.documentElement.scrollWidth - vw;

        const clippedButtons = [];
        const offscreenButtons = [];

        const buttons = Array.from(document.querySelectorAll('button'));
        for (const btn of buttons) {
            const style = window.getComputedStyle(btn);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
            const rect = btn.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2) continue;
            // Solo evaluar botones que están dentro del área vertical visible actual
            if (rect.bottom < 0 || rect.top > vh) continue;

            // Ignorar botones dentro de carriles horizontales scrolleables (ej. categorías)
            let inHorizScroll = false;
            let clippedBy = null;
            let parent = btn.parentElement;
            while (parent && parent !== document.body) {
                const ps = window.getComputedStyle(parent);
                const ox = ps.overflowX;
                if (ox === 'auto' || ox === 'scroll') {
                    inHorizScroll = true;
                    break;
                }
                if (ox === 'hidden' || ox === 'clip') {
                    const pr = parent.getBoundingClientRect();
                    if (pr.width > 0 && (rect.right > pr.right + 4 || rect.left < pr.left - 4)) {
                        clippedBy = {
                            label: (btn.getAttribute('aria-label') || btn.innerText || btn.title || 'botón').trim().slice(0, 40),
                            btnRight: Math.round(rect.right),
                            parentRight: Math.round(pr.right),
                            overflowPx: Math.round(Math.max(rect.right - pr.right, pr.left - rect.left)),
                        };
                        break;
                    }
                }
                // Un ancestro fixed escapa del overflow-hidden del fondo de la página
                if (ps.position === 'fixed') break;
                parent = parent.parentElement;
            }

            if (inHorizScroll) continue;
            if (clippedBy) clippedButtons.push(clippedBy);

            if (rect.right > vw + 4 || rect.left < -4) {
                offscreenButtons.push({
                    label: (btn.getAttribute('aria-label') || btn.innerText || btn.title || 'botón').trim().slice(0, 40),
                    left: Math.round(rect.left),
                    right: Math.round(rect.right),
                    vw,
                });
            }
        }

        return { vw, vh, docOverflow, clippedButtons, offscreenButtons };
    });

    expect(
        report.docOverflow,
        `[${screenLabel}] Desborde horizontal de documento (+${report.docOverflow}px en ${report.vw}px)`,
    ).toBeLessThanOrEqual(2);

    expect(
        report.clippedButtons,
        `[${screenLabel}] Botones recortados por overflow-hidden: ${JSON.stringify(report.clippedButtons)}`,
    ).toEqual([]);

    expect(
        report.offscreenButtons,
        `[${screenLabel}] Botones fuera del borde horizontal: ${JSON.stringify(report.offscreenButtons)}`,
    ).toEqual([]);

    return report;
}

test.beforeAll(() => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
});

for (const vp of VIEWPORTS) {
    test.describe(`Responsividad ${vp.name}`, () => {
        test.use({
            viewport: { width: vp.width, height: vp.height },
            isMobile: vp.isMobile,
            hasTouch: vp.hasTouch,
        });

        test.beforeEach(async ({ page }) => {
            await neutralizeExternalNetwork(page);
            await page.addInitScript(SEED_LOCALSTORAGE_SNIPPET);
            await page.addInitScript(SEED_INDEXEDDB_SNIPPET);
        });

        test(`todas las pestañas principales + Editar Producto sin recortes ni desbordes (${vp.name})`, async ({ page }) => {
            test.setTimeout(120_000);
            await page.goto('/');
            await page.waitForTimeout(700);

            for (const tab of TABS) {
                const navBtn = page.getByRole('button', { name: tab }).first();
                if (await navBtn.isVisible().catch(() => false)) {
                    await navBtn.click();
                    await page.waitForTimeout(450);
                    await auditLayout(page, `${vp.name}/${tab}`);
                    await page.screenshot({
                        path: path.join(SHOTS_DIR, `${vp.name}-${tab.toLowerCase()}.png`),
                    });
                }
            }

            // Abrir modal Editar Producto desde Inventario y comprobar pie fijo
            await page.getByRole('button', { name: 'Inventario' }).first().click();
            await page.waitForTimeout(450);

            const editBtn = page.locator('button[aria-label^="Editar "]').first();
            await expect(editBtn).toBeVisible({ timeout: 10_000 });
            await editBtn.click();
            await expect(page.getByText('Editar Producto')).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(350);

            await auditLayout(page, `${vp.name}/Modal-Editar-Producto`);

            const cta = page.getByRole('button', { name: /Actualizar Producto/i }).first();
            await expect(cta).toBeVisible();
            const ctaBox = await cta.boundingBox();
            expect(ctaBox, `[${vp.name}] CTA Actualizar Producto debe tener dimensiones`).not.toBeNull();
            expect(
                ctaBox.y + ctaBox.height,
                `[${vp.name}] CTA Actualizar Producto cortado fuera del viewport (${vp.height}px)`,
            ).toBeLessThanOrEqual(vp.height + 2);

            await page.screenshot({
                path: path.join(SHOTS_DIR, `${vp.name}-modal-editar-producto.png`),
            });
        });
    });
}

test.describe('Auto-Foto en Android APK (360×800)', () => {
    test.use({
        viewport: { width: 360, height: 800 },
        isMobile: true,
        hasTouch: true,
    });

    test('si /api/image-proxy falla en Android, las miniaturas WEB caen al enlace directo sin romperse', async ({ page }) => {
        test.setTimeout(90_000);
        await neutralizeExternalNetwork(page);
        await page.addInitScript(SEED_LOCALSTORAGE_SNIPPET);
        await page.addInitScript(SEED_INDEXEDDB_SNIPPET);

        // 1×1 PNG transparente válido para simular respuesta directa HTTPS
        const tinyPng = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            'base64',
        );

        await page.route('**/api/search-image**', (route) => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                success: true,
                matches: [
                    {
                        title: 'Aceite Coposa 1L Test',
                        dataUri: 'https://cdn.ejemplo-tienda.test/aceite-coposa.png',
                        source: 'cloud',
                        provider: 'Web',
                    },
                ],
            }),
        }));

        // Simular fallo del proxy LAN (502)
        await page.route('**/api/image-proxy**', (route) => route.fulfill({
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Proxy bloqueado' }),
        }));

        // Simular carga directa exitosa desde HTTPS
        await page.route('https://cdn.ejemplo-tienda.test/**', (route) => route.fulfill({
            status: 200,
            contentType: 'image/png',
            body: tinyPng,
        }));

        await page.goto('/');
        await page.getByRole('button', { name: 'Inventario' }).first().click();
        await page.waitForTimeout(400);

        await page.locator('button[aria-label^="Editar "]').first().click();
        await expect(page.getByText('Editar Producto')).toBeVisible({ timeout: 10_000 });

        await page.getByRole('button', { name: /Auto-Foto/i }).first().click();
        const gallery = page.getByTestId('auto-photo-gallery');
        await expect(gallery).toBeVisible({ timeout: 10_000 });

        // La miniatura debe caer a la URL directa y cargar con naturalWidth > 0
        const img = gallery.locator('img[alt="Aceite Coposa 1L Test"]');
        await expect(img).toBeVisible({ timeout: 10_000 });
        await expect.poll(async () => img.evaluate((el) => ({
            src: el.getAttribute('src'),
            complete: el.complete,
            naturalWidth: el.naturalWidth,
        }))).toEqual({
            src: 'https://cdn.ejemplo-tienda.test/aceite-coposa.png',
            complete: true,
            naturalWidth: 1,
        });

        await page.screenshot({
            path: path.join(SHOTS_DIR, 'android-360x800-auto-foto-ok.png'),
        });
    });
});
