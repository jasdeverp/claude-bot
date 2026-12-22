'use strict'
// 3.7: lekka fizyka (fizyka.js) – te same bloki i ten sam wynik „czy dojdę prosto” co w bibliotece, tylko taniej
const assert = require('assert')
const patches = require('../lib/patches')
const { Vec3 } = require('vec3')
const registry = require('prismarine-registry')('1.21.4')
const World = require('prismarine-world')(registry); const Chunk = require('prismarine-chunk')(registry)
const F = require('../lib/fizyka')
const PF = require('mineflayer-pathfinder/lib/physics')
const { Physics } = require('prismarine-physics')
let ok = 0
const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }

const world = new World(() => { const c = new Chunk({ minY: -64, worldHeight: 384 }); c.initialize?.(() => null); return c }).sync
for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) world.setColumn(x, z, new Chunk({ minY: -64, worldHeight: 384 }))
const id = (n) => registry.blocksByName[n].defaultState
const set = (x, y, z, n) => world.setBlockStateId(new Vec3(x, y, z), id(n))
for (let x = -15; x <= 25; x++) for (let z = -15; z <= 25; z++) set(x, 63, z, 'stone')
for (let z = -15; z <= 25; z++) for (let y = 64; y <= 66; y++) set(10, y, z, 'stone') // ściana
set(3, 64, 0, 'oak_slab'); set(-5, 64, 0, 'water'); set(-6, 64, 0, 'water'); set(-3, 63, 2, 'soul_sand'); set(2, 64, 5, 'oak_fence')
let full = 0
const bot = { registry, version: '1.21.4', world, on () {}, supportFeature: registry.supportFeature.bind(registry), majorVersion: '1.21', blockAt: (p) => { full++; return world.getBlock(p) }, controlState: { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false }, jumpTicks: 0, jumpQueued: false, fireworkRocketDuration: 0, inventory: { slots: [] }, getEquipmentDestSlot: () => 5,
  entity: { position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, isInWater: false, isInLava: false, isInWeb: false, isCollidedHorizontally: false, isCollidedVertically: true, elytraFlying: false, yaw: 0, pitch: 0, effects: {}, attributes: {} } }
bot.physics = Physics(registry, world)
const ph = new PF(bot)
// oryginał z biblioteki: pełne bloki i zawsze do 200 ticków
const orig = (target, sprint) => { const w = ph.world; ph.world = { getBlock: (p) => world.getBlock(p) }; try { const r = ph.getReached([target]); return r(ph.simulateUntil(r, ph.getController(target, false, sprint), 200)) } finally { ph.world = w } }
const now = (target, sprint) => { const r = ph.getReached([target]); return r(F.straight(ph, target, sprint, r)) }

