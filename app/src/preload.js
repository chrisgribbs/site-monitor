'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sm', {
  get: () => ipcRenderer.invoke('get'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  checkNow: () => ipcRenderer.invoke('check-now'),
  open: url => ipcRenderer.invoke('open', url),
  saveSettings: s => ipcRenderer.invoke('save-settings', s),
  onState: fn => ipcRenderer.on('state', (e, s) => fn(s))
});
