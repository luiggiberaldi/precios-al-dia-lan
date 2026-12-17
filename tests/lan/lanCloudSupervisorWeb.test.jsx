// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    buildCloudSupervisorUrl,
    CLOUD_SUPERVISOR_LAST_CODE_KEY,
    isPublicCloudWebHost,
} from '../../src/lan/cloudSupervisorClient';
import LanSetupScreen from '../../src/lan/LanSetupScreen';
import LanPairingModal from '../../src/lan/LanPairingModal';

async function flush(ms = 40) {
    await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
    });
}

async function waitForSelector(rootEl, selector, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const found = rootEl.querySelector(selector);
        if (found) return found;
        await flush(40);
    }
    return rootEl.querySelector(selector);
}

async function setInputValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

describe('Web Supervisor público (Cloudflare Workers Static Assets)', () => {
    let container;
    let root;

    beforeEach(() => {
        localStorage.clear();
        delete window.electronAPI;
        window.history.replaceState(null, '', '/');
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        window.history.replaceState(null, '', '/');
        delete window.deferredInstallPrompt;
        vi.unstubAllEnvs();
    });

    it('isPublicCloudWebHost distingue dominios públicos HTTPS de hosts locales o LAN', () => {
        expect(isPublicCloudWebHost({ protocol: 'https:', hostname: 'preciosaldia-lan-supervisor.example.workers.dev' })).toBe(true);
        expect(isPublicCloudWebHost({ protocol: 'http:', hostname: 'localhost' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'http:', hostname: '192.168.1.50' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'https:', hostname: '192.168.1.50' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'https:', hostname: '10.0.0.5' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'https:', hostname: '172.16.0.10' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'https:', hostname: 'caja.local' })).toBe(false);
        expect(isPublicCloudWebHost({ protocol: 'file:', hostname: '' })).toBe(false);
    });

    it('buildCloudSupervisorUrl construye enlace con ?supervisor=cloud, &code= y &install=1', () => {
        expect(buildCloudSupervisorUrl('https://example.workers.dev/', 'sup-482910')).toBe(
            'https://example.workers.dev/?supervisor=cloud&code=SUP-482910',
        );
        expect(buildCloudSupervisorUrl('https://example.workers.dev/', 'sup-482910', { install: true })).toBe(
            'https://example.workers.dev/?supervisor=cloud&code=SUP-482910&install=1',
        );
        expect(buildCloudSupervisorUrl('https://example.workers.dev', '', { install: true })).toBe(
            'https://example.workers.dev/?supervisor=cloud&install=1',
        );
        expect(buildCloudSupervisorUrl('https://example.workers.dev')).toBe(
            'https://example.workers.dev/?supervisor=cloud',
        );
        expect(buildCloudSupervisorUrl('')).toBe('');
    });

    it('LanSetupScreen abre directo en login de Supervisor, persiste ?code= y permite instalar PWA en 1 toque', async () => {
        const promptMock = vi.fn().mockResolvedValue(undefined);
        window.deferredInstallPrompt = {
            prompt: promptMock,
            userChoice: Promise.resolve({ outcome: 'accepted' }),
        };
        window.history.replaceState(null, '', '/?supervisor=cloud&code=sup-482910&install=1');

        await act(async () => {
            root.render(<LanSetupScreen onConfigured={() => {}} onCloudSupervisorLogin={() => {}} />);
        });
        await flush();

        const form = container.querySelector('[data-testid="lan-cloud-login-form"]');
        const codeInput = container.querySelector('[data-testid="lan-cloud-code-input"]');
        const installBanner = container.querySelector('[data-testid="lan-cloud-install-banner"]');
        const installBtn = container.querySelector('[data-testid="lan-cloud-install-btn"]');
        expect(form).not.toBeNull();
        expect(codeInput?.value).toBe('SUP-482910');
        expect(localStorage.getItem(CLOUD_SUPERVISOR_LAST_CODE_KEY)).toBe('SUP-482910');
        expect(installBanner).not.toBeNull();

        await act(async () => {
            installBtn.click();
        });
        await flush();
        expect(promptMock).toHaveBeenCalledTimes(1);

        // Simula abrir la PWA recién instalada en '/' sin ?code= en la URL
        act(() => root.unmount());
        root = createRoot(container);
        window.history.replaceState(null, '', '/?supervisor=cloud');

        await act(async () => {
            root.render(<LanSetupScreen onConfigured={() => {}} onCloudSupervisorLogin={() => {}} />);
        });
        await flush();

        expect(container.querySelector('[data-testid="lan-cloud-code-input"]')?.value).toBe('SUP-482910');
    });

    it('LanPairingModal muestra QR de instalar PWA en Conectar y QR + URL en Internet cuando el puente está activo', async () => {
        vi.stubEnv('VITE_LAN_SUPERVISOR_WEB_URL', 'https://preciosaldia-lan-supervisor.example.workers.dev');

        const fakeClient = {
            lan: {
                generatePairingCode: vi.fn().mockResolvedValue({
                    code: '123456',
                    primaryUrl: 'http://192.168.1.50:47800',
                    urls: ['http://192.168.1.50:47800'],
                }),
                getBridgeStatus: vi.fn().mockResolvedValue({
                    enabled: true,
                    cloudUrl: 'https://cloud.supabase.co',
                    supervisorCode: 'SUP-482910',
                    lastSyncAt: '2026-12-02T13:00:00.000Z',
                    lastError: null,
                }),
            },
        };

        await act(async () => {
            root.render(<LanPairingModal client={fakeClient} accountId="acc-1" onClose={() => {}} />);
        });

        const pwaCard = await waitForSelector(container, '[data-testid="lan-connect-pwa-card"]');
        const pwaQr = await waitForSelector(container, '[data-testid="lan-connect-pwa-qr"]');
        expect(pwaCard?.textContent).toContain('Instalar Supervisor en tu celular');
        expect(pwaCard?.textContent).toContain('SUP-482910');
        expect(pwaQr?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);

        const internetTab = await waitForSelector(container, '[role="tab"]:nth-child(2)');
        expect(internetTab).not.toBeNull();
        await act(async () => {
            internetTab.click();
        });

        const urlEl = await waitForSelector(container, '[data-testid="lan-bridge-url"]');
        const qrEl = await waitForSelector(container, '[data-testid="lan-bridge-qr"]');
        expect(urlEl?.textContent).toBe(
            'https://preciosaldia-lan-supervisor.example.workers.dev/?supervisor=cloud&code=SUP-482910&install=1',
        );
        expect(qrEl?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    });

    it('LanPairingModal en Conectar lleva a pestaña Internet con 1 clic si el puente aún está apagado', async () => {
        vi.stubEnv('VITE_LAN_SUPERVISOR_WEB_URL', 'https://preciosaldia-lan-supervisor.example.workers.dev');

        const fakeClient = {
            lan: {
                generatePairingCode: vi.fn().mockResolvedValue({
                    code: '123456',
                    primaryUrl: 'http://192.168.1.50:47800',
                    urls: ['http://192.168.1.50:47800'],
                }),
                getBridgeStatus: vi.fn().mockResolvedValue({
                    enabled: false,
                    cloudUrl: 'https://cloud.supabase.co',
                    supervisorCode: '',
                }),
            },
        };

        await act(async () => {
            root.render(<LanPairingModal client={fakeClient} accountId="acc-1" onClose={() => {}} />);
        });

        const gotoInternetBtn = await waitForSelector(container, '[data-testid="lan-goto-internet-tab"]');
        expect(gotoInternetBtn).not.toBeNull();
        await act(async () => {
            gotoInternetBtn.click();
        });

        const bridgeTab = await waitForSelector(container, '[data-testid="lan-bridge-tab"]');
        expect(bridgeTab).not.toBeNull();
    });

    it('LanSetupScreen limita el PIN de Supervisor por internet a exactamente 6 dígitos numéricos', async () => {
        vi.stubEnv('VITE_LAN_CLOUD_URL', 'https://cloud.supabase.co');
        vi.stubEnv('VITE_LAN_CLOUD_KEY', 'anon-key-123');
        window.history.replaceState(null, '', '/?supervisor=cloud&code=SUP-482910');

        await act(async () => {
            root.render(<LanSetupScreen onConfigured={() => {}} onCloudSupervisorLogin={() => {}} />);
        });
        await flush();

        const pinInput = container.querySelector('[data-testid="lan-cloud-pin-input"]');
        const submitBtn = container.querySelector('[data-testid="lan-cloud-login-submit"]');
        expect(pinInput?.getAttribute('maxlength')).toBe('6');
        expect(submitBtn?.disabled).toBe(true);

        await setInputValue(pinInput, '12a34');
        expect(pinInput?.value).toBe('1234');
        expect(submitBtn?.disabled).toBe(true);

        await setInputValue(pinInput, '123456789');
        expect(pinInput?.value).toBe('123456');
        expect(submitBtn?.disabled).toBe(false);
    });

    it('LanPairingModal limita el PIN del puente Internet a exactamente 6 dígitos numéricos', async () => {
        vi.stubEnv('VITE_LAN_CLOUD_URL', 'https://cloud.supabase.co');
        vi.stubEnv('VITE_LAN_CLOUD_KEY', 'anon-key-123');

        const fakeClient = {
            lan: {
                generatePairingCode: vi.fn().mockResolvedValue({
                    code: '123456',
                    primaryUrl: 'http://192.168.1.50:47800',
                    urls: ['http://192.168.1.50:47800'],
                }),
                getBridgeStatus: vi.fn().mockResolvedValue({
                    enabled: false,
                    cloudUrl: 'https://cloud.supabase.co',
                    supervisorCode: '',
                }),
            },
        };

        await act(async () => {
            root.render(<LanPairingModal client={fakeClient} accountId="acc-1" onClose={() => {}} />);
        });

        const internetTab = await waitForSelector(container, '[role="tab"]:nth-child(2)');
        await act(async () => {
            internetTab.click();
        });

        const pinInput = await waitForSelector(container, '[data-testid="lan-bridge-pin-input"]');
        const submitBtn = container.querySelector('[data-testid="lan-bridge-submit"]');
        expect(pinInput?.getAttribute('maxlength')).toBe('6');
        expect(submitBtn?.disabled).toBe(true);

        await setInputValue(pinInput, '98ab7');
        expect(pinInput?.value).toBe('987');
        expect(submitBtn?.disabled).toBe(true);

        await setInputValue(pinInput, '65432199');
        expect(pinInput?.value).toBe('654321');
        expect(submitBtn?.disabled).toBe(false);
    });
});
