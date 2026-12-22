// 3.7 WĄTEK DRUŻYNY: kilka dodatkowych botów w jednym osobnym wątku (worker_threads). Przy kilkunastu botach jeden wątek
// nie nadąża z fizyką, ścieżkami i pakietami wszystkich naraz, a osobny wątek na każdego bota (rój z 3.6) kosztował
// ~150 MB na bota. Tu 4–5 botów dzieli jeden wątek, teren jest wspólny dla całej aplikacji (v2/lib/teren-wspolny.js),
// a budowle, skrzynie i szlaki – z głównym botem (wspolna-pamiec.js). Każdy bot to zwykły BotRunner.
// Wiadomości (nick = którego bota dotyczy):
//   z aplikacji: add/remove, call (metoda sterownika), cfg, job, command, set; dla całego wątku: k (kumple), mem0/mem (wspólna wiedza)
//   do aplikacji: ev (log/chat/msa/status), bus (wejście, koniec zadania, prośby), k, mem, tell/helper (AI), ready
'use strict'
const { parentPort, workerData } = require('worker_threads')
const path = require('path')
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')
const TEREN = require('./v2/lib/teren')
const { createReplica } = require('./wspolna-pamiec')
const { onHelperEvent } = require('./pomocnik')
const { BotRunner } = require('./runner')

const { dataDir, codeInfo } = workerData
const post = (m) => { try { parentPort.postMessage(m) } catch (e) {} }
const bots = new Map() // nick → { nick, cfg, ctx, runner, jobs, owed }
let mainNick = workerData.main || ''

if (workerData.teren) { try { TEREN.wspolny = require('./v2/lib/teren-wspolny').open(workerData.teren, workerData.thread) } catch (e) { TEREN.wspolny = null } }
K.version = (codeInfo && codeInfo.version) || ''
K.link((m) => post({ t: 'k', m })) // zajęte drzewa i rudy, prośby o rzeczy, zagrożenia – do reszty drużyny
// jedno AI dla całej aplikacji – wspólna blokada myślenia i polecenia dla botów z innych wątków
const TH = require('./thinker')
TH.setShared(workerData.aiLock || null)
require('./v2/lib/pamiec').start(workerData.thread || 1) // 3.7: każdy wątek sprząta swoją pamięć, w innej chwili niż pozostałe
TH.team.remoteTell = (to, text, asker) => { post({ t: 'tell', nick: to, text, asker }); return true }
// wołanie pomocnika idzie do aplikacji (tam jest lista drużyny); ustawienie czytane z bieżącej konfiguracji
TH.team.canCallHelper = () => [...bots.values()].some(b => b.cfg && b.cfg.team && b.cfg.team.aiCall)
TH.team.callHelper = (text, asker) => { post({ t: 'helper', text, asker }); return { ok: true, result: 'wysłane do aplikacji' } }

// wspólna wiedza: kopia pamięci głównego bota (dla tego samego świata)
let shared = null // { key, store }
const setShared = (m) => {
  if (shared && shared.key === m.key) return // ten sam świat – kopia już jest i sama się odświeża
  if (shared) shared.store.stop()
  const { noteColumns } = require('./v2/lib/world')
  const cdir = path.join(m.dir, 'chunki')
  shared = { key: m.key, store: createReplica({ dir: m.dir, docs: m.docs, send: (p) => post({ t: 'mem', p, key: m.key }), onApply: (name, p) => { if (name === 'znane') noteColumns(cdir, p.set.map(s => s[1])) } }) }
}

function add (m) {
  if (bots.has(m.nick)) return
  const b = { nick: m.nick, cfg: m.cfg, ctx: U.newContext(m.nick), jobs: new Map(), owed: 0 }
  bots.set(m.nick, b)
  b.runner = U.runAs(b.ctx, () => new BotRunner(() => b.cfg, { dataDir, devMode: false, codeInfo, extra: b.nick }))
  b.runner.sharedStore = (key) => shared && shared.key === key ? shared.store : null
  for (const ev of ['log', 'chat', 'msa', 'status']) b.runner.on(ev, (d) => post({ t: 'ev', nick: b.nick, ev, d }))
  const deps = {
    core: () => b.runner.c, online: () => b.runner.state === 'online', mode: () => (b.cfg.bot && b.cfg.bot.teamMode) || 'razem', main: () => mainNick,
    run: (fn) => U.runAs(b.ctx, fn), retryMs: workerData.retryMs, owed: (n) => post({ t: 'bus', nick: b.nick, ev: { type: 'owed', n } }),
    arrived: () => post({ t: 'bus', nick: b.nick, ev: { type: 'arrived' } })
  }
  U.runAs(b.ctx, () => U.bus.on('event', (ev) => {
    onHelperEvent(b, deps, ev)
    if (/^(job_done|bot_ready|team_call|bot_died)$/.test(ev.type)) post({ t: 'bus', nick: b.nick, ev: safe(ev) })
  }))
  post({ t: 'ready', nick: b.nick, botDir: U.runAs(b.ctx, () => U.BOTDIR) })
}

parentPort.on('message', (m) => {
  if (m.t === 'add') { try { add(m) } catch (e) { post({ t: 'ev', nick: m.nick, ev: 'log', d: 'wątek: ' + e.message }) } return }
  if (m.t === 'k') { K.apply(m.m); return }
  if (m.t === 'main') { mainNick = m.nick; return }
  if (m.t === 'mem0') { setShared(m); return }
  if (m.t === 'mem') { if (shared && shared.key === m.key) shared.store.sync.apply(m.p); return }
  if (m.t === 'stats') { post({ t: 'stats', teren: Object.assign({}, TEREN.stats, { teraz: TEREN.size() }), mem: process.memoryUsage() }); return }
  const b = bots.get(m.nick); if (!b) return
  const runner = b.runner
  U.runAs(b.ctx, () => {
    try {
      if (m.t === 'cfg') { b.cfg = m.cfg; if (runner.applyView) runner.applyView(); return }
      if (m.t === 'set') { runner[m.key] = m.val; return }
      if (m.t === 'call') {
        const r = new Promise((resolve) => resolve(typeof runner[m.name] === 'function' ? runner[m.name](...(m.args || [])) : undefined))
        if (m.name === 'dispose') bots.delete(m.nick)
        r.then((v) => { if (m.id) post({ t: 'res', id: m.id, v: safe(v) }) }, (e) => { if (m.id) post({ t: 'res', id: m.id, err: e.message }); else post({ t: 'ev', nick: b.nick, ev: 'log', d: m.name + ': ' + e.message }) })
        return
      }
      if (!runner.c || runner.state !== 'online') return
      if (m.t === 'job') {
        const j = runner.c.brain.add(m.kind, m.args, m.meta)
        if (m.deliver) b.jobs.set(j.id, { deliver: m.deliver })
        U.log(m.say || `Pomagam ${mainNick}: ${j.label}.`)
      }
      if (m.t === 'command') { try { runner.c._asker = m.asker; runner.c.commands.handle(m.text) } finally { runner.c._asker = null } }
    } catch (e) { post({ t: 'ev', nick: b.nick, ev: 'log', d: 'wątek: ' + e.message }) }
  })
})
const safe = (v) => { try { return JSON.parse(JSON.stringify(v === undefined ? null : v)) } catch (e) { return null } }
post({ t: 'up' })
