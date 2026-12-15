'use strict'
// 2.8: bloki ze stanem, palety i dachy ze schodów, format schematu, dom wykopany w skale.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb14-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 90); pathfinder(bot)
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
// udawany serwer stawiania jak w grze: kierunek z obrotu gracza, połówka z miejsca kliknięcia
const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }
const OPP = { north: 'south', south: 'north', east: 'west', west: 'east' }
const yawDir = (y) => { const x = -Math.sin(y), z = -Math.cos(y); return Math.abs(x) > Math.abs(z) ? (x > 0 ? 'east' : 'west') : (z > 0 ? 'south' : 'north') }
bot.look = async (yaw) => { bot.entity.yaw = yaw }
bot._placeBlockWithOptions = async (ref, face, o) => {
  const name = bot.heldItem.name; const props = {}
  const top = face.y === -1 || (face.y === 0 && o.delta && o.delta.y > 0.5)
  if (/_stairs$/.test(name)) { props.facing = yawDir(bot.entity.yaw); props.half = top ? 'top' : 'bottom' }
  if (/_slab$/.test(name)) props.type = top ? 'top' : 'bottom'
  if (/_door$/.test(name)) { props.facing = yawDir(bot.entity.yaw); props.half = 'lower' }
  if (/chest|furnace/.test(name)) props.facing = OPP[yawDir(bot.entity.yaw)]
  const p = ref.position.plus(face)
  try { bot.setBlock(p, name, Object.keys(props).length ? props : null) } catch (e) { bot.setBlock(p, name) }
  give(name, -1)
}
const { styledBlueprint, paletteFor, withState, findCaveSite, caveFrame, CAVE_SIZES } = require('../lib/build')