T('łaty weszły: fizyka gracza i pathfinder', () => {
  require('mineflayer'); require('mineflayer-pathfinder')
  for (const f of ['mineflayer-pathfinder/lib/physics.js', 'mineflayer/lib/plugins/physics.js', 'mineflayer-pathfinder/index.js']) assert(patches.applied.has(f), f)
  assert(/__cmFizyka\.straight/.test(PF.prototype.canStraightLine.toString()), 'canStraightLine bez łaty')
  for (const r of patches.RULES) { const f = require('path').join(__dirname, '../../../../node_modules', r.end); const o = r.fn(require('fs').readFileSync(f, 'utf8')); assert(!/[({ ]require\("\//.test(o.replace(/^var __cm.*$/gm, '')), r.end + ': require() w środku funkcji (wolne)') }
  const src = require('fs').readFileSync(require.resolve('mineflayer/lib/plugins/physics.js'), 'utf8'); const out = patches.RULES.find(r => r.end === 'mineflayer/lib/plugins/physics.js').fn(src)
  assert(out.includes('.block(bot, pos)') && out.includes('bot._catchup = catchupTicks > 0'))
  const pf = patches.RULES.find(r => r.end === 'mineflayer-pathfinder/index.js').fn(require('fs').readFileSync(require.resolve('mineflayer-pathfinder'), 'utf8')); assert(pf.includes('astartTimedout && !bot._catchup'))
})
T('lekki blok = pełny blok (rodzaj, kształt, właściwości, miejsce); brak chunka = null; poza światem = powietrze', () => {
  for (let x = -8; x <= 11; x++) for (let y = 62; y <= 66; y++) for (const z of [0, 2, 5]) {
    const p = new Vec3(x + 0.3, y + 0.2, z + 0.7); const a = world.getBlock(p); const b = F.block(bot, p)
    for (const k of ['type', 'name', 'stateId', 'metadata', 'boundingBox', 'isWaterlogged']) assert.strictEqual(b[k], a[k], k + ' ' + p)
    assert.deepStrictEqual(b.shapes, a.shapes); assert.deepStrictEqual(b.getProperties(), a.getProperties()); assert(b.position.equals(a.position))
  }
  assert.strictEqual(F.block(bot, new Vec3(500, 64, 500)), null)
  assert.strictEqual(F.block(bot, new Vec3(0, 900, 0)).name, 'air')
})
T('zmiana bloku i nowy chunk widać od razu', () => {
  const p = new Vec3(1, 70, 1); assert.strictEqual(F.block(bot, p).name, 'air'); set(1, 70, 1, 'dirt'); assert.strictEqual(F.block(bot, p).name, 'dirt'); set(1, 70, 1, 'air')
})
T('zmiana bloku: zdarzenie ma stary i nowy blok z miejscem, bez budowania pełnych bloków', () => {
  assert(patches.applied.has('prismarine-world/src/worldsync.js'))
  const got = []; const on = (a, b) => got.push([a.name, b.name, a.stateId, b.stateId, String(b.position), String(a.position)]); world.on('blockUpdate', on)
  set(4, 71, 4, 'oak_log'); set(5, 71, 4, 'oak_log'); set(4, 71, 4, 'air'); set(5, 71, 4, 'air'); world.removeListener('blockUpdate', on)
  assert.deepStrictEqual(got.map(g => g.slice(0, 2)), [['air', 'oak_log'], ['air', 'oak_log'], ['oak_log', 'air'], ['oak_log', 'air']])
  assert.strictEqual(got[0][4], '(4, 71, 4)'); assert.strictEqual(got[1][4], '(5, 71, 4)'); assert.strictEqual(got[0][5], '(4, 71, 4)'); assert.strictEqual(got[0][3], id('oak_log'))
})
T('wspólny teren: każdy bot dowiaduje się o zmianie dokładnie raz, kto pierwszy – bez znaczenia; powtórka i odrzucony blok to nie zmiana', () => {
  const TW = require('../lib/teren-wspolny'); const TEREN = require('../lib/teren')
  for (const shared of [false, true]) { // dziennik w jednym wątku i w pamięci dzielonej
    TEREN.wspolny = shared ? TW.open(TW.create({ cols: 8, slots: 16 }), 0) : null
    const col = new Chunk({ minY: -64, worldHeight: 384 }); const got = []
    const w = ['A', 'B', 'C'].map(n => { const s = new World().sync; s.setColumn(0, 0, col); s.on('blockUpdate', (o, b) => got.push(n + ' ' + o.name + '>' + b.name)); return s })
    const p = new Vec3(1, 70, 1); const stone = id('stone'); const air = id('air')
    w[1].setBlockStateId(p, stone); w[0].setBlockStateId(p, stone); w[2].setBlockStateId(p, stone)
    assert.deepStrictEqual(got.splice(0), ['B air>stone', 'A air>stone', 'C air>stone'])
    w[1].setBlockStateId(p, stone); w[0].setBlockStateId(p, stone); assert.deepStrictEqual(got.splice(0), ['B stone>stone', 'A stone>stone'])
    w[0].setBlockStateId(p, air); w[1].setBlockStateId(p, air); assert.deepStrictEqual(got.splice(0), ['A stone>air', 'B stone>air'])
    w[2].setBlockStateId(new Vec3(2, 70, 2), air); assert.deepStrictEqual(got.splice(0), ['C air>air'], 'serwer odrzucił postawienie')
  }
  TEREN.wspolny = null
})
T('„czy dojdę prosto”: ten sam wynik co w bibliotece dla 480 prób, ani jednego pełnego bloku, ściana kończy od razu', () => {
  let yes = 0; let n = 0; full = 0
  for (const [px, pz] of [[0.5, 0.5], [-4.5, 0.5], [2.5, 4.5], [8.5, 3.5]]) for (let dx = -7; dx <= 7; dx += 1) for (const dz of [-4, -1, 0, 3]) for (const sprint of [true, false]) {
    bot.entity.position = new Vec3(px, 64, pz); const t = new Vec3(px + dx, 64, pz + dz); const a = orig(t, sprint); const b = now(t, sprint); n++
    assert.strictEqual(b, a, `${px},${pz} → ${t} sprint=${sprint}: biblioteka ${a}, teraz ${b}`); if (a) yes++
  }
  assert.strictEqual(n, 480); assert(yes > 50 && yes < n - 30, 'próby mają być różne: ' + yes); assert.strictEqual(full, 0)
  let ticks = 0; const sim = bot.physics.simulatePlayer; bot.physics.simulatePlayer = (...a) => { ticks++; return sim.apply(bot.physics, a) }
  bot.entity.position = new Vec3(9.5, 64, 0.5); assert.strictEqual(now(new Vec3(12.5, 64, 0.5), true), false); bot.physics.simulatePlayer = sim
  assert(ticks < 60, 'ticków przy ścianie: ' + ticks)
})
T('szukanie bloków: ten sam wynik i kolejność co w bibliotece (numery, lista, warunek, dodatkowe dane), dużo mniej pracy', () => {
  const EventEmitter = require('events'); const b2 = Object.assign(new EventEmitter(), { registry, version: '1.21.4', supportFeature: registry.supportFeature.bind(registry), game: { minY: -64, height: 384, dimension: 'overworld' }, _client: new EventEmitter(), entity: { position: new Vec3(0.5, 64, 0.5) } })
  require('mineflayer/lib/plugins/blocks')(b2, { hideErrors: true, storageBuilder: null }); b2.world = world
  assert(/quick/.test(String(b2.findBlocks)), 'łata weszła')
  const slow = (o) => { const f = F.find; F.find = () => null; try { return b2.findBlocks(o) } finally { F.find = f } }
  const n = (x) => registry.blocksByName[x].id; let seed = 7; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k }
  for (let i = 0; i < 60; i++) set(rnd(44) - 15, 60 + rnd(12), rnd(44) - 15, ['crafting_table', 'oak_log', 'furnace', 'iron_ore'][rnd(4)])
  const asks = []
  const cases = [{ matching: n('crafting_table'), maxDistance: 32 }, { matching: [n('oak_log'), n('iron_ore')], maxDistance: 20, count: 64 }, { matching: b => /_ore$|furnace/.test(b.name), maxDistance: 24, count: 12 }, { matching: n('diamond_ore'), maxDistance: 32 },
    { matching: n('oak_log'), useExtraInfo: b => b.position.y > 64, maxDistance: 32, count: 9 }, { matching: n('furnace'), useExtraInfo: true, maxDistance: 16, count: 5 }, { matching: n('stone'), maxDistance: 6, count: 200, point: new Vec3(9, 66, 3) }]
  for (const [i, o] of cases.entries()) { const a = b2.findBlocks(o).map(String); assert.deepStrictEqual(a, slow(o).map(String), 'przypadek ' + i); asks.push(a.length) }
  assert(asks[0] === 1 && asks[1] > 5 && asks[3] === 0 && asks[4] > 0 && asks[5] > 0 && asks[6] > 100, asks.join())
  const t = (f) => { const s = process.hrtime.bigint(); for (let i = 0; i < 3; i++) f(cases[3]); return Number(process.hrtime.bigint() - s) / 3e6 }
  const fast = t(b2.findBlocks); const old = t(slow); console.log(`  brak bloku w promieniu 32: ${old.toFixed(1)} → ${fast.toFixed(1)} ms`); assert(fast * 5 < old, fast + ' ' + old)
})
{ // sprzątanie pamięci: dopiero powyżej limitu, najwyżej co 10 min, dwa naraz nie; bez wsparcia w silniku – nic
  const P = require('../lib/pamiec'); let n = 0; const gc = async () => { n++ }; const st = {}; const big = P.LIMIT + 1; const t0 = 1e12
  Promise.all([]).then(async () => {
    const r = [await P.trim(st, { gc, rss: P.LIMIT - 1, now: t0 }), await P.trim(st, { gc, rss: big, now: t0 }), await P.trim(st, { gc, rss: big, now: t0 + 60000 }), await P.trim(st, { gc, rss: big, now: t0 + P.EVERY }), await P.trim({}, { gc: async () => { throw new Error('x') }, rss: big, now: t0 })]
    T('sprzątanie pamięci: powyżej limitu, co 10 minut, błąd silnika nie przeszkadza', () => { assert.deepStrictEqual(r, [false, true, false, true, true]); assert.strictEqual(n, 2); assert.strictEqual(typeof P.collector(), 'function') })
  })
}
{ // goto: pusta droga z porcji „jeszcze liczę” to nie koniec trasy
  const EventEmitter = require('events'); const goto = require('mineflayer-pathfinder/lib/goto')
  const run = async (events) => { const b = Object.assign(new EventEmitter(), { pathfinder: { setGoal () {} } }); let end = null; goto(b, {}).then(() => { end = 'koniec' }, e => { end = e.name }); const out = []; for (const e of events) { b.emit(...e); await new Promise(r => setTimeout(r, 5)); out.push(end) } return out }
  const up = (status, n) => ['path_update', { status, path: Array(n).fill({}) }]
  Promise.all([run([up('partial', 0), up('partial', 2), up('success', 3), ['goal_reached', {}]]), run([up('partial', 0), up('noPath', 2)]), run([up('success', 0)]), run([up('partial', 0), up('timeout', 0)])]).then(r => T('droga liczona porcjami: pusta porcja nie kończy trasy; koniec, brak drogi i za długo – jak dawniej', () =>
    assert.deepStrictEqual(r, [[null, null, null, 'koniec'], [null, 'NoPath'], ['koniec'], [null, 'koniec']]))).then(() => console.log(`\n${ok} testów OK`))
}
