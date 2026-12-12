'use strict'
// Bezpieczny most między oknem a aplikacją. Ogólne invoke/on (kanały „nazwa:akcja”), żeby nowe funkcje
// z poprawek działały bez wymiany całej aplikacji, plus stare skróty dla zgodności.
const { contextBridge, ipcRenderer } = require('electron')

const CH = /^[a-z]+:[a-zA-Z]+$/
const EVENTS = new Set(['status', 'server', 'log', 'chat', 'msa', 'update', 'view', 'code'])
const invoke = (ch, ...a) => { if (!CH.test(ch)) throw new Error('zły kanał'); return ipcRenderer.invoke(ch, ...a) }
const on = (ev, fn) => { if (!EVENTS.has(ev)) throw new Error('złe zdarzenie'); ipcRenderer.on(ev, (e, d) => fn(d)) }
const sub = (ev) => (fn) => on(ev, fn)

contextBridge.exposeInMainWorld('claude', {
  invoke, on,
  getSettings: () => invoke('settings:get'),
  saveSettings: (s) => invoke('settings:save', s),
  start: () => invoke('bot:start'),
  stop: () => invoke('bot:stop'),
  restart: () => invoke('bot:restart'),
  say: (t) => invoke('bot:say', t),
  ping: (host, port) => invoke('server:ping', host, port),
  testModel: (ai) => invoke('model:test', ai),
  ollamaModels: (url) => invoke('ollama:models', url),
  openData: () => invoke('app:openData'),
  addTask: (t) => invoke('tasks:add', t),
  removeTask: (id) => invoke('tasks:remove', id),
  runTask: (id) => invoke('tasks:run', id),
  openBridge: () => invoke('bridge:open'),
  openUrl: (u) => invoke('app:openUrl', u),
  copy: (t) => invoke('app:copy', t),
  saveSkill: () => invoke('skill:save'),
  onStatus: sub('status'), onServer: sub('server'), onLog: sub('log'), onChat: sub('chat'), onMsa: sub('msa')
})
