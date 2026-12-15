'use strict'
// MODELE AI: Ollama (lokalnie), API zgodne z OpenAI, Claude API. Odpowiedź zawsze jako JSON.
// „Aplikacja Claude” to osobny tryb: Claude w czacie steruje botem przez folder-most (bridge.js + cb.py).
const os = require('os')
const bridge = require('./bridge')

const OLLAMA_DEFAULT = 'http://localhost:11434'

function localModelRecommendation (url, machine = os) {
  let base
  try { base = new URL(url || OLLAMA_DEFAULT) } catch { return null }
  if (machine.platform() !== 'darwin' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
    !['http:', 'https:'].includes(base.protocol) || base.username || base.password) return null

  const ramGiB = Math.round(machine.totalmem() / (1024 ** 3))
  const model = ramGiB >= 48 ? 'qwen3:14b' : ramGiB >= 24 ? 'qwen3:8b' : ramGiB >= 12 ? 'qwen3:4b' : 'qwen3:1.7b'
  return { model, ramGiB, chip: machine.cpus()[0]?.model || '' }
}

async function pullRecommendedModel (url) {
  const recommendation = localModelRecommendation(url)
  if (!recommendation) throw new Error('Zalecane modele można pobierać z lokalnej Ollamy na Macu.')
  const base = (url || OLLAMA_DEFAULT).replace(/\/$/, '')
  const response = await fetch(base + '/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: recommendation.model, stream: false }),
    signal: AbortSignal.timeout(20 * 60 * 1000),
    redirect: 'error'
  })
  const result = await response.json()
  if (!response.ok || result.status !== 'success') throw new Error(result.error || 'Ollama nie ukończyła pobierania.')
  return recommendation.model
}

function extractJson (text) {
  try { return JSON.parse(text) } catch (e) { /* model mógł dodać tekst wokół JSON-a */ }
  const m = String(text || '').match(/\{[\s\S]*\}/)
  if (!m) throw new Error('brak JSON')
  return JSON.parse(m[0])
}

const POSITION = { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3 }
const TOOL_DEFINITIONS = {
  craft: {
    description: 'Queue crafting a Minecraft item by registry name.',
    properties: { item: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: 64 } }
  },
  goto: { description: 'Queue walking to [x, y, z].', properties: { pos: POSITION } },
  dig: { description: 'Queue digging one unprotected block at [x, y, z].', properties: { pos: POSITION } }
}
const OLLAMA_TOOLS = Object.entries(TOOL_DEFINITIONS).map(([name, { description, properties }]) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } }
}))

function toolOperation (call) {
  const name = call?.function?.name
  const args = call?.function?.arguments
  if (!args || !Object.hasOwn(TOOL_DEFINITIONS, name)) return null
  if (name === 'craft') {
    const { item, count } = args
    if (typeof item !== 'string' || !/^[a-z0-9_]{1,80}$/.test(item) || !Number.isInteger(count) || count < 1 || count > 64) return null
    return { op: 'do', do: 'craft', item, count }
  }
  const pos = args.pos
  if (!Array.isArray(pos) || pos.length !== 3 || !pos.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 30000000)) return null
  return { op: 'do', do: name, pos }
}

