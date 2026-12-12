'use strict'
// LOGIKA APLIKACJI (ładowana z „kodu”: paczka, poprawka albo ~/ClaudeBotBridge/kod w trybie dewelopera).
// Rejestruje kanały okna i trzyma sterownik bota. Powłoka (main.js) może ją wyładować i wczytać nową wersję
// bez zamykania aplikacji – tak działają poprawki i tryb dewelopera.
const path = require('path')
const fs = require('fs')
const { BotRunner, pingServer } = require('./runner')
const models = require('./models')
const bridge = require('./bridge')

function setup (env) {
  const { ipcMain, shell, clipboard, app, send } = env
  const S = () => env.getSettings()
  const channels = []
  const handle = (ch, fn) => { channels.push(ch); ipcMain.handle(ch, fn) }

  // repozytorium aktualizacji wpisane na stałe (starsze ustawienia mogły mieć puste pole)
  if (!S().app.updateRepo) env.saveSettings({ ...S(), app: { ...S().app, updateRepo: 'piotrekkulik2014-byte/claude-bot' } })
  // nowe algorytmy włączają się same, chyba że w „Alfie” świadomie wybrano starszą wersję (pinned)
  { const LAB = require('./defaults').LAB; const lab = S().lab || {}
    if (!lab.pinned && lab.algo !== LAB.algos[0].id) env.saveSettings({ ...S(), lab: { ...lab, algo: LAB.algos[0].id } }) }
  const runner = new BotRunner(S, { dataDir: env.dataDir, devMode: env.devMode, codeInfo: env.codeInfo })
  runner.on('status', (s) => send('status', Object.assign(s, { code: env.codeInfo })))
  runner.on('server', (s) => send('server', s))
  runner.on('chat', (c) => send('chat', c))
  runner.on('msa', (m) => send('msa', m))
  runner.on('log', (l) => send('log', l))
  runner.on('reload', () => env.reloadCode('nowa wersja rdzenia'))
  if (S().app.autoJoin) runner.setAuto(true)
  // podgląd „co widzi AI” (zmiana portu albo wyłączenie działa od razu po zapisie)
  let viewPort = 0; let stopWeb = () => {}
  const startWeb = () => {
    const want = S().app.webView !== false ? (Number(S().app.viewPort) || 3007) : 0
    if (want === viewPort) return
    try { stopWeb() } catch (e) {}
    viewPort = want; stopWeb = want ? bridge.web(runner, require('./v2/lib/util'), { port: want }) : () => {}
  }
  startWeb()
  if (env.resume) runner.start()

  handle('settings:get', () => S())
  handle('settings:save', (e, s) => {
    const conn = (x) => JSON.stringify([x.server, x.bot.username, x.bot.auth])
    const before = conn(S())
    const devBefore = !!S().app.devMode
    env.saveSettings(s)
    runner._prepare()
    runner.setAuto(!!S().app.autoJoin)
    if (devBefore !== !!S().app.devMode) setTimeout(() => env.setDevMode(!!S().app.devMode), 200)
    startWeb()
    return { ok: true, restart: runner.state === 'online' && before !== conn(S()) }
  })
  handle('bot:start', () => { runner.start(); return true })
  handle('bot:stop', () => { runner.stop(); return true })
  handle('bot:restart', () => { runner.restart(); return true })
  handle('bot:say', (e, text) => { runner.say(String(text).slice(0, 240)); return true })
  handle('bot:test', () => runner.selfTest())
  handle('bot:view', (e, mode, at) => {
    const r = runner.view(mode, at)
    if (r.ok) try { r.png = 'data:image/png;base64,' + fs.readFileSync(r.file).toString('base64') } catch (err) { return { ok: false, error: err.message } }
    return r
  })
  handle('server:ping', (e, host, port) => pingServer(host, Number(port)))
  handle('lan:scan', () => runner.scanLan())
  handle('model:test', async (e, ai) => { try { return await models.testModel(ai) } catch (err) { return { ok: false, error: err.message } } })
  handle('ollama:models', async (e, url) => {
    try {
      const r = await fetch(`${(url || 'http://localhost:11434').replace(/\/$/, '')}/api/tags`)
      const j = await r.json()
      return { ok: true, models: (j.models || []).map(m => m.name) }
    } catch (err) { return { ok: false, error: 'Ollama nie odpowiada – włącz aplikację Ollama' } }
  })
  handle('tasks:add', (e, text) => runner.addTask(text))
  handle('tasks:remove', (e, id) => { runner.removeTask(id); return true })
  handle('tasks:run', (e, id) => runner.runTaskNow(id))
  handle('bridge:open', () => shell.openPath(bridge.ensure(S().ai)))
  handle('bridge:status', () => bridge.status(S().ai))
  handle('app:copy', (e, text) => { clipboard.writeText(String(text)); return true })
  handle('skill:save', () => {
    const target = path.join(app.getPath('downloads'), 'most-bota-minecraft.skill')
    fs.copyFileSync(path.join(__dirname, 'bridge', 'most-bota-minecraft.skill'), target)
    shell.showItemInFolder(target)
    return target
  })
  handle('app:openUrl', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true })
  handle('app:openData', () => shell.openPath(env.dataDir))
  handle('app:info', () => env.codeInfo)
  handle('lab:info', () => ({ catalog: require('./defaults').LAB, lab: S().lab }))
  handle('update:check', () => env.updates.check(true))
  handle('update:apply', () => env.updates.apply())
  handle('update:revert', () => env.updates.revert())
  handle('dev:open', () => shell.openPath(env.devDir()))
  handle('view:open', () => { if (viewPort) shell.openExternal(`http://localhost:${viewPort}`); return !!viewPort })

  return {
    runner,
    wasOnline: () => runner.wanted,
    dispose () {
      for (const ch of channels) ipcMain.removeHandler(ch)
      try { stopWeb() } catch (e) {}
      runner.dispose()
    }
  }
}

module.exports = { setup }
