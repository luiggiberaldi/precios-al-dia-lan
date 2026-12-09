/**
 * RolePacksEditor.jsx — Paquetes de rol (CASO-012).
 *
 * El dueño crea variantes con nombre de un rol (Encargado, Inventario o Cajero) con permisos
 * extra o quitados respecto a ese rol. Ej.: «Cajero de confianza» = Cajero + anular ventas.
 * No hay paquetes de fábrica: se crean solo los que el negocio necesite. Se eligen al crear o
 * editar un empleado. El dueño siempre tiene todos los permisos.
 */
import { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, Pencil, Trash2, X, Check } from 'lucide-react';
import { SectionCard } from '../SettingsShared';
import { ROLES, ROLE_META, ROLE_PERMISSIONS, PERMISSION_GROUPS } from '../../security/permissions';
import {
    readRbacConfig, listRolePacks, saveRolePack, deleteRolePack, countPackMembers, RBAC_UPDATED_EVENT,
} from '../../security/rbacConfig';

const BASE_ROLES = [ROLES.CAJERO, ROLES.ENCARGADO, ROLES.INVENTARIO];

/** Permisos que tiene hoy un rol (matriz personalizada o de fábrica). */
export function roleBasePermissions(role, cfg = readRbacConfig()) {
    const custom = cfg.rolePermissions?.[role];
    return new Set(Array.isArray(custom) ? custom : [...(ROLE_PERMISSIONS[role] || [])]);
}

