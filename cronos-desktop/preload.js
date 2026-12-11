'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('app:info'),
  pendingFile: () => ipcRenderer.invoke('app:pendingFile'),
  setTheme: (t) => ipcRenderer.invoke('app:theme', t),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  getFolder: () => ipcRenderer.invoke('folder:get'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  list: () => ipcRenderer.invoke('projects:list'),
  load: (id) => ipcRenderer.invoke('projects:load', id),
  save: (p) => ipcRenderer.invoke('projects:save', p),
  remove: (id) => ipcRenderer.invoke('projects:remove', id),
  openFile: (o) => ipcRenderer.invoke('file:open', o),
  saveFile: (o) => ipcRenderer.invoke('file:save', o),
  pdf: (o) => ipcRenderer.invoke('file:pdf', o),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => {
    for (const ch of ['update:available', 'update:progress', 'update:ready', 'update:error']) {
      ipcRenderer.on(ch, (_e, data) => cb(ch.slice(7), data));
    }
  },
  onFileOpened: (cb) => ipcRenderer.on('file:opened', (_e, payload) => cb(payload)),
});
