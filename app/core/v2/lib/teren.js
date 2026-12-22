// 3.6 WSPÓLNY TEREN: boty z jednej aplikacji, które stoją w tym samym miejscu, trzymają JEDNĄ kopię terenu.
// Serwer i tak wysyła każdemu botowi jego chunki (tak działa Minecraft), ale tylko pierwszy bot je rozpakowuje.
// Kolejny bot, który dostaje ten sam chunk, bierze gotowy obiekt, o ile ktoś go wciąż trzyma: ten ktoś dostaje
// od serwera każdą zmianę bloku w tym chunku, więc kopia jest aktualna. Chunk znika, gdy nie trzyma go żaden bot.
// Zmiany bloków każdy bot zapisuje i tak sam (z własnych pakietów) – w tym samym obiekcie, więc nic się nie rozjeżdża.
// Podpięte w blocks.js mineflayera przez patches.js (addColumn / delColumn).
'use strict'

// 3.7: T.wspolny = pamięć dzielona między wątkami (teren-wspolny.js) – ustawiana, gdy boty grają w kilku wątkach
const T = { on: true, wspolny: null, cols: new Map(), stats: { parsed: 0, shared: 0, threads: 0 } }

// serwer + wymiar: ten sam chunk na innym serwerze albo w Netherze to inny chunk
function world (bot) {
  const s = bot._client && bot._client.socket
  const srv = s && s.remoteAddress ? s.remoteAddress + ':' + s.remotePort : (bot._client && bot._client.host + ':' + bot._client.port)
  return srv + '|' + ((bot.game && (bot.game.dimension || bot.game.levelType)) || '?')
}
function held (bot) {
  if (!bot.__teren) {
    bot.__teren = new Map() // klucz → wymiar
    bot.once('end', () => T.dropAll(bot))
  }
  return bot.__teren
}

/** Gotowy chunk od innego bota (albo null – wtedy bot rozpakowuje sam). */
T.take = (bot, x, z, Chunk) => {
  if (!T.on) return null
  const k = world(bot) + '|' + x + ',' + z
  const e = T.cols.get(k)
  if (!e || !e.refs.size || (e.refs.size === 1 && e.refs.has(bot))) {
    // nikt w tym wątku – może ma go bot z innego wątku
    let col = null; try { col = T.wspolny && Chunk ? T.wspolny.take(world(bot), x, z, Chunk) : null } catch (err) { col = null }
    if (!col) return null
    hold(bot, x, z, k, col); T.stats.threads++
    return col
  }
  const h = held(bot); const old = h.get(x + ',' + z)
  if (old && old !== k) T.drop(bot, x, z)
  e.refs.add(bot); h.set(x + ',' + z, k)
  T.stats.shared++
  return e.col
}
/** Bot rozpakował chunk sam – udostępnij go innym. */
T.put = (bot, x, z, col) => {
  if (!T.on) return
  const w = world(bot); const k = w + '|' + x + ',' + z
  if (T.wspolny) try { T.wspolny.put(w, x, z, col) } catch (e) {}
  hold(bot, x, z, k, col)
  T.stats.parsed++
}
function hold (bot, x, z, k, col) {
  const h = held(bot); const old = h.get(x + ',' + z)
  if (old && old !== k) T.drop(bot, x, z)
  const e = T.cols.get(k)
  if (e && e.col === col) { e.refs.add(bot) } else if (e) { e.col = col; e.refs.add(bot) } else T.cols.set(k, { col, refs: new Set([bot]) })
  h.set(x + ',' + z, k)
}
/** Bot nie trzyma już chunka (serwer go zwolnił, zmiana wymiaru, wyjście). */
T.drop = (bot, x, z) => {
  const h = bot.__teren; if (!h) return
  const k = h.get(x + ',' + z); if (!k) return
  h.delete(x + ',' + z)
  const e = T.cols.get(k); if (!e) return
  e.refs.delete(bot)
  if (!e.refs.size) { T.cols.delete(k); if (T.wspolny) { const i = k.lastIndexOf('|'); T.wspolny.drop(k.slice(0, i), x, z) } }
}
T.dropAll = (bot) => { const h = bot.__teren; if (!h) return; for (const xz of [...h.keys()]) { const [x, z] = xz.split(',').map(Number); T.drop(bot, x, z) } }
T.size = () => T.cols.size
/** 3.7: włącz wspólny teren między wątkami – chunki, które ten wątek już ma, od razu trafiają do wspólnej pamięci. */
T.share = (S) => { T.wspolny = S; for (const [k, e] of T.cols) { const i = k.lastIndexOf('|'); const [x, z] = k.slice(i + 1).split(',').map(Number); try { S.put(k.slice(0, i), x, z, e.col) } catch (err) {} } }

// 3.7: DZIENNIK ZMIAN. Gdy pierwszy bot zapisał zmianę bloku we wspólnym chunku, drugi dostawał z serwera tę samą wiadomość
// i widział „kamień → kamień”: nie przeliczał drogi, choć ktoś właśnie zastawił ją blokiem. Teraz drugi bot dowiaduje się
// z dziennika, co było przedtem. Wpis: x, y, z, było, jest, czas (ms), kto (numer świata bota), numer kolejny.
const LOG_N = 1024; const FRESH = 5000
const localLog = new Int32Array(1 + LOG_N * 8)
const log = () => (T.wspolny && T.wspolny.log) || localLog
const who = new WeakMap() // świat bota → { id, seen: pozycja → numer ostatnio obejrzanego wpisu }
const whoIs = (w) => { let m = who.get(w); if (!m) who.set(w, m = { id: 1 + Math.floor(Math.random() * 0x7ffffffe), seen: new Map() }); return m }
const ms = () => Date.now() % 0x40000000
T.change = (w, pos, from, to) => {
  const L = log(); const n = Atomics.add(L, 0, 1) & 0x7fffffff; const i = 1 + (n % LOG_N) * 8
  Atomics.store(L, i + 7, -1) // wpis w trakcie zapisu
  L[i] = Math.floor(pos.x); L[i + 1] = Math.floor(pos.y); L[i + 2] = Math.floor(pos.z); L[i + 3] = from; L[i + 4] = to; L[i + 5] = ms(); L[i + 6] = whoIs(w).id
  Atomics.store(L, i + 7, n)
}
/** Co było w tym miejscu, zanim INNY bot zapisał tę samą zmianę (albo null, gdy naprawdę nic się nie zmieniło). */
T.before = (w, pos, to) => {
  const L = log(); const last = Atomics.load(L, 0) & 0x7fffffff; const me = whoIs(w); const now = ms()
  const x = Math.floor(pos.x); const y = Math.floor(pos.y); const z = Math.floor(pos.z)
  for (let n = last - 1; n >= 0 && n >= last - LOG_N; n--) {
    const i = 1 + (n % LOG_N) * 8
    if (Atomics.load(L, i + 7) !== n) continue
    const age = now - L[i + 5]; if (age > FRESH || age < -1000) break
    if (L[i] !== x || L[i + 1] !== y || L[i + 2] !== z) continue
    if (L[i + 4] !== to || L[i + 6] === me.id) return null // ostatnia zmiana była moja albo inna
    const k = x + ',' + y + ',' + z; if (me.seen.get(k) === n) return null // już o niej wiem
    if (me.seen.size > 2000) me.seen.clear()
    me.seen.set(k, n)
    return L[i + 3]
  }
  return null
}

module.exports = T
