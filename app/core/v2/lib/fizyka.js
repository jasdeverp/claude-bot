'use strict'
// 3.7: LŻEJSZA FIZYKA. Pomiar 20 botów: najgorsze zacięcia (0,5 s) robiło sprawdzanie „czy dojdę prosto do celu” –
// do 200 ticków fizyki naraz, a każdy tick budował od zera kilkadziesiąt pełnych bloków (biom, światło, dane bloku).
// Fizyka potrzebuje tylko kształtu, rodzaju i miejsca bloku, więc dostaje blok z gotowego szablonu dla danego stanu.
// Nakładane w patches.js (mineflayer/physics.js i mineflayer-pathfinder/physics.js).
const { Vec3 } = require('vec3')
const TEREN = require('./teren')

const templates = new WeakMap() // registry → Map(stan bloku → gotowy blok)
const perBot = new WeakMap() // bot → ostatni chunk (fizyka pyta w kółko o te same okolice)

function setup (bot) {
  const Block = require('prismarine-block')(bot.registry)
  let tpl = templates.get(bot.registry); if (!tpl) templates.set(bot.registry, tpl = new Map())
  const m = { Block, tpl, world: null, cx: 0, cz: 0, col: null }
  const drop = () => { m.world = null; m.col = null }
  if (bot.on) { bot.on('chunkColumnLoad', drop); bot.on('chunkColumnUnload', drop) }
  perBot.set(bot, m)
  return m
}

// to samo co bot.blockAt(pos, false), ale bez biomu, światła i danych bloku (skrzynia, znak) – do fizyki
function block (bot, pos) {
  const w = bot.world
  if (!w || !w.getColumn || !bot.registry) return bot.blockAt(pos, false)
  const m = perBot.get(bot) || setup(bot)
  const x = Math.floor(pos.x); const y = Math.floor(pos.y); const z = Math.floor(pos.z)
  const cx = x >> 4; const cz = z >> 4
  let col = m.col
  if (m.world !== w || cx !== m.cx || cz !== m.cz || !col) {
    col = w.getColumn(cx, cz)
    if (!col) return null // brak chunka nie jest zapamiętywany
    m.world = w; m.cx = cx; m.cz = cz; m.col = col
  }
  if (!col.getBlockStateId) return bot.blockAt(pos, false)
  const sid = col.minY != null && (y < col.minY || y >= col.minY + col.worldHeight) ? 0 : col.getBlockStateId({ x: x & 15, y, z: z & 15 })
  let t = m.tpl.get(sid); if (!t) m.tpl.set(sid, t = m.Block.fromStateId(sid, 0))
  const b = Object.create(t); b.position = new Vec3(x, y, z)
  return b
}

// „czy dojdę prosto”: ta sama symulacja co w bibliotece, tylko kończy się wcześniej, gdy wynik jest już pewny:
// – bot stoi w miejscu (ściana): kolejne ticki dadzą dokładnie to samo,
// – minęło dużo więcej czasu, niż trwa dojście (nawet w wodzie czy po piasku dusz) – wcześniej zawsze do 200 ticków (10 s)
function straight (ph, target, sprint, reached) {
  const p0 = ph.bot.entity.position
  const max = Math.min(200, 30 + Math.ceil(Math.hypot(target.x - p0.x, target.z - p0.z) / 0.05))
  const vel = (s) => s.vel || { x: 0, y: 0, z: 0 }
  let x = NaN; let y = NaN; let z = NaN; let vx = NaN; let vy = NaN; let vz = NaN; let same = 0
  return ph.simulateUntil((s) => {
    if (reached(s)) return true
    const v = vel(s)
    same = s.pos.x === x && s.pos.y === y && s.pos.z === z && v.x === vx && v.y === vy && v.z === vz ? same + 1 : 0
    x = s.pos.x; y = s.pos.y; z = s.pos.z; vx = v.x; vy = v.y; vz = v.z
    return same >= 2
  }, ph.getController(target, false, sprint), max)
}

// zmiana bloku od serwera: biblioteka budowała 4 pełne bloki na każdy zmieniony (i to w każdym bocie). Zdarzenie „blockUpdate”
// potrzebuje rodzaju, stanu i miejsca – szablon na stan, wspólny dla tego samego typu chunka
const updates = new WeakMap() // klasa chunka → Map(stan → blok)
function stateBlock (chunk, p, sid = chunk.getBlockStateId(p)) {
  let m = updates.get(chunk.constructor); if (!m) updates.set(chunk.constructor, m = { tpl: new Map(), Block: chunk.getBlock(p).constructor })
  let t = m.tpl.get(sid); if (!t) m.tpl.set(sid, t = m.Block.fromStateId(sid, 0))
  return Object.create(t)
}
// blok sprzed zmiany – także wtedy, gdy inny bot zapisał ją już we wspólnym chunku (dziennik w teren.js)
function oldBlock (world, chunk, p, pos, to) {
  let from = chunk.getBlockStateId(p)
  if (from === to) { const b = TEREN.before(world, pos, to); if (b != null) from = b } else TEREN.change(world, pos, from, to)
  return stateBlock(chunk, p, from)
}

module.exports = { block, straight, stateBlock, oldBlock }
