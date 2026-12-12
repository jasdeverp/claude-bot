'use strict'
// Drobne narzędzia wspólne dla wszystkich modułów.

const fs = require('fs')
const path = require('path')

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function withTimeout (promise, ms, what = 'operacja') {
  let t
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { t = setTimeout(() => reject(new Error(`${what}: przekroczono czas`)), ms) })
  ]).finally(() => clearTimeout(t))
}

// Token przerwania: każda długa czynność sprawdza go między krokami.
class CancelToken {
  constructor () { this.cancelled = false; this.reason = null }
  cancel (reason = 'przerwano') { this.cancelled = true; this.reason = reason }
  check () { if (this.cancelled) { const e = new Error(this.reason); e.cancelled = true; throw e } }
}

function invCounts (bot) {
  const inv = {}
  for (const it of bot.inventory.items()) inv[it.name] = (inv[it.name] || 0) + it.count
  return inv
}

function invDiff (before, after) {
  const out = []
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const d = (after[k] || 0) - (before[k] || 0)
    if (d) out.push(`${d > 0 ? '+' : ''}${d} ${k}`)
  }
  return out.join(', ') || 'bez zmian'
}

function nearestEntity (bot, filter, maxDist = 16) {
  let best = null
  let bestD = maxDist
  for (const e of Object.values(bot.entities)) {
    if (!e || e === bot.entity || !e.position || !filter(e)) continue
    const d = e.position.distanceTo(bot.entity.position)
    if (d < bestD) { best = e; bestD = d }
  }
  return best
}

const AIRLIKE = new Set(['air', 'cave_air', 'void_air', 'water', 'short_grass', 'tall_grass'])

function isExposed (bot, pos) {
  for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const n = bot.blockAt(pos.offset(dx, dy, dz))
    if (n && AIRLIKE.has(n.name)) return true
  }
  return false
}

function fmtPos (p) { return p ? `${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)}` : '?' }

function loadJson (file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return fallback }
}

function saveJson (file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
  fs.renameSync(tmp, file) // zapis atomowy: brak uszkodzonych plików przy awarii
}

module.exports = { sleep, withTimeout, CancelToken, invCounts, invDiff, nearestEntity, isExposed, fmtPos, loadJson, saveJson, AIRLIKE }
