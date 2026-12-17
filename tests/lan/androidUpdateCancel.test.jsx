import { beforeEach, test, expect, vi } from 'vitest';
import { createElement } from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import LanUpdateBanner from '../../src/lan/LanUpdateBanner';
const updater = vi.hoisted(() => ({
    getState: vi.fn(),
    installNow: vi.fn(),
    checkNow: vi.fn(),
}));
vi.mock('../../src/lan/lanConfig', () => ({ getElectronUpdaterApi: () => updater, LAN_MANUAL_UPDATE_EVENT: 'check' }));

beforeEach(() => {
    vi.resetAllMocks();
    updater.getState.mockResolvedValue({
        status: 'downloaded',
        platform: 'android',
        currentVersion: '2.3.55',
        availableVersion: '2.3.56',
    });
    updater.installNow.mockResolvedValue({ ok: true });
});

test('Android permite posponer y reintentar después de cancelar en el instalador', async () => {
    render(createElement(LanUpdateBanner));
    const button = await screen.findByTestId('lan-update-install-btn');
    await act(async () => {
        fireEvent.click(button);
    });
    expect(updater.installNow).toHaveBeenCalledOnce();
    fireEvent(window, new Event('focus'));
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('resume'));
    const later = screen.getByTestId('lan-update-later-btn');
    expect([button.disabled, later.disabled]).toEqual([false, false]);
    fireEvent.click(later);
    expect(screen.queryByTestId('lan-update-ready-modal')).toBeNull();
    fireEvent.click(screen.getByTestId('lan-update-pill-open-btn'));
    await act(async () => fireEvent.click(screen.getByTestId('lan-update-install-btn')));
    expect(updater.installNow).toHaveBeenCalledTimes(2);
});

test('Windows mantiene el aviso bloqueado cuando se aceptó el reinicio', async () => {
    const state = await updater.getState();
    updater.getState.mockResolvedValue({ ...state, platform: 'win32' });
    render(createElement(LanUpdateBanner));
    const button = await screen.findByTestId('lan-update-install-btn');
    await act(async () => fireEvent.click(button));
    expect(button.disabled).toBe(true);
    expect(screen.getByTestId('lan-update-later-btn').disabled).toBe(true);
});

test('un archivo eliminado permite descargar otra copia', async () => {
    const state = await updater.getState();
    updater.getState.mockResolvedValue({ ...state, needsDownload: true, error: 'Descárgalo de nuevo.' });
    render(createElement(LanUpdateBanner));
    expect((await screen.findByRole('alert')).textContent).toBe('Descárgalo de nuevo.');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Descargar de nuevo' })));
    expect(updater.checkNow).toHaveBeenCalledOnce();
    expect(updater.installNow).not.toHaveBeenCalled();
});

test('Android bloquea un segundo toque mientras abre el instalador', async () => {
    let complete;
    updater.installNow.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    render(createElement(LanUpdateBanner));
    const button = await screen.findByTestId('lan-update-install-btn');
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(updater.installNow).toHaveBeenCalledOnce();
    await act(async () => complete({ ok: false, needsPermission: true }));
    expect(button.disabled).toBe(false);
});
