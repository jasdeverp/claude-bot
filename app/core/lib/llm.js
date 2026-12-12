'use strict'
// Mózg językowy: lokalny model w Ollamie planuje zadania z listy umiejętności.

const K = require('./knowledge')
const { invCounts, fmtPos, invDiff } = require('./util')

const ACTION_DOC = `Actions (use only these):
{"skill":"goto","x":0,"y":64,"z":0} | {"skill":"goto","place":"baza"}
{"skill":"come"}                                   go to the player who asked
{"skill":"collect","block":"oak_log","count":5}    find, mine and pick up ("*_log" = any wood, "iron_ore", "stone")
{"skill":"craft","item":"stone_pickaxe","count":1} makes missing ingredients and crafting table itself
{"skill":"smelt","item":"raw_iron","count":8}      furnace + fuel handled automatically
{"skill":"place","item":"torch","x":0,"y":64,"z":0}
{"skill":"equip","item":"iron_sword"}  {"skill":"eat"}  {"skill":"sleep"}  {"skill":"pickup"}
{"skill":"attack","mob":"zombie"}
{"skill":"give","item":"bread","count":3}          toss items to the player who asked
{"skill":"deposit"} | {"skill":"deposit","item":"cobblestone"}   {"skill":"withdraw","item":"coal","count":16}
{"skill":"remember","name":"kopalnia"}             save current position
{"skill":"say","text":"..."}                       short Polish chat message
{"skill":"wait","seconds":3}`

const THINK_HINT = {
  low: 'Think briefly before answering.',
  medium: 'Think step by step before answering: check inventory, materials and risks.',
  high: 'Think very carefully before answering: consider several plans, materials, dangers and choose the most reliable one.'
}

function systemPrompt (cfg) {
  const name = cfg.bot.username || 'Claude'
  const t = cfg.ai.thinking || {}
  const extra = []
  if (t.enabled) extra.push(THINK_HINT[t.level] || THINK_HINT.medium)
  if (cfg.ai.customPrompt && cfg.ai.customPrompt.trim()) extra.push(`Extra instructions from your owner (follow them unless they break the safety rules):\n${cfg.ai.customPrompt.trim()}`)
  return `You are ${name}, a friendly, smart Minecraft survival companion. Your main friend is "${cfg.bot.owner}", but you help every player on the server. You are a real player in the world (no cheats, no commands).
Reply ONLY with JSON: {"thought":"one short Polish sentence","actions":[...],"done":true|false}

${ACTION_DOC}

${K.knowledgeText()}

Rules:
- Plan step by step from the current state. Check "inventory" before crafting; get materials first.
- Max 6 actions per reply. After each reply you get results with inventory changes; if something failed, change the plan, never repeat the same failing action.
- Never attack players. Never break player builds, chests, beds or doors. Do not place pointless blocks.
- If a task is impossible right now, explain why with "say" and set "done": true.
- "done": true only when the task is truly finished (verify with results/inventory).
- Speak Polish, casually and briefly, like a friend in the game.${extra.length ? '\n\n' + extra.join('\n\n') : ''}`
}

