import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/types';

const api: Api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  testConnection: (s) => ipcRenderer.invoke('printer:test', s),
  print: (jobs) => ipcRenderer.invoke('printer:print', jobs),
  version: () => ipcRenderer.invoke('app:version'),

  getHub: () => ipcRenderer.invoke('hub:get'),
  saveHub: (s) => ipcRenderer.invoke('hub:save', s),
  newHubKey: () => ipcRenderer.invoke('hub:newkey'),
  copy: (text) => ipcRenderer.invoke('clipboard:copy', text),
  onHubRender: (cb) => { ipcRenderer.on('hub:render', (_e, id, labels) => cb(id, labels)); },
  hubRendered: (id, result) => ipcRenderer.send('hub:rendered', id, result),
  onHubPrinted: (cb) => { ipcRenderer.on('hub:printed', (_e, r) => cb(r)); },

  listCustom: () => ipcRenderer.invoke('custom:list'),
  saveCustom: (list) => ipcRenderer.invoke('custom:save', list),
  exportTemplate: (t) => ipcRenderer.invoke('custom:export', t),
  importTemplate: () => ipcRenderer.invoke('custom:import'),

  getUpdate: () => ipcRenderer.invoke('update:get'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => { ipcRenderer.on('update:status', (_e, s) => cb(s)); },
};
contextBridge.exposeInMainWorld('caprock', api);

// Used only by the automated self-test; the main process ignores these otherwise.
contextBridge.exposeInMainWorld('caprockSelftest', {
  shot: (name: string) => ipcRenderer.invoke('selftest:shot', name),
  save: (name: string, data: Uint8Array | string) => ipcRenderer.invoke('selftest:save', name, data),
  done: () => ipcRenderer.invoke('selftest:done'),
  hub: () => ipcRenderer.invoke('selftest:hub'),
});
