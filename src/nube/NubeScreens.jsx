/**
 * Pantallas de cuenta de Precios al Día Nube: acceso del dueño (entrar, crear cuenta,
 * recuperar la contraseña), crear el negocio, «Este equipo es…», «¿Quién está operando?»
 * y el panel del dueño. Solo presentación: la lógica vive en NubeGate y accountService.
 */
import { useEffect, useState } from 'react';
import ManageStatus from './ManageStatus';
import { removalWarning, rowForDevice } from './teamActivity';
import { Capacitor } from '@capacitor/core';
import {
    Loader2, UserPlus, Monitor, Smartphone, Trash2, KeyRound, ArrowLeft, Upload, Server,
    Store, MapPin, Cloud, Wifi, ScanBarcode, ShieldCheck, RotateCw, ChevronRight, Pencil, UserX, UserCheck, Crown, CheckCircle2, Download, LogOut, QrCode, Sparkles, Clock as ClockIcon,
} from 'lucide-react';
import { NUBE_BRAND } from './brand';
import { isLanModeEnabled, getElectronUpdaterApi, triggerManualUpdateCheck } from '../lan/lanConfig';
import { getNubeLicense } from './nubeLicense';
import { PACKAGE_TIERS, normalizePackageTier } from '../config/planFeatures';
import LoginAvatar, { getRoleVisual } from '../components/security/LoginAvatar';
import { CardBody, CardContainer, CardItem } from '../components/ui/3d-card';
import { SeasonalBackground, SeasonalGreetingPill, SeasonalThemeSelector, AvatarSeasonalAccessory } from '../components/security/SeasonalBackdrop';
import { SEASONAL_THEMES_ENABLED, useSeasonalTheme } from '../theme/seasonalThemes';
import { toAppRole } from './accountService';
import { describeDeviceLocation, roleLabel } from './teamRules';
import NubeLogo from './NubeLogo';
import CustomSelect from '../components/CustomSelect';
import { MemberFormModal, PinChangeModal, ConfirmModal, TextPromptModal, NubeModal, MasterKeyConfigModal } from './NubeTeamUI';

export { NubeLogo };
export { OwnerAuthScreen, NewPasswordScreen, AuthLinkErrorScreen, EmailConfirmedScreen } from './NubeOwnerAuth';

const INPUT = 'w-full rounded-[12px] border-2 border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3.5 py-3 min-h-[48px] text-slate-800 dark:text-white outline-none focus:bg-white focus:border-brand focus:ring-2 focus:ring-brand/15 transition-all placeholder:text-slate-400';
const BTN = 'w-full rounded-[12px] bg-brand hover:bg-brand-dark disabled:opacity-50 text-white font-black py-3 min-h-[48px] flex items-center justify-center gap-2 transition-all shadow-md shadow-brand/20 active:scale-[0.99]';

function Glow() {
    return (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
            <div className="absolute -top-[30%] -left-[15%] w-[600px] h-[600px] bg-brand/10 rounded-full blur-[120px]" />
            <div className="absolute -bottom-[30%] -right-[15%] w-[600px] h-[600px] bg-sky-400/10 rounded-full blur-[120px]" />
        </div>
    );
}

function Footer() {
    return (
        <p className="relative z-10 text-center text-[11px] text-slate-400 dark:text-slate-500 font-medium pt-6 flex items-center justify-center gap-1.5">
            <ShieldCheck size={12} /> Conexión cifrada · {NUBE_BRAND.name} v{import.meta.env.VITE_APP_VERSION}
        </p>
    );
}

/** Marco común: fondo, logo arriba y tarjeta con título. */
export function NubeShell({ title, subtitle, children, onBack, wide = false }) {
    return (
        <div className="relative min-h-[100dvh] flex flex-col items-center bg-slate-50 dark:bg-slate-950 px-3.5 sm:px-4 pt-[max(1.75rem,env(safe-area-inset-top))] pb-[max(1.75rem,env(safe-area-inset-bottom))] overflow-x-hidden">
            <Glow />
            <div className="relative z-10 my-auto w-full flex flex-col items-center">
                <div className="mb-5 sm:mb-6"><NubeLogo className="h-11 sm:h-14" /></div>
                <div className={`w-full ${wide ? 'max-w-5xl' : 'max-w-md'} bg-white/95 dark:bg-slate-900/95 backdrop-blur rounded-3xl shadow-xl shadow-slate-900/5 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-8`}>
                    <div className="flex items-center gap-3 mb-2">
                        {onBack && (
                            <button type="button" onClick={onBack} aria-label="Volver" className="p-2 -ml-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                                <ArrowLeft size={20} />
                            </button>
                        )}
                        <h1 className="text-xl font-black text-slate-800 dark:text-white leading-tight tracking-tight">{title}</h1>
                    </div>
                    {subtitle ? <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">{subtitle}</p> : <div className="mb-4" />}
                    {children}
                </div>
                <Footer />
            </div>
        </div>
    );
}

export function NubeError({ message }) {
    if (!message) return null;
    return <p role="alert" className="text-sm font-bold text-red-600 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 rounded-[12px] px-3.5 py-2.5 mb-4">{message}</p>;
}

export function NubeLoading({ text = 'Conectando con tu cuenta…' }) {
    return (
        <div className="relative min-h-[100dvh] flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 gap-6">
            <Glow />
            <div className="relative z-10"><NubeLogo className="h-12 sm:h-14" /></div>
            <div className="relative z-10 flex items-center gap-2 text-sm font-bold text-slate-500"><Loader2 className="animate-spin text-brand" size={20} />{text}</div>
        </div>
    );
}

function IconInput({ icon: Icon, right, ...props }) {
    return (
        <div className="relative">
            <Icon size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input {...props} className={`${INPUT} pl-11 ${right ? 'pr-12' : ''}`} />
            {right}
        </div>
    );
}

/** Dueño sin cuenta: crear el negocio, la primera sede y su PIN. */
export function CreateAccountScreen({ onSubmit, busy, error, onBack }) {
    const lanMode = isLanModeEnabled();
    const maxPin = lanMode ? 6 : 32;
    const [form, setForm] = useState({ businessName: '', sedeName: 'Principal', ownerName: '', ownerPin: '', ownerPin2: '', masterKey: '' });
    const [localError, setLocalError] = useState(null);
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: k.startsWith('ownerPin') ? e.target.value.replace(/\D/g, '').slice(0, maxPin) : e.target.value }));
    const submit = (e) => {
        e.preventDefault();
        if (lanMode ? !/^[0-9]{6}$/.test(form.ownerPin) : !/^[0-9]{6,32}$/.test(form.ownerPin)) {
            setLocalError(lanMode ? 'Tu PIN debe tener 6 números.' : 'Tu PIN debe tener al menos 6 números.');
            return;
        }
        if (form.ownerPin === '000000') { setLocalError('Elige un PIN distinto de 000000.'); return; }
        if (form.ownerPin !== form.ownerPin2) { setLocalError('Los PIN no coinciden'); return; }
        const cleanMaster = String(form.masterKey || '').trim();
        if (lanMode && cleanMaster) {
            if (cleanMaster.length < 6 || cleanMaster.length > 32) {
                setLocalError('La Clave Maestra debe tener entre 6 y 32 caracteres.');
                return;
            }
            if (/^0+$/.test(cleanMaster)) {
                setLocalError('Elige una Clave Maestra distinta de puros ceros.');
                return;
            }
        }
        setLocalError(null);
        onSubmit({ ...form, masterKey: cleanMaster || null });
    };
    return (
        <NubeShell title="Crea tu negocio" onBack={onBack} subtitle="Esto se hace una sola vez. Luego podrás sumar cajas, sedes y empleados.">
            <NubeError message={localError || error} />
            <form onSubmit={submit} className="space-y-3">
                <IconInput icon={Store} placeholder="Nombre del negocio" value={form.businessName} onChange={set('businessName')} required minLength={2} maxLength={80} />
                <IconInput icon={MapPin} placeholder="Nombre de la sede (ej. Centro)" value={form.sedeName} onChange={set('sedeName')} required maxLength={60} />
                <IconInput icon={Crown} placeholder="Tu nombre (así te verán en la caja)" value={form.ownerName} onChange={set('ownerName')} required maxLength={40} />
                <IconInput icon={KeyRound} inputMode="numeric" type="password" maxLength={maxPin} placeholder={lanMode ? 'Tu PIN (6 números)' : 'Tu PIN (6 números o más)'} value={form.ownerPin} onChange={set('ownerPin')} required />
                <IconInput icon={KeyRound} inputMode="numeric" type="password" maxLength={maxPin} placeholder="Repite tu PIN" value={form.ownerPin2} onChange={set('ownerPin2')} required />
                {lanMode && (
                    <div className="pt-1">
                        <IconInput
                            icon={ShieldCheck}
                            type="password"
                            maxLength={32}
                            placeholder="Clave Maestra de respaldo (opcional, mín. 6 caracteres)"
                            value={form.masterKey}
                            onChange={set('masterKey')}
                            data-testid="lan-create-master-key"
                        />
                        <p className="text-[11px] text-slate-400 mt-1 px-1">
                            Te servirá para entrar si olvidas tu PIN. También puedes configurarla después en Configuración → Usuarios.
                        </p>
                    </div>
                )}
                <button className={BTN} disabled={busy} type="submit">{busy && <Loader2 className="animate-spin" size={18} />}Crear negocio</button>
            </form>
        </NubeShell>
    );
}

