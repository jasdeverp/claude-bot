// Wspólne narzędzia: ścieżki mostu, log, zdarzenia dla Claude'a, zapis plików, przerwania zadań.
'use strict'
const fs = require('fs')
const path = require('path')
const { Vec3 } = require('vec3')

const U = { Vec3 }

const { EventEmitter } = require('events')
U.bus = new EventEmitter() // zdarzenia w tym samym procesie (aplikacja, wbudowany „myśliciel”)
U.bus.setMaxListeners(50)
let OWNER = { name: '', guess: null }

/**
 * dirs.bridge: folder mostu dla Claude'a z aplikacji (inbox/outbox/events, widok, zdjęcia) – ~/ClaudeBotBridge
 * dirs.memory: pamięć świata tego serwera (osobna dla każdego serwera)
 */
U.init = (bridge, dirs) => {
  dirs = dirs || {}
  U.BRIDGE = bridge
  U.BOTDIR = path.join(bridge, 'bot')
  U.INBOX = path.join(U.BOTDIR, 'inbox')
  U.OUTBOX = path.join(U.BOTDIR, 'outbox')
  U.EVENTS = path.join(U.BOTDIR, 'events.jsonl')
  U.STATUS = path.join(U.BOTDIR, 'status.json')
  U.LOGF = path.join(U.BOTDIR, 'bot-log.txt')
  U.MEM = dirs.memory || path.join(bridge, 'claude-pamiec')
  for (const d of [U.BOTDIR, U.INBOX, U.OUTBOX, U.MEM]) fs.mkdirSync(d, { recursive: true })
}

/** Właściciel bota (z ustawień aplikacji; gdy pusty – pierwszy gracz, którego bot zobaczył). */
U.setOwner = (name) => { OWNER.name = String(name || '').trim() }
U.guessOwner = (name) => { if (!OWNER.guess) OWNER.guess = name }
U.owner = () => OWNER.name || OWNER.guess || 'właściciel'
// Starszy wybór wersji algorytmów zapisany na dysku nie wyłącza funkcji stabilnych.
const { experiments } = require('../../defaults').LAB
const experimentalFlags = new Set(experiments.map(({ id }) => id))
let SETTINGS = () => ({})
U.useSettings = (fn) => { if (typeof fn === 'function') SETTINGS = fn }
U.flag = (name) => !experimentalFlags.has(name) || SETTINGS()?.lab?.[name] === true
// blok jak w komendzie /setblock: 'oak_stairs[facing=north,half=bottom]' ↔ { name, state } (schematy, budowa komendami)
U.parseBlock = (str) => { const m = /^([a-z0-9_:]+)(?:\[(.*)\])?$/.exec(String(str).trim()); if (!m) return null; const state = {}; for (const kv of (m[2] || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (k && v != null) state[k.trim()] = v.trim() } return { name: m[1].replace(/^minecraft:/, ''), state: Object.keys(state).length ? state : null } }
U.withState = (n, st) => st && Object.keys(st).length ? `${n}[${Object.entries(st).map(([k, v]) => k + '=' + v).join(',')}]` : n
U.isOwner = (name) => !!name && String(name).toLowerCase() === U.owner().toLowerCase()
/**
 * Czy zadanie może samo dać sobie zgodę (rozbiórka, schody w dół)? Tylko gdy zlecił je właściciel albo bot sam
 * (np. sprzątanie swoich bloków). Prośba innego gracza nigdy nie zdejmuje zabezpieczeń – także w środku zadania.
 */
/** Zadanie zlecone przez właściciela (on sam albo AI w jego imieniu) – nie własny pomysł bota. Komendy tylko wtedy. */
U.ownerOrder = (job) => !!job && job.by !== 'bot' && U.isOwner(job.for)
U.trusted = (job) => !job || job.by === 'bot' || U.isOwner(job.for)

U.readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { return null } }
U.writeJson = (f, obj, pretty) => {
  const tmp = f + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, pretty ? 1 : 0))
  fs.renameSync(tmp, f)
}

U.log = (...a) => {
  const line = `[${new Date().toLocaleTimeString('pl-PL')}] ` + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')
  try { if (process.stdout.writable) console.log(line) } catch (e) {}
  U.bus.emit('log', line)
  if (!U.LOGF) return
  try {
    fs.appendFileSync(U.LOGF, line + '\n')
    if (Math.random() < 0.01 && fs.statSync(U.LOGF).size > 3e6) fs.renameSync(U.LOGF, U.LOGF + '.old')
  } catch (e) {}
}

let seq = Date.now() * 1000
/** Zdarzenie dla Claude'a (cb.py wait). */
U.emit = (type, data) => {
  if (!U.EVENTS) { U.bus.emit('event', Object.assign({ seq: ++seq, t: Date.now(), type, source: 'bot' }, data || {})); return }
  const ev = Object.assign({ seq: ++seq, t: Date.now(), type, source: 'bot' }, data || {})
  try { U.bus.emit('event', ev) } catch (e) { U.log('bus: ' + e.message) }
  try {
    fs.appendFileSync(U.EVENTS, JSON.stringify(ev) + '\n')
    if (Math.random() < 0.02 && fs.statSync(U.EVENTS).size > 2e6) fs.writeFileSync(U.EVENTS, '')
  } catch (e) { U.log('emit:', e.message) }
}

U.sleep = (ms) => new Promise(r => setTimeout(r, ms))
U.v = (a) => Array.isArray(a) ? new Vec3(a[0], a[1], a[2]) : (a && a.x != null ? new Vec3(a.x, a.y, a.z) : null)
U.arr = (p) => !p ? null : Array.isArray(p) ? [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])] : [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
U.key = (p) => Array.isArray(p) ? p.join(',') : `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`
U.fmt = (p) => p ? U.arr(p).join(' ') : '?'
U.d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
U.hhmm = (t) => new Date(t || Date.now()).toTimeString().slice(0, 5)

/** Przerwanie zadania (wyprzedzenie przez ważniejszą rzecz albo „stop”). */
class Abort extends Error { constructor (why) { super(why || 'przerwane'); this.abort = true } }
U.Abort = Abort
/** Sygnał zadania: aborted + powód. */
U.signal = () => {
  const waiters = new Set()
  return {
    aborted: false, why: null,
    onAbort (fn) { waiters.add(fn); return () => waiters.delete(fn) },
    abort (why) {
      this.aborted = true
      this.why = why || 'przerwane'
      for (const fn of waiters) fn()
      waiters.clear()
    }
  }
}
U.check = (sig) => { if (sig && sig.aborted) throw new Abort(sig.why) }
/** Czekaj ms, ale przerwij od razu, gdy sygnał zostanie przerwany. */
U.wait = async (sig, ms) => {
  U.check(sig)
  if (ms <= 0) return
  if (!sig) return U.sleep(ms)
  if (sig.onAbort) {
    await new Promise(resolve => {
      const timer = setTimeout(finish, ms)
      const off = sig.onAbort(finish)
      function finish () { clearTimeout(timer); off(); resolve() }
    })
  } else {
    const end = Date.now() + ms
    while (!sig.aborted && Date.now() < end) await U.sleep(Math.min(100, end - Date.now()))
  }
  U.check(sig)
}
U.timeout = (p, ms, why) => {
  let timer
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(why || 'za długo')), ms)
  })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer))
}

// odmiana i nazwy
U.plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many

module.exports = U
