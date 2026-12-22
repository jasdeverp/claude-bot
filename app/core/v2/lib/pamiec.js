'use strict'
// 3.7: SPRZĄTANIE PAMIĘCI przy wielu botach. Pomiar 20 botów: po pół godzinie proces miał 1,7 GB, z czego żywe było ~0,8 GB –
// silnik nie spieszy się z oddawaniem pamięci, gdy komputer ma jej dużo. Każdy wątek sprząta po sobie rzadko (co 10 min)
// i tylko, gdy cała aplikacja przekroczy limit; koszt to jedno zacięcie ~50 ms. Brak wsparcia w silniku = nic się nie dzieje.
const LIMIT = 1200 * 1048576; const EVERY = 10 * 60000

let gc
function collector () {
  if (gc !== undefined) return gc
  try {
    const v8 = require('v8'); v8.setFlagsFromString('--expose-gc')
    gc = require('vm').runInNewContext('gc'); v8.setFlagsFromString('--no-expose-gc')
    if (typeof gc !== 'function') gc = null
  } catch (e) { gc = null }
  return gc
}

// jedno sprawdzenie; zwraca true, gdy sprzątało
async function trim (st, o = {}) {
  const now = o.now || Date.now(); const rss = o.rss != null ? o.rss : process.memoryUsage.rss()
  if (st.busy || rss < LIMIT || now - (st.last || 0) < EVERY) return false
  const f = o.gc || collector(); if (!f) return false
  st.last = now; st.busy = true
  try { await f({ type: 'major', execution: 'async', flavor: 'last-resort' }) } catch (e) {} finally { st.busy = false }
  return true
}

// wątki sprawdzają w różnych chwilach (slot), żeby nie sprzątały naraz
function start (slot = 0) {
  const st = {}; let timer = null
  const first = setTimeout(() => { timer = setInterval(() => trim(st), 60000); timer.unref?.() }, 5000 + slot * 9000); first.unref?.()
  return () => { clearTimeout(first); clearInterval(timer) }
}

module.exports = { start, trim, collector, LIMIT, EVERY }