/** «Este equipo es…»: nombre, si es caja o solo consulta, y sede. */
const lastSeen = (iso) => {
    if (!iso) return 'Sin conexión registrada';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `Última conexión: ${d.toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' })}`;
};

export function RegisterDeviceScreen({ account, sedes, devices = [], license = null, onRevoke, onRebind = null, onSubmit, busy, error, onBack }) {
    const [label, setLabel] = useState('Caja');
    const [role, setRole] = useState('caja');
    const [sedeId, setSedeId] = useState(sedes?.[0]?.id ?? '');
    const [revoking, setRevoking] = useState(null);
    const submit = (e) => { e.preventDefault(); onSubmit({ label, role, sedeId: sedeId || null }); };
    const cajas = devices.filter((d) => d.role === 'caja').length;
    const cajasFull = Boolean(license?.max_cajas) && cajas >= license.max_cajas;
    const option = (value, Icon, title, text) => {
        const active = role === value;
        return (
            <button type="button" onClick={() => setRole(value)}
                className={`rounded-2xl border-2 p-3 sm:p-3.5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${active ? 'border-brand bg-brand-light shadow-xs' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'}`}>
                <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center mb-2 ${active ? 'bg-brand text-white' : 'bg-brand/10 text-brand'}`}>
                    <Icon size={18} />
                </div>
                <p className="font-black text-sm text-slate-800 dark:text-white leading-tight">{title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-snug">{text}</p>
            </button>
        );
    };
    return (
        <NubeShell title="Este equipo es…" onBack={onBack} subtitle={account ? `Lo vas a sumar a «${account.name}».` : undefined}>
            <NubeError message={error} />
            <form onSubmit={submit} className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    {option('caja', Monitor, 'Una caja', 'Vende y cobra. Cuenta para tu licencia.')}
                    {option('consulta', Smartphone, 'Solo consulta', 'Para el dueño. No ocupa caja.')}
                </div>
                <div>
                    <label htmlFor="nube-register-label" className="block text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                        Nombre de este equipo
                    </label>
                    <input id="nube-register-label" className={INPUT} placeholder="Ej. Caja del frente o Teléfono dueño" value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={40} />
                </div>
                {sedes?.length > 1 && (
                    <CustomSelect
                        value={sedeId}
                        onChange={setSedeId}
                        ariaLabel="Sede"
                        buttonClassName="!rounded-[12px] !border-slate-200 dark:!border-slate-700 !bg-white dark:!bg-slate-900 !px-3.5 !py-3 !text-sm !font-bold !text-slate-800 dark:!text-white !shadow-none"
                        options={sedes.map((s) => ({ value: s.id, label: s.name }))}
                    />
                )}
                {role === 'caja' && cajasFull && (() => {
                    const tierId = normalizePackageTier(license?.tier);
                    const tierLabel = tierId ? PACKAGE_TIERS[tierId].label : 'Tu licencia';
                    return (
                        <p className="text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-800/50 rounded-[12px] px-3.5 py-2.5 leading-relaxed" role="status" data-testid="nube-register-full">
                            {tierLabel} incluye {license.max_cajas} {license.max_cajas === 1 ? 'caja' : 'cajas'} y ya están en uso. {onRebind ? 'Reconecta una de abajo, desvincúlala o escríbenos por WhatsApp para ampliar tu paquete.' : 'Desvincula una de abajo o escríbenos por WhatsApp para ampliar tu paquete.'}
                        </p>
                    );
                })()}
                <button className={`${BTN} cursor-pointer`} disabled={busy} type="submit">{busy && <Loader2 className="animate-spin" size={18} />}Registrar este equipo</button>
            </form>

            {devices.length > 0 && (
                <section className="mt-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/55 dark:bg-slate-950/40 p-3.5 sm:p-4" data-testid="nube-register-devices">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <h2 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                            Equipos ya conectados{license?.max_cajas ? ` · ${cajas} de ${license.max_cajas} caja(s)` : ''}
                        </h2>
                    </div>
                    {onRebind && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
                            Si esta PC ya era una de estas cajas, pulsa <strong>Reconectar aquí</strong> en lugar de registrar otra.
                        </p>
                    )}
                    <ul className="space-y-2.5">
                        {devices.map((d) => (
                            <li key={d.id} className="flex flex-col gap-2.5 rounded-[14px] border border-slate-200/75 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs">
                                <div className="flex items-start gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-[10px] bg-brand/10 text-brand flex items-center justify-center shrink-0 mt-0.5">
                                        {d.role === 'caja' ? <Monitor size={18} /> : <Smartphone size={18} />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-black text-slate-800 dark:text-white break-words leading-snug">{describeDeviceLocation({ device: d }).device}</p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                            {d.role === 'caja' ? 'Caja' : 'Solo consulta'} · {lastSeen(d.last_seen_at)}
                                        </p>
                                    </div>
                                </div>
                                {(onRebind || onRevoke) && (
                                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                                        {onRebind && (
                                            <button type="button" disabled={busy} onClick={() => onRebind(d.id)}
                                                className="flex-1 justify-center inline-flex items-center gap-1.5 text-xs font-black text-brand bg-brand/10 hover:bg-brand/15 rounded-[10px] px-3 py-2 min-h-[40px] whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
                                                data-testid={`nube-rebind-${d.id}`}>
                                                Reconectar aquí
                                            </button>
                                        )}
                                        {onRevoke && (
                                            <button type="button" disabled={busy} onClick={() => setRevoking(d)}
                                                className="shrink-0 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 rounded-[10px] px-3 py-2 min-h-[40px] whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
                                                aria-label={`Desvincular ${d.label}`}>
                                                <Trash2 size={14} />Desvincular
                                            </button>
                                        )}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {revoking && (
                <ConfirmModal danger title={`¿Desvincular «${revoking.label}»?`} confirmLabel="Desvincular" onClose={() => setRevoking(null)}
                    message="Ese equipo deja de sincronizar y de vender con esta cuenta, y se cierra la sesión abierta en él. Libera su caja. Para volver a usarlo habrá que registrarlo otra vez."
                    onConfirm={async () => { await onRevoke(revoking.id); setRevoking(null); }} />
            )}
        </NubeShell>
    );
}

// ─── «¿Quién está operando?» ─────────────────────────────────────────────────

const titleCase = (s) => String(s || '').toLowerCase().split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Tarjeta 3D pulida de empleado: avatar flotante con profundidad, paleta unificada por rol y nombre en 2 líneas. */
export function NubeMemberCard({ member, onClick, avatarAccessory = null }) {
    const appRole = toAppRole(member.role);
    const visual = getRoleVisual(appRole);
    return (
        <button
            type="button"
            onClick={onClick}
            data-testid={`nube-member-${member.id}`}
            aria-label={`${member.display_name}, ${roleLabel(member.role)}`}
            className="cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-brand/30 rounded-3xl px-2 py-1 active:scale-95 transition-transform duration-200 min-w-[136px] sm:min-w-[152px]"
        >
            <CardContainer className="inter-var py-0">
                <CardBody className="relative group/card w-auto h-auto rounded-xl p-0 border-transparent bg-transparent">
                    <CardItem translateZ="85" rotateX={8} rotateZ={-3} className="w-full flex justify-center">
                        <div className="relative">
                            <div className="absolute inset-0 bg-black/20 rounded-3xl translate-y-4 translate-x-2 blur-xl" />
                            <div className={`absolute inset-0 rounded-2xl translate-y-2 translate-x-1 ${visual.depth}`} />
                            <div className="relative z-10">
                                <LoginAvatar user={{ nombre: member.display_name, rol: appRole }} showBadge />
                                <AvatarSeasonalAccessory accessory={avatarAccessory} />
                            </div>
                        </div>
                    </CardItem>
                    <CardItem translateZ="55" className="text-center w-full mt-6 space-y-1.5">
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-white drop-shadow-sm leading-snug line-clamp-2 break-words max-w-[10.5rem] mx-auto">
                            {titleCase(member.display_name)}
                        </h3>
                        <span className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-[0.14em] ${visual.pill}`}>
                            {roleLabel(member.role)}
                        </span>
                    </CardItem>
                </CardBody>
            </CardContainer>
        </button>
    );
}

