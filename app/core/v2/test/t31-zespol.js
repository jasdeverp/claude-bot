'use strict'
// 3.7: wspólny magazyn, ratowanie rzeczy, strażnik, wspólny cel, role, panel drużyny (na udawanych botach).
const assert = require('assert')
const EventEmitter = require('events')
const os = require('os'); const path = require('path'); const fs = require('fs')
const U = require('../lib/util'); const K = require('../lib/kumple'); const Z = require('../lib/zespol')
const { makeBot, Vec3 } = require('./fake')
const { cleanupOrder } = require('../lib/jobs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zespol-'))
U.init(path.join(tmp, 'most'), { memory: path.join(tmp, 'pam') }); U.setOwner('Piotrek')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')) } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
// mały świat rzeczy: ekwipunek bota i skrzynie
function kit (opt = {}) {
  const bot = makeBot(); const docs = {}; const inv = opt.inv || {}; const boxes = opt.boxes || {}; const places = { chests: {} }; const log = []
  const store = { get: (n, d) => docs[n] || (docs[n] = d()), mark () {} }
  for (const k of Object.keys(boxes)) { const [x, y, z] = k.split(',').map(Number); bot.setBlock(new Vec3(x, y, z), 'chest'); places.chests[k] = { items: Object.assign({}, boxes[k]) } }
  const matcher = (q) => q === 'LOG' ? (n) => /_log$/.test(n) : (n) => n === q
  const count = (q) => Object.entries(inv).filter(([n]) => matcher(q)(n)).reduce((a, [, k]) => a + k, 0)
  const add = (n, k) => { inv[n] = (inv[n] || 0) + k; if (inv[n] <= 0) delete inv[n] }
  const act = {
    matcher, count, carriedInventory: () => Object.assign({}, inv),
    take: async (sig, a) => { const b = boxes[a.pos.join(',')]; let got = 0; if (b) for (const n of Object.keys(b)) if (matcher(a.item)(n)) { const k = Math.min(b[n], a.count - got); b[n] -= k; if (!b[n]) delete b[n]; add(n, k); got += k } places.chests[a.pos.join(',')] = { items: Object.assign({}, b) }; return got ? { ok: true, got } : { ok: false, why: 'nie ma tam' } },
    put: async (sig, a) => { const b = boxes[a.pos.join(',')]; if (!b) return { ok: false, why: 'brak skrzyni' }; let put = 0; for (const n of Object.keys(inv)) if (matcher(a.item)(n)) { const room = (opt.room || 9999) - Object.values(b).reduce((x, y) => x + y, 0); const k = Math.min(room, inv[n]); if (k <= 0) continue; b[n] = (b[n] || 0) + k; add(n, -k); put += k } places.chests[a.pos.join(',')] = { items: Object.assign({}, b) }; return put ? { ok: true, put } : { ok: false, why: 'pełna' } },
    craft: async (sig, a) => { const cost = { iron_helmet: 5, iron_chestplate: 8, iron_leggings: 7, iron_boots: 4 }[a.item]; if (count('iron_ingot') < cost) return { ok: false, why: 'mało' }; add('iron_ingot', -cost); add(a.item, 1); log.push('craft ' + a.item); return { ok: true } },
    smelt: async (sig, a) => { const n = Math.min(a.count, count('raw_iron')); add('raw_iron', -n); add('iron_ingot', n); log.push('smelt ' + n); return { ok: true, got: n } },
    obtain: async (sig, a) => { const n = a.count - count(a.item); add(a.item, n); log.push('obtain ' + a.item + ' ' + n); return { ok: true } },
    goto: async () => ({ ok: true }), drop: async (sig, a) => { const n = Math.min(count(a.item), a.count || 99); add(a.item, -n); log.push('drop ' + a.item + ' ' + n); return { ok: n > 0, dropped: n } }
  }
  const ctx = { bot, act, store, world: { dim: () => 'overworld', places: () => places }, brain: { step () {}, has: () => false, add: (kind, args) => log.push('add ' + kind + ' ' + JSON.stringify(args)) }, move: { goto: async () => ({ ok: true }), follow: async () => {} }, ownerPos: () => ({ pos: new Vec3(0, 64, 0) }), ownerEntity: () => ({ position: new Vec3(0, 64, 0) }) }
  ctx.magazyn = Z.createStorage(ctx)
  return { bot, ctx, inv, boxes, log, act }
}
;(async () => {
  await T('magazyn: dodanie skrzyni, stan, branie najbliżej i odkładanie, pełny magazyn mówi dlaczego', async () => {
    const { ctx, inv, boxes } = kit({ inv: { oak_log: 20 }, boxes: { '3,64,0': { coal: 5 }, '9,64,0': { coal: 10 } }, room: 20 })
    assert.strictEqual((await ctx.magazyn.store(U.signal(), 'LOG')).ok, false, 'bez magazynu nie odkłada')
    ctx.magazyn.add([3, 64, 0]); ctx.magazyn.add([9, 64, 0])
    assert.strictEqual(ctx.magazyn.count('coal'), 15)
    assert.strictEqual(await ctx.magazyn.fetch(U.signal(), 'coal', 8), 8); assert.strictEqual(inv.coal, 8); assert.strictEqual(boxes['9,64,0'].coal, 7, 'najpierw bliższa skrzynia')
    const r = await ctx.magazyn.store(U.signal(), 'LOG'); assert(r.ok); assert.strictEqual(r.put, 20)
    inv.oak_log = 40; const r2 = await ctx.magazyn.store(U.signal(), 'LOG'); assert(!r2.ok && r2.put > 0 && /pełny/.test(r2.why), JSON.stringify(r2))
  })
  await T('„daj mi 4 deski”: rozpoznaje rzecz i liczbę, bierze gatunek z magazynu, oddaje graczowi', async () => {
    const { ctx, bot, log } = kit({ boxes: { '3,64,0': { dark_oak_log: 5 } } }); ctx.magazyn.add([3, 64, 0]); const R = []
    ctx.act.findItem = () => null; Z.commands((re, fn) => R.push([re, fn]), ctx, (x) => x || {})
    const say = (t) => { for (const [re, fn] of R) { const m = re.exec(t); if (m) return fn(m, t) } return null }
    assert.strictEqual(say('daj mi 4 deski'), 'Przyniosę deski (4).'); assert.strictEqual(say('przynieś mi 10 pochodni'), 'Przyniosę pochodnie (10).'); assert.strictEqual(say('daj mi stół'), 'Przyniosę stół (1).')
    assert.strictEqual(say('daj mi spokój'), null); assert.strictEqual(say('daj mi znać jak skończysz'), null)
    const given = []; ctx.JOBS = { deliver: { run: async (c, j) => { given.push(j.args); return { ok: true } } } }
    const r = await Z.JOBS.give.run(ctx, { args: { item: 'PLANKS', count: 4, what: 'deski' }, cp: {} }, U.signal()); assert(r.ok, r.why)
    assert(log.includes('obtain dark_oak_planks 4'), log.join(' | ')); assert.deepStrictEqual(given, [{ item: 'dark_oak_planks', count: 4, what: 'deski' }]); assert(bot)
  })
  await T('podniosłem rzeczy rzucone dla innego → oddaję mu; swoich, nieproszonych i tego, o co sam proszę – nie', async () => {
    const { ctx, bot, log } = kit(); bot.username = 'Bud3'; K.wants.clear(); K.claims.clear()
    assert.strictEqual(Z.notMine(ctx, { name: 'oak_planks', count: 41 }), false); K.want('Bud1', 'Glowny', { oak_planks: 41 })
    assert.strictEqual(Z.notMine(ctx, { name: 'dirt', count: 1 }), false)
    assert.strictEqual(Z.notMine(ctx, { name: 'oak_planks', count: 30 }), true); assert.strictEqual(Z.notMine(ctx, { name: 'oak_planks', count: 11 }), true)
    assert(K.claimedByOther('zwrot:bud1', 'Bud1'), 'adresat czeka na zwrot'); await sleep(1300)
    assert.deepStrictEqual(log, ['add deliver {"item":"oak_planks","count":41,"to":"Bud1","what":"rzeczy"}'])
    bot.username = 'Glowny'; assert.strictEqual(Z.notMine(ctx, { name: 'oak_planks', count: 5 }), false, 'główny – to jego rzeczy')
    bot.username = 'Bud1'; assert.strictEqual(Z.notMine(ctx, { name: 'oak_planks', count: 5 }), false, 'adresat'); K.wants.clear(); K.claims.clear()
  })
  await T('bezczynny bot obok oddającego odsuwa się; zajęty, odbierający i daleki – nie', () => {
    const { ctx, bot, log } = kit(); bot.username = 'Bud3'; bot.entity.position = new Vec3(2.5, 64, 0.5); bot.players = { Glowny: { entity: { position: new Vec3(0.5, 64, 0.5) } } }
    let busy = null; ctx.brain.top = () => busy; K.wants.clear()
    assert.strictEqual(Z.aside(ctx), false, 'nikt o nic nie prosi'); K.want('Bud1', 'Glowny', { oak_planks: 60 })
    busy = {}; assert.strictEqual(Z.aside(ctx), false); busy = null; assert.strictEqual(Z.aside(ctx), true); assert(/^add aside/.test(log[0]), log[0])
    bot.entity.position = new Vec3(12.5, 64, 0.5); assert.strictEqual(Z.aside(ctx), false)
    bot.entity.position = new Vec3(2.5, 64, 0.5); bot.username = 'Bud1'; assert.strictEqual(Z.aside(ctx), false); K.wants.clear()
  })
  await T('magazyn: rozebrana skrzynia znika z listy', async () => {
    const { ctx, bot, boxes } = kit({ boxes: { '3,64,0': { coal: 5 } } }); ctx.magazyn.add([3, 64, 0])
    bot.setBlock(new Vec3(3, 64, 0), 'air'); boxes['3,64,0'] = {}
    assert.strictEqual(await ctx.magazyn.fetch(U.signal(), 'coal', 5), 0); assert.strictEqual(ctx.magazyn.list().length, 0)
  })
  await T('polecenia: wspólny magazyn, co w magazynie, pilnuj mnie, zróbcie zbroję', () => {
    const { ctx, log } = kit({ boxes: { '3,64,0': { coal: 5 } } }); const R = []
    Z.commands((re, fn) => R.push([re, fn]), ctx, (x) => x || {})
    ctx.bot.registry.blocksByName.chest || assert.fail('chest')
    const say = (t) => { for (const [re, fn] of R) { const m = re.exec(t); if (m) return fn(m) } return undefined }
    for (const t of ['wspólny magazyn', 'to jest wspólny magazyn', 'tu jest nasz wspolny magazyn!', 'to wspólna skrzynia']) assert(/wspólny magazyn/.test(say(t)), t)
    assert(/5 coal/.test(say('co jest w magazynie?')), say('co jest w magazynie?'))
    say('pilnuj mnie'); say('zróbcie mi żelazną zbroję'); say('zrób nam żelazne narzędzia'); say('odłóż rzeczy do magazynu')
    assert.deepStrictEqual(log, ['add guard {}', 'add teamGoal {"goal":"zbroja"}', 'add teamGoal {"goal":"narzedzia"}', 'add deposit {}'])
    for (const t of ['zrób żelazny kilof', 'tu jest magazyn', 'zbuduj magazyn']) assert.strictEqual(say(t), undefined, t)
    assert(/nie jest już/.test(say('to nie jest magazyn'))); assert.strictEqual(ctx.magazyn.list().length, 0)
  })
  await T('wspólny cel: przetapia dostarczone żelazo, brakujące bierze z magazynu i sam kopie, na końcu oddaje', async () => {
    const { ctx, inv, log } = kit({ inv: { raw_iron: 8 }, boxes: { '3,64,0': { raw_iron: 6 } } }); ctx.magazyn.add([3, 64, 0])
    const job = { args: { goal: 'zbroja', helpers: 0 }, cp: {} }
    const r = await Z.JOBS.teamGoal.run(ctx, job, U.signal()); assert(r.ok, r.why)
    assert.strictEqual(log.filter(l => /^craft/.test(l)).length, 4); assert.strictEqual(log.filter(l => /^obtain raw_iron/.test(l)).reduce((a, l) => a + Number(l.split(' ')[2]), 0), 10)
    assert.strictEqual(log.filter(l => /^drop iron_/.test(l)).length, 4); assert.strictEqual(inv.iron_ingot, undefined)
    assert.strictEqual((await Z.JOBS.teamGoal.run(ctx, { args: { goal: 'x' }, cp: {} }, U.signal())).ok, false)
    assert(Z.JOBS.teamGoal.label({ goal: 'x' }))
  })
  await T('ratowanie: zbiera rzeczy kolegi, oddaje tylko to, co podniósł; właściciel rzeczy widzi, że ktoś je ma', async () => {
    K.reset(); K.setLocal([{ nick: 'Claude', leader: true }, { nick: 'Pom1' }])
    const { ctx, inv, bot, log } = kit({ inv: { bread: 3 } }); const items = { bread: 5, iron_sword: 1 }
    ctx.JOBS = { recover: { run: async (c, job) => { assert.strictEqual(K.lootBy([5, 64, 5], 'Pom1').state, 'idzie'); job.cp.before = c.act.carriedInventory(); inv.bread += 4; inv.iron_sword = 1; return { ok: true } } } }
    bot.players.Pom1 = { entity: { position: new Vec3(1, 64, 1) } }
    const r = await Z.JOBS.rescue.run(ctx, { args: { pos: [5, 64, 5], t: Date.now(), items, to: 'Pom1' }, cp: {} }, U.signal()); assert(r.ok, r.why)
    assert.deepStrictEqual(log, ['drop bread 4', 'drop iron_sword 1']); assert.strictEqual(inv.bread, 3); assert.strictEqual(K.lootBy([5, 64, 5], 'Pom1'), null)
  })
  await T('wspólny cel walki i ranni: widzi je tylko reszta drużyny', () => {
    K.reset(); K.focus(77, 'A'); assert.strictEqual(K.focused('B'), 77); assert.strictEqual(K.focused('A'), null)
    K.focus(88, 'B'); assert.strictEqual(K.focused('C'), 77, 'pierwszy cel zostaje, póki żyje')
    K.setMates([{ nick: 'A', pos: [0, 64, 0], hp: 6, fight: true }, { nick: 'B', pos: [0, 64, 0], hp: 6, fight: false }, { nick: 'C', pos: [0, 64, 0], hp: 18, fight: true }])
    assert.deepStrictEqual(K.hurtMates('D').map(m => m.nick), ['A']); assert.strictEqual(K.hurtMates('A').length, 0)
  })
  await T('rusztowanie: rozbiera kolejno blisko siebie, od góry, a nie po całym domu', () => {
    const list = []; for (const x of [0, 10, 20]) for (let y = 64; y < 68; y++) list.push([x, y, 0])
    const o = cleanupOrder(list.map(p => ({ p })), new Vec3(21, 64, 0)); const xs = o.map(e => e.p[0]); const ys = o.map(e => e.p[1])
    assert.deepStrictEqual([...new Set(xs)], [20, 10, 0]); assert.strictEqual(xs.filter((x, i) => i && x !== xs[i - 1]).length, 2); assert.deepStrictEqual(ys.slice(0, 4), [67, 66, 65, 64])
  })

  // ---------- drużyna ----------
  K.reset(); const { createTeam } = require('../../team')
  class FakeRunner extends EventEmitter {
    constructor (getCfg, nick) {
      super(); this.nick = nick; this.state = 'offline'; const jobs = this.jobs = []; const cmds = this.cmds = []
      this.c = { bot: { health: 20, entity: { position: new Vec3(3, 64, 3) } }, ownerPos: () => ({ pos: new Vec3(0, 64, 0) }), ownerName: () => 'Piotrek', brain: { jobs: () => jobs.filter(j => !j.done), has: (f) => jobs.some(j => !j.done && f(j)), get: (id) => jobs.find(j => j.id === id), add: (kind, args, meta) => { const j = { id: 100 + jobs.length, kind, args, label: kind, by: meta && meta.by, ctx: U.botId() }; jobs.push(j); return j } }, commands: { handle: (t) => { cmds.push([U.botId(), t]) } } }
    }
    start () { this.wanted = true; this.state = 'online'; this.bot = {}; this.beat() }
    beat () { const w = this.c.brain.jobs(); this.emit('status', { state: this.state, pos: this.at || '3 64 3', health: this.hp || 20, doing: 'nic', queue: w.map(j => ({ by: j.by })) }) }
    stop () { this.state = 'offline'; this.bot = null; this.wanted = false; this.emit('status', { state: 'offline' }) }
    _prepare () {} dispose () {} onSuspend () {} onResume () {} say () {}
  }
  const settings = { bot: { username: 'Claude', owner: 'Piotrek' }, server: { host: 'x', port: 1, viewDistance: 12 }, ai: {}, behavior: { idleWork: true }, app: {}, team: { bots: [['Drwal', 'drwal'], ['Gornik', 'gornik'], ['Straz', 'straznik'], ['Zwykly', '']].map(([username, rola]) => ({ username, rola, mode: 'razem' })) } }
  const main = new FakeRunner(null, null); let stock = {}
  main.c.magazyn = { list: () => stock ? [{}] : [], count: (i) => stock[i] || 0 }
  const team = createTeam({ S: () => settings, main, send () {}, makeRunner: (g, n) => new FakeRunner(g, n), mainExtra: 19, stagger: 5, retryMs: 50 })
  team.noteLag = () => {} // zacięcia wolnej maszyny (Mac GitHuba) nie decydują o wyniku
  const R = (n) => team.member(n).raw; const all = () => [...team.members.values()]
  const reset = () => { for (const m of all()) { m.raw.jobs.length = 0; m.gaveT = 0; m.pending = []; m.holdUntil = 0; m.owed = 0; m.jobs.clear(); m.raw.beat() } main.jobs.length = 0 }
  main.start(); for (let i = 0; i < 60 && !all().every(m => m.raw.state === 'online'); i++) await sleep(50)
  reset(); team.tick()
  await T('role: drewno dostaje najpierw drwal, żelazo górnik, strażnik nie bierze części prac', () => {
    U.emit('job_added', { id: 1, kind: 'collect', by: 'bot-local', for: 'Piotrek', args: { count: 16 } }); assert.deepStrictEqual(all().filter(m => m.raw.jobs.length).map(m => m.nick), ['Drwal']); reset()
    U.emit('job_added', { id: 2, kind: 'gather', by: 'bot-local', for: 'Piotrek', args: { item: 'raw_iron', count: 16 } }); assert.deepStrictEqual(all().filter(m => m.raw.jobs.length).map(m => m.nick), ['Gornik']); reset()
    U.emit('job_added', { id: 3, kind: 'collect', by: 'bot-local', for: 'Piotrek', args: { count: 64 } }); assert.strictEqual(R('Straz').jobs.length, 0); assert.strictEqual(all().filter(m => m.raw.jobs.length).length, 3); reset()
  })
  await T('role bez pracy: strażnik pilnuje, drwal i górnik uzupełniają magazyn do limitu, „stój” to wstrzymuje', () => {
    stock = { LOG: 200 }; team.roleTick()
    assert.strictEqual(R('Straz').jobs[0].kind, 'guard'); assert.strictEqual(R('Drwal').jobs.length, 0, 'drewna dość'); assert.strictEqual(R('Gornik').jobs[0].args.item, 'coal'); assert.strictEqual(R('Gornik').jobs[0].args.noStore, true); assert.strictEqual(R('Zwykly').jobs.length, 0)
    assert.deepStrictEqual([...team.member('Gornik').jobs.values()][0].deliver.store, true); reset()
    stock = {}; assert(team.command('Drwal', 'stój').ok); team.roleTick(); assert.strictEqual(R('Drwal').jobs.length, 0); team.command('Drwal', 'rób swoje'); team.roleTick(); assert.strictEqual(R('Drwal').jobs[0].kind, 'collect'); reset()
    stock = null; for (const m of all()) m.roleT = {}; team.roleTick(); assert.strictEqual(R('Drwal').jobs.length, 0, 'bez magazynu nie ma gdzie odkładać'); reset()
  })
  await T('wspólny cel: trzech po żelazo i węgiel, wszystko do głównego; główny wie, kto jeszcze kopie', () => {
    main.jobs.push({ id: 9, kind: 'teamGoal', args: { goal: 'zbroja' }, by: 'bot-local' })
    U.emit('job_added', { id: 9, kind: 'teamGoal', by: 'bot-local', for: 'Piotrek', args: { goal: 'zbroja' } })
    const parts = all().flatMap(m => m.raw.jobs); const iron = parts.filter(j => j.args.item === 'raw_iron')
    assert.deepStrictEqual(parts.map(j => j.args.item).sort(), ['coal', 'raw_iron', 'raw_iron', 'raw_iron'], 'każdy kopie żelazo, jeden najpierw przynosi węgiel')
    assert.deepStrictEqual(iron.map(j => j.args.count), [8, 8, 8], 'po równo'); assert.strictEqual(parts.findIndex(j => j.args.item === 'coal') < parts.length - 1, true)
    assert([...team.member('Gornik').jobs.values()][0].deliver.to === 'Claude'); assert.strictEqual(main.jobs[0].args.helpers, 3)
    for (const j of R('Zwykly').jobs) j.done = true; team.member('Zwykly').gaveT = 0; team.tick(); assert.strictEqual(main.jobs[0].args.helpers, 2); reset(); team.tick()
  })
  await T('deski dla pomocnika: tyle samo przy prośbie i przy liczeniu braków (bez stołu i patyków, gdy nie ma schodów)', () => {
    const { helperPlanks, nextToClear } = require('../lib/build')
    { // czyszczenie działki: z miejsca wszystko w zasięgu od góry, blok pod nogami na końcu, potem najbliższy – nie warstwami przez całą działkę
      const { Vec3 } = require('vec3'); const v = (x, y, z) => new Vec3(x, y, z); const me = v(0.5, 64, 0.5); const all = () => true
      assert.strictEqual(nextToClear([v(9, 70, 0), v(0, 63, 0), v(2, 64, 0), v(1, 66, 0)], me, all), 3); assert.strictEqual(nextToClear([v(9, 70, 0), v(0, 63, 0)], me, all), 1); assert.strictEqual(nextToClear([v(0, 63, 0), v(2, 64, 0)], me, all), 1)
      assert.strictEqual(nextToClear([v(9, 70, 0), v(6, 64, 0)], me, all), 1); assert.strictEqual(nextToClear([v(1, 66, 0), v(2, 64, 0)], me, (p) => p.y < 66), 1); assert.strictEqual(nextToClear([v(0, 63, 0)], me, all), 0)
    }
    assert.strictEqual(helperPlanks({ PLANKS: 45 }), 45); assert.strictEqual(helperPlanks({ PLANKS: 46, STAIR: 18 }), 46 + 30 + 4); assert.strictEqual(helperPlanks({ PLANKS: 37, STAIR: 17, SLAB: 1 }, true), 37 + 30 + 3)
  })
  await T('budowa: główny ma cały materiał → nikt nie idzie do lasu; ma za mało → pomocnicy zbierają drewno domu', () => {
    let have = { oak_planks: 256, oak_log: 64 }; main.c.act = Object.assign({}, main.c.act, { count: (n) => have[n] || 0 })
    const ask = (id) => { main.jobs.push({ id, kind: 'build', args: { plan: 'duzy', wood: 'oak' }, by: 'bot-local' }); U.emit('job_added', { id, kind: 'build', by: 'bot-local', for: 'Piotrek', args: { plan: 'duzy', wood: 'oak' } }); const n = all().flatMap(m => m.raw.jobs).filter(j => j.kind === 'collect'); reset(); return n }
    assert.strictEqual(ask(21).length, 0); have = { oak_planks: 20 }; const j = ask(22); assert(j.length > 0 && j.every(x => x.args.species === 'oak'), JSON.stringify(j))
  })
  await T('śmierć bota: po rzeczy idzie najbliższy zdrowy; drobiazgi, lawa i daleko – nikt', () => {
    R('Zwykly').at = '20 64 20'; R('Gornik').at = '25 64 20'; R('Gornik').hp = 5; R('Straz').at = '60 64 20'; reset(); team.tick()
    const ev = (x) => Object.assign({ pos: [26, 64, 20], t: Date.now(), items: { iron_sword: 1 }, reason: '' }, x)
    assert.strictEqual(team.rescue('Drwal', ev()), 'Zwykly'); assert.strictEqual(R('Zwykly').jobs[0].kind, 'rescue'); assert.strictEqual(R('Zwykly').jobs[0].args.to, 'Drwal'); assert.strictEqual(K.lootBy([26, 64, 20], 'Drwal').state, 'idzie'); reset()
    assert.strictEqual(team.rescue('Drwal', ev({ items: { dirt: 60 } })), null); assert.strictEqual(team.rescue('Drwal', ev({ reason: 'lava' })), null); assert.strictEqual(team.rescue('Drwal', ev({ pos: [500, 64, 0] })), null)
    // główny bez polecenia też może pomóc – i robi to we własnym kontekście
    for (const m of all()) m.raw.at = '300 64 0'; reset(); team.tick(); U.runAs(team.member('Drwal').ctx, () => assert.strictEqual(team.rescue('Drwal', ev({ pos: [5, 64, 5] })), 'Claude')); assert.strictEqual(main.jobs[0].ctx, null); reset()
    U.runAs(team.member('Drwal').ctx, () => { assert(team.command('Claude', 'chodź').ok) }); assert.deepStrictEqual(main.cmds.at(-1), [null, 'chodź'])
    assert.strictEqual(team.command('Nikt', 'chodź').ok, false)
  })
  await T('3.8: oddawanie – rzecz, która wróciła do bota, idzie jeszcze raz; „Oddałem” tylko, gdy ktoś ją wziął', async () => {
    const { EventEmitter } = require('events'); const { JOBS } = require('../lib/jobs'); const { Vec3 } = require('vec3')
    const give = async (backs) => { // backs: ile pierwszych rzutów wraca do bota
      const bot = Object.assign(new EventEmitter(), { username: 'Gor1', entity: { id: 1, position: new Vec3(0, 64, 0) }, entities: {}, players: { Glowny: { entity: { id: 2, position: new Vec3(1, 64, 0) } } } })
      let id = 10; const drops = []
      const act = { goto: async () => ({ ok: true }), drop: async (sig, a) => {
        const it = { id: id++, getDroppedItem: () => ({ count: 14 }) }; drops.push(a.count); bot.entities[it.id] = it
        const who = drops.length <= backs ? bot.entity : bot.players.Glowny.entity
        setTimeout(() => { bot.emit('playerCollect', who, it); delete bot.entities[it.id] }, 20)
        return { ok: true, dropped: 14, ids: [it.id] }
      } }
      const r = await JOBS.deliver.run({ bot, act, ownerPos: () => null }, { args: { item: 'raw_iron', count: 14, to: 'Glowny', what: 'żelazo' }, cp: {} }, { aborted: false })
      assert.strictEqual(bot.listenerCount('playerCollect'), 0); return { r, drops }
    }
    const a = await give(0); assert(a.r.ok && a.drops.length === 1); assert.strictEqual(a.r.say, 'Oddałem Glowny: żelazo (14).')
    const b = await give(1); assert(b.r.ok, JSON.stringify(b.r)); assert.deepStrictEqual(b.drops, [14, 14]); assert.strictEqual(b.r.say, 'Oddałem Glowny: żelazo (14).')
    const n = await give(9); assert.strictEqual(n.r.ok, false); assert.strictEqual(n.drops.length, 3); assert.match(n.r.why, /nie udało mi się oddać/)
  })
  team.dispose()
  console.log(`${ok} testów OK`); setTimeout(() => process.exit(), 100)
})()
