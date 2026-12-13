'use strict'
// Test na sucho modeli AI: myślenie (Claude API: budżet bez temperatury; OpenAI: reasoning_effort; Ollama: think),
// model zapasowy, „aplikacja Claude” w teście połączenia, prompt myśliciela (imię, właściciel, własne instrukcje).
const assert = require('assert')
const models = require('../../models')
const { systemPrompt } = require('../../thinker')
let ok = 0
const T = async (name, fn) => { try { await fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); process.exitCode = 1 } }
const okJson = JSON.stringify({ say: 'ok', ops: [], done: true })
function fake (reply) { const calls = []; global.fetch = async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return typeof reply === 'function' ? reply(url) : { ok: true, json: async () => reply } }; return calls }

;(async () => {
  await T('Claude API: myślenie z budżetem, bez temperatury', async () => {
    const calls = fake({ content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: okJson }] })
    await models.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', thinking: { enabled: true, level: 'low' } } }, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])
    assert.deepStrictEqual(calls[0].body.thinking, { type: 'enabled', budget_tokens: 1024 })
    assert.strictEqual(calls[0].body.temperature, undefined)
  })
  await T('OpenAI: reasoning_effort; Ollama: think', async () => {
    let calls = fake({ choices: [{ message: { content: okJson } }] })
    await models.ask({ ai: { provider: 'openai', model: 'x', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.reasoning_effort, 'high')
    calls = fake({ message: { content: okJson } })
    await models.ask({ ai: { provider: 'ollama', model: 'x', thinking: { enabled: true, level: 'high' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(calls[0].body.think, 'high')
  })
  await T('model zapasowy przejmuje, gdy główny padnie', async () => {
    const calls = fake((url) => url.includes('anthropic') ? { ok: false, status: 529, text: async () => 'overloaded' } : { ok: true, json: async () => ({ message: { content: okJson } }) })
    const r = await models.ask({ ai: { provider: 'anthropic', model: 'x', apiKey: 'k', fallback: { enabled: true, provider: 'ollama', model: 'gemma4:e4b' } } }, [{ role: 'user', content: 'u' }])
    assert.strictEqual(r.done, true); assert.strictEqual(calls[1].body.model, 'gemma4:e4b')
  })
  await T('test połączenia „aplikacja Claude” mówi, czy Claude słucha', async () => {
    await assert.rejects(models.testModel({ provider: 'claude-app', bridgeDir: '/tmp/nie-ma-takiego' }), /nie słucha/)
  })
  await T('prompt myśliciela: imię bota, właściciel, własne instrukcje, poziom myślenia', () => {
    const c = { bot: { username: 'Steve', version: '26.1' }, ownerName: () => 'Piotrek', JOBS: { collect: {}, build: {}, prim: {}, plan: {} } }
    const p = systemPrompt(c, { ai: { customPrompt: 'Mów jak pirat.', thinking: { enabled: true, level: 'high' } } })
    assert(p.includes('part of Steve') && p.includes('Owner: Piotrek') && p.includes('Mów jak pirat.') && p.includes('very carefully') && p.includes('collect, build'))
  })
  await T('myśliciel wykrywa pętlę: ten sam problem 3. raz (inne liczby) = stop i prośba o pomoc', () => {
    const { Thinker } = require('../../thinker')
    const th = Object.create(Thinker.prototype); th.problems = []
    assert(!th.looping('zbieram drewno: nie dochodzę do 10 64 3'))
    assert(!th.looping('zbieram drewno: nie dochodzę do 12 64 -3'))
    assert(th.looping('zbieram drewno: nie dochodzę do 11 65 4'))
    assert(!th.looping('inny problem'))
  })
  await T('kropka „Myślenie”: Ollama aktywna bez bota; gotowa tylko, gdy działa i ma model', async () => {
    const { Thinker } = require('../../thinker'); const models = require('../../models')
    assert(Thinker.activeFor({ provider: 'ollama', model: 'gemma4:12b' }), 'Ollama wybrana = myśliciel aktywny (także bez bota)')
    assert(!Thinker.activeFor({ provider: 'ollama', enabled: false }))
    const real = global.fetch
    global.fetch = async () => ({ json: async () => ({ models: [{ name: 'gemma4:12b' }, { name: 'qwen3:latest' }] }) })
    assert((await models.ready({ provider: 'ollama', model: 'gemma4:12b' })).ok)
    assert((await models.ready({ provider: 'ollama', model: 'qwen3' })).ok)
    const miss = await models.ready({ provider: 'ollama', model: 'llama9' }); assert(!miss.ok && /ollama pull llama9/.test(miss.why))
    global.fetch = async () => { throw new Error('ECONNREFUSED') }
    const off = await models.ready({ provider: 'ollama', model: 'gemma4:12b' }); assert(!off.ok && /nie odpowiada/.test(off.why))
    global.fetch = real
  })
  console.log(`\n${ok} testów OK`)
})()