function useNow(intervalMs = 15_000) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), intervalMs);
        return () => clearInterval(t);
    }, [intervalMs]);
    return now;
}

/** Hora y fecha discretas, en la misma píldora que la versión. */
function Clock() {
    const now = useNow();
    const time = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
    const date = now.toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short' });
    return (
        <span className="hidden sm:inline text-[11px] font-black text-slate-500 dark:text-slate-400 tracking-wider tabular-nums" data-testid="nube-clock">
            <span className="opacity-40 mr-2">|</span>{time} · <span className="capitalize">{date}</span>
        </span>
    );
}

const isElectronDesktop = () => typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
const isNativeMobileApp = () => Capacitor.isNativePlatform();
const isStandaloneApp = () => typeof window !== 'undefined'
    && (isElectronDesktop() || isNativeMobileApp() || Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true));
const isIOSDevice = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent || '');

/** Instalar como app (PWA): usa el aviso que guarda index.html en window.deferredInstallPrompt. */
function useInstallApp() {
    const [prompt, setPrompt] = useState(() => (typeof window !== 'undefined' ? window.deferredInstallPrompt : null) || null);
    const [standalone] = useState(isStandaloneApp);
    const electronDesktop = isElectronDesktop();
    useEffect(() => {
        const handler = (e) => { e.preventDefault(); window.deferredInstallPrompt = e; setPrompt(e); };
        window.addEventListener('beforeinstallprompt', handler);
        return () => window.removeEventListener('beforeinstallprompt', handler);
    }, []);
    const install = async () => {
        const ev = prompt || window.deferredInstallPrompt;
        if (!ev) return 'help';
        try {
            ev.prompt();
            const { outcome } = await ev.userChoice;
            if (outcome === 'accepted') { window.deferredInstallPrompt = null; setPrompt(null); }
        } catch { /* el navegador ya no lo permite */ }
        return 'done';
    };
    return { standalone, electronDesktop, nativeMobile: isNativeMobileApp(), install };
}

