'use strict'
const assert = require('assert')
const fs = require('fs'); const os = require('os'); const path = require('path')
const { makeBot, flat, Vec3 } = require('./fake')
const U = require('../lib/util'); U.setOwner('Piotrek')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')); U.init(tmp)
const { createStore } = require('../lib/store')
const { createBrain } = require('../lib/brain')
const { createChat } = require('../lib/chat')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 } }

const bot = makeBot(); flat(bot, 8)
bot.pathfinder = { isMoving: () => false, setGoal: () => {} }
const log = []
const JOBS = {
  work: { label: (a) => 'praca ' + a.n, run: async (ctx, job, sig) => { job.cp.k = job.cp.k || 0; while (job.cp.k < job.args.n) { await U.wait(sig, 50); job.cp.k++ } log.push('done ' + job.args.n + ' k=' + job.cp.k); return { ok: true, say: 'Skończone ' + job.args.n } } },
  follow: { open: true, label: () => 'idę za tobą', run: async (ctx, job, sig) => { while (true) await U.wait(sig, 50) } },
  wait: { open: true, label: () => 'czekam', run: async (ctx, job, sig) => { while (true) await U.wait(sig, 50) } },
  bad: { label: () => 'zła', run: async () => ({ ok: false, why: 'brak kilofa' }) },
  ask: { label: () => 'rozwal dom', run: async (ctx, job, sig) => { if (!job.confirmed) ctx.brain.ask(job, 'Na pewno?'); return { ok: true } } }
}
let reflexOnce = false
function mk (store) {
  const chat = createChat(bot, store); chat.gap = 5
  const ctx = { bot, store, chat, world: {}, move: { stop: () => {} }, JOBS, situation: () => ({}), ownerEntity: () => null,
    instinct: { check: () => { if (reflexOnce) { reflexOnce = false; return { kind: 'walka', label: 'walczę z zombie', run: async () => { log.push('reflex'); await U.sleep(120) } } } return null } } }
  ctx.brain = createBrain(ctx)
  return ctx
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  let store = createStore(U.MEM)
  let ctx = mk(store); const B = ctx.brain
  await T('wiadomość zaczynająca się od ukośnika pozostaje czatem', async () => {
    const sent = (bot._said || []).length
    ctx.chat.say('/time set day', { raw: true })
    await sleep(20)
    assert.strictEqual(bot._said[sent], '„/time set day”')
  })
  await T('zadanie startuje, nowe polecenie je wyprzedza, potem samo wraca', async () => {
    const w = B.add('work', { n: 20 }, { by: 'bot-local' })
    await sleep(300); assert.strictEqual(B.cur.job.id, w.id)
    B.add('follow', {}, { by: 'bot-local' })
    await sleep(300); assert.strictEqual(B.cur.job.kind, 'follow'); assert.strictEqual(w.status, 'wstrzymane')
    assert(/wstrzymane: praca 20/.test(B.describe()), B.describe())
    B.cancel(j => j.kind === 'follow')
    await sleep(300); assert.strictEqual(B.cur.job.id, w.id, 'praca wróciła')
    assert(bot._said.some(s => /Wracam do: praca 20/.test(s)), 'mówi, że wraca')
    await sleep(1500); assert(log.includes('done 20 k=20'), 'postęp z punktu kontrolnego: ' + log)
    assert.strictEqual(B.get(w.id).status, 'gotowe')
  })
  await T('chodź i czekaj zastępują się (nie piętrzą)', async () => {
    B.add('follow', {}); B.add('wait', {}); await sleep(200)
    assert.strictEqual(B.jobs().filter(j => ['follow', 'wait'].includes(j.kind)).length, 1)
    B.cancel('all'); await sleep(200); assert.strictEqual(B.cur && B.cur.type, 'routine')
  })
  await T('stop kasuje wszystko, gotowe/anulowane nie wracają po restarcie', async () => {
    const a = B.add('work', { n: 100 }); const b = B.add('work', { n: 100 }); await sleep(200)
    B.cancel('all'); await sleep(200)
    assert.strictEqual(B.jobs().length, 0)
    B.stop(); store.flush()
    store = createStore(U.MEM); ctx = mk(store)
    await sleep(300)
    assert.strictEqual(ctx.brain.jobs().length, 0); assert.strictEqual(ctx.brain.cur.type, 'routine')
    assert(ctx.brain.history(10).some(h => h.id === a.id && h.status === 'anulowane'))
  })
  await T('przerwane zadanie wznawia się po restarcie od punktu kontrolnego', async () => {
    const B2 = ctx.brain
    const w = B2.add('work', { n: 30 }); await sleep(500)
    const k0 = w.cp.k; assert(k0 > 2)
    B2.stop(); store.flush()
    store = createStore(U.MEM); ctx = mk(store); await sleep(250)
    const j = ctx.brain.cur.job; assert(j && j.id === w.id, 'wznowione to samo id'); assert(j.cp.k >= k0, 'od miejsca ' + k0)
    ctx.brain.cancel('all'); await sleep(150)
  })
  await T('odruch przerywa zadanie, potem zadanie wraca', async () => {
    const B3 = ctx.brain
    const w = B3.add('work', { n: 15 }); await sleep(200)
    reflexOnce = true; await sleep(250)
    assert(log.includes('reflex'))
    await sleep(1200); assert.strictEqual(B3.get(w.id).status, 'gotowe')
  })
  await T('nieudane zadanie: mówi prawdę + zdarzenie do przemyślenia', async () => {
    const before = bot._said.length
    B3cur(); const j = ctx.brain.add('bad', {}, { by: 'bot-local' }); await sleep(300)
    assert.strictEqual(ctx.brain.get(j.id).status, 'nieudane')
    assert(bot._said.slice(before).some(s => /Nie wyszło: zła — brak kilofa/.test(s)), bot._said.slice(before))
    const ev = fs.readFileSync(U.EVENTS, 'utf8'); assert(/"type":"think"/.test(ev))
  })
  await T('pytanie „na pewno?”: czeka, tak = robi, inne zadania nie stoją', async () => {
    const j = ctx.brain.add('ask', {}); await sleep(300)
    assert.strictEqual(j.status, 'pyta'); assert(bot._said.includes('Na pewno?'))
    const w = ctx.brain.add('work', { n: 3 }); await sleep(500); assert.strictEqual(ctx.brain.get(w.id).status, 'gotowe')
    ctx.brain.answer(true); await sleep(300); assert.strictEqual(ctx.brain.get(j.id).status, 'gotowe')
  })
  await T('czat: jeden głos, bez dubli i bez „mózgów”', async () => {
    const C = ctx.chat; bot._said = []
    C.say('Przekazuję to Sonnetowi, zaraz będzie'); C.say('Hej'); C.say('Hej')
    await sleep(4000)
    assert(!bot._said.some(s => /sonnet|przekazuj/i.test(s)), JSON.stringify(bot._said))
    assert.strictEqual(bot._said.filter(s => s === 'Hej').length, 1)
  })
  await T('2.9: zdobywa przedmiot, wznawia ten sam krok i wykrywa powtórzenie warunku', async () => {
    U.useSettings(() => ({ lab: { goals29: true } }))
    let count = 0
    const attempts = []
    const { JOBS: realJobs } = require('../lib/jobs')
    ctx.brain.setJobs({ ...JOBS, plan: realJobs.plan })
    ctx.act = {
      count: () => count,
      obtain: async (sig, args, sub) => {
        assert.deepStrictEqual(sub.grants, {})
        assert.equal(sub.by, 'bot')
        attempts.push(args.item)
        count = args.count
        return { ok: true }
      },
      place: async () => ({ ok: false, why: 'brak desek', blocked: { kind: 'item', item: 'oak_planks' } })
    }
    const j = ctx.brain.add('plan', {
      steps: [{ do: 'say', text: 'Start planu 2.9' }, { do: 'have', item: 'oak_planks', count: 4 }]
    }, { by: 'bot-local' })
    await sleep(250)
    assert.equal(j.status, 'gotowe')
    assert.equal(j.cp.i, 2)
    assert.deepStrictEqual(attempts, ['oak_planks'])
    assert.equal(bot._said.filter(s => s === 'Start planu 2.9').length, 1)
    count = 0
    const loop = ctx.brain.add('plan', { steps: [{ do: 'place', item: 'oak_planks' }] }, { by: 'bot-local' })
    await sleep(250)
    assert.equal(loop.status, 'nieudane')
    assert.match(loop.result, /wyczerpałem próby/)
    assert.equal(attempts.length, 2)
  })
  await T('planer uzupełnia paliwo i wznawia próbę przetopienia', async () => {
    let count = 0
    let attempts = 0
    ctx.act.smelt = async () => ++attempts > 1 && count === 2 ? { ok: true } :
      { ok: false, why: 'nie mam paliwa', blocked: { kind: 'fuel', count: 2 } }
    ctx.act.obtain = async (sig, args, sub) => {
      assert.deepStrictEqual(args, { item: 'coal', count: 2 })
      assert.deepStrictEqual(sub.grants, {})
      count = args.count
      return { ok: true }
    }
    const j = ctx.brain.add('plan', { steps: [{ do: 'smelt', item: 'iron_ingot' }] }, { by: 'bot-local' })
    await sleep(250)
    assert.strictEqual(ctx.brain.get(j.id).status, 'gotowe')
    assert.strictEqual(attempts, 2)
  })
  ctx.brain.stop(); store.stop()
  console.log(`\n${ok} testów OK`); process.exit()
})()
function B3cur () {}
