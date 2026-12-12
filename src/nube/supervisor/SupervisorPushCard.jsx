/**
 * SupervisorPushCard.jsx — Tarjeta "Alertas en este teléfono" dentro de Control (PWA del Dueño).
 *
 * Permite activar alertas Web Push (incluso con la PWA cerrada en Android e iOS 16.4+),
 * elegir qué eventos recibir (Conteos, Anulaciones, Cierre de caja, Agotados) y enviar una prueba.
 */
import { useEffect, useState } from 'react';
import { Bell, BellOff, Send, Smartphone, CheckCircle2, AlertCircle } from 'lucide-react';
import {
    DEFAULT_SUPERVISOR_PUSH_PREFS,
    fetchPushServerStatus,
    getActivePushState,
    getPushEnvironmentSupport,
    readCloudSupervisorSession,
    sendTestSupervisorPush,
    subscribeSupervisorPush,
    unsubscribeSupervisorPush,
    updateSupervisorPushPrefs,
} from '../../services/supervisorPushService';
import { showToast } from '../../components/Toast';

const ALERT_OPTIONS = [
    {
        key: 'counts',
        label: 'Conteos de mercancía enviados',
        desc: 'Avisa al instante cuando un cajero termina un conteo para tu revisión.',
    },
    {
        key: 'voids',
        label: 'Anulaciones de venta',
        desc: 'Avisa cada vez que se anula un recibo en caja.',
    },
    {
        key: 'closures',
        label: 'Cierre de caja completado',
        desc: 'Resumen único al cerrar el turno con ventas y cuadre.',
    },
    {
        key: 'outOfStock',
        label: 'Producto recién agotado',
        desc: 'Avisa cuando un artículo llega a 0 tras una venta.',
    },
];

export default function SupervisorPushCard() {
    const [session] = useState(() => readCloudSupervisorSession());
    const [env] = useState(() => getPushEnvironmentSupport());
    const [serverReady, setServerReady] = useState(null);
    const [subscribed, setSubscribed] = useState(false);
    const [endpoint, setEndpoint] = useState('');
    const [prefs, setPrefs] = useState({ ...DEFAULT_SUPERVISOR_PUSH_PREFS });
    const [busy, setBusy] = useState(false);
    const [testing, setTesting] = useState(false);

    useEffect(() => {
        if (!session) return undefined;
        let cancelled = false;
        Promise.all([
            fetchPushServerStatus(),
            getActivePushState(session),
        ]).then(([srv, state]) => {
            if (cancelled) return;
            setServerReady(srv.configured);
            setSubscribed(state.subscribed);
            setEndpoint(state.endpoint);
            setPrefs(state.prefs);
        }).catch(() => {
            if (!cancelled) setServerReady(false);
        });
        return () => { cancelled = true; };
    }, [session]);

    // Solo aplica cuando el dueño está conectado a la PWA remota por internet.
    if (!session) return null;

    const handleEnable = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const next = await subscribeSupervisorPush(session, prefs);
            setSubscribed(next.subscribed);
            setEndpoint(next.endpoint);
            setPrefs(next.prefs);
            showToast('¡Alertas activadas en este teléfono!', 'success');
        } catch (err) {
            showToast(err?.message || 'No se pudieron activar las alertas', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleDisable = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const next = await unsubscribeSupervisorPush(session);
            setSubscribed(next.subscribed);
            setEndpoint(next.endpoint);
            showToast('Alertas desactivadas en este teléfono', 'info');
        } catch (err) {
            showToast(err?.message || 'No se pudieron desactivar las alertas', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleTogglePref = async (key) => {
        const nextPrefs = { ...prefs, [key]: !prefs[key] };
        setPrefs(nextPrefs);
        if (!subscribed) return;
        try {
            await updateSupervisorPushPrefs(session, nextPrefs);
            showToast('Preferencia guardada', 'success');
        } catch (err) {
            setPrefs(prefs);
            showToast(err?.message || 'No se pudo guardar la preferencia', 'error');
        }
    };

    const handleTest = async () => {
        if (testing || !endpoint) return;
        setTesting(true);
        try {
            await sendTestSupervisorPush(session, endpoint);
            showToast('Alerta de prueba enviada (revisa la barra superior)', 'success');
        } catch (err) {
            showToast(err?.message || 'No se pudo enviar la prueba', 'error');
        } finally {
            setTesting(false);
        }
    };

    return (
        <div
            data-testid="supervisor-push-card"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 space-y-3"
        >
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        subscribed
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                            : 'bg-brand-light text-brand'
                    }`}>
                        {subscribed ? <Bell size={18} /> : <BellOff size={18} />}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                Alertas en este teléfono
                            </h3>
                            {subscribed && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                                    <CheckCircle2 size={10} /> Activas
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Recibe avisos de conteos, anulaciones y cierres incluso con la app cerrada.
                        </p>
                    </div>
                </div>

                {env.supported && serverReady !== false && (
                    <div className="flex items-center gap-1.5 shrink-0">
                        {subscribed ? (
                            <>
                                <button
                                    type="button"
                                    data-testid="supervisor-push-test-btn"
                                    disabled={testing}
                                    onClick={handleTest}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-brand-light text-brand hover:bg-brand hover:text-white text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    <Send size={13} /> {testing ? 'Enviando…' : 'Probar'}
                                </button>
                                <button
                                    type="button"
                                    data-testid="supervisor-push-disable-btn"
                                    disabled={busy}
                                    onClick={handleDisable}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                    Desactivar
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                data-testid="supervisor-push-enable-btn"
                                disabled={busy || serverReady === null}
                                onClick={handleEnable}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                            >
                                <Bell size={14} /> {busy ? 'Activando…' : 'Activar alertas'}
                            </button>
                        )}
                    </div>
                )}
            </div>

            {env.needsIosInstall && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <Smartphone size={15} className="shrink-0 mt-0.5 text-amber-600" />
                    <div>
                        <p className="font-black">En iPhone primero instálala en tu pantalla de inicio:</p>
                        <p className="mt-0.5">1. Toca el botón <strong>Compartir</strong> abajo en Safari · 2. Elige <strong>Agregar a pantalla de inicio</strong> · 3. Ábrela desde el ícono y toca «Activar alertas».</p>
                    </div>
                </div>
            )}

            {!env.needsIosInstall && !env.supported && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-500 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>Este navegador no soporta alertas en segundo plano. Usa Chrome en Android o Safari en iPhone (iOS 16.4+).</span>
                </div>
            )}

            {env.supported && serverReady === false && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>Falta activar las llaves de alertas (VAPID) en Cloudflare para enviar avisos en segundo plano.</span>
                </div>
            )}

            {env.supported && serverReady !== false && (
                <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {ALERT_OPTIONS.map((opt) => {
                        const on = Boolean(prefs[opt.key]);
                        return (
                            <button
                                key={opt.key}
                                type="button"
                                data-testid={`supervisor-push-pref-${opt.key}`}
                                onClick={() => handleTogglePref(opt.key)}
                                className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 text-left transition-colors cursor-pointer"
                            >
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{opt.label}</p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
                                </div>
                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase shrink-0 ${
                                    on
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                }`}>
                                    {on ? 'Sí' : 'No'}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
