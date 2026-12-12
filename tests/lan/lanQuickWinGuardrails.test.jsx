// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NubeSyncBadge } from '../../src/nube/NubeGate';
import {
    getPendingSharedSyncCount,
    setSharedCashShiftBridge,
} from '../../src/nube/sharedCashShiftBridge';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots = [];
afterEach(() => {
    while (roots.length) {
        const { root, host } = roots.pop();
        act(() => { root.unmount(); });
        host.remove();
    }
    setSharedCashShiftBridge(null);
    vi.useRealTimers();
});

function mount(element) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => { root.render(element); });
    roots.push({ root, host });
    return { root, host };
}

describe('Guardarraíles multicaja (victorias rápidas)', () => {
    it('sharedCashShiftBridge.getPendingSharedSyncCount devuelve 0 sin puente y consulta el conteo con puente', async () => {
        expect(await getPendingSharedSyncCount()).toBe(0);
        setSharedCashShiftBridge({ getPendingCount: async () => 3 });
        expect(await getPendingSharedSyncCount()).toBe(3);
    });

    it('NubeSyncBadge usa español de mostrador en modo LAN y confirma al reconectar', () => {
        vi.useFakeTimers();
        const { root, host } = mount(
            <NubeSyncBadge sync={{ salesPending: 2, pending: 0, voidsPending: 0 }} lanMode offlineMode={false} />,
        );
        const badge = host.querySelector('[data-testid="nube-sync-badge"]');
        expect(badge?.textContent).toContain('Sin conexión con la Caja Principal');
        expect(badge?.textContent).toContain('2 venta(s) guardadas aquí');
        expect(badge?.textContent).not.toContain('Sin internet');

        // Al vaciarse la cola muestra aviso verde de reconexión durante 4 s
        act(() => {
            root.render(<NubeSyncBadge sync={{ salesPending: 0, pending: 0, voidsPending: 0 }} lanMode offlineMode={false} />);
        });
        const recovered = host.querySelector('[data-testid="nube-sync-recovered"]');
        expect(recovered?.textContent).toContain('¡Conectado con la Caja Principal! Todo al día');

        act(() => { vi.advanceTimersByTime(4100); });
        expect(host.querySelector('[data-testid="nube-sync-recovered"]')).toBeNull();
    });

    it('NubeSyncBadge NO muestra aviso de reconexión en Caja Principal ni en guardados normales de inventario', () => {
        vi.useFakeTimers();
        // 1. En Caja Principal (isMasterDevice=true) nunca se dice a sí misma "Conectado con la Caja Principal"
        const master = mount(
            <NubeSyncBadge sync={{ salesPending: 1, pending: 1 }} lanMode isMasterDevice offlineMode={false} />,
        );
        act(() => {
            master.root.render(<NubeSyncBadge sync={{ salesPending: 0, pending: 0 }} lanMode isMasterDevice offlineMode={false} />);
        });
        expect(master.host.querySelector('[data-testid="nube-sync-recovered"]')).toBeNull();

        // 2. En Caja Secundaria, un guardado normal de producto/stock (pending/stockPending sin corte ni error) no dispara el banner verde
        const client = mount(
            <NubeSyncBadge sync={{ pending: 1, stockPending: 1, salesPending: 0, voidsPending: 0 }} lanMode isMasterDevice={false} offlineMode={false} />,
        );
        act(() => {
            client.root.render(<NubeSyncBadge sync={{ pending: 0, stockPending: 0, salesPending: 0, voidsPending: 0 }} lanMode isMasterDevice={false} offlineMode={false} />);
        });
        expect(client.host.querySelector('[data-testid="nube-sync-recovered"]')).toBeNull();
    });

    it('NubeSyncBadge abre detalle de ventas con problema y permite reintentar explícitamente', () => {
        const retryRejectedSales = vi.fn();
        const { host } = mount(
            <NubeSyncBadge
                lanMode
                sync={{
                    salesRejected: 1,
                    salesRejectedError: 'Falta stock en Caja Principal',
                    salesRejectedList: [{ id: 'sale-1', totalUsd: 12.5, error: 'Falta stock en Caja Principal' }],
                    retryRejectedSales,
                }}
            />,
        );
        const trigger = host.querySelector('[data-testid="nube-sales-rejected"]');
        expect(trigger?.textContent).toContain('1 venta(s) con problema');

        // Primer toque abre el detalle en vez de reintentar a ciegas
        act(() => { trigger.click(); });
        expect(retryRejectedSales).not.toHaveBeenCalled();
        const popover = host.querySelector('[data-testid="nube-sales-rejected-popover"]');
        expect(popover?.textContent).toContain('$12.50');
        expect(popover?.textContent).toContain('Falta stock en Caja Principal');

        // Tocar "Reintentar ahora" sí ejecuta el reintento y cierra el detalle
        const retryBtn = host.querySelector('[data-testid="nube-sales-rejected-retry"]');
        act(() => { retryBtn.click(); });
        expect(retryRejectedSales).toHaveBeenCalledTimes(1);
        expect(host.querySelector('[data-testid="nube-sales-rejected-popover"]')).toBeNull();
    });
});
