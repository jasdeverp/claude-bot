// Udawany świat + bot do testów na sucho (bez serwera Minecraft).
'use strict'
const EventEmitter = require('events')
const { Vec3 } = require('vec3')
const registry = require('prismarine-registry')('26.1')
const Chunk = require('prismarine-chunk')(registry)
const Block = require('prismarine-block')(registry)

function makeBot () {
  const cols = new Map()
  const bot = new EventEmitter()
  // testy piszą „bot.emit('chat', gracz, tekst)” – serwer naprawdę wysyła wiadomość z typem (jak Minecraft 1.19+)
  const rawEmit = bot.emit.bind(bot)
  bot.emit = (ev, ...a) => {
    if (ev === 'chat' || ev === 'whisper') return rawEmit('message', { translate: ev === 'chat' ? 'chat.type.text' : 'commands.message.display.incoming', with: [a[0], a[1]], toString: () => `<${a[0]}> ${a[1]}` }, 'chat', null)
    return rawEmit(ev, ...a)
  }
  bot.registry = registry; bot.version = '26.1'
  bot.game = { dimension: 'overworld', minY: -64, height: 384 }
  bot.username = 'Claude'
  bot.players = {}
  bot.entities = {}
  bot.entity = { position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), height: 1.8, onGround: true, isInWater: false, yaw: 0, effects: {} }
  bot.entities[1] = bot.entity
  bot.health = 20; bot.food = 20; bot.oxygenLevel = 20
  bot.time = { timeOfDay: 6000 }
  bot.inventory = { items: () => bot._items || [], slots: [], emptySlotCount: () => 30, count: () => 0 }
  bot._items = []
  bot.heldItem = null
  bot.isSleeping = false
  const colKey = (x, z) => `${x},${z}`
  bot.world = {
    getColumn: (cx, cz) => cols.get(colKey(cx, cz)),
    getColumnAt: (p) => cols.get(colKey(Math.floor(p.x / 16), Math.floor(p.z / 16)))
  }
  function col (cx, cz, create) {
    let c = cols.get(colKey(cx, cz))
    if (!c && create) { c = new Chunk({ minY: -64, worldHeight: 384 }); cols.set(colKey(cx, cz), c) }
    return c
  }
  bot.setBlock = (p, name, props, silent) => {
    const c = col(Math.floor(p.x / 16), Math.floor(p.z / 16), true)
    const b = registry.blocksByName[name]
    let sid = b.defaultState
    if (props) { const blk = Block.fromProperties(name, props, 0); sid = blk.stateId }
    const lp = new Vec3(p.x & 15, p.y, p.z & 15)
    const old = bot.blockAt(p)
    c.setBlockStateId(lp, sid)
    if (!silent) bot.emit('blockUpdate', old, bot.blockAt(p))
  }
  bot.blockAt = (p) => {
    p = new Vec3(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))
    const c = col(Math.floor(p.x / 16), Math.floor(p.z / 16), false)
    if (!c) return null
    const sid = c.getBlockStateId(new Vec3(p.x & 15, p.y, p.z & 15))
    const b = Block.fromStateId(sid, 0); b.position = p
    return b
  }
  bot.unloadColumn = (cx, cz) => cols.delete(colKey(cx, cz))
  bot.findBlocks = (o) => {
    const c = (o.point || bot.entity.position).floored(); const r = Math.min(o.maxDistance || 16, 32); const out = []
    const match = typeof o.matching === 'function' ? o.matching : Array.isArray(o.matching) ? (b) => o.matching.includes(b.type) : (b) => b.type === o.matching
    for (let x = -r; x <= r; x++) for (let y = -Math.min(r, 16); y <= Math.min(r, 16); y++) for (let z = -r; z <= r; z++) {
      const b = bot.blockAt(c.offset(x, y, z)); if (b && match(b)) out.push(b.position)
    }
    out.sort((a, b) => a.distanceTo(c) - b.distanceTo(c))
    return out.slice(0, o.count || 1)
  }
  bot.findBlock = (o) => { const r = bot.findBlocks(Object.assign({}, o, { count: 1 })); return r.length ? bot.blockAt(r[0]) : null }
  bot.isABed = (b) => /_bed$/.test(b.name)
  bot.chat = (s) => { bot._said = (bot._said || []).concat([s]) }
  bot.whisper = (to, s) => { bot._whispers = (bot._whispers || []).concat([[to, s]]) }
  bot.lookAt = async () => {}; bot.look = async () => {}
  bot.setControlState = () => {}; bot.clearControlStates = () => {}; bot.getControlState = () => false
  bot.dig = async (b) => { bot.setBlock(b.position, 'air') }
  bot.stopDigging = () => {}
  bot.equip = async (it) => { bot.heldItem = it }
  bot.unequip = async () => { bot.heldItem = null }
  bot.recipesFor = () => []; bot.recipesAll = () => []
  bot.closeWindow = () => {}; bot._client = Object.assign(new (require('events'))(), { write: () => {} })
  bot.activateBlock = async (b) => { const pr = b.getProperties(); if ('open' in pr) { for (const dy of [0, pr.half === 'upper' ? -1 : 1]) { const p = b.position.offset(0, dy, 0); const bb = bot.blockAt(p); const pp = bb.getProperties(); pp.open = !pr.open; bot.setBlock(p, bb.name, pp) } } }
  return bot
}

