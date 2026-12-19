/**
 * Puerta de Precios al Día Nube (F1). Envuelve la app heredada:
 *
 *   sin sesión del equipo  → la abre (anónima, propia del equipo)
 *   equipo sin registrar   → dueño entra con correo y clave → (crea su negocio) → «Este equipo es…»
 *   equipo registrado      → «¿Quién está operando?» → PIN → la app de siempre con ese empleado
 *   «Equipos y empleados»  → PIN del dueño en este equipo → panel del dueño
 *                            (si olvidó el PIN: correo y clave, que además lo deja reponerlo)
 *
 * La sesión del dueño es temporal: se cierra apenas termina el registro o la administración.
 * Se enciende con VITE_NUBE_ACCOUNTS=true (ver nubeSupabase.isNubeAccountsEnabled).
 */
import { readTeamActivity, mergeActivity } from './teamActivity';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { round2 } from '../utils/dinero';
import LoginPinModal from '../components/security/LoginPinModal';
import { getDeviceClient, createOwnerClient, resetDeviceClient } from './nubeSupabase';
import * as svc from './accountService';
import { readMemberSession, saveMemberSession, clearMemberSession, applyToAuthStore } from './memberSession';
import { useNubeSync } from './useNubeSync';
import { flushNubeBeforeLogout } from './localWriteHook';
import { checkAccountReset, takeResetNotice, wipeLocalData } from './accountReset';
import { inspectLocalDataConflict, markPendingLocalDataCheck, resolveLocalDataConflict } from './localDataGuard';
import LocalDataConflictScreen from './LocalDataConflictScreen';
import { getNubeLicense, setNubeLicense } from './nubeLicense';
import { memberPinLength } from './teamRules';
import NubeOwnerDashboard from './NubeOwnerDashboard';
import { previewImport, importBackupToCloud, importInitialStock, importInitialBalances } from './importBackup';
import {
    NubeLoading, NubeShell, NubeError, OwnerAuthScreen, CreateAccountScreen, RegisterDeviceScreen,
    MemberPickerScreen, ManagePanel, NewPasswordScreen, AuthLinkErrorScreen, EmailConfirmedScreen,
} from './NubeScreens';
import { MasterKeyAccessModal, ConfirmModal } from './NubeTeamUI';
import { detectClockSkew } from '../lan/lanClient';
import {
    clearLanServerUrl, getElectronLanApi, getLanServerUrl, getSavedLanRole, isLanModeEnabled, isLocalMasterUrl, setLanServerUrl,
} from '../lan/lanConfig';
import {
    clearOfflinePassport, isPassportValid, readOfflinePassport, saveOfflinePassport, verifyOfflinePin,
} from '../lan/offlinePassport';
import { tryRediscoverSameAccountServer } from '../lan/lanAutoReconnect';
import {
    createCloudSupervisorClient,
    getLanCloudBridgeConfig,
    readCloudSupervisorSession,
    saveCloudSupervisorSession,
} from '../lan/cloudSupervisorClient';
import { isNetworkError } from './stockService';
import { keepChannel } from './realtimeChannel';
import LanSetupScreen from '../lan/LanSetupScreen';
import LanPairingModal from '../lan/LanPairingModal';
import LanUpdateBanner from '../lan/LanUpdateBanner';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { isBadgeCode } from '../security/badgeToken';
import { identifyBadge } from './badgeAuth';

/**
 * Regreso de un enlace de correo (recuperar contraseña o confirmar cuenta): se lee una vez y se borra de la URL.
 * Lo leído se guarda aquí hasta que la puerta queda montada: si React descarta un primer render
 * (StrictMode, carga diferida), el segundo intento ya no encuentra el hash y el aviso se perdería.
 */
let pendingEmailLink;
function takeRecoveryFromUrl() {
    if (typeof window === 'undefined') return null;
    if (pendingEmailLink !== undefined) return pendingEmailLink;
    pendingEmailLink = svc.parseRecoveryHash(window.location.hash);
    if (pendingEmailLink) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return pendingEmailLink;
}

