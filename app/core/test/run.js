'use strict'
// Testy logiki bota bez serwera Minecrafta: atrapa bota na prawdziwych danych 26.1.2 + udawana Ollama.
// Uruchom: npm test

const http = require('http')
const assert = require('assert')
const { Vec3 } = require('vec3')
const registry = require('prismarine-registry')('26.1.2')
const { Recipe } = require('prismarine-recipe')(registry)

let passed = 0
const results = []
async function test (name, fn) {
  try { await fn(); passed++; results.push(`  ✔ ${name}`) } catch (e) { results.push(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`) }
}

function fakeBot (invInit = {}) {
  const inv = {}
  for (const [n, c] of Object.entries(invInit)) inv[registry.itemsByName[n].id] = c
  const chat = []
  const items = () => Object.entries(inv).filter(([, c]) => c > 0).map(([id, c]) => ({ type: +id, name: registry.items[id].name, count: c }))
  let table = null
  const bot = {
    registry, username: 'Claude', chat: (m) => chat.push(m), _chat: chat, _inv: inv,
    entity: { position: new Vec3(0.5, 64, 0.5), isInWater: false, isInLava: false }, entities: {}, players: { Piotrek: { username: 'Piotrek' }, Kolega: { username: 'Kolega' }, Obcy: { username: 'Obcy' } },
    health: 20, food: 20, time: { isDay: true, timeOfDay: 6000 }, heldItem: null,
    inventory: { items, slots: [], emptySlotCount: () => 30 },
    blockAt: (p) => table && p.equals(table) ? { name: 'crafting_table', position: p } : { name: p.y < 64 ? 'grass_block' : 'air', boundingBox: p.y < 64 ? 'block' : 'empty', position: p },
    findBlock: () => (table ? { position: table } : null), findBlocks: () => [],
    equip: async () => {}, consume: async () => { bot.food = 20 },
    placeBlock: async (ref, f) => { table = ref.position.plus(f); inv[registry.itemsByName.crafting_table.id]-- },
    recipesAll: (id, m, t) => Recipe.find(id).filter(r => !r.requiresTable || t),
    craft: async (r, times, t) => {
      if (r.requiresTable && !t) throw new Error('brak stołu')
      for (const d of r.delta) { inv[d.id] = (inv[d.id] || 0) + d.count * times; if (inv[d.id] < 0) throw new Error('ujemne ' + registry.items[d.id].name) }
    },
    pathfinder: { stop () {}, setGoal () {}, setMovements () {}, goto: async () => {}, bestHarvestTool: () => null },
    clearControlStates () {}, setControlState () {}, isABed: () => false, lookAt: async () => {}
  }
  return bot
}

const cfg = {
  bot: { owner: 'Piotrek', obeyOthers: false },
  ai: { enabled: true, ollamaUrl: 'http://localhost:11599', model: 'test', maxRounds: 4 },
  behavior: { defaultMode: 'stay', followDistance: 3, defendOwner: true, autoEat: true, autoArmor: false, suggestions: true, suggestionCooldownSec: 0, chatPrefix: ['claude', '!'] }
}
const memStub = () => ({ data: { places: {}, beds: [], chests: [], notes: [], todo: [] }, summary: () => ({}), save () {}, rememberPos () {}, setPlace () {}, getPlace: () => null, addTodo (t) { this.data.todo.push({ text: t }) } })
const quietLog = { info () {}, warn () {}, error () {}, debug () {} }
const waitFor = async (cond, ms = 3000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise(r => setTimeout(r, 20)); assert.ok(cond(), 'warunek nie spełniony w czasie') }

;(async () => {
  const K = require('../lib/knowledge')
  const chat = require('../lib/chat')
  const { SKILLS } = require('../lib/skills')
  const { CancelToken } = require('../lib/util')
  const ctxOf = (bot) => ({ bot, cfg, memory: memStub(), log: quietLog, say: (t) => bot._chat.push(t), token: new CancelToken() })

  await test('tłumaczenie polskich nazw', () => {
    assert.strictEqual(K.translateItem('żelazny kilof'), 'iron_pickaxe')
    assert.strictEqual(K.translateItem('drewna'), '*_log')
    assert.strictEqual(K.translateItem('stół'), 'crafting_table')
  })

  await test('parser czatu', () => {
    const P = ['claude', '!']
    assert.deepStrictEqual(chat.parse('Claude, zbierz 10 drewna', P), { type: 'skill', skill: 'collect', args: { block: '*_log', count: 10 } })
    assert.strictEqual(chat.parse('hej', P), null)
    assert.strictEqual(chat.parse('Claude zbuduj schron', P).type, 'ai')
    assert.strictEqual(chat.parse('tak', P).yes, true)
  })

  await test('crafting: kilof drewniany z samych kłód (stół robi sam)', async () => {
    const bot = fakeBot({ spruce_log: 3 })
    await SKILLS.craft(ctxOf(bot), { item: 'drewniany kilof' })
    assert.strictEqual(bot.inventory.items().find(i => i.name === 'wooden_pickaxe').count, 1)
  })

  await test('crafting: pochodnie z węgla i kłody', async () => {
    const bot = fakeBot({ oak_log: 1, coal: 2 })
    await SKILLS.craft(ctxOf(bot), { item: 'pochodnie', count: 8 })
    assert.ok(bot.inventory.items().find(i => i.name === 'torch').count >= 8)
  })

  await test('crafting: brak materiałów = jasny komunikat', async () => {
    const bot = fakeBot({})
    await assert.rejects(() => SKILLS.craft(ctxOf(bot), { item: 'stick', count: 4 }), /drewna/)
  })

  await test('jedzenie: wybiera najlepsze, pomija zgniłe mięso', async () => {
    const bot = fakeBot({ rotten_flesh: 5, bread: 1, cooked_beef: 2 })
    bot.food = 10
    let eaten = null
    bot.equip = async (it) => { eaten = it.name }
    await SKILLS.eat(ctxOf(bot))
    assert.strictEqual(eaten, 'cooked_beef')
  })

  await test('potrzeby: bez kilofa z drewnem proponuje kilof', () => {
    const needs = require('../lib/needs')
    const bot = fakeBot({ oak_log: 4, bread: 10 })
    const top = needs.assess(ctxOf(bot))[0]
    assert.strictEqual(top.id, 'pickaxe')
    assert.strictEqual(top.job.args.item, 'wooden_pickaxe')
  })

  await test('instynkt: creeper blisko = ucieczka', () => {
    const instincts = require('../lib/instincts')
    const bot = fakeBot({})
    bot.entities = { 1: { name: 'creeper', position: new Vec3(3, 64, 0), isValid: true } }
    assert.strictEqual(instincts.check(ctxOf(bot)).name, 'creeper')
  })

  await test('instynkt: zombie blisko i mało życia = ucieczka, dużo życia = walka', () => {
    const instincts = require('../lib/instincts')
    const bot = fakeBot({})
    bot.entities = { 1: { name: 'zombie', position: new Vec3(4, 64, 0), isValid: true } }
    assert.strictEqual(instincts.check(ctxOf(bot)).name, 'walka')
    bot.health = 5
    assert.strictEqual(instincts.check(ctxOf(bot)).name, 'ucieczka')
  })

  await test('mózg: polecenie z czatu wykonuje crafting i odpowiada', async () => {
    const { Brain } = require('../lib/brain')
    const bot = fakeBot({ birch_log: 2 })
    const brain = new Brain(bot, cfg, memStub(), quietLog)
    brain.onChat('Piotrek', 'Claude, zrób 4 patyki')
    await waitFor(() => !brain.job)
    while (brain.chatQueue.length) brain._flushChat()
    assert.ok(bot.inventory.items().find(i => i.name === 'stick'))
    assert.ok(bot._chat.some(m => /zrobiłem/i.test(m)), 'brak odpowiedzi: ' + bot._chat.join(' | '))
  })

  await test('mózg: obcy gracz nie może wydawać poleceń', () => {
    const { Brain } = require('../lib/brain')
    const bot = fakeBot({})
    const brain = new Brain(bot, cfg, memStub(), quietLog)
    brain.onChat('Obcy', 'Claude, daj mi wszystko')
    assert.strictEqual(brain.job, null)
  })

  await test('mózg: z obeyOthers kolega też może prosić, a bot idzie za nim', async () => {
    const { Brain } = require('../lib/brain')
    const bot = fakeBot({ birch_log: 2 })
    const brain = new Brain(bot, { ...cfg, bot: { ...cfg.bot, obeyOthers: true } }, memStub(), quietLog)
    brain.onChat('Kolega', 'Claude, za mną')
    assert.strictEqual(brain.leader, 'Kolega')
    brain.onChat('Kolega', 'Claude, zrób 4 patyki')
    await waitFor(() => !brain.job)
    assert.ok(bot.inventory.items().find(i => i.name === 'stick'))
    brain.onChat('Kolega', 'Claude, nie pilnuj')
    while (brain.chatQueue.length) brain._flushChat()
    assert.ok(bot._chat.some(m => /tylko Piotrek/.test(m)), 'kolega nie powinien zmieniać obrony')
  })

  await test('mózg: sugestia + „tak” uruchamia zadanie', async () => {
    const { Brain } = require('../lib/brain')
    const bot = fakeBot({ oak_log: 4, bread: 10 })
    const brain = new Brain(bot, cfg, memStub(), quietLog)
    brain._suggestTick()
    assert.ok(brain.pending && brain.pending.id === 'pickaxe')
    brain.onChat('Piotrek', 'tak')
    await waitFor(() => !brain.job)
    assert.ok(bot.inventory.items().find(i => i.name === 'wooden_pickaxe'))
  })

  await test('mózg: odruch przerywa zadanie, a potem bot do niego wraca', async () => {
    const { Brain, P } = require('../lib/brain')
    const bot = fakeBot({})
    const brain = new Brain(bot, cfg, memStub(), quietLog)
    let runs = 0
    brain.run({ name: 'długie zadanie', priority: P.COMMAND, quiet: true, fn: async (ctx) => { runs++; for (let i = 0; i < 40; i++) { ctx.token.check(); await new Promise(r => setTimeout(r, 25)) } } })
    const creeper = { name: 'creeper', position: new Vec3(2, 64, 0), isValid: true }
    bot.entities = { 1: creeper }
    brain._instinctTick()
    assert.ok(brain.job.name.startsWith('odruch'))
    bot.entities = {}
    creeper.isValid = false // creeper zniknął
    await waitFor(() => runs === 2, 4000)
  })

  // udawana Ollama: najpierw zły JSON, potem plan, potem koniec
  let calls = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      calls++
      const content = calls === 1 ? 'to nie json'
        : calls === 2 ? JSON.stringify({ thought: 'Zrobię deski', actions: [{ skill: 'craft', item: 'oak_planks', count: 4 }], done: false })
          : JSON.stringify({ thought: 'Gotowe, mam deski', actions: [{ skill: 'say', text: 'Mam deski!' }], done: true })
      res.end(JSON.stringify({ message: { content } }))
    })
  })
  await new Promise(r => server.listen(11599, r))

  await test('AI: pętla z modelem (zły JSON, plan, wyniki, koniec)', async () => {
    const llm = require('../lib/llm')
    const bot = fakeBot({ oak_log: 1 })
    const ctx = ctxOf(bot)
    const r = await llm.runTask(ctx, 'zrób deski', SKILLS, () => {})
    assert.ok(r.ok, r.text)
    assert.strictEqual(bot.inventory.items().find(i => i.name === 'oak_planks').count, 4)
    assert.ok(bot._chat.includes('Mam deski!'))
  })
  server.close()

  console.log(results.join('\n'))
  console.log(`\n${passed}/${results.length} testów zaliczonych`)
  process.exit(passed === results.length ? 0 : 1)
})()
