'use strict'
// 3.7: teren wspólny między wątkami – prawdziwe wątki, prawdziwy format chunka 26.1.
const assert = require('assert')
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads')
const TW = require('../lib/teren-wspolny')
const reg = require('prismarine-registry')('26.1')
const Chunk = require('prismarine-chunk')(reg)
const W = '127.0.0.1:1|overworld'
const P = (x, y, z) => ({ x, y, z })

if (!isMainThread) {
  const S = TW.open(workerData.g, 1); const cols = new Map()
  parentPort.on('message', (m) => {
    let r = null
    if (m.op === 'take') { const c = S.take(W, m.x, m.z, Chunk); if (c) cols.set(m.x + ',' + m.z, c); r = !!c }
    if (m.op === 'read') r = cols.get(m.x + ',' + m.z).getBlockStateId(m.p)
    if (m.op === 'set') { cols.get(m.x + ',' + m.z).setBlockStateId(m.p, m.v); r = true }
    if (m.op === 'sum') { const c = cols.get(m.x + ',' + m.z); let s = 0; for (let y = -64; y < 320; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) s = (s * 31 + c.getBlockStateId(P(x, y, z)) + c.getBiome(P(x, y, z))) >>> 0; r = s }
    if (m.op === 'pal') r = cols.get(m.x + ',' + m.z).sections[m.s].palette
    if (m.op === 'drop') { S.drop(W, m.x, m.z); r = true }
    if (m.op === 'busy') { // wątek bierze i oddaje w kółko (sprawdzenie zamka)
      let n = 0; const t0 = Date.now(); while (Date.now() - t0 < 1200) { for (let i = 0; i < 40; i++) { const c = S.take(W, i, 7, Chunk); if (c) { if (c.getBlockStateId(P(1, 0, 1)) !== 100 + i) { r = 'zła kolumna ' + i; break } n++ } S.drop(W, i, 7) } if (r) break } r = r || n
    }
    parentPort.postMessage({ id: m.id, r })
  })
  parentPort.postMessage({ ready: true })
} else {
  let ok = 0
  const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { process.exitCode = 1; console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' ')) } }
  const real = (seed) => { // chunk jak z serwera: teren, rudy, warstwa bardzo różnorodna; zapisany i wczytany z pakietu
    const c = new Chunk({ minY: -64, worldHeight: 384 }); let r = seed
    const rnd = (n) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) % n }
    for (let y = -64; y < 80; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) c.setBlockStateId(P(x, y, z), y < 0 ? 1 : y < 16 ? 1 + rnd(400) : y < 64 ? 1 + rnd(9) : rnd(3))
    c.setBlockStateId(P(1, 0, 1), 100 + seed)
    for (let y = -64; y < 320; y += 4) c.setBiome(P(0, y, 0), (seed + y + 64) % 40)
    const d = new Chunk({ minY: -64, worldHeight: 384 }); d.load(c.dump()); return d
  }
  const sum = (c) => { let s = 0; for (let y = -64; y < 320; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) s = (s * 31 + c.getBlockStateId(P(x, y, z)) + c.getBiome(P(x, y, z))) >>> 0; return s }
  ;(async () => {
    const g = TW.create({ cols: 64, slots: 700 }); const S = TW.open(g, 0)
    const w = new Worker(__filename, { workerData: { g } }); let id = 0; const wait = new Map()
    await new Promise(resolve => w.on('message', (m) => { if (m.ready) return resolve(); wait.get(m.id)(m.r); wait.delete(m.id) }))
    const ask = (m) => new Promise(r => { const i = ++id; wait.set(i, r); w.postMessage(Object.assign({ id: i }, m)) })
    const col = real(5); const before = sum(col)
    await T('zapis do wspólnej pamięci nie zmienia ani jednego bloku i biomu', () => { assert(S.put(W, 3, -4, col)); assert.strictEqual(sum(col), before) })
    await T('drugi wątek widzi tę samą kolumnę, blok w blok', async () => { assert.strictEqual(await ask({ op: 'take', x: 3, z: -4 }), true); assert.strictEqual(await ask({ op: 'sum', x: 3, z: -4 }), before) })
    await T('inny świat i inny chunk: nic nie dostaje', async () => { assert.strictEqual(await ask({ op: 'take', x: 3, z: 4 }), false); assert.strictEqual(S.take('inny|overworld', 3, -4, Chunk), null) })
    await T('zmiana bloku w jednym wątku jest w drugim (także nowy rodzaj bloku w spisie sekcji)', async () => {
      col.setBlockStateId(P(2, 40, 2), 4321); assert.strictEqual(await ask({ op: 'read', x: 3, z: -4, p: P(2, 40, 2) }), 4321)
      assert((await ask({ op: 'pal', x: 3, z: -4, s: 6 })).includes(4321), 'spis sekcji')
      await ask({ op: 'set', x: 3, z: -4, p: P(9, 41, 9), v: 77 }); assert.strictEqual(col.getBlockStateId(P(9, 41, 9)), 77); assert(col.sections[6].palette.includes(77))
      assert.strictEqual(col.sections[4].palette, undefined) // y 0–15: ponad 64 rodzaje – „może być wszystko”
    })
    await T('sekcja z samego powietrza: postawiony blok działa, gdy każdy wątek dostanie zmianę z serwera', async () => {
      col.setBlockStateId(P(0, 200, 0), 9); await ask({ op: 'set', x: 3, z: -4, p: P(0, 200, 0), v: 9 })
      assert.strictEqual(col.getBlockStateId(P(0, 200, 0)), 9); assert.strictEqual(await ask({ op: 'read', x: 3, z: -4, p: P(0, 200, 0) }), 9)
    })
    await T('kolumna znika dopiero, gdy puszczą ją oba wątki', async () => {
      S.drop(W, 3, -4); assert.strictEqual(S.stats().kolumn, 1); assert(S.take(W, 3, -4, Chunk), 'trzyma ją drugi wątek')
      S.drop(W, 3, -4); await ask({ op: 'drop', x: 3, z: -4 }); const s = S.stats(); assert.strictEqual(s.kolumn, 0); assert.strictEqual(s.kratek, 0)
    })
    await T('brak miejsca: zostaje własna kopia, nic się nie psuje', () => {
      const g2 = TW.create({ cols: 2, slots: 5 }); const S2 = TW.open(g2, 0); const c = real(1); const b = sum(c)
      assert.strictEqual(S2.put(W, 0, 0, c), false); assert.strictEqual(sum(c), b); assert.strictEqual(S2.stats().kratek, 0)
    })
    await T('dwa wątki biorą i oddają naraz – zawsze właściwa kolumna, na końcu pusto', async () => {
      const src = []; for (let i = 0; i < 40; i++) src.push(real(i).dump())
      const mk = (i) => { const c = new Chunk({ minY: -64, worldHeight: 384 }); c.load(src[i]); return c }
      const p = ask({ op: 'busy' }); const t0 = Date.now(); let n = 0; let bad = null
      while (Date.now() - t0 < 1000) { for (let i = 0; i < 40; i++) { const c = mk(i); S.put(W, i, 7, c); if (c.getBlockStateId(P(1, 0, 1)) !== 100 + i) bad = i; n++ } await new Promise(r => setImmediate(r)); for (let i = 0; i < 40; i++) S.drop(W, i, 7) }
      const r = await p; assert.strictEqual(bad, null); assert.strictEqual(typeof r, 'number', r); assert(r > 0 && n > 0)
      const s = S.stats(); assert.strictEqual(s.kolumn, 0, JSON.stringify(s)); assert.strictEqual(s.kratek, 0, JSON.stringify(s))
    })
    await T('wątek padł: jego kolumny zwalnia główny', async () => {
      assert(S.put(W, 1, 1, real(2))); assert.strictEqual(await ask({ op: 'take', x: 1, z: 1 }), true); S.drop(W, 1, 1); assert.strictEqual(S.stats().kolumn, 1)
      await w.terminate(); S.dropThread(1); assert.strictEqual(S.stats().kolumn, 0)
    })
    await T('szybciej niż rozpakowanie', () => {
      const raw = real(3).dump(); const g3 = TW.create({ cols: 8, slots: 200 }); const A = TW.open(g3, 0); const B = TW.open(g3, 1)
      const c = new Chunk({ minY: -64, worldHeight: 384 }); c.load(raw); A.put(W, 0, 0, c)
      let t = process.hrtime.bigint(); for (let i = 0; i < 60; i++) { const q = new Chunk({ minY: -64, worldHeight: 384 }); q.load(raw) } const load = Number(process.hrtime.bigint() - t) / 60e6
      t = process.hrtime.bigint(); for (let i = 0; i < 60; i++) B.take(W, 0, 0, Chunk); const take = Number(process.hrtime.bigint() - t) / 60e6
      console.log(`    rozpakowanie ${load.toFixed(2)} ms, wzięcie gotowej ${take.toFixed(2)} ms`)
      assert(take < load * 2, 'branie gotowej nie może być dużo wolniejsze')
    })
    console.log(`${ok} testów OK`); process.exit()
  })()
}
