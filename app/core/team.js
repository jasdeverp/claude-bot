// 3.5 DRUŻYNA: kilka botów w jednej aplikacji. Główny bot to ten z zakładki „Bot”; dodatkowe są w „Drużynie”.
//  • każdy dodatkowy bot działa w swoim kontekście (U.runAs) – własny dziennik (~/CraftmateBridge/boty/<nick>),
//    pamięć (swiaty/<świat>/boty/<nick>), połączenie i rdzeń; łączy się razem z głównym i wychodzi razem z nim
//  • ustawienia: „takie same dla wszystkich” (jak głównego, poza nickiem i kontem) albo osobne (AI i zachowanie)
//  • tryb „razem” (zależny): pomaga głównemu – bierze część zbierania drewna i oddaje Ci je, idzie za Tobą, gdy
//    główny idzie, staje, gdy staje; reaguje na swoje imię i „wszyscy …”
//  • tryb „osobno” (niezależny): robi swoje, słucha tylko poleceń ze swoim imieniem (albo „wszyscy …”)
//  • 3.6 tryb „na żądanie” (zadanie): bot nie jest w grze. Gdy główny dostaje dużą pracę, którą da się podzielić
//    (drewno, surowce, budowa), wchodzi tylu pomocników, ilu ma sens (do 10), każdy robi swoją część, oddaje ją i po
//    minucie bez kolejnej pracy wychodzi. Nowy pomocnik nie wchodzi, gdy aplikacja jest już obciążona (bezpiecznik).
//    W jednym wątku boty dzielą teren, wiedzę o świecie i jedno AI (lżej dla procesora i pamięci).
//  • 3.7 JEDEN SYSTEM do 20 botów (dawniej osobno „drużyna” i „rój”): pierwsi 3 pomocnicy grają w wątku głównego bota,
//    następni po 4–5 w osobnych wątkach (team-worker.js) – aplikacja sama to rozkłada. Teren jest jeden dla wszystkich
//    (v2/lib/teren-wspolny.js), budowle, skrzynie i szlaki też (wspolna-pamiec.js). Limit zależy od pamięci Maca.
'use strict'
const path = require('path')
const os = require('os')
const EventEmitter = require('events')
const { monitorEventLoopDelay } = require('perf_hooks')
const { Vec3 } = require('vec3')
const { ironOf, GOALS } = require('./v2/lib/zespol')
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')
const { onHelperEvent } = require('./pomocnik')
const { DOCS, createSync } = require('./wspolna-pamiec')
const TEREN = require('./v2/lib/teren')
const MAX_SHARE = 10 // najwyżej tylu pomocników do jednej pracy
const MAIN_EXTRA = 3 // tylu pomocników w wątku głównego bota (4 boty razem = zacięcia ~13 ms, przy 11 było do 440 ms)
const GROUP = 5 // najwyżej tylu botów w jednym osobnym wątku
const plain = (x) => JSON.parse(JSON.stringify(x == null ? null : x)) // do wątku idą tylko zwykłe dane
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const IDLE_LEAVE_MS = 60000 // pomocnik na żądanie bez pracy tyle czasu → wychodzi
const REJOIN_MS = 20000 // ten sam pomocnik wchodzi znowu najwcześniej po tylu ms
const LAG_MAX = 80 // ms: zacięcia pętli (p99 z 10 s) – powyżej nie wchodzi kolejny pomocnik
const modeOf = (b) => (b && b.mode) || 'razem'
const helping = (mode) => mode === 'razem' || mode === 'zadanie'
// AI dodatkowego bota: domyślnie samodzielny („osobno”) myśli wspólnym AI, a pomocnik gra bez AI (robi, co mu dadzą)
const aiOf = (b) => (b && b.ai) || (modeOf(b) === 'osobno' ? 'wspolne' : 'brak')

const lc = (s) => String(s || '').toLowerCase()
// 3.7 ROLE: kto z drużyny co lubi robić. Praca trafia najpierw do bota z pasującą rolą; gdy taki nie ma nic do roboty,
// sam uzupełnia wspólny magazyn (do limitu). Strażnik nie dostaje części prac – chodzi z Tobą.
const ROLES = ['drwal', 'gornik', 'farmer', 'budowniczy', 'straznik']
const roleOf = (b) => (b && ROLES.includes(b.rola) ? b.rola : null)
const ORE_RE = /^(raw_|coal$|diamond$|emerald$|redstone$|lapis|cobble|stone$|flint$|obsidian$)/
const roleFor = (kind, a) => kind === 'collect' ? 'drwal' : kind === 'build' ? 'budowniczy' : kind === 'farm' ? 'farmer' : kind === 'gather' ? (ORE_RE.test((a && a.item) || '') ? 'gornik' : 'farmer') : null
const ROLE_WORK = { // co uzupełnia sam: { ile ma być w magazynie, zadanie }
  drwal: [{ item: 'LOG', upTo: 128, what: 'drewno', kind: 'collect', args: { count: 16 } }],
  gornik: [{ item: 'coal', upTo: 64, what: 'węgiel', kind: 'gather', args: { item: 'coal', count: 12, what: 'węgiel' } }, { item: 'raw_iron', upTo: 64, what: 'żelazo', kind: 'gather', args: { item: 'raw_iron', count: 8, what: 'żelazo' } }, { item: 'cobblestone', upTo: 128, what: 'kamień', kind: 'gather', args: { item: 'cobblestone', count: 32, what: 'kamień' } }],
  farmer: [{ item: 'wheat', upTo: 64, what: 'pszenicę', kind: 'farm', args: {} }]
}
const HOUSE_WOOD = { dom: 220, duzy: 380, wielki: 560 } // drewno na dom w deskach (z zapasem)
const SECTIONS = ['ai', 'behavior']
// polecenia, które pomocnik „razem” powtarza za głównym (ruch i postój – nie budowa, żeby nie było dwóch domów)
const MIRROR = /^(chod[źz]|za mn[ąa]|przyjd[źz]|do mnie|czekaj|st[óo]j|stop|zosta[ńn]|id[źz] spa[ćc]|[śs]pij|r[óo]b swoje|wr[óo][ćc])(?![\p{L}\d])/iu