;(async () => {
  await sleep(150)
  await T('dach ze schodów: schody tyłem do środka, półbloki na kalenicy, wszystko lustrzanie symetryczne', async () => {
    for (const st of ['klasyczny', 'chata', 'dworek']) {
      const p = styledBlueprint(9, 7, st)
      const stairs = p.blocks.filter(b => b.m === 'STAIR'); const slabs = p.blocks.filter(b => b.m === 'SLAB')
      assert(stairs.length > 20 && slabs.length > 0, st + ': ' + stairs.length + '/' + slabs.length)
      const key = (b) => b.p.join(',') + b.m + (b.s ? b.s.facing || b.s.type : '')
      const set = new Set(p.blocks.map(key))
      const MIR = { east: 'west', west: 'east', north: 'north', south: 'south', bottom: 'bottom' }
      for (const b of p.blocks) { const m = { p: [p.W - 1 - b.p[0], b.p[1], b.p[2]], m: b.m, s: b.s ? { facing: MIR[b.s.facing], type: b.s.type } : null }; assert(set.has(key(m)), st + ' brak lustra ' + key(b)) }
      for (const s of stairs) { // każdy schód rośnie ku środkowi domu
        const [dx, dz] = DIRS[s.s.facing]; const cx = (p.W - 1) / 2, cz = (p.D - 1) / 2
        assert((s.p[0] - cx) * dx + (s.p[2] - cz) * dz <= 0, st + ' schód tyłem: ' + JSON.stringify(s))
      }
    }
  })
  await T('palety: jedno drewno w przetrwaniu, nieznany blok → zamiennik; stan jak w komendzie', async () => {
    const j = paletteFor('jednolity', 'spruce', reg); assert.strictEqual(j.STAIR, 'spruce_stairs'); assert.strictEqual(j.SLAB, 'spruce_slab'); assert.strictEqual(j.LOG, 'spruce_log')
    const s = paletteFor('skandynawski', 'oak', reg); assert(reg.blocksByName[s.STAIR] && reg.blocksByName[s.FOUND], JSON.stringify(s))
    assert.strictEqual(paletteFor('nie-ma', 'oak', reg).id, 'jednolity')
    assert.strictEqual(withState('oak_stairs', { facing: 'north', half: 'bottom' }), 'oak_stairs[facing=north,half=bottom]')
  })
  await T('styl wskazany w poleceniu zapisuje się bez przełącznika Alfy', async () => {
    const saved = new Error('Zapisano plan budowy')
    const addBuilding = c.world.addBuilding
    let planned
    c.world.addBuilding = spec => { planned = spec; throw saved }
    try {
      assert(!U.flag('build2'))
      const j = { ...job('build'), args: { plan: 'duzy', style: 'dworek', wood: 'oak', near: [-16, 64, -16] } }
      await assert.rejects(() => c.JOBS.build.run(c, j, U.signal()), error => error === saved)
      assert.deepStrictEqual(planned.design, { style: 'dworek', size: [9, 7], palette: 'jednolity' })
    } finally { c.world.addBuilding = addBuilding }
  })
  await T('stawianie ręczne ze stanem: obrót i miejsce kliknięcia dają właściwe schody, półblok, drzwi', async () => {
    for (let x = 40; x <= 46; x++) bot.setBlock(new Vec3(x, 64, 40), 'stone')
    bot.entity.position = new Vec3(43.5, 65, 42.5)
    give('oak_stairs', 8); give('oak_slab', 4); give('oak_door', 1)
    const j = job('plan'); j.grants = { build: true }
    for (const [x, f] of [[40, 'north'], [41, 'south'], [42, 'east'], [43, 'west']]) {
      const r = await c.act.place(U.signal(), { pos: [x, 65, 40], item: 'oak_stairs', state: { facing: f, half: 'bottom' } }, j)
      const b = bot.blockAt(new Vec3(x, 65, 40)); assert(r.ok && b.getProperties().facing === f && b.getProperties().half === 'bottom', f + ' ' + JSON.stringify([r, b.getProperties()]))
    }
    bot.setBlock(new Vec3(44, 66, 41), 'stone') // sufit nad → klik od spodu = górna połówka
    const r = await c.act.place(U.signal(), { pos: [44, 65, 41], item: 'oak_slab', state: { type: 'top' } }, j)
    assert(r.ok && bot.blockAt(new Vec3(44, 65, 41)).getProperties().type === 'top', JSON.stringify(r))
    const rd = await c.act.place(U.signal(), { pos: [46, 65, 40], item: 'oak_door', state: { facing: 'east' } }, j)
    assert(rd.ok && bot.blockAt(new Vec3(46, 65, 40)).getProperties().facing === 'east', JSON.stringify(rd))
  })
  await T('schemat v2 (paleta + stany) z folderu schematy: wczytany i postawiony z kierunkami', async () => {
    const dir = path.join(U.BRIDGE, 'schematy'); fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'altana.json'), JSON.stringify({ format: 'claude-schem', v: 2, name: 'altana', size: [3, 2, 1], palette: ['cobblestone', 'oak_stairs[facing=east,half=bottom]', 'oak_stairs[facing=west,half=bottom]'], blocks: [[0, 0, 0, 0], [1, 0, 0, 0], [2, 0, 0, 0], [0, 1, 0, 1], [2, 1, 0, 2]] }))
    const sc = c.teach.loadSchem(path.join(dir, 'altana.json')); assert(sc && sc.list.length === 5 && sc.list[3].state.facing === 'east', JSON.stringify(sc))
    bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(50.5, 64, 50.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
    give('cobblestone', 8); give('oak_stairs', 4)
    const r = c.teach.handle('zbuduj altana'); assert(r.handled, JSON.stringify(r))
    const jb = c.brain.jobs().find(x => x.kind === 'schem'); assert(jb, 'brak zadania schem')
    for (let i = 0; i < 100 && c.brain.jobs().some(x => x.kind === 'schem'); i++) await sleep(100)
    const O = new Vec3(52, 64, 52)
    assert.strictEqual(bot.blockAt(O.offset(0, 1, 0)).getProperties().facing, 'east')
    assert.strictEqual(bot.blockAt(O.offset(2, 1, 0)).getProperties().facing, 'west')
  })
  // zbocze: skała od x ≥ 70 (wysokość do y 72), przed nią płaska trawa
  for (let x = 70; x <= 84; x++) for (let z = 60; z <= 76; z++) for (let y = 64; y <= 72; y++) bot.setBlock(new Vec3(x, y, z), 'stone', null, true)
  await T('dom w skale: znajduje zbocze, odrzuca lawę i żwir w suficie', async () => {
    const at = (p) => bot.blockAt(p)
    const s = findCaveSite(at, new Vec3(64, 64, 68), CAVE_SIZES.dom)
    assert(!s.none && s.dir === 'east' && s.S.x === 69, JSON.stringify(s))
    bot.setBlock(new Vec3(76, 65, 68), 'lava', null, true)
    const s2 = findCaveSite(at, new Vec3(64, 64, 68), CAVE_SIZES.dom, { radius: 3 })
    assert(s2.none || Math.abs(s2.S.z - 68) > 3, 'lawa za ścianą: ' + JSON.stringify(s2))
    bot.setBlock(new Vec3(76, 65, 68), 'stone', null, true)
  })
  await T('dom w skale: wykopany pokój, równa podłoga, drzwi od zbocza, pochodnie, urobek do skrzyni', async () => {
    inv.clear(); give('stone_pickaxe', 1); give('torch', 8); give('oak_planks', 20)
    bot.players.Piotrek.entity.position = new Vec3(64.5, 64, 68.5); bot.entity.position = new Vec3(65.5, 64, 68.5)
    const jb = { id: 140, kind: 'cave', for: 'Piotrek', by: 'bot-local', grants: {}, cp: {}, args: { size: 'dom', near: [64, 64, 68] } }
    const r = await c.JOBS.cave.run(c, jb, U.signal())
    assert(r.ok, JSON.stringify(r))
    const P = caveFrame(new Vec3(...jb.cp.S), jb.cp.dir)
    for (let u = 1; u <= 6; u++) for (let v = -2; v <= 2; v++) {
      assert(bot.blockAt(P(u, v, -1)).boundingBox === 'block', 'podłoga ' + [u, v])
      assert(bot.blockAt(P(u, v, 3)).boundingBox === 'block', 'sufit ' + [u, v])
      for (let h = 0; h < 3; h++) { const n = bot.blockAt(P(u, v, h)).name; assert(/^(air|torch|chest)$/.test(n), 'wnętrze ' + [u, v, h] + ' ' + n) }
    }
    assert(/_door$/.test(bot.blockAt(P(0, 0, 0)).name), 'drzwi: ' + bot.blockAt(P(0, 0, 0)).name)
    assert(/chest/.test(bot.blockAt(P(6, 0, 0)).name), 'skrzynia')
    assert(c.world.buildings().some(b => b.plan === 'jaskinia'))
  })
  await T('polecenie „wykop dom w skale” to dom w skale, nie dom z desek', async () => {
    c.brain.cancel && c.brain.cancel('all')
    const r = c.commands.handle('wykop duży dom w skale z deskami')
    const jb = c.brain.jobs().find(x => x.kind === 'cave'); assert(jb && jb.args.size === 'duzy' && jb.args.planks, JSON.stringify([r, c.brain.jobs().map(x => [x.kind, x.args])]))
    c.brain.cancel && c.brain.cancel('all')
  })
  console.log(`\n${ok} testów OK`)
  c.stop(); store.stop(); setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
