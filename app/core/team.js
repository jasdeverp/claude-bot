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
//  • 3.6.3 RÓJ (team.swarm): do 20 botów, każdy dodatkowy w osobnym wątku (team-worker.js), wchodzą na serwer
//    po kolei (kolejka: następny dopiero, gdy poprzedni wszedł albo minął czas), limit zależy od pamięci Maca.
//    W roju każdy wątek ma swój teren i swoją pamięć; wspólne są zajęte drzewa i rudy.
'use strict'
const path = require('path')
const os = require('os')
const EventEmitter = require('events')
const { monitorEventLoopDelay } = require('perf_hooks')
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')
const MAX_EXTRA = 10 // drużyna w jednym wątku: dodatkowych botów (główny + 10)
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
  out.server = Object.assign({}, base.server, { viewDistance: Math.min(v, Number(T.helperView) || 6) })
  // 3.6: AI dodatkowego bota – „brak” (gra sam, za darmo) albo „wspólne” (ta sama głowa, co główny – jedno AI dla drużyny)
  if (aiOf(b) !== 'wspolne') out.ai = Object.assign({}, out.ai, { enabled: false })
  out.bot.teamMode = modeOf(b) // „osobno”: własne skrzynie
  out.behavior = Object.assign({}, out.behavior, { roamFree: modeOf(b) === 'osobno' && b.roam === 'swobodnie' })
  return out
}

/** Ilu dodatkowych botów można użyć: drużyna 10 (wspólny teren), rój do 19 – ale ok. 250 MB na bota i 2 GB zostawione dla Maca i gry. */
function maxExtra (t, mem = os.totalmem()) {
  if (!(t && t.swarm)) return MAX_EXTRA
  return Math.max(4, Math.min(19, Math.floor((mem / 1048576 - 2048) / 250)))
}

/** Bot w osobnym wątku, z tym samym wyglądem co BotRunner (metody i zdarzenia), żeby reszta drużyny go nie rozróżniała. */
// 3.6.1: jedna „głowa” AI dla całej aplikacji – blokada wspólna dla głównego wątku i wątków roju (thinker.js)
const AI_LOCK = new SharedArrayBuffer(12)
require('./thinker').setShared(AI_LOCK)

function workerRunner ({ nick, getCfg, dataDir, codeInfo }) {
  const { Worker } = require('worker_threads')
  const r = new EventEmitter()
  r.name = nick; r.state = 'offline'; r.wanted = false; r.bot = null; r.remote = true; r.botDir = null
  let st = { state: 'offline' }; let nextId = 1; const waits = new Map()
  const w = new Worker(path.join(__dirname, 'team-worker.js'), { workerData: Object.assign(plain({ nick, cfg: getCfg(), dataDir, codeInfo }), { aiLock: AI_LOCK }) })
  w.on('message', (m) => {
    if (m.t === 'ev') {
      if (m.ev === 'status') { st = m.d; r.state = m.d.state; r.wanted = m.d.state === 'online' || m.d.state === 'connecting'; r.bot = m.d.state === 'online' ? {} : null }
      r.emit(m.ev, m.d)
    } else if (m.t === 'bus') r.emit('bus', m.ev)
    else if (m.t === 'k') { K.apply(m.m); r.emit('k', m.m) }
    else if (m.t === 'ready') r.botDir = m.botDir
    else if (m.t === 'tell') r.emit('tell', m) // AI tego wątku daje pracę innemu botowi
    else if (m.t === 'helper') r.emit('helper', m) // AI tego wątku woła pomocnika
    else if (m.t === 'res') { const f = waits.get(m.id); waits.delete(m.id); if (f) f(m) }
  })
  w.on('error', (e) => r.emit('log', 'wątek bota: ' + e.message))
  w.on('exit', (code) => { r.state = 'offline'; r.bot = null; r.wanted = false; if (code) r.emit('log', 'wątek bota zakończony (' + code + ')') })
  const post = (m) => { try { w.postMessage(m) } catch (e) {} }
  for (const name of ['start', 'stop', 'say', 'onSuspend', 'onResume', '_prepare', 'restart']) r[name] = (...args) => post({ t: 'call', name, args })
  r.dispose = () => { post({ t: 'call', name: 'dispose' }); setTimeout(() => w.terminate(), 3000) }
  r.status = () => st
  r.ask = (name, ...args) => new Promise((resolve) => { const id = nextId++; waits.set(id, (m) => resolve(m.v)); post({ t: 'call', name, args, id }); setTimeout(() => { if (waits.delete(id)) resolve(null) }, 5000) })
  r.setCfg = () => post({ t: 'cfg', cfg: plain(getCfg()) })
  r.addJob = (kind, args, meta, extra = {}) => post(Object.assign({ t: 'job', kind, args, meta }, extra))
  r.command = (text, asker) => post({ t: 'command', text, asker })
  r.k = (m) => post({ t: 'k', m })
  Object.defineProperty(r, 'lanWorld', { set: (v) => post({ t: 'set', key: 'lanWorld', val: v }) })
  Object.defineProperty(r, 'c', { get: () => (r.state === 'online' ? {} : null) }) // „czy ma rdzeń” dla helpers()
  return r
}

