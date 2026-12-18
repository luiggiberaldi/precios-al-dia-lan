/**
 * responsividad-supervisor.e2e.spec.js — Probador automático de responsividad
 * para la PWA de Supervisión (OwnerMonitorView) en Celular (360×800) y PC (1366×768).
 *
 * Recorre todas las pestañas de la barra de navegación del Supervisor + modal
 * Nuevo Producto, detecta desbordes horizontales, botones recortados por
 * overflow-hidden y botones fuera de pantalla, y guarda capturas en
 * `test-results/responsive-supervisor/`.
 *
 * Ejecutar: bun run test:responsive:supervisor
 */
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { neutralizeExternalNetwork } from './helpers/seedBrowserState.js';
import { installCajaSimulada } from './helpers/mockCajaSimulada.js';

const SHOTS_DIR = path.join(process.cwd(), 'test-results', 'responsive-supervisor');

const VIEWPORTS = [
    { name: 'supervisor-360x800', width: 360, height: 800, isMobile: true, hasTouch: true },
    { name: 'supervisor-1366x768', width: 1366, height: 768, isMobile: false, hasTouch: false },
];

async function bootSupervisor(page) {
    await neutralizeExternalNetwork(page);
    await page.route('**estacion-2026.vercel.app/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await installCajaSimulada(page, { applyAfterMs: 0 });
    await page.addInitScript(() => {
        localStorage.setItem('pda_pairing_mode', 'monitor');
        localStorage.setItem('pda_paired_device_id', 'e2e-primary-device');
        localStorage.setItem('business_name', 'Negocio E2E Sintético');
        localStorage.setItem('pda_terms_accepted', 'true');
        localStorage.setItem('pda_last_seen_version', '9999.0.0');
        localStorage.setItem('pda_onboarding_done', 'true');
        localStorage.setItem('sounds_enabled', 'false');
    });
    await page.goto('/');
    await expect(page.getByTestId('supervisor-panel')).toBeVisible({ timeout: 20_000 });
}

async function auditLayout(page, screenLabel) {
    const report = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const docOverflow = document.documentElement.scrollWidth - vw;
        const clippedButtons = [];
        const offscreenButtons = [];
        const tinyButtons = [];

        for (const btn of Array.from(document.querySelectorAll('button'))) {
            const style = window.getComputedStyle(btn);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
            const rect = btn.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2) continue;
            if (rect.bottom < 0 || rect.top > vh) continue;

            const label = (btn.getAttribute('aria-label') || btn.innerText || btn.title || 'botón').trim().replace(/\s+/g, ' ').slice(0, 40);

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
                            label,
                            btnRight: Math.round(rect.right),
                            parentRight: Math.round(pr.right),
                            overflowPx: Math.round(Math.max(rect.right - pr.right, pr.left - rect.left)),
                        };
                        break;
                    }
                }
                if (ps.position === 'fixed') break;
                parent = parent.parentElement;
            }

            if (inHorizScroll) continue;
            if (clippedBy) clippedButtons.push(clippedBy);

            if (rect.right > vw + 4 || rect.left < -4) {
                offscreenButtons.push({
                    label,
                    left: Math.round(rect.left),
                    right: Math.round(rect.right),
                    vw,
                });
            }

            if (vw <= 430 && rect.height < 34) {
                tinyButtons.push({ label, w: Math.round(rect.width), h: Math.round(rect.height) });
            }
        }

        return { vw, vh, docOverflow, clippedButtons, offscreenButtons, tinyButtons };
    });

    console.log(`[AUDIT ${screenLabel}] overflow=${report.docOverflow}px clipped=${report.clippedButtons.length} offscreen=${report.offscreenButtons.length} tiny(<34px)=${report.tinyButtons.length}`);
    if (report.clippedButtons.length) console.log(`  CLIPPED:`, JSON.stringify(report.clippedButtons));
    if (report.offscreenButtons.length) console.log(`  OFFSCREEN:`, JSON.stringify(report.offscreenButtons));
    if (report.tinyButtons.length) console.log(`  TINY:`, JSON.stringify(report.tinyButtons.slice(0, 8)));

    return report;
}

test.beforeAll(() => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
});

for (const vp of VIEWPORTS) {
    test.describe(`PWA Supervisor ${vp.name}`, () => {
        test.use({
            viewport: { width: vp.width, height: vp.height },
            isMobile: vp.isMobile,
            hasTouch: vp.hasTouch,
        });

        test(`auditar todas las pestañas + Nuevo Producto (${vp.name})`, async ({ page }) => {
            test.setTimeout(120_000);
            await bootSupervisor(page);
            await page.waitForTimeout(500);

            const tabsContainer = page.getByTestId('supervisor-tabs');
            await expect(tabsContainer).toBeVisible();
            const tabButtons = tabsContainer.locator('button');
            const tabCount = await tabButtons.count();

            const findings = [];

            for (let i = 0; i < tabCount; i++) {
                const btn = tabButtons.nth(i);
                const name = (await btn.innerText()).trim().replace(/\s+/g, '-') || `tab-${i}`;
                await btn.click();
                await page.waitForTimeout(450);
                const r = await auditLayout(page, `${vp.name}/${name}`);
                if (r.docOverflow > 2 || r.clippedButtons.length > 0 || r.offscreenButtons.length > 0 || r.tinyButtons.length > 0) {
                    findings.push({ screen: `${vp.name}/${name}`, ...r });
                }
                await page.screenshot({
                    path: path.join(SHOTS_DIR, `${vp.name}-${name.toLowerCase()}.png`),
                });
            }

            // Abrir modal Nuevo producto desde Inventario (si está habilitado en el snapshot actual)
            const invBtn = tabsContainer.getByRole('button', { name: /Inventario/i });
            if (await invBtn.isVisible().catch(() => false)) {
                await invBtn.click();
                await page.waitForTimeout(400);
                const newProdBtn = page.getByRole('button', { name: /Nuevo producto/i }).first();
                if (await newProdBtn.isVisible().catch(() => false) && await newProdBtn.isEnabled().catch(() => false)) {
                    await newProdBtn.click();
                    await page.waitForTimeout(400);
                    const r = await auditLayout(page, `${vp.name}/Modal-Nuevo-Producto`);
                    const cta = page.getByRole('button', { name: /Guardar en Caja/i }).first();
                    const ctaBox = await cta.boundingBox().catch(() => null);
                    const ctaCutOff = ctaBox ? (ctaBox.y + ctaBox.height > vp.height + 2) : true;
                    if (r.docOverflow > 2 || r.clippedButtons.length > 0 || r.offscreenButtons.length > 0 || ctaCutOff) {
                        findings.push({ screen: `${vp.name}/Modal-Nuevo-Producto`, ...r, ctaCutOff, ctaBottom: ctaBox ? Math.round(ctaBox.y + ctaBox.height) : null });
                    }
                    await page.screenshot({
                        path: path.join(SHOTS_DIR, `${vp.name}-modal-nuevo-producto.png`),
                    });
                }
            }

            expect(
                findings,
                `[${vp.name}] Hallazgos de responsividad en PWA Supervisor: ${JSON.stringify(findings, null, 2)}`,
            ).toEqual([]);
        });
    });
}
