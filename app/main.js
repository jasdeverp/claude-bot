'use strict'
// Claude Bot – POWŁOKA aplikacji na macOS (Electron): ustawienia, okno, skąd wczytać kod, aktualizacje, tryb dewelopera.
// Cała reszta (bot, model AI, okno) to „kod” (core/ + ui/), który da się podmienić w locie: poprawką z GitHuba
// albo w trybie dewelopera (~/ClaudeBotBridge/kod). Ten plik zmienia się rzadko – tylko w pełnej wersji.

const { app, BrowserWindow, ipcMain, safeStorage, shell, nativeTheme, clipboard } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const code = require('./shell/code')
const { createUpdates } = require('./shell/updates')

const DATA = path.join(app.getPath('userData'), 'data')
process.env.CLAUDE_BOT_DATA = DATA
const SETTINGS = path.join(app.getPath('userData'), 'settings.json')
const PATCH_DIR = code.patchDirectory(app.getPath('userData'))

let settings = null
let win = null
let current = null   // { root, kind, version }
let logic = null     // core/app.js po setup()
const bad = new Set() // źródła kodu, które się wysypały przy tym uruchomieniu
let watchers = []

// ---------- ustawienia (klucze API szyfrowane przez pęk kluczy macOS) ----------
function defaults () {
  try { return require(path.join(current ? current.root : __dirname, 'core', 'defaults'))() } catch (e) { return require('./core/defaults')() }
}
function merge (d, u) {
  const out = { ...d }
  for (const k of Object.keys(u || {})) out[k] = (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) ? { ...d[k], ...u[k] } : u[k]
  return out
}
function withActiveKey (s) {
  s.ai.keys = s.ai.keys || {}
  s.ai.apiKey = s.ai.keys[s.ai.provider] || ''
  if (s.ai.fallback) s.ai.fallback.apiKey = s.ai.keys[s.ai.fallback.provider] || ''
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
  if (disk.ai.fallback) delete disk.ai.fallback.apiKey
  if (disk.ai.keys && Object.values(disk.ai.keys).some(Boolean) && safeStorage.isEncryptionAvailable()) {
    disk.ai.keysEnc = safeStorage.encryptString(JSON.stringify(disk.ai.keys)).toString('base64')
  }
  delete disk.ai.keys // nigdy jawnym tekstem na dysku
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true })
  fs.writeFileSync(SETTINGS, JSON.stringify(disk, null, 2))
}

const bridgeDir = () => String(settings.ai.bridgeDir || '~/ClaudeBotBridge').replace(/^~(?=$|\/)/, os.homedir())
const devDir = () => path.join(bridgeDir(), 'kod')
function send (channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data) }

// ---------- kod: wczytaj / przeładuj ----------
const updates = createUpdates({
  patchDir: PATCH_DIR,
  getSettings: () => settings,
  current: () => current,
  reload: (why) => reloadCode(why),
  notify: (m) => send('update', m),
  // pełna aktualizacja: gdzie leży aplikacja (…/Claude Bot.app) – tylko w zainstalowanej wersji
  appBundle: () => app.isPackaged && process.platform === 'darwin' ? path.resolve(process.execPath, '..', '..', '..') : null,
  quit: () => app.quit()
})

function loadCode (resume) {
  current = code.choose({ devMode: settings.app.devMode, devDir: devDir(), patchDir: PATCH_DIR, bad, channel: code.chosenChannel(settings) })
  try {
    const mod = require(path.join(current.root, 'core', 'app.js'))
    logic = mod.setup({
      ipcMain, shell, clipboard, app, send,
      getSettings: () => settings, saveSettings,
      dataDir: DATA, devMode: current.kind === 'dev', devDir, resume,
      codeInfo: { kind: current.kind, version: current.version, root: current.root, shellVersion: code.PKG.version },
      reloadCode, setDevMode, updates
    })
  } catch (e) {
    console.error('Kod ' + current.kind + ' nie wczytał się:', e)
    if (current.kind === 'bundle') throw e
    bad.add(current.kind) // zepsuta poprawka / kod deweloperski → wracamy do paczki
    code.forget(current.root)
    send('update', { error: `Kod (${current.kind}) ma błąd – wracam do wersji z aplikacji: ${e.message}` })
    return loadCode(resume)
  }
  watchDev()
}

let reloading = false
function reloadCode (why) {
  if (reloading) return
  reloading = true
  const resume = !!(logic && logic.wasOnline())
  try { if (logic) logic.dispose() } catch (e) {}
  logic = null
  code.forget(current.root)
  setTimeout(() => {
    try {
      loadCode(resume)
      send('code', { why, kind: current.kind, version: current.version })
      if (win && !win.isDestroyed()) win.loadFile(path.join(current.root, 'ui', 'index.html'))
    } finally { reloading = false }
  }, 600) // bot zdąży wyjść z serwera
}

function setDevMode (on) {
  if (on && !fs.existsSync(path.join(devDir(), 'core', 'app.js'))) {
    fs.mkdirSync(devDir(), { recursive: true })
    code.copyCode(current.root, devDir(), {
      version: current.version.replace(/-dev$/, ''), from: current.kind, channel: updates.channels().running
    })
  }
  bad.delete('dev')
  reloadCode(on ? 'tryb dewelopera' : 'koniec trybu dewelopera')
}

// tryb dewelopera: zmiana okna → odśwież okno; zmiana core/*.js → przeładuj kod (rdzeń v2 przeładowuje się sam)
function watchDev () {
  for (const w of watchers) try { w.close() } catch (e) {}
  watchers = []
  if (current.kind !== 'dev') return
  let t = null
  const later = (fn) => { clearTimeout(t); t = setTimeout(fn, 500) }
  try { watchers.push(fs.watch(path.join(current.root, 'ui'), { recursive: true }, () => later(() => { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache() }))) } catch (e) {}
  try { watchers.push(fs.watch(path.join(current.root, 'core'), (ev, f) => { if (f && f.endsWith('.js')) later(() => reloadCode('zmiana ' + f)) })) } catch (e) {}
}

// ---------- okno ----------
function createWindow () {
  win = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 880,
    minHeight: 600,
    title: 'Claude Bot',
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#f5f5f7',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  win.loadFile(path.join(current.root, 'ui', 'index.html'))
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
}

app.whenReady().then(async () => {
  settings = loadSettings()
  current = code.choose({ devMode: settings.app.devMode, devDir: devDir(), patchDir: PATCH_DIR, bad, channel: code.chosenChannel(settings) }) // sprawdzanie musi znać obecną wersję
  const up = await updates.startup() // poprawka instaluje się przed startem bota; pełna wersja → restart
  loadCode(false)
  createWindow()
  if (up && up.applied) setTimeout(() => send('update', { applied: up.applied, from: up.from }), 1500)
  else if (up && up.full) {
    // auto-aktualizacja włączona, a potrzebna pełna wersja → pobierz i uruchom ponownie (okno pokazuje postęp)
    setTimeout(async () => { send('update', Object.assign({}, up, { auto: true })); const f = await updates.full(); if (!f.ok) send('update', Object.assign({}, up, { error: 'Pełna aktualizacja: ' + f.error })) }, 1500)
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', () => { try { if (logic) logic.dispose() } catch (e) {} })
