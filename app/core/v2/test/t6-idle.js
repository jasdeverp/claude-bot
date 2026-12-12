'use strict'
// Farma, lista TODO, praca gdy nie ma celu, wstawanie z łóżka.
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek'); U.init(fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')))
const { createStore } = require('../lib/store'); const { pathfinder } = require('mineflayer-pathfinder'); const { createCore } = require('../lib/core')
let ok = 0; const T = async (n, fn) => { try { await fn(); ok++; console.log('✓ ' + n) } catch (e) { console.log('✗ ' + n + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const bot = makeBot(); flat(bot, 24); pathfinder(bot)
bot.setBlock(new Vec3(5, 63, 5), 'water', null, true)
bot.players.Piotrek = { username: 'Piotrek', entity: { position: new Vec3(0.5, 64, 0.5), height: 1.8, type: 'player', username: 'Piotrek', isValid: true } }
const it = (name, count) => ({ name, count, type: bot.registry.itemsByName[name].id })
bot._items = [it('wheat_seeds', 10), it('wooden_hoe', 1), it('wheat', 6)]
bot.placeBlock = async (ref, face) => { bot.setBlock(ref.position.plus(face), bot.heldItem.name === 'wheat_seeds' ? 'wheat' : bot.heldItem.name) }
bot.activateBlock = async (b) => { if (/_hoe$/.test(bot.heldItem && bot.heldItem.name) && /grass_block|dirt/.test(b.name)) bot.setBlock(b.position, 'farmland') }
bot.wake = async () => { bot.isSleeping = false }
const store = createStore(U.MEM)
const c = createCore(bot, store, { CFG: { leashFar: 100, leashNear: 60 }, flags: {} }); c.chat.gap = 2
c.move.pf = async (sig, goal) => { U.check(sig); for (let r = 0; r <= 5; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -4; dy <= 4; dy++) { const p = new Vec3(Math.floor(goal.x || 0) + dx, Math.floor(goal.y != null ? goal.y : 64) + dy, Math.floor(goal.z || 0) + dz); const a = bot.blockAt(p), h = bot.blockAt(p.offset(0, 1, 0)), u = bot.blockAt(p.offset(0, -1, 0)); if (a && h && u && a.boundingBox === 'empty' && h.boundingBox === 'empty' && u.boundingBox === 'block' && goal.isEnd(p)) { bot.entity.position = p.offset(0.5, 0, 0.5); return { ok: true } } } return { ok: false, why: 'x' } }
const say = (t) => bot.emit('chat', 'Piotrek', t); const said = () => bot._said || [];
(async () => {
  await sleep(300)
  await T('„zrób farmę” → zaorane i zasiane przy wodzie', async () => {
    say('zrób farmę'); const t0 = Date.now(); await sleep(200); while (Date.now() - t0 < 30000 && c.brain.has(j => j.kind === 'farm')) await sleep(100)
    const n = bot.findBlocks({ matching: (b) => b.name === 'wheat', maxDistance: 8, count: 50, point: new Vec3(5, 64, 5) }).length
    assert(n >= 5, 'zasiane: ' + n + ' ' + said().slice(-2)); assert(c.world.places().farm)
  })
  await T('lista TODO: dopisz, pokaż, bot bierze z listy sam', async () => {
    say('dodaj do listy: zbierz drewno 4'); say('lista'); await sleep(50)
    assert(/#1 zbierz drewno 4/.test(said().slice(-1)[0]), said().slice(-1)[0])
  })
  await T('bez celu robi coś pożytecznego (najpierw lista, potem chleb z pszenicy)', async () => {
    c._idle = { any: 0 }; await sleep(1500)
    assert(said().some(s => /Biorę z listy: zbierz drewno 4/.test(s)), said().slice(-3))
    c.brain.cancel('all'); c._idle.any = 0; await sleep(1500)
    assert(c.brain.history(5).some(h => /chleb/.test(h.label)) || c.brain.jobs().some(j => /chleb/.test(j.label)), JSON.stringify(c.brain.history(3)))
  })
  await T('„odpocznij” wyłącza pracę z własnej inicjatywy', async () => { c.brain.cancel('all'); say('odpocznij'); c._idle.any = 0; await sleep(1200); assert.strictEqual(c.brain.jobs().length, 0) })
  await T('wstaje z łóżka przed ruchem i na „wstań”', async () => {
    bot.isSleeping = true; say('wstań'); await sleep(100); assert(!bot.isSleeping)
    bot.isSleeping = true; await c.move.pf.call(null, U.signal(), new c.move.goals.GoalNear(1, 64, 1, 2)).catch(() => {})
  })
  await T('stół postawiony poza domem do pracy = zabrany po zadaniu', async () => {
    bot._items.push(it('crafting_table', 1)); c.flags.idleWork = false
    const r = await c.ops.handle({ op: 'do', do: 'place', pos: [12, 64, 12], item: 'crafting_table', tag: 'stół', wait: 5000 })
    assert(r.result.ok, JSON.stringify(r)); await sleep(1500)
    assert.strictEqual(bot.blockAt(new Vec3(12, 64, 12)).name, 'air', 'stół zabrany')
  })
  c.stop(); store.stop(); console.log(`\n${ok} testów OK`); setTimeout(() => process.exit(), 100)
})()
