'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('app:info'),
  pendingFile: () => ipcRenderer.invoke('app:pendingFile'),
  setTheme: (t) => ipcRenderer.invoke('app:theme', t),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  list: () => ipcRenderer.invoke('projects:list'),
  load: (id) => ipcRenderer.invoke('projects:load', id),
  save: (p) => ipcRenderer.invoke('projects:save', p),
  remove: (id) => ipcRenderer.invoke('projects:remove', id),
  openFile: (o) => ipcRenderer.invoke('file:open', o),
  saveFile: (o) => ipcRenderer.invoke('file:save', o),
  pdf: (o) => ipcRenderer.invoke('file:pdf', o),
  onFileOpened: (cb) => ipcRenderer.on('file:opened', (_e, payload) => cb(payload)),
});
