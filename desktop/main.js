const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { createAutoUpdaterController } = require('./updater');

let mainWindow = null;
let lanServerHandle = null;
let startingServerPromise = null;
let backupTimer = null;
let updaterCtrl = null;
let cachedDefaultLogoDataUrl = undefined;
let tray = null;
let isQuitting = false;
let trayHintShown = false;
const launchedInBackground = process.argv.includes('--background');

function getDefaultLogoDataUrl() {
  if (cachedDefaultLogoDataUrl !== undefined) return cachedDefaultLogoDataUrl;
  try {
    const staticDir = resolveStaticDistDir();
    if (!staticDir) {
      cachedDefaultLogoDataUrl = null;
      return null;
    }
    const logoPath = path.join(staticDir, 'logo.png');
    if (!fs.existsSync(logoPath)) {
      cachedDefaultLogoDataUrl = null;
      return null;
    }
    const buf = fs.readFileSync(logoPath);
    cachedDefaultLogoDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
    return cachedDefaultLogoDataUrl;
  } catch {
    cachedDefaultLogoDataUrl = null;
    return null;
  }
}

async function listSystemPrinters() {
  try {
    const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
    if (!wc) return [];
    const raw = typeof wc.getPrintersAsync === 'function'
      ? await wc.getPrintersAsync()
      : (typeof wc.getPrinters === 'function' ? wc.getPrinters() : []);
    return (Array.isArray(raw) ? raw : []).map((p) => ({
      name: String(p.name || ''),
      displayName: String(p.displayName || p.name || ''),
      isDefault: Boolean(p.isDefault),
      status: p.status ?? 0,
    })).filter((p) => p.name);
  } catch (err) {
    console.error('[PRINTER] Error listando impresoras:', err);
    return [];
  }
}