/** Ustawienia dodatkowego bota (wspólny serwer i właściciel; nick, konto i aliasy własne). */
function cfgFor (base, b) {
  const T = base.team || {}
  const out = Object.assign({}, base, { bot: Object.assign({}, base.bot, { username: b.username, auth: b.auth || 'offline', aliases: b.aliases || [] }) })
  if (T.sameSettings === false && b.settings) for (const k of SECTIONS) if (b.settings[k]) out[k] = Object.assign({}, base[k], b.settings[k])
  out.app = Object.assign({}, base.app, { autoJoin: false, webView: false })
  // 3.6: dodatkowy bot widzi mniej (domyślnie 6 chunków) – teren wokół Ciebie trzyma główny, a każdy chunk mniej
  // to mniej pracy dla serwera (albo Twojej gry na LAN) i dla aplikacji
  const v = Number(base.server && base.server.viewDistance) || 12
  out.server = Object.assign({}, base.server, { viewDistance: Math.min(v, Number(T.helperView) || (base.server && base.server.autoView === false ? 6 : 12)) }) // 3.7: przy zasięgu dopasowanym do pracy pomocnik też może spojrzeć dalej, gdy szuka
  // 3.6: AI dodatkowego bota – „brak” (gra sam, za darmo) albo „wspólne” (ta sama głowa, co główny – jedno AI dla drużyny)
  if (aiOf(b) !== 'wspolne') out.ai = Object.assign({}, out.ai, { enabled: false })
  out.bot.teamMode = modeOf(b) // „osobno”: własne skrzynie
  out.behavior = Object.assign({}, out.behavior, { roamFree: modeOf(b) === 'osobno' && b.roam === 'swobodnie' })
  return out
}

/** Ilu dodatkowych botów można użyć: do 19 (z głównym 20); na Macu z małą pamięcią mniej (gra i system też jej potrzebują). */
function maxExtra (t, mem = os.totalmem()) {
  const gb = mem / 1073741824
  return gb < 6 ? 4 : gb < 12 ? 10 : 19
}
/** Ile osobnych wątków dla tylu dodatkowych botów (zawsze zostaje połowa rdzeni dla Maca i gry). */
function threadsFor (extra, cores = os.cpus().length) {
  const rest = Math.max(0, extra - MAIN_EXTRA)
  return rest ? Math.max(1, Math.min(Math.ceil(rest / 4), Math.max(1, Math.floor(cores / 2) - 1))) : 0
}

// 3.6.1: jedna „głowa” AI dla całej aplikacji – blokada wspólna dla głównego wątku i innych wątków (thinker.js)
const AI_LOCK = new SharedArrayBuffer(12)
require('./thinker').setShared(AI_LOCK)

/** Osobny wątek z kilkoma botami. Każdy bot w nim wygląda dla drużyny jak zwykły BotRunner (metody i zdarzenia). */
function openGroup ({ thread, dataDir, codeInfo, main, retryMs, teren, onK, onMem }) {
  const { Worker } = require('worker_threads')
  const G = { thread, bots: new Map(), dead: false, key: null }
  let nextId = 1; const waits = new Map(); const stats = []
  const w = new Worker(path.join(__dirname, 'team-worker.js'), { workerData: Object.assign(plain({ thread, main, dataDir, codeInfo, retryMs }), { aiLock: AI_LOCK, teren }) })
  G.post = (m) => { if (!G.dead) try { w.postMessage(m) } catch (e) {} }
  w.on('message', (m) => {
    if (m.t === 'k') { K.apply(m.m); onK(G, m.m); return }
    if (m.t === 'mem') { onMem(G, m); return }
    if (m.t === 'stats') { for (const f of stats.splice(0)) f(m); return }
    if (m.t === 'res') { const f = waits.get(m.id); waits.delete(m.id); if (f) f(m); return }
    if (m.t === 'tell' || m.t === 'helper') { const any = G.bots.values().next().value; if (any) any.emit(m.t, m); return }
    const r = G.bots.get(m.nick); if (!r) return
    if (m.t === 'ev') {
      if (m.ev === 'status') { r._st = m.d; r.state = m.d.state; r.wanted = m.d.state === 'online' || m.d.state === 'connecting'; r.bot = m.d.state === 'online' ? {} : null }
      r.emit(m.ev, m.d)
    } else if (m.t === 'bus') r.emit('bus', m.ev)
    else if (m.t === 'ready') r.botDir = m.botDir
  })
  const down = (why) => { if (G.dead) return; G.dead = true; for (const r of G.bots.values()) { r.state = 'offline'; r.bot = null; r.wanted = false; if (why) r.emit('log', why); r.emit('status', { state: 'offline' }) } if (G.onDown) G.onDown() }
  w.on('error', (e) => down('wątek botów padł: ' + e.message))
  w.on('exit', (code) => down(code && !G.closing ? 'wątek botów zakończony (' + code + ')' : ''))
  G.stats = () => new Promise(resolve => { if (G.dead) return resolve(null); stats.push(resolve); G.post({ t: 'stats' }); setTimeout(() => resolve(null), 3000) })
  G.close = () => { G.closing = true; setTimeout(() => w.terminate(), 1500) }
  G.runner = (nick, getCfg) => {
    const r = new EventEmitter()
    r.name = nick; r.state = 'offline'; r.wanted = false; r.bot = null; r.remote = true; r.botDir = null; r.group = G; r._st = { state: 'offline' }
    G.bots.set(nick, r)
    const post = (m) => G.post(Object.assign({ nick }, m))
    post({ t: 'add', cfg: plain(getCfg()) })
    for (const name of ['start', 'stop', 'say', 'onSuspend', 'onResume', '_prepare', 'restart']) r[name] = (...args) => post({ t: 'call', name, args })
    r.dispose = () => { post({ t: 'call', name: 'dispose' }); G.bots.delete(nick); if (!G.bots.size) G.close() }
    r.status = () => r._st
    r.ask = (name, ...args) => new Promise((resolve) => { const id = nextId++; waits.set(id, (m) => resolve(m.v)); post({ t: 'call', name, args, id }); setTimeout(() => { if (waits.delete(id)) resolve(null) }, 5000) })
    r.setCfg = () => post({ t: 'cfg', cfg: plain(getCfg()) })
    r.addJob = (kind, args, meta, extra = {}) => post(Object.assign({ t: 'job', kind, args, meta }, extra))
    r.command = (text, asker) => post({ t: 'command', text, asker })
    Object.defineProperty(r, 'lanWorld', { set: (v) => post({ t: 'set', key: 'lanWorld', val: v }) })
    Object.defineProperty(r, 'c', { get: () => (r.state === 'online' ? {} : null) }) // „czy ma rdzeń” dla helpers()
    return r
  }
  return G
}