/** Płaski teren: kamień do 62, trawa na 63, powietrze wyżej. */
function flat (bot, r) {
  for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) {
    for (let y = 60; y <= 62; y++) bot.setBlock(new Vec3(x, y, z), 'stone', null, true)
    bot.setBlock(new Vec3(x, 63, z), 'grass_block', null, true)
  }
}
/** Dom 7x7 z desek, drzwi od północy (z = z0), w środku łóżko i skrzynia, ścianka dzieląca na 2 pokoje. */
function house (bot, x0, z0, opts) {
  opts = opts || {}
  const y0 = 64
  for (let x = x0; x < x0 + 7; x++) for (let z = z0; z < z0 + 7; z++) {
    bot.setBlock(new Vec3(x, y0 - 1, z), 'oak_planks', null, true)
    const edge = x === x0 || x === x0 + 6 || z === z0 || z === z0 + 6
    for (let y = y0; y < y0 + 3; y++) if (edge) bot.setBlock(new Vec3(x, y, z), (x === x0 || x === x0 + 6) && (z === z0 || z === z0 + 6) ? 'oak_log' : 'oak_planks', null, true)
    bot.setBlock(new Vec3(x, y0 + 3, z), 'oak_planks', null, true)
  }
  if (opts.wall) for (let z = z0 + 1; z < z0 + 6; z++) for (let y = y0; y < y0 + 3; y++) bot.setBlock(new Vec3(x0 + 3, y, z), 'oak_planks', null, true)
  if (opts.wall) { bot.setBlock(new Vec3(x0 + 3, y0, z0 + 3), 'oak_door', { facing: 'east', half: 'lower', hinge: 'left', open: false, powered: false }, true); bot.setBlock(new Vec3(x0 + 3, y0 + 1, z0 + 3), 'oak_door', { facing: 'east', half: 'upper', hinge: 'left', open: false, powered: false }, true) }
  const dx = x0 + 3 + (opts.wall ? -2 : 0)
  bot.setBlock(new Vec3(dx, y0, z0), 'oak_door', { facing: 'north', half: 'lower', hinge: 'left', open: false, powered: false }, true)
  bot.setBlock(new Vec3(dx, y0 + 1, z0), 'oak_door', { facing: 'north', half: 'upper', hinge: 'left', open: false, powered: false }, true)
  bot.setBlock(new Vec3(x0 + 5, y0, z0 + 5), 'chest', null, true)
  bot.setBlock(new Vec3(x0 + 1, y0, z0 + 5), 'red_bed', { facing: 'south', part: 'foot', occupied: false }, true)
  bot.setBlock(new Vec3(x0 + 1, y0, z0 + 4), 'red_bed', { facing: 'south', part: 'head', occupied: false }, true)
  return { door: [dx, y0, z0], min: [x0, y0 - 1, z0], max: [x0 + 6, y0 + 3, z0 + 6] }
}

module.exports = { makeBot, flat, house, Vec3 }
