'use strict'
// MINECRAFT 26.3 (3.8.0): biblioteki (minecraft-data, minecraft-protocol, mineflayer) znają gry do 26.1.2, a 26.3 zmieniło
// część pakietów. Dane tej wersji leżą w app/core/dane/26.3, a zmiany w kodzie bibliotek nakłada patches.js.
// Wszystko działa TYLKO na 26.3 – na starszych wersjach biblioteki robią dokładnie to, co wcześniej.
// Gdy biblioteki wydadzą 26.3 same: usunąć ten plik, folder danych i reguły z patches.js.
const fs = require('fs'); const path = require('path'); const zlib = require('zlib')

const VERSION = '26.3'
const DIR = path.join(__dirname, '..', '..', 'dane', VERSION)
const cache = {}
const read = (key) => cache[key] || (cache[key] = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(DIR, key + '.json.br')))))

/** minecraft-data/data.js: dokłada pc['26.3'] (pliki czytane dopiero, gdy ktoś o nie zapyta – jak w bibliotece). */
function addData (data) {
  const old = data.pc['26.1']
  if (!old || data.pc[VERSION]) return data // biblioteka zna już 26.3 → jej dane są ważniejsze
  const d = {}
  // windows i mapIcons nie zmieniły się od 1.20
  for (const k of ['windows', 'mapIcons']) Object.defineProperty(d, k, { enumerable: true, get: () => old[k] })
  for (const f of fs.readdirSync(DIR)) if (f.endsWith('.json.br')) { const k = f.slice(0, -8); Object.defineProperty(d, k, { enumerable: true, get: () => read(k) }) }
  data.pc[VERSION] = d
  return data
}

/** Nowe cechy protokołu 26.3 (bot.supportFeature). */
const FEATURES = ['playerActionHasChangeDestroyDirection', 'swingUsesPunchPacket', 'teleportConfirmHasPosition', 'animateWithoutSwings']
function addFeatures (list) {
  const known = new Set(list.map(f => f.name))
  return list.concat(FEATURES.filter(n => !known.has(n)).map(name => ({ name, description: '26.3', versions: [VERSION, 'latest'] })))
}

// ---------- ruch istot: jedna zmiana pozycji albo kilka kroków po kolei ----------
// varint: bit 0 = stoi na ziemi, reszta = liczba kroków; 0 kroków → jeden zwykły ruch (3 × i16)
const { varint } = require('protodef').types
const { PartialReadError } = require('protodef').utils
function readDelta (buffer, offset) {
  const p = varint[0](buffer, offset); let o = offset + p.size
  const n = p.value >>> 1; const steps = []
  for (let i = 0; i < Math.max(1, n); i++) {
    let ticks = 0
    if (n) { const t = varint[0](buffer, o); ticks = t.value; o += t.size }
    if (o + 6 > buffer.length) throw new PartialReadError('entityDelta')
    steps.push({ dX: buffer.readInt16BE(o), dY: buffer.readInt16BE(o + 2), dZ: buffer.readInt16BE(o + 4), ticks }); o += 6
  }
  return { value: { onGround: !!(p.value & 1), steps }, size: o - offset }
}
const linear = (v) => v.steps.length === 1 && !v.steps[0].ticks
const head = (v) => (v.onGround ? 1 : 0) | ((linear(v) ? 0 : v.steps.length) << 1)
function writeDelta (v, buffer, offset) {
  let o = varint[1](head(v), buffer, offset)
  for (const s of v.steps) {
    if (!linear(v)) o = varint[1](s.ticks, buffer, o)
    buffer.writeInt16BE(s.dX, o); buffer.writeInt16BE(s.dY, o + 2); buffer.writeInt16BE(s.dZ, o + 4); o += 6
  }
  return o
}
const sizeDelta = (v) => varint[2](head(v)) + v.steps.reduce((n, s) => n + 6 + (linear(v) ? 0 : varint[2](s.ticks)), 0)
const entityDelta = [readDelta, writeDelta, sizeDelta]

/** Przesuwa istotę o wszystkie kroki z pakietu. */
function move (entity, delta) { for (const s of delta.steps) entity.position.translate(s.dX / 4096, s.dY / 4096, s.dZ / 4096) }
/** Pozycja z sync_entity_position: 26.3 daje jedną albo listę kroków (liczy się ostatni) i nie podaje już prędkości. */
function sync (entity, packet) {
  const at = packet.positionType === 'stepped' ? packet.steps[packet.steps.length - 1] : packet
  if (at) entity.position.set(at.x, at.y, at.z)
}

module.exports = { VERSION, FEATURES, addData, addFeatures, entityDelta, move, sync }