function createTeam ({ S, main, makeRunner, send, mainExtra = MAIN_EXTRA, stagger = null, dataDir = '', codeInfo = null, retryMs = 15000 }) {
  const T = { members: new Map(), status: {} }
  const gap = () => stagger != null ? stagger : Math.max(2000, (Number((S().team || {}).joinDelay) || 5) * 1000)
  // tylko poprawne nicki, bez powtórek; najwyżej 19 dodatkowych (razem 20 botów), zależnie od pamięci
  const list = () => { const seen = new Set([lc(S().bot.username)]); return ((S().team || {}).bots || []).filter(b => b && /^[A-Za-z0-9_]{3,16}$/.test(b.username || '') && b.enabled !== false && !seen.has(lc(b.username)) && seen.add(lc(b.username))).slice(0, maxExtra(S().team)) }
  const conf = (nick) => list().find(b => lc(b.username) === lc(nick))
  const mainNick = () => (main.bot && main.bot.username) || S().bot.username
  // pomocnik na żądanie jest w drużynie tylko wtedy, gdy jest w grze (albo wchodzi); dla rdzenia to „razem”
  const present = (m) => modeOf(conf(m.nick)) !== 'zadanie' || m.calling || m.raw.wanted || m.raw.bot || m.raw.state === 'online' || m.raw.state === 'connecting'
  const syncLocal = () => {
    K.setLocal([{ nick: mainNick(), leader: true, mode: 'razem' }, ...[...T.members.values()].filter(present).map(m => ({ nick: m.nick, mode: modeOf(conf(m.nick)) === 'osobno' ? 'osobno' : 'razem' }))])
    toGroups({ t: 'k', m: K.snapshot() }) // inne wątki też muszą wiedzieć, kto jest swój
    toGroups({ t: 'main', nick: mainNick() })
  }
  const inMain = U.bindToBot((fn) => fn()) // polecenie dla głównego wydane z kontekstu innego bota musi działać w kontekście głównego
  const inCtx = (m, fn) => m.raw.remote ? fn() : U.runAs(m.ctx, fn)
  // ---------- WĄTKI: po kilka botów w każdym; wiadomości do wszystkich ----------
  const groups = new Set()
  const toGroups = (m, but) => { for (const g of groups) if (g !== but) g.post(m) }
  let terenMem = null // wspólny teren powstaje dopiero, gdy naprawdę jest drugi wątek
  function group () {
    const want = threadsFor(list().length)
    const free = [...groups].filter(g => !g.dead && !g.closing && g.bots.size < GROUP).sort((a, b) => a.bots.size - b.bots.size)
    if (free.length && (groups.size >= want || free[0].bots.size === 0)) return free[0]
    const used = new Set([...groups].map(g => g.thread)); let thread = 1; while (used.has(thread)) thread++
    if (!terenMem) { try { const TW = require('./v2/lib/teren-wspolny'); terenMem = TW.create(); TEREN.share(TW.open(terenMem, 0)) } catch (e) { U.log('wspólny teren między wątkami: ' + e.message); terenMem = null } }
    const g = openGroup({ thread, dataDir, codeInfo, main: mainNick(), retryMs, teren: terenMem, onK: (from, msg) => toGroups({ t: 'k', m: msg }, from), onMem: memFrom })
    g.onDown = () => { groups.delete(g); if (TEREN.wspolny) TEREN.wspolny.dropThread(thread) }
    groups.add(g); g.post({ t: 'k', m: K.snapshot() })
    return g
  }
  // wspólna wiedza (budowle, skrzynie, szlaki, znane chunki): główny ma oryginał, wątki kopie; zmiany idą w obie strony
  let mem = null // { store, key, sync }
  function hookMem () {
    const st = main.store; const key = main._worldKey
    if (!st || !key || !st.get || !groups.size) return
    if (!mem || mem.store !== st) {
      if (mem) mem.sync.stop()
      const docs = (n) => st.get(n, DOCS[n].def)
      mem = { store: st, key, sync: createSync({ docs, send: (p) => toGroups({ t: 'mem', key: mem.key, p }), onApply: (n, p) => { if (n === 'znane') require('./v2/lib/world').noteColumns(path.join(st.dir, 'chunki'), p.set.map(x => x[1])) } }) }
      for (const n of Object.keys(DOCS)) mem.sync.watch(n)
      if (!st._mark0) { st._mark0 = st.mark; st.mark = (n) => { st._mark0(n); if (mem && mem.store === st) mem.sync.changed(n) } }
    }
    mem.key = key
    for (const g of groups) if (g.key !== key || g.store !== st) { g.key = key; g.store = st; g.post({ t: 'mem0', key, dir: st.dir, docs: plain(Object.fromEntries(Object.keys(DOCS).map(n => [n, st.get(n, DOCS[n].def)]))) }) }
  }
  function memFrom (from, m) {
    if (!mem || mem.key !== m.key) return
    mem.sync.apply(m.p); mem.store._mark0(m.p.name) // zapis na dysk robi główny
    toGroups({ t: 'mem', key: m.key, p: m.p }, from)
  }
  T.groups = () => [...groups]
  // zmiany kumpli z głównego wątku (zajęte drzewo przez głównego bota) → do wszystkich wątków
  K.link((msg) => toGroups({ t: 'k', m: msg }))
  // gdzie jest główny bot – co 2 s do innych wątków (pomocnik, który go nie widzi, wie, dokąd iść)
  const leadTimer = setInterval(() => { const e = groups.size && main.state === 'online' && main.c && main.c.bot && main.c.bot.entity; if (e) toGroups({ t: 'k', m: { op: 'lead', pos: [e.position.x, e.position.y, e.position.z] } }) }, 2000); leadTimer.unref?.()
  K.leaderPos = () => { const e = main.c && main.state === 'online' && main.c.bot && main.c.bot.entity; return e ? e.position : null }

  function add (b) {
    const nick = b.username
    const ctx = U.newContext(nick)
    const m = { nick, ctx, jobs: new Map(), pending: [], idleSince: null, leftT: 0 }
    const getCfg = () => cfgFor(S(), conf(nick) || b)
    if ([...T.members.values()].filter(x => !x.raw.remote).length >= mainExtra) {
      m.raw = group().runner(nick, getCfg)
      m.call = (name, ...a) => m.raw[name](...a)
      m.addJob = (kind, args, meta, deliver, say) => m.raw.addJob(kind, args, meta, { deliver, say })
      m.command = (text, asker) => m.raw.command(text, asker)
      m.raw.on('tell', (x) => tellBot(x.nick, x.text, x.asker))
      m.raw.on('helper', (x) => callHelper(x.text, x.asker))
      m.raw.on('bus', (ev) => { if (ev.type === 'owed') m.owed = ev.n; else if (ev.type === 'arrived') flush(m); else teamEvent(m, ev) })
    } else {
      m.raw = U.runAs(ctx, () => makeRunner(getCfg, nick))
      // 3.6: wspólna wiedza – ten sam świat co główny → pamięć świata głównego (teren, budowle, skrzynie, szlaki)
      m.raw.sharedStore = (key) => main.store && main._worldKey === key ? main.store : null
      m.call = (name, ...a) => inCtx(m, () => m.raw[name](...a))
      m.addJob = (kind, args, meta, deliver, say) => inCtx(m, () => { const j = m.raw.c.brain.add(kind, args, meta); if (deliver) m.jobs.set(j.id, { deliver }); U.log(say || `Pomagam ${mainNick()}: ${j.label}.`) })
      m.command = (text, asker) => inCtx(m, () => { try { m.raw.c._asker = asker; m.raw.c.commands.handle(text) } finally { m.raw.c._asker = null } })
    }
    m.raw.on('log', (l) => send('log', `[${nick}] ${l}`))
    m.raw.on('chat', (c) => { if (c.self) send('chat', c) }) // co słyszy, pokazuje już główny bot
    m.raw.on('msa', (x) => send('msa', Object.assign({ bot: nick }, x)))
    m.raw.on('status', (s) => {
      const was = (T.status[lc(nick)] || {}).state; T.status[lc(nick)] = slim(nick, s)
      if (was !== s.state) syncLocal()
      push()
    })
    // co robi pomocnik (zdarzenia z jego kontekstu): koniec udziału w zbieraniu → zanieś Ci drewno
    if (!m.raw.remote) inCtx(m, () => U.bus.on('event', (ev) => { onHelperEvent(m, deps(m), ev); teamEvent(m, ev) })) // w wątku robi to sam (team-worker)
    T.members.set(lc(nick), m)
    syncLocal()
    if (main.state === 'online' && modeOf(conf(nick) || b) !== 'zadanie') queue([m])
    return m
  }
  const deps = (m) => ({
    core: () => m.raw.c, online: () => online(m), mode: () => modeOf(conf(m.nick)), main: mainNick, run: (fn) => inCtx(m, fn), retryMs, arrived: () => flush(m)
  })
  /** Zdarzenia z życia pomocników ważne dla całej drużyny (śmierć, wołanie o pomoc…) – niezależnie od wątku. */
  const teamHandlers = {}
  T.on = (type, fn) => { teamHandlers[type] = fn }
  const teamEvent = (m, ev) => { const f = teamHandlers[ev.type]; if (f) try { f(m, ev) } catch (e) { U.log('drużyna: ' + e.message) } }
  function remove (key) {
    const m = T.members.get(key); if (!m) return
    try { m.call('stop', 'usunięty z drużyny', { hold: false }) } catch (e) {}
    try { m.call('dispose') } catch (e) {}
    T.members.delete(key); delete T.status[key]
    syncLocal(); push()
  }
  function startOne (m) {
    if (!T.members.has(lc(m.nick)) || main.state !== 'online') return false
    if (m.raw.bot || m.raw.wanted) return false
    m.raw.lanWorld = main.lanWorld // LAN: ten sam świat, co główny
    if (m.raw.remote) hookMem() // wspólna wiedza musi być w wątku, zanim bot wejdzie
    m.call('start')
    return true
  }
  // KOLEJKA WEJŚĆ: po jednym, następny dopiero gdy poprzedni wszedł (albo po 30 s) i minęła przerwa – serwery
  // wyrzucają za zbyt szybkie łączenie („connection throttled”), a przy 20 botach to by się zdarzało ciągle
  const waiting = []; let queueBusy = false
  function queue (ms) {
    for (const m of ms) if (!waiting.includes(m)) waiting.push(m)
    if (!queueBusy) next()
  }
  async function next () {
    queueBusy = true
    while (waiting.length && main.state === 'online') {
      const m = waiting.shift()
      await sleep(gap())
      if (!startOne(m)) continue
      const t0 = Date.now()
      while (Date.now() - t0 < 30000 && T.members.has(lc(m.nick)) && m.raw.state !== 'online' && main.state === 'online') await sleep(500)
    }
    waiting.length = 0; queueBusy = false
  }
  /** Dodaj/usuń boty po zmianie ustawień. */
  T.sync = () => {
    const want = new Map(list().map(b => [lc(b.username), b]))
    for (const k of [...T.members.keys()]) if (!want.has(k)) remove(k)
    for (const [k, b] of want) if (!T.members.has(k)) add(b)
    for (const m of T.members.values()) { try { if (m.raw.remote) m.raw.setCfg(); m.call('_prepare') } catch (e) {} }
    syncLocal(); push()
  }

  // ---------- za głównym: wchodzą, gdy on jest w grze; wychodzą razem z nim (co 5 s jeden – serwery nie lubią tłumu) ----------
  let lastState = main.state
  main.on('status', (s) => {
    if (s.state === lastState) return
    lastState = s.state; syncLocal(); if (s.state === 'online') hookMem()
    if (s.state === 'online') queue([...T.members.values()].filter(m => modeOf(conf(m.nick)) !== 'zadanie'))
    else if (s.state === 'offline' || s.state === 'watching') for (const m of T.members.values()) if (m.raw.wanted || m.raw.bot) m.call('stop', 'główny bot wyszedł', { hold: false })
  })

  // ---------- współpraca „razem” i „na żądanie” ----------
  const online = (m) => m.raw.c && m.raw.state === 'online'
  const helpers = () => [...T.members.values()].filter(m => helping(modeOf(conf(m.nick))) && online(m))
  const busy = (m) => m.pending.length > 0 || m.owed > 0 || (m.raw.remote ? Date.now() - (m.gaveT || 0) < 5000 || !!(T.status[lc(m.nick)] || {}).work : // 3.7: „doing” jest zawsze (choćby „nic”) – bot z wątku nigdy nie dostawał pracy
    !!(m.raw.c && m.raw.c.brain.jobs().some(j => j.by !== 'bot')))
  // wolni pomocnicy, najpierw ci z pasującą rolą (strażnik pilnuje Ciebie, nie bierze części prac)
  const freeFor = (role) => helpers().filter(m => !busy(m) && roleOf(conf(m.nick)) !== 'straznik').sort((a, b) => (roleOf(conf(b.nick)) === role) - (roleOf(conf(a.nick)) === role))

  // BEZPIECZNIK: zacięcia pętli zdarzeń (wspólnej dla wszystkich botów) – gdy już są duże, nie dokładamy botów
  const lagH = monitorEventLoopDelay({ resolution: 20 }); lagH.enable()
  // 3.7: liczy się obciążenie, które TRWA (mniejsze z dwóch ostatnich pomiarów) – jedno zacięcie przy wchodzeniu botów
  // na serwer blokowało wołanie pomocników do całej pracy zleconej zaraz potem
  let lag = 0; let lagLast = 0
  T.noteLag = (ms) => { lag = Math.min(lagLast, ms); lagLast = ms }
  const stopTrim = require('./v2/lib/pamiec').start(0) // 3.7: sprzątanie pamięci przy wielu botach
  const lagTimer = setInterval(() => { T.noteLag(lagH.percentile(99) / 1e6); lagH.reset() }, 10000); lagTimer.unref?.()
  T.load = () => Math.round(lag)
  T.lagMax = LAG_MAX

  /** Ilu pomocników ma sens przy tej pracy i co każdy robi (null = nie dzielimy). */
  function split (ev) {
    const a = ev.args || {}
    if (ev.kind === 'collect' || ev.kind === 'gather') {
      const count = a.count || 16
      const want = Math.min(MAX_SHARE, Math.floor(count / 16)) // 16 → 1 pomocnik, 32 → 2, 64 → 4, 160+ → 10
      if (want < 1) return null
      return { want, count, make: (share) => ev.kind === 'collect'
        ? { kind: 'collect', args: { count: share, species: a.species }, deliver: { item: 'LOG', what: 'drewno' } }
        : { kind: 'gather', args: { item: a.item, count: share, what: a.what }, deliver: { item: a.item, what: a.what || a.item } } }
    }
    // 3.7 wspólny cel: jeden po węgiel do pieca, reszta po żelazo; wszystko do głównego, on przetapia i robi
    if (ev.kind === 'teamGoal' && GOALS[a.goal]) {
      // żelazo po równo między pomocników (główny czeka na nie przy piecu); ostatni najpierw przynosi węgiel
      const iron = ironOf(a.goal); const coal = { item: 'coal', count: 4, what: 'węgiel' }
      const job = (args) => ({ kind: 'gather', args, deliver: { item: args.item, what: args.what, to: mainNick() } })
      return { want: iron > 12 ? 4 : 2, count: null, goal: true, make: (i, n) => {
        const ore = job({ item: 'raw_iron', count: Math.ceil(iron / n), what: 'żelazo' })
        return i === n - 1 ? [job(coal), ore] : ore
      } }
    }
    if (ev.kind === 'build' && !a.fix && !a.part) {
      // budowa: główny buduje, dwóch pomocników donosi mu drewno (a gdy fundament gotowy – jeden stawia drugą połowę)
      // 3.6.1: drewno z tego gatunku, z którego jest dom (ciemny dąb na dębowy dom był bezużyteczny)
      const sp = /^[a-z_]+$/.test(a.wood || '') ? a.wood : undefined
      // 3.7: główny ma już materiał na cały dom → nikt nie idzie do lasu, wszyscy czekają na wspólne stawianie
      const inv = main.c && main.c.act && main.c.act.count; const w = sp || 'oak'
      if (inv && inv(w + '_planks') + 4 * inv(w + '_log') >= (HOUSE_WOOD[a.plan] || HOUSE_WOOD.dom)) return null
      return { want: 2, count: null, make: () => ({ kind: 'collect', args: { count: 24, species: sp }, deliver: { item: 'LOG', what: 'drewno', to: mainNick() } }) }
    }
    // 3.6.1: farma – pomocnik zbiera nasiona (z trawy) i daje je głównemu, który zakłada pole
    if (ev.kind === 'farm' && !a.harvest) {
      return { want: 1, count: null, make: () => ({ kind: 'gather', args: { item: 'wheat_seeds', count: 12, what: 'nasiona' }, deliver: { item: 'wheat_seeds', what: 'nasiona', to: mainNick() } }) }
    }
    // 3.6.1: kopalnia (schody w dół) – pomocnik zbiera węgiel na pochodnie dla głównego
    if (ev.kind === 'stairs') {
      return { want: 1, count: null, make: () => ({ kind: 'gather', args: { item: 'coal', count: 8, what: 'węgiel' }, deliver: { item: 'coal', what: 'węgiel', to: mainNick() } }) }
    }
    return null
  }
  function give (m, part, forWho) {
    if (!online(m)) { m.pending.push(Object.assign({ for: forWho }, part)); return }
    m.idleSince = null; m.gaveT = Date.now()
    if (part.text) { m.command(part.text, forWho); return } // 3.6.2: polecenie od AI („zawołaj pomocnika do …”)
    m.addJob(part.kind, part.args, { by: 'bot-local', for: forWho, why: 'pomagam ' + mainNick() }, part.deliver)
  }
  const flush = (m) => { for (const p of m.pending.splice(0)) give(m, p, p.for) }
  /** Wpuść pomocnika na żądanie (pierwszy wolny, nie świeżo wyszły); null, gdy nie ma albo aplikacja jest obciążona. */
  let joinAt = 0
  function callIn () {
    if (main.state !== 'online') return null
    if (lag > LAG_MAX) { U.log(`Nie wołam kolejnego pomocnika – aplikacja jest obciążona (zacięcia ${Math.round(lag)} ms).`); return null }
    const now = Date.now()
    const m = [...T.members.values()].find(x => modeOf(conf(x.nick)) === 'zadanie' && !x.calling && !x.raw.wanted && !x.raw.bot && now - x.leftT > REJOIN_MS)
    if (!m) return null
    m.calling = true
    const at = Math.max(now, joinAt + 1500); joinAt = at // co 1,5 s jeden – serwery nie lubią tłumu naraz
    m.idleSince = null
    setTimeout(() => { m.calling = false; if (main.state === 'online') { startOne(m); syncLocal() } else m.pending = [] }, at - now)
    U.log(`Wołam pomocnika ${m.nick} do pracy.`)
    return m
  }
  // 3.6.1: polecenie od AI dla bota w innym wątku (albo stamtąd dla głównego / innego bota)
  function tellBot (nick, text, asker) {
    if (lc(nick) === lc(mainNick())) { const c = main.c; if (!c || !c.commands) return false; inMain(() => { try { c._asker = asker; c.commands.handle(text) } finally { c._asker = null } }); return true }
    const m = T.member(nick); if (!m || !online(m)) return false
    m.command(text, asker); return true
  }
  // 3.6.2: AI woła pomocnika „na żądanie” do jednego zadania – wolny z tych w grze albo nowy (limit i bezpiecznik
  // przy obciążeniu jak przy podziale pracy); tylko gdy w ustawieniach włączone „AI może wołać pomocników”
  const aiCall = () => !!((S().team || {}).aiCall) && [...T.members.values()].some(m => modeOf(conf(m.nick)) === 'zadanie')
  function callHelper (text, asker) {
    if (!aiCall()) return { ok: false, error: 'wołanie pomocników jest wyłączone w ustawieniach (Bot → Drużyna botów)' }
    if (/^(st[óo]j|stop|wyjd[źz]|roz[łl][ąa]cz)/i.test(text)) return { ok: false, error: 'to nie jest zadanie dla pomocnika' }
    let m = [...T.members.values()].find(x => modeOf(conf(x.nick)) === 'zadanie' && online(x) && !busy(x))
    if (!m) m = callIn()
    if (!m) return { ok: false, error: lag > LAG_MAX ? 'aplikacja jest teraz obciążona – spróbuj za chwilę albo zrób to sam' : 'wszyscy pomocnicy są zajęci (najwyżej ' + list().length + ')' }
    give(m, { text }, asker || U.owner())
    U.log(`${m.nick}: ${text} (zawołany przez AI).`)
    return { ok: true, bot: m.nick, result: online(m) ? 'przyjął' : 'wchodzi do gry' }
  }
  const TH = require('./thinker')
  TH.team.callHelper = callHelper; TH.team.canCallHelper = aiCall
  require('./thinker').team.remoteTell = (nick, text, asker) => { const m = T.member(nick); return lc(nick) === lc(mainNick()) || (m && m.raw.remote) ? tellBot(nick, text, asker) : false }
  // 3.6.1 WSPÓLNA BUDOWA: główny skończył fundament – jeden pomocnik (w tym samym wątku: zna tę budowę) stawia drugą
  // połowę ścian i dachu. Rój (osobne wątki, osobna pamięć) dalej tylko donosi drewno.
  function coBuild (ev) {
    if (!(ev.left >= 30)) return
    // 3.7: na dużym domu kilku budowniczych, każdy swój pas (30 bloków → 1, 150 → 2, 300 → 3)
    const want = ev.left >= 300 ? 3 : ev.left >= 150 ? 2 : 1
    const crew = freeFor('budowniczy').slice(0, want)
    while (crew.length < want) { const c = callIn(); if (!c) break; crew.push(c) }
    crew.forEach((m, i) => give(m, { kind: 'build', args: { plan: ev.plan, id: ev.id, wood: ev.wood, from: mainNick(), part: { i: i + 1, n: crew.length + 1 } } }, ev.for))
    if (crew.length) U.log(crew.length === 1 ? `${crew[0].nick} stawia drugą połowę domu.` : `Dom stawiamy w ${crew.length + 1}: ${crew.map(m => m.nick).join(', ')} i ja, każdy swoją część.`)
  }
  const crews = new Map() // wspólny cel: id zadania głównego → kto dla niego kopie
  // ---------- 3.7 RATOWANIE: ktoś zginął → najbliższy zbiera jego rzeczy, zanim znikną ----------
  const idle = () => !!(main.c && !main.c.brain.jobs().some(j => j.by !== 'bot'))
  function rescue (nick, ev) {
    if (!ev || !ev.pos || !ev.items || /lava|lawa|void|pustk/i.test(ev.reason || '')) return null
    if (require('./v2/lib/core').lootValue(ev.items) < 5) return null // drobiazgi – nie warto
    if (lc(nick) !== lc(mainNick()) && !helping(modeOf(conf(nick)))) return null // samodzielny radzi sobie sam
    const at = new Vec3(...ev.pos)
    const cand = helpers().filter(m => lc(m.nick) !== lc(nick)).map(m => ({ nick: m.nick, m }))
    if (lc(nick) !== lc(mainNick()) && idle()) cand.push({ nick: mainNick(), m: null })
    const best = cand.map(c => Object.assign(c, { k: K.mate(c.nick) })).filter(c => c.k && c.k.hp > 10 && c.k.pos.distanceTo(at) <= 64).sort((a, b) => a.k.pos.distanceTo(at) - b.k.pos.distanceTo(at))[0]
    if (!best) return null
    const args = { pos: ev.pos, t: ev.t || Date.now(), items: ev.items, reason: ev.reason, dimension: ev.dimension, to: nick }
    const meta = { by: 'bot-local', for: U.owner(), why: nick + ' zginął' }
    K.loot(ev.pos, best.nick, 'idzie')
    if (best.m) { best.m.gaveT = Date.now(); best.m.addJob('rescue', args, meta, null, `${nick} zginął – idę po jego rzeczy.`) } else inMain(() => main.c.brain.add('rescue', args, meta))
    return best.nick
  }
  T.rescue = rescue
  T.on('bot_died', (m, ev) => rescue(m.nick, ev))

  // ---------- 3.7 co 2 s: gdzie kto jest (dla ratowania i strażnika), kto pracuje dla wspólnego celu; co 15 s role ----------
  const xyz = (s) => { const p = String(s || '').trim().split(/\s+/).map(Number); return p.length === 3 && p.every(Number.isFinite) ? p : null }
  const FIGHT = /^(walcz|uciekam|odskakuj|szukam wyjścia)/
  // kto właśnie traci życie (ostatnie 6 s) – sam opis czynności nie wystarcza: bot bity w trakcie kopania ma dalej „kopię …”
  const hpLog = new Map()
  const hurtNow = (nick, hp) => { const k = lc(nick); const h = hpLog.get(k) || { hp, t: 0 }; if (Number(hp) < Number(h.hp)) h.t = Date.now(); h.hp = hp; hpLog.set(k, h); return Date.now() - h.t < 6000 }
  T.tick = () => {
    const out = []
    const e = main.state === 'online' && main.c && main.c.bot && main.c.bot.entity
    if (e) { const cur = main.c.brain.cur; out.push({ nick: mainNick(), pos: [e.position.x, e.position.y, e.position.z], hp: main.c.bot.health, fight: !!(cur && cur.type === 'reflex' && FIGHT.test(cur.label || '')) || hurtNow(mainNick(), main.c.bot.health) }) }
    for (const m of T.members.values()) { const s = T.status[lc(m.nick)]; const p = s && s.state === 'online' && xyz(s.pos); if (p) out.push({ nick: m.nick, pos: p, hp: s.health, fight: FIGHT.test(s.doing || '') || hurtNow(m.nick, s.health) }) }
    K.setMates(out); toGroups({ t: 'k', m: { op: 'mates', list: out } })
    for (const [id, team] of crews) {
      const j = main.c && main.c.brain.get(id); const n = team.filter(m => T.members.has(lc(m.nick)) && (online(m) || m.calling || m.pending.length) && busy(m)).length
      if (j && j.args) j.args.helpers = n
      if (!j || !n) crews.delete(id)
    }
  }
  const matesTimer = setInterval(() => T.tick(), 2000); matesTimer.unref?.()
  /** Bot z rolą bez pracy: strażnik pilnuje, reszta uzupełnia wspólny magazyn (gdy jest i „coś pożytecznego” włączone). */
  T.roleTick = (now = Date.now()) => {
    if (main.state !== 'online' || !main.c) return
    for (const m of T.members.values()) {
      const role = roleOf(conf(m.nick)); if (!role || !online(m) || busy(m) || (m.holdUntil || 0) > now) continue
      const meta = (why) => ({ by: 'bot-local', for: U.owner(), why })
      if (role === 'straznik') { m.gaveT = now; m.addJob('guard', {}, meta('jestem strażnikiem'), null, 'Pilnuję ' + U.owner() + '.'); continue }
      if ((S().behavior || {}).idleWork === false || lag > LAG_MAX || !main.c.magazyn || !main.c.magazyn.list().length || (main.c.isNight && main.c.isNight())) continue
      const work = (ROLE_WORK[role] || []).find(w => (m.roleT || {})[w.item] !== true && ((m.roleT || {})[w.item] || 0) < now && main.c.magazyn.count(w.item) < w.upTo)
      if (!work) continue
      m.roleT = Object.assign({}, m.roleT, { [work.item]: now + 600000 }) // to samo najwcześniej za 10 min
      m.gaveT = now
      m.addJob(work.kind, Object.assign({ noStore: true }, work.args), meta('uzupełniam magazyn'), { item: work.item, what: work.what, store: true }, 'Uzupełniam magazyn: ' + work.what + '.')
    }
  }
  const roleTimer = setInterval(() => { try { T.roleTick() } catch (e) { U.log('role: ' + e.message) } }, 15000); roleTimer.unref?.()
  /** Polecenie z panelu w aplikacji dla jednego bota (jak napisane przez Ciebie na czacie). */
  T.command = (nick, text) => {
    const t = String(text || '').trim().slice(0, 240); if (!t) return { ok: false, error: 'puste polecenie' }
    if (!tellBot(nick, t, U.owner())) return { ok: false, error: nick + ' nie jest w grze' }
    const m = T.member(nick); if (m) hold(m, t)
    return { ok: true }
  }
  // „stój/czekaj/za mną” od Ciebie: rola nie wciska swojej pracy przez 10 min (kończy to „rób swoje”)
  const hold = (m, text) => { if (/^(st[óo]j|stop|czekaj|zosta[ńn]|chod[źz]|za mn|przyjd|wr[óo][ćc])/i.test(text)) m.holdUntil = Date.now() + 600000; else if (/^r[óo]b swoje/i.test(text)) m.holdUntil = 0 }
  // zdarzenia głównego (ten moduł powstaje w jego kontekście, więc U.bus to jego szyna)
  U.bus.on('event', (ev) => {
    try {
      if (ev.type === 'build_ready') return coBuild(ev)
      if (ev.type === 'bot_died') { const by = rescue(mainNick(), ev); if (by) U.log(`${by} ratuje moje rzeczy.`); return }
      // duża praca na polecenie (nie własny pomysł bota) → pomocnicy biorą części i przynoszą je
      if (ev.type === 'job_added' && ev.by !== 'bot' && ev.args) { // by 'bot-local' = polecenie gracza na czacie
        const sp = split(ev); if (!sp) return
        const free = freeFor(ev.kind === 'teamGoal' ? 'gornik' : ev.kind === 'build' ? 'drwal' : roleFor(ev.kind, ev.args))
        const team = []
        for (const m of free) { if (team.length >= sp.want) break; team.push(m) }
        while (team.length < sp.want) { const m = callIn(); if (!m) break; team.push(m) }
        if (!team.length) return
        if (sp.count) {
          const share = Math.max(4, Math.ceil(sp.count / (team.length + 1)))
          // główny robi tylko swoją część (reszta – pomocnicy)
          const j = main.c && main.c.brain.get(ev.id)
          if (j && j.args) { j.args.count = share; j.label = j.label.replace(/\(\d+/, '(' + share) + ` + pomocnicy: ${team.length}` }
          for (const m of team) give(m, sp.make(share), ev.for)
        } else team.forEach((m, i) => { for (const w of [].concat(sp.make(i, team.length))) give(m, w, ev.for) })
        if (sp.goal) { const j = main.c && main.c.brain.get(ev.id); if (j) { j.args.helpers = team.length; crews.set(ev.id, team); U.log(`Wspólny cel: ${team.map(m => m.nick).join(', ')} kopią, ja przetapiam i robię.`) } }
        return
      }
      const hs = helpers(); if (!hs.length) return
      // ruch i postój na polecenie właściciela – pomocnicy robią to samo
      if (ev.type === 'chat' && ev.owner && ev.handled && ev.how !== 'wszyscy' && MIRROR.test(String(ev.text || '').trim())) {
        for (const m of hs) {
          if (/^(st[óo]j|stop)/i.test(String(ev.text).trim())) m.pending = []
          m.command(ev.text, ev.player); hold(m, String(ev.text).trim())
        }
      }
    } catch (e) { U.log('drużyna: ' + e.message) }
  })
  // pomocnik na żądanie bez pracy przez minutę → wychodzi (wróci przy następnej dużej pracy)
  const idleTimer = setInterval(() => {
    const now = Date.now()
    for (const m of T.members.values()) {
      if (modeOf(conf(m.nick)) !== 'zadanie' || !online(m)) continue
      if (busy(m)) { m.idleSince = null; continue }
      if (!m.idleSince) { m.idleSince = now; continue }
      if (now - m.idleSince < IDLE_LEAVE_MS) continue
      m.idleSince = null; m.leftT = now
      inCtx(m, () => U.log('Zrobione – wychodzę z gry, dopóki nie będzie kolejnej pracy.'))
      m.call('stop', 'zadanie skończone', { hold: false })
      setTimeout(syncLocal, 500)
    }
  }, 5000)
  idleTimer.unref?.()

  // ---------- stan dla okna ----------
  function slim (nick, s) {
    const c = conf(nick) || {}
    return { nick, mode: modeOf(c), state: s.state, doing: s.doing || null, rola: roleOf(c), work: !!(s.queue && s.queue.some(q => q.by !== 'bot')), step: s.step || null, health: s.health, food: s.food, pos: s.pos || null, lastKick: s.lastKick || null }
  }
  let pushT = null
  function push () {
    clearTimeout(pushT)
    pushT = setTimeout(() => send('bots', { bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, mode: (conf(m.nick) || {}).mode || 'razem', state: m.raw.state }), friends: K.friendList() }), 150)
  }
  T.runners = () => [main, ...[...T.members.values()].map(m => m.raw.remote ? m.raw : new Proxy(m.raw, { get: (t, k) => typeof t[k] === 'function' ? (...a) => inCtx(m, () => t[k](...a)) : t[k] }))]
  T.limits = () => ({ max: maxExtra(S().team) + 1, threads: groups.size, memGB: Math.round(os.totalmem() / 1073741824) })
  T.member = (nick) => T.members.get(lc(nick)) || null
  T.say = (nick, text) => { const m = T.member(nick); if (m) m.call('say', text) }
  T.summary = () => ({ bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, state: m.raw.state }), friends: K.friendList(), limits: T.limits(), map: mapInfo() })
  // 3.7: dane do mapki w oknie – gdzie jest główny i Ty, ile rzeczy w magazynie
  function mapInfo () {
    const c = main.state === 'online' && main.c; const e = c && c.bot && c.bot.entity; if (!e) return null
    const o = c.ownerPos && c.ownerPos(); const at = (p) => [Math.round(p.x), Math.round(p.y), Math.round(p.z)]
    const chests = c.magazyn ? c.magazyn.list() : []
    return { main: { nick: mainNick(), pos: at(e.position) }, owner: o && o.pos ? { nick: U.owner(), pos: at(o.pos) } : null, store: chests.filter(x => x.pos).slice(0, 20).map(x => x.pos), stock: chests.length && c.magazyn.totals ? Object.entries(c.magazyn.totals()).sort((a, b) => b[1] - a[1]).slice(0, 6) : [] }
  }
  T.onSuspend = () => { for (const m of T.members.values()) m.call('onSuspend') }
  T.onResume = () => { for (const m of T.members.values()) m.call('onResume') }
  T.dispose = () => { clearInterval(leadTimer); clearInterval(matesTimer); clearInterval(roleTimer); if (mem) mem.sync.stop(); clearInterval(idleTimer); clearInterval(lagTimer); stopTrim(); lagH.disable(); for (const k of [...T.members.keys()]) remove(k); K.setLocal([]); K.link(null); require('./thinker').team.remoteTell = null; require('./thinker').team.callHelper = null; require('./thinker').team.canCallHelper = () => false; K.seen.clear(); K.leaderPos = () => null }
  T.sync()
  return T
}

module.exports = { createTeam, cfgFor, MIRROR, maxExtra, threadsFor, MAIN_EXTRA, GROUP, ROLES }