async function printHtmlSilentInElectron({ html, deviceName = '', paperWidth = '58' } = {}) {
  if (typeof html !== 'string' || !html.trim()) {
    return { ok: false, error: 'HTML de ticket vacío.' };
  }
  if (html.length > 512_000) {
    return { ok: false, error: 'El ticket excede el tamaño máximo permitido.' };
  }

  let preparedHtml = html;
  const defaultLogo = getDefaultLogoDataUrl();
  if (defaultLogo) {
    preparedHtml = preparedHtml.replace(/src=(["'])(?:\.\/|\/)logo\.png\1/gi, `src="${defaultLogo}"`);
  }

  const widthPx = String(paperWidth) === '80' ? 320 : 240;
  const printWin = new BrowserWindow({
    show: false,
    width: widthPx,
    height: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      javascript: false,
    },
  });

  try {
    await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(preparedHtml)}`);
    // Dar un pequeño margen para renderizado de fuentes/imágenes antes de imprimir
    await new Promise((r) => setTimeout(r, 120));

    const printOptions = {
      silent: true,
      printBackground: true,
      margins: { marginType: 'none' },
    };
    const trimmedDevice = String(deviceName || '').trim();
    if (trimmedDevice) {
      printOptions.deviceName = trimmedDevice;
    }

    const result = await new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: 'Tiempo de espera agotado al imprimir.' });
        }
      }, 15_000);

      printWin.webContents.print(printOptions, (success, failureReason) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        if (success) {
          resolve({ ok: true });
        } else {
          resolve({ ok: false, error: failureReason || 'No se pudo enviar el ticket a la impresora.' });
        }
      });
    });

    return result;
  } catch (err) {
    return { ok: false, error: err?.message || 'Error inesperado al imprimir.' };
  } finally {
    try {
      if (!printWin.isDestroyed()) printWin.close();
    } catch { /* ignore */ }
  }
}

function getElectronAutoUpdater() {
  try {
    return require('electron-updater').autoUpdater;
  } catch {
    return null;
  }
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'lan-desktop-config.json');
}

function readDesktopConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return { role: null, serverUrl: null, port: 47800 };
  }
}

function writeDesktopConfig(cfg) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
  return cfg;
}

async function loadLanServerModule() {
  const modPath = path.join(__dirname, 'server', 'lanServer.mjs');
  return import(pathToFileURL(modPath).href);
}

async function loadLanRecoveryModule() {
  const modPath = path.join(__dirname, 'server', 'lanRecovery.mjs');
  return import(pathToFileURL(modPath).href);
}

async function stopMasterServer() {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  destroyTray();
  if (lanServerHandle) {
    const handle = lanServerHandle;
    lanServerHandle = null;
    await handle.close().catch(() => {});
  }
}

function resolveWindowIconPath() {
  const staticDir = resolveStaticDistDir();
  const candidates = [
    path.join(__dirname, 'build/icon.ico'),
    ...(staticDir
      ? [
          path.join(staticDir, 'favicon.ico'),
          path.join(staticDir, 'pwa-512x512.png'),
        ]
      : []),
    path.join(__dirname, '../public/favicon.ico'),
    path.join(__dirname, '../public/pwa-512x512.png'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) return filePath;
    } catch {
      /* probar siguiente ícono */
    }
  }
  return undefined;
}

function resolveTrayIcon() {
  const staticDir = resolveStaticDistDir();
  const candidates = [
    path.join(__dirname, 'build/icon.ico'),
    ...(staticDir
      ? [
          path.join(staticDir, 'favicon.ico'),
          path.join(staticDir, 'pwa-192x192.png'),
          path.join(staticDir, 'logo-lan-mark.png'),
          path.join(staticDir, 'logo.png'),
        ]
      : []),
    path.join(__dirname, '../public/favicon.ico'),
    path.join(__dirname, '../public/pwa-192x192.png'),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const img = nativeImage.createFromPath(filePath);
      if (img && !img.isEmpty()) {
        // Los .ico multi-resolución ya traen frames nítidos de 16/24/32 px para HiDPI.
        return filePath.toLowerCase().endsWith('.ico') ? img : img.resize({ width: 16, height: 16 });
      }
    } catch {
      /* probar siguiente ícono */
    }
  }
  return nativeImage.createEmpty();
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function getAutoStartEnabled() {
  const cfg = readDesktopConfig();
  if (typeof cfg.autoStart === 'boolean') return cfg.autoStart;
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      return Boolean(app.getLoginItemSettings({ args: ['--background'] }).openAtLogin);
    } catch {
      return false;
    }
  }
  return false;
}

function applyAutoStartSetting(enabled) {
  const next = Boolean(enabled);
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      app.setLoginItemSettings({
        openAtLogin: next,
        path: process.execPath,
        args: ['--background'],
      });
    } catch (err) {
      console.warn('[LAN] No se pudo aplicar inicio automático:', err?.message || err);
    }
  }
  const current = readDesktopConfig();
  writeDesktopConfig({ ...current, autoStart: next });
  updateTrayMenu();
  return next;
}

async function confirmAndQuitMaster() {
  try {
    const parent = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() ? mainWindow : undefined;
    const { response } = await dialog.showMessageBox(parent, {
      type: 'warning',
      title: 'Cerrar Caja Principal',
      message: '¿Seguro que deseas cerrar la Caja Principal por completo?',
      detail: 'Al salir, las demás cajas de la red local perderán la conexión hasta que vuelvas a abrir el sistema.',
      buttons: ['Seguir en segundo plano', 'Salir completamente'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 1) {
      isQuitting = true;
      app.quit();
    }
  } catch {
    isQuitting = true;
    app.quit();
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'Caja Principal activa (servidor LAN)', enabled: false },
    { type: 'separator' },
    { label: 'Abrir Precios al Día', click: () => showMainWindow() },
    {
      label: 'Iniciar automáticamente con Windows',
      type: 'checkbox',
      checked: getAutoStartEnabled(),
      enabled: process.platform === 'win32',
      click: (item) => applyAutoStartSetting(item.checked),
    },
    { type: 'separator' },
    { label: 'Salir completamente (apagar Caja Principal)', click: () => { void confirmAndQuitMaster(); } },
  ]);
  tray.setContextMenu(menu);
}

function ensureMasterTray() {
  if (!lanServerHandle) return;
  if (!tray) {
    try {
      tray = new Tray(resolveTrayIcon());
      tray.setToolTip('Precios al Día — Caja Principal activa');
      tray.on('click', () => showMainWindow());
      tray.on('double-click', () => showMainWindow());
    } catch (err) {
      console.warn('[LAN] No se pudo crear el ícono de bandeja:', err?.message || err);
      tray = null;
      return;
    }
  }
  updateTrayMenu();
}

function destroyTray() {
  if (tray) {
    try {
      tray.destroy();
    } catch {
      /* ignore */
    }
    tray = null;
  }
}

function resolveStaticDistDir() {
  const candidates = app.isPackaged
    ? [path.join(__dirname, 'dist-web'), path.join(process.resourcesPath, 'dist')]
    : [path.join(__dirname, '../dist'), path.join(__dirname, 'dist-web')];
  return candidates.find((dir) => fs.existsSync(dir)) || null;
}

async function startMasterServer(port = 47800) {
  if (lanServerHandle) return lanServerHandle;
  if (startingServerPromise) return startingServerPromise;
  startingServerPromise = (async () => {
    try {
      const { createLanServer } = await loadLanServerModule();
      const { startMasterWithRecovery } = await loadLanRecoveryModule();
      const userData = app.getPath('userData');
      const dataDir = path.join(userData, 'pdn-lan-db');
      const imagesDir = path.join(userData, 'pdn-lan-images');
      const backupsDir = path.join(userData, 'pdn-lan-backups');
      const staticDir = resolveStaticDistDir();
      const { server, recovered, backupFile } = await startMasterWithRecovery({
        dataDir,
        backupsDir,
        port,
        startServer: () => createLanServer({
          port,
          dataDir,
          imagesDir,
          backupsDir,
          staticDir,
          cloudUrl: process.env.PDN_CLOUD_BRIDGE_URL || process.env.VITE_LAN_CLOUD_URL || '',
          cloudAnonKey: process.env.PDN_CLOUD_BRIDGE_KEY || process.env.VITE_LAN_CLOUD_KEY || '',
          listPrinters: listSystemPrinters,
          printHtmlSilent: printHtmlSilentInElectron,
        }),
      });
      lanServerHandle = server;
      if (recovered) {
        console.warn('[LAN] Base local recuperada automáticamente desde respaldo:', backupFile);
        setTimeout(() => {
          const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
          dialog.showMessageBox(parent, {
            type: 'info',
            title: 'Respaldo restaurado automáticamente',
            message: 'Tu Caja Principal se recuperó tras un corte inesperado.',
            detail: `Se restauró automáticamente el respaldo más reciente (${backupFile}). La carpeta anterior quedó guardada aparte por seguridad.`,
            buttons: ['Entendido'],
            noLink: true,
          }).catch(() => {});
        }, 1200);
      }
      // T14 (C20): Respaldo atómico cada 30 minutos solo si hubo mutaciones locales.
      backupTimer = setInterval(() => {
        lanServerHandle?.saveDiskBackupNow?.({ onlyIfDirty: true }).catch(() => {});
      }, 30 * 60_000);
      backupTimer.unref?.();
      return lanServerHandle;
    } finally {
      startingServerPromise = null;
    }
  })();
  return startingServerPromise;
}

function registerLanIpc() {
  ipcMain.handle('lan:getConfig', async () => {
    const cfg = readDesktopConfig();
    // Si el cliente tenía inicio automático activado, refrescar la ruta actual del ejecutable.
    if (cfg.autoStart === true) {
      applyAutoStartSetting(true);
    }
    if (cfg.role === 'master') {
      const srv = await startMasterServer(cfg.port || 47800);
      return { ...cfg, serverUrl: srv.baseUrl, urls: srv.urls, localAdminSecret: srv.localAdminSecret, running: true };
    }
    return { ...cfg, running: false };
  });

  ipcMain.handle('lan:setMasterMode', async (_event, { port = 47800 } = {}) => {
    try {
      const prevCfg = readDesktopConfig();
      const srv = await startMasterServer(port);
      const autoStart = typeof prevCfg.autoStart === 'boolean'
        ? prevCfg.autoStart
        : process.platform === 'win32';
      const cfg = writeDesktopConfig({ role: 'master', serverUrl: srv.baseUrl, port: srv.port, autoStart });
      applyAutoStartSetting(autoStart);
      ensureMasterTray();
      return { ok: true, ...cfg, urls: srv.urls, localAdminSecret: srv.localAdminSecret };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('lan:setClientMode', async (_event, { serverUrl }) => {
    await stopMasterServer();
    applyAutoStartSetting(false);
    const cfg = writeDesktopConfig({ role: 'client', serverUrl, port: 47800, autoStart: false });
    return { ok: true, ...cfg };
  });

  ipcMain.handle('lan:resetRole', async () => {
    await stopMasterServer();
    applyAutoStartSetting(false);
    const cfg = writeDesktopConfig({ role: null, serverUrl: null, port: 47800, autoStart: false });
    return { ok: true, ...cfg };
  });

  ipcMain.handle('lan:getAutoStart', async () => {
    return {
      ok: true,
      supported: process.platform === 'win32',
      enabled: getAutoStartEnabled(),
    };
  });

  ipcMain.handle('lan:setAutoStart', async (_event, { enabled } = {}) => {
    const next = applyAutoStartSetting(Boolean(enabled));
    return {
      ok: true,
      supported: process.platform === 'win32',
      enabled: next,
    };
  });

  ipcMain.handle('lan:discoverServers', async () => {
    const { discoverLanServers } = await loadLanServerModule();
    return discoverLanServers({ timeoutMs: 1600 });
  });

  ipcMain.handle('lan:getServerStatus', async () => {
    if (!lanServerHandle) return { running: false, urls: [] };
    return { running: true, baseUrl: lanServerHandle.baseUrl, urls: lanServerHandle.urls, port: lanServerHandle.port };
  });

function buildFirewallScript(exePath, tcpPort = 47800) {
  const safeExe = String(exePath || '').replace(/'/g, "''");
  const safePort = Number.isInteger(Number(tcpPort)) && Number(tcpPort) > 0 && Number(tcpPort) <= 65535
    ? Number(tcpPort)
    : 47800;
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    "Remove-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-HTTP-TCP' -ErrorAction SilentlyContinue",
    `New-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-HTTP-TCP' -Description 'Precios al Dia LAN HTTP y SSE (solo red local)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${safePort} -RemoteAddress LocalSubnet -Profile Any | Out-Null`,
    "Remove-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-Discovery-UDP' -ErrorAction SilentlyContinue",
    "New-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-Discovery-UDP' -Description 'Precios al Dia LAN descubrimiento UDP (solo red local)' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 47801 -RemoteAddress LocalSubnet -Profile Any | Out-Null",
  ];
  if (safeExe && !/electron\.exe$/i.test(safeExe)) {
    lines.push(
      `$appPath = '${safeExe}'`,
      "Remove-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-App' -ErrorAction SilentlyContinue",
      "New-NetFirewallRule -DisplayName 'PreciosAlDiaLAN-App' -Description 'Precios al Dia LAN aplicacion (solo red local)' -Direction Inbound -Action Allow -Program $appPath -RemoteAddress LocalSubnet -Profile Any | Out-Null",
    );
  }
  return Buffer.from(lines.join('; '), 'utf16le').toString('base64');
}

function repairWindowsFirewallRules() {
  if (process.platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      error: 'El permiso automático de Firewall solo aplica en Windows.',
    });
  }
  const activePort = lanServerHandle?.port || readDesktopConfig()?.port || 47800;
  const innerEncoded = buildFirewallScript(process.execPath, activePort);
  const outerScript = [
    "$ErrorActionPreference = 'Stop'",
    'try {',
    `  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-EncodedCommand','${innerEncoded}') -Verb RunAs -Wait -PassThru`,
    '  if ($p.ExitCode -ne 0) { exit $p.ExitCode }',
    '} catch {',
    '  [Console]::Error.WriteLine($_.Exception.Message)',
    '  exit 1223',
    '}',
  ].join('; ');
  const outerEncoded = Buffer.from(outerScript, 'utf16le').toString('base64');

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', outerEncoded],
      { timeout: 60000 },
      (err, _stdout, stderr) => {
        if (!err) {
          resolve({ ok: true });
          return;
        }
        const code = Number(err.code);
        const rawErr = String(stderr || err.message || '').trim();
        if (code === 1223 || /cancel/i.test(rawErr)) {
          resolve({
            ok: false,
            error: 'Se canceló el permiso de administrador. Pulsa de nuevo y elige "Sí" en la ventana de Windows.',
          });
          return;
        }
        resolve({
          ok: false,
          error: rawErr || 'No se pudo configurar el Firewall de Windows.',
        });
      },
    );
  });
}

  ipcMain.handle('lan:exportBackupNow', async () => {
    if (!lanServerHandle) return { ok: false, error: 'Esta PC no es la Caja Principal.' };
    const filePath = await lanServerHandle.saveDiskBackupNow();
    return { ok: true, filePath };
  });

  ipcMain.handle('lan:repairFirewall', async () => {
    return repairWindowsFirewallRules();
  });

  ipcMain.handle('app:getUpdateState', async () => {
    return updaterCtrl?.getState() || {
      supported: false,
      currentVersion: app.getVersion(),
      status: 'unsupported',
      availableVersion: null,
      progressPercent: 0,
      downloaded: false,
      error: null,
      lastCheckedAt: null,
    };
  });

  ipcMain.handle('app:checkForUpdates', async () => {
    if (!updaterCtrl) return { ok: false, state: { supported: false, status: 'unsupported' } };
    return updaterCtrl.checkForUpdates({ manual: true });
  });

  ipcMain.handle('app:installUpdateNow', async () => {
    if (!updaterCtrl) return { ok: false, error: 'Actualizador no disponible.' };
    return updaterCtrl.installUpdateNow();
  });

  ipcMain.handle('printer:list', async () => {
    return listSystemPrinters();
  });

  ipcMain.handle('printer:printSilent', async (_event, opts = {}) => {
    return printHtmlSilentInElectron(opts);
  });
}

