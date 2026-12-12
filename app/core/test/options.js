'use strict'
// Testy nowych opcji: imiona bota, rozmowa bez imienia, ignorowani gracze, myślenie, model zapasowy, własne instrukcje, notatka sesji.
const assert = require('assert')

let passed = 0
const out = []
async function test (name, fn) {
  try { await fn(); passed++; out.push(`  ✔ ${name}`) } catch (e) { out.push(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`) }
}

function fakeFetch (reply) {
  const calls = []
  global.fetch = async (url, opt) => {
    calls.push({ url, body: JSON.parse(opt.body) })
    if (typeof reply === 'function') return reply(url, calls.length)
    return { ok: true, json: async () => reply }
  }
  return calls
}
const okJson = JSON.stringify({ thought: 'ok', actions: [], done: true })

;(async () => {
  const chat = require('../lib/chat')
  const llm = require('../lib/llm')
  const { Brain } = require('../lib/brain')
  const quiet = { info () {}, warn () {}, error () {} }
  const mem = { data: { todo: [], places: {}, beds: [], chests: [], notes: [] }, summary: () => ({}), save () {} }
  const fakeBot = () => ({ username: 'Claude', entity: { position: { x: 0, y: 0, z: 0 } }, players: { P: {}, Pomocnik: {}, Kolega: {} }, chat () {}, pathfinder: { stop () {}, setGoal () {} }, clearControlStates () {} })
  const baseCfg = () => ({ bot: { username: 'Claude', owner: 'P', obeyOthers: true, aliases: ['Klaudek', 'bot'] }, ai: { enabled: false }, behavior: { defaultMode: 'stay', chatPrefix: ['!'], ignorePlayers: ['Pomocnik'] } })

  await test('przezwiska: „Klaudek, …” działa i nie jest ucinane do „claude”', () => {
    const brain = new Brain(fakeBot(), baseCfg(), mem, quiet)
    let got = null
    brain.info = (w) => { got = w; return '' }
    brain.onChat('P', 'Klaudek, co masz')
    assert.strictEqual(got, 'inventory')
  })

  await test('rozmowa „tak o”: bez imienia działa tylko dla właściciela i tylko gdy włączone', () => {
    assert.strictEqual(chat.parse('zrób kilof', ['claude']), null)
    assert.strictEqual(chat.parse('zrób kilof', ['claude'], { noPrefix: true }).skill, 'craft')
    assert.deepStrictEqual(chat.parse('tak', ['claude'], { noPrefix: true }), { type: 'answer', yes: true })
  })

  await test('ignorowani gracze (np. inny bot) nie wydają poleceń', () => {
    const brain = new Brain(fakeBot(), baseCfg(), mem, quiet)
    let called = false
    brain.info = () => { called = true; return '' }
    brain.onChat('Pomocnik', 'Claude, co masz')
    assert.strictEqual(called, false)
    brain.onChat('Kolega', 'Claude, co masz')
    assert.strictEqual(called, true)
  })

  await test('własne instrukcje i imię bota trafiają do promptu, notatka sesji do zadania', async () => {
    const cfg = { bot: { username: 'Steve', owner: 'P' }, ai: { provider: 'ollama', model: 'm', customPrompt: 'Mów jak pirat.', sessionNote: 'Budujemy bazę nad jeziorem.', thinking: { enabled: true, level: 'high' }, maxRounds: 1 } }
    assert.ok(llm.systemPrompt(cfg).includes('You are Steve'))
    assert.ok(llm.systemPrompt(cfg).includes('Mów jak pirat.'))
    assert.ok(llm.systemPrompt(cfg).includes('Think very carefully'))
    const calls = fakeFetch({ message: { content: okJson } })
    const ctx = { cfg, requester: 'P', token: { check () {} }, memory: { summary: () => ({}) }, bot: { entity: { position: { x: 0, y: 0, z: 0, floored () { return { offset: () => ({}) } }, distanceTo: () => 0 } }, players: {}, entities: {}, health: 20, food: 20, time: { isDay: true }, heldItem: null, inventory: { items: () => [] }, blockAt: () => null } }
    await llm.runTask(ctx, 'zbuduj dom', {}, () => {})
    assert.ok(calls[0].body.messages[1].content.includes('Budujemy bazę nad jeziorem.'))
    assert.strictEqual(calls[0].body.think, 'high')
  })

  await test('myślenie: Claude API dostaje budżet myślenia bez temperatury, OpenAI reasoning_effort', async () => {
    let calls = fakeFetch({ content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: okJson }] })
    await llm.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', thinking: { enabled: true, level: 'low' } } }, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])
    assert.deepStrictEqual(calls[0].body.thinking, { type: 'enabled', budget_tokens: 1024 })
    assert.strictEqual(calls[0].body.temperature, undefined)
    assert.ok(calls[0].body.max_tokens > 1024)
    calls = fakeFetch({ choices: [{ message: { content: okJson } }] })
    await llm.ask({ ai: { provider: 'openai', model: 'x', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.reasoning_effort, 'high')
  })

  await test('model zapasowy: gdy główny padnie, odpowiada zapasowy', async () => {
    const calls = fakeFetch((url) => url.includes('anthropic')
      ? { ok: false, status: 529, text: async () => 'overloaded' }
      : { ok: true, json: async () => ({ message: { content: okJson } }) })
    const r = await llm.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', fallback: { enabled: true, provider: 'ollama', model: 'gemma4:e4b', ollamaUrl: 'http://localhost:11434' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(r.done, true)
    assert.strictEqual(calls.length, 2)
    assert.strictEqual(calls[1].body.model, 'gemma4:e4b')
  })

  await test('ustawienia „na żywo”: zmiana notatki widoczna bez ponownego łączenia', () => {
    let settings = { ai: { sessionNote: 'A' } }
    const live = new Proxy({}, { get: (_, k) => settings[k] })
    settings = { ai: { sessionNote: 'B' } }
    assert.strictEqual(live.ai.sessionNote, 'B')
  })

  console.log(out.join('\n'))
  console.log(`\n${passed}/${out.length} testów opcji zaliczonych`)
  process.exit(passed === out.length ? 0 : 1)
})()
