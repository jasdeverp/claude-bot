'use strict'
// Test na sucho zakładki „Alfa”: przełączanie wersji algorytmów i eksperymenty (nowe PvP, budowanie, instynkty).
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb11-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 24); pathfinder(bot)
const reg = bot.registry
const Recipe = require('prismarine-recipe')(reg).Recipe
// ekwipunek i crafting jak w grze (przepisy z danych 26.1)
const inv = new Map()
const give = (name, n) => inv.set(name, (inv.get(name) || 0) + n)
bot.inventory.items = () => [...inv].filter(([, n]) => n > 0).map(([name, count]) => ({ name, count, type: reg.itemsByName[name].id }))
bot.inventory.count = (id) => inv.get(reg.items[id].name) || 0
bot.inventory.emptySlotCount = () => 30
const can = (r) => (r.delta || []).every(d => d.count >= 0 || bot.inventory.count(d.id) >= -d.count)
bot.recipesAll = (id, meta, table) => Recipe.find(id, null).filter(r => table || !r.requiresTable)
bot.recipesFor = (id, meta, n, table) => bot.recipesAll(id, meta, table).filter(can)
bot.craft = async (r) => { for (const d of r.delta) give(reg.items[d.id].name, d.count) }
const dug = []
bot.dig = async (b) => { dug.push(b.name); const drop = (reg.blocks[b.type].drops || [])[0]; bot.setBlock(b.position, 'air'); if (drop != null) give(reg.items[typeof drop === 'object' ? drop.drop : drop].name, 1) }
bot.placeBlock = async (ref, face) => { bot.setBlock(ref.position.plus(face), bot.heldItem.name); give(bot.heldItem.name, -1) }
bot.equip = async (it) => { bot.heldItem = it }

const store = createStore(U.MEM)
const settings = { lab: { algo: '2.2' } }
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false }, settings: () => settings })
c.chat.gap = 5; c.act.settleMs = 0
const standable = (p) => c.move.fits(p)
c.move.pf = async (sig, goal) => {
  for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) {
    const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz)
    if (standable(p) && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); await sleep(2); return { ok: true } }
  }
  return { ok: false, why: 'brak miejsca (test)' }
}
const tree = (x, z, h) => { for (let y = 64; y < 64 + h; y++) bot.setBlock(new Vec3(x, y, z), 'oak_log', null, true) }
const job = (kind) => ({ id: 99, kind, for: 'Piotrek', by: 'bot-local', grants: {}, cp: {}, args: {} })


