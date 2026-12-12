/**
 * Ajustes → Usuarios con la nube encendida. Reemplaza a los usuarios LOCALES de
 * Bodega: los empleados viven en el servidor (account_members) y valen en todas
 * las cajas. Dueño y administrador gestionan el equipo; cualquiera cambia su PIN.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users, Lock, KeyRound, UserPlus, Pencil, UserX, UserCheck, Cloud, Wifi, ShieldCheck, Info, Loader2, RotateCw, BadgeCheck, SlidersHorizontal, X } from 'lucide-react';
import { SectionCard } from '../components/SettingsShared';
import LoginAvatar from '../components/security/LoginAvatar';
import { getDeviceClient } from './nubeSupabase';
import { isLanModeEnabled } from '../lan/lanConfig';
import * as svc from './accountService';
import { readMemberSession } from './memberSession';
import { roleLabel, canManageTeam, canEditMember, assignableRoles } from './teamRules';
import { MemberFormModal, PinChangeModal, ConfirmModal, MasterKeyConfigModal } from './NubeTeamUI';
import { notifyBusinessConfigChanged } from './businessConfigSync';
import EmployeeBadgeModal from '../components/Settings/EmployeeBadgeModal';
import { badgeStatus, createMemberBadge, revokeServerBadge, refreshBadgeVerifiers, BADGES_CHANGED_EVENT } from './badgeAuth';
import RbacConfigPanel from '../components/Settings/RbacConfigPanel';
import RolePacksEditor from '../components/Settings/RolePacksEditor';
import {
    can as canPerm,
    PERMISSIONS,
    PERMISSION_GROUPS,
    ROLE_PERMISSIONS,
    normalizeRole,
} from '../security/permissions';
import {
    getMemberOverrides,
    listRolePacks,
    assignMemberPack,
    getMemberPack,
    getMemberCountMode,
    setMemberCountMode,
    setMemberPermissionOverride,
    readRbacConfig,
    RBAC_UPDATED_EVENT,
} from '../security/rbacConfig';

const ROLE_BADGE = {
    dueno: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    administrador: 'bg-brand-light text-brand border-brand/20',
    inventario: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60',
    cajero: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
};

export default function NubeTeamSettings({ autoLockMinutes, setAutoLockMinutes, showToast, triggerHaptic, client: clientProp, session: sessionProp }) {
    const lanMode = isLanModeEnabled();
    const client = useMemo(() => clientProp || getDeviceClient(), [clientProp]);
    const session = sessionProp || readMemberSession();
    const me = session ? { memberId: session.memberId, role: session.role, name: session.name } : null;
    const isOwner = me?.role === 'dueno';
    const manage = canManageTeam(me?.role);

    const [members, setMembers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [modal, setModal] = useState(null); // { kind: 'create' | 'edit' | 'pin' | 'mypin' | 'toggle' | 'badge' | 'perms' | 'masterkey', member? }
    const [badgeCode, setBadgeCode] = useState('');
    const [masterKeyStatus, setMasterKeyStatus] = useState(null);
    const [, setRbacTick] = useState(0);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const bump = () => setRbacTick((v) => v + 1);
        window.addEventListener(RBAC_UPDATED_EVENT, bump);
        window.addEventListener(BADGES_CHANGED_EVENT, bump);
        return () => {
            window.removeEventListener(RBAC_UPDATED_EVENT, bump);
            window.removeEventListener(BADGES_CHANGED_EVENT, bump);
        };
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            refreshBadgeVerifiers(client, { session: session?.token ?? null }).catch(() => {});
            const [teamList, mkStatus] = await Promise.all([
                svc.listTeam(client),
                (lanMode && isOwner && client?.lan?.getMasterKeyStatus)
                    ? client.lan.getMasterKeyStatus().catch(() => null)
                    : Promise.resolve(null),
            ]);
            setMembers(teamList);
            if (mkStatus) setMasterKeyStatus(mkStatus);
        } catch (e) {
            setError(svc.toNubeError(e).message);
        } finally {
            setLoading(false);
        }
    }, [client, lanMode, isOwner]);

    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        window.addEventListener('pdn_members_updated', load);
        return () => window.removeEventListener('pdn_members_updated', load);
    }, [load]);

    const toast = (msg) => showToast?.(msg, 'success');
    const close = () => setModal(null);
    const saveMember = async (data, okMsg) => {
        // CASO-012: el paquete de rol no va al servidor como dato del empleado: viaja en la
        // configuración del negocio (solo lo elige el dueño).
        const { packId, ...memberData } = data;
        const savedId = await svc.teamUpsertMember(client, session?.token, memberData);
        if (isOwner && 'packId' in data) assignMemberPack(savedId || data.id, packId);
        close();
        toast(okMsg);
        await load();
    };

    const visible = manage ? members : members.filter((m) => m.id === me?.memberId);
    const active = visible.filter((m) => m.active);
    const inactive = visible.filter((m) => !m.active);

    const row = (m) => {
        const isMe = m.id === me?.memberId;
        const editable = canEditMember(me, m);
        return (
            <li key={m.id} data-testid={`nube-team-${m.display_name}`}
                className={`flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 rounded-2xl border px-3 py-2.5 ${m.active ? 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900' : 'border-dashed border-slate-200 dark:border-slate-700 opacity-70'}`}>
                <LoginAvatar user={{ nombre: m.display_name, rol: svc.toAppRole(m.role) }} size="sm" />
                <div className="flex-1 min-w-0">
                    <p className="text-sm font-black text-slate-800 dark:text-white truncate">
                        {m.display_name}{isMe && <span className="ml-1.5 text-[10px] font-bold text-slate-400">(tú)</span>}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                        <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${ROLE_BADGE[m.role] || ROLE_BADGE.cajero}`}>{roleLabel(m.role)}</span>
                        {!m.active && <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">Desactivado</span>}
                        {(() => {
                            const pack = getMemberPack(m.id, normalizeRole(m.role));
                            return pack ? (
                                <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md border bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60" data-testid={`nube-member-pack-${m.display_name}`}>
                                    {pack.name}
                                </span>
                            ) : null;
                        })()}
                    </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 shrink-0 w-full sm:w-auto">
                    {m.active && (isMe || editable) && (
                        <button
                            type="button"
                            title={badgeStatus(m.id) === 'activo' ? 'Carnet de barras/QR activo (clic para gestionar)'
                                : badgeStatus(m.id) === 'antiguo' ? 'Carnet de la versión anterior: regénéralo para que sirva sin conexión'
                                    : 'Crear carnet de barras/QR'}
                            aria-label={`Carnet de ${m.display_name}`}
                            data-testid={`nube-badge-${m.display_name}`}
                            onClick={() => { triggerHaptic?.(); setBadgeCode(''); setModal({ kind: 'badge', member: m }); }}
                            className={`p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${badgeStatus(m.id)
                                ? 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100'
                                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <BadgeCheck size={16} />
                        </button>
                    )}
                    {m.active && me?.role === 'dueno' && m.role !== 'dueno' && (
                        <button
                            type="button"
                            title="Permisos especiales de este empleado"
                            aria-label={`Permisos de ${m.display_name}`}
                            data-testid={`nube-perms-${m.display_name}`}
                            onClick={() => { triggerHaptic?.(); setModal({ kind: 'perms', member: m }); }}
                            className={`p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${getMemberOverrides(m.id)
                                ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100'
                                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <SlidersHorizontal size={16} />
                        </button>
                    )}
                    {isMe && (
                        <button type="button" onClick={() => { triggerHaptic?.(); setModal({ kind: 'mypin' }); }} data-testid="nube-my-pin"
                            className="px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold text-brand bg-brand-light hover:opacity-90 flex items-center gap-1.5">
                            <KeyRound size={14} />Cambiar mi PIN
                        </button>
                    )}
                    {editable && m.active && (
                        <>
                            <button type="button" title="Cambiar PIN" aria-label={`Cambiar PIN de ${m.display_name}`} onClick={() => setModal({ kind: 'pin', member: m })}
                                className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><KeyRound size={16} /></button>
                            <button type="button" title="Editar" aria-label={`Editar a ${m.display_name}`} onClick={() => setModal({ kind: 'edit', member: m })}
                                className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil size={16} /></button>
                        </>
                    )}
                    {editable && (
                        <button type="button" title={m.active ? 'Desactivar' : 'Reactivar'} aria-label={`${m.active ? 'Desactivar' : 'Reactivar'} a ${m.display_name}`}
                            onClick={() => setModal({ kind: 'toggle', member: m })}
                            className={`p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${m.active ? 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' : 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'}`}>
                            {m.active ? <UserX size={16} /> : <UserCheck size={16} />}
                        </button>
                    )}
                </div>
            </li>
        );
    };

    return (
        <div className="cq-grid items-start" data-testid="nube-team-settings">
            <div className="col-span-full flex items-start gap-3 p-4 rounded-2xl border border-brand/20 bg-brand-light/60">
                {lanMode ? (
                    <Wifi size={20} className="text-brand shrink-0 mt-0.5" />
                ) : (
                    <Cloud size={20} className="text-brand shrink-0 mt-0.5" />
                )}
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <strong className="text-slate-800 dark:text-white">
                        {lanMode ? 'El equipo vive en tu red local.' : 'El equipo vive en la nube.'}
                    </strong>{' '}
                    Lo que cambies aquí vale al instante en todas las cajas de tu negocio.
                    {!manage && ' Solo el dueño o un administrador agregan o cambian empleados.'}
                </p>
            </div>

            <div>
                <SectionCard icon={Users} title="Usuarios y Roles" iconColor="text-brand"
                    subtitle={manage ? 'Agrega empleados, cambia su PIN o desactívalos' : 'Tu acceso en esta caja'}>
                    {error && (
                        <div role="alert" className="flex items-center justify-between gap-2 text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/40 rounded-xl px-3 py-2 mb-3">
                            <span>{error}</span>
                            <button type="button" onClick={load} className="flex items-center gap-1 underline"><RotateCw size={12} />Reintentar</button>
                        </div>
                    )}
                    {loading && !members.length ? (
                        <div className="flex justify-center py-6 text-brand"><Loader2 className="animate-spin" size={24} /></div>
                    ) : (
                        <ul className="space-y-2">{active.map(row)}</ul>
                    )}
                    {manage && inactive.length > 0 && (
                        <>
                            <p className="text-[11px] uppercase tracking-wider font-extrabold text-slate-400 mt-5 mb-2">Desactivados</p>
                            <ul className="space-y-2">{inactive.map(row)}</ul>
                        </>
                    )}
                    {manage && (
                        <button type="button" onClick={() => { triggerHaptic?.(); setModal({ kind: 'create' }); }} data-testid="nube-team-add"
                            className="mt-4 w-full py-3 min-h-[48px] rounded-xl border-2 border-dashed border-brand/40 text-brand font-black text-sm hover:bg-brand-light flex items-center justify-center gap-2">
                            <UserPlus size={18} />Agregar empleado
                        </button>
                    )}
                </SectionCard>
            </div>

            <div>
                <SectionCard icon={Lock} title="Seguridad" subtitle="Cómo se entra a esta caja" iconColor="text-rose-500">
                    <div className="flex items-start gap-2 mb-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                        <Info size={16} className="text-slate-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed space-y-1">
                            {lanMode ? (
                                <>
                                    <p>En red local <strong>siempre se entra con PIN</strong>: la pantalla «¿Quién está operando?» identifica a cada operador en todas las cajas.</p>
                                    <p>Si un empleado olvida su PIN, el dueño o un administrador se lo cambia aquí. Si el dueño olvida el suyo, puede iniciar sesión o reponerlo usando su <strong>Clave Maestra</strong> directamente desde su tarjeta o en «Equipos y empleados».</p>
                                </>
                            ) : (
                                <>
                                    <p>Con la nube <strong>siempre se entra con PIN</strong>: la pantalla «¿Quién está operando?» no se puede apagar.</p>
                                    <p>No hay Clave Maestra de Emergencia. Si alguien olvida su PIN, el dueño o un administrador se lo cambia aquí. Si el dueño olvida el suyo, lo repone en «Administrar equipos y empleados» entrando con su correo y clave.</p>
                                </>
                            )}
                        </div>
                    </div>

                    {lanMode && me?.role === 'dueno' && (
                        <div className="mb-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 dark:bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3" data-testid="lan-settings-master-key-card">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                    <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                                        <ShieldCheck size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="text-xs font-black text-slate-800 dark:text-white">Clave Maestra de Emergencia</p>
                                            <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md ${masterKeyStatus?.isCustom ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                                                {masterKeyStatus?.isCustom ? 'Personalizada' : 'Clave inicial · Personalízala'}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                            {masterKeyStatus?.isCustom
                                                ? 'Tu Clave Maestra personalizada protege el inicio de emergencia y el reseteo de tu PIN.'
                                                : 'Configura tu propia Clave Maestra secreta para entrar o cambiar tu PIN si algún día lo olvidas.'}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    data-testid="lan-config-master-key"
                                    onClick={() => { triggerHaptic?.(); setModal({ kind: 'masterkey' }); }}
                                    className="px-3 py-2 min-h-[40px] rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 font-black text-xs transition-colors shrink-0"
                                >
                                    {masterKeyStatus?.isCustom ? 'Cambiar Clave Maestra' : 'Configurar Clave Maestra'}
                                </button>
                            </div>
                        </div>
                    )}
                    <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">Bloqueo Automático</label>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">La caja vuelve a «¿Quién está operando?» tras estos minutos sin uso.</p>
                    <div className="grid grid-cols-4 gap-2 max-w-sm">
                        {['1', '3', '5', '10'].map((val) => (
                            <button key={val} type="button"
                                onClick={() => { setAutoLockMinutes?.(val); localStorage.setItem('admin_auto_lock_minutes', val); notifyBusinessConfigChanged(); triggerHaptic?.(); }}
                                className={`py-2.5 min-h-[44px] text-xs font-bold rounded-xl transition-all border ${autoLockMinutes === val
                                    ? 'bg-rose-50 dark:bg-rose-900/20 border-rose-400 text-rose-700 dark:text-rose-300 shadow-sm'
                                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                                {val} min
                            </button>
                        ))}
                    </div>
                </SectionCard>
            </div>

            {me?.role === 'dueno' && (
                <RbacConfigPanel showToast={showToast} triggerHaptic={triggerHaptic} />
            )}
            {me?.role === 'dueno' && (
                <RolePacksEditor showToast={showToast} triggerHaptic={triggerHaptic} />
            )}

            {modal?.kind === 'badge' && modal.member && (
                <EmployeeBadgeModal
                    isOpen
                    user={{
                        id: modal.member.id,
                        nombre: modal.member.display_name,
                        rol: svc.toAppRole(modal.member.role),
                        badgeHash: badgeStatus(modal.member.id) ? 'active' : null,
                    }}
                    badgeCode={badgeCode}
                    onClose={() => { setBadgeCode(''); close(); }}
                    onGenerate={async (uid) => {
                        // CASO-011: el carnet se guarda en el servidor (no en la configuración) y
                        // llega a todas las cajas para usarse también sin conexión.
                        try {
                            const res = await createMemberBadge(client, { session: session?.token ?? null, memberId: uid });
                            setBadgeCode(res.code);
                            toast('Carnet generado. Imprímelo o guárdalo ahora.');
                        } catch (e) {
                            showToast?.(e?.message || 'No se pudo crear el carnet', 'error');
                        }
                    }}
                    onRevoke={async (uid) => {
                        try {
                            await revokeServerBadge(client, { session: session?.token ?? null, memberId: uid });
                            setBadgeCode('');
                            showToast?.('Carnet revocado. El código anterior ya no funciona en ninguna caja.', 'info');
                        } catch (e) {
                            showToast?.(e?.message || 'No se pudo revocar el carnet', 'error');
                        }
                    }}
                />
            )}

            {modal?.kind === 'perms' && modal.member && (() => {
                const m = modal.member;
                const appUser = { id: m.id, nombre: m.display_name, rol: svc.toAppRole(m.role) };
                const appRole = normalizeRole(appUser);
                const cfg = readRbacConfig();
                const memberPack = getMemberPack(m.id, appRole);
                const effectiveBaseHas = (permKey) => {
                    if (memberPack) {
                        if (Array.isArray(memberPack.deny) && memberPack.deny.includes(permKey)) return false;
                        if (Array.isArray(memberPack.allow) && memberPack.allow.includes(permKey)) return true;
                    }
                    const custom = cfg.rolePermissions?.[appRole];
                    if (Array.isArray(custom)) return custom.includes(permKey);
                    return Boolean(ROLE_PERMISSIONS[appRole]?.has(permKey));
                };
                return (
                    <div
                        className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
                        onClick={close}
                    >
                        <div
                            className="w-full max-w-lg max-h-[85dvh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-3 shrink-0">
                                <div>
                                    <h3 className="text-base font-black text-slate-800 dark:text-white">
                                        Permisos especiales · {m.display_name}
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Personaliza cualquier permiso solo para este empleado ({roleLabel(m.role)})
                                    </p>
                                </div>
                                <button type="button" onClick={close} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                                    <X size={18} />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                                {PERMISSION_GROUPS.map((group) => (
                                    <div key={group.id} className="space-y-1.5">
                                        <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1">{group.title}</h4>
                                        {group.items.map((item) => {
                                            const active = canPerm(appUser, item.key, { requireLogin: true });
                                            const isCountPerm = item.key === PERMISSIONS.INVENTORY_COUNT && m.role !== 'dueno';
                                            const memberCountMode = isCountPerm ? getMemberCountMode(appUser) : null;
                                            return (
                                                <div key={item.key} className="space-y-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setMemberPermissionOverride(m.id, item.key, !active, effectiveBaseHas(item.key));
                                                            triggerHaptic?.();
                                                        }}
                                                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-left transition-all ${active
                                                            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40'
                                                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                                                        }`}
                                                    >
                                                        <div className="min-w-0">
                                                            <p className="text-xs font-bold text-slate-800 dark:text-white">{item.label}</p>
                                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">{item.description}</p>
                                                        </div>
                                                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase shrink-0 ${active ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
                                                            {active ? 'Sí' : 'No'}
                                                        </span>
                                                    </button>
                                                    {isCountPerm && active && (
                                                        <div
                                                            data-testid={`member-count-mode-${m.id}`}
                                                            className="ml-2 pl-2.5 border-l-2 border-brand/30 flex flex-wrap items-center justify-between gap-2 py-1.5 px-2.5 rounded-xl bg-brand-light/40 dark:bg-slate-900/70"
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                                                                    Tipo de conteo
                                                                </p>
                                                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                                                    {memberCountMode === 'blind'
                                                                        ? 'Ciego: no ve la existencia del sistema al contar.'
                                                                        : 'Visible: ve la existencia del sistema como referencia.'}
                                                                </p>
                                                            </div>
                                                            <div className="inline-flex items-center rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 shrink-0">
                                                                <button
                                                                    type="button"
                                                                    data-testid={`member-count-mode-${m.id}-blind`}
                                                                    onClick={() => { setMemberCountMode(m.id, 'blind'); triggerHaptic?.(); }}
                                                                    className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer ${memberCountMode === 'blind'
                                                                        ? 'bg-brand text-white shadow-xs'
                                                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                                                    }`}
                                                                >
                                                                    Ciego
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    data-testid={`member-count-mode-${m.id}-visible`}
                                                                    onClick={() => { setMemberCountMode(m.id, 'visible'); triggerHaptic?.(); }}
                                                                    className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer ${memberCountMode === 'visible'
                                                                        ? 'bg-emerald-600 text-white shadow-xs'
                                                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                                                    }`}
                                                                >
                                                                    Visible
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={close}
                                className="mt-4 w-full py-2.5 rounded-xl bg-brand hover:bg-brand-dark text-white font-bold text-xs uppercase tracking-wider shrink-0"
                            >
                                Listo
                            </button>
                        </div>
                    </div>
                );
            })()}

            {modal?.kind === 'create' && (
                <MemberFormModal roles={assignableRoles(me?.role)} onClose={close}
                    packsFor={isOwner ? (r) => (r ? listRolePacks(r) : []) : null}
                    onSubmit={(d) => saveMember(d, `${d.name} ya puede entrar con su PIN`)} />
            )}
            {modal?.kind === 'edit' && (
                <MemberFormModal member={modal.member} roles={assignableRoles(me?.role)} onClose={close}
                    packsFor={isOwner ? (r) => (r ? listRolePacks(r) : []) : null}
                    initialPackId={getMemberPack(modal.member.id)?.id ?? null}
                    onSubmit={(d) => saveMember(d, 'Cambios guardados')} />
            )}
            {modal?.kind === 'pin' && (
                <PinChangeModal title={`PIN de ${modal.member.display_name}`} role={modal.member.role}
                    subtitle="Dale el PIN nuevo en persona. Si tenía la sesión abierta en otra caja, se cierra."
                    onClose={close}
                    onSubmit={({ pin }) => saveMember({ id: modal.member.id, name: modal.member.display_name, role: modal.member.role, pin }, `PIN de ${modal.member.display_name} cambiado`)} />
            )}
            {modal?.kind === 'mypin' && (
                <PinChangeModal title="Cambiar mi PIN" role={me?.role} needsCurrent onClose={close}
                    subtitle="Vale en todas las cajas desde ya."
                    onSubmit={async ({ currentPin, pin }) => {
                        await svc.changeOwnPin(client, session?.token, currentPin, pin);
                        close();
                        toast('Tu PIN cambió');
                    }} />
            )}
            {modal?.kind === 'masterkey' && (
                <MasterKeyConfigModal
                    isCustom={Boolean(masterKeyStatus?.isCustom)}
                    onClose={close}
                    onSubmit={async ({ currentMasterKey, newMasterKey }) => {
                        await client.lan.setMasterKey({
                            newMasterKey,
                            currentMasterKey,
                            memberSessionToken: session?.token || null,
                        });
                        close();
                        toast('Clave Maestra actualizada');
                        await load();
                    }}
                />
            )}
            {modal?.kind === 'toggle' && (
                <ConfirmModal danger={modal.member.active}
                    title={modal.member.active ? `¿Desactivar a ${modal.member.display_name}?` : `¿Reactivar a ${modal.member.display_name}?`}
                    message={modal.member.active
                        ? 'Ya no podrá entrar en ninguna caja y se cierra su sesión si está abierta. Sus ventas quedan en el historial. Puedes reactivarlo cuando quieras.'
                        : 'Podrá volver a entrar con su PIN de antes.'}
                    confirmLabel={modal.member.active ? 'Desactivar' : 'Reactivar'}
                    onClose={close}
                    onConfirm={() => saveMember(
                        { id: modal.member.id, name: modal.member.display_name, role: modal.member.role, active: !modal.member.active },
                        modal.member.active ? `${modal.member.display_name} desactivado` : `${modal.member.display_name} reactivado`,
                    )} />
            )}
        </div>
    );
}
