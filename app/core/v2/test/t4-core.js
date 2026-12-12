'use strict'
// Test całości na sucho: rdzeń (core.js) na udawanym świecie; ruch = „teleport” w zasięg celu.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, house, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { pathfinder } = require('mineflayer-pathfinder')
const { createCore } = require('../lib/core')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const bot = makeBot(); flat(bot, 30); const H = house(bot, 3, 3, { wall: true })
pathfinder(bot)
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(6.5, 64, 1.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
bot.placeBlock = async (ref, face) => { const p = ref.position.plus(face); bot.setBlock(p, bot.heldItem.name) }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: { idleWork: false } })
c.chat.gap = 5; c.act.settleMs = 0 // w udawanym świecie nic nie wypada
const standable = (p) => { const a = bot.blockAt(p), h = bot.blockAt(p.offset(0, 1, 0)), u = bot.blockAt(p.offset(0, -1, 0)); return a && h && u && a.boundingBox === 'empty' && h.boundingBox === 'empty' && u.boundingBox === 'block' }
c.move.pf = async (sig, goal) => {
  U.check(sig)
  for (let r = 0; r <= 6; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) {
    const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz)
    if (standable(p) && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); await sleep(5); return { ok: true } }
  }
  return { ok: false, why: 'brak miejsca (test)' }
}
const say = (t) => { bot.emit('chat', 'Piotrek', t) }
const said = () => bot._said || []
const ev = (type) => fs.readFileSync(U.EVENTS, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.type === type);

(async () => {
  await sleep(300)
  await T('rutyna działa, „co robisz” mówi prawdę', async () => {
    say('co robisz'); await sleep(100)
    assert(/stoję; (pilnuję bazy|jestem przy tobie)/i.test(said().slice(-1)[0]), said().slice(-1)[0])
    const ch = ev('chat').slice(-1)[0]; assert(ch.handled && ch.state && ch.situation, 'Sonnet dostaje stan')
  })
  await T('„to mój dom” → budowla Piotrka z drzwiami', async () => {
    say('to mój dom'); await sleep(100)
    const b = c.world.buildings().find(x => x.owner === 'Piotrek'); assert(b, said().slice(-1)[0])
    assert.deepStrictEqual(b.min, H.min); assert.deepStrictEqual(b.max, H.max); assert.strictEqual(b.doors.length, 2)
  })
  await T('Sonnet: kopanie ściany domu bez zgody = odmowa z powodem', async () => {
    const r = await c.ops.handle({ op: 'do', do: 'dig', pos: [5, 64, 3], wait: 5000 })
    assert(r.ok && r.result.status === 'nieudane' && /budowli/.test(r.result.why), JSON.stringify(r))
    assert.strictEqual(bot.blockAt(new Vec3(5, 64, 3)).name, 'oak_planks')
  })
  await T('zwykłe kopanie i stawianie ze sprawdzeniem efektu', async () => {
    bot._items = [{ name: 'dirt', count: 5, type: bot.registry.itemsByName.dirt.id }]
    let r = await c.ops.handle({ op: 'do', do: 'dig', pos: [15, 63, 15], wait: 5000 }); assert(r.result.ok, JSON.stringify(r))
    assert.strictEqual(bot.blockAt(new Vec3(15, 63, 15)).name, 'air')
    r = await c.ops.handle({ op: 'do', do: 'place', pos: [15, 63, 15], item: 'dirt', wait: 5000 }); assert(r.result.ok, JSON.stringify(r))
    assert.strictEqual(bot.blockAt(new Vec3(15, 63, 15)).name, 'dirt')
    const lc = c.world.lastChangeAt([15, 63, 15]); assert.strictEqual(lc.who, 'Claude')
  })
  await T('plan Sonneta krok po kroku + sprawdzenie (expect) wykrywa nieprawdę', async () => {
    const r = await c.ops.handle({ op: 'plan', goal: 'test planu', steps: [{ do: 'dig', pos: [16, 63, 16] }, { do: 'expect', pos: [16, 63, 16], block: 'air' }, { do: 'expect', pos: [17, 63, 17], block: 'diamond_block' }], wait: 8000 })
    assert(r.ok && r.result.status === 'nieudane' && /krok 3/.test(r.result.why), JSON.stringify(r))
  })
  await T('schody w dół tylko z poleceniem; bezpieczne, z punktami', async () => {
    bot.entity.position = new Vec3(20.5, 64, 20.5); bot.entity.yaw = 0
    bot._items.push({ name: 'stone_pickaxe', count: 1, type: bot.registry.itemsByName.stone_pickaxe.id })
    let r = await c.ops.handle({ op: 'do', do: 'stairsDown', depth: 3, wait: 5000 })
    assert(r.result.status === 'nieudane' && /polecenie/.test(r.result.why), 'bez zgody: ' + JSON.stringify(r))
    say('kop schody w dół 3'); await sleep(2000)
    assert(bot.entity.position.y <= 61.1, 'zszedł: y=' + bot.entity.position.y + ' ' + JSON.stringify(ev('job_done').slice(-1)) + said().slice(-2))
    assert(bot.entity.position.z < 20, 'idzie do przodu (północ)')
  })
  await T('chodź → wstrzymuje zadanie; rób swoje → wraca do niego', async () => {
    const j = c.brain.add('wait', {}, { by: 'bot-local' }); await sleep(200)
    say('chodź'); await sleep(300)
    assert.strictEqual(c.brain.cur.job.kind, 'follow'); assert.strictEqual(c.brain.get(j.id).status, 'anulowane', 'czekaj zastąpione chodź')
    say('rób swoje'); await sleep(300)
    assert.strictEqual(c.brain.cur.type, 'routine')
  })
  await T('„zniszcz mój dom” → pyta raz, „tak” → rozbiera', async () => {
    bot.entity.position = new Vec3(6.5, 64, 1.5)
    say('zniszcz mój dom'); await sleep(400)
    assert(said().some(s => /Na pewno mam rozwalić/.test(s)), said().slice(-3))
    assert.strictEqual(bot.blockAt(new Vec3(5, 64, 3)).name, 'oak_planks', 'jeszcze nie rusza')
    say('tak'); const t0d = Date.now(); while (bot.blockAt(new Vec3(5, 64, 3)).name !== 'air' && Date.now() - t0d < 30000) await sleep(200); while (c.brain.has(j => j.kind === 'demolish') && Date.now() - t0d < 30000) await sleep(200)
    assert.strictEqual(bot.blockAt(new Vec3(5, 64, 3)).name, 'air', 'rozebrane ' + JSON.stringify(ev('job_done').slice(-2)) + ' | ' + JSON.stringify(c.brain.brief()))
    assert(!c.world.buildings().some(x => x.owner === 'Piotrek'), 'usunięta z pamięci')
  })
  await T('nigdy nie atakuje Piotrka bez polecenia (instynkt nie wybiera gracza)', async () => {
    const t = c.combat.pickTarget(c.ownerEntity(), 30); assert(!t)
    const r = await c.ops.handle({ op: 'do', do: 'attack', player: 'Piotrek', wait: 3000 }); assert(r.result.status === 'nieudane' && /graczy/.test(r.result.why), JSON.stringify(r))
  })
  c.stop(); store.stop()
  console.log(`\n${ok} testów OK`); setTimeout(() => process.exit(), 100)
})()
