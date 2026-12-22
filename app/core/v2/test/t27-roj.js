'use strict'
// 3.7: jeden system do 20 botów – limity, podział na wątki, zajęte drzewa i wspólna wiedza między wątkami
// i prawdziwy wątek z kilkoma botami (team-worker.js): wstaje, odpowiada, bot się wypisuje, wątek się zamyka.
const assert = require('assert')
const os = require('os')
const path = require('path')
const fs = require('fs')
const { maxExtra, threadsFor, createTeam, MAIN_EXTRA } = require('../../team')
const { createSync, createReplica } = require('../../wspolna-pamiec')
const K = require('../lib/kumple')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' ')) } }
const GB = 1073741824
const until = async (f, ms = 20000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 50)); return f() }

;(async () => {
  await T('limit botów zależy od pamięci, wątki od liczby botów i rdzeni', () => {
    assert.deepStrictEqual([4, 8, 16, 64].map(g => maxExtra({}, g * GB)), [4, 10, 19, 19])
    assert.strictEqual(threadsFor(3, 10), 0) // mała drużyna: wszystko w jednym wątku
    assert.strictEqual(threadsFor(4, 10), 1); assert.strictEqual(threadsFor(10, 10), 2); assert.strictEqual(threadsFor(19, 10), 4)
    assert.strictEqual(threadsFor(19, 4), 1) // słaby procesor: jeden dodatkowy wątek
  })

  await T('kumple: zajęcia i prośby płyną do innego wątku, zwolnione znikają', () => {
    K.reset(); const out = []
    K.link((m) => out.push(m))
    K.claim('10,64,10', 'Bot_1')
    assert.strictEqual(out[0].op, 'claim')
    K.claims.clear(); K.apply(out[0]) // drugi wątek: świeża kopia
    assert(K.claimedByOther('10,64,10', 'Bot_2'), 'drzewo zajęte przez Bot_1 widzi też Bot_2')
    assert(!K.claimedByOther('10,64,10', 'Bot_1'))
    K.release('10,64,10', 'Bot_1'); assert.strictEqual(out[1].op, 'release')
    K.apply(out[0]); K.apply(out[1]); assert(!K.claimedByOther('10,64,10', 'Bot_2'))
    K.want('Bot_1', 'Claude', { oak_planks: 20 }); const w = out[2]; K.wants.clear(); K.apply(w)
    assert.strictEqual(K.wantsFor('claude')[0].items.oak_planks, 20); K.unwant('Bot_1', 'Claude'); assert.strictEqual(K.wantsFor('Claude').length, 0)
    K.setLocal([{ nick: 'Claude', leader: true }, { nick: 'Bot_1' }])
    const snap = K.snapshot(); K.setLocal([]); K.apply(snap); assert(K.isLocal('bot_1') && K.isLocal('Claude'))
    K.apply({ op: 'lead', pos: [1, 64, 2] }); assert.strictEqual(K.leaderPos().x, 1)
    K.link(null)
  })

  await T('wspólna wiedza: zmiana w jednym wątku pojawia się w drugim, w tym samym obiekcie', async () => {
    const A = { budowle: { list: [{ id: 'b1', name: 'dom', progress: '1/10' }] }, miejsca: { named: {}, chests: {}, furnaces: {}, spots: [] }, szlaki: { list: [] }, znane: { cols: {} }, magazyn: { skrzynie: {}, zguby: {} } }
    let R; const a = createSync({ docs: (n) => A[n], send: (p) => R.sync.apply(JSON.parse(JSON.stringify(p))), wait: 10 })
    for (const n of Object.keys(A)) a.watch(n)
    R = createReplica({ dir: '/x', docs: JSON.parse(JSON.stringify(A)), send: (p) => a.apply(JSON.parse(JSON.stringify(p))) })
    const mineA = A.budowle.list[0]; const mineB = R.get('budowle').list[0]
    mineA.progress = '5/10'; a.changed('budowle'); await until(() => mineB.progress === '5/10', 2000); assert.strictEqual(mineB.progress, '5/10')
    R.get('miejsca').chests['1,2,3'] = { items: { oak_log: 3 } }; R.mark('miejsca'); await until(() => A.miejsca.chests['1,2,3'], 3000); assert.strictEqual(A.miejsca.chests['1,2,3'].items.oak_log, 3)
    // obaj zmieniają naraz co innego – nic nie ginie
    A.budowle.list.push({ id: 'b2', name: 'szopa' }); a.changed('budowle'); mineB.name = 'dom Piotrka'; R.mark('budowle')
    await until(() => mineA.name === 'dom Piotrka' && R.get('budowle').list.length === 2, 3000)
    assert.strictEqual(mineA.name, 'dom Piotrka'); assert.strictEqual(R.get('budowle').list.length, 2); assert.strictEqual(R.get('budowle').list[0], mineB)
    delete A.miejsca.chests['1,2,3']; a.changed('miejsca'); await until(() => !R.get('miejsca').chests['1,2,3'], 2000); assert(!R.get('miejsca').chests['1,2,3'])
    a.stop(); R.stop()
  })

  await T('7 pomocników: 3 w wątku głównego, 4 w osobnym; wątek odpowiada, oddaje bota i się zamyka', async () => {
    const EventEmitter = require('events')
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roj-'))
    const base = Object.assign(require('../../defaults')(), { server: { host: '127.0.0.1', port: 1, version: 'auto', viewDistance: 8 } })
    base.bot = Object.assign(base.bot, { username: 'Claude', owner: 'Piotrek', auth: 'offline' }); base.ai = Object.assign(base.ai, { enabled: false, bridgeDir: path.join(dataDir, 'most') })
    base.team = { sameSettings: true, bots: Array.from({ length: 7 }, (_, i) => ({ username: 'Bot_' + (i + 1), mode: 'razem' })) }
    const fake = () => Object.assign(new EventEmitter(), { state: 'offline', bot: null, wanted: false, c: null, start () {}, stop () {}, dispose () {}, _prepare () {}, say () {}, onSuspend () {}, onResume () {} })
    const main = fake(); const logs = []
    const team = createTeam({ S: () => base, main, send: (ev, d) => logs.push([ev, d]), makeRunner: fake, stagger: 10, dataDir })
    try {
      const M = [...team.members.values()]
      assert.strictEqual(M.filter(m => !m.raw.remote).length, MAIN_EXTRA); assert.strictEqual(M.filter(m => m.raw.remote).length, 4)
      assert.strictEqual(team.groups().length, 1, 'cztery boty mieszczą się w jednym wątku')
      const r = M.find(m => m.nick === 'Bot_5').raw
      const st = await r.ask('status'); assert(st && st.state, 'status z wątku: ' + JSON.stringify(st) + JSON.stringify(logs.slice(-3)))
      assert(/Bot_5/.test(r.botDir || ''), 'własny folder bota: ' + r.botDir)
      const g = team.groups()[0]; assert((await g.stats()).mem.rss > 0)
      base.team.bots = base.team.bots.slice(0, 6); team.sync(); assert.strictEqual(g.bots.size, 3); assert.strictEqual(g.dead, false)
      base.team.bots = base.team.bots.slice(0, 3); team.sync(); assert(await until(() => g.dead, 6000), 'pusty wątek się zamyka')
      assert(!logs.some(l => /padł|wątek:/.test(String(l[1]))), JSON.stringify(logs.filter(l => /wątek/.test(String(l[1])))))
    } finally { team.dispose() }
  })

  console.log(`${ok} testów OK`)
  setTimeout(() => process.exit(), 200)
})()
