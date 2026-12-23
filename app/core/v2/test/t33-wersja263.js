'use strict'
// 3.8: Minecraft 26.3 – dane gry, zapis pakietów i to, czego pilnuje serwer 26.3 (koniec ticka, jedna pozycja na tick).
// To samo na prawdziwym serwerze: node build/test-serwer.js 26.3
require('../lib/patches')
const assert = require('assert'); const { EventEmitter } = require('events'); const { Vec3 } = require('vec3')
const W = require('../lib/wersja263'); const mcd = require('minecraft-data')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** Sam ruch z mineflayera na udawanym połączeniu – zapisuje wysłane pakiety. */
function walker (version) {
  const bot = new EventEmitter(); const sent = []
  bot.registry = require('prismarine-registry')(version); bot.version = version; bot.supportFeature = bot.registry.supportFeature
  bot._client = Object.assign(new EventEmitter(), { state: 'play', write: (name, data) => sent.push({ name, data: JSON.parse(JSON.stringify(data)) }) })
  bot.entity = { position: new Vec3(0, 64, 0), velocity: new Vec3(0, 0, 0), yaw: 0, pitch: 0, onGround: true, height: 1.8, effects: {}, attributes: {} }
  bot.isAlive = true; bot.blockAt = () => ({ type: 0, name: 'air', shapes: [], position: new Vec3(0, 0, 0) })
  require('mineflayer/lib/plugins/physics')(bot, { physicsEnabled: false })
  return { bot, sent, stop: () => bot.emit('end') }
}
const tp = (id, x) => ({ teleportId: id, x, y: 70, z: 2, yaw: 90, pitch: 10, flags: {} })
/** Pakiety podzielone na ticki (każdy kończy się tick_end). */
const ticks = (sent) => sent.reduce((a, p) => { a[a.length - 1].push(p.name); if (p.name === 'tick_end') a.push([]); return a }, [[]]).slice(0, -1)

