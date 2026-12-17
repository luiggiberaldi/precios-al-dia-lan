/**
 * Pantalla de configuración de red local (LAN):
 *
 *   · En Electron sin rol elegido: permite escoger si esta PC será la Caja Principal
 *     (servidor del local) o una Caja adicional.
 *   · Para cajas adicionales (Electron, Android o navegador): busca servidores en la red
 *     o permite ingresar la dirección IP/puerto de la Caja Principal y probar la conexión.
 */
import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Monitor, Wifi, Server, Search, CheckCircle2, ArrowRight, Loader2, ArrowLeft, Globe, Download, Smartphone } from 'lucide-react';

const NativeLanDiscovery = Capacitor.isNativePlatform() ? registerPlugin('LanDiscovery') : null;
import { NubeShell, NubeError } from '../nube/NubeScreens';
import {
    DEFAULT_LAN_PORT,
    getElectronLanApi,
    getLanServerUrl,
    normalizeLanUrl,
    setLanServerId,
    setLanServerUrl,
} from './lanConfig';
import { probeLanServer } from './lanClient';
import {
    createCloudSupervisorClient,
    getLanCloudBridgeConfig,
    isPublicCloudWebHost,
    readLastCloudSupervisorCode,
    saveLastCloudSupervisorCode,
} from './cloudSupervisorClient';

function readCloudQueryFlag() {
    try {
        if (typeof window === 'undefined') return false;
        const param = new URLSearchParams(window.location.search).get('supervisor');
        return param === 'cloud' || isPublicCloudWebHost();
    } catch {
        return false;
    }
}

function readCloudQueryCode() {
    try {
        if (typeof window === 'undefined') return '';
        return String(new URLSearchParams(window.location.search).get('code') || '').trim().toUpperCase();
    } catch {
        return '';
    }
}

function readInstallQueryFlag() {
    try {
        if (typeof window === 'undefined') return false;
        return new URLSearchParams(window.location.search).get('install') === '1';
    } catch {
        return false;
    }
}

const isStandaloneDisplay = () => typeof window !== 'undefined'
    && (Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) || window.navigator?.standalone === true);
const isIosMobile = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');

