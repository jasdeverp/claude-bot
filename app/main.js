'use strict'
// Claude Bot – aplikacja na macOS (Electron). Okno ustawień + sterowanie botem.

const { app, BrowserWindow, ipcMain, safeStorage, shell, nativeTheme } = require('electron')
const path = require('path')
const fs = require('fs')

// dane bota (pamięć, log) w folderze aplikacji użytkownika, nie w paczce .app (ta jest tylko do odczytu)
process.env.CLAUDE_BOT_DATA = path.join(app.getPath('userData'), 'data')

const defaults = require('./core/defaults')
const { BotRunner, pingServer } = require('./core/runner')
const { testModel } = require('./core/lib/llm')
const log = require('./core/lib/log')

const SETTINGS = path.join(app.getPath('userData'), 'settings.json')
let settings = null // wczytywane po starcie aplikacji (pęk kluczy działa dopiero wtedy)
let win = null
let runner = null

// ---------- ustawienia (klucz API szyfrowany przez pęk kluczy macOS) ----------
function merge (d, u) {
  const out = { ...d }
  for (const k of Object.keys(u || {})) out[k] = (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) ? { ...d[k], ...u[k] } : u[k]
  return out
}

function withActiveKey (s) { // klucz bieżącego dostawcy trafia do ai.apiKey, którego używa bot
  s.ai.keys = s.ai.keys || {}
  s.ai.apiKey = s.ai.keys[s.ai.provider] || ''
  return s
}

function loadSettings () {
  let raw = {}
  try { raw = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) } catch (e) {}
  const s = merge(defaults(), raw)
  s.ai.keys = {}
  if (raw.ai && raw.ai.keysEnc && safeStorage.isEncryptionAvailable()) {
    try { s.ai.keys = JSON.parse(safeStorage.decryptString(Buffer.from(raw.ai.keysEnc, 'base64'))) } catch (e) { s.ai.keys = {} }
  }
  delete s.ai.keysEnc
  return withActiveKey(s)
}

function saveSettings (s) {
  settings = withActiveKey(merge(defaults(), s))
  const disk = JSON.parse(JSON.stringify(settings))
  delete disk.ai.apiKey
  if (disk.ai.keys && Object.values(disk.ai.keys).some(Boolean) && safeStorage.isEncryptionAvailable()) {
    disk.ai.keysEnc = safeStorage.encryptString(JSON.stringify(disk.ai.keys)).toString('base64')
  }
  delete disk.ai.keys // nigdy jawnym tekstem na dysku
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true })
  fs.writeFileSync(SETTINGS, JSON.stringify(disk, null, 2))
}

// ---------- okno ----------
function send (channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data) }

function createWindow () {
  win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    title: 'Claude Bot',
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#f5f5f7',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  win.loadFile(path.join(__dirname, 'ui', 'index.html'))
  // linki otwieraj w przeglądarce, nie w oknie aplikacji
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
}

app.whenReady().then(() => {
  settings = loadSettings()
  runner = new BotRunner(() => settings)
  runner.on('status', (s) => send('status', s))
  runner.on('server', (s) => send('server', s))
  runner.on('chat', (c) => send('chat', c))
  runner.on('msa', (m) => send('msa', m))
  log.onLine((l) => send('log', l))
  if (settings.app.autoJoin) runner.setAuto(true)

  ipcMain.handle('settings:get', () => settings)
  ipcMain.handle('settings:save', (e, s) => { saveSettings(s); runner.setAuto(!!settings.app.autoJoin); return { ok: true, restart: runner.state === 'online' } })
  ipcMain.handle('bot:start', () => { runner.start(); return true })
  ipcMain.handle('bot:stop', () => { runner.stop(); return true })
  ipcMain.handle('bot:restart', () => { runner.stop('restart'); setTimeout(() => runner.start(), 1500); return true })
  ipcMain.handle('bot:say', (e, text) => { runner.say(String(text).slice(0, 240)); return true })
  ipcMain.handle('server:ping', (e, host, port) => pingServer(host, Number(port)))
  ipcMain.handle('model:test', async (e, ai) => {
    try { return await testModel(ai) } catch (err) { return { ok: false, error: err.message } }
  })
  ipcMain.handle('ollama:models', async (e, url) => {
    try {
      const r = await fetch(`${(url || 'http://localhost:11434').replace(/\/$/, '')}/api/tags`)
      const j = await r.json()
      return { ok: true, models: (j.models || []).map(m => m.name) }
    } catch (err) { return { ok: false, error: 'Ollama nie odpowiada – włącz aplikację Ollama' } }
  })
  ipcMain.handle('tasks:add', (e, text) => runner.addTask(text))
  ipcMain.handle('tasks:remove', (e, id) => { runner.removeTask(id); return true })
  ipcMain.handle('tasks:run', (e, id) => runner.runTaskNow(id))
  ipcMain.handle('bridge:open', () => {
    return shell.openPath(require('./core/lib/llm').ensureBridge(settings.ai))
  })
  ipcMain.handle('app:openUrl', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true })
  ipcMain.handle('app:openData', () => shell.openPath(process.env.CLAUDE_BOT_DATA))

  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', () => { if (runner) runner.dispose() })