;(async () => {
  await T('dane 26.3 są, a 26.1.2 i 1.21.11 zostają bez zmian', () => {
    const d = mcd('26.3')
    assert.strictEqual(d.version.version, 777); assert.strictEqual(d.blocksArray.length, 1286); assert.strictEqual(d.itemsArray.length, 1658)
    assert(d.blocksByName.poplar_log && d.itemsByName.straw_bed && d.entitiesByName.sulfur_cube)
    assert(d.recipes[d.itemsByName.poplar_planks.id], 'przepisy'); assert(d.language['block.minecraft.poplar_log'], 'nazwy')
    for (const f of W.FEATURES) { assert.strictEqual(d.supportFeature(f), true, f); assert.strictEqual(mcd('26.1.2').supportFeature(f), false, f); assert.strictEqual(mcd('1.21.11').supportFeature(f), false, f) }
    assert(!mcd('26.1.2').blocksByName.poplar_log)
    require('prismarine-chunk')('26.3'); require('prismarine-item')('26.3')
  })
  await T('ruch istot: jeden krok i kilka kroków (zapis = odczyt)', () => {
    const [read, write, size] = W.entityDelta
    for (const v of [{ onGround: true, steps: [{ dX: 4096, dY: -5, dZ: 7, ticks: 0 }] }, { onGround: false, steps: [{ dX: 1, dY: 2, dZ: 3, ticks: 2 }, { dX: -400, dY: 0, dZ: 9, ticks: 300 }] }]) {
      const b = Buffer.alloc(size(v)); assert.strictEqual(write(v, b, 0), b.length); assert.deepStrictEqual(read(b, 0), { value: v, size: b.length })
      assert.throws(() => read(b.subarray(0, b.length - 1), 0))
    }
    const e = { position: new Vec3(1, 1, 1) }
    W.move(e, { steps: [{ dX: 4096, dY: 0, dZ: 0 }, { dX: 4096, dY: 2048, dZ: 0 }] }); assert.deepStrictEqual([e.position.x, e.position.y], [3, 1.5])
    W.sync(e, { positionType: 'stepped', steps: [{ x: 5, y: 5, z: 5 }, { x: 6, y: 7, z: 8 }] }); assert.deepStrictEqual([e.position.x, e.position.y, e.position.z], [6, 7, 8])
    W.sync(e, { positionType: 'linear', x: 1, y: 2, z: 3 }); assert.strictEqual(e.position.z, 3)
  })
  await T('protokół 26.3 się kompiluje: ruch istoty i potwierdzenie teleportu', () => {
    const mc = require('minecraft-protocol')
    const pair = (dir, name, params) => { const s = mc.createSerializer({ state: 'play', isServer: dir === 'toClient', version: '26.3' }); const d = mc.createDeserializer({ state: 'play', isServer: dir !== 'toClient', version: '26.3' }); return d.parsePacketBuffer(s.createPacketBuffer({ name, params })).data }
    const m = pair('toClient', 'rel_entity_move', { entityId: 5, move: { onGround: true, steps: [{ dX: 10, dY: 0, dZ: -3, ticks: 0 }] } })
    assert.strictEqual(m.name, 'rel_entity_move'); assert.strictEqual(m.params.move.steps[0].dZ, -3)
    const c = pair('toServer', 'teleport_confirm', { teleportId: 3, x: 1.5, y: 64, z: 2, yRot: 90, xRot: 0 }); assert.strictEqual(c.params.x, 1.5)
    assert.strictEqual(pair('toServer', 'punch', {}).name, 'punch')
  })
  await T('26.3: każdy tick kończy tick_end i ma najwyżej jedną pozycję; teleport potwierdzany raz, najnowszy', async () => {
    const w = walker('26.3')
    try {
      w.bot.emit('login'); w.bot._client.emit('position', tp(1, 10)); w.bot._client.emit('position', tp(2, 20))
      assert(!w.sent.length, 'odpowiedź czeka na tick'); await sleep(400)
      const list = ticks(w.sent); assert(list.length >= 3, 'ticki: ' + list.length)
      for (const t of list) assert(t.filter(n => /^position/.test(n)).length <= 1, t.join(','))
      const c = w.sent.filter(p => p.name === 'teleport_confirm'); assert.strictEqual(c.length, 1)
      assert.deepStrictEqual([c[0].data.teleportId, c[0].data.x, c[0].data.yRot], [2, 20, 90])
      assert.deepStrictEqual(list.find(t => t.includes('teleport_confirm')), ['teleport_confirm', 'position_look', 'tick_end'])
      // po śmierci: potwierdzenie od razu, pozycja dopiero po 1,5 s, a tick_end cały czas
      w.sent.length = 0; w.bot.emit('death'); w.bot.emit('respawn'); w.bot._client.emit('position', tp(3, 30)); await sleep(600)
      assert.deepStrictEqual([...new Set(w.sent.map(p => p.name))], ['teleport_confirm', 'tick_end'])
      for (let i = 0; i < 100 && !w.sent.some(p => p.name === 'position_look'); i++) await sleep(50)
      assert(w.sent.some(p => p.name === 'position_look' && p.data.x === 30), 'pozycja po odrodzeniu')
    } finally { w.stop() }
  })
  await T('26.1.2: teleport jak dotąd – od razu, bez tick_end', async () => {
    const w = walker('26.1.2')
    try {
      w.bot.emit('login'); w.bot._client.emit('position', tp(1, 10))
      assert.deepStrictEqual(w.sent.map(p => p.name), ['teleport_confirm', 'position_look']); assert.deepStrictEqual(w.sent[0].data, { teleportId: 1 })
      await sleep(200); assert(!w.sent.some(p => p.name === 'tick_end'))
    } finally { w.stop() }
  })
  await T('każda zmiana dla 26.3 wchodzi do kodu bibliotek (gdy biblioteka się zmieni, wyjdzie to tutaj)', () => {
    const fs = require('fs'); const { RULES } = require('../lib/patches')
    const want = {
      'plugins/physics.js': ['const V263', 'tickPhysicsOld (now) {\n', 'teleport263 = { id'], 'plugins/digging.js': ['? 3 : 2,', '? 2 : 1,'], 'plugins/inventory.js': ['? 6 : 5,'],
      'plugins/generic_place.js': ['options.swingArm && !', "options.swingArm && bot"], 'mineflayer/lib/particle.js': ['xMaxSpeed'], 'plugins/bed.js': ["'straw_bed'", 'stop_sleeping'], 'prismarine-physics/index.js': ["'26.3' ? '26.1'"],
      'plugins/entities.js': ['.move(entity, packet.move)', '.sync(entity, packet)', "'swing_animation'", "write('punch'", 'entity._sleeps = false', "1: 'entityCriticalEffect'"]
    }
    assert.strictEqual(new Set(RULES.map(r => r.end)).size, RULES.length, 'jeden plik = jedna reguła (działa tylko pierwsza)')
    for (const [end, list] of Object.entries(want)) {
      const rule = RULES.find(r => r.end.endsWith(end)); assert(rule, end)
      const out = rule.fn(fs.readFileSync(require.resolve(rule.end), 'utf8')); for (const t of list) assert(out.includes(t), end + ': ' + t)
    }
  })
  await T('topola z 26.3 to drzewo, a świat 26.2 dostaje jasną wiadomość', () => {
    assert(require('../lib/world').LOG_RE.test('poplar_log')); assert.strictEqual(require('../lib/jobs').PL_WOOD.poplar, 'topoli')
    const { versionProblem } = require('../../runner')
    assert.strictEqual(versionProblem({ protocol: 777, version: '26.3' }), null); assert.match(versionProblem({ protocol: 776, version: '26.2' }), /26\.2, a tej wersji bot nie zna\. Otwórz świat w 26\.3/)
  })
  console.log(`\n${ok} testów OK`)
  setTimeout(() => process.exit(process.exitCode || 0), 100)
})()