function createTeam ({ S, main, makeRunner, send, stagger = 5000, dataDir = '', codeInfo = null, retryMs = 15000 }) {
  const T = { members: new Map(), status: {} }
  const swarm = () => !!((S().team || {}).swarm)
  const gap = () => swarm() ? Math.max(2000, (Number((S().team || {}).joinDelay) || 5) * 1000) : stagger
  // tylko poprawne nicki, bez powtórek; drużyna: 10 dodatkowych (11 botów), rój: do 19 (20 botów), zależnie od pamięci
  const list = () => { const seen = new Set([lc(S().bot.username)]); return ((S().team || {}).bots || []).filter(b => b && /^[A-Za-z0-9_]{3,16}$/.test(b.username || '') && b.enabled !== false && !seen.has(lc(b.username)) && seen.add(lc(b.username))).slice(0, maxExtra(S().team)) }
  const conf = (nick) => list().find(b => lc(b.username) === lc(nick))
  const mainNick = () => (main.bot && main.bot.username) || S().bot.username
  // pomocnik na żądanie jest w drużynie tylko wtedy, gdy jest w grze (albo wchodzi); dla rdzenia to „razem”
  const present = (m) => modeOf(conf(m.nick)) !== 'zadanie' || m.calling || m.raw.wanted || m.raw.bot || m.raw.state === 'online' || m.raw.state === 'connecting'
  const syncLocal = () => {
    K.setLocal([{ nick: mainNick(), leader: true, mode: 'razem' }, ...[...T.members.values()].filter(present).map(m => ({ nick: m.nick, mode: modeOf(conf(m.nick)) === 'osobno' ? 'osobno' : 'razem' }))])
    for (const m of T.members.values()) if (m.raw.remote) m.raw.k(K.snapshot()) // wątki roju też muszą wiedzieć, kto jest swój
  }
  const inCtx = (m, fn) => m.raw.remote ? fn() : U.runAs(m.ctx, fn)
  // zmiany kumpli z głównego wątku (zajęte drzewo przez głównego bota) → do wszystkich wątków roju
  K.link((msg) => { for (const m of T.members.values()) if (m.raw.remote) m.raw.k(msg) })
  K.leaderPos = () => { const e = main.c && main.state === 'online' && main.c.bot && main.c.bot.entity; return e ? e.position : null }

  function add (b) {
    const nick = b.username
    const ctx = U.newContext(nick)
    const m = { nick, ctx, jobs: new Map(), pending: [], idleSince: null, leftT: 0 }
    const getCfg = () => cfgFor(S(), conf(nick) || b)
    if (swarm()) {
      m.raw = workerRunner({ nick, getCfg, dataDir, codeInfo })
      m.call = (name, ...a) => m.raw[name](...a)
      m.addJob = (kind, args, meta, deliver, say) => m.raw.addJob(kind, args, meta, { deliver, say })
      m.command = (text, asker) => m.raw.command(text, asker)
      // zajęcie od jednego wątku → do pozostałych (główny już je przyjął w workerRunner)
      m.raw.on('k', (msg) => { for (const o of T.members.values()) if (o !== m && o.raw.remote) o.raw.k(msg) })
      m.raw.on('tell', (x) => tellBot(x.nick, x.text, x.asker))
      m.raw.on('helper', (x) => callHelper(x.text, x.asker))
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
      if (was !== s.state) { syncLocal(); if (m.raw.remote && s.state === 'online') setTimeout(() => flush(m), 2500) } // wątek: czekające części pracy
      push()
    })
    // co robi pomocnik (zdarzenia z jego kontekstu): koniec udziału w zbieraniu → zanieś Ci drewno
    if (!m.raw.remote) inCtx(m, () => U.bus.on('event', (ev) => onHelperEvent(m, ev))) // w wątku oddaje sam (team-worker)
    T.members.set(lc(nick), m)
    syncLocal()
    if (main.state === 'online' && modeOf(conf(nick) || b) !== 'zadanie') queue([m])
    return m
  }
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
      while (swarm() && Date.now() - t0 < 30000 && T.members.has(lc(m.nick)) && m.raw.state !== 'online' && main.state === 'online') await sleep(500)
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
    lastState = s.state; syncLocal()
    if (s.state === 'online') queue([...T.members.values()].filter(m => modeOf(conf(m.nick)) !== 'zadanie'))
    else if (s.state === 'offline' || s.state === 'watching') for (const m of T.members.values()) if (m.raw.wanted || m.raw.bot) m.call('stop', 'główny bot wyszedł', { hold: false })
  })

  // ---------- współpraca „razem” i „na żądanie” ----------
  const online = (m) => m.raw.c && m.raw.state === 'online'
  const helpers = () => [...T.members.values()].filter(m => helping(modeOf(conf(m.nick))) && online(m))
  const busy = (m) => m.pending.length > 0 || m.owed > 0 || (m.raw.remote ? !!(T.status[lc(m.nick)] || {}).doing : !!(m.raw.c && m.raw.c.brain.jobs().some(j => j.by !== 'bot')))

  // BEZPIECZNIK: zacięcia pętli zdarzeń (wspólnej dla wszystkich botów) – gdy już są duże, nie dokładamy botów
  const lagH = monitorEventLoopDelay({ resolution: 20 }); lagH.enable()
  let lag = 0
  const lagTimer = setInterval(() => { lag = lagH.percentile(99) / 1e6; lagH.reset() }, 10000); lagTimer.unref?.()
  T.load = () => Math.round(lag)
  T.lagMax = LAG_MAX

  /** Ilu pomocników ma sens przy tej pracy i co każdy robi (null = nie dzielimy). */
  function split (ev) {
    const a = ev.args || {}
    if (ev.kind === 'collect' || ev.kind === 'gather') {
      const count = a.count || 16
      const want = Math.min(MAX_EXTRA, Math.floor(count / 16)) // 16 → 1 pomocnik, 32 → 2, 64 → 4, 160+ → 10
      if (want < 1) return null
      return { want, count, make: (share) => ev.kind === 'collect'
        ? { kind: 'collect', args: { count: share, species: a.species }, deliver: { item: 'LOG', what: 'drewno' } }
        : { kind: 'gather', args: { item: a.item, count: share, what: a.what }, deliver: { item: a.item, what: a.what || a.item } } }
    }
    if (ev.kind === 'build' && !a.fix && !a.part) {
      // budowa: główny buduje, dwóch pomocników donosi mu drewno (a gdy fundament gotowy – jeden stawia drugą połowę)
      // 3.6.1: drewno z tego gatunku, z którego jest dom (ciemny dąb na dębowy dom był bezużyteczny)
      const sp = /^[a-z_]+$/.test(a.wood || '') ? a.wood : undefined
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
    m.idleSince = null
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
  // 3.6.1: polecenie od AI dla bota w innym wątku (albo z wątku roju dla głównego / innego bota)
  function tellBot (nick, text, asker) {
    if (lc(nick) === lc(mainNick())) { const c = main.c; if (!c || !c.commands) return false; try { c._asker = asker; c.commands.handle(text) } finally { c._asker = null } return true }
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
    if (!m) return { ok: false, error: lag > LAG_MAX ? 'aplikacja jest teraz obciążona – spróbuj za chwilę albo zrób to sam' : 'wszyscy pomocnicy są zajęci (najwyżej ' + MAX_EXTRA + ')' }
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
    const can = (m) => !m.raw.remote && m.raw.sharedStore
    let m = helpers().find(x => can(x) && !busy(x))
    if (!m) { const c = callIn(); if (c && can(c)) m = c }
    if (!m) return
    give(m, { kind: 'build', args: { plan: ev.plan, id: ev.id, wood: ev.wood, part: true } }, ev.for)
    U.log(`${m.nick} stawia drugą połowę domu.`)
  }
  // zdarzenia głównego (ten moduł powstaje w jego kontekście, więc U.bus to jego szyna)
  U.bus.on('event', (ev) => {
    try {
      if (ev.type === 'build_ready') return coBuild(ev)
      // duża praca na polecenie (nie własny pomysł bota) → pomocnicy biorą części i przynoszą je
      if (ev.type === 'job_added' && ev.by !== 'bot' && ev.args) { // by 'bot-local' = polecenie gracza na czacie
        const sp = split(ev); if (!sp) return
        const free = helpers().filter(m => !busy(m))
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
        } else for (const m of team) give(m, sp.make(), ev.for)
        return
      }
      const hs = helpers(); if (!hs.length) return
      // ruch i postój na polecenie właściciela – pomocnicy robią to samo
      if (ev.type === 'chat' && ev.owner && ev.handled && ev.how !== 'wszyscy' && MIRROR.test(String(ev.text || '').trim())) {
        for (const m of hs) {
          if (/^(st[óo]j|stop)/i.test(String(ev.text).trim())) m.pending = []
          m.command(ev.text, ev.player)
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

  function onHelperEvent (m, ev) {
    // 3.5.2: pomocnik „razem” po wejściu do gry najpierw przychodzi do Ciebie (wchodzi tam, gdzie ostatnio był –
    // często setki bloków dalej, na spawnie świata), dopiero potem wraca do przerwanej pracy
    // 3.6: pomocnik na żądanie dostaje swoją część pracy (czekała, aż wejdzie) – przyjście do Ciebie idzie pierwsze
    // bot_ready = wejście do gry (rdzeń powstaje po pierwszym „spawn”, więc samo bot_spawn przychodzi dopiero po śmierci)
    if ((ev.type === 'bot_ready' || ev.type === 'bot_spawn') && helping(modeOf(conf(m.nick)))) {
      if (Date.now() - (m.arrivedT || 0) < 3000) return // wejście i pierwszy „spawn” naraz – raz wystarczy
      m.arrivedT = Date.now()
      setTimeout(() => inCtx(m, () => {
        const c = m.raw.c; const me = c && c.bot && c.bot.entity; if (!me) return
        flush(m)
        const o = c.ownerPos()
        if (o && o.pos.distanceTo(me.position) <= 32) return
        if (c.brain.has(j => j.kind === 'come' || (j.kind === 'goto' && j.args && j.args.join))) return
        if (o) {
          U.log(`Dołączam do ${c.ownerName() || 'gracza'} (${Math.round(o.pos.distanceTo(me.position))} bloków).`)
          c.brain.add('come', {}, { by: 'bot-local', for: c.ownerName(), why: 'dołączam do drużyny', label: 'idę do ciebie (dołączam)' })
          return
        }
        // gracza nikt nie widzi – idę do głównego bota (on trzyma się gracza)
        const lead = K.leaderPos()
        if (!lead || lead.distanceTo(me.position) <= 32) return
        U.log(`Dołączam do ${mainNick()} (${Math.round(lead.distanceTo(me.position))} bloków).`)
        c.brain.add('goto', { pos: [Math.floor(lead.x), Math.floor(lead.y), Math.floor(lead.z)], range: 3, join: true }, { by: 'bot-local', for: c.ownerName(), why: 'dołączam do drużyny', label: 'idę do ' + mainNick() + ' (dołączam)' })
      }), modeOf(conf(m.nick)) === 'zadanie' ? 2500 : 4000)
      return
    }
    if (ev.type !== 'job_done') return
    const t = m.jobs.get(ev.id); if (!t) return
    m.jobs.delete(ev.id)
    const deliver = (d, tries) => {
      if (!m.raw.c || !online(m)) { m.owed = 0; return }
      const j = m.raw.c.brain.add('deliver', d, { by: 'bot-local', why: 'oddaję, co zebrałem' })
      m.jobs.set(j.id, { redeliver: d, tries }); m.owed = 1
    }
    if (t.deliver) { if (ev.ok) deliver(t.deliver, 1); return }
    // 3.6: oddanie się nie udało (np. gracz stoi tam, gdzie nie ma jak podejść) – spróbuj znowu za chwilę,
    // a do tego czasu pomocnik na żądanie nie wychodzi z gry z cudzymi rzeczami
    if (t.redeliver) {
      if (ev.ok || t.tries >= 3) { m.owed = 0; return }
      setTimeout(() => inCtx(m, () => deliver(t.redeliver, t.tries + 1)), retryMs)
    }
  }

  // ---------- stan dla okna ----------
  function slim (nick, s) {
    const c = conf(nick) || {}
    return { nick, mode: modeOf(c), state: s.state, doing: s.doing || null, step: s.step || null, health: s.health, food: s.food, pos: s.pos || null, lastKick: s.lastKick || null }
  }
  let pushT = null
  function push () {
    clearTimeout(pushT)
    pushT = setTimeout(() => send('bots', { bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, mode: (conf(m.nick) || {}).mode || 'razem', state: m.raw.state }), friends: K.friendList() }), 150)
  }
  T.runners = () => [main, ...[...T.members.values()].map(m => m.raw.remote ? m.raw : new Proxy(m.raw, { get: (t, k) => typeof t[k] === 'function' ? (...a) => inCtx(m, () => t[k](...a)) : t[k] }))]
  T.limits = () => ({ swarm: swarm(), max: maxExtra(S().team) + 1, memGB: Math.round(os.totalmem() / 1073741824) })
  T.member = (nick) => T.members.get(lc(nick)) || null
  T.say = (nick, text) => { const m = T.member(nick); if (m) m.call('say', text) }
  T.summary = () => ({ bots: [...T.members.values()].map(m => T.status[lc(m.nick)] || { nick: m.nick, state: m.raw.state }), friends: K.friendList(), limits: T.limits() })
  T.onSuspend = () => { for (const m of T.members.values()) m.call('onSuspend') }
  T.onResume = () => { for (const m of T.members.values()) m.call('onResume') }
  T.dispose = () => { clearInterval(idleTimer); clearInterval(lagTimer); lagH.disable(); for (const k of [...T.members.keys()]) remove(k); K.setLocal([]); K.link(null); require('./thinker').team.remoteTell = null; require('./thinker').team.callHelper = null; require('./thinker').team.canCallHelper = () => false; K.seen.clear(); K.leaderPos = () => null }
  // przełączenie drużyna ↔ rój: boty muszą powstać od nowa (w tym samym wątku albo w osobnych)
  let wasSwarm = swarm()
  const resync = T.sync
  T.sync = () => { if (swarm() !== wasSwarm) { wasSwarm = swarm(); for (const k of [...T.members.keys()]) remove(k) } resync() }
  T.sync()
  return T
}

module.exports = { createTeam, cfgFor, MIRROR, maxExtra }