function NubeGateFlow({ children, onLoadingChange }) {
    const lanMode = isLanModeEnabled();
    const electronLan = getElectronLanApi();
    const [lanReady, setLanReady] = useState(() => !lanMode || Boolean(getLanServerUrl()));
    const [lanUrl, setLanUrl] = useState(() => (lanMode ? getLanServerUrl() : ''));
    const [localHasAccount, setLocalHasAccount] = useState(null);
    const isMasterDevice = lanMode && isLocalMasterUrl(lanUrl) && getSavedLanRole() !== 'client';
    const [cloudSup, setCloudSup] = useState(() => (lanMode ? readCloudSupervisorSession() : null));
    const [lanPairingTab, setLanPairingTab] = useState(null);
    const [pendingImport, setPendingImport] = useState(null);
    const [offlineMode, setOfflineMode] = useState(false);
    const [clockSkewMinutes, setClockSkewMinutes] = useState(0);
    const offlinePinRef = useRef(null);
    // Cliente fijo durante la conexión actual (si cambia el servidor LAN, se recrea).
    const device = getDeviceClient();
    const usuarioActivo = useAuthStore((s) => s.usuarioActivo);
    const [phase, setPhase] = useState('cargando');
    const [error, setError] = useState(null);
    const [info, setInfo] = useState(null);
    const [busy, setBusy] = useState(false);
    const [deviceUserId, setDeviceUserId] = useState(null);
    const [status, setStatus] = useState(null);
    const [members, setMembers] = useState([]);
    const [picked, setPicked] = useState(null);
    const [manage, setManage] = useState(null); // { purpose: 'register' | 'manage', account, sedes, devices, members, license }
    const ownerRef = useRef(null);
    // Panel abierto con el PIN del dueño: { token, pin } de esa sesión (solo en memoria).
    const pinAdminRef = useRef(null);
    const [askOwnerPin, setAskOwnerPin] = useState(false);
    // 'login' (entrar al POS desde avatar del dueño) | 'manage' (entrar a Equipos y empleados) | null
    const [masterKeyTarget, setMasterKeyTarget] = useState(null);
    // { accessToken, refreshToken } | { error } | { confirmed } | { done } — enlaces de correo del dueño.
    const [recovery, setRecovery] = useState(takeRecoveryFromUrl);
    // Ya montada con el enlace en su estado: la próxima apertura vuelve a mirar la URL.
    useEffect(() => { pendingEmailLink = undefined; }, []);
    const [pendingConfirmation, setPendingConfirmation] = useState(null); // correo por confirmar
    const [localConflict, setLocalConflict] = useState(null);
    const [authPrefill, setAuthPrefill] = useState({ email: '', mode: 'login', key: 0 });
    const appUrl = () => `${window.location.origin}${window.location.pathname}`;
    // F2: catálogo, clientes y ajustes sincronizados por registro mientras hay alguien dentro.
    // Reinicio de fábrica de la cuenta (accountReset.js): si el dueño lo hizo desde la última
    // vez, este equipo se vacía (copia local y colas) ANTES de dejar entrar a nadie y recarga.
    const guardReset = useCallback(async () => {
        const r = await checkAccountReset(device);
        if (!r.reset) return false;
        clearMemberSession();
        useAuthStore.setState({ usuarioActivo: null });
        window.location.reload();
        return true;
    }, [device]);
    const sync = useNubeSync({ client: device, accountId: status?.account?.id, sedeId: status?.device?.sede_id, deviceId: status?.device?.id, enabled: phase === 'listo', onAccountReset: guardReset });

    useEffect(() => {
        if (!lanMode || !electronLan?.getConfig) return;
        let cancelled = false;
        electronLan.getConfig()
            .then((cfg) => {
                if (cancelled) return;
                if (typeof window !== 'undefined') {
                    window.__PDN_LAN_LOCAL_SECRET__ = cfg?.localAdminSecret || null;
                }
                if (cfg?.serverUrl) {
                    const clean = setLanServerUrl(cfg.serverUrl, cfg.role || null);
                    setLanUrl(clean);
                    setLanReady(true);
                } else {
                    clearLanServerUrl();
                    setLanUrl('');
                    setLanReady(false);
                }
            })
            .catch((err) => {
                if (cancelled) return;
                clearLanServerUrl();
                setLanUrl('');
                setLanReady(false);
                setError(err?.message || 'No se pudo iniciar la Caja Principal de Precios al Día.');
                setPhase('error');
            });
        return () => { cancelled = true; };
    }, [lanMode, electronLan]);

    const run = useCallback(async (fn) => {
        setBusy(true);
        setError(null);
        try { return await fn(); } catch (e) { setError(svc.toNubeError(e).message); return undefined; } finally { setBusy(false); }
    }, []);

    const rediscoverAndSwitchLanServer = useCallback(async () => {
        if (!lanMode || isMasterDevice || !electronLan?.discoverServers) return false;
        const expectedAccountId = status?.account?.id || readOfflinePassport()?.account?.id || null;
        if (!expectedAccountId) return false;
        const found = await tryRediscoverSameAccountServer({
            currentUrl: lanUrl || getLanServerUrl(),
            expectedAccountId,
            discoverServers: electronLan.discoverServers,
        });
        if (!found?.url) return false;
        const clean = setLanServerUrl(found.url, 'client');
        if (electronLan?.setClientMode) {
            await electronLan.setClientMode({ serverUrl: clean }).catch(() => {});
        }
        resetDeviceClient();
        setLanUrl(clean);
        return true;
    }, [lanMode, isMasterDevice, electronLan, lanUrl, status?.account?.id]);

    const refresh = useCallback(async () => {
        if (lanMode && !getLanServerUrl()) return;
        setError(null);
        try {
            const uid = await svc.ensureDeviceSession(device);
            setDeviceUserId(uid);
            const st = await svc.getDeviceStatus(device, uid);
            setStatus(st);
            setNubeLicense(st?.license ? { ...st.license, account_id: st.account?.id ?? st.license.account_id ?? null } : null);
            setOfflineMode(false);
            if (!st) {
                if (lanMode) {
                    clearOfflinePassport();
                    const health = await device.lan?.health?.().catch(() => null);
                    const hasAcc = Boolean(health?.hasAccount);
                    setLocalHasAccount(hasAcc);
                    if (!hasAcc && isLocalMasterUrl(getLanServerUrl()) && getSavedLanRole() !== 'client') {
                        setPhase('crear-cuenta');
                        return;
                    }
                }
                setPhase('sin-registrar');
                return;
            }
            if (lanMode) {
                device.lan?.health?.()
                    .then((h) => {
                        const skew = detectClockSkew(h?.serverTime);
                        setClockSkewMinutes(skew.skewed ? skew.diffMinutes : 0);
                    })
                    .catch(() => {});
                device.lan?.fetchOfflinePassport?.()
                    .then((p) => { if (p) saveOfflinePassport(p); })
                    .catch(() => {});
            }
            if (await guardReset()) return;
            if (st.device?.role !== 'consulta' && st.account?.id) {
                const conflict = await inspectLocalDataConflict(device, st.account.id);
                if (conflict?.hasConflict) {
                    setLocalConflict({ ...conflict, accountName: st.account?.name || 'Caja Principal' });
                    setPhase('conflicto-local');
                    return;
                }
            }
            const saved = readMemberSession();
            if (saved) {
                if (saved.offline && offlinePinRef.current?.memberId === saved.memberId) {
                    const real = await svc.loginWithPin(device, saved.memberId, offlinePinRef.current.pin).catch(() => null);
                    if (real) {
                        offlinePinRef.current = null;
                        saveMemberSession(real);
                        if (st.device.role === 'consulta') { setPhase('consulta'); return; }
                        applyToAuthStore(useAuthStore, real);
                        setPhase('listo');
                        return;
                    }
                }
                const alive = saved.token ? await svc.checkMemberSession(device, saved.token).catch(() => null) : null;
                if (alive) {
                    Promise.resolve(svc.listMembers(device))
                        .then((list) => { if (Array.isArray(list) && list.length > 0) setMembers(list); })
                        .catch(() => {});
                }
                if (alive && st.device.role === 'consulta') { setPhase('consulta'); return; }
                if (alive) { applyToAuthStore(useAuthStore, saved); setPhase('listo'); return; }
                clearMemberSession();
            }
            setMembers(await svc.listMembers(device));
            const notice = takeResetNotice();
            if (notice) setError(notice);
            setPhase('elegir');
        } catch (e) {
            if (lanMode && (isNetworkError(e) || isNetworkError(e?.cause))) {
                if (await rediscoverAndSwitchLanServer()) {
                    return;
                }
                const passport = readOfflinePassport();
                if (isPassportValid(passport)) {
                    setStatus({
                        device: passport.device,
                        account: passport.account,
                        license: passport.license,
                        sedes: passport.sedes,
                    });
                    setNubeLicense(passport.license ? { ...passport.license, account_id: passport.account?.id ?? passport.license.account_id ?? null } : null);
                    setMembers(passport.members);
                    setOfflineMode(true);
                    const saved = readMemberSession();
                    if (saved && passport.members.some((m) => m.id === saved.memberId)) {
                        if (passport.device.role === 'consulta') { setPhase('consulta'); return; }
                        applyToAuthStore(useAuthStore, saved);
                        setPhase('listo');
                        return;
                    }
                    setPhase('elegir');
                    return;
                }
            }
            setError(svc.toNubeError(e).message);
            setPhase('error');
        }
    }, [device, guardReset, lanMode, rediscoverAndSwitchLanServer]);

    useEffect(() => {
        if (!lanMode || lanUrl) refresh();
    }, [refresh, lanMode, lanUrl]);

    // En modo offline LAN: intentar recuperar sesión real en cuanto la Caja Principal responda.
    useEffect(() => {
        if (!lanMode || !offlineMode || !['listo', 'elegir'].includes(phase)) return undefined;
        let active = true;
        const probeAndUpgrade = async () => {
            try {
                await runOfflineProbeUpgrade({
                    checkHealth: () => device.lan?.health?.(),
                    guardReset: async () => {
                        if (!active) return true;
                        return guardReset();
                    },
                    readSession: readMemberSession,
                    offlinePin: offlinePinRef.current,
                    loginWithPin: (memberId, pin) => svc.loginWithPin(device, memberId, pin),
                    saveSession: (real) => {
                        if (!active) return;
                        offlinePinRef.current = null;
                        saveMemberSession(real);
                    },
                    onUpgraded: () => {
                        if (!active) return;
                        setOfflineMode(false);
                        device.lan?.fetchOfflinePassport?.().then((p) => { if (p) saveOfflinePassport(p); }).catch(() => {});
                    },
                    onFallbackRefresh: () => (active ? refresh() : undefined),
                    phase,
                });
            } catch {
                /* sigue sin conexión con Caja Principal: intentar redescubrir si cambió de IP (cable directo o DHCP) */
                if (active) {
                    await rediscoverAndSwitchLanServer().catch(() => {});
                }
            }
        };
        const timer = setInterval(probeAndUpgrade, 15_000);
        window.addEventListener('online', probeAndUpgrade);
        return () => {
            active = false;
            clearInterval(timer);
            window.removeEventListener('online', probeAndUpgrade);
        };
    }, [lanMode, offlineMode, phase, device, refresh, guardReset, rediscoverAndSwitchLanServer]);

    const loadMembersWithOfflineFallback = useCallback(async () => {
        if (!offlineMode) {
            try {
                const list = await svc.listMembers(device);
                if (Array.isArray(list) && list.length > 0) {
                    setMembers(list);
                    return list;
                }
            } catch (e) {
                if (lanMode && (isNetworkError(e) || isNetworkError(e?.cause))) {
                    setOfflineMode(true);
                }
            }
        }
        if (lanMode) {
            const passport = readOfflinePassport();
            if (isPassportValid(passport) && Array.isArray(passport.members) && passport.members.length > 0) {
                setMembers(passport.members);
                setOfflineMode(true);
                return passport.members;
            }
        }
        return null;
    }, [device, lanMode, offlineMode]);

    // Si la app heredada cierra sesión, primero subimos cualquier venta/cierre en cola
    // mientras el token sigue vivo y luego cerramos la sesión de PIN en el servidor.
    const loggingOutRef = useRef(false);
    useEffect(() => {
        if (phase === 'listo' && !usuarioActivo && !loggingOutRef.current) {
            loggingOutRef.current = true;
            (async () => {
                try {
                    if (!offlineMode) {
                        await flushNubeBeforeLogout(2500);
                    }
                } finally {
                    const saved = readMemberSession();
                    offlinePinRef.current = null;
                    clearMemberSession();
                    if (saved?.token) Promise.resolve(svc.logoutMember(device, saved.token)).catch(() => {});
                    await loadMembersWithOfflineFallback();
                    loggingOutRef.current = false;
                    setPhase('elegir');
                }
            })();
        }
    }, [phase, usuarioActivo, device, offlineMode, loadMembersWithOfflineFallback]);

    // E10 + tiempo real: si el dueño expulsa este equipo, cambia licencia/sedes o edita
    // empleados (incluso mientras otra PC espera en el selector de PIN), actualiza al instante.
    useEffect(() => {
        if (!['elegir', 'listo', 'consulta'].includes(phase) || !deviceUserId) return undefined;
        const refreshMembers = () => {
            svc.listMembers(device).then(setMembers).catch(() => {});
            if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
                window.dispatchEvent(new CustomEvent('pdn_members_updated'));
            }
        };
        const refreshPassport = () => {
            if (lanMode && !offlineMode) {
                device.lan?.fetchOfflinePassport?.().then((p) => { if (p) saveOfflinePassport(p); }).catch(() => {});
            }
        };
        let lastRemoteLicenseCheck = 0;
        const triggerSilentLicenseCheck = () => {
            if (!lanMode || !isMasterDevice || offlineMode || !device?.lan?.checkLicenseNow) return;
            const now = Date.now();
            if (now - lastRemoteLicenseCheck < 60_000) return;
            lastRemoteLicenseCheck = now;
            device.lan.checkLicenseNow()
                .then((res) => {
                    if (res?.license) setNubeLicense(res.license);
                })
                .catch(() => { /* sin internet: nunca bloquea */ });
        };
        const check = async ({ reloadMembers = false, forceVisible = false } = {}) => {
            if (!forceVisible && document.visibilityState !== 'visible') return;
            triggerSilentLicenseCheck();
            try {
                if (await guardReset()) return;
                const st = await svc.getDeviceStatus(device, deviceUserId);
                if (st) {
                    setStatus(st);
                    // La Estación pudo ampliar, suspender o vencer la licencia de la cuenta.
                    setNubeLicense(st.license ? { ...st.license, account_id: st.account?.id ?? st.license.account_id ?? null } : null);
                    if (reloadMembers || phase === 'elegir') refreshMembers();
                    // Desde otra caja desactivaron a este empleado o le cambiaron el PIN: su
                    // sesión ya no vale y todo lo que haga quedaría sin subir. Vuelve al selector.
                    const saved = phase === 'listo' ? readMemberSession() : null;
                    if (saved?.offline && offlinePinRef.current?.memberId === saved.memberId) {
                        const upgraded = await svc.loginWithPin(device, saved.memberId, offlinePinRef.current.pin).catch(() => null);
                        if (upgraded) {
                            offlinePinRef.current = null;
                            saveMemberSession(upgraded);
                            setOfflineMode(false);
                            return;
                        }
                    }
                    if (saved?.token && !(await svc.checkMemberSession(device, saved.token))) {
                        setError('Tu sesión se cerró desde otra caja (PIN nuevo o usuario desactivado). Vuelve a entrar.');
                        useAuthStore.setState({ usuarioActivo: null });
                    }
                    return;
                }
                clearOfflinePassport();
                clearMemberSession();
                useAuthStore.setState({ usuarioActivo: null });
                setStatus(null);
                setNubeLicense(null);
                setError('El dueño quitó este equipo de la cuenta. Para volver a usarlo debe registrarlo otra vez.');
                setPhase('sin-registrar');
            } catch { /* sin internet: sigue el permiso de 72 h */ }
        };
        const timer = setInterval(check, 5 * 60_000);
        const passportTimer = lanMode ? setInterval(refreshPassport, 30 * 60_000) : null;
        document.addEventListener('visibilitychange', check);
        let lastSessionExpiredCheck = 0;
        const onSessionExpired = () => {
            if (!lanMode || offlineMode) return;
            const now = Date.now();
            if (now - lastSessionExpiredCheck < 3000) return;
            lastSessionExpiredCheck = now;
            check({ forceVisible: true });
        };
        if (lanMode && typeof window !== 'undefined') {
            window.addEventListener('pdn_lan_session_expired', onSessionExpired);
        }
        const accountId = status?.account?.id;
        const currentDeviceId = status?.device?.id;
        const channelCtrl = (accountId && typeof device?.channel === 'function')
            ? keepChannel(
                device,
                `gate-guard-${accountId}`,
                (ch) => ch
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'account_devices', filter: `account_id=eq.${accountId}` },
                        (payload) => {
                            if (payload?.new?.id === currentDeviceId && payload?.new?.revoked_at) {
                                check();
                            }
                        },
                    )
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'account_members', filter: `account_id=eq.${accountId}` },
                        () => {
                            refreshPassport();
                            check({ reloadMembers: true });
                        },
                    )
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'account_licenses', filter: `account_id=eq.${accountId}` },
                        () => {
                            refreshPassport();
                            check();
                        },
                    )
                    .on(
                        'postgres_changes',
                        { event: '*', schema: 'public', table: 'sedes', filter: `account_id=eq.${accountId}` },
                        () => {
                            refreshPassport();
                            check();
                        },
                    ),
            )
            : null;
        return () => {
            clearInterval(timer);
            if (passportTimer) clearInterval(passportTimer);
            document.removeEventListener('visibilitychange', check);
            if (lanMode && typeof window !== 'undefined') {
                window.removeEventListener('pdn_lan_session_expired', onSessionExpired);
            }
            channelCtrl?.dispose?.();
        };
    }, [phase, deviceUserId, device, guardReset, lanMode, isMasterDevice, offlineMode, status?.account?.id, status?.device?.id]);

    const closeOwner = async () => {
        if (ownerRef.current) await svc.ownerSignOut(ownerRef.current);
        ownerRef.current = null;
        if (pinAdminRef.current) await svc.logoutMember(device, pinAdminRef.current.token);
        pinAdminRef.current = null;
        setManage(null);
    };

    // Cliente y sesión con que actúa el panel: la del PIN del dueño o la del correo.
    const adminClient = () => ownerRef.current || device;
    const adminSession = () => pinAdminRef.current?.token ?? null;

    // ─── Dueño ───────────────────────────────────────────────────────────────
    const handleOwnerAuth = ({ mode, email, password }) => run(async () => {
        setInfo(null);
        const owner = createOwnerClient();
        if (mode === 'signup') {
            const { needsConfirmation } = await svc.ownerSignUp(owner, email, password, { redirectTo: appUrl() });
            if (needsConfirmation) { setPendingConfirmation(email); return; }
        } else {
            try {
                await svc.ownerSignIn(owner, email, password);
            } catch (e) {
                if (svc.isEmailNotConfirmed(e)) { setPendingConfirmation(email); return; }
                throw e;
            }
        }
        ownerRef.current = owner;
        const account = await svc.getOwnerAccount(owner);
        if (phase === 'sin-registrar') {
            if (!account) { setPhase('crear-cuenta'); return; }
            await loadRegister(owner, account);
        } else {
            if (!account) throw new svc.NubeError('Ese usuario no es el dueño de este negocio.');
            await loadManage(owner);
        }
    });

    // «Este equipo es…»: además de las sedes, los equipos ya conectados y la licencia, para que el
    // dueño pueda desvincular uno (p. ej. si la licencia está llena) antes de registrar este.
    const loadRegister = async (owner, account) => {
        const [{ data: sedes }, devices, lic] = await Promise.all([
            owner.from('sedes').select('id, name').is('archived_at', null).order('created_at'),
            svc.listOwnerDevices(owner).catch(() => []),
            owner.from('account_licenses').select('status, max_cajas, max_sedes, expires_at').limit(1),
        ]);
        setManage({ purpose: 'register', account, sedes: sedes ?? [], devices, license: lic?.data?.[0] ?? null });
        setPhase('registrar');
    };

    // Desvincular desde «Este equipo es…»: el error se muestra en la confirmación (por eso lanza).
    const handleRegisterRevoke = async (deviceId) => {
        try {
            await svc.revokeDevice(ownerRef.current, deviceId);
        } catch (e) {
            throw svc.toNubeError(e, 'No se pudo desvincular el equipo.');
        }
        await loadRegister(ownerRef.current, manage.account);
    };

    const [refreshing, setRefreshing] = useState(false);
    const pendingRefresh = useRef(null);
    const refreshManage = async () => {
        if (pendingRefresh.current) return pendingRefresh.current;
        setRefreshing(true);
        const request = readTeamActivity(adminClient(), lanMode, manage.devices);
        pendingRefresh.current = request;
        try {
            const activity = await request;
            // Una consulta iniciada antes de cerrar o guardar nunca reemplaza el panel nuevo.
            setManage(prev => prev === manage ? { ...prev, ...mergeActivity(prev, activity) } : prev);
            return activity;
        } finally {
            pendingRefresh.current = null;
            setRefreshing(false);
        }
    };

    const loadManage = async (client) => {
        const [devices, ownerMembers, lic, masterKeyStatus] = await Promise.all([
            svc.listOwnerDevices(client),
            svc.listTeam(client),
            client.from('account_licenses').select('status, max_cajas, max_sedes, expires_at').limit(1),
            lanMode ? client.lan?.getMasterKeyStatus?.().catch(() => null) : Promise.resolve(null),
        ]);
        const activity = await readTeamActivity(client, lanMode, devices);
        setManage(prev => ({
            purpose: 'manage',
            devices,
            members: ownerMembers,
            license: lic.data?.[0] ?? null,
            ...mergeActivity(prev?.purpose === 'manage' ? prev : null, activity),
            masterKeyStatus: masterKeyStatus || null,
        }));
        setPhase('administrar');
    };

    const handleCreateAccount = (form) => run(async () => {
        if (!ownerRef.current && isMasterDevice) {
            const owner = createOwnerClient();
            await owner.lan.bootstrapLocalOwner();
            ownerRef.current = owner;
        }
        await svc.createAccount(ownerRef.current, form);
        if (lanMode && form?.masterKey) {
            await ownerRef.current.lan?.setMasterKey?.({ newMasterKey: form.masterKey }).catch(() => {});
        }
        setLocalHasAccount(true);
        await loadRegister(ownerRef.current, await svc.getOwnerAccount(ownerRef.current));
    });

    const handleLanOwnerPin = (pin) => run(async () => {
        setInfo(null);
        const owner = createOwnerClient();
        await owner.lan.ownerPinSignIn(pin);
        ownerRef.current = owner;
        const account = await svc.getOwnerAccount(owner);
        if (phase === 'sin-registrar') {
            if (!account) { setPhase('crear-cuenta'); return; }
            await loadRegister(owner, account);
        } else {
            if (!account) throw new svc.NubeError('Primero crea el negocio en esta Caja Principal.');
            await loadManage(owner);
        }
    });

    const handleLanResetPin = (newPin, masterKey) => run(async () => {
        setInfo(null);
        const owner = createOwnerClient();
        if (isMasterDevice && newPin) {
            await owner.lan.resetLocalOwnerPin(newPin, masterKey);
        } else {
            await owner.lan.loginWithMasterKey({ masterKey, newPin: newPin || null, persistOwnerToken: true });
        }
        ownerRef.current = owner;
        const account = await svc.getOwnerAccount(owner);
        if (phase === 'sin-registrar') {
            if (!account) { setPhase('crear-cuenta'); return; }
            await loadRegister(owner, account);
        } else {
            if (!account) throw new svc.NubeError('Primero crea el negocio en esta Caja Principal.');
            await loadManage(owner);
        }
    });

    const handleMasterKeyModalSubmit = async ({ masterKey, newPin = null }) => {
        if (await guardReset()) throw new svc.NubeError('El dueño reinició la cuenta. Recargando…');
        const out = await device.lan.loginWithMasterKey({ masterKey, newPin });
        if (lanMode && !offlineMode) {
            device.lan?.fetchOfflinePassport?.().then((p) => { if (p) saveOfflinePassport(p); }).catch(() => {});
        }
        if (masterKeyTarget === 'manage') {
            const owner = createOwnerClient();
            await owner.lan.loginWithMasterKey({ masterKey, newPin: null, persistOwnerToken: true });
            ownerRef.current = owner;
            setMasterKeyTarget(null);
            await loadManage(owner);
            return;
        }
        if (!out?.memberSession?.token) {
            throw new svc.NubeError('No se pudo abrir la sesión del dueño en este equipo.');
        }
        offlinePinRef.current = null;
        setOfflineMode(false);
        saveMemberSession(out.memberSession);
        setMasterKeyTarget(null);
        setPicked(null);
        if (status?.device?.role === 'consulta') {
            setPhase('consulta');
            return;
        }
        applyToAuthStore(useAuthStore, out.memberSession);
        setPhase('listo');
    };

    const handleRegister = ({ label, role, sedeId }) => run(async () => {
        const uid = deviceUserId || await svc.ensureDeviceSession(device);
        if (!deviceUserId) setDeviceUserId(uid);
        await svc.registerDevice(ownerRef.current, { deviceUserId: uid, label, role, sedeId });
        await markPendingLocalDataCheck().catch(() => {});
        await closeOwner();
        await refresh();
    });

    const handleRebind = (targetDeviceId) => run(async () => {
        const uid = deviceUserId || await svc.ensureDeviceSession(device);
        if (!deviceUserId) setDeviceUserId(uid);
        await ownerRef.current.lan.rebindDevice({ deviceId: targetDeviceId, deviceUserId: uid });
        await markPendingLocalDataCheck().catch(() => {});
        await closeOwner();
        await refresh();
    });

    const handleSignOutAccount = async () => {
        offlinePinRef.current = null;
        clearOfflinePassport();
        clearMemberSession();
        useAuthStore.setState({ usuarioActivo: null });
        await wipeLocalData({}, { keepSettings: false }).catch(() => {});
        await svc.deviceSignOut(device);
        setDeviceUserId(null);
        setStatus(null);
        setNubeLicense(null);
        setMembers([]);
        setPicked(null);
        setManage(null);
        setError(null);
        setInfo(null);
        setAuthPrefill((p) => ({ email: '', mode: 'login', key: p.key + 1 }));
        setPhase('sin-registrar');
    };

    const reloadManage = async () => loadManage(adminClient());

    // «Equipos y empleados» desde el selector: basta el PIN del dueño en este equipo.
    const ownerMember = members.find((m) => m.role === 'dueno') || null;
    const openManage = () => {
        setError(null);
        if (ownerMember) setAskOwnerPin(true);
        else setPhase('dueno-administrar'); // sin dueño en la lista: queda el correo
    };
    const handleOwnerPin = async (pin) => {
        try {
            const session = await svc.loginWithPin(device, ownerMember.id, pin);
            pinAdminRef.current = { token: session.token, pin };
            if (session.role !== 'dueno') {
                await closeOwner();
                return { success: false, error: 'Solo el dueño administra equipos y empleados.' };
            }
            await loadManage(device);
            setAskOwnerPin(false);
            return { success: true };
        } catch (e) {
            if (pinAdminRef.current) await closeOwner();
            const msg = svc.toNubeError(e).message;
            if (/Demasiados intentos/.test(msg)) return { success: false, error: `Bloqueado. ${msg}` };
            if (/no está registrado|expulsado/.test(msg)) { setAskOwnerPin(false); refresh(); }
            return { success: false, error: msg };
        }
    };

    // ─── Contraseña del dueño olvidada / correo por confirmar ────────────────
    const handleClaimPairingCode = (code) => run(async () => {
        setInfo(null);
        const owner = createOwnerClient();
        await owner.lan.claimPairingCode(code);
        ownerRef.current = owner;
        const account = await svc.getOwnerAccount(owner);
        if (!account) { setPhase('crear-cuenta'); return; }
        await loadRegister(owner, account);
    });

    const changeLanServer = async () => {
        await markPendingLocalDataCheck().catch(() => {});
        clearLanServerUrl();
        resetDeviceClient();
        if (electronLan?.resetRole) await electronLan.resetRole().catch(() => {});
        setLocalConflict(null);
        setLanUrl('');
        setLanReady(false);
        setError(null);
        setPhase('cargando');
    };

    const handleResolveLocalConflict = (mode) => run(async () => {
        if (!localConflict?.accountId) return;
        await resolveLocalDataConflict(mode, localConflict.accountId);
        setLocalConflict(null);
        setPhase('cargando');
        await refresh();
    });

    const handleForgot = async (email) => Boolean(await run(async () => {
        setInfo(null);
        await svc.requestPasswordReset(createOwnerClient(), email, appUrl());
        return true;
    }));

    const handleResend = (email) => run(async () => {
        setInfo(null);
        await svc.resendConfirmation(createOwnerClient(), email, appUrl());
        setInfo('Listo, te reenviamos el correo.');
    });

    const handleNewPassword = (password) => run(async () => {
        const email = await svc.completePasswordReset(createOwnerClient(), recovery, password);
        if (email) setAuthPrefill((p) => ({ email, mode: 'login', key: p.key + 1 }));
        setRecovery({ done: true });
    });

    // Al terminar con un enlace, el dueño sigue en su pantalla de correo y contraseña.
    const goToOwnerAuth = (mode = 'login') => {
        setRecovery(null); setError(null); setInfo(null);
        setAuthPrefill((p) => ({ ...p, mode, key: p.key + 1 }));
        if (phase !== 'sin-registrar') setPhase('dueno-administrar');
    };

    // ─── Empleado ────────────────────────────────────────────────────────────
    const handlePin = async (pin, member = picked) => {
        const isConsulta = status?.device?.role === 'consulta';
        if (isConsulta && !['dueno', 'administrador'].includes(member.role)) {
            return { success: false, error: 'Este equipo es de consulta: solo entran el dueño o un administrador.' };
        }
        try {
            // Nadie entra con datos de antes de un reinicio de la cuenta (subirían como altas).
            if (await guardReset()) return { success: false, error: 'El dueño reinició la cuenta. Recargando…' };
            const session = await svc.loginWithPin(device, member.id, pin);
            offlinePinRef.current = null;
            setOfflineMode(false);
            saveMemberSession(session);
            setPicked(null);
            if (isConsulta) { setPhase('consulta'); return { success: true }; }
            if (status?.account?.id) {
                const conflict = await inspectLocalDataConflict(device, status.account.id);
                if (conflict?.hasConflict) {
                    setLocalConflict({ ...conflict, accountName: status.account?.name || 'Caja Principal' });
                    setPhase('conflicto-local');
                    return { success: true };
                }
            }
            applyToAuthStore(useAuthStore, session);
            setPhase('listo');
            return { success: true };
        } catch (e) {
            if (lanMode && (isNetworkError(e) || isNetworkError(e?.cause))) {
                if (await rediscoverAndSwitchLanServer()) {
                    return;
                }
                const passport = readOfflinePassport();
                const check = verifyOfflinePin(passport, member.id, pin);
                if (!check.valid) return { success: false, error: check.error };
                const offlineSession = {
                    token: null,
                    offline: true,
                    memberId: check.member.id,
                    name: check.member.display_name,
                    role: check.member.role,
                    expiresAt: passport.expiresAt,
                };
                offlinePinRef.current = { memberId: check.member.id, pin };
                saveMemberSession(offlineSession);
                setPicked(null);
                setOfflineMode(true);
                if (isConsulta) { setPhase('consulta'); return { success: true }; }
                applyToAuthStore(useAuthStore, offlineSession);
                setPhase('listo');
                return { success: true };
            }
            const msg = svc.toNubeError(e).message;
            if (/Demasiados intentos/.test(msg)) return { success: false, error: `Bloqueado. ${msg}` };
            if (/no está registrado|expulsado/.test(msg)) { setPicked(null); refresh(); }
            return { success: false, error: msg };
        }
    };

    // Escaneo de Carnet (código de barras / QR) en la pantalla «¿Quién está operando?»
    useBarcodeScanner({
        enabled: phase === 'elegir' && !picked && !askOwnerPin,
        onScan: async (code) => {
            if (!isBadgeCode(code)) return;
            // CASO-011: reconoce el carnet con los verificadores del servidor (también sin conexión).
            const matchedId = (await identifyBadge(code))?.memberId ?? null;
            if (!matchedId) {
                setError('Carnet no reconocido o revocado.');
                return;
            }
            const target = (members || []).find((m) => String(m.id) === String(matchedId));
            if (!target) {
                setError('Este carnet no pertenece a un empleado activo en esta caja.');
                return;
            }
            setError(null);
            if (memberPinLength(target) === null) {
                await handlePin('', target);
            } else {
                setPicked(target);
            }
        },
    });

    // La configuración LAN y la recuperación ya son pantallas utilizables.
    const waitingForAccount = phase === 'cargando' && lanReady && !recovery?.accessToken && !recovery?.done;
    useEffect(() => { onLoadingChange?.(waitingForAccount); }, [onLoadingChange, waitingForAccount]);

    if (recovery?.accessToken || recovery?.done) {
        return <NewPasswordScreen onSubmit={handleNewPassword} busy={busy} error={error} done={Boolean(recovery.done)}
            onCancel={() => (recovery.done ? goToOwnerAuth('login') : (setRecovery(null), setError(null)))} />;
    }
    if (recovery?.error && phase !== 'cargando') {
        return <AuthLinkErrorScreen message={recovery.error} onRequestNew={() => goToOwnerAuth('forgot')} onLogin={() => goToOwnerAuth('login')} />;
    }
    if (recovery?.confirmed && phase !== 'cargando') {
        return <EmailConfirmedScreen onLogin={() => { setPendingConfirmation(null); goToOwnerAuth('login'); }} />;
    }
    if (phase === 'listo') {
        return (
            <>
                {children}
                {offlineMode && (
                    <div
                        role="status"
                        data-testid="lan-offline-banner"
                        className="fixed top-2 left-1/2 -translate-x-1/2 z-[260] rounded-full bg-amber-600/95 text-white text-[11px] font-black px-3 py-1 shadow-lg"
                    >
                        Sin conexión con Caja Principal · verifica que esté abierta en la PC Principal (guardando aquí)
                    </div>
                )}
                {!offlineMode && clockSkewMinutes > 0 && (
                    <div
                        role="alert"
                        data-testid="lan-clock-skew-banner"
                        className="fixed top-2 left-1/2 -translate-x-1/2 z-[260] rounded-full bg-amber-600/95 text-white text-[11px] font-black px-3.5 py-1 shadow-lg"
                    >
                        La hora de esta PC tiene {clockSkewMinutes} min de diferencia con la Caja Principal · ajústala en Windows
                    </div>
                )}
                <NubeSyncBadge sync={sync} lanMode={lanMode} offlineMode={offlineMode} isMasterDevice={isMasterDevice} />
            </>
        );
    }
    if (phase === 'consulta') {
        return (
            <NubeOwnerDashboard
                client={device}
                accountName={status?.account?.name}
                memberName={readMemberSession()?.name}
                memberRole={readMemberSession()?.role}
                sessionToken={readMemberSession()?.token ?? null}
                sedeId={status?.device?.sede_id ?? null}
                onLogout={async () => {
                    const saved = readMemberSession();
                    offlinePinRef.current = null;
                    clearMemberSession();
                    if (saved?.token) await Promise.resolve(svc.logoutMember(device, saved.token)).catch(() => {});
                    await loadMembersWithOfflineFallback();
                    setPhase('elegir');
                }}
            />
        );
    }
    if (lanMode && cloudSup && !lanReady) {
        const envCfg = getLanCloudBridgeConfig();
        const remote = createCloudSupervisorClient({
            url: cloudSup.url || envCfg.url,
            key: cloudSup.key || envCfg.key,
            sessionToken: cloudSup.token,
        });
        return (
            <NubeOwnerDashboard
                client={remote.client}
                loaders={remote.loaders}
                accountName={cloudSup.accountName || 'Mi Negocio'}
                memberName="Dueño (Internet)"
                memberRole="dueno"
                sessionToken={cloudSup.token}
                onLogout={async () => {
                    await remote.logout();
                    saveCloudSupervisorSession(null);
                    setCloudSup(null);
                }}
            />
        );
    }
    if (lanMode && !lanReady) {
        return (
            <LanSetupScreen
                onConfigured={(cleanUrl) => {
                    resetDeviceClient();
                    setLanUrl(cleanUrl);
                    setLanReady(true);
                    setPhase('cargando');
                }}
                onCloudSupervisorLogin={(session) => {
                    saveCloudSupervisorSession(session);
                    setCloudSup(session);
                }}
            />
        );
    }
    if (phase === 'cargando') return <NubeLoading />;

    if (phase === 'conflicto-local' && localConflict) {
        return (
            <LocalDataConflictScreen
                conflict={localConflict}
                busy={busy}
                error={error}
                onResolve={handleResolveLocalConflict}
                onChangeLanServer={lanMode ? changeLanServer : undefined}
            />
        );
    }

    if (phase === 'error') {
        return (
            <NubeShell
                title="No pudimos conectar"
                subtitle={lanMode
                    ? 'Verifica que la Caja Principal esté encendida y conectada a la misma red del local.'
                    : 'Precios al Día necesita internet para empezar en este equipo.'}
            >
                <NubeError message={error} />
                <div className="space-y-2">
                    <button type="button" onClick={() => { setPhase('cargando'); refresh(); }}
                        className="w-full rounded-xl bg-brand text-white font-black py-3">Reintentar</button>
                    {lanMode && (
                        <button type="button" onClick={changeLanServer} data-testid="lan-change-server"
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 font-bold py-2.5 text-sm">
                            Cambiar dirección de la Caja Principal
                        </button>
                    )}
                </div>
            </NubeShell>
        );
    }

    if (phase === 'sin-registrar' || phase === 'dueno-administrar') {
        return (
            <OwnerAuthScreen key={authPrefill.key}
                initialEmail={authPrefill.email} initialMode={authPrefill.mode}
                onSubmit={handleOwnerAuth} onForgot={handleForgot} onResend={handleResend}
                onClaimCode={lanMode && phase === 'sin-registrar' && !isMasterDevice ? handleClaimPairingCode : undefined}
                isLocalMaster={isMasterDevice}
                onOwnerPinSubmit={handleLanOwnerPin}
                onLocalPinReset={(isMasterDevice || (lanMode && phase === 'dueno-administrar')) ? handleLanResetPin : undefined}
                onChangeLanServer={lanMode && phase === 'sin-registrar' ? changeLanServer : undefined}
                busy={busy} error={error}
                info={info}
                pendingConfirmation={pendingConfirmation}
                onConfirmedBack={() => { setPendingConfirmation(null); setError(null); setInfo(null); }}
                onClearMessages={() => { setError(null); setInfo(null); setRecovery(null); }}
                allowSignup={phase === 'sin-registrar'}
                title={phase === 'sin-registrar' ? 'Registra este equipo con la cuenta del dueño' : 'Confirma que eres el dueño'}
                subtitle={phase === 'sin-registrar' ? undefined : 'Entra con tu correo y contraseña para administrar y reponer tu PIN de dueño.'}
                onBack={phase === 'dueno-administrar' ? () => { setError(null); setInfo(null); setPendingConfirmation(null); setPhase('elegir'); } : undefined}
            />
        );
    }
    if (phase === 'crear-cuenta') {
        return <CreateAccountScreen onSubmit={handleCreateAccount} busy={busy} error={error}
            onBack={async () => {
                await closeOwner();
                if (isMasterDevice && localHasAccount === false) {
                    await changeLanServer();
                } else {
                    setPhase('sin-registrar');
                }
            }} />;
    }
    if (phase === 'registrar' && manage) {
        return <RegisterDeviceScreen account={manage.account} sedes={manage.sedes} devices={manage.devices} license={manage.license}
            onRevoke={handleRegisterRevoke} onRebind={lanMode ? handleRebind : undefined} onSubmit={handleRegister} busy={busy} error={error}
            onBack={async () => { await closeOwner(); setPhase('sin-registrar'); }} />;
    }
    if (phase === 'administrar' && manage) {
        return (
            <>
                <ManagePanel
                    paused={Boolean(lanPairingTab)} onRefresh={refreshManage} refreshing={refreshing} stale={manage.stale} updatedAt={manage.updatedAt}
                    license={manage.license} devices={manage.devices} members={manage.members} summary={manage.summary}
                    currentDeviceId={status?.device?.id} liveDeviceIds={manage.liveDeviceIds} busy={busy} error={error}
                    masterKeyStatus={manage.masterKeyStatus}
                    onSaveMasterKey={lanMode ? async ({ currentMasterKey, newMasterKey }) => {
                        await adminClient().lan.setMasterKey({
                            newMasterKey,
                            currentMasterKey,
                            memberSessionToken: adminSession(),
                        });
                        await reloadManage();
                    } : null}
                    onOpenLanPairing={lanMode ? (tab = 'conectar') => setLanPairingTab(typeof tab === 'string' ? tab : 'conectar') : undefined}
                    isMasterDevice={isMasterDevice}
                    onChangeLanServer={lanMode ? async () => { setLanPairingTab(null); await closeOwner(); await changeLanServer(); } : null}
                    onRename={async (id, label) => {
                        if (adminSession()) await svc.teamRenameDevice(device, adminSession(), id, { label });
                        else await svc.renameDevice(ownerRef.current, id, { label });
                        await reloadManage();
                    }}
                    onRevoke={async (id) => {
                        if (adminSession()) await svc.teamRevokeDevice(device, adminSession(), id);
                        else await svc.revokeDevice(ownerRef.current, id);
                        await reloadManage();
                    }}
                    onSaveMember={async (m) => {
                        if (adminSession()) await svc.teamUpsertMember(device, adminSession(), m);
                        else await svc.upsertMember(ownerRef.current, m);
                        await reloadManage();
                    }}
                    onSetOwnerPin={async (pin) => {
                        if (!pinAdminRef.current) return svc.ownerSetOwnPin(ownerRef.current, pin);
                        // Entró con PIN: el que acaba de escribir es el actual.
                        await svc.changeOwnPin(device, pinAdminRef.current.token, pinAdminRef.current.pin, pin);
                        pinAdminRef.current = { ...pinAdminRef.current, pin };
                        return undefined;
                    }}
                    importInfo={info}
                    onImport={(file) => run(async () => {
                        setInfo(null);
                        const json = JSON.parse(await file.text());
                        const preview = previewImport(json).filter((p) => p.count > 0);
                        const resumen = preview.map((p) => `${p.count} ${IMPORT_LABELS[p.collection] || p.collection}`).join(', ');
                        if (!preview.length) throw new svc.NubeError('El respaldo no tiene productos ni clientes para importar.');
                        const rawStamp = json?.timestamp || json?.exportedAt || json?.date || null;
                        let dateLabel = null;
                        if (rawStamp) {
                            const d = new Date(rawStamp);
                            if (!Number.isNaN(d.getTime())) {
                                dateLabel = d.toLocaleString('es-VE', { dateStyle: 'medium', timeStyle: 'short' });
                            }
                        }
                        setPendingImport({ fileName: file.name, dateLabel, resumen, json });
                    })}
                    onClose={async () => { setLanPairingTab(null); setPendingImport(null); await closeOwner(); await refresh(); }}
                />
                {pendingImport && (
                    <ConfirmModal
                        title="¿Importar estos datos?"
                        confirmLabel="Sí, importar datos"
                        onClose={() => setPendingImport(null)}
                        onConfirm={async () => {
                            const { json } = pendingImport;
                            setPendingImport(null);
                            await run(async () => {
                                const session = adminSession();
                                const result = await importBackupToCloud(adminClient(), json, {
                                    session,
                                    // Con el correo (sin caja) el servidor no acepta registros de caja: las
                                    // ventas viejas las sube la caja que restaure el respaldo.
                                    exclude: session ? [] : ['bodega_sales_v1'],
                                    onProgress: ({ collection, done, total }) => setInfo(`Subiendo ${IMPORT_LABELS[collection] || collection}: ${done} de ${total}…`),
                                });
                                setInfo('Cargando el stock inicial…');
                                const accountId = session ? status?.account?.id : (await svc.getOwnerAccount(ownerRef.current))?.id;
                                const stock = await importInitialStock(adminClient(), json, { accountId, session });
                                setInfo('Cargando deudas y saldos a favor…');
                                const saldos = await importInitialBalances(adminClient(), json, { accountId, session });
                                setInfo(`Listo: ${Object.entries(result).map(([c, n]) => `${n} ${IMPORT_LABELS[c] || c}`).join(', ')}, stock inicial de ${stock} producto(s) y saldo de ${saldos} cliente(s). Las cajas los verán en segundos.`);
                            });
                        }}
                        message={`Archivo: «${pendingImport.fileName}»${pendingImport.dateLabel ? ` (${pendingImport.dateLabel})` : ''}. Se fusionarán ${pendingImport.resumen}: los registros con el mismo ID se actualizan sin duplicar y tus ventas y empleados no se borran. Atención: el stock actual se ajustará al conteo del archivo y se cargarán las deudas/saldos iniciales. Conviene descargar un respaldo antes.`}
                    />
                )}
                {lanPairingTab && (
                    <LanPairingModal
                        client={ownerRef.current || device}
                        accountId={status?.account?.id}
                        initialTab={lanPairingTab}
                        license={manage.license}
                        cajasCount={manage.devices.filter((d) => d.role === 'caja').length}
                        onLicenseApplied={reloadManage}
                        onClose={() => setLanPairingTab(null)}
                    />
                )}
            </>
        );
    }
    if (phase === 'registrar' || phase === 'administrar') {
        return <NubeLoading />;
    }

    return (
        <>
            <MemberPickerScreen status={status} error={error}
                members={status?.device?.role === 'consulta' ? members.filter((m) => ['dueno', 'administrador'].includes(m.role)) : members}
                onPick={async (m) => {
                    // Cajero sin PIN: entra con solo tocar su nombre.
                    if (memberPinLength(m) === null) {
                        const r = await handlePin(null, m);
                        if (!r.success) setError(r.error || 'No se pudo entrar.');
                        return;
                    }
                    setPicked(m);
                }}
                onManage={openManage}
                onSignOutAccount={lanMode ? undefined : handleSignOutAccount} />
            <LoginPinModal isOpen={askOwnerPin && Boolean(ownerMember)} onClose={() => setAskOwnerPin(false)}
                user={ownerMember ? { id: ownerMember.id, nombre: ownerMember.display_name, rol: svc.toAppRole('dueno') } : null}
                subtitle="PIN del dueño para administrar equipos y empleados"
                onSubmit={handleOwnerPin}
                footer={(
                    <button type="button" data-testid="nube-manage-email"
                        onClick={() => {
                            setAskOwnerPin(false);
                            setError(null);
                            if (lanMode) {
                                setMasterKeyTarget('manage');
                            } else {
                                setPhase('dueno-administrar');
                            }
                        }}
                        className="text-xs font-bold text-slate-500 hover:text-brand dark:text-slate-400 dark:hover:text-white underline underline-offset-2 cursor-pointer">
                        {lanMode ? '¿Olvidaste tu PIN? Entrar con Clave Maestra' : '¿Olvidaste tu PIN? Entra con tu correo'}
                    </button>
                )} />
            <LoginPinModal isOpen={Boolean(picked)} onClose={() => setPicked(null)}
                user={picked ? { id: picked.id, nombre: picked.display_name, rol: svc.toAppRole(picked.role) } : null}
                pinLength={memberPinLength(picked) ?? undefined}
                onSubmit={(pin) => handlePin(pin)}
                footer={picked?.role === 'dueno' ? (
                    <button
                        type="button"
                        data-testid={lanMode ? 'lan-picked-master-key' : 'nube-picked-forgot-pin'}
                        onClick={() => {
                            setPicked(null);
                            setError(null);
                            if (lanMode) {
                                setMasterKeyTarget('login');
                            } else {
                                setPhase('dueno-administrar');
                            }
                        }}
                        className="text-xs font-bold text-slate-500 hover:text-brand dark:text-slate-400 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                    >
                        {lanMode ? '¿Olvidaste tu PIN? Iniciar con Clave Maestra' : '¿Olvidaste tu PIN? Reponer con tu correo'}
                    </button>
                ) : null} />
            {lanMode && masterKeyTarget && (
                <MasterKeyAccessModal
                    ownerName={ownerMember?.display_name || 'Dueño'}
                    purpose={masterKeyTarget}
                    onClose={() => setMasterKeyTarget(null)}
                    onSubmit={handleMasterKeyModalSubmit}
                />
            )}
        </>
    );
}

