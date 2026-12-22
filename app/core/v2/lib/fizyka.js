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

// SZUKANIE BLOKÓW (bot.findBlocks): biblioteka tworzyła pełny blok dla KAŻDEGO z 4096 pól sekcji, także jednolitych (samo
// powietrze, sam kamień – jej skrót przez paletę ich nie obejmuje), więc „gdzie jest stół” zacinało wszystkie boty na 0,5–1,4 s. Tu: najpierw paleta
// sekcji, potem same numery stanów. Ta sama kolejność i ten sam wynik. Zwraca null, gdy trzeba szukać po staremu
// (useExtraInfo: true albo warunek pyta o miejsce, biom, światło lub dane bloku – szablon ich nie ma).
const NEEDS = ['position', 'biome', 'light', 'skyLight', 'blockEntity', 'entity', 'signText', 'painting']
let Octa = null
function find (bot, o) {
  const w = bot.world; const extra = o.useExtraInfo || false
  if (extra === true || !w || !w.getColumn || !bot.registry || !bot.game || bot.game.minY == null) return null
  const m = perBot.get(bot) || setup(bot)
  const fn = typeof o.matching === 'function' ? o.matching : null; const ids = fn ? null : [].concat(o.matching)
  let asks = false
  const known = new Map() // stan → pasuje?
  const fits = (sid) => {
    let r = known.get(sid); if (r !== undefined) return r
    let t = m.tpl.get(sid); if (!t) m.tpl.set(sid, t = m.Block.fromStateId(sid, 0))
    if (!fn) r = ids.indexOf(t.type) >= 0
    else { const b = Object.create(t); for (const k of NEEDS) Object.defineProperty(b, k, { get () { asks = true; return undefined } }); try { r = !!fn(b) } catch (e) { asks = true; r = false } }
    known.set(sid, r); return r
  }
  const at = (o.point || bot.entity.position).floored(); const max = o.maxDistance || 16; const count = o.count || 1; const max2 = max * max
  Octa = Octa || require('prismarine-world').iterators.OctahedronIterator
  const start = new Vec3(Math.floor(at.x / 16), Math.floor(at.y / 16), Math.floor(at.z / 16))
  const it = new Octa(start, Math.ceil((max + 8) / 16)); const seen = new Set()
  const minY = bot.game.minY; const low = Math.abs(minY >> 4); const total = bot.game.height >> 4
  const out = []; let layer = 0
  for (let next = start; next; next = it.next()) {
    const sy = next.y + low; const key = next.x + ',' + next.y + ',' + next.z
    if (sy >= 0 && sy < total && !seen.has(key)) {
      seen.add(key)
      const col = w.getColumn(next.x, next.z); const sec = col && col.sections && col.sections[sy]
      if (col && !col.sections) return null
      const d = sec && sec.data
      if (sec && (!d || !d.get)) return null
      if (d) {
        const pal = d.palette || (d.value !== undefined ? [d.value] : null)
        let any = !pal; if (pal) for (const sid of pal) if (fits(sid)) { any = true; break }
        if (asks) return null
        if (any) {
          const bx = next.x * 16; const by = sy * 16 + minY; const bz = next.z * 16
          for (let x = 0; x < 16; x++) {
            const dx = bx + x - at.x; const dx2 = dx * dx; if (dx2 > max2) continue
            for (let y = 0; y < 16; y++) {
              const dy = by + y - at.y; const dxy = dx2 + dy * dy; if (dxy > max2) continue
              for (let z = 0; z < 16; z++) {
                const dz = bz + z - at.z; const d2 = dxy + dz * dz
                if (d2 > max2 || !fits(d.get((y << 8) | (z << 4) | x))) continue
                const p = new Vec3(bx + x, by + y, bz + z)
                if (extra && !extra(bot.blockAt(p, true))) continue
                out.push({ p, d2 })
              }
            }
          }
          if (asks) return null
        }
      }
    }
    if (layer !== it.apothem && out.length >= count) break // zaczęta warstwa do końca – inaczej ominąłby bliższe
    layer = it.apothem
  }
  return out.sort((a, b) => a.d2 - b.d2).slice(0, count).map(e => e.p)
}

module.exports = { block, straight, stateBlock, oldBlock, find }
