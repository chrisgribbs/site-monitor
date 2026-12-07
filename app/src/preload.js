'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sm', {
  get: () => ipcRenderer.invoke('get'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  checkSite: domain => ipcRenderer.invoke('check-site', domain),
  setIssue: (domain, id, status) => ipcRenderer.invoke('set-issue', domain, id, status),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  openReleases: () => ipcRenderer.invoke('open-releases'),
  testKey: (domain, key) => ipcRenderer.invoke('test-key', domain, key),
  testUptime: key => ipcRenderer.invoke('test-uptime', key),
  aiSignIn: () => ipcRenderer.invoke('ai-signin'),
  aiSignOut: () => ipcRenderer.invoke('ai-signout'),
  aiTest: key => ipcRenderer.invoke('ai-test', key),
  aiAsk: (domain, issueId, messages) => ipcRenderer.invoke('ai-ask', domain, issueId, messages),
  testWhatsapp: (phone, key) => ipcRenderer.invoke('test-whatsapp', phone, key),
  testNtfy: topic => ipcRenderer.invoke('test-ntfy', topic),
  reorder: order => ipcRenderer.invoke('reorder', order),
  checkNow: () => ipcRenderer.invoke('check-now'),
  open: url => ipcRenderer.invoke('open', url),
  saveSettings: s => ipcRenderer.invoke('save-settings', s),
  onState: fn => ipcRenderer.on('state', (e, s) => fn(s))
});