function usePwaInstallPrompt(autoExpandHelp = false) {
    const [promptEvent, setPromptEvent] = useState(() => (typeof window !== 'undefined' ? window.deferredInstallPrompt : null) || null);
    const [standalone, setStandalone] = useState(isStandaloneDisplay);
    const [showHelp, setShowHelp] = useState(() => Boolean(autoExpandHelp && !(typeof window !== 'undefined' && window.deferredInstallPrompt)));

    useEffect(() => {
        const onBeforeInstall = (e) => {
            e.preventDefault();
            window.deferredInstallPrompt = e;
            setPromptEvent(e);
            setShowHelp(false);
        };
        const onInstalled = () => {
            window.deferredInstallPrompt = null;
            setPromptEvent(null);
            setStandalone(true);
            setShowHelp(false);
        };
        window.addEventListener('beforeinstallprompt', onBeforeInstall);
        window.addEventListener('appinstalled', onInstalled);
        return () => {
            window.removeEventListener('beforeinstallprompt', onBeforeInstall);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, []);

    const triggerInstall = async () => {
        const ev = promptEvent || (typeof window !== 'undefined' ? window.deferredInstallPrompt : null);
        if (!ev?.prompt) {
            setShowHelp((v) => !v);
            return;
        }
        try {
            await ev.prompt();
            const choice = await ev.userChoice;
            if (choice?.outcome === 'accepted') {
                if (typeof window !== 'undefined') window.deferredInstallPrompt = null;
                setPromptEvent(null);
                setStandalone(true);
            }
        } catch {
            setShowHelp(true);
        }
    };

    return {
        standalone,
        canPromptNatively: Boolean(promptEvent || (typeof window !== 'undefined' && window.deferredInstallPrompt)),
        showHelp,
        triggerInstall,
    };
}

export default function LanSetupScreen({ onConfigured, onCloudSupervisorLogin, initialError = null }) {
    const electronLan = getElectronLanApi();
    const envCloud = getLanCloudBridgeConfig();
    const [initialQueryCode] = useState(readCloudQueryCode);
    const [step, setStep] = useState(() => (electronLan ? 'role' : readCloudQueryFlag() ? 'cloud' : 'connect'));
    const [url, setUrl] = useState(() => getLanServerUrl() || '');
    const [discovered, setDiscovered] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(initialError);
    const [foundInfo, setFoundInfo] = useState(null);
    const [cloudForm, setCloudForm] = useState(() => ({
        url: envCloud.url || '',
        key: envCloud.key || '',
        code: initialQueryCode || readLastCloudSupervisorCode(),
        pin: '',
    }));
    const pwaInstall = usePwaInstallPrompt(readInstallQueryFlag());

    useEffect(() => {
        if (initialQueryCode) {
            saveLastCloudSupervisorCode(initialQueryCode);
        }
    }, [initialQueryCode]);

    const chooseMaster = async () => {
        setBusy(true);
        setError(null);
        try {
            const res = await electronLan.setMasterMode({ port: DEFAULT_LAN_PORT });
            if (!res?.ok || !res?.serverUrl) {
                throw new Error(res?.error || 'No se pudo iniciar el servidor local.');
            }
            if (typeof window !== 'undefined' && res.localAdminSecret) {
                window.__PDN_LAN_LOCAL_SECRET__ = res.localAdminSecret;
            }
            const clean = setLanServerUrl(res.serverUrl, 'master');
            onConfigured(clean, 'master');
        } catch (err) {
            setError(err?.message || 'No se pudo activar la Caja Principal.');
        } finally {
            setBusy(false);
        }
    };

    const canDiscoverLan = Boolean(electronLan?.discoverServers || NativeLanDiscovery);

    const discover = async () => {
        if (!canDiscoverLan) return;
        setBusy(true);
        setError(null);
        try {
            let list = [];
            if (electronLan?.discoverServers) {
                list = await electronLan.discoverServers();
            } else if (NativeLanDiscovery) {
                const res = await NativeLanDiscovery.discoverServers({ timeoutMs: 1200 });
                list = Array.isArray(res?.servers) ? res.servers : [];
            }
            const cleanList = Array.isArray(list) ? list : [];
            setDiscovered(cleanList);
            if (cleanList.length === 1 && cleanList[0]?.url) {
                setUrl((prev) => prev || cleanList[0].url);
            }
            if (!cleanList.length) {
                setError('No encontramos ninguna Caja Principal automáticamente. Escribe su dirección IP abajo.');
            }
        } catch (err) {
            setError(err?.message || 'No se pudo buscar en la red.');
        } finally {
            setBusy(false);
        }
    };

    const autoDiscoveredRef = useRef(false);
    const discoverRef = useRef(null);
    discoverRef.current = discover;

    useEffect(() => {
        if (step !== 'connect') {
            autoDiscoveredRef.current = false;
            return;
        }
        if (autoDiscoveredRef.current || !canDiscoverLan) return;
        autoDiscoveredRef.current = true;
        discoverRef.current?.();
    }, [step, canDiscoverLan]);

    const connectToUrl = async (rawTarget) => {
        setBusy(true);
        setError(null);
        setFoundInfo(null);
        try {
            const probe = await probeLanServer(rawTarget);
            setFoundInfo(probe);
            if (electronLan?.setClientMode) {
                await electronLan.setClientMode({ serverUrl: probe.baseUrl });
            }
            const clean = setLanServerUrl(probe.baseUrl, 'client');
            if (probe?.lanId) setLanServerId(probe.lanId);
            onConfigured(clean, 'client', probe);
        } catch (err) {
            setError(err?.message || 'No pudimos conectarnos a esa dirección.');
        } finally {
            setBusy(false);
        }
    };

    const connectCloudSupervisor = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const sup = createCloudSupervisorClient({ url: cloudForm.url, key: cloudForm.key });
            const session = await sup.login(cloudForm.code, cloudForm.pin);
            saveLastCloudSupervisorCode(cloudForm.code);
            onCloudSupervisorLogin?.({ ...session, key: cloudForm.key });
        } catch (err) {
            setError(err?.message || 'No se pudo entrar al Modo Supervisor por internet.');
        } finally {
            setBusy(false);
        }
    };

    if (step === 'cloud') {
        return (
            <NubeShell
                title="Modo Supervisor"
                subtitle="Consulta ventas, inventario y caja desde tu celular o PC usando el código de tu Caja Principal."
                onBack={() => { setError(null); setStep(electronLan ? 'role' : 'connect'); }}
            >
                <NubeError message={error} />
                <form onSubmit={connectCloudSupervisor} className="space-y-3.5" data-testid="lan-cloud-login-form">
                    {!envCloud.available && (
                        <div className="space-y-2.5">
                            <input
                                type="url"
                                required
                                value={cloudForm.url}
                                onChange={(e) => setCloudForm((f) => ({ ...f, url: e.target.value }))}
                                placeholder="URL de Supabase puente"
                                className="w-full rounded-[12px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-brand"
                            />
                            <input
                                type="text"
                                required
                                value={cloudForm.key}
                                onChange={(e) => setCloudForm((f) => ({ ...f, key: e.target.value }))}
                                placeholder="Llave anon pública"
                                className="w-full rounded-[12px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-brand"
                            />
                        </div>
                    )}
                    <div className="space-y-1.5">
                        <label htmlFor="lan-cloud-code-input" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Código del negocio
                        </label>
                        <input
                            id="lan-cloud-code-input"
                            type="text"
                            required
                            value={cloudForm.code}
                            onChange={(e) => setCloudForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                            placeholder="Ej. SUP-482910"
                            data-testid="lan-cloud-code-input"
                            className="w-full rounded-[12px] border-2 border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3.5 py-3 text-sm font-mono font-bold uppercase tracking-wide text-slate-800 dark:text-white placeholder:font-normal placeholder:text-slate-400 outline-none focus:bg-white focus:border-brand focus:ring-2 focus:ring-brand/15 transition-all"
                        />
                    </div>
                    <div className="space-y-1.5">
                        <label htmlFor="lan-cloud-pin-input" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            PIN de dueño (6 dígitos)
                        </label>
                        <input
                            id="lan-cloud-pin-input"
                            type="password"
                            inputMode="numeric"
                            required
                            minLength={6}
                            maxLength={6}
                            autoFocus={Boolean(cloudForm.code)}
                            value={cloudForm.pin}
                            onChange={(e) => setCloudForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                            placeholder="Ingresa tu PIN de 6 dígitos"
                            data-testid="lan-cloud-pin-input"
                            className="w-full rounded-[12px] border-2 border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3.5 py-3 text-sm font-bold text-slate-800 dark:text-white placeholder:font-normal placeholder:text-slate-400 outline-none focus:bg-white focus:border-brand focus:ring-2 focus:ring-brand/15 transition-all"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={busy || !cloudForm.url || !cloudForm.key || !cloudForm.code || cloudForm.pin.length !== 6}
                        data-testid="lan-cloud-login-submit"
                        className="w-full rounded-[12px] bg-brand hover:bg-brand-dark disabled:opacity-50 text-white font-black py-3.5 text-sm flex items-center justify-center gap-2 shadow-md shadow-brand/20 transition-all active:scale-[0.99]"
                    >
                        {busy ? <Loader2 size={18} className="animate-spin" /> : (
                            <>
                                <Globe size={16} />
                                <span>Entrar como Supervisor</span>
                            </>
                        )}
                    </button>
                    {!busy && (!cloudForm.code || cloudForm.pin.length !== 6) && (
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 text-center" data-testid="lan-cloud-login-hint">
                            {!cloudForm.code
                                ? 'Escribe el código de tu negocio para continuar.'
                                : `Faltan ${6 - cloudForm.pin.length} dígito${6 - cloudForm.pin.length === 1 ? '' : 's'} de tu PIN de dueño (son 6 dígitos).`}
                        </p>
                    )}
                </form>

                {!electronLan && !pwaInstall.standalone && (
                    <div
                        data-testid="lan-cloud-install-banner"
                        className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2"
                    >
                        <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="p-2 rounded-[10px] bg-brand-light text-brand shrink-0">
                                    <Smartphone size={15} />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-tight">
                                        Instalar en tu celular
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                        Acceso directo en 1 toque
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                data-testid="lan-cloud-install-btn"
                                onClick={pwaInstall.triggerInstall}
                                className="shrink-0 rounded-[10px] border border-brand/30 bg-brand-light/50 hover:bg-brand-light text-brand px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 transition-colors"
                            >
                                <Download size={13} />
                                {pwaInstall.canPromptNatively ? 'Instalar' : 'Cómo instalar'}
                            </button>
                        </div>
                        {pwaInstall.showHelp && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 rounded-[10px] px-3 py-2 leading-relaxed">
                                {isIosMobile()
                                    ? '1. Toca el botón Compartir (cuadro con flecha) en Safari. 2. Elige "Agregar a inicio".'
                                    : '1. Toca el menú (⋮) de Chrome arriba a la derecha. 2. Elige "Instalar aplicación" o "Agregar a pantalla principal".'}
                            </p>
                        )}
                    </div>
                )}
            </NubeShell>
        );
    }

    if (step === 'role' && electronLan) {
        return (
            <NubeShell
                title="Configurar Precios al Día"
                subtitle="Elige qué papel cumple esta computadora dentro del negocio."
            >
                <NubeError message={error} />
                <div className="space-y-3" data-testid="lan-role-picker">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={chooseMaster}
                        data-testid="lan-choose-master"
                        className="w-full text-left rounded-2xl border-2 border-brand/30 bg-brand-light/40 hover:border-brand p-4 transition-all flex items-start gap-3"
                    >
                        <div className="p-2.5 rounded-xl bg-brand text-white shrink-0">
                            {busy ? <Loader2 size={20} className="animate-spin" /> : <Server size={20} />}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="font-black text-slate-800 dark:text-white text-sm">
                                Esta PC es la Caja Principal (Servidor)
                            </p>
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                                Guarda el inventario, las ventas y los fiados de todo el local. Debe permanecer encendida mientras otras cajas vendan.
                            </p>
                        </div>
                    </button>

                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setError(null); setStep('connect'); }}
                        data-testid="lan-choose-client"
                        className="w-full text-left rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-brand p-4 transition-all flex items-start gap-3"
                    >
                        <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-brand shrink-0">
                            <Monitor size={20} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="font-black text-slate-800 dark:text-white text-sm">
                                Esta PC es una Caja adicional
                            </p>
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                                Se conecta por Wi-Fi o cable a la Caja Principal del local para compartir el mismo stock y clientes.
                            </p>
                        </div>
                    </button>
                </div>
            </NubeShell>
        );
    }

    return (
        <NubeShell
            title="Conectar a la Caja Principal"
            subtitle="Asegúrate de estar en el mismo Wi-Fi o cable de red que la Caja Principal."
            onBack={electronLan ? () => { setError(null); setStep('role'); } : undefined}
        >
            <NubeError message={error} />

            {canDiscoverLan && (
                <div className="mb-4">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={discover}
                        data-testid="lan-discover-btn"
                        className="w-full rounded-xl border-2 border-brand/30 bg-brand-light/40 hover:bg-brand-light text-brand font-black py-2.5 px-4 text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                        {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                        Buscar Caja Principal en la red
                    </button>

                    {discovered.length > 0 && (
                        <ul className="mt-3 space-y-2" data-testid="lan-discovered-list">
                            {discovered.map((srv) => (
                                <li key={srv.url}>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => connectToUrl(srv.url)}
                                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand px-3 py-2.5 text-left flex items-center justify-between gap-2"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-black text-slate-800 dark:text-white truncate">{srv.businessName}</p>
                                            <p className="text-xs text-slate-400 font-mono truncate">{srv.url}</p>
                                        </div>
                                        <Wifi size={16} className="text-brand shrink-0" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    connectToUrl(url);
                }}
                className="space-y-3"
                data-testid="lan-connect-form"
            >
                <label className="block text-xs font-bold text-slate-500">
                    Dirección de la Caja Principal (IP y puerto)
                </label>
                <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder={`Ej. 192.168.1.50:${DEFAULT_LAN_PORT}`}
                    data-testid="lan-server-url-input"
                    required
                    className="w-full rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm font-mono text-slate-800 dark:text-white outline-none focus:border-brand"
                />

                {foundInfo && (
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 rounded-xl px-3 py-2">
                        <CheckCircle2 size={15} />
                        <span>Conectado a {foundInfo.businessName || normalizeLanUrl(url)}</span>
                    </div>
                )}

                <button
                    type="submit"
                    disabled={busy || !url.trim()}
                    data-testid="lan-connect-submit"
                    className="w-full rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white font-black py-3 flex items-center justify-center gap-2 shadow-lg shadow-brand/20"
                >
                    {busy ? <Loader2 size={18} className="animate-spin" /> : (
                        <>
                            <span>Conectar</span>
                            <ArrowRight size={16} />
                        </>
                    )}
                </button>
            </form>

            {electronLan && (
                <>
                    <button
                        type="button"
                        onClick={() => setStep('role')}
                        className="w-full mt-3 py-2 text-xs font-bold text-slate-400 hover:text-slate-600 flex items-center justify-center gap-1"
                    >
                        <ArrowLeft size={13} /> Volver a elegir papel del equipo
                    </button>
                    <details
                        data-testid="lan-emergency-master-guide"
                        className="mt-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-left"
                    >
                        <summary className="text-xs font-black text-amber-900 dark:text-amber-200 cursor-pointer select-none">
                            ¿Se dañó tu Caja Principal? Activar esta PC como Principal de emergencia
                        </summary>
                        <ol className="mt-2 space-y-1 text-[11px] text-amber-900/90 dark:text-amber-200/90 list-decimal list-inside leading-relaxed">
                            <li>Toca <strong>Volver a elegir papel del equipo</strong> y selecciona <strong>Caja Principal</strong>.</li>
                            <li>Abre <strong>Equipos y empleados → Red Local → Respaldos</strong>.</li>
                            <li>Carga tu último archivo de respaldo (<code>respaldo-lan-….json.gz</code>) y conecta las demás cajas a esta PC.</li>
                        </ol>
                    </details>
                </>
            )}
            {onCloudSupervisorLogin && !electronLan && (
                <button
                    type="button"
                    data-testid="lan-open-cloud-supervisor"
                    onClick={() => { setError(null); setStep('cloud'); }}
                    className="w-full mt-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black text-brand hover:bg-brand-light/40 flex items-center justify-center gap-1.5"
                >
                    <Globe size={14} /> ¿Fuera del local? Entrar como Supervisor por internet
                </button>
            )}
            {!electronLan && (
                <p className="mt-3 text-center text-[11px] text-slate-400 dark:text-slate-500 leading-snug">
                    ¿Esta PC será tu Caja Principal? Ábrela desde el programa instalado en Windows.
                </p>
            )}
        </NubeShell>
    );
}
