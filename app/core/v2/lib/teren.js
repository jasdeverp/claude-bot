// 3.6 WSPÓLNY TEREN: boty z jednej aplikacji, które stoją w tym samym miejscu, trzymają JEDNĄ kopię terenu.
// Serwer i tak wysyła każdemu botowi jego chunki (tak działa Minecraft), ale tylko pierwszy bot je rozpakowuje.
// Kolejny bot, który dostaje ten sam chunk, bierze gotowy obiekt, o ile ktoś go wciąż trzyma: ten ktoś dostaje
// od serwera każdą zmianę bloku w tym chunku, więc kopia jest aktualna. Chunk znika, gdy nie trzyma go żaden bot.
// Zmiany bloków każdy bot zapisuje i tak sam (z własnych pakietów) – w tym samym obiekcie, więc nic się nie rozjeżdża.
// Podpięte w blocks.js mineflayera przez patches.js (addColumn / delColumn).
'use strict'

const T = { on: true, cols: new Map(), stats: { parsed: 0, shared: 0 } }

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
T.take = (bot, x, z) => {
  if (!T.on) return null
  const k = world(bot) + '|' + x + ',' + z
  const e = T.cols.get(k)
  if (!e || !e.refs.size || (e.refs.size === 1 && e.refs.has(bot))) return null
  const h = held(bot); const old = h.get(x + ',' + z)
  if (old && old !== k) T.drop(bot, x, z)
  e.refs.add(bot); h.set(x + ',' + z, k)
  T.stats.shared++
  return e.col
}
/** Bot rozpakował chunk sam – udostępnij go innym. */
T.put = (bot, x, z, col) => {
  if (!T.on) return
  const k = world(bot) + '|' + x + ',' + z
  const h = held(bot); const old = h.get(x + ',' + z)
  if (old && old !== k) T.drop(bot, x, z)
  const e = T.cols.get(k)
  if (e && e.col === col) { e.refs.add(bot) } else if (e) { e.col = col; e.refs.add(bot) } else T.cols.set(k, { col, refs: new Set([bot]) })
  h.set(x + ',' + z, k)
  T.stats.parsed++
}
/** Bot nie trzyma już chunka (serwer go zwolnił, zmiana wymiaru, wyjście). */
T.drop = (bot, x, z) => {
  const h = bot.__teren; if (!h) return
  const k = h.get(x + ',' + z); if (!k) return
  h.delete(x + ',' + z)
  const e = T.cols.get(k); if (!e) return
  e.refs.delete(bot)
  if (!e.refs.size) T.cols.delete(k)
}
T.dropAll = (bot) => { const h = bot.__teren; if (!h) return; for (const xz of [...h.keys()]) { const [x, z] = xz.split(',').map(Number); T.drop(bot, x, z) } }
T.size = () => T.cols.size

module.exports = T
