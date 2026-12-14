'use strict'
// FOLDER-MOST do aplikacji Claude (~/ClaudeBotBridge):
//   bot/inbox → operacje od Claude'a (cb.py), bot/outbox ← odpowiedzi, bot/events.jsonl ← zdarzenia, bot/status.json
//   listening – cb.py dotyka go co 10 s, gdy Claude słucha; cb.py – narzędzie Claude'a (wgrywa je aplikacja)
//   widok/, zdjecia/, sesje/, wtyczki/, kod/ (tryb dewelopera)
const fs = require('fs')
const os = require('os')
const path = require('path')

const dir = (ai) => String((ai && ai.bridgeDir) || path.join(os.homedir(), 'ClaudeBotBridge')).replace(/^~(?=$|\/)/, os.homedir())

/** Utwórz folder i wgraj aktualne cb.py (zawsze z aplikacji, więc po aktualizacji też jest nowe). */
function ensure (ai) {
  const d = dir(ai)
  for (const sub of ['bot/inbox', 'bot/outbox', 'wtyczki']) fs.mkdirSync(path.join(d, sub), { recursive: true })
  try { fs.copyFileSync(path.join(__dirname, 'bridge', 'cb.py'), path.join(d, 'cb.py')) } catch (e) {}
  try { fs.unlinkSync(path.join(d, 'most.py')) } catch (e) {} // stary most z wersji 1.x
  return d
}

const isAppProvider = (ai) => ['claude-app', 'chatgpt-app'].includes(ai?.provider)

function codexRequest (q) {
  if (!q || !['ping', 'state', 'jobs', 'query', 'inv', 'say'].includes(q.op)) return null
  if (q.op === 'query') return { op: 'query', q: ['summary', 'buildings', 'places'].includes(q.q) ? q.q : 'summary' }
  if (q.op !== 'say') return { op: q.op }
  const text = typeof q.text === 'string' ? q.text.replace(/[\r\n]+/g, ' ').trim().slice(0, 200) : ''
  return text && !text.startsWith('/') ? { op: 'say', text } : null
}

/** Czy Claude w aplikacji słucha (cb.py używane w ciągu 3 min)? */
function status (ai) {
  const d = dir(ai)
  try {
    const age = Date.now() - fs.statSync(path.join(d, ai?.provider === 'chatgpt-app' ? 'chatgpt-listening' : 'listening')).mtimeMs
    return { dir: d, listening: age < 180000, ageSec: Math.round(age / 1000) }
  } catch (e) { return { dir: d, listening: false } }
}

/** Obsługa skrzynki: operacje od Claude'a → ops rdzenia → odpowiedź. Zwraca funkcję stop. */
function serve (c, U) {
  let n = 0
  let busy = false
  const tick = async () => {
    if (busy || c.dead) return
    busy = true
    try {
      let files = []
      try { files = fs.readdirSync(U.INBOX).filter(f => f.endsWith('.json')).sort() } catch (e) {}
      for (const f of files) {
        const full = path.join(U.INBOX, f); let raw
        try { raw = fs.readFileSync(full, 'utf8'); fs.unlinkSync(full) } catch (e) { continue }
        const id = f.replace(/\.json$/, '')
        let resp
        try {
          const q = JSON.parse(raw)
          if (c.settings?.().ai?.provider === 'chatgpt-app') {
            const request = codexRequest(q)
            resp = request ? { id, ...await c.ops.handle(request) } : { id, ok: false, error: 'W trybie ChatGPT dostępny jest podgląd bota i rozmowa.' }
          } else if (Array.isArray(q)) { const results = []; for (const one of q) results.push(await c.ops.handle(one)); resp = { id, ok: true, results } } else resp = Object.assign({ id }, await c.ops.handle(q))
        } catch (e) { resp = { id, ok: false, error: e.message } }
        try { U.writeJson(path.join(U.OUTBOX, id + '.json'), resp) } catch (e) { U.log('outbox: ' + e.message) }
        // podgląd „co widzi AI”: operacje Claude'a z aplikacji i ich wyniki
        try { U.bus.emit('ai', { t: Date.now(), source: 'claude', request: JSON.parse(raw), reply: JSON.parse(JSON.stringify(resp, (k, v) => typeof v === 'string' && v.length > 4000 ? v.slice(0, 4000) + '…' : v)) }) } catch (e) {}
      }
      if (++n % 5 === 0 && c.bot.entity) {
        try { U.writeJson(U.STATUS, Object.assign({ t: Date.now(), username: c.bot.username, state: c.brain.brief() }, c.situation())) } catch (e) {}
      }
      if (n % 300 === 0) { try { for (const f of fs.readdirSync(U.OUTBOX)) { const p = path.join(U.OUTBOX, f); if (Date.now() - fs.statSync(p).mtimeMs > 120000) fs.unlinkSync(p) } } catch (e) {} }
    } finally { busy = false }
  }
  const t = setInterval(() => tick().catch(e => U.log('most: ' + e.message)), 200)
  return () => clearInterval(t)
}

