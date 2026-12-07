const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sama', {
  getState: () => ipcRenderer.invoke('state:get'),
  set: (key, on) => ipcRenderer.invoke('service:set', key, on),
  logs: (key) => ipcRenderer.invoke('logs:get', key),
  logsFolder: () => ipcRenderer.invoke('logs:folder'),
  dashboard: () => ipcRenderer.invoke('hub:dashboard'),
  openSite: () => ipcRenderer.invoke('website:open'),
  copySite: () => ipcRenderer.invoke('website:copy'),
  openTailscale: () => ipcRenderer.invoke('tailscale:open'),
  openFolder: (key) => ipcRenderer.invoke('folder:open', key),
  site: {
    preview: (k) => ipcRenderer.invoke('site:preview', k),
    open: (k) => ipcRenderer.invoke('site:open', k),
    copy: (k) => ipcRenderer.invoke('site:copy', k),
  },
  memorial: {
    readme: () => ipcRenderer.invoke('memorial:readme'),
    reseal: () => ipcRenderer.invoke('memorial:reseal'),
  },
  nocturne: {
    owner: () => ipcRenderer.invoke('nocturne:owner'),
  },
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  version: () => ipcRenderer.invoke('app:version'),
});