function createWindow() {
  const windowIcon = resolveWindowIconPath();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    show: false,
    backgroundColor: '#fbfaf7',
    title: 'Precios al Día',
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const indexPath = app.isPackaged
    ? (fs.existsSync(path.join(__dirname, 'dist-web/index.html'))
        ? path.join(__dirname, 'dist-web/index.html')
        : path.join(process.resourcesPath, 'dist/index.html'))
    : path.join(__dirname, '../dist/index.html');

  let shown = false;
  const revealWindow = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.maximize();
    mainWindow.show();
    mainWindow.focus();
  };

  mainWindow.once('ready-to-show', revealWindow);
  // Respaldo por si `ready-to-show` tarda en equipos lentos: garantiza mostrar la ventana.
  const showFallback = setTimeout(revealWindow, 4000);
  showFallback.unref?.();

  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[LAN] Error cargando interfaz:', code, desc);
    revealWindow();
  });

  mainWindow.loadFile(indexPath);

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      (input.control && input.shift && input.key.toLowerCase() === 'i') ||
      input.key === 'F12'
    ) {
      // Solo permitir DevTools en desarrollo; en instaladores empaquetados bloquear para proteger licencia y sesiones.
      if (!app.isPackaged) {
        mainWindow.webContents.toggleDevTools();
      }
      event.preventDefault();
    }
    if (
      (input.control && input.key.toLowerCase() === 'r') ||
      input.key === 'F5'
    ) {
      mainWindow.reload();
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && lanServerHandle) {
      event.preventDefault();
      ensureMasterTray();
      mainWindow.hide();
      if (!trayHintShown && process.platform === 'win32' && tray) {
        trayHintShown = true;
        try {
          tray.displayBalloon({
            title: 'Precios al Día sigue activo',
            content: 'La Caja Principal quedó en segundo plano para mantener conectadas a las demás cajas. Haz clic en el ícono para abrirla.',
          });
        } catch {
          /* ignore */
        }
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.preciosaldia.lan');
}

const gotInstanceLock = app.requestSingleInstanceLock();

if (!gotInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    updaterCtrl = createAutoUpdaterController({
      app,
      autoUpdater: getElectronAutoUpdater(),
      getMainWindow: () => mainWindow,
      beforeInstall: async () => {
        isQuitting = true;
        await stopMasterServer();
      },
    });
    registerLanIpc();
    const cfg = readDesktopConfig();
    // Si el cliente tenía inicio automático activado, refrescar la ruta actual del ejecutable.
    if (cfg.autoStart === true) {
      applyAutoStartSetting(true);
    }
    if (cfg.role === 'master') {
      await startMasterServer(cfg.port || 47800).catch((err) => {
        console.error('[LAN] Error iniciando servidor maestro:', err);
      });
      ensureMasterTray();
    }
    if (!(cfg.role === 'master' && launchedInBackground)) {
      createWindow();
    }
    updaterCtrl.startSchedule();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('before-quit', async (event) => {
  isQuitting = true;
  updaterCtrl?.stopSchedule?.();
  if (lanServerHandle) {
    event.preventDefault();
    await stopMasterServer();
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (lanServerHandle && !isQuitting) {
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
