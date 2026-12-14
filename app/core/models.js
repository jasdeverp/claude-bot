'use strict'
// MODELE AI: Ollama (lokalnie), API zgodne z OpenAI, Claude API. Odpowiedź zawsze jako JSON.
// „Aplikacja Claude” to osobny tryb: Claude w czacie steruje botem przez folder-most (bridge.js + cb.py).
const bridge = require('./bridge')

function extractJson (text) {
  try { return JSON.parse(text) } catch (e) { /* model mógł dodać tekst wokół JSON-a */ }
  const m = String(text || '').match(/\{[\s\S]*\}/)
  if (!m) throw new Error('brak JSON')
  return JSON.parse(m[0])
}

async function post (url, headers, body) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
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

const PROVIDERS = {
  async ollama (ai, messages) {
    const body = { model: ai.model, messages, format: 'json', stream: false, options: { temperature: ai.temperature ?? 0.3 } }
    if (ai.thinking && ai.thinking.enabled) body.think = ai.thinking.level === 'medium' ? true : ai.thinking.level // modele bez myślenia: wyłącz w ustawieniach
    const data = await post(`${ai.ollamaUrl || 'http://localhost:11434'}/api/chat`, {}, body)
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
  try {
    return await askOne(cfg.ai, messages)
  } catch (e) {
    const fb = cfg.ai.fallback
    if (!fb || !fb.enabled || !fb.provider) throw e
    const ai = { ...cfg.ai, ...fb, apiKey: fb.apiKey || '', fallback: null }
    try { return await askOne(ai, messages) } catch (e2) {
      throw new Error(`${e.message} (zapasowy: ${e2.message})`)
    }
  }
}

async function askOne (aiCfg, messages) {
  const cfg = { ai: aiCfg }
  const provider = PROVIDERS[cfg.ai.provider || 'ollama']
  if (!provider) throw new Error(`nieznany dostawca modelu: ${cfg.ai.provider}`)
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await provider(cfg.ai, messages)
    try { return extractJson(text) } catch (e) {
      messages.push({ role: 'assistant', content: String(text).slice(0, 500) })
      messages.push({ role: 'user', content: 'That was not valid JSON. Reply again with JSON only.' })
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

module.exports = { ask, askOne, testModel, extractJson, PROVIDERS, ready }
