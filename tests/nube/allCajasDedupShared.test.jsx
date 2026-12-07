// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeCajasSales } from '../../src/nube/allCajasSales';
import { buildAllCajasSummary, mergeAllCajasRecords, salesOfDayAllCajas } from '../../src/nube/allCajasToday';
import DashboardPorCaja from '../../src/components/Dashboard/DashboardPorCaja';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots = [];
afterEach(() => {
    while (roots.length) {
        const { root, host } = roots.pop();
        act(() => { root.unmount(); });
        host.remove();
    }
});

describe('Cero duplicación en Reportes y Por Caja · Hoy (modo caja compartida)', () => {
    it('mergeAllCajasRecords no duplica ventas bajadas a localSales en modo caja compartida y conserva su caja original', () => {
        const labels = {
            'dev-c1': 'Caja 1',
            'dev-principal': 'Caja principal',
            'dev-c2': 'Caja 2',
        };
        const remoteSales = [
            { id: 'v1', tipo: 'VENTA', totalUsd: 100.28, timestamp: '2026-12-06T23:50:00.000Z', _deviceId: 'dev-principal', nube: { saleId: 'uuid-1', number: 'C1-00036' } },
            { id: 'v2', tipo: 'VENTA', totalUsd: 1.00, timestamp: '2026-12-06T21:21:00.000Z', _deviceId: 'dev-c2', nube: { saleId: 'uuid-2', number: 'C2-00013' } },
            { id: 'v3', tipo: 'VENTA', totalUsd: 1.00, timestamp: '2026-12-06T20:12:00.000Z', _deviceId: 'dev-c2', nube: { saleId: 'uuid-3', number: 'C2-00012' } },
        ];
        // En caja compartida, localSales en Caja 1 ya tiene copias de las ventas de Caja principal y Caja 2
        const localSales = [
            { id: 'v1', tipo: 'VENTA', totalUsd: 100.28, timestamp: '2026-12-06T23:50:00.000Z', _deviceId: 'dev-principal', nube: { saleId: 'uuid-1', number: 'C1-00036' } },
            { id: 'v2', tipo: 'VENTA', totalUsd: 1.00, timestamp: '2026-12-06T21:21:00.000Z', _deviceId: 'dev-c2', nube: { saleId: 'uuid-2', number: 'C2-00013' } },
            { id: 'v3', tipo: 'VENTA', totalUsd: 1.00, timestamp: '2026-12-06T20:12:00.000Z', _deviceId: 'dev-c2', nube: { saleId: 'uuid-3', number: 'C2-00012' } },
        ];

        const merged = mergeAllCajasRecords({
            remoteSales,
            localSales,
            localDeviceId: 'dev-c1',
            labels,
            sharedDrawerMode: true,
        });

        expect(merged).toHaveLength(3);
        expect(merged.map((s) => s._cajaName)).toEqual(['Caja principal', 'Caja 2', 'Caja 2']);

        const day = salesOfDayAllCajas({
            remoteSales,
            localSales,
            localDeviceId: 'dev-c1',
            labels,
            today: '2026-12-06',
            sharedDrawerMode: true,
        });
        expect(day).toHaveLength(3);
    });

    it('mergeCajasSales deduplica filas del servidor que comparten el mismo nube.saleId entre equipos', () => {
        const rows = [
            { id: 'v1@dev-principal', updated_by_device: 'dev-principal', data: { id: 'v1', totalUsd: 100.28, timestamp: '2026-12-06T23:50:00.000Z', nube: { saleId: 'uuid-1' } } },
            { id: 'v1', updated_by_device: 'dev-c1', data: { id: 'v1', totalUsd: 100.28, timestamp: '2026-12-06T23:50:00.000Z', nube: { saleId: 'uuid-1' } } },
        ];
        const merged = mergeCajasSales(rows, { 'dev-principal': 'A', 'dev-c1': 'B' });
        expect(merged).toHaveLength(1);
        expect(merged[0]._deviceId).toBe('dev-principal');
    });

    it('DashboardPorCaja en modo gaveta compartida muestra el efectivo esperado UNA sola vez arriba y no repetido en cada caja', () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const cajas = [
            { key: 'local', name: 'Caja 1', isLocal: true, salesCount: 0, totalUsd: 0, totalBs: 0, expectedUsd: 233, expectedBs: 14963 },
            { key: 'dev-2', name: 'Caja 2', isLocal: false, salesCount: 4, totalUsd: 26.1, totalBs: 24416.08, expectedUsd: 233, expectedBs: 14963 },
        ];
        act(() => {
            root.render(<DashboardPorCaja cajas={cajas} isSharedDrawer />);
        });
        roots.push({ root, host });

        const banner = host.querySelector('[data-testid="por-caja-gaveta-compartida"]');
        expect(banner?.textContent).toContain('Gaveta compartida');
        expect(banner?.textContent).toContain('USD 233.00');

        const rows = [...host.querySelectorAll('[data-testid="por-caja-fila"]')];
        expect(rows).toHaveLength(2);
        for (const r of rows) {
            expect(r.textContent).not.toContain('efectivo esperado');
        }
    });

    it('buildAllCajasSummary consolida equipos desconectados (revoked) con el mismo nombre en una sola fila', () => {
        const today = '2026-12-07';
        const labels = { 'dev-c1': 'Caja 1', 'dev-c2-a': 'Caja 2', 'dev-c2-b': 'Caja 2' };
        const remoteSales = [
            { id: 's1', tipo: 'VENTA', totalUsd: 2, totalBs: 1872.7, timestamp: `${today}T12:00:00.000Z`, _deviceId: 'dev-c2-a', _deviceRevoked: true },
            { id: 's2', tipo: 'VENTA', totalUsd: 26.1, totalBs: 24416.08, timestamp: `${today}T14:00:00.000Z`, _deviceId: 'dev-c2-b', _deviceRevoked: true },
        ];
        const summary = buildAllCajasSummary({
            remoteSales,
            localSales: [],
            localDeviceId: 'dev-c1',
            labels,
            revokedDeviceIds: ['dev-c2-a', 'dev-c2-b'],
            today,
            sharedDrawerMode: true,
        });
        const caja2Rows = summary.cajas.filter((c) => c.name === 'Caja 2');
        expect(caja2Rows).toHaveLength(1);
        expect(caja2Rows[0].salesCount).toBe(2);
        expect(caja2Rows[0].totalUsd).toBe(28.1);
    });
});
