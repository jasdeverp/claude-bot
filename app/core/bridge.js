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

/** Czy Claude w aplikacji słucha (cb.py używane w ciągu 3 min)? */
function status (ai) {
  const d = dir(ai)
  try {
    const age = Date.now() - fs.statSync(path.join(d, 'listening')).mtimeMs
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
          if (Array.isArray(q)) { const results = []; for (const one of q) results.push(await c.ops.handle(one)); resp = { id, ok: true, results } } else resp = Object.assign({ id }, await c.ops.handle(q))
        } catch (e) { resp = { id, ok: false, error: e.message } }
        try { U.writeJson(path.join(U.OUTBOX, id + '.json'), resp) } catch (e) { U.log('outbox: ' + e.message) }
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

module.exports = { dir, ensure, status, serve }