;(async () => {
  await sleep(150)
  await T('algorytmy 2.0 (poprzednie): bez robienia narzędzi – mówi, czego brakuje; 2.1: robi kilof', async () => {
    settings.lab.algo = '2.0'
    inv.clear(); give('oak_log', 3); bot.setBlock(new Vec3(3, 64, 0), 'stone')
    let r = await c.act.dig(null, { pos: [3, 64, 0] }, job('prim'))
    assert(!r.ok && /kilofa/.test(r.why) && !inv.get('wooden_pickaxe'), JSON.stringify(r))
    settings.lab.algo = '2.2'
    r = await c.act.dig(null, { pos: [3, 64, 0] }, job('prim'))
    assert(r.ok && inv.get('wooden_pickaxe') === 1)
  })
  const zombie = (id, x, z, name) => { const e = { id, name: name || 'zombie', type: 'mob', position: new Vec3(x, 64, z), velocity: new Vec3(0, 0, 0), height: 1.95, isValid: true }; bot.entities[id] = e; return e }
  await T('nowe PvP: łucznik dalej wybrany przed zombie bliżej; bez eksperymentu – najbliższy', () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    const z = zombie(901, 4, 0); const sk = zombie(902, 0, 7, 'skeleton')
    settings.lab.pvp2 = false
    assert.strictEqual(c.combat.pickTarget(null, 12), z)
    settings.lab.pvp2 = true
    assert.strictEqual(c.combat.pickTarget(null, 12), sk)
    delete bot.entities[901]; delete bot.entities[902]
  })
  await T('nowe PvP: creeper z daleka – łuk (bierze łuk, naciąga, strzela z wyprzedzeniem), nie podchodzi', async () => {
    inv.clear(); give('bow', 1); give('arrow', 16); give('iron_sword', 1)
    let active = 0; let released = 0
    bot.activateItem = () => { active++ }; bot.deactivateItem = () => { released++ }
    bot.equip = async (it) => { bot.heldItem = it }
    const cr = zombie(903, 0.5, 12.5, 'creeper'); cr.velocity = new Vec3(0, 0, -0.1)
    c.combat.engage(cr, 'test')
    for (let i = 0; i < 40; i++) { c.combat.tick(); await sleep(2) }
    assert(bot.heldItem && bot.heldItem.name === 'bow', 'łuk w ręce: ' + (bot.heldItem && bot.heldItem.name))
    assert(active >= 1 && released >= 1, `naciągnął ${active}, wypuścił ${released}`)
    c.combat.stop(); delete bot.entities[903]
  })
  await T('nowe budowanie: plan ma pochodnie dookoła i piec w dużym domu; bez eksperymentu – nie', () => {
    const { PLANS } = require('../lib/build')
    const v2 = PLANS.duzy(true), v1 = PLANS.duzy(false)
    assert(v2.furniture.filter(f => f.outside && f.m === 'TORCH').length === 6, 'pochodnie dookoła')
    assert(v2.furniture.some(f => f.m === 'FURNACE'), 'piec')
    assert(!v1.furniture.some(f => f.outside || f.m === 'FURNACE'), 'bez eksperymentu jak dawniej')
    assert(!PLANS.dom(true).furniture.some(f => f.m === 'FURNACE'), 'mały dom bez pieca')
  })
  await T('nowe instynkty: osaczony z 3 stron, za dużo wrogów, ma bloki → słup w górę; bez eksperymentu → ucieczka', () => {
    bot.entity.position = new Vec3(0.5, 64, 0.5); inv.clear(); give('dirt', 16)
    zombie(911, 3, 3); zombie(912, -3, 3); zombie(913, 3, -3); zombie(914, -3, -3); zombie(915, 2, 0)
    c.ownerEntity = () => null
    settings.lab.instinct2 = false
    let r = c.instinct.check(null)
    assert(r && r.kind === 'uciekam', JSON.stringify(r && r.kind))
    settings.lab.instinct2 = true; c.instinct.last = {}
    r = c.instinct.check(null)
    assert(r && r.kind === 'słup', JSON.stringify(r && r.kind))
    for (const id of [911, 912, 913, 914, 915]) delete bot.entities[id]
  })
  await T('nowe instynkty: płonie, woda obok → biegnie do wody', () => {
    bot.setBlock(new Vec3(4, 63, 4), 'water'); bot.entity.onFire = true; c.instinct.last = {}
    const r = c.instinct.check(null)
    assert(r && (r.kind === 'woda' || r.kind === 'lawa'), JSON.stringify(r && r.kind))
    bot.entity.onFire = false
  })

  await T('niebezpieczne bloki: krzak malin to „ból 25” (omija), lawa śmiertelna; 2.1 = zakaz', () => {
    const p = new Vec3(14, 64, 2); bot.setBlock(p, 'sweet_berry_bush', { age: 3 })
    assert.strictEqual(c.move.danger(p), 25); assert(!c.move.fits(p), 'tu nie stanie')
    const step = c.move.moves.safe.exclusionAreasStep.map(f => f(bot.blockAt(p))).reduce((a, b) => a + b, 0)
    assert.strictEqual(step, 25, 'koszt przejścia w 2.2')
    settings.lab.algo = '2.1'
    assert.strictEqual(c.move.moves.safe.exclusionAreasStep.map(f => f(bot.blockAt(p))).reduce((a, b) => a + b, 0), 1e6)
    settings.lab.algo = '2.2'
    bot.setBlock(p, 'air')
  })
  await T('stoi w krzaku malin → odruch: najpierw niszczy krzak (zamiast tracić HP)', async () => {
    const p = new Vec3(16, 64, 4); bot.setBlock(p, 'sweet_berry_bush', { age: 3 }); bot.entity.position = p.offset(0.5, 0, 0.5)
    c.instinct.last = {}
    const r = c.instinct.check(null)
    assert(r && r.kind === 'kolce', JSON.stringify(r && r.kind))
    await r.run({ aborted: false })
    assert.strictEqual(bot.blockAt(p).name, 'air', 'krzak zniszczony')
  })
  await T('walka: nie cofa się w krzak malin (ani w kaktus)', () => {
    bot.entity.position = new Vec3(18.5, 64, 6.5); bot.entity.yaw = 0 // patrzy na północ (-z), „do tyłu” = +z
    bot.setBlock(new Vec3(18, 64, 7), 'sweet_berry_bush', { age: 3 })
    const pressed = {}; bot.setControlState = (k, v) => { pressed[k] = v }
    const z = zombie(921, 18.5, 4.5); z.velocity = new Vec3(0, 0, 0)
    c.combat.engage(z, 'test'); c.combat.lastAttack = c.combat.t // pasek ataku się ładuje → cofanie/krążenie
    c.combat.tick()
    assert.strictEqual(pressed.back, false, 'cofnąłby się w krzak: ' + JSON.stringify(pressed))
    c.combat.stop(); delete bot.entities[921]; bot.setControlState = () => {}
  })
  await T('budowa: dojście do bloku może usuwać przeszkody po drodze (zgoda dig), zwykłe zadanie nie', async () => {
    const calls = []; const goto = c.move.goto
    c.move.goto = async (sig, p, range, o) => { calls.push(!!(o && o.dig)); return { ok: false, why: 'test' } }
    await c.act.goNear(null, [40, 64, 40], null, Object.assign(job('build'), { grants: { dig: true } }))
    await c.act.goNear(null, [40, 64, 40], null, job('prim'))
    c.move.goto = goto
    assert(calls.slice(0, 4).every(x => x === true) && calls.slice(4).every(x => x === false), JSON.stringify(calls))
  })
  await T('podnoszenie: przedmiot przy krawędzi bloku – ostatni krok prosto na niego', async () => {
    bot.entity.position = new Vec3(30.5, 64, 30.5)
    const it = { id: 931, name: 'item', position: new Vec3(33.95, 64, 30.5), isValid: true }; bot.entities[931] = it
    const pf = c.move.pf
    c.move.pf = async (sig, goal) => { bot.entity.position = new Vec3(goal.x + 0.5 - 1, 64, goal.z + 0.5); return { ok: true } } // staje blok obok (jak pathfinder przy krawędzi)
    bot.setControlState = (k, v) => { if (k === 'forward' && v) { bot.entity.position = it.position.clone(); it.isValid = false; delete bot.entities[931] } }
    const r = await c.act.pickup(null, { radius: 8, maxMs: 4000 })
    c.move.pf = pf; bot.setControlState = () => {}
    assert(!bot.entities[931] && r.picked === 1, JSON.stringify(r))
  })
  await T('głodny bez jedzenia: sam zrywa jagody z krzaka i je (patrząc w niebo, żeby nie posadzić krzaka)', async () => {
    inv.clear(); bot.food = 6
    const bush = new Vec3(26, 64, 26); bot.setBlock(bush, 'sweet_berry_bush', { age: 3 })
    bot.entity.position = new Vec3(24.5, 64, 26.5)
    const act0 = bot.activateBlock
    bot.activateBlock = async (b) => { if (b.name === 'sweet_berry_bush') give('sweet_berries', 3); else return act0(b) }
    let pitch = null; bot.look = async (yaw, p) => { pitch = p }
    bot.consume = async () => { if (pitch !== Math.PI / 2) throw new Error('patrzy w ziemię'); give(bot.heldItem.name, -1); bot.food += 2 }
    const r = await c.JOBS.eat.run(c, job('eat'), U.signal())
    bot.activateBlock = act0
    assert(r.ok, JSON.stringify(r))
    assert(bot.food > 6 && pitch === Math.PI / 2, 'zjadł patrząc w górę')
    assert.strictEqual(bot.blockAt(bush).name, 'sweet_berry_bush', 'krzak został (zrywa, nie niszczy)')
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
