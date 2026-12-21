// 3.7 DYNAMICZNY ZASIĘG WIDZENIA: bot prosi serwer o tyle terenu, ile naprawdę potrzebuje do tego, co teraz robi.
// Stoi albo śpi – 3 chunki, buduje i kopie – 4, ścina drzewa, walczy, idzie za graczem – 6, idzie daleko – 8,
// szuka lasu albo rudy – 12, a potem znowu mniej. Ustawienie „Zasięg widzenia bota” i serwer to górna granica.
// Mniej terenu = mniej pracy dla serwera (albo Twojej gry na LAN), mniej pamięci i mniej pakietów przy wielu botach.
'use strict'
const { monitorEventLoopDelay } = require('perf_hooks')

const NEED = { stoi: 3, praca: 4, blisko: 6, daleko: 8, szuka: 12 }
const KIND = {
  wait: 'stoi', sleep: 'stoi', eat: 'praca',
  follow: 'blisko', come: 'blisko', deliver: 'blisko', goto: 'blisko', collect: 'blisko', gather: 'blisko', recover: 'blisko', escapeUp: 'blisko', guard: 'blisko'
}
const SEARCH = /szukam|dalej \(|rozglądam/i
const DOWN_MS = 20000 // mniejszy zasięg dopiero po tylu ms spokoju (inaczej serwer wysyłałby te same chunki w kółko)
const FAR = 32 // bloków do celu – powyżej to już „idzie daleko”

/** s: { kind: rodzaj zadania albo null, reflex: walka/ucieczka, step: tekst kroku, dist: bloków do celu } → [chunki, dlaczego] */
function need (s) {
  let why = s.reflex ? 'blisko' : s.kind ? KIND[s.kind] || 'praca' : 'stoi'
  if (s.dist > FAR && NEED[why] < NEED.daleko) why = 'daleko'
  if (!s.reflex && s.step && SEARCH.test(s.step)) why = 'szuka'
  return [NEED[why], why]
}
/** Aplikacja nie nadąża (zacięcia pętli, p99 w ms) → najwyżej tyle chunków; null = bez ograniczenia. */
const loadCap = (lag) => (lag > 120 ? 4 : lag > 60 ? 6 : null)

/** Pilnuje zmian: więcej od razu, mniej dopiero po chwili. */
function createView () {
  const V = { now: null, why: null, lowT: 0 }
  V.update = (s, lag, t = Date.now()) => {
    const [n, why] = need(s); const cap = loadCap(lag || 0); const v = cap ? Math.min(cap, n) : n
    if (V.now == null || v > V.now || (cap && V.now > cap)) { V.now = v; V.why = cap && v < n ? 'obciążenie' : why; V.lowT = 0; return true }
    if (v === V.now) { V.why = cap && v < n ? 'obciążenie' : why; V.lowT = 0; return false }
    if (!V.lowT) { V.lowT = t; return false }
    if (t - V.lowT < DOWN_MS) return false
    V.now = v; V.why = why; V.lowT = 0; return true
  }
  return V
}

// zacięcia tego wątku (jedno mierzenie dla wszystkich jego botów)
let H = null; let lag = 0; let lagT = 0
function threadLag () {
  if (!H) { H = monitorEventLoopDelay({ resolution: 20 }); H.enable(); lagT = Date.now(); return 0 }
  if (Date.now() - lagT >= 10000) { lag = H.percentile(99) / 1e6; H.reset(); lagT = Date.now() }
  return lag
}
module.exports = { need, loadCap, createView, threadLag, NEED, DOWN_MS }
