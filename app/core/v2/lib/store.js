// Trwała pamięć bota: pliki JSON w claude-bridge/claude-pamiec/ (zapis z opóźnieniem, atomowo).
// Jednorazowo przenosi starą pamięć (bot-base/bot-bed/bot-budowy/bot-szlaki/bot-wiedza) z wersji 1.
'use strict'
const fs = require('fs')
const path = require('path')
const U = require('./util')

function createStore (dir) {
  const cache = {}
  const dirty = new Set()
  const file = (name) => path.join(dir, name + '.json')

  function get (name, def) {
    if (!cache[name]) cache[name] = U.readJson(file(name)) || (typeof def === 'function' ? def() : (def || {}))
    return cache[name]
  }
  let timer
  function set (name, val) { cache[name] = val; mark(name) }
  function mark (name) {
    dirty.add(name)
    if (!timer) timer = setTimeout(() => store.prof ? store.prof.measure('Pamięć', flush) : flush(), 3000)
  }
  function flush () {
    clearTimeout(timer)
    timer = null
    for (const n of [...dirty]) {
      dirty.delete(n)
      try { U.writeJson(file(n), cache[n]) } catch (e) { U.log('store ' + n + ': ' + e.message) }
    }
  }
  const store = { get, set, mark, flush, dir, stop: flush }
  return store
}

/** Przenosi pamięć z wersji 1 (tylko raz; stare pliki zostają nietknięte). */
function migrateV1 (store, bridge) {
  const meta = store.get('meta', { v: 2 })
  if (meta.migratedV1) return []
  const out = []
  const old = (n) => U.readJson(path.join(bridge, n))
  const places = store.get('miejsca', () => ({ base: null, beds: { mine: null, owner: null }, named: {}, chests: {}, furnaces: {} }))
  const base = old('bot-base.json')
  if (base && base.pos && !places.base) { places.base = base.pos; out.push('baza') }
  const bed = old('bot-bed.json')
  if (bed) {
    if (bed.pos && !places.beds.mine) { places.beds.mine = bed.pos; out.push('moje łóżko') }
    if (bed.owner && !places.beds.owner) { places.beds.owner = bed.owner; out.push('łóżko właściciela') }
  }
  const know = old('bot-wiedza.json')
  if (know) {
    for (const [k, v] of Object.entries(know.places || {})) places.named[k] = v.pos || v
    store.set('wiedza', { facts: know.facts || [], macros: know.macros || {}, schem: know.schem || {} })
    out.push('wiedza')
  }
  store.mark('miejsca')
  const builds = old('bot-budowy.json')
  if (Array.isArray(builds)) {
    const B = store.get('budowle', () => ({ list: [] }))
    for (const p of builds) {
      if (!/gotowy|w toku|niedokończony/.test(p.status || '')) continue
      const sz = p.size || (p.plan === 'duzy' ? [7, 7] : [5, 5])
      const o = p.origin
      const doors = p.rooms && p.rooms.door ? [p.rooms.door] : []
      B.list.push({
        id: 'b' + o.join('_'), name: 'dom (' + (p.plan === 'duzy' ? 'duży' : 'mały') + ')', owner: U.owner(), made: 'Claude (builder v1)',
        min: [o[0] - 1, o[1], o[2] - 1], max: [o[0] + sz[0], o[1] + 9, o[2] + sz[1]], doors, plan: p.plan, wood: p.wood, status: p.status, t: p.t || Date.now()
      })
    }
    store.mark('budowle'); out.push('budowle: ' + B.list.length)
  }
  const tr = old('bot-szlaki.json')
  if (Array.isArray(tr)) { store.set('szlaki', { list: tr.map(t => ({ id: t.id, pts: t.pts, uses: t.uses || 1, t: t.t || Date.now() })) }); out.push('szlaki: ' + tr.length) }
  meta.migratedV1 = Date.now(); store.mark('meta'); store.flush()
  return out
}

module.exports = { createStore, migrateV1 }