function gameState (ctx) {
  const { bot, memory, cfg } = ctx
  const me = bot.entity
  const p = me.position
  const o = bot.players[ctx.requester || cfg.bot.owner]
  const nearby = []
  for (const e of Object.values(bot.entities)) {
    if (e === me || !e.position || e.name === 'item' || e.type === 'object') continue
    const d = e.position.distanceTo(p)
    if (d < 20) nearby.push(`${e.username || e.name} ${d.toFixed(0)}m`)
  }
  const blocks = {}
  const base = p.floored()
  for (let dx = -8; dx <= 8; dx += 1) {
    for (let dy = -4; dy <= 6; dy += 1) {
      for (let dz = -8; dz <= 8; dz += 1) {
        const b = bot.blockAt(base.offset(dx, dy, dz))
        if (b && !/air$/.test(b.name)) blocks[b.name] = (blocks[b.name] || 0) + 1
      }
    }
  }
  const topBlocks = Object.entries(blocks).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${k}:${v}`).join(', ')
  return {
    position: fmtPos(p),
    health: Math.round(bot.health), food: Math.round(bot.food),
    time: bot.time.isDay ? 'day' : 'night',
    asking_player: o && o.entity ? `${fmtPos(o.entity.position)} (${o.entity.position.distanceTo(p).toFixed(0)}m)` : 'not visible',
    held: bot.heldItem ? bot.heldItem.name : null,
    inventory: invCounts(bot),
    nearby_blocks: topBlocks,
    nearby_entities: nearby.slice(0, 15),
    memory: memory.summary()
  }
}

// ---------- dostawcy modeli ----------
// ollama    – lokalny model (np. Gemma) przez Ollamę
// openai    – każde API zgodne z OpenAI: OpenAI, OpenRouter, Groq, LM Studio, Ollama /v1
// anthropic – Claude przez API Anthropic (klucz z console.anthropic.com)
// claude-app – Claude z aplikacji Claude (Twoja subskrypcja, bez klucza API) przez folder-most:
//              bot zapisuje prośbę w <most>/requests, Claude w aplikacji odpowiada w <most>/responses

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

const fs = require('fs')
const os = require('os')
const path = require('path')
const bridgeDir = (ai) => (ai.bridgeDir || path.join(os.homedir(), 'ClaudeBotBridge')).replace(/^~(?=$|\/)/, os.homedir())

// Folder-most + skrypt pomocniczy dla Claude'a (kopiowany z aplikacji, zawsze aktualny).
function ensureBridge (ai) {
  const dir = bridgeDir(ai)
  for (const sub of ['requests', 'responses']) fs.mkdirSync(path.join(dir, sub), { recursive: true })
  fs.copyFileSync(path.join(__dirname, '..', 'bridge', 'most.py'), path.join(dir, 'most.py'))
  return dir
}

function bridgeStatus (ai) {
  const dir = bridgeDir(ai)
  try {
    const hb = JSON.parse(fs.readFileSync(path.join(dir, 'claude-online.json'), 'utf8'))
    const age = Date.now() - new Date(hb.time).getTime()
    return { dir, online: age < 5 * 60 * 1000, ageSec: Math.round(age / 1000) }
  } catch (e) { return { dir, online: false } }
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

PROVIDERS['claude-app'] = async (ai, messages) => {
  ensureBridge(ai)
  const st = bridgeStatus(ai)
  if (!st.online) throw new Error('Claude w aplikacji nie słucha – otwórz czat w aplikacji Claude i napisz „/most-bota-minecraft”')
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const req = path.join(st.dir, 'requests', `${id}.json`)
  const res = path.join(st.dir, 'responses', `${id}.json`)
  fs.mkdirSync(path.dirname(req), { recursive: true })
  fs.mkdirSync(path.dirname(res), { recursive: true })
  fs.writeFileSync(req + '.tmp', JSON.stringify({ id, created: new Date().toISOString(), messages }, null, 1))
  fs.renameSync(req + '.tmp', req) // atomowo: Claude nigdy nie przeczyta połowy pliku
  const end = Date.now() + (ai.bridgeTimeoutSec || 180) * 1000
  try {
    while (Date.now() < end) {
      await new Promise(r => setTimeout(r, 700))
      if (fs.existsSync(res)) {
        const data = JSON.parse(fs.readFileSync(res, 'utf8'))
        try { fs.unlinkSync(res) } catch (e) {}
        return typeof data.content === 'string' ? data.content : JSON.stringify(data.content)
      }
    }
  } finally {
    try { fs.unlinkSync(req) } catch (e) {}
  }
  throw new Error('Claude w aplikacji nie odpowiedział na czas')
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
  const reply = await ask({ ai }, [
    { role: 'system', content: 'Reply ONLY with JSON: {"ok":true,"msg":"short Polish greeting"}' },
    { role: 'user', content: 'Test' }
  ])
  return { ok: true, ms: Date.now() - t0, msg: reply.msg || 'OK' }
}

// Wykonuje zadanie w rundach: model planuje -> bot wykonuje -> model widzi wyniki.
async function runTask (ctx, task, skills, log) {
  const { cfg } = ctx
  const messages = [
    { role: 'system', content: systemPrompt(cfg) },
    { role: 'user', content: `Task from ${ctx.requester || cfg.bot.owner}: ${task}${cfg.ai.sessionNote && cfg.ai.sessionNote.trim() ? `\nSession note from the owner: ${cfg.ai.sessionNote.trim()}` : ''}\nState: ${JSON.stringify(gameState(ctx))}` }
  ]
  let lastFail = null
  for (let round = 0; round < (cfg.ai.maxRounds || 8); round++) {
    ctx.token.check()
    const reply = await ask(cfg, messages)
    ctx.token.check()
    messages.push({ role: 'assistant', content: JSON.stringify(reply) })
    if (reply.thought) log(`AI: ${reply.thought}`)

    const results = []
    for (const action of (Array.isArray(reply.actions) ? reply.actions : []).slice(0, 6)) {
      ctx.token.check()
      const name = action && action.skill
      const fn = skills[name]
      const before = invCounts(ctx.bot)
      try {
        if (!fn || ['follow'].includes(name)) throw new Error(`nieznana czynność "${name}"`)
        const r = await fn(ctx, action)
        results.push({ skill: name, ok: true, result: r, inventory_change: invDiff(before, invCounts(ctx.bot)) })
      } catch (e) {
        if (e.cancelled) throw e
        results.push({ skill: name, ok: false, error: e.message })
        break
      }
    }
    const fail = results.find(r => !r.ok)
    const sig = fail ? `${fail.skill}|${fail.error}` : null
    if (sig && sig === lastFail) return { ok: false, text: `utknąłem: ${fail.error}` }
    lastFail = sig
    if (reply.done && !fail) return { ok: true, text: reply.thought || 'gotowe' }
    messages.push({ role: 'user', content: `Results: ${JSON.stringify(results)}\nState: ${JSON.stringify(gameState(ctx))}` })
    if (messages.length > 18) messages.splice(2, 2) // nie rozdmuchuj kontekstu małego modelu
  }
  return { ok: false, text: 'skończyły mi się pomysły na to zadanie' }
}

module.exports = { runTask, gameState, systemPrompt, ask, testModel, extractJson, bridgeStatus, bridgeDir, ensureBridge }
