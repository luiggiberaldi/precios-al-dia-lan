/**
 * CASO-012 · Al crear un empleado el dueño elige su rol y, si existen, un paquete de ese rol.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemberFormModal } from '../src/nube/NubeTeamUI';
import { saveRolePack, listRolePacks, RBAC_CONFIG_KEY } from '../src/security/rbacConfig';

beforeEach(() => localStorage.removeItem(RBAC_CONFIG_KEY));

describe('MemberFormModal · paquete de rol', () => {
    it('muestra solo los paquetes del rol elegido y envía el paquete', async () => {
        const caj = saveRolePack({ name: 'Cajero de confianza', baseRole: 'CAJERO', allow: ['sales.void'] });
        saveRolePack({ name: 'Encargado de turno', baseRole: 'ENCARGADO', allow: ['customers.delete'] });
        const onSubmit = vi.fn(async () => {});
        render(<MemberFormModal roles={['cajero', 'inventario', 'administrador']} onClose={() => {}}
            onSubmit={onSubmit} packsFor={(r) => (r ? listRolePacks(r) : [])} />);

        const selectBtn = screen.getByTestId('nube-member-pack');
        fireEvent.click(selectBtn);
        expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Estándar (Cajero)', 'Cajero de confianza']);
        fireEvent.click(screen.getByTestId(`nube-member-pack-option-${caj.id}`));

        // Inventario no tiene paquetes: no hay selector.
        fireEvent.click(screen.getByTestId('nube-member-role-inventario'));
        expect(screen.queryByTestId('nube-member-pack')).toBeNull();
        fireEvent.click(screen.getByTestId('nube-member-role-cajero'));

        fireEvent.change(screen.getByTestId('nube-member-name'), { target: { value: 'Ana' } });
        fireEvent.click(screen.getByTestId('nube-member-sin-pin'));
        fireEvent.submit(screen.getByTestId('nube-member-name').closest('form'));
        await waitFor(() => expect(onSubmit).toHaveBeenCalled());
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: 'Ana', role: 'cajero', packId: caj.id });
    });

    it('sin `packsFor` (no es el dueño) no hay selector ni se envía paquete', async () => {
        saveRolePack({ name: 'Cajero de confianza', baseRole: 'CAJERO', allow: ['sales.void'] });
        const onSubmit = vi.fn(async () => {});
        render(<MemberFormModal roles={['cajero']} onClose={() => {}} onSubmit={onSubmit} />);
        expect(screen.queryByTestId('nube-member-pack')).toBeNull();
        fireEvent.change(screen.getByTestId('nube-member-name'), { target: { value: 'Luis' } });
        fireEvent.click(screen.getByTestId('nube-member-sin-pin'));
        fireEvent.submit(screen.getByTestId('nube-member-name').closest('form'));
        await waitFor(() => expect(onSubmit).toHaveBeenCalled());
        expect('packId' in onSubmit.mock.calls[0][0]).toBe(false);
    });
});
