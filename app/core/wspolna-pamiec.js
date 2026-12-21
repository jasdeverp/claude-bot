// 3.7 WSPÓLNA WIEDZA MIĘDZY WĄTKAMI: budowle, skrzynie, piece, miejsca, szlaki i znane chunki głównego bota
// widzą też boty z innych wątków. Każdy wątek ma swoją kopię; po zmianie wysyła tylko to, co się zmieniło
// (jeden wpis: skrzynia, budowla, szlak), a reszta wpisuje to do swoich kopii W MIEJSCU (moduły trzymają odwołania).
// Na dysk zapisuje tylko główny wątek.
'use strict'

// jak dzielić dokument na wpisy: maps – obiekt klucz→wartość, lists – lista rzeczy z „id”, ver – pole z czasem (zamiast porównywania całości)
const DOCS = {
  budowle: { lists: ['list'], def: () => ({ list: [] }) },
  szlaki: { lists: ['list'], def: () => ({ list: [] }) },
  miejsca: { maps: ['named', 'chests', 'furnaces', 'towns', 'dims'], whole: ['spots'], def: () => ({ base: null, beds: { mine: null, owner: null }, named: {}, chests: {}, furnaces: {} }) },
  znane: { maps: ['cols'], ver: (v) => String(v && v.seen), def: () => ({ cols: {} }) },
  magazyn: { maps: ['skrzynie', 'zguby'], def: () => ({ skrzynie: {}, zguby: {} }) }
}
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** Wszystkie wpisy dokumentu: „pole\u0000klucz” → odcisk. */
function prints (name, doc) {
  const D = DOCS[name]; const m = new Map(); const ver = D.ver || ((v) => JSON.stringify(v))
  for (const f of D.maps || []) for (const k of Object.keys(doc[f] || {})) m.set(f + '\u0000' + k, ver(doc[f][k]))
  for (const f of D.lists || []) for (const e of doc[f] || []) m.set(f + '\u0000' + e.id, ver(e))
  for (const f of D.whole || []) if (doc[f] !== undefined) m.set(f + '\u0000', ver(doc[f]))
  return m
}
const read = (name, doc, f, k) => (DOCS[name].whole || []).includes(f) ? doc[f] : (DOCS[name].lists || []).includes(f) ? (doc[f] || []).find(e => String(e.id) === k) : doc[f][k]
/** Podmień zawartość w miejscu (ten sam obiekt), żeby bot, który trzyma np. swoją budowlę, widział zmianę. */
function into (old, val) {
  if (Array.isArray(old) && Array.isArray(val)) { old.length = 0; old.push(...val); return old }
  if (!old || !val || typeof old !== 'object' || typeof val !== 'object' || Array.isArray(old) !== Array.isArray(val)) return val
  for (const k of Object.keys(old)) if (!has(val, k)) delete old[k]
  return Object.assign(old, val)
}

/**
 * docs(name) → dokument tego wątku; send(patch) → wyślij innym; onApply(name, patch) → po wpisaniu cudzej zmiany.
 * changed(name) – ten wątek coś zmienił (zbierane co wait ms); apply(patch) – zmiana z innego wątku.
 */
function createSync ({ docs, send, onApply, wait = 400 }) {
  const known = new Map(); const timers = new Map()
  const base = (name) => { let m = known.get(name); if (!m) known.set(name, m = prints(name, docs(name))); return m }
  const S = {}
  S.flush = (name) => {
    clearTimeout(timers.get(name)); timers.delete(name)
    const doc = docs(name); const was = base(name); const now = prints(name, doc); const set = []; const del = []
    for (const [k, p] of now) if (was.get(k) !== p) { const [f, key] = k.split('\u0000'); set.push([f, key, read(name, doc, f, key)]) }
    for (const k of was.keys()) if (!now.has(k)) del.push(k.split('\u0000'))
    known.set(name, now)
    if (set.length || del.length) send({ name, set, del })
  }
  S.watch = (name) => { if (DOCS[name]) base(name) }
  S.changed = (name) => { if (DOCS[name] && !timers.has(name)) { const t = setTimeout(() => S.flush(name), wait); t.unref?.(); timers.set(name, t) } }
  S.apply = (p) => {
    if (!DOCS[p.name]) return
    if (timers.has(p.name)) S.flush(p.name) // najpierw wyślij własne zmiany, potem wpisz cudze
    const doc = docs(p.name); const D = DOCS[p.name]; const m = base(p.name); const ver = D.ver || ((v) => JSON.stringify(v))
    for (const [f, k, v] of p.set) {
      if ((D.whole || []).includes(f)) doc[f] = into(doc[f], v)
      else if ((D.lists || []).includes(f)) { const l = doc[f] || (doc[f] = []); const i = l.findIndex(e => String(e.id) === k); if (i < 0) l.push(v); else l[i] = into(l[i], v) } else { const o = doc[f] || (doc[f] = {}); o[k] = into(o[k], v) }
      m.set(f + '\u0000' + k, ver(v))
    }
    for (const [f, k] of p.del) {
      if ((D.lists || []).includes(f)) { const i = (doc[f] || []).findIndex(e => String(e.id) === k); if (i >= 0) doc[f].splice(i, 1) } else if (doc[f] && !(D.whole || []).includes(f)) delete doc[f][k]
      m.delete(f + '\u0000' + k)
    }
    if (onApply) onApply(p.name, p)
  }
  S.stop = () => { for (const t of timers.values()) clearTimeout(t); timers.clear() }
  return S
}

/** Kopia pamięci głównego bota w innym wątku – z tym samym wyglądem co store.js (get/mark), ale bez zapisu na dysk. */
function createReplica ({ dir, docs, send, onApply }) {
  const D = {}; for (const n of Object.keys(DOCS)) D[n] = (docs && docs[n]) || DOCS[n].def()
  const sync = createSync({ docs: (n) => D[n], send, onApply })
  for (const n of Object.keys(DOCS)) sync.watch(n)
  const R = { dir, replica: true, sync, get: (n, def) => D[n] || (D[n] = typeof def === 'function' ? def() : def || {}), mark: (n) => sync.changed(n), set: (n, v) => { D[n] = into(D[n], v); sync.changed(n) }, flush () {}, stop () { sync.stop() } }
  return R
}
module.exports = { DOCS, createSync, createReplica }
