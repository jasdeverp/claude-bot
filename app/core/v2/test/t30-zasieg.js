'use strict'
// 3.7: zasięg widzenia dopasowany do pracy – ile chunków do czego, więcej od razu, mniej po chwili, mniej przy obciążeniu.
const assert = require('assert')
const os = require('os'); const path = require('path'); const fs = require('fs')
const Z = require('../lib/zasieg')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' ')) } }
;(async () => {
  await T('ile chunków do czego', () => {
    const n = (s) => Z.need(Object.assign({ kind: null, reflex: false, step: null, dist: 0 }, s))[0]
    assert.strictEqual(n({}), 3); assert.strictEqual(n({ kind: 'wait' }), 3); assert.strictEqual(n({ kind: 'sleep' }), 3)
    for (const k of ['build', 'stairs', 'farm', 'demolish', 'deposit']) assert.strictEqual(n({ kind: k }), 4, k)
    for (const k of ['collect', 'gather', 'follow', 'come']) assert.strictEqual(n({ kind: k }), 6, k)
    assert.strictEqual(n({ reflex: true, kind: 'wait' }), 6, 'walka')
    assert.strictEqual(n({ kind: 'goto', dist: 200 }), 8); assert.strictEqual(n({ kind: 'build', dist: 60 }), 8, 'daleko po materiał')
    assert.strictEqual(n({ kind: 'collect', step: 'szukam drzew dalej (96 bloków)' }), 12)
    assert.strictEqual(n({ kind: 'collect', step: 'szukam drzew dalej (96 bloków)', reflex: true }), 6)
  })
  await T('więcej od razu, mniej dopiero po 20 s spokoju, obciążenie zmniejsza od razu', () => {
    const V = Z.createView(); const s = (kind, step) => ({ kind, step, dist: 0 })
    assert(V.update(s(null), 0, 0)); assert.strictEqual(V.now, 3)
    assert(V.update(s('collect', 'szukam drzew'), 0, 1000)); assert.strictEqual(V.now, 12)
    assert(!V.update(s('collect'), 0, 2000)); assert(!V.update(s('collect'), 0, 21000)); assert.strictEqual(V.now, 12)
    assert(!V.update(s('collect', 'szukam drzew'), 0, 21500), 'znowu szuka – odliczanie od nowa'); assert(!V.update(s('collect'), 0, 22500))
    assert(V.update(s('collect'), 0, 42600)); assert.strictEqual(V.now, 6)
    assert(V.update(s('collect', 'szukam drzew'), 0, 43000)); assert(V.update(s('collect', 'szukam drzew'), 70, 44000)); assert.strictEqual(V.now, 6); assert.strictEqual(V.why, 'obciążenie')
    assert(V.update(s('collect', 'szukam drzew'), 150, 45000)); assert.strictEqual(V.now, 4)
    assert(V.update(s('collect', 'szukam drzew'), 10, 46000)); assert.strictEqual(V.now, 12)
  })
  await T('sterownik: ustawienie i serwer to górna granica, wyłącznik wraca do stałego zasięgu', () => {
    const { BotRunner } = require('../../runner'); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zasieg-'))
    const cfg = Object.assign(require('../../defaults')(), {}); cfg.ai = Object.assign({}, cfg.ai, { bridgeDir: path.join(tmp, 'most') })
    const r = new BotRunner(() => cfg, { dataDir: tmp }); const sent = []; const brain = { cur: null, stepText: null }
    r.bot = { entity: { position: { x: 0, y: 64, z: 0 } }, settings: { viewDistance: 12 }, setSettings (o) { sent.push(o.viewDistance); Object.assign(this.settings, o) } }; r.c = { brain }; r._serverView = 10
    r._tickView(); assert.deepStrictEqual(sent, [3])
    brain.cur = { type: 'job', job: { kind: 'collect' } }; brain.stepText = 'szukam drzew dalej (96 bloków)'; r._tickView(); assert.strictEqual(sent.at(-1), 10, 'serwer pozwala na 10')
    cfg.server.viewDistance = 8; r.applyView(); assert.strictEqual(sent.at(-1), 8, 'ustawienie to górna granica'); assert.strictEqual(r.viewInfo().auto, 'szuka')
    brain.cur = { type: 'job', job: { kind: 'goto', args: { pos: [0, 64, 300] } } }; brain.stepText = null; r._tickView(); assert.strictEqual(r._view(), 8)
    cfg.server.viewDistance = 12; cfg.server.autoView = false; r._tickView(); assert.strictEqual(sent.at(-1), 10); assert.strictEqual(r.viewInfo().auto, null)
    r.bot = null; r.c = null; r.dispose()
  })
  console.log(`${ok} testów OK`); setTimeout(() => process.exit(), 100)
})()
