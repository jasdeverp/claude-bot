'use strict'
// Bezpieczny most między oknem a aplikacją: okno widzi tylko te funkcje.
const { contextBridge, ipcRenderer } = require('electron')

const on = (channel) => (fn) => ipcRenderer.on(channel, (e, data) => fn(data))

contextBridge.exposeInMainWorld('claude', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  start: () => ipcRenderer.invoke('bot:start'),
  stop: () => ipcRenderer.invoke('bot:stop'),
  restart: () => ipcRenderer.invoke('bot:restart'),
  say: (t) => ipcRenderer.invoke('bot:say', t),
  ping: (host, port) => ipcRenderer.invoke('server:ping', host, port),
  testModel: (ai) => ipcRenderer.invoke('model:test', ai),
  ollamaModels: (url) => ipcRenderer.invoke('ollama:models', url),
  openData: () => ipcRenderer.invoke('app:openData'),
  addTask: (t) => ipcRenderer.invoke('tasks:add', t),
  removeTask: (id) => ipcRenderer.invoke('tasks:remove', id),
  runTask: (id) => ipcRenderer.invoke('tasks:run', id),
  openBridge: () => ipcRenderer.invoke('bridge:open'),
  onStatus: on('status'),
  onServer: on('server'),
  onLog: on('log'),
  onChat: on('chat'),
  onMsa: on('msa'),
  openUrl: (u) => ipcRenderer.invoke('app:openUrl', u),
  copy: (t) => ipcRenderer.invoke('app:copy', t),
  saveSkill: () => ipcRenderer.invoke('skill:save')
})
