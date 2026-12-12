'use strict'
// Testy: dostawcy modeli (OpenAI-zgodny, Anthropic, aplikacja Claude przez most) i lista zadań.
const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')
const assert = require('assert')
const { execFileSync, spawn } = require('child_process')

let passed = 0
const out = []
async function test (name, fn) {
  try { await fn(); passed++; out.push(`  ✔ ${name}`) } catch (e) { out.push(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`) }
}

;(async () => {
  const llm = require('../lib/llm')
  const answer = JSON.stringify({ thought: 'ok', actions: [], done: true, ok: true, msg: 'Cześć!' })

  // atrapa serwera: OpenAI /chat/completions i Anthropic-podobna odpowiedź
  let seen = null
  const srv = http.createServer((req, res) => {
    let b = ''
    req.on('data', d => { b += d })
    req.on('end', () => {
      seen = { url: req.url, headers: req.headers, body: JSON.parse(b) }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content: 'Oto plan: ' + answer } }] }))
    })
  })
  await new Promise(r => srv.listen(11611, r))

  await test('OpenAI-zgodne API: klucz w nagłówku, JSON wyciągnięty z tekstu', async () => {
    const r = await llm.testModel({ provider: 'openai', baseUrl: 'http://localhost:11611/v1', apiKey: 'sk-test', model: 'x' })
    assert.ok(r.ok)
    assert.strictEqual(seen.url, '/v1/chat/completions')
    assert.strictEqual(seen.headers.authorization, 'Bearer sk-test')
  })

  await test('Anthropic: system osobno, wiadomości bez roli system', () => {
    // sprawdzamy budowę zapytania bez sieci: podmieniamy fetch
    const orig = global.fetch
    let body = null
    let headers = null
    global.fetch = async (url, opt) => { body = JSON.parse(opt.body); headers = opt.headers; return { ok: true, json: async () => ({ content: [{ type: 'text', text: answer }] }) } }
    return llm.ask({ ai: { provider: 'anthropic', apiKey: 'k', model: 'claude-haiku-5-5' } }, [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }])
      .then((r) => {
        global.fetch = orig
        assert.strictEqual(r.ok, true)
        assert.strictEqual(body.system, 'S')
        assert.deepStrictEqual(body.messages, [{ role: 'user', content: 'U' }])
        assert.strictEqual(headers['x-api-key'], 'k')
      })
  })
  srv.close()

  await test('Aplikacja Claude: bez słuchającego Claude\'a jasny komunikat', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'most-'))
    await assert.rejects(() => llm.ask({ ai: { provider: 'claude-app', bridgeDir: dir } }, [{ role: 'user', content: 'x' }]), /nie słucha/)
  })

  await test('Aplikacja Claude: pełna wymiana przez most.py (pytanie -> odpowiedź)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'most-'))
    const ai = { provider: 'claude-app', bridgeDir: dir, bridgeTimeoutSec: 20 }
    llm.ensureBridge(ai)
    execFileSync('python3', [path.join(dir, 'most.py'), 'wait', '0.2']) // „Claude” zaczyna słuchać (heartbeat)
    // „Claude w aplikacji”: czeka na pytanie i odpowiada skryptem
    const run = (args, input) => new Promise((resolve, reject) => {
      const p = spawn('python3', [path.join(dir, 'most.py'), ...args])
      let o = ''
      p.stdout.on('data', d => { o += d })
      p.on('close', (code) => (code === 0 ? resolve(o) : reject(new Error('most.py ' + code))))
      if (input) p.stdin.end(input); else p.stdin.end()
    })
    const claude = (async () => { // osobny proces, jak prawdziwy Claude w aplikacji
      const txt = await run(['wait', '10'])
      const id = txt.match(/PYTANIE (\S+)/)[1]
      assert.ok(txt.includes('--- user ---'))
      await run(['answer', id], answer)
    })()
    const [r] = await Promise.all([llm.ask({ ai }, [{ role: 'system', content: 'S' }, { role: 'user', content: 'Test' }]), claude])
    assert.strictEqual(r.msg, 'Cześć!')
    assert.strictEqual(fs.readdirSync(path.join(dir, 'requests')).length, 0, 'pytanie powinno zniknąć')
  })

  await test('Lista zadań: bot sam bierze zadanie w wolnym czasie i skreśla je po sukcesie', async () => {
    const { Brain } = require('../lib/brain')
    const llmMod = require('../lib/llm')
    const orig = llmMod.runTask
    llmMod.runTask = async () => ({ ok: true, text: 'gotowe' })
    const todo = [{ id: 1, text: 'zbierz drewno' }]
    const memory = { data: { todo, places: {}, beds: [], chests: [], notes: [] }, doneTodo (id) { this.data.todo = this.data.todo.filter(t => t.id !== id) }, save () {}, summary: () => ({}) }
    const bot = { entity: { position: { x: 0, y: 0, z: 0 } }, players: {}, chat () {}, pathfinder: { stop () {}, setGoal () {} }, clearControlStates () {} }
    const cfg = { bot: { owner: 'P' }, ai: { enabled: true }, behavior: { autoTasks: true, defaultMode: 'stay' } }
    const brain = new Brain(bot, cfg, memory, { info () {}, warn () {}, error () {} })
    brain._idleTick()
    await new Promise(r => setTimeout(r, 100))
    llmMod.runTask = orig
    assert.strictEqual(memory.data.todo.length, 0)
  })

  console.log(out.join('\n'))
  console.log(`\n${passed}/${out.length} testów dostawców i listy zadań zaliczonych`)
  process.exit(passed === out.length ? 0 : 1)
})()
