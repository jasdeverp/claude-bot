'use strict'
// 3.6 „multibot”: wspólny teren, wspólny czas na szukanie drogi, pomocnicy na żądanie, wspólna wiedza, samodzielne boty.
const assert = require('assert')
const EventEmitter = require('events')
const TEREN = require('../lib/teren')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }

function fakeBot (srv, dim) {
  const b = new EventEmitter()
  b._client = { socket: { remoteAddress: '127.0.0.1', remotePort: srv || 25565 } }
  b.game = { dimension: dim || 'overworld' }
  return b
}

;(async () => {
  await T('wspólny teren: drugi bot bierze gotowy chunk, gdy pierwszy go trzyma', () => {
    const a = fakeBot(); const b = fakeBot(); const col = { id: 'A' }
    assert.strictEqual(TEREN.take(a, 1, 2), null, 'nikt jeszcze nie ma')
    TEREN.put(a, 1, 2, col)
    assert.strictEqual(TEREN.take(a, 1, 2), null, 'ten sam bot dostał chunk jeszcze raz – rozpakowuje do swojego obiektu')
    assert.strictEqual(TEREN.take(b, 1, 2), col)
    TEREN.drop(a, 1, 2)
    assert.strictEqual(TEREN.size(), 1, 'b wciąż trzyma')
    TEREN.drop(b, 1, 2)
    assert.strictEqual(TEREN.size(), 0, 'nikt nie trzyma – znika')
  })
  await T('wspólny teren: nie bierze chunka, którego nikt nie trzyma (mógłby być stary)', () => {
    const a = fakeBot(); const b = fakeBot()
    TEREN.put(a, 5, 5, { id: 'X' }); TEREN.drop(a, 5, 5)
    assert.strictEqual(TEREN.take(b, 5, 5), null)
  })
  await T('wspólny teren: inny serwer albo wymiar to inny chunk', () => {
    const a = fakeBot(25565, 'overworld'); const n = fakeBot(25565, 'the_nether'); const s = fakeBot(25566, 'overworld')
    TEREN.put(a, 0, 0, { id: 'O' })
    assert.strictEqual(TEREN.take(n, 0, 0), null)
    assert.strictEqual(TEREN.take(s, 0, 0), null)
    TEREN.dropAll(a)
    assert.strictEqual(TEREN.size(), 0)
  })
  await T('wspólny teren: wyjście bota (end) zwalnia jego chunki', () => {
    const a = fakeBot(); const b = fakeBot()
    TEREN.put(a, 7, 7, { id: 'Q' }); TEREN.take(b, 7, 7)
    a.emit('end'); assert.strictEqual(TEREN.size(), 1)
    b.emit('end'); assert.strictEqual(TEREN.size(), 0)
  })
  await T('wspólny teren: łata w mineflayerze (addColumn / delColumn / zmiana świata)', () => {
    const P = require('../lib/patches')
    const r = P.RULES.find(x => x.end === 'mineflayer/lib/plugins/blocks.js')
    const src = require('fs').readFileSync(require.resolve('mineflayer/lib/plugins/blocks.js'), 'utf8')
    const out = r.fn(src)
    assert(out.includes('TEREN.take(bot, args.x, args.z, Chunk)'), 'take')
    assert(out.includes('TEREN.put(bot, args.x, args.z, column)'), 'put')
    assert((out.match(/__cmTeren\.drop\(bot, chunkX, chunkZ\)/g) || []).length === 1, 'drop')
    assert(/^var __cmTeren = require\(.*teren\.js"\)$/m.test(out), 'moduł wczytany raz')
    assert(out.includes('.dropAll(bot)'), 'dropAll')
  })

  // ---------- pomocnicy na żądanie ----------
  const fs = require('fs'); const os = require('os'); const path = require('path')
  const U = require('../lib/util'); U.setOwner('Piotrek')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb36t-')); U.init(tmp)
  const K = require('../lib/kumple')
  const { createTeam, cfgFor } = require('../../team')
  const { Vec3 } = require('./fake')
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  class FakeRunner extends EventEmitter {
    constructor (getCfg, nick) {
      super(); this.getCfg = getCfg; this.nick = nick; this.state = 'offline'; this.calls = []
      U.init(path.join(tmp, 'most'), { botdir: path.join(tmp, 'most', 'boty', nick) }); U.setOwner(getCfg().bot.owner)
      const added = this.added = []; const open = this.open = new Set()
      this.c = { bot: { entity: { position: new Vec3(3, 64, 3) } }, ownerPos: () => ({ pos: new Vec3(0, 64, 0) }), ownerName: () => 'Piotrek',
        brain: { jobs: () => added.filter(j => open.has(j.id)), has: (f) => added.some(j => open.has(j.id) && f(j)), add: (kind, args, meta) => { const j = { id: added.length + 1, kind, args, meta, ctx: U.botId() }; added.push(j); open.add(j.id); return j } },
        commands: { handle: (t) => { this.calls.push(['cmd', t]); if (/^stop/.test(t)) open.clear(); return { handled: true } } } }
    }
    start () { this.calls.push(['start']); this.wanted = true; this.state = 'online'; this.bot = { username: this.nick }; this.emit('status', { state: 'online' }); U.runAs(this.ctxOf(), () => U.emit('bot_ready', { pos: [3, 64, 3] })) }
    stop (why) { this.calls.push(['stop', why]); this.wanted = false; this.state = 'offline'; this.bot = null; this.emit('status', { state: 'offline' }) }
    _prepare () {} dispose () {} onSuspend () {} onResume () {} say () {}
  }
  const settings = {
    bot: { username: 'Claude', owner: 'Piotrek', auth: 'offline' }, server: { host: 'x', port: 1, viewDistance: 12 }, ai: {}, behavior: {}, app: {},
    team: { sameSettings: true, greet: false, bots: Array.from({ length: 12 }, (_, i) => ({ username: 'Pom' + (i + 1), mode: i === 0 ? 'razem' : 'zadanie' })) }
  }
  const S = () => settings
  const main = new EventEmitter(); main.state = 'offline'; main.status = () => ({ state: main.state })
  const mainJobs = new Map()
  main.c = { brain: { get: (id) => mainJobs.get(id) || null }, bot: { entity: { position: new Vec3(0, 64, 0) } } }
  os.totalmem = () => 16 * 1073741824 // liczba botów zależy od pamięci Maca (GitHub ma 7 GB → najwyżej 10) – to sprawdza t27
  const team = createTeam({ S, main, send: () => {}, makeRunner: (g, n) => new FakeRunner(g, n), mainExtra: 19, stagger: 10, retryMs: 50 }) // udawane boty: wszystkie w jednym wątku (wątki sprawdza t27)
  for (const m of team.members.values()) m.raw.ctxOf = () => m.ctx
  const noteLag = team.noteLag; team.noteLag = () => {} // prawdziwe zacięcia wolnej maszyny (Mac GitHuba) nie decydują o wyniku – bezpiecznik ma swój test niżej
  const R = (n) => team.member(n).raw
  await T('na żądanie: 12 dodatkowych botów (limit 19); w grze tylko „razem”; bez dopasowania zasięgu pomocnik widzi 6 chunków', async () => {
    assert.strictEqual(team.members.size, 12)
    main.state = 'online'; main.emit('status', { state: 'online' }); await sleep(80)
    assert(R('Pom1').calls.some(c => c[0] === 'start'), 'razem wchodzi z głównym')
    assert(!R('Pom2').calls.some(c => c[0] === 'start'), 'na żądanie czeka')
    assert.deepStrictEqual([...K.local.values()].map(b => b.nick), ['Claude', 'Pom1'], 'offline na żądanie nie jest w drużynie')
    assert.strictEqual(cfgFor(settings, settings.team.bots[1]).server.viewDistance, 12) // zasięg i tak dopasowuje się do pracy
    assert.strictEqual(cfgFor(Object.assign({}, settings, { server: { viewDistance: 12, autoView: false } }), settings.team.bots[1]).server.viewDistance, 6)
  })
  await T('na żądanie: 64 drewna → 4 pomocników (1 „razem” + 3 wołanych), każdy po 13, główny też tylko swoją część', async () => {
    mainJobs.set(50, { id: 50, args: { count: 64 }, label: 'zbieram drewno (64)' })
    U.emit('job_added', { id: 50, kind: 'collect', by: 'bot-local', for: 'Piotrek', args: { count: 64 } })
    await sleep(8000) // wołani co 1,5 s, zadanie dostają 2,5 s po wejściu
    const got = ['Pom1', 'Pom2', 'Pom3', 'Pom4'].map(n => R(n).added.find(j => j.kind === 'collect'))
    assert(got.every(Boolean), JSON.stringify(got))
    assert(got.every(j => j.args.count === 13), JSON.stringify(got.map(j => j.args.count)))
    assert(!R('Pom5').calls.some(c => c[0] === 'start'), 'piąty niepotrzebny')
    assert.strictEqual(mainJobs.get(50).args.count, 13)
    assert(/pomocnicy: 4/.test(mainJobs.get(50).label), mainJobs.get(50).label)
    assert.deepStrictEqual([...K.local.values()].map(b => b.nick).sort(), ['Claude', 'Pom1', 'Pom2', 'Pom3', 'Pom4'])
  })
  await T('na żądanie: po zebraniu oddaje (nieudane oddanie ponawia), potem bez pracy wychodzi z gry', async () => {
    const m = team.member('Pom2'); const r = R('Pom2'); const j = r.added.find(x => x.kind === 'collect')
    r.open.delete(j.id); U.runAs(m.ctx, () => U.emit('job_done', { id: j.id, ok: true }))
    const d = r.added.find(x => x.kind === 'deliver'); assert(d && d.args.item === 'LOG')
    // gracz stoi tam, gdzie nie ma jak podejść – oddanie nie wyszło: pomocnik próbuje znowu i nie wychodzi z drewnem
    r.open.delete(d.id); U.runAs(m.ctx, () => U.emit('job_done', { id: d.id, ok: false }))
    m.idleSince = Date.now() - 61000
    await sleep(5200)
    assert(!r.calls.some(c => c[0] === 'stop' && /skończone/.test(c[1])), 'nie wychodzi z nieoddanym drewnem')
    const d2 = r.added.filter(x => x.kind === 'deliver')[1]; assert(d2, 'druga próba oddania')
    r.open.clear() // oddał
    for (const x of r.added) r.open.delete(x.id)
    U.runAs(m.ctx, () => U.emit('job_done', { id: d2.id, ok: true }))
    m.idleSince = Date.now() - 61000
    await sleep(5200)
    assert(r.calls.some(c => c[0] === 'stop' && /skończone/.test(c[1])), JSON.stringify(r.calls))
    assert(!K.isLocal('Pom2'))
  })
  await T('na żądanie: budowa – dwóch pomocników zanosi drewno głównemu', async () => {
    for (const n of ['Pom1', 'Pom3', 'Pom4']) R(n).open.clear()
    const before = new Map(['Pom1', 'Pom3', 'Pom4', 'Pom5'].map(n => [n, R(n).added.length]))
    U.emit('job_added', { id: 60, kind: 'build', by: 'bot-local', for: 'Piotrek', args: { plan: 'maly', wood: 'oak' } })
    await sleep(3000)
    const jobs = [...before].map(([n, k]) => R(n).added.slice(k)).flat().filter(j => j.kind === 'collect')
    assert.strictEqual(jobs.length, 2, JSON.stringify(jobs))
    assert(jobs.every(j => j.args.species === 'oak'), 'drewno z gatunku domu')
    const r = R(jobs[0].ctx); const m = team.member(jobs[0].ctx)
    U.runAs(m.ctx, () => U.emit('job_done', { id: jobs[0].id, ok: true }))
    const d = r.added[r.added.length - 1]; assert.strictEqual(d.kind, 'deliver'); assert.strictEqual(d.args.to, 'Claude')
  })
  await T('na żądanie: bezpiecznik – przy dużych zacięciach nie woła nowych', async () => {
    // stałe zacięcia przez całe okno pomiaru (10 s): pętla zajęta po 100 ms co chwilę
    const seen = []; team.noteLag = (ms) => seen.push(ms) // prawdziwy pomiar aplikacji
    const hog = setInterval(() => { const t = Date.now(); while (Date.now() - t < 100) {} }, 110)
    await sleep(10500); clearInterval(hog)
    team.noteLag = () => {}; assert(Math.max(...seen) >= 80, 'zmierzone zacięcie: ' + seen); noteLag(Math.max(...seen))
    assert(team.load() < 80, '3.7: jedno zacięcie (np. przy wchodzeniu botów) jeszcze nie blokuje pomocników')
    noteLag(100) // drugi pomiar z rzędu też wysoki
    assert(team.load() >= 80, 'obciążenie: ' + team.load())
    const started = (n) => R(n).calls.filter(c => c[0] === 'start').length
    const s6 = started('Pom6')
    mainJobs.set(70, { id: 70, args: { count: 160 }, label: 'zbieram drewno (160)' })
    U.emit('job_added', { id: 70, kind: 'collect', by: 'bot-local', for: 'Piotrek', args: { count: 160 } })
    await sleep(2000)
    assert.strictEqual(started('Pom6'), s6, 'nikt nowy nie wszedł')
    noteLag(0)
  })
  await T('zdobądź N surowca: podział jak drewno (rudy dla pomocników)', async () => {
    for (const m of team.members.values()) { m.raw.open.clear(); m.pending = [] } // pomocnicy w grze są wolni
    const before = [...team.members.values()].reduce((n, m) => n + m.raw.added.filter(j => j.kind === 'gather').length, 0)
    mainJobs.set(80, { id: 80, args: { item: 'raw_iron', count: 32 }, label: 'zdobywam żelazo (32)' })
    U.emit('job_added', { id: 80, kind: 'gather', by: 'bot-local', for: 'Piotrek', args: { item: 'raw_iron', count: 32, what: 'żelazo' } })
    await sleep(100)
    const parts = [...team.members.values()].flatMap(m => m.raw.added.filter(j => j.kind === 'gather'))
    assert(parts.length > before, 'pomocnik dostał część')
    assert(parts.every(j => j.args.item === 'raw_iron'))
  })
  await T('3.6.1 podział: farma → nasiona dla głównego, kopalnia → węgiel, fundament gotowy → druga połowa domu', async () => {
    for (const m of team.members.values()) { m.raw.open.clear(); m.pending = [] }
    const n0 = (k) => [...team.members.values()].flatMap(m => m.raw.added.filter(j => j.kind === k))
    U.emit('job_added', { id: 90, kind: 'farm', by: 'bot-local', for: 'Piotrek', args: {} })
    await sleep(50)
    const seeds = n0('gather').find(j => j.args.item === 'wheat_seeds'); assert(seeds && seeds.meta.by === 'bot-local', 'nasiona')
    for (const m of team.members.values()) { m.raw.open.clear(); m.pending = [] }
    U.emit('job_added', { id: 91, kind: 'stairs', by: 'bot-local', for: 'Piotrek', args: { depth: 12 } })
    await sleep(50)
    assert(n0('gather').some(j => j.args.item === 'coal'), 'węgiel')
    for (const m of team.members.values()) { m.raw.open.clear(); m.pending = [] }
    U.emit('build_ready', { id: 7, plan: 'dom', wood: 'oak', left: 60, for: 'Piotrek' })
    await sleep(50)
    const part = n0('build').find(j => j.args.part && j.args.id === 7); assert(part, 'pomocnik stawia drugą połowę')
    assert.strictEqual(part.args.id, 7); assert.strictEqual(part.args.wood, 'oak')
    const b1 = n0('build').length
    U.emit('build_ready', { id: 8, plan: 'dom', wood: 'oak', left: 10, for: 'Piotrek' }); await sleep(50)
    assert.strictEqual(n0('build').length, b1, 'mały dom (10 bloków) – bez pomocnika')
  })
  await T('3.6.2 AI woła pomocnika: wyłączone w ustawieniach → odmowa; włączone → jeden pomocnik dostaje polecenie', async () => {
    const TH = require('../../thinker')
    const me = { c: { ownerName: () => 'Piotrek' }, U }
    assert.strictEqual(TH.Thinker.prototype.helper.call(me, { text: 'zbierz 32 drewna' }).ok, false, 'domyślnie wyłączone')
    settings.team.aiCall = true
    try {
      for (const m of team.members.values()) { m.raw.open.clear(); m.pending = []; m.owed = 0 }
      const r = TH.Thinker.prototype.helper.call(me, { text: 'zbierz 32 drewna' })
      assert(r.ok && r.bot, JSON.stringify(r))
      const got = () => [...team.members.values()].filter(m => m.raw.calls.some(c => c[0] === 'cmd' && c[1] === 'zbierz 32 drewna'))
      for (let i = 0; i < 40 && !got().length; i++) await sleep(100)
      assert.deepStrictEqual(got().map(m => m.nick), [r.bot])
      assert.strictEqual(TH.Thinker.prototype.helper.call(me, { text: 'stop' }).ok, false, 'stop to nie zadanie')
      assert.strictEqual(TH.Thinker.prototype.helper.call(me, { text: '' }).ok, false)
    } finally { settings.team.aiCall = false }
  })
  team.dispose()

  // ---------- 3.6.1: miejsca budowy i zagrożenia (wspólne także między wątkami roju) ----------
  await T('3.6.1 miejsce budowy: zarezerwowane przez innego bota jest zajęte (z odstępem), własne nie', () => {
    K.claimSite(100, 100, 108, 106, 'Pom1')
    assert.strictEqual(K.siteTaken(110, 100, 118, 106, 'Pom2'), true, 'odstęp 4 bloki')
    assert.strictEqual(K.siteTaken(114, 100, 120, 106, 'Pom2'), false)
    assert.strictEqual(K.siteTaken(100, 100, 108, 106, 'Pom1'), false, 'swoje miejsce')
    assert.strictEqual(K.sites('Pom2').length, 1)
    // wątek roju dostaje to samo jako wiadomość
    const sent = []; K.link((m) => sent.push(m)); K.claimSite(200, 200, 206, 206, 'Pom3'); K.link(null)
    assert(sent.some(m => m.op === 'claim' && /^miejsce:/.test(m.key)))
  })
  await T('3.6.1 zagrożenia: lawa zaznaczona przez jednego bota jest widoczna dla wszystkich w pobliżu', () => {
    K.danger(new Vec3(10.4, 30, -5.2), 'lawa', 'Pom1')
    const d = K.dangers(new Vec3(0, 32, 0), 32)
    assert(d.some(x => x.kind === 'lawa' && x.x === 10 && x.z === -6), JSON.stringify(d))
    assert.strictEqual(K.dangers(new Vec3(500, 32, 500), 32).filter(x => x.kind === 'lawa').length, 0)
  })

  // ---------- jedno AI dla wielu botów ----------
  const { Thinker } = require('../../thinker')
  const mkC = (nick, log) => ({ dead: false, bot: { username: nick, entity: { position: new Vec3(0, 64, 0) }, health: 20 }, brain: { brief: () => ({ doing: null }) }, ownerName: () => 'Piotrek',
    chat: { say: (t) => log.push([nick, t]) }, commands: { handle: (t) => { log.push([nick, 'cmd', t, U.botId()]); return { handled: /zbierz/.test(t), reply: 'ok' } } } })
  await T('jedno AI: myśli o jednej sprawie naraz dla całej drużyny, pytanie gracza przed sprawami w tle', async () => {
    const log = []; const order = []; let now = 0; let max = 0
    const cfg = () => ({ ai: { provider: 'openai', enabled: true } })
    const ctxA = U.newContext('A1'); const ctxB = U.newContext('B1')
    const a = U.runAs(ctxA, () => new Thinker(mkC('A1', log), U, cfg))
    const b = U.runAs(ctxB, () => new Thinker(mkC('B1', log), U, cfg))
    for (const th of [a, b]) th.handle = async (item) => { now++; max = Math.max(max, now); order.push(th.c.bot.username + ':' + item.kind + ':' + U.botId()); await sleep(60); now-- }
    U.runAs(ctxA, () => a.push({ kind: 'todo', ev: {} }))
    U.runAs(ctxB, () => b.push({ kind: 'todo', ev: {} }))
    U.runAs(ctxB, () => b.push({ kind: 'chat', ev: {}, player: 'Piotrek' }))
    await sleep(400)
    assert.strictEqual(max, 1, 'naraz najwyżej jedna sprawa')
    assert.strictEqual(order.length, 3, order.join(','))
    assert(order.indexOf('B1:chat:B1') < order.indexOf('B1:todo:B1'), 'rozmowa przed sprawą w tle: ' + order.join(','))
    assert(order.every(x => x.split(':')[0] === x.split(':')[2]), 'każda sprawa w kontekście swojego bota: ' + order.join(','))
    // polecenie dla innego bota z drużyny idzie do jego ciała, w jego kontekście
    const r = U.runAs(ctxA, () => a.tell({ bot: 'b1', text: 'zbierz 16 drewna' }))
    assert(r.ok, JSON.stringify(r)); assert(log.some(x => x[0] === 'B1' && x[1] === 'cmd' && x[3] === 'B1'))
    assert(!a.tell({ bot: 'Nikt', text: 'chodź' }).ok)
    a.stop(); b.stop()
  })
  await T('3.6.1 rój: jedna blokada AI dla wszystkich wątków; rozmowa gracza daje znak; polecenie do bota w innym wątku', async () => {
    const TH = require('../../thinker'); const sab = new SharedArrayBuffer(12); TH.setShared(sab); const L = new Int32Array(sab)
    const log = []; const done = []
    const ctx = U.newContext('C1'); const th = U.runAs(ctx, () => new Thinker(mkC('C1', log), U, () => ({ ai: { provider: 'openai', enabled: true } })))
    th.handle = async (item) => { done.push(item.kind) }
    try {
      Atomics.store(L, 0, 999); Atomics.store(L, 2, Math.floor(Date.now() / 1000)) // myśli bot z innego wątku
      U.runAs(ctx, () => th.push({ kind: 'chat', ev: {}, player: 'Piotrek' }))
      await sleep(300)
      assert.deepStrictEqual(done, [], 'czeka na swoją kolej'); assert.strictEqual(Atomics.load(L, 1), 1, 'znak: gracz czeka')
      Atomics.store(L, 0, 0) // tamten skończył
      await sleep(700)
      assert.deepStrictEqual(done, ['chat']); assert.strictEqual(Atomics.load(L, 0), 0, 'blokada zwolniona')
      const sent = []; TH.team.remoteTell = (n, t) => { sent.push([n, t]); return true }
      const r = U.runAs(ctx, () => th.tell({ bot: 'Roj_3', text: 'zbierz 16 drewna' }))
      assert(r.ok, JSON.stringify(r)); assert.deepStrictEqual(sent, [['Roj_3', 'zbierz 16 drewna']])
    } finally { TH.team.remoteTell = null; TH.setShared(null); th.stop() }
  })
  await T('ustawienia bota: AI wspólne albo brak, „osobno” własne skrzynie i chodzenie swobodne', () => {
    const base = { bot: { username: 'Claude', owner: 'Piotrek' }, server: { viewDistance: 12 }, ai: { provider: 'openai' }, behavior: {}, app: {}, team: {} }
    assert.strictEqual(cfgFor(base, { username: 'Pom1', mode: 'razem' }).ai.enabled, false, 'pomocnik domyślnie bez AI')
    assert.notStrictEqual(cfgFor(base, { username: 'Sam1', mode: 'osobno' }).ai.enabled, false, 'samodzielny domyślnie ze wspólnym AI')
    assert.strictEqual(cfgFor(base, { username: 'Sam1', mode: 'osobno', ai: 'brak' }).ai.enabled, false)
    assert.notStrictEqual(cfgFor(base, { username: 'Pom1', mode: 'razem', ai: 'wspolne' }).ai.enabled, false)
    const o = cfgFor(base, { username: 'Sam1', mode: 'osobno', roam: 'swobodnie' })
    assert.strictEqual(o.bot.teamMode, 'osobno'); assert.strictEqual(o.behavior.roamFree, true)
    assert.strictEqual(cfgFor(base, { username: 'Pom1', mode: 'razem', roam: 'swobodnie' }).behavior.roamFree, false)
    assert.strictEqual(base.bot.teamMode, undefined, 'ustawienia głównego bez zmian')
  })
  await T('rezerwacja: drugi bot z drużyny nie kopie tej samej rudy', () => {
    K.claim('5,20,5', 'Pom1', 60000)
    assert.strictEqual(K.claimedByOther('5,20,5', 'Pom2'), true)
    assert.strictEqual(K.claimedByOther('5,20,5', 'Pom1'), false)
  })
  console.log(ok + ' testów OK')
})()
