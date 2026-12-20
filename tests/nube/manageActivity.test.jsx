// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ManagePanel } from '../../src/nube/NubeScreens';
import { readTeamActivity, mergeActivity, removalWarning } from '../../src/nube/teamActivity';

const devices = [{ id: 'A', role: 'caja', label: 'Principal' }, { id: 'B', role: 'caja', label: 'Segunda' }];
const summary = devices.map(d => ({ device_id: d.id, caja_abierta: d.id === 'B', ventas: 2, ventas_usd: 7,
    cobros_usd: 2, egresos_usd: 1, apertura_turno: '2025-02-01T18:00:00Z', ultima_actividad: new Date().toISOString() }));
const props = { devices, members: [], summary, currentDeviceId: 'A', liveDeviceIds: ['A'],
    license: { max_cajas: 2, status: 'active' }, onOpenLanPairing: vi.fn(), onClose: vi.fn() };
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('separa señal y turno, conserva los cuatro totales móviles y señala la falta de conexión', () => {
    const view = render(<ManagePanel {...props} />);
    expect(view.getByText('Total parcial', {selector: 'strong'})).toBeTruthy();
    expect(view.getByText('Turno abierto (día anterior)')).toBeTruthy();
    for (const amount of ['$14,00', '$4,00', '$2,00']) expect(view.getAllByText(amount).length).toBeGreaterThanOrEqual(2);
    view.rerender(<ManagePanel {...props} liveDeviceIds={null} />);
    expect(view.queryByText('Total confirmado')).toBeNull();
    expect(view.getAllByText('Total sin verificar')).toHaveLength(2);
    view.rerender(<ManagePanel {...props} liveDeviceIds={['A','B']} />);
    expect(view.getAllByText('Total confirmado')).toHaveLength(2);
});

it('conserva el resumen anterior ante error o respuesta incompleta y permite reintentar', async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: [summary[0]] }) };
    const result = await readTeamActivity(client, true, devices);
    expect(result.stale).toBe(true);
    expect(mergeActivity({ summary, updatedAt: 45 }, result)).toMatchObject({ summary, updatedAt: 45, stale: true });
    const onRefresh = vi.fn();
    const view = render(<ManagePanel {...props} stale summary={null} onRefresh={onRefresh} />);
    fireEvent.click(view.getByText('Reintentar'));
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(view.queryByTestId('nube-day-summary')).toBeNull();
});

it('espera 30 segundos y respeta el formulario abierto', () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn();
    const view = render(<ManagePanel {...props} onRefresh={onRefresh} />);
    act(() => vi.advanceTimersByTime(30000));
    expect(onRefresh).toHaveBeenCalledOnce();
    fireEvent.click(view.getByTestId('manage-empleados'));
    fireEvent.click(view.getByTestId('nube-manage-add'));
    act(() => vi.advanceTimersByTime(60000));
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(view.getByRole('dialog')).toBeTruthy();
});

it('requiere autorización adicional para expulsar un equipo con turno o sin señal', async () => {
    const onRevoke = vi.fn();
    const view = render(<ManagePanel {...props} onRevoke={onRevoke} />);
    fireEvent.click(view.getByTestId('manage-equipos'));
    fireEvent.click(view.getByText('Expulsar'));
    expect(view.getByRole('dialog').textContent).toMatch(/sin señal.*turno abierto/);
    fireEvent.click(view.getByText(/No puedo recuperarlo/));
    expect(onRevoke).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(view.getByTestId('nube-confirm-ok')));
    expect(onRevoke).toHaveBeenCalledExactlyOnceWith('B');
    expect(removalWarning(devices[0], props)).toBe('');
});

it('bloquea Enter repetido mientras se guarda el empleado', () => {
    const save = vi.fn(() => new Promise(() => {}));
    const view = render(<ManagePanel {...props} onSaveMember={save} />);
    fireEvent.click(view.getByTestId('manage-empleados'));
    fireEvent.click(view.getByTestId('nube-manage-add'));
    fireEvent.change(view.baseElement.querySelector('#nube-member-name'), {target:{value:'Ejemplo'}});
    const confirm = view.getByTestId('nube-member-pin2');
    for (const input of [view.getByTestId('nube-member-pin'), confirm]) fireEvent.change(input, {target:{value:'4826'}});
    for (let i=0; i<10; i++) fireEvent.keyDown(confirm, {key:'Enter'});
    expect(save).toHaveBeenCalledOnce();
});