function PackForm({ pack, onSave, onCancel }) {
    const [name, setName] = useState(pack?.name ?? '');
    const [baseRole, setBaseRole] = useState(pack?.baseRole ?? ROLES.CAJERO);
    const base = useMemo(() => roleBasePermissions(baseRole), [baseRole]);
    const [checked, setChecked] = useState(() => {
        const b = roleBasePermissions(pack?.baseRole ?? ROLES.CAJERO);
        for (const p of pack?.allow || []) b.add(p);
        for (const p of pack?.deny || []) b.delete(p);
        return b;
    });
    const [error, setError] = useState(null);

    const changeBase = (r) => {
        setBaseRole(r);
        setChecked(roleBasePermissions(r));
    };
    const toggle = (key) => setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const allow = [...checked].filter((p) => !base.has(p));
    const deny = [...base].filter((p) => !checked.has(p));

    const submit = () => {
        try {
            if (!allow.length && !deny.length) throw new Error('El paquete es igual al rol: marca al menos un permiso distinto');
            onSave({ id: pack?.id ?? null, name, baseRole, allow, deny });
        } catch (e) {
            setError(e.message);
        }
    };

    return (
        <div className="rounded-2xl border-2 border-brand/40 p-3.5 space-y-3" data-testid="role-pack-form">
            <div className="flex flex-wrap gap-2 items-end">
                <label className="flex-1 min-w-[180px]">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Nombre del paquete</span>
                    <input value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setError(null); }}
                        placeholder="Ej.: Cajero de confianza" data-testid="role-pack-name"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-700 focus:border-brand outline-none text-sm font-bold text-slate-800 dark:text-white" />
                </label>
                <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Se basa en</span>
                    <div className="flex gap-1.5">
                        {BASE_ROLES.map((r) => (
                            <button key={r} type="button" onClick={() => changeBase(r)} data-testid={`role-pack-base-${r}`}
                                className={`px-3 py-2 rounded-xl text-xs font-black border ${baseRole === r ? 'bg-brand text-white border-brand' : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                                {ROLE_META[r]?.label || r}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">
                Marcados: lo que podrá hacer. <strong className="text-emerald-700 dark:text-emerald-300">Verde</strong> = permiso extra;{' '}
                <strong className="text-rose-600">tachado</strong> = permiso del rol que se quita.
            </p>
            <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                {PERMISSION_GROUPS.map((g) => (
                    <div key={g.id}>
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">{g.title}</p>
                        <div className="grid sm:grid-cols-2 gap-1">
                            {g.items.map((it) => {
                                const on = checked.has(it.key);
                                const extra = on && !base.has(it.key);
                                const removed = !on && base.has(it.key);
                                return (
                                    <label key={it.key} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs ${extra ? 'bg-emerald-50 dark:bg-emerald-950/30' : ''}`}>
                                        <input type="checkbox" checked={on} onChange={() => toggle(it.key)} data-testid={`role-pack-perm-${it.key}`} className="accent-[#01696f]" />
                                        <span className={`font-semibold ${removed ? 'line-through text-rose-600' : extra ? 'text-emerald-800 dark:text-emerald-200' : 'text-slate-700 dark:text-slate-200'}`}>{it.label}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
            {error && <p className="text-xs font-bold text-rose-600" data-testid="role-pack-error">{error}</p>}
            <div className="flex gap-2 justify-end">
                <button type="button" onClick={onCancel} className="px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"><X size={14} />Cancelar</button>
                <button type="button" onClick={submit} data-testid="role-pack-save" className="px-3 py-2 rounded-xl text-xs font-black bg-brand text-white flex items-center gap-1"><Check size={14} />Guardar paquete</button>
            </div>
        </div>
    );
}

export default function RolePacksEditor({ showToast, triggerHaptic }) {
    const [, setTick] = useState(0);
    const [editing, setEditing] = useState(null); // null | 'new' | pack
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    useEffect(() => {
        const bump = () => setTick((v) => v + 1);
        window.addEventListener(RBAC_UPDATED_EVENT, bump);
        window.addEventListener('app_storage_update', bump);
        return () => {
            window.removeEventListener(RBAC_UPDATED_EVENT, bump);
            window.removeEventListener('app_storage_update', bump);
        };
    }, []);
    const packs = listRolePacks();
    const counts = countPackMembers();

    const save = (data) => {
        const p = saveRolePack(data);
        triggerHaptic?.();
        setEditing(null);
        showToast?.(`Paquete «${p.name}» guardado`, 'success');
    };
    const remove = (p) => {
        const n = counts[p.id] || 0;
        if (n && confirmDeleteId !== p.id) {
            setConfirmDeleteId(p.id);
            return;
        }
        setConfirmDeleteId(null);
        deleteRolePack(p.id);
        showToast?.(`Paquete «${p.name}» borrado`, 'info');
    };

    return (
        <div className="col-span-full">
            <SectionCard icon={Layers} title="Paquetes de rol"
                subtitle="Variantes de un rol con permisos extra o quitados (ej.: un cajero que además anula). Se eligen al crear o editar un empleado. El dueño siempre tiene todos los permisos."
                iconColor="text-violet-600 dark:text-violet-400">
                <div className="space-y-2" data-testid="role-packs">
                    {packs.length === 0 && editing === null && (
                        <p className="text-xs text-slate-500">Todavía no hay paquetes. Crea solo los que tu negocio necesite.</p>
                    )}
                    {packs.map((p) => (editing?.id === p.id ? (
                        <PackForm key={p.id} pack={p} onSave={save} onCancel={() => setEditing(null)} />
                    ) : (
                        <div key={p.id} className="rounded-2xl border border-slate-100 dark:border-slate-800 px-3 py-2.5 space-y-2" data-testid={`role-pack-${p.name}`}>
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-black text-slate-800 dark:text-white truncate">{p.name}</p>
                                    <p className="text-[11px] text-slate-500">
                                        {ROLE_META[p.baseRole]?.label}
                                        {p.allow?.length ? ` · +${p.allow.length} permiso(s)` : ''}
                                        {p.deny?.length ? ` · −${p.deny.length}` : ''}
                                        {counts[p.id] ? ` · ${counts[p.id]} empleado(s)` : ''}
                                    </p>
                                </div>
                                <button type="button" onClick={() => { setConfirmDeleteId(null); setEditing(p); }} title="Editar" className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil size={15} /></button>
                                <button type="button" onClick={() => remove(p)} title="Borrar" data-testid={`role-pack-delete-${p.name}`} className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"><Trash2 size={15} /></button>
                            </div>
                            {confirmDeleteId === p.id && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 px-3 py-2 text-xs">
                                    <span className="font-bold text-rose-700 dark:text-rose-300">
                                        {counts[p.id]} empleado(s) usan «{p.name}» y volverán a los permisos de su puesto. ¿Borrar?
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">Cancelar</button>
                                        <button type="button" onClick={() => remove(p)} data-testid={`role-pack-confirm-delete-${p.name}`} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-black">Sí, borrar</button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )))}
                    {editing === 'new' ? (
                        <PackForm onSave={save} onCancel={() => setEditing(null)} />
                    ) : (
                        <button type="button" onClick={() => setEditing('new')} data-testid="role-pack-new"
                            className="w-full py-2.5 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-xs font-black text-slate-500 hover:border-brand hover:text-brand flex items-center justify-center gap-1.5">
                            <Plus size={14} />Nuevo paquete
                        </button>
                    )}
                </div>
            </SectionCard>
        </div>
    );
}