/**
 * PODGLĄD „CO WIDZI AI” w przeglądarce (tylko ten komputer: 127.0.0.1). Pokazuje to samo, co dostaje myślenie:
 * stan i sytuację bota, pamięć świata, mapę (wtyczka widok), zdarzenia na żywo i rozmowę z modelem / Claude'em.
 */
function web (runner, U, o) {
  const http = require('http')
  const page = path.join(__dirname, '..', 'ui', 'podglad.html')
  const clients = new Set()
  const recent = [] // ostatnie zdarzenia i rozmowy z AI dla nowo otwartej strony
  const push = (kind, data) => {
    const line = 'data: ' + JSON.stringify({ kind, data }) + '\n\n'
    recent.push(line); if (recent.length > 120) recent.shift()
    for (const res of clients) { try { res.write(line) } catch (e) {} }
  }
  const onEvent = (ev) => { if (ev.type !== 'block_change') push('event', ev) }
  const onAi = (x) => push('ai', x)
  const onLog = (l) => push('log', l)
  U.bus.on('event', onEvent); U.bus.on('ai', onAi); U.bus.on('log', onLog)
  const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)) }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    try {
      if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(page)) }
      if (url.pathname === '/api/stan') {
        const c = runner.c
        return json(res, Object.assign(runner.status(), { viewRefreshMs: runner.getCfg?.().app?.viewRefreshMs || 3000 }, c ? { situation: c.situation(), memory: c.world.summary(), recent_chat: c.chat.recent(12), session_note: (runner.getCfg().ai || {}).sessionNote || '' } : {}))
      }
      if (url.pathname === '/api/mapa') {
        const tryb = url.searchParams.get('tryb'); const r = runner.view(['side', 'eye', 'cube'].includes(tryb) ? tryb : 'top', url.searchParams.get('gdzie') || 'bot')
        if (!r.ok) { res.writeHead(404); return res.end(r.error) }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(r.file))
      }
      if (url.pathname === '/api/na-zywo') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
        for (const l of recent) res.write(l)
        clients.add(res); req.on('close', () => clients.delete(res)); return
      }
      res.writeHead(404); res.end('nie ma')
    } catch (e) { res.writeHead(500); res.end(e.message) }
  })
  server.on('error', (e) => U.log('podgląd AI: ' + (e.code === 'EADDRINUSE' ? `port ${o.port} zajęty – zmień go w ustawieniach` : e.message)))
  server.listen(o.port, '127.0.0.1', () => U.log(`Podgląd „co widzi AI”: http://localhost:${o.port}`))
  return () => { U.bus.off('event', onEvent); U.bus.off('ai', onAi); U.bus.off('log', onLog); for (const r of clients) try { r.end() } catch (e) {} server.close() }
}

module.exports = { dir, ensure, isAppProvider, status, serve, web }