/** Elegir quién va a trabajar en este equipo: la pantalla de Bodega y Farmacia, en azul Nube. */
export function MemberPickerScreen({ status, members, onPick, onManage, onSignOutAccount, error }) {
    const loc = describeDeviceLocation(status);
    const { standalone, electronDesktop, nativeMobile, install } = useInstallApp();
    const [installHelp, setInstallHelp] = useState(false);
    const [confirmSignOut, setConfirmSignOut] = useState(false);
    const [desktopUpdate, setDesktopUpdate] = useState(null);

    useEffect(() => {
        const updater = getElectronUpdaterApi();
        if (!updater) return undefined;
        let cancelled = false;
        updater.getState?.().then((state) => {
            if (!cancelled && state) setDesktopUpdate(state);
        }).catch(() => {});
        const unsubscribe = updater.onStateChange?.((state) => {
            if (!cancelled && state) setDesktopUpdate(state);
        });
        return () => {
            cancelled = true;
            if (typeof unsubscribe === 'function') unsubscribe();
        };
    }, []);

    const [savedBusinessName, setSavedBusinessName] = useState(() => {
        try { return String(localStorage.getItem('business_name') || '').trim(); } catch { return ''; }
    });
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const refresh = (e) => {
            if (e?.detail?.key && e.detail.key !== 'business_name') return;
            try { setSavedBusinessName(String(localStorage.getItem('business_name') || '').trim()); } catch { /* noop */ }
        };
        window.addEventListener('app_storage_update', refresh);
        window.addEventListener('storage', refresh);
        return () => {
            window.removeEventListener('app_storage_update', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, []);

    const displayVersion = desktopUpdate?.currentVersion || import.meta.env.VITE_APP_VERSION;
    const displayBusinessName = savedBusinessName || loc.business;
    const chips = [
        displayBusinessName && { icon: Store, text: displayBusinessName, testId: 'nube-loc-business' },
        loc.sede && { icon: MapPin, text: loc.sede, testId: 'nube-loc-sede' },
        loc.device && { icon: status?.device?.role === 'consulta' ? Smartphone : Monitor, text: loc.device, testId: 'nube-loc-device' },
    ].filter(Boolean);

    const lanActive = isLanModeEnabled();
    const { theme: seasonalTheme, autoTheme, setSeasonalMode } = useSeasonalTheme();
    const showQuickSeasonalToggle = SEASONAL_THEMES_ENABLED && Boolean(seasonalTheme || autoTheme);
    return (
        <div className="fixed inset-0 z-[250] bg-canvas dark:bg-slate-950 text-slate-800 font-sans overflow-y-auto overflow-x-hidden flex min-h-full flex-col" data-testid="nube-member-picker">
            <SeasonalBackground theme={seasonalTheme} />

            <header className="w-full px-4 sm:px-6 pt-[max(0.875rem,env(safe-area-inset-top))] pb-2 flex items-center justify-between gap-2 z-30 shrink-0">
                <div className="flex items-center gap-2 px-2.5 py-1 bg-white/80 dark:bg-slate-100/10 border border-slate-200/80 dark:border-slate-100/10 rounded-xl backdrop-blur-md shadow-2xs">
                    {lanActive
                        ? <Wifi size={12} className="text-brand" strokeWidth={2.5} aria-hidden="true" />
                        : <Cloud size={12} className="text-brand" strokeWidth={2.5} aria-hidden="true" />}
                    <span data-testid="member-picker-version" className="text-[11px] font-black text-slate-600 dark:text-slate-300 tracking-wider">v{displayVersion}</span>
                    <Clock />
                </div>
                <div className="flex items-center gap-2">
                    {onSignOutAccount && (
                        <button type="button" data-testid="nube-signout-account"
                            onClick={() => setConfirmSignOut(true)}
                            className="flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 bg-white/85 dark:bg-slate-900/85 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900/50 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold rounded-2xl shadow-xs backdrop-blur-md active:scale-95 transition-all cursor-pointer"
                            title="Cerrar sesión de la nube y volver al login con correo y contraseña">
                            <LogOut size={14} strokeWidth={2.2} />
                            <span className="sm:hidden">Salir</span>
                            <span className="hidden sm:inline">Cerrar sesión</span>
                        </button>
                    )}
                    {!electronDesktop && !nativeMobile && (standalone ? (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-brand/10 border border-brand/20 text-brand text-[10px] font-extrabold uppercase tracking-wider rounded-xl shadow-sm">
                            <CheckCircle2 size={13} />
                            <span>App Instalada</span>
                        </div>
                    ) : (
                        <button type="button" data-testid="nube-install"
                            onClick={async () => { if ((await install()) === 'help') setInstallHelp(true); }}
                            className="flex items-center gap-2 px-3.5 py-1.5 sm:px-4 sm:py-2 bg-brand hover:bg-brand-dark active:scale-95 text-white text-xs font-bold rounded-2xl shadow-lg shadow-brand/20 transition-all cursor-pointer"
                            title="Instalar como aplicación en este dispositivo">
                            <Download size={14} strokeWidth={2.5} />
                            <span>Instalar App</span>
                        </button>
                    ))}
                </div>
            </header>

            <div className="relative z-10 flex flex-col items-center justify-center flex-1 px-4 sm:px-6 py-2 sm:py-6">
                <div className="text-center mb-8 sm:mb-14">
                    <div className="flex justify-center mb-4 sm:mb-6">
                        <NubeLogo className="h-16 sm:h-28 md:h-32 max-w-[270px] sm:max-w-none drop-shadow-md" />
                    </div>
                    <SeasonalGreetingPill theme={seasonalTheme} />
                    <h1 className="text-xl sm:text-3xl font-light tracking-[0.15em] text-slate-600 dark:text-slate-300">
                        ¿Quién está{' '}
                        <strong className="text-slate-900 dark:text-white font-bold">operando</strong>?
                    </h1>
                    {chips.length > 0 && (
                        <div className="mt-3 sm:mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] sm:text-xs font-bold text-slate-500 dark:text-slate-400">
                            {chips.map(({ icon: Icon, text, testId }, i) => (
                                <span key={testId} className="inline-flex items-center gap-1.5">
                                    {i > 0 && <span className="opacity-40 mr-1.5">•</span>}
                                    <Icon size={13} className="text-brand" />
                                    <span data-testid={testId} className={testId === 'nube-loc-business' ? 'capitalize' : ''}>{text}</span>
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {error && <div className="w-full max-w-md"><NubeError message={error} /></div>}

                {members.length ? (
                    <div className={members.length === 1
                        ? 'w-full flex justify-center max-w-[200px] mx-auto'
                        : 'w-full grid grid-cols-2 sm:flex sm:flex-row sm:flex-wrap sm:justify-center gap-4 sm:gap-6 max-w-[360px] sm:max-w-4xl mx-auto'}
                    >
                        {members.map((m) => (
                            <NubeMemberCard key={m.id} member={m} avatarAccessory={seasonalTheme?.avatarAccessory || null} onClick={() => onPick(m)} />
                        ))}
                    </div>
                ) : (
                    <div className="text-center space-y-3 max-w-xs">
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                            Todavía no hay empleados registrados en este equipo.
                        </p>
                        <button
                            type="button"
                            onClick={onManage}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                        >
                            <UserPlus size={14} />
                            <span>Agregar empleados</span>
                        </button>
                    </div>
                )}
            </div>

            <footer className="relative z-10 shrink-0 pb-8 px-4 w-full flex flex-col items-center">
                <section aria-label="Administración de la cuenta"
                    className="max-w-md w-full bg-white/95 dark:bg-slate-900/90 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm backdrop-blur-md transition-all">
                    <button type="button" onClick={onManage} data-testid="nube-manage" className="w-full flex items-center justify-between gap-2 text-left group cursor-pointer">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-2 rounded-xl bg-brand-light text-brand border border-brand/15 shadow-2xs shrink-0">
                                <KeyRound size={15} strokeWidth={2.4} />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-[11px] sm:text-xs font-black tracking-wide text-slate-800 dark:text-slate-200 uppercase leading-tight">Equipos y empleados</h2>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">Solo el dueño</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            {(() => {
                                const licSuspended = getNubeLicense()?.status === 'suspended';
                                return (
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-wider border whitespace-nowrap ${
                                        licSuspended
                                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60'
                                            : 'bg-brand-light text-brand border-brand/20'
                                    }`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${licSuspended ? 'bg-rose-500' : 'bg-brand'}`} />
                                        {licSuspended ? 'Suspendida' : (lanActive ? 'Red local' : 'En la nube')}
                                    </span>
                                );
                            })()}
                            <ChevronRight size={15} className="text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                        </div>
                    </button>
                </section>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-3 text-[11px] text-slate-500 dark:text-slate-400 font-medium tracking-wide max-w-sm">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <ScanBarcode size={12} className="text-brand/80 shrink-0" aria-hidden="true" />
                        PIN o carnet
                    </span>
                    <span className="opacity-40">•</span>
                    <button type="button" onClick={() => window.location.reload()} className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors inline-flex items-center gap-1 font-semibold cursor-pointer whitespace-nowrap">
                        <RotateCw size={10} strokeWidth={2.5} />Recargar
                    </button>
                    {showQuickSeasonalToggle && (
                        <>
                            <span className="opacity-40">•</span>
                            <button
                                type="button"
                                data-testid="seasonal-quick-toggle"
                                onClick={() => setSeasonalMode(seasonalTheme ? 'none' : 'auto')}
                                className="hover:text-slate-600 dark:hover:text-slate-300 transition-colors inline-flex items-center gap-1 font-semibold cursor-pointer"
                                title={seasonalTheme ? 'Ocultar adornos temporales en este equipo' : 'Activar plantilla temporal en este equipo'}
                            >
                                <Sparkles size={10} strokeWidth={2.5} className={seasonalTheme ? 'text-amber-500' : ''} />
                                {seasonalTheme ? 'Quitar plantilla' : 'Activar plantilla'}
                            </button>
                        </>
                    )}
                    {getElectronUpdaterApi() && (
                        <>
                            <span className="opacity-40">•</span>
                            <button
                                type="button"
                                data-testid="lan-check-updates-btn"
                                onClick={() => triggerManualUpdateCheck()}
                                className={desktopUpdate?.downloaded
                                    ? 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer hover:bg-emerald-500/25 transition-colors'
                                    : 'hover:text-slate-600 dark:hover:text-slate-300 transition-colors inline-flex items-center gap-1 font-semibold cursor-pointer'}
                            >
                                <Download size={10} strokeWidth={2.5} />
                                {desktopUpdate?.downloaded
                                    ? `Nueva v${desktopUpdate.availableVersion} lista`
                                    : (desktopUpdate?.status === 'downloading'
                                        ? `Descargando ${desktopUpdate.progressPercent || 0}%…`
                                        : 'Buscar actualizaciones')}
                            </button>
                        </>
                    )}
                </div>
            </footer>

            {confirmSignOut && (
                <ConfirmModal danger title="¿Cerrar sesión de la nube?" confirmLabel="Cerrar sesión" onClose={() => setConfirmSignOut(false)}
                    message={`Se cerrará la sesión de «${loc.business || 'esta cuenta'}» en este equipo para salir al inicio con correo y contraseña. Tus datos en la nube no se pierden; la copia local de este equipo se limpiará para no mezclar cuentas.`}
                    onConfirm={async () => { await onSignOutAccount(); setConfirmSignOut(false); }} />
            )}
            {installHelp && (
                <NubeModal title="Instalar la app en este equipo" onClose={() => setInstallHelp(false)} testId="nube-install-help">
                    {isIOSDevice() ? (
                        <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-2 list-decimal pl-5">
                            <li>Toca el botón <strong>Compartir</strong> de Safari (el cuadro con la flecha hacia arriba).</li>
                            <li>Elige <strong>Agregar a inicio</strong>.</li>
                            <li>Toca <strong>Agregar</strong>. La app quedará en tu pantalla de inicio.</li>
                        </ol>
                    ) : (
                        <ol className="text-sm text-slate-600 dark:text-slate-300 space-y-2 list-decimal pl-5">
                            <li>Abre el menú del navegador (<strong>⋮</strong> arriba a la derecha en Chrome o Edge).</li>
                            <li>Elige <strong>Instalar Precios al Día</strong> o <strong>Instalar app</strong>.</li>
                            <li>Si no aparece, busca el ícono de instalar en la barra de direcciones.</li>
                        </ol>
                    )}
                </NubeModal>
            )}
        </div>
    );
}

// ─── Panel del dueño ─────────────────────────────────────────────────────────

/**
 * Panel del dueño: equipos (renombrar, expulsar), empleados (agregar, editar, cambiar PIN,
 * desactivar) y su propio PIN. Las acciones de los modales lanzan si fallan (el modal muestra el error).
 */
const ACTION_BTN = 'inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[44px] rounded-xl bg-slate-100/90 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-brand text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40';

export function ManagePanel({
    license, devices, members, summary, currentDeviceId, liveDeviceIds = null, onRename, onRevoke, onSaveMember, onSetOwnerPin,
    masterKeyStatus = null, onSaveMasterKey = null,
    onRefresh, refreshing = false, updatedAt, stale = false, paused = false,
    onImport, importInfo, onOpenLanPairing, onChangeLanServer = null, isMasterDevice = false, onClose, busy, error,
}) {
    const [modal, setModal] = useState(null);
    const close = () => setModal(null);
    const done = (fn) => async (...args) => { await fn(...args); close(); };
    const cajas = devices.filter((d) => d.role === 'caja').length;
    const maxCajas = Math.max(1, Number(license?.max_cajas) || 1);
    const [section, setSection] = useState('resumen');
    const [actionsFor, setActionsFor] = useState(null);
    const isTrial = license?.status === 'trial';
    const activeMembers = members.filter((m) => m.active !== false);
    const inactiveMembers = members.filter((m) => m.active === false);

    const tabs = [
        { id: 'resumen', label: 'Resumen' },
        { id: 'equipos', label: 'Equipos', count: devices.length },
        { id: 'empleados', label: 'Empleados', count: activeMembers.length },
    ];
    const handleTabKey = (event, index) => {
        const next = {
            ArrowRight: (index + 1) % tabs.length,
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setSection(tabs[next].id);
        event.currentTarget.parentElement.children[next].focus();
    };

    const memberRow = (m) => {
        const inactive = m.active === false;
        const hasNoPin = m.role !== 'dueno' && m.pin_length === null;
        const visual = getRoleVisual(toAppRole(m.role));
        const badgeCls = inactive
            ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
            : visual.pill;
        return (
            <li key={m.id} className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border bg-white dark:bg-slate-900 px-3.5 py-3 shadow-xs transition-colors ${inactive ? 'border-dashed border-slate-200 dark:border-slate-700 opacity-75' : 'border-slate-200/75 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'}`}>
                <div className="flex items-center gap-3 flex-1 min-w-0">
                    <LoginAvatar user={{ nombre: m.display_name, rol: toAppRole(m.role) }} size="sm" />
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-black text-slate-800 dark:text-white truncate">{titleCase(m.display_name)}</p>
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide ${badgeCls}`}>
                                {roleLabel(m.role)}
                            </span>
                            {hasNoPin && (
                                <span
                                    data-testid="member-no-pin-badge"
                                    title="Entra con solo tocar su nombre, sin clave"
                                    className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-xs font-extrabold text-amber-800 dark:text-amber-300"
                                >
                                    Sin PIN
                                </span>
                            )}
                            {inactive && (
                                <span className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-bold text-slate-500">
                                    Desactivado
                                </span>
                            )}
                        </div>
                    </div>
                </div>
                {m.role === 'dueno' ? (
                    onSetOwnerPin && (
                        <button type="button" disabled={busy} onClick={() => setModal({ kind: 'ownerpin' })} data-testid="nube-owner-pin"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl bg-brand/10 hover:bg-brand/15 text-brand text-xs font-black cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 shrink-0">
                            <KeyRound size={14} />Mi PIN
                        </button>
                    )
                ) : (
                    <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                        {!inactive && (
                            <>
                                <button type="button" disabled={busy} className={ACTION_BTN} title="Cambiar PIN" aria-label={`Cambiar PIN de ${m.display_name}`}
                                    onClick={() => setModal({ kind: 'pin', member: m })}>
                                    <KeyRound size={14} aria-hidden="true" />
                                    <span>PIN</span>
                                </button>
                                <button type="button" disabled={busy} className={ACTION_BTN} title="Editar" aria-label={`Editar a ${m.display_name}`}
                                    onClick={() => setModal({ kind: 'edit', member: m })}>
                                    <Pencil size={14} aria-hidden="true" />
                                    <span>Editar</span>
                                </button>
                            </>
                        )}
                        {inactive ? (
                            <button type="button" disabled={busy}
                                className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] rounded-xl text-xs font-bold disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-brand bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300"
                                aria-label={`Reactivar a ${m.display_name}`}
                                onClick={() => setModal({ kind: 'toggle', member: m })}>
                                <UserCheck size={16} aria-hidden="true" /> Reactivar
                            </button>
                        ) : (
                            <div className="relative"
                                onBlur={(event) => {
                                    if (!event.currentTarget.contains(event.relatedTarget)) setActionsFor(null);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key !== 'Escape' || actionsFor !== m.id) return;
                                    event.stopPropagation();
                                    setActionsFor(null);
                                    event.currentTarget.firstElementChild.focus();
                                }}>
                                <button type="button" disabled={busy} className={`${ACTION_BTN} min-w-[44px]`}
                                    aria-label={`Más opciones de ${m.display_name}`} aria-expanded={actionsFor === m.id}
                                    onClick={(event) => {
                                        event.currentTarget.focus();
                                        setActionsFor(actionsFor === m.id ? null : m.id);
                                    }}>
                                    <span aria-hidden="true" className="tracking-widest">•••</span>
                                </button>
                                {actionsFor === m.id && (
                                    <button type="button" disabled={busy} aria-label={`Desactivar a ${m.display_name}`}
                                        className="absolute right-0 bottom-full mb-1 z-10 flex items-center gap-2 px-4 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950 text-sm font-bold focus-visible:ring-2 focus-visible:ring-rose-400"
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => {
                                            setActionsFor(null);
                                            setModal({ kind: 'toggle', member: m });
                                        }}>
                                        <UserX size={16} aria-hidden="true" />Desactivar
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </li>
        );
    };

    return (
        <NubeShell title="Equipos y empleados" onBack={onClose} wide>
            <NubeError message={error} />

            <div role="tablist" aria-label="Administración" className="grid grid-cols-[auto_auto_auto] sm:grid-cols-3 my-4 rounded-xl bg-slate-100 dark:bg-slate-950 p-1">
                {tabs.map(({ id, label, count }, index) => (
                    <button key={id} type="button" role="tab" data-testid={`manage-${id}`} id={`manage-tab-${id}`}
                        aria-selected={section === id} aria-controls={`manage-panel-${id}`}
                        tabIndex={section === id ? 0 : -1} onKeyDown={(event) => handleTabKey(event, index)}
                        onClick={() => setSection(id)}
                        className={`inline-flex flex-wrap items-center justify-center gap-1 sm:gap-2 min-h-[44px] px-1 rounded-lg text-xs sm:text-sm font-bold transition-colors focus-visible:ring-2 focus-visible:ring-brand ${section === id
                            ? 'bg-white dark:bg-slate-800 text-brand shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:text-brand'}`}>
                        {label}
                        {count !== undefined && <span className="rounded-full bg-slate-500/10 px-1.5 text-xs tabular-nums">{count}</span>}
                    </button>
                ))}
            </div>

            <ManageStatus paused={paused || busy || Boolean(modal)} devices={devices} summary={summary} liveDeviceIds={liveDeviceIds}
                currentDeviceId={currentDeviceId} onRefresh={onRefresh} refreshing={refreshing}
                updatedAt={updatedAt} stale={stale} section={section} onReview={() => setSection('equipos')} />

            {license && (section === 'equipos' || license.status === 'suspended') && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-4 px-1 text-sm text-slate-600 dark:text-slate-300">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {cajas} de {maxCajas} {maxCajas === 1 ? 'caja' : 'cajas'} en uso
                        </span>
                        <span className={license.status === 'suspended' ? 'font-bold text-rose-700 dark:text-rose-300' : ''}>
                            {isTrial ? 'Prueba' : license.status === 'active'
                                ? (license.expires_at ? 'Licencia activa' : 'Licencia permanente')
                                : license.status === 'suspended' ? 'Licencia suspendida' : license.status}
                        </span>
                    </p>
                    {onOpenLanPairing && (
                        <button type="button" disabled={busy} data-testid="lan-open-license"
                            onClick={() => onOpenLanPairing('licencia')}
                            className="ml-auto inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-brand bg-brand/10 hover:bg-brand/15 text-xs font-bold focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50">
                            <KeyRound size={15} aria-hidden="true" />
                            {isTrial ? 'Activar licencia' : 'Ver licencia'}
                        </button>
                    )}
                    {cajas >= maxCajas && onOpenLanPairing && license.status !== 'suspended' && (
                        <p className="basis-full text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            Límite de cajas alcanzado. Puedes reconectar una caja existente o vincular un equipo de consulta.
                        </p>
                    )}
                </div>
            )}

            {tabs.map(({ id }) => (
                <div key={id} role="tabpanel" aria-labelledby={`manage-tab-${id}`} id={`manage-panel-${id}`}
                    tabIndex={0} hidden={section !== id} className="focus-visible:ring-2 focus-visible:ring-brand rounded-xl">
                    {section === id && id === 'resumen' && (
                        <DaySummary rows={summary} devices={devices} liveDeviceIds={liveDeviceIds}
                            currentDeviceId={currentDeviceId} stale={stale} updatedAt={updatedAt} />
                    )}
                    {section === id && id === 'equipos' && (
                        <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/55 dark:bg-slate-950/40 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div className="flex items-center gap-2">
                                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">Equipos</h2>
                                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[11px] font-black text-slate-600 dark:text-slate-300 tabular-nums">
                                        {devices.length}
                                    </span>
                                </div>
                                {onOpenLanPairing && (
                                    <button type="button" disabled={busy || license?.status === 'suspended'} onClick={onOpenLanPairing} data-testid="lan-open-pairing"
                                        title={license?.status === 'suspended' ? 'Licencia suspendida · Reactívala para conectar nuevas cajas' : undefined}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl bg-brand/10 hover:bg-brand/15 text-brand text-xs font-black cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                                        <QrCode size={14} />Conectar caja
                                    </button>
                                )}
                            </div>
                            {devices.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                                    Aún no hay equipos vinculados. Usa «Conectar caja» para enlazar otro dispositivo.
                                </p>
                            ) : (
                                <ul className="space-y-2">
                                    {devices.map((d) => {
                                        const isThis = d.id === currentDeviceId;
                                        const dayRow = stale ? null : rowForDevice(summary, d);
                                        const isOpen = Boolean(dayRow?.caja_abierta);
                                        const shiftDay = isOpen && dayKeyInTz(dayRow.apertura_turno);
                                        const prior = shiftDay && shiftDay < dayKeyInTz(new Date());
                                        const customLabel = String(d.label || '').trim();
                                        const displayTitle = customLabel || (d.caja_letter ? `Caja ${d.caja_letter}` : 'Equipo de consulta');
                                        const receiptLabel = d.role === 'caja' && d.caja_letter ? `Recibos #${d.caja_letter}` : null;
                                        const roleStatus = d.role === 'caja'
                                            ? (dayRow ? (isOpen ? (prior ? 'Turno abierto desde otro día' : 'Caja de ventas · Turno abierto') : 'Caja de ventas · Cerrada') : 'Caja de ventas')
                                            : 'Equipo de consulta';
                                        return (
                                            <li key={d.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-slate-200/75 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors">
                                                <div className="flex items-start gap-3 flex-1 min-w-0">
                                                    <div className="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                                                        {d.role === 'caja' ? <Monitor size={18} /> : <Smartphone size={18} />}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <p className="text-sm font-black text-slate-800 dark:text-white break-words">
                                                                {displayTitle}
                                                            </p>
                                                            {isThis && (
                                                                <span className="inline-flex items-center rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                                                                    Este equipo
                                                                </span>
                                                            )}
                                                            {isThis && isMasterDevice && (
                                                                <span
                                                                    data-testid="device-master-badge"
                                                                    className="inline-flex items-center gap-1 rounded-full bg-brand/10 border border-brand/25 px-2 py-0.5 text-xs font-extrabold text-brand dark:text-brand"
                                                                >
                                                                    <Server size={11} strokeWidth={2.5} aria-hidden="true" />
                                                                    Caja Principal
                                                                </span>
                                                            )}
                                                            {stale || !Array.isArray(liveDeviceIds) ? (
                                                                <span data-testid={`device-live-${d.id}`}
                                                                    className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 text-xs font-bold">
                                                                    Sin verificar
                                                                </span>
                                                            ) : (() => {
                                                                const online = isThis || liveDeviceIds.includes(d.id);
                                                                return (
                                                                    <span
                                                                        data-testid={`device-live-${d.id}`}
                                                                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold ${
                                                                            online
                                                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                                                                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                                                                        }`}
                                                                    >
                                                                        <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                                                                        {online ? 'En línea' : 'Sin señal'}
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>
                                                        <div className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                            <span>{roleStatus}</span>
                                                            {receiptLabel && (
                                                                <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                                                                    {receiptLabel}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                                                    <button type="button" disabled={busy} onClick={() => setModal({ kind: 'rename', device: d })}
                                                        className="px-3 py-1.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                                                        Renombrar
                                                    </button>
                                                    {!isThis && (
                                                        <button type="button" disabled={busy || refreshing} aria-label={`Expulsar a ${displayTitle}`} title="Expulsar equipo" onClick={async () => {
                                                            const snapshot = onRefresh ? await onRefresh() : { summary, liveDeviceIds, stale };
                                                            const warning = removalWarning(d, snapshot);
                                                            setModal({ kind: warning ? 'reviewRemoval' : 'revoke', device: d, warning });
                                                        }}
                                                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[44px] rounded-xl bg-rose-50/80 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/40">
                                                            <Trash2 size={14} aria-hidden="true" />
                                                            <span>Expulsar</span>
                                                        </button>
                                                    )}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </section>
                    )}
                    {section === id && id === 'empleados' && (
                        <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/55 dark:bg-slate-950/40 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div className="flex items-center gap-2">
                                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">Empleados</h2>
                                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[11px] font-black text-slate-600 dark:text-slate-300 tabular-nums">
                                        {activeMembers.length}
                                    </span>
                                </div>
                                <button type="button" disabled={busy || license?.status === 'suspended'} onClick={() => setModal({ kind: 'create' })} data-testid="nube-manage-add"
                                    title={license?.status === 'suspended' ? 'Licencia suspendida · Reactívala para agregar empleados' : undefined}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black shadow-sm shadow-brand/20 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                                    <UserPlus size={14} />Agregar
                                </button>
                            </div>
                            <ul className="space-y-2">{activeMembers.map(memberRow)}</ul>
                            {inactiveMembers.length > 0 && (
                                <>
                                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-4 mb-2">Desactivados</p>
                                    <ul className="space-y-2">{inactiveMembers.map(memberRow)}</ul>
                                </>
                            )}
                        </section>
                    )}
                </div>
            ))}

            {section === 'resumen' && <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch mt-5">
                {onSaveMasterKey && (
                    <div className="rounded-2xl border border-amber-200/90 dark:border-amber-800/60 bg-gradient-to-br from-amber-50/90 to-orange-50/40 dark:from-amber-950/30 dark:to-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5" data-testid="lan-manage-master-key">
                        <div className="flex items-start gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                                <ShieldCheck size={18} />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-xs font-black text-slate-800 dark:text-white">Clave Maestra de Emergencia</p>
                                    <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${masterKeyStatus?.isCustom ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                                        {masterKeyStatus?.isCustom ? 'Personalizada' : 'Clave inicial'}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    Permite entrar como dueño o cambiar tu PIN desde la pantalla de inicio si lo olvidas.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => setModal({ kind: 'masterkey' })}
                            data-testid="lan-manage-master-key-btn"
                            className="shrink-0 px-4 py-2 min-h-[44px] rounded-xl bg-white dark:bg-slate-800 border border-amber-300/80 dark:border-amber-700/70 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs font-black shadow-xs cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50"
                        >
                            {masterKeyStatus?.isCustom ? 'Cambiar' : 'Configurar'}
                        </button>
                    </div>
                )}

                {onChangeLanServer && (
                    <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5" data-testid="lan-change-role-card">
                        <div className="flex items-start gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                                <Server size={18} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-black text-slate-800 dark:text-white">
                                    Rol de este equipo en la red local
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    {isMasterDevice
                                        ? 'Ahora funciona como Caja Principal (servidor). Puedes volver a elegir si será Principal o Caja adicional sin borrar tus datos.'
                                        : 'Ahora está conectado a una Caja Principal. Puedes cambiar de servidor o volver a elegir el rol de este equipo.'}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            disabled={busy}
                            data-testid="lan-change-role-btn"
                            onClick={() => setModal({ kind: 'changeLanServer' })}
                            className="shrink-0 px-4 py-2 min-h-[44px] rounded-xl bg-white dark:bg-slate-800 border border-rose-300/80 dark:border-rose-800/70 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-rose-700 dark:text-rose-300 text-xs font-black shadow-xs cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50"
                        >
                            {isMasterDevice ? 'Cambiar rol de esta PC' : 'Cambiar Caja Principal'}
                        </button>
                    </div>
                )}

                {onImport && (
                    <div className="lg:col-span-2">
                        {importInfo && <p className="text-sm font-bold text-brand bg-brand-light rounded-xl px-3.5 py-2.5 mb-3" role="status">{importInfo}</p>}
                        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                            <div className="flex items-start gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                                    <Upload size={18} />
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">Traer datos de Precios al Día (fusionar catálogo)</h2>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                        Sube el archivo de «Exportar respaldo» para <strong>fusionar y actualizar</strong> productos, clientes, proveedores, métodos de pago y categorías (no duplica los que ya existen ni borra ventas ni empleados). <strong>Atención:</strong> el stock actual se ajusta al del archivo y se cargan las deudas/saldos iniciales. Antes de aplicar verás un resumen para confirmar.
                                    </p>
                                    {onOpenLanPairing && (
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                            ¿Quieres reemplazar por completo la base de la Caja Principal (incluyendo ventas y equipo)? Usa <strong>Red Local → Respaldos</strong>.
                                        </p>
                                    )}
                                </div>
                            </div>
                            <label className="focus-within:ring-2 focus-within:ring-brand shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white dark:bg-slate-800 hover:bg-brand hover:text-white border border-slate-200 dark:border-slate-700 hover:border-brand text-slate-700 dark:text-slate-200 text-xs font-black shadow-xs cursor-pointer transition-colors">
                                <Upload size={15} />Elegir archivo de respaldo
                                <input type="file" accept=".json,application/json" className="sr-only" disabled={busy}
                                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(f); }} />
                            </label>
                        </div>
                    </div>
                )}
                </div>

                <SeasonalThemeSelector />
            </>}

            {modal?.kind === 'create' && (
                <MemberFormModal roles={['cajero', 'inventario', 'administrador']} onClose={close} onSubmit={done(onSaveMember)} />
            )}
            {modal?.kind === 'edit' && (
                <MemberFormModal member={modal.member} roles={['cajero', 'inventario', 'administrador']} onClose={close} onSubmit={done(onSaveMember)} />
            )}
            {modal?.kind === 'pin' && (
                <PinChangeModal title={`PIN de ${modal.member.display_name}`} role={modal.member.role} onClose={close}
                    subtitle="Dale el PIN nuevo en persona. Vale en todas las cajas."
                    onSubmit={done(({ pin }) => onSaveMember({ id: modal.member.id, name: modal.member.display_name, role: modal.member.role, pin }))} />
            )}
            {modal?.kind === 'ownerpin' && (
                <PinChangeModal title="Tu PIN de dueño" role="dueno" onClose={close}
                    subtitle="Úsalo si olvidaste tu PIN o quieres cambiarlo. También te desbloquea."
                    onSubmit={done(({ pin }) => onSetOwnerPin(pin))} />
            )}
            {modal?.kind === 'masterkey' && onSaveMasterKey && (
                <MasterKeyConfigModal
                    isCustom={Boolean(masterKeyStatus?.isCustom)}
                    onClose={close}
                    onSubmit={done((payload) => onSaveMasterKey(payload))}
                />
            )}
            {modal?.kind === 'toggle' && (
                <ConfirmModal danger={modal.member.active !== false}
                    title={modal.member.active === false ? `¿Reactivar a ${modal.member.display_name}?` : `¿Desactivar a ${modal.member.display_name}?`}
                    message={modal.member.active === false
                        ? 'Podrá volver a entrar con su PIN de antes.'
                        : 'Ya no podrá entrar en ninguna caja y se cierra su sesión si está abierta. Sus ventas quedan en el historial.'}
                    confirmLabel={modal.member.active === false ? 'Reactivar' : 'Desactivar'} onClose={close}
                    onConfirm={done(() => onSaveMember({ id: modal.member.id, name: modal.member.display_name, role: modal.member.role, active: modal.member.active === false }))} />
            )}
            {modal?.kind === 'rename' && (
                <TextPromptModal title="Renombrar equipo" label="Nombre del equipo" initial={modal.device.label} onClose={close}
                    onSubmit={done((label) => onRename(modal.device.id, label))} />
            )}
            {modal?.kind === 'reviewRemoval' && (
                <NubeModal title="Revisa el equipo antes de expulsarlo" onClose={close}>
                    <p className="font-bold break-words">{modal.device.label} · {modal.warning}</p>
                    <p className="my-3 text-sm">Reconecta el equipo y comprueba que se recibieron las ventas pendientes. Si tiene un turno abierto, ciérralo antes de continuar.</p>
                    <button type="button" className={BTN} onClick={close}>Volver a equipos</button>
                    <button type="button" className="min-h-[44px] mt-2 w-full text-sm font-bold text-rose-700 dark:text-rose-300"
                        onClick={() => setModal({ ...modal, kind: 'revoke' })}>No puedo recuperarlo · continuar</button>
                </NubeModal>
            )}
            {modal?.kind === 'revoke' && (
                <ConfirmModal danger title={`¿Expulsar «${modal.device.label}»?`} confirmLabel={modal.warning ? 'Asumo el riesgo y autorizo la expulsión' : 'Expulsar'} onClose={close}
                    message={`${modal.warning ? modal.warning + ' Los movimientos pendientes podrían quedar sin recibir. ' : ''}Perderá el acceso. Para volver a usarlo habrá que registrarlo otra vez.`}
                    onConfirm={done(() => onRevoke(modal.device.id))} />
            )}
            {modal?.kind === 'changeLanServer' && onChangeLanServer && (
                <ConfirmModal
                    danger
                    title={isMasterDevice ? '¿Cambiar el rol de esta Caja Principal?' : '¿Desconectar de la Caja Principal actual?'}
                    confirmLabel={isMasterDevice ? 'Cambiar rol de esta PC' : 'Cambiar servidor'}
                    onClose={close}
                    message={isMasterDevice
                        ? 'Esta PC dejará de actuar como Caja Principal y las demás cajas perderán conexión hasta que vuelvas a activarla. Tus ventas, productos y clientes NO se borran.'
                        : 'Esta PC volverá a la pantalla de conexión para que elijas otra Caja Principal o la configures como Principal. Asegúrate de no tener ventas pendientes por subir.'}
                    onConfirm={done(() => onChangeLanServer())}
                />
            )}
        </NubeShell>
    );
}

const usd = (n) => `$${(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const DAY_TZ = 'America/Caracas';

function dayKeyInTz(dateInput) {
    try {
        const d = dateInput ? new Date(dateInput) : new Date();
        if (Number.isNaN(d.getTime())) return null;
        return new Intl.DateTimeFormat('en-CA', { timeZone: DAY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch {
        return null;
    }
}

function formatActivityStamp(ts, todayKey) {
    if (!ts) return 'Sin registros';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Sin registros';
    const key = dayKeyInTz(d);
    const time = d.toLocaleTimeString('es-VE', { timeZone: DAY_TZ, hour: '2-digit', minute: '2-digit' });
    if (key && todayKey && key === todayKey) return `Hoy ${time}`;
    const day = d.toLocaleDateString('es-VE', { timeZone: DAY_TZ, day: '2-digit', month: 'short' });
    return `${day} ${time}`;
}

/** F5: hoy en todas las cajas, por sede y en total (lo calcula el servidor). */
export function DaySummary({ rows, devices = [], liveDeviceIds = null, currentDeviceId = null, stale = false, updatedAt }) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const total = rows.reduce((t, r) => ({
        ventas: t.ventas + Number(r.ventas || 0), ventas_usd: t.ventas_usd + Number(r.ventas_usd || 0),
        cobros_usd: t.cobros_usd + Number(r.cobros_usd || 0), egresos_usd: t.egresos_usd + Number(r.egresos_usd || 0),
    }), { ventas: 0, ventas_usd: 0, cobros_usd: 0, egresos_usd: 0 });
    const matchDevice = (r) => (Array.isArray(devices)
        ? devices.find(d => r.device_id ? d.id === r.device_id : r.caja_letter && d.caja_letter === r.caja_letter)
        : null);
    const resolveCajaName = (r) => {
        const matched = matchDevice(r);
        const lbl = String(matched?.label || '').trim();
        return lbl || (r.caja_letter ? `Caja ${r.caja_letter}` : '—');
    };
    const isRowOffline = (r) => {
        if (stale || !Array.isArray(liveDeviceIds)) return false;
        const matched = matchDevice(r);
        const devId = r.device_id || matched?.id;
        if (!devId) return false;
        if (currentDeviceId && devId === currentDeviceId) return false;
        return !liveDeviceIds.includes(devId);
    };
    const reportDate = new Date(updatedAt ?? Date.now());
    const todayKey = dayKeyInTz(reportDate);
    const todayLabel = (() => {
        try {
            return new Intl.DateTimeFormat('es-VE', { timeZone: DAY_TZ, day: '2-digit', month: 'short', year: 'numeric' }).format(reportDate);
        } catch {
            return '';
        }
    })();
    const abiertas = rows.filter((r) => r.caja_abierta).map((r) => resolveCajaName(r));
    const hasPartialTotal = rows.some(isRowOffline);
    const unverified = stale || !Array.isArray(liveDeviceIds) || rows.some(r => !r.device_id && !matchDevice(r)?.id);
    const totalLabel = stale ? 'Último total recibido' : unverified ? 'Total sin verificar'
        : hasPartialTotal ? 'Total parcial' : 'Total confirmado';
    const previousShift = r => {
        const opened = r.caja_abierta && r.apertura_turno && dayKeyInTz(r.apertura_turno);
        return Boolean(opened && opened < todayKey);
    };
    const hasOpenFromPriorDay = rows.some(previousShift);
    const connection = (r) => unverified ? 'Sin verificar' : isRowOffline(r) ? 'Sin señal' : 'En línea';
    return (
        <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/55 dark:bg-slate-950/40 p-4 mb-5" data-testid="nube-day-summary">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">{stale ? 'Último resumen recibido' : 'Hoy en todas las cajas'}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {todayLabel ? `${todayLabel} · Hora de Venezuela` : 'Fecha actual · Hora de Venezuela'}
                        {hasOpenFromPriorDay ? ' · Un turno abierto puede venir de un día anterior.' : ''}
                    </p>
                </div>
                {abiertas.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-white">
                        <ClockIcon size={14} aria-hidden="true" />
                        Siguen abiertas: {abiertas.join(', ')}
                    </span>
                )}
            </div>
            {/* Móvil (< sm): tarjetas apiladas sin scroll horizontal */}
            {(() => {
                const showSedeCol = new Set(rows.map((r) => r.sede_name).filter(Boolean)).size > 1;
                return (
                <>
            <div className="sm:hidden space-y-2">
                {rows.map((r, idx) => {
                    const offline = isRowOffline(r);
                    const matched = matchDevice(r);
                    const lastTs = r.ultima_actividad || matched?.last_seen_at || null;
                    const lastLabel = formatActivityStamp(lastTs, todayKey);
                    const priorDayOpen = previousShift(r);
                    return (
                    <div key={r.device_id || r.caja_letter || idx} className={`rounded-xl border bg-white dark:bg-slate-900 p-3 space-y-2 ${offline ? 'border-amber-200 dark:border-amber-800/60' : 'border-slate-200/75 dark:border-slate-800'}`}>
                        <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                                <span className="inline-flex items-center gap-2 font-black text-xs text-slate-800 dark:text-white min-w-0">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${unverified ? 'bg-slate-400' : offline ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden="true" />
                                    <span className="break-words">{resolveCajaName(r)}{showSedeCol && r.sede_name ? ` · ${r.sede_name}` : ''}</span>
                                </span>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                                    <ClockIcon size={11} aria-hidden="true" />
                                    <span>Última actividad: {lastLabel}</span>
                                </p>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap justify-end max-w-[48%]">
                                {!offline && <span className="text-xs font-semibold">{connection(r)}</span>}
                                {offline && (
                                    <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                        Sin señal
                                    </span>
                                )}
                                <span className={`text-xs font-black px-2 py-0.5 rounded-full ${r.caja_abierta ? 'bg-sky-50 dark:bg-sky-950 text-sky-800 dark:text-sky-200' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                                    {r.caja_abierta ? (priorDayOpen ? 'Turno abierto (día ant.)' : 'Turno abierto') : 'Cerrada'}
                                </span>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5">
                                <span className="text-xs font-bold uppercase text-slate-500 block">Ventas</span>
                                <span className={`font-black ${offline ? 'text-amber-800 dark:text-amber-300' : 'text-slate-800 dark:text-white'}`}>{r.ventas ?? 0}</span>
                            </div>
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5">
                                <span className="text-xs font-bold uppercase text-slate-500 block">Vendido</span>
                                <span className={`font-black ${offline ? 'text-amber-800 dark:text-amber-300' : 'text-brand'}`}>{usd(r.ventas_usd)}</span>
                            </div>
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5">
                                <span className="text-xs font-bold uppercase text-slate-500 block">Cobros</span>
                                <span className="font-bold text-emerald-600">{usd(r.cobros_usd)}</span>
                            </div>
                            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5">
                                <span className="text-xs font-bold uppercase text-slate-500 block">Egresos</span>
                                <span className="font-bold text-rose-600">{usd(r.egresos_usd)}</span>
                            </div>
                        </div>
                    </div>
                    );
                })}
                <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-3 space-y-2 text-sm font-bold tabular-nums">
                    <strong>{totalLabel}</strong>
                    {['Ventas', 'Vendido', 'Cobros', 'Egresos'].map((label, i) => (
                        <div key={label} className="flex flex-wrap justify-between gap-1">
                            <span>{label}</span>
                            <span>{[total.ventas, usd(total.ventas_usd), usd(total.cobros_usd), usd(total.egresos_usd)][i]}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Escritorio (sm+): tabla comparativa completa */}
            <div className="hidden sm:block rounded-xl border border-slate-200/75 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-xs sm:text-[13px] tabular-nums">
                    <thead>
                        <tr className="bg-slate-50/90 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 text-left">
                            <th className="px-3 py-2.5">Caja</th>
                            <th className="px-3 py-2.5 text-center">Ventas</th>
                            <th className="px-3 py-2.5 text-right">Vendido</th>
                            <th className="px-3 py-2.5 text-right">Cobros</th>
                            <th className="px-3 py-2.5 text-right">Egresos</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r, idx) => {
                            const offline = isRowOffline(r);
                            const matched = matchDevice(r);
                            const lastTs = r.ultima_actividad || matched?.last_seen_at || null;
                            const lastLabel = formatActivityStamp(lastTs, todayKey);
                            const priorDayOpen = previousShift(r);
                            return (
                            <tr key={r.device_id || r.caja_letter || idx} className={`border-t border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition-colors ${offline ? 'bg-amber-50/40 dark:bg-amber-950/15 hover:bg-amber-50/70 dark:hover:bg-amber-950/25' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}`}>
                                <td className="px-3 py-2.5">
                                    <div className="flex items-center gap-2 flex-wrap font-bold">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${unverified ? 'bg-slate-400' : offline ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden="true" />
                                        <span>{resolveCajaName(r)}</span>
                                        {showSedeCol && r.sede_name && <span className="text-slate-400 font-medium">· {r.sede_name}</span>}
                                        {!offline && <span className="text-xs font-semibold">{connection(r)}</span>}
                                        {offline && (
                                            <span className="inline-flex items-center rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-800 px-2 py-0.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                                                Sin señal
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5 flex items-center gap-2 flex-wrap">
                                        <span>Última actividad: {lastLabel}</span>
                                        <span className="font-semibold">{!r.caja_abierta ? 'Cerrada' : priorDayOpen ? 'Turno abierto (día anterior)' : 'Turno abierto'}</span>
                                    </div>
                                </td>
                                <td className={`px-3 py-2.5 text-center font-semibold ${offline ? 'text-amber-800 dark:text-amber-300' : ''}`}>
                                    {r.ventas ?? 0}
                                </td>
                                <td className={`px-3 py-2.5 text-right font-semibold ${offline ? 'text-amber-800 dark:text-amber-300' : ''}`}>
                                    {usd(r.ventas_usd)}
                                    {offline && <span className="block text-xs font-normal text-amber-700 dark:text-amber-400">pendiente de señal</span>}
                                </td>
                                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">{usd(r.cobros_usd)}</td>
                                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">{usd(r.egresos_usd)}</td>
                            </tr>
                            );
                        })}
                        <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-700 font-black text-slate-900 dark:text-white">
                            <td className="px-3 py-2.5">
                                {totalLabel}
                            </td>
                            <td className="px-3 py-2.5 text-center">{total.ventas}</td>
                            <td className="px-3 py-2.5 text-right text-brand">{usd(total.ventas_usd)}</td>
                            <td className="px-3 py-2.5 text-right">{usd(total.cobros_usd)}</td>
                            <td className="px-3 py-2.5 text-right">{usd(total.egresos_usd)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
                </>
                );
            })()}
        </section>
    );
}
