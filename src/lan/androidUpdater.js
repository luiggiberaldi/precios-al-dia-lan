/**
 * Auto-actualizador para Android (Capacitor) usando los mismos GitHub Releases
 * que la versión de escritorio (luiggiberaldi/precios-al-dia-lan).
 *
 * Expone la misma interfaz que window.electronAPI.updater para reutilizar
 * LanUpdateBanner.jsx y el botón "Buscar actualizaciones" sin duplicar UI.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

const GITHUB_RELEASES_LATEST_URL = 'https://api.github.com/repos/luiggiberaldi/precios-al-dia-lan/releases/latest';

const NativeAppUpdater = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
    ? registerPlugin('AppUpdater')
    : null;

function parseSemver(raw) {
    const clean = String(raw || '').trim().replace(/^v/i, '').split('-')[0];
    const parts = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isNewerVersion(candidate, current) {
    const a = parseSemver(candidate);
    const b = parseSemver(current);
    for (let i = 0; i < 3; i += 1) {
        if (a[i] > b[i]) return true;
        if (a[i] < b[i]) return false;
    }
    return false;
}

let singleton = null;

export function getAndroidUpdaterApi() {
    if (!NativeAppUpdater) return null;
    if (singleton) return singleton;

    const listeners = new Set();
    let downloadedFilePath = null;
    let checkInFlight = null;
    let progressAttached = false;

    let state = {
        supported: true,
        platform: 'android',
        status: 'idle',
        currentVersion: import.meta.env.VITE_APP_VERSION || '2.3.53',
        availableVersion: null,
        releaseNotes: '',
        progressPercent: 0,
        transferredBytes: 0,
        totalBytes: 0,
        bytesPerSecond: 0,
        lastCheckedAt: null,
        error: null,
    };

    const emit = (patch) => {
        state = { ...state, ...patch };
        for (const fn of listeners) {
            try { fn(state); } catch { /* noop */ }
        }
        return state;
    };

    const ensureProgressListener = async () => {
        if (progressAttached) return;
        progressAttached = true;
        try {
            await NativeAppUpdater.addListener('downloadProgress', (ev) => {
                emit({
                    status: 'downloading',
                    progressPercent: Number(ev?.percent || 0),
                    transferredBytes: Number(ev?.transferredBytes || 0),
                    totalBytes: Number(ev?.totalBytes || 0),
                    bytesPerSecond: Number(ev?.bytesPerSecond || 0),
                });
            });
        } catch {
            // Si falla el listener seguimos sin porcentaje en vivo
        }
    };

    const readInstalledVersion = async () => {
        try {
            const info = await NativeAppUpdater.getAppVersion();
            if (info?.versionName) {
                emit({ currentVersion: String(info.versionName) });
                return String(info.versionName);
            }
        } catch { /* fallback a VITE_APP_VERSION */ }
        return state.currentVersion;
    };

    const checkNow = async () => {
        if (checkInFlight) return checkInFlight;
        checkInFlight = (async () => {
            const currentVersion = await readInstalledVersion();
            emit({ status: 'checking', error: null, needsDownload: false, lastCheckedAt: new Date().toISOString() });

            try {
                const resp = await fetch(GITHUB_RELEASES_LATEST_URL, {
                    headers: { Accept: 'application/vnd.github+json' },
                    cache: 'no-store',
                });
                if (!resp.ok) {
                    throw new Error(`No se pudo consultar actualizaciones (HTTP ${resp.status})`);
                }
                const release = await resp.json();
                const latestVersion = String(release?.tag_name || release?.name || '').replace(/^v/i, '').trim();
                const assets = Array.isArray(release?.assets) ? release.assets : [];
                const apkAsset = assets.find((a) => /\.apk$/i.test(String(a?.name || '')) && a?.browser_download_url);

                if (!latestVersion || !apkAsset || !isNewerVersion(latestVersion, currentVersion)) {
                    emit({
                        status: 'up-to-date',
                        availableVersion: null,
                        error: null,
                        lastCheckedAt: new Date().toISOString(),
                    });
                    return state;
                }

                const notes = String(release?.body || '').trim();
                emit({
                    status: 'available',
                    availableVersion: latestVersion,
                    releaseNotes: notes,
                    progressPercent: 0,
                    transferredBytes: 0,
                    totalBytes: Number(apkAsset.size || 0),
                    error: null,
                });

                await ensureProgressListener();
                emit({ status: 'downloading' });
                const dl = await NativeAppUpdater.downloadApk({
                    url: apkAsset.browser_download_url,
                    fileName: apkAsset.name || `Precios-al-Dia-v${latestVersion}.apk`,
                });
                downloadedFilePath = dl?.filePath || null;
                emit({
                    status: 'downloaded',
                    progressPercent: 100,
                    error: null,
                });
                return state;
            } catch (err) {
                const msg = err?.message || 'Sin conexión para buscar actualizaciones.';
                emit({ status: 'error', error: msg });
                return state;
            } finally {
                checkInFlight = null;
            }
        })();
        return checkInFlight;
    };

    const installNow = async () => {
        if (!downloadedFilePath) {
            emit({ needsDownload: true, error: 'Aún no se ha descargado el archivo.' });
            return { ok: false, error: 'Aún no se ha descargado el archivo.' };
        }
        emit({ error: null });
        try {
            const res = await NativeAppUpdater.installApk({ filePath: downloadedFilePath });
            if (res?.needsPermission) {
                emit({
                    error: 'Activa "Permitir desde esta fuente" para Precios al Día y vuelve a tocar Instalar.',
                });
                return { ok: false, needsPermission: true };
            }
            if (!res?.ok) emit({ error: 'No se pudo abrir el instalador de Android.' });
            return { ok: Boolean(res?.ok) };
        } catch (err) {
            const needsDownload = err?.code === 'APK_NOT_FOUND';
            if (needsDownload) downloadedFilePath = null;
            emit({ needsDownload, error: err?.message || 'No se pudo abrir el instalador de Android.' });
            return { ok: false, error: err?.message };
        }
    };

    // Comprobación automática silenciosa al arrancar (igual que en Windows)
    readInstalledVersion().then(() => {
        setTimeout(() => {
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                checkNow().catch(() => {});
            }
        }, 8000);
    });

    singleton = {
        getState: async () => state,
        checkNow,
        installNow,
        onStateChange: (cb) => {
            if (typeof cb !== 'function') return () => {};
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
    };
    return singleton;
}
