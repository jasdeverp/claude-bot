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
  let n = 0, watcher, wake, stopped = false
  let busy = false, previous, written = 0
  const tick = async (periodic) => {
    if (busy || c.dead || stopped) return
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
      if (!periodic) return
      n++
      if (c.bot.entity) {
        try {
          const now = Date.now()
          const state = { username: c.bot.username, state: c.brain.brief(), ...c.situation() }
          const key = JSON.stringify(state)
          if (key !== previous || now - written >= 4500) {
            U.writeJson(U.STATUS, { t: now, ...state })
            written = now
            previous = key
          }
        } catch {}
      }
      if (n % 60 === 0) { try { for (const f of fs.readdirSync(U.OUTBOX)) { const p = path.join(U.OUTBOX, f); if (Date.now() - fs.statSync(p).mtimeMs > 120000) fs.unlinkSync(p) } } catch (e) {} }
    } finally { busy = false }
  }
  const run = periodic => {
    const work = () => tick(periodic)
    const result = c.prof ? c.prof.measure('Most', work) : work()
    result.catch(e => U.log('most: ' + e.message))
  }
  try {
    watcher = fs.watch(U.INBOX, () => {
      clearTimeout(wake)
      wake = setTimeout(() => run(false), 40)
    })
    watcher.on('error', () => watcher.close())
  } catch {}
  const t = setInterval(() => run(true), 1000)
  return () => { stopped = true; clearInterval(t); clearTimeout(wake); watcher?.close() }
}

/**
 * PODGLĄD „CO WIDZI AI” w przeglądarce (tylko ten komputer: 127.0.0.1). Pokazuje to samo, co dostaje myślenie:
 * stan i sytuację bota, pamięć świata, mapę (wtyczka widok), zdarzenia na żywo i rozmowę z modelem / Claude'em.
 */
function web (runner, U, o) {
  const http = require('http')
  const page = path.join(__dirname, '..', 'ui', 'podglad.html')
  const clients = new Set()
  const mapCache = new Map()
  const refreshMs = () => Math.max(500, Math.min(5000, Number(runner.getCfg?.().app?.viewRefreshMs) || 3000))
  let recentSize = 0
  const recent = [] // ostatnie zdarzenia i rozmowy z AI dla nowo otwartej strony
  const push = (kind, data) => {
    const line = 'data: ' + JSON.stringify({ kind, data }) + '\n\n'
    recent.push(line)
    recentSize += line.length
    while (recent.length > 120 || recentSize > 512 * 1024) recentSize -= recent.shift().length
    for (const res of clients) { try { res.write(line) } catch (e) {} }
  }
  const onEvent = (ev) => { if (ev.type !== 'block_change') push('event', ev) }
  const onAi = (x) => push('ai', x)
  const onLog = (l) => push('log', l)
  U.bus.on('event', onEvent); U.bus.on('ai', onAi); U.bus.on('log', onLog)
  const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)) }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    try {
      if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(page)) }
      if (url.pathname === '/api/stan') {
        const c = runner.c
        return json(res, Object.assign(runner.status(), { viewRefreshMs: runner.getCfg?.().app?.viewRefreshMs || 3000 }, c ? { situation: c.situation(), memory: c.world.summary(), recent_chat: c.chat.recent(12), session_note: (runner.getCfg().ai || {}).sessionNote || '' } : {}))
      }
      if (url.pathname === '/api/mapa') {
        const tryb = url.searchParams.get('tryb')
        const mode = ['side', 'eye', 'cube'].includes(tryb) ? tryb : 'top'
        const at = ['owner', 'base'].includes(url.searchParams.get('gdzie')) ? url.searchParams.get('gdzie') : 'bot'
        const key = mode + '|' + at
        const plugin = runner.c?.hot?.plugin('widok')
        if (!plugin) { res.writeHead(404); return res.end('bot nie jest w grze') }
        const ttl = mode === 'top' || mode === 'side' ? refreshMs() - 100 : 12000
        let hit = mapCache.get(key)
        if (!hit || hit.plugin.deref() !== plugin || Date.now() - hit.t > ttl) {
          const render = async () => {
            if (mode === 'top' && plugin.preview) return plugin.preview(at)
            const view = runner.view(mode, at)
            if (!view.ok) throw Error(view.error)
            return fs.promises.readFile(view.file)
          }
          hit = { plugin: new WeakRef(plugin), t: Infinity, pending: render() }
          mapCache.set(key, hit)
          hit.pending.then(() => { hit.t = Date.now() }, () => {
            if (mapCache.get(key) === hit) mapCache.delete(key)
          })
        }
        const bytes = await hit.pending
        hit.tag ||= '"' + require('crypto').createHash('sha256').update(bytes).digest('hex') + '"'
        if (req.headers['if-none-match'] === hit.tag) {
          res.writeHead(304, { ETag: hit.tag })
          return res.end()
        }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', ETag: hit.tag })
        return res.end(bytes)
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
