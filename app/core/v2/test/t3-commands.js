'use strict'
const assert = require('assert')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek'); U.init(require('fs').mkdtempSync('/tmp/cb-'))
const { createCommands } = require('../lib/commands')
const bot = makeBot(); flat(bot, 6)
const added = []; const said = []
const ctx = { bot, chat: { say: (s) => said.push(s) }, flags: {},
  brain: { add: (k, a, m) => { added.push({ k, a, m }); return { label: k } }, cancel: () => ['x'], top: () => null, describe: () => 'stoję', answer: () => null, has: () => false },
  world: { setBase: () => {}, base: () => new Vec3(0, 64, 0), place: (n) => n.startsWith('kopal') ? { name: 'kopalnia', pos: [1, 2, 3] } : null, setPlace: () => {}, buildingAt: () => ({ id: 'b1', name: 'dom', min: [0, 0, 0], max: [1, 1, 1] }), buildings: () => [], isManMade: () => false },
  act: { inventory: () => ({ oak_log: 3 }) }, ownerPos: () => ({ pos: new Vec3(0, 64, 0) }), ownerName: () => 'Piotrek', ownerEntity: () => null,
  isNight: () => false, combat: { pickTarget: () => ({ id: 5, name: 'zombie' }) } }
const C = createCommands(ctx)
const cases = [
  ['chodź', 'follow'], ['czekaj tu', 'wait'], ['stop', null], ['zbierz drewno 32 ze świerku', 'collect'], ['zetnij drzewa', 'collect'],
  ['wracaj do bazy', 'goto'], ['idź do kopalni', 'goto'], ['zrób kopalnię', 'stairs'], ['kop schody w dół 20', 'stairs'], ['zejdź do jaskini', 'stairs'],
  ['zniszcz mój dom', 'demolish'], ['zaatakuj', 'prim'], ['zaatakuj mnie', 'prim'], ['usuń bloki robocze', 'cleanup'], ['co robisz', null], ['przyjdź', 'come']
]
let ok = 0
for (const [t, kind] of cases) {
  const n = added.length; const r = C.handle(t)
  try {
    assert(r.handled, 'nieobsłużone')
    if (kind) assert.strictEqual(added[n] && added[n].k, kind)
    ok++
  } catch (e) { console.log('✗', t, e.message); process.exitCode = 1 }
}
const st = added.find(x => x.k === 'stairs' && x.a.depth === 20); assert(st && st.m.grants.digDown, 'schody mają zgodę digDown')
const col = added.find(x => x.k === 'collect' && x.a.species === 'spruce' && x.a.count === 32); assert(col, 'świerk 32')
const dem = added.find(x => x.k === 'demolish'); assert(dem.m.grants.breakBuildings, 'rozbiórka ma zgodę')
const att = added.filter(x => x.k === 'prim'); assert(att[1].m.grants.attackPlayer === 'Piotrek' && !att[0].m.grants.attackPlayer, 'atak gracza tylko „mnie”')
for (const [command, item] of [
  ['zrób kilof', 'wooden_pickaxe'],
  ['Zrób kamienną siekierę!', 'stone_axe'],
  ['wytwórz żelazną łopatę', 'iron_shovel'],
  ['zrób sobie złoty miecz', 'golden_sword']
]) {
  assert(C.handle(command).handled)
  assert.deepStrictEqual(added.at(-1).a, { do: 'craft', item, count: 1 })
}
for (const [command, style] of [['zbuduj chatę', 'chata'], ['zbuduj nowoczesny dom', 'nowoczesny'], ['zbuduj kamienny dworek', 'dworek']]) {
  assert(C.handle(command).handled)
  assert.strictEqual(added.at(-1).k, 'build')
  assert.strictEqual(added.at(-1).a.style, style)
}
assert(C.handle('idź na 10 64 5 i powiedz: już idę').handled)
assert.deepStrictEqual(added.at(-1).a.steps, [{ do: 'parallel', steps: [
  { do: 'goto', pos: [10, 64, 5] }, { do: 'say', text: 'już idę' }
] }])
for (const t of ['siemasz', 'zbuduj farmę pszenicy', 'co myślisz o tym domu?', 'nie']) assert(!C.handle(t).handled, 'do Sonneta: ' + t)
console.log(ok + '/' + cases.length + ' poleceń OK + zgody OK')
