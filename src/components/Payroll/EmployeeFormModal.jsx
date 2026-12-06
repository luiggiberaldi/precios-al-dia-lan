import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Link2 } from 'lucide-react';
import { Modal } from '../Modal';
import PinField from './PinField';
import CustomSelect from '../CustomSelect';
import { FRECUENCIAS, FRECUENCIA_LABELS } from '../../utils/payrollModel';
import { useAuthStore } from '../../hooks/store/useAuthStore';
import { isNubeAccountsEnabled, getDeviceClient } from '../../nube/nubeSupabase';
import { listMembers, toAppRole } from '../../nube/accountService';
import { getRoleLabel } from '../../security/permissions';

const EMPTY = {
    nombre: '',
    cedula: '',
    cargo: '',
    telefono: '',
    sueldoUsd: '',
    frecuencia: 'quincenal',
    fechaIngreso: '',
    nota: '',
    linkedUserId: '',
    linkedUserName: '',
};

const inputCls = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white font-semibold';
// Lista desplegable con bordes redondeados (un <select> nativo no los permite en su menú).
export const selectBtnCls = '!bg-white dark:!bg-slate-800 !border-slate-200 dark:!border-slate-700 !shadow-none !px-3 !py-2.5 !text-base !text-slate-800 dark:!text-white';

function Field({ label, children }) {
    return (
        <label className="block">
            <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">{label}</span>
            {children}
        </label>
    );
}

/** Ficha del empleado: alta y edición. Guardar pide el PIN del Administrador. */
export default function EmployeeFormModal({ isOpen, employee, employees = [], onClose, onSave }) {
    const [form, setForm] = useState(EMPTY);
    const [pin, setPin] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [systemUsers, setSystemUsers] = useState([]);

    useEffect(() => {
        if (!isOpen) return;
        setForm(employee ? {
            ...EMPTY,
            ...employee,
            sueldoUsd: String(employee.sueldoUsd ?? ''),
            linkedUserId: employee.linkedUserId ? String(employee.linkedUserId) : '',
            linkedUserName: employee.linkedUserName || '',
        } : EMPTY);
        setPin('');
        setError('');
    }, [isOpen, employee]);

    // Carga usuarios del sistema (modo Nube/LAN o modo local) para asociar 1 a 1 con el empleado.
    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        const localUsers = (useAuthStore.getState().usuarios || []).map((u) => ({
            id: String(u.id),
            nombre: u.nombre || 'Usuario',
            rol: u.rol,
        }));
        setSystemUsers(localUsers);

        if (isNubeAccountsEnabled()) {
            const client = getDeviceClient();
            if (client) {
                listMembers(client)
                    .then((members) => {
                        if (cancelled || !Array.isArray(members)) return;
                        const active = members
                            .filter((m) => m.active !== false)
                            .map((m) => ({
                                id: String(m.id),
                                nombre: m.display_name || 'Usuario',
                                rol: toAppRole(m.role),
                            }));
                        if (active.length > 0) setSystemUsers(active);
                    })
                    .catch(() => {
                        // Sin internet o sin sesión de equipo: se mantiene el respaldo local.
                    });
            }
        }
        return () => { cancelled = true; };
    }, [isOpen]);

    const userOptions = useMemo(() => {
        const takenByOther = new Set(
            (employees || [])
                .filter((e) => e.activo !== false && e.id !== employee?.id && e.linkedUserId)
                .map((e) => String(e.linkedUserId))
        );
        const opts = [{ value: '', label: 'Sin usuario asociado' }];
        const seen = new Set();
        for (const u of systemUsers) {
            if (takenByOther.has(u.id)) continue;
            seen.add(u.id);
            const roleText = u.rol ? ` (${getRoleLabel({ rol: u.rol })})` : '';
            opts.push({ value: u.id, label: `${u.nombre}${roleText}` });
        }
        if (form.linkedUserId && !seen.has(form.linkedUserId)) {
            opts.push({ value: form.linkedUserId, label: form.linkedUserName || 'Usuario vinculado' });
        }
        return opts;
    }, [systemUsers, employees, employee?.id, form.linkedUserId, form.linkedUserName]);

    const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
    const sueldoCambia = employee && Number(form.sueldoUsd) !== Number(employee.sueldoUsd);

    const handleUserChange = (userId) => {
        if (!userId) {
            setForm((f) => ({ ...f, linkedUserId: '', linkedUserName: '' }));
            return;
        }
        const match = systemUsers.find((u) => u.id === String(userId));
        setForm((f) => ({
            ...f,
            linkedUserId: String(userId),
            linkedUserName: match?.nombre || f.linkedUserName || '',
        }));
    };

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            await onSave({
                ...form,
                id: employee?.id,
                sueldoUsd: Number(form.sueldoUsd),
                linkedUserId: form.linkedUserId ? String(form.linkedUserId) : null,
                linkedUserName: form.linkedUserId ? String(form.linkedUserName || '').trim() : '',
            }, pin);
            onClose();
        } catch (err) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title={employee ? 'Editar empleado' : 'Nuevo empleado'} size="max-w-md">
            <form onSubmit={submit} className="space-y-3" data-testid="employee-form">
                <Field label="Nombre y apellido *">
                    <input className={inputCls} value={form.nombre} onChange={set('nombre')} data-testid="employee-nombre" autoFocus />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Cargo"><input className={inputCls} value={form.cargo} onChange={set('cargo')} placeholder="Cajera, despacho…" /></Field>
                    <Field label="Teléfono"><input className={inputCls} value={form.telefono} onChange={set('telefono')} /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Sueldo en $ *">
                        <input className={inputCls} type="number" inputMode="decimal" min="0" step="0.01" value={form.sueldoUsd} onChange={set('sueldoUsd')} data-testid="employee-sueldo" />
                    </Field>
                    <Field label="Se le paga">
                        <CustomSelect
                            testId="employee-frecuencia"
                            value={form.frecuencia}
                            onChange={(v) => setForm(f => ({ ...f, frecuencia: v }))}
                            options={FRECUENCIAS.map(f => ({ value: f, label: FRECUENCIA_LABELS[f] }))}
                            buttonClassName={selectBtnCls}
                        />
                    </Field>
                </div>
                {sueldoCambia && (
                    <p className="text-xs font-bold rounded-xl px-3 py-2 bg-amber-50 text-amber-900 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800 flex items-start gap-2">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>Si el periodo actual ya tiene movimientos, sigue con el sueldo anterior. El nuevo vale desde el próximo periodo.</span>
                    </p>
                )}
                <div className="block">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        <Link2 size={13} className="text-brand" aria-hidden="true" />
                        Usuario del sistema (opcional)
                    </span>
                    <CustomSelect
                        testId="employee-linked-user"
                        value={form.linkedUserId}
                        onChange={handleUserChange}
                        options={userOptions}
                        buttonClassName={selectBtnCls}
                    />
                    <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500 leading-snug">
                        Si lo asocias, esa persona podrá ver solo su saldo y movimientos (sin editar nada) desde su perfil.
                    </p>
                </div>
                <Field label="Nota"><input className={inputCls} value={form.nota} onChange={set('nota')} /></Field>
                <PinField value={pin} onChange={setPin} />
                {error && <p role="alert" data-testid="employee-error" className="text-sm font-bold text-red-600">{error}</p>}
                <button type="submit" disabled={saving} data-testid="employee-save"
                    className="w-full py-3 rounded-xl font-black text-white bg-brand hover:bg-brand-dark disabled:opacity-50">
                    {saving ? 'Guardando…' : 'Guardar empleado'}
                </button>
            </form>
        </Modal>
    );
}