async function post (url, headers, body, signal) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
  } catch (e) {
    throw new Error(`nie mogę połączyć się z ${new URL(url).host} – sprawdź adres i czy usługa działa`)
  }
  if (!res.ok) throw new Error(`${new URL(url).host}: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return res.json()
}


const THINK_BUDGET = { low: 1024, medium: 4000, high: 12000 }
function anthropicBody (ai, system, messages) {
  const body = { model: ai.model, max_tokens: 1024, system, messages }
  if (ai.thinking && ai.thinking.enabled) {
    const budget = THINK_BUDGET[ai.thinking.level] || THINK_BUDGET.medium
    body.thinking = { type: 'enabled', budget_tokens: budget } // przy myśleniu API nie przyjmuje własnej temperatury
    body.max_tokens = budget + 2048
  } else body.temperature = ai.temperature ?? 0.3
  return body
}

function ollamaChat (ai, messages, extra, signal) {
  const body = { model: ai.model, messages, stream: false, options: { temperature: ai.temperature ?? 0.3 }, ...extra }
  if (ai.thinking?.enabled) body.think = ai.thinking.level === 'medium' ? true : ai.thinking.level
  const base = (ai.ollamaUrl || OLLAMA_DEFAULT).replace(/\/$/, '')
  return post(base + '/api/chat', {}, body, signal)
}

async function tryToolCall (ai, messages) {
  const base = (ai.ollamaUrl || OLLAMA_DEFAULT).replace(/\/$/, '')
  try {
    const { capabilities } = await post(base + '/api/show', {}, { model: ai.model }, AbortSignal.timeout(3000))
    if (!capabilities?.includes('tools')) return null
    const conversation = messages.concat({ role: 'user', content: 'Use the available functions for crafting, movement or digging when suitable. Keep all other replies in the requested JSON format.' })
    const { message } = await ollamaChat(ai, conversation, { tools: OLLAMA_TOOLS }, AbortSignal.timeout(120000))
    if (!Array.isArray(message?.tool_calls) || !message.tool_calls.length || message.tool_calls.length > 6) return null
    const ops = message.tool_calls.map(toolOperation)
    return ops.every(Boolean) ? { say: '', ops, done: true } : null
  } catch {
    return null
  }
}

const PROVIDERS = {
  async ollama (ai, messages, schema) {
    const data = await ollamaChat(ai, messages, { format: schema || 'json' })
    return data.message.content
  },
  async openai (ai, messages) {
    const base = (ai.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')
    const body = { model: ai.model, messages, response_format: { type: 'json_object' } }
    if (ai.thinking && ai.thinking.enabled) body.reasoning_effort = ai.thinking.level || 'medium' // modele rozumujące
    else body.temperature = ai.temperature ?? 0.3
    const data = await post(`${base}/chat/completions`, ai.apiKey ? { Authorization: `Bearer ${ai.apiKey}` } : {}, body)
    return data.choices[0].message.content
  },
  async anthropic (ai, messages) {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
    const rest = messages.filter(m => m.role !== 'system')
    const data = await post('https://api.anthropic.com/v1/messages',
      { 'x-api-key': ai.apiKey || '', 'anthropic-version': '2023-06-01' },
      anthropicBody(ai, system, rest))
    return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
  }
}

// Główny model, a gdy zawiedzie (brak połączenia, limit, przekroczony czas) – model zapasowy.
async function ask (cfg, messages) {
  if (cfg.ai.provider === 'ollama' && cfg.ollamaTools) {
    const reply = await tryToolCall(cfg.ai, messages)
    if (reply) return reply
  }
  try {
    return await askOne(cfg.ai, messages, cfg.ollamaSchema)
  } catch (e) {
    const fb = cfg.ai.fallback
    if (!fb || !fb.enabled || !fb.provider) throw e
    const ai = { ...cfg.ai, ...fb, apiKey: fb.apiKey || '', fallback: null }
    try { return await askOne(ai, messages, cfg.ollamaSchema) } catch (e2) {
      throw new Error(`${e.message} (zapasowy: ${e2.message})`)
    }
  }
}

async function askOne (ai, messages, ollamaSchema) {
  const name = ai.provider || 'ollama'
  const provider = PROVIDERS[name]
  if (!provider) throw new Error(`nieznany dostawca modelu: ${name}`)
  const schema = name === 'ollama' ? ollamaSchema : null
  let conversation = messages.slice()
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await provider(ai, conversation, schema)
    try {
      const reply = extractJson(text)
      if (schema && (typeof reply?.say !== 'string' || typeof reply.done !== 'boolean' || !Array.isArray(reply.ops) ||
        reply.ops.length > 6 || reply.ops.some(op => !schema.properties.ops.items.properties.op.enum.includes(op?.op)))) {
        throw new Error('użyj pól say (tekst), ops (do 6 dozwolonych operacji) i done (true lub false)')
      }
      return reply
    } catch (e) {
      conversation = conversation.concat(
        { role: 'assistant', content: String(text).slice(0, 500) },
        { role: 'user', content: schema ? 'Popraw odpowiedź JSON: ' + e.message : 'That was not valid JSON. Reply again with JSON only.' }
      )
    }
  }
  throw new Error('model nie odpowiedział poprawnym JSON-em')
}

// Szybki test połączenia z modelem (przycisk „Testuj” w aplikacji).
async function testModel (ai) {
  const t0 = Date.now()
  if (ai.provider === 'chatgpt-app') {
    if (bridge.status(ai).listening) return { ok: true, ms: 0, msg: 'Codex odczytuje folder mostu' }
    throw new Error('Uruchom polecenie mostu w lokalnej sesji Codex w aplikacji ChatGPT')
  }
  if (ai.provider === 'claude-app') {
    const st = bridge.status(ai)
    if (st.listening) return { ok: true, ms: 0, msg: 'Claude w aplikacji słucha' }
    throw new Error('Claude w aplikacji nie słucha – otwórz czat w aplikacji Claude i wpisz /most-bota-minecraft')
  }
  const reply = await ask({ ai }, [
    { role: 'system', content: 'Reply ONLY with JSON: {"ok":true,"msg":"short Polish greeting"}' },
    { role: 'user', content: 'Test' }
  ])
  return { ok: true, ms: Date.now() - t0, msg: reply.msg || 'OK' }
}

/** Czy model odpowie (do kropki „Myślenie”): Ollama – działa i ma ten model; API – zakładamy, że tak (klucz w pęku kluczy). */
async function ready (ai) {
  if (!ai || ai.provider !== 'ollama') return { ok: true }
  const base = (ai.ollamaUrl || 'http://localhost:11434').replace(/\/$/, '')
  let names
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3000)
    const r = await fetch(base + '/api/tags', { signal: ctl.signal }); clearTimeout(t)
    names = ((await r.json()).models || []).map(m => m.name)
  } catch (e) { return { ok: false, why: 'Ollama nie odpowiada – włącz aplikację Ollama' } }
  const m = String(ai.model || '')
  if (!m) return { ok: false, why: 'nie wybrano modelu' }
  if (!names.some(n => n === m || n === m + ':latest' || n.replace(/:latest$/, '') === m)) return { ok: false, why: `w Ollamie nie ma modelu ${m} (ollama pull ${m})` }
  return { ok: true }
}

module.exports = { ask, askOne, testModel, extractJson, PROVIDERS, ready, localModelRecommendation, pullRecommendedModel }
