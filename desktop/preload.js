const { contextBridge, ipcRenderer } = require('electron');

// Exponer APIs seguras al contexto del navegador (frontend de React)
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  lan: {
    getConfig: () => ipcRenderer.invoke('lan:getConfig'),
    setMasterMode: (opts) => ipcRenderer.invoke('lan:setMasterMode', opts),
    setClientMode: (opts) => ipcRenderer.invoke('lan:setClientMode', opts),
    resetRole: () => ipcRenderer.invoke('lan:resetRole'),
    discoverServers: () => ipcRenderer.invoke('lan:discoverServers'),
    getServerStatus: () => ipcRenderer.invoke('lan:getServerStatus'),
    exportBackupNow: () => ipcRenderer.invoke('lan:exportBackupNow'),
    repairFirewall: () => ipcRenderer.invoke('lan:repairFirewall'),
    getAutoStart: () => ipcRenderer.invoke('lan:getAutoStart'),
    setAutoStart: (opts) => ipcRenderer.invoke('lan:setAutoStart', opts),
  },
  updater: {
    getState: () => ipcRenderer.invoke('app:getUpdateState'),
    checkNow: () => ipcRenderer.invoke('app:checkForUpdates'),
    installNow: () => ipcRenderer.invoke('app:installUpdateNow'),
    onStateChange: (cb) => {
      if (typeof cb !== 'function') return () => {};
      const listener = (_event, state) => cb(state);
      ipcRenderer.on('app:updateState', listener);
      return () => ipcRenderer.removeListener('app:updateState', listener);
    },
  },
  printer: {
    list: () => ipcRenderer.invoke('printer:list'),
    printSilent: (opts) => ipcRenderer.invoke('printer:printSilent', opts),
  },
});

window.addEventListener('DOMContentLoaded', () => {
  console.info('Precios al Día LAN: Entorno de escritorio inicializado.');
});