/**
 * Reconexión segura desde modo pasaporte offline (C15):
 * SIEMPRE verifica `guardReset()` (`reset_epoch`) ANTES de llamar `loginWithPin`
 * para que una caja desconectada no resucite datos previos a un `reset_account`.
 */
export async function runOfflineProbeUpgrade({
    checkHealth,
    guardReset,
    readSession,
    offlinePin,
    loginWithPin,
    saveSession,
    onUpgraded,
    onFallbackRefresh,
    phase,
}) {
    await checkHealth?.();
    if (await guardReset?.()) return 'reset';
    const saved = readSession?.();
    if (saved?.offline && offlinePin?.memberId === saved.memberId) {
        const real = await loginWithPin(saved.memberId, offlinePin.pin);
        saveSession?.(real);
        onUpgraded?.(real);
        return 'upgraded';
    }
    if (phase === 'elegir') {
        await onFallbackRefresh?.();
        return 'refreshed';
    }
    return 'noop';
}

export default function NubeGate(props) {
    return (
        <>
            <NubeGateFlow {...props} />
            <LanUpdateBanner />
        </>
    );
}

/** Aviso discreto: cambios por subir, reconexión o error de envío (F2; F6 lo amplía). */
export function NubeSyncBadge({ sync, lanMode = false, offlineMode = false, isMasterDevice = false }) {
    const [showRejectedDetail, setShowRejectedDetail] = useState(false);
    const [recoveredNotice, setRecoveredNotice] = useState(false);
    const hadDisconnectOrQueueRef = useRef(false);

    const salesPending = sync?.salesPending || 0;
    const pending = (sync?.pending || 0) + salesPending + (sync?.stockPending || 0) + (sync?.ledgerPending || 0);
    const voids = sync?.voidsPending || 0;
    const lastError = sync?.lastError || sync?.stockError || sync?.ledgerError;
    // Solo consideramos "desconectado / cola retenida" si hubo corte real, error de red o ventas/anulaciones retenidas.
    // Los envíos instantáneos normales (ej. tocar +/- en Inventario) NO deben disparar el banner de reconexión.
    const hadRealConnectionIssue = offlineMode || Boolean(lastError) || salesPending > 0 || voids > 0;
    const isSelfMaster = lanMode && isMasterDevice;

    useEffect(() => {
        if (isSelfMaster) {
            hadDisconnectOrQueueRef.current = false;
            setRecoveredNotice(false);
            return undefined;
        }
        if (hadRealConnectionIssue) {
            hadDisconnectOrQueueRef.current = true;
            setRecoveredNotice(false);
            return undefined;
        }
        if (hadDisconnectOrQueueRef.current && pending === 0 && voids === 0 && !lastError && !sync?.salesRejected && !sync?.voidsRejected) {
            hadDisconnectOrQueueRef.current = false;
            setRecoveredNotice(true);
            const timer = setTimeout(() => setRecoveredNotice(false), 4000);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [isSelfMaster, hadRealConnectionIssue, pending, voids, lastError, sync?.salesRejected, sync?.voidsRejected]);

    // Ventas que el servidor rechazó para siempre: no bloquean la cola, pero el dueño debe ver el detalle.
    if (sync?.salesRejected) {
        const items = Array.isArray(sync.salesRejectedList) ? sync.salesRejectedList : [];
        return (
            <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[250] flex flex-col items-center gap-2 max-w-[92vw]">
                {showRejectedDetail && (
                    <div
                        role="dialog"
                        aria-label="Detalle de ventas con problema"
                        data-testid="nube-sales-rejected-popover"
                        className="w-80 max-w-[90vw] rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 shadow-xl p-3.5 text-left space-y-2.5"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-black text-red-700 dark:text-red-300">
                                Ventas con problema al enviar ({sync.salesRejected})
                            </p>
                            <button
                                type="button"
                                onClick={() => setShowRejectedDetail(false)}
                                className="text-[11px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                                Cerrar
                            </button>
                        </div>
                        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                            {(items.length ? items.slice(0, 5) : [{ error: sync.salesRejectedError || 'La Caja Principal rechazó la venta.' }]).map((item, idx) => (
                                <li key={item.id || idx} className="rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-100 dark:border-red-900/60 px-2.5 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                                    {Number.isFinite(Number(item.totalUsd)) && (
                                        <span className="font-black text-slate-900 dark:text-white mr-1.5">
                                            ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(round2(Number(item.totalUsd)))}
                                        </span>
                                    )}
                                    <span>{item.error}</span>
                                </li>
                            ))}
                        </ul>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                data-testid="nube-sales-rejected-retry"
                                onClick={() => {
                                    setShowRejectedDetail(false);
                                    sync.retryRejectedSales?.();
                                }}
                                className="flex-1 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-black py-2 cursor-pointer"
                            >
                                Reintentar ahora
                            </button>
                        </div>
                    </div>
                )}
                <button
                    type="button"
                    data-testid="nube-sales-rejected"
                    title={sync.salesRejectedError || 'La Caja Principal rechazó la venta · Toca para ver detalle'}
                    onClick={() => setShowRejectedDetail((v) => !v)}
                    className="rounded-full bg-red-700/95 hover:bg-red-800 text-white text-xs font-bold px-3.5 py-1.5 shadow-lg cursor-pointer"
                >
                    {sync.salesRejected} venta(s) con problema · ver detalle
                </button>
            </div>
        );
    }
    // CASO-011: anulaciones que el servidor no aceptó (p. ej. carnet revocado antes de subir).
    if (sync?.voidsRejected) {
        return (
            <button type="button" data-testid="nube-voids-rejected"
                title="La Caja Principal no aceptó la anulación · Toca para reintentar"
                onClick={() => sync.retryRejectedVoids?.()}
                className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[250] rounded-full bg-red-700/95 text-white text-xs font-bold px-3 py-1.5 shadow-lg cursor-pointer">
                {sync.voidsRejected} anulación(es) con problema · reintentar
            </button>
        );
    }
    if (recoveredNotice && !isSelfMaster) {
        return (
            <button
                type="button"
                role="status"
                data-testid="nube-sync-recovered"
                title="Toca para cerrar"
                onClick={() => setRecoveredNotice(false)}
                className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[250] rounded-full bg-emerald-700/95 hover:bg-emerald-800 text-white text-xs font-bold px-3.5 py-1.5 shadow-lg cursor-pointer"
            >
                {lanMode ? '¡Conectado con la Caja Principal! Todo al día' : '¡Conectado! Todos los cambios están al día'}
            </button>
        );
    }
    if (!pending && !voids && !lastError) return null;
    const queuedSummary = [
        sync.salesPending ? `${sync.salesPending} venta(s)` : '',
        voids ? `${voids} anulación(es)` : '',
    ].filter(Boolean).join(' y ');
    const isLicenseSuspendedErr = /licencia suspendida/i.test(String(lastError || ''))
        || getNubeLicense()?.status === 'suspended';
    const text = isLicenseSuspendedErr
        ? `Licencia suspendida · sincronización en pausa${pending ? ` (${pending} pendiente${pending === 1 ? '' : 's'})` : ''}`
        : (sync.salesPending || voids)
            ? (lanMode
                ? `Sin conexión con la Caja Principal · ${queuedSummary} guardadas aquí`
                : `Sin internet · ${queuedSummary} por subir`)
            : lastError
                ? (lanMode
                    ? `Sin conexión con la Caja Principal${pending ? ` · ${pending} cambio(s) guardados aquí` : ''}`
                    : `Sin actualizar${pending ? ` · ${pending} por subir` : ''}`)
                : `${pending} cambio(s) por enviar`;
    return (
        <div role="status" title={lastError || ''} data-testid="nube-sync-badge"
            className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-[250] rounded-full text-white text-xs font-bold px-3.5 py-1.5 shadow-lg ${
                isLicenseSuspendedErr ? 'bg-rose-700/95' : 'bg-slate-900/90'
            }`}>
            {text}
        </div>
    );
}

const IMPORT_LABELS = {
    products: 'productos', customers: 'clientes', suppliers: 'proveedores',
    payment_methods: 'métodos de pago', settings: 'ajustes (categorías)',
};
