'use strict'
// Umiejętności bota: każda to async funkcja (ctx, args) => opis wyniku.
// ctx = { bot, cfg, memory, log, say, token }. Długie czynności sprawdzają ctx.token między krokami.

const { goals, Movements } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')
const K = require('./knowledge')
const { sleep, withTimeout, nearestEntity, isExposed, invCounts, fmtPos } = require('./util')

let walkMoves = null
let digMoves = null

function initMovements (bot) {
  walkMoves = new Movements(bot)
  walkMoves.canDig = false          // chodząc nie rozkopuje terenu
  walkMoves.allow1by1towers = false // i nie stawia słupów z ziemi
  walkMoves.scafoldingBlocks = []
  walkMoves.allowParkour = true
  digMoves = new Movements(bot)
  digMoves.allow1by1towers = false
  digMoves.scafoldingBlocks = []
  for (const b of bot.registry.blocksArray) if (K.PROTECTED_BLOCKS.test(b.name)) digMoves.blocksCantBreak.add(b.id)
  bot.pathfinder.setMovements(walkMoves)
}

// Gracz, dla którego bot teraz pracuje: ten, kto wydał polecenie, a domyślnie właściciel z config.json.
const leaderName = (ctx) => ctx.requester || ctx.cfg.bot.owner
const owner = (ctx) => {
  const p = ctx.bot.players[leaderName(ctx)]
  return p && p.entity ? p.entity : null
}

async function goNear (ctx, pos, range = 1, dig = false, ms = 45000) {
  const { bot } = ctx
  ctx.token.check()
  bot.pathfinder.setMovements(dig ? digMoves : walkMoves)
  try {
    await withTimeout(bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, range)), ms, 'dojście')
  } catch (e) {
    ctx.token.check()
    throw new Error(/stopped|changed/i.test(e.message) ? 'droga przerwana' : `nie mogę dojść do ${fmtPos(pos)} (${e.message})`)
  } finally {
    bot.pathfinder.setMovements(walkMoves)
  }
}

// ---------- przedmioty ----------
function resolveItems (bot, text) {
  const n = K.translateItem(text)
  const byName = bot.registry.itemsByName
  if (n.startsWith('*')) {
    const list = bot.registry.itemsArray.filter(i => i.name.endsWith(n.slice(1)))
    if (list.length) return list
  }
  const it = byName[n] || (n.endsWith('es') && byName[n.slice(0, -2)]) || (n.endsWith('s') && byName[n.slice(0, -1)])
  if (!it) throw new Error(`nie znam przedmiotu "${text}"`)
  return [it]
}

function blockIds (bot, text) {
  let n = K.translateItem(text)
  if (K.ORE_FOR[n]) n = K.ORE_FOR[n] // „wykop węgiel” = ruda węgla, „kamień” = blok kamienia
  if (n.startsWith('*')) {
    const ids = bot.registry.blocksArray.filter(b => b.name.endsWith(n.slice(1))).map(b => b.id)
    if (ids.length) return ids
  }
  const b = bot.registry.blocksByName[n]
  if (!b) throw new Error(`nie znam bloku "${text}"`)
  // ruda w obu wersjach (zwykła i deepslate)
  const deep = bot.registry.blocksByName['deepslate_' + n]
  return deep ? [b.id, deep.id] : [b.id]
}

const findInv = (bot, pred) => bot.inventory.items().find(pred)
const countOf = (bot, id) => bot.inventory.items().filter(i => i.type === id).reduce((n, i) => n + i.count, 0)
const itemName = (bot, id) => (bot.registry.items[id] || {}).name || String(id)

function bestTool (bot, kind) { // kind: sword/axe/pickaxe...
  return bot.inventory.items()
    .filter(i => i.name.endsWith('_' + kind))
    .sort((a, b) => K.tierOf(b.name) - K.tierOf(a.name))[0] || null
}

async function equipBestArmor (bot) {
  const slots = { helmet: ['head', 5], chestplate: ['torso', 6], leggings: ['legs', 7], boots: ['feet', 8] }
  for (const [piece, [dest, slot]] of Object.entries(slots)) {
    const worn = bot.inventory.slots[slot]
    const cand = bot.inventory.items().filter(i => i.name.endsWith('_' + piece))
      .sort((a, b) => K.tierOf(b.name, K.ARMOR_TIERS) - K.tierOf(a.name, K.ARMOR_TIERS))[0]
    if (cand && (!worn || K.tierOf(cand.name, K.ARMOR_TIERS) > K.tierOf(worn.name, K.ARMOR_TIERS))) {
      await bot.equip(cand, dest).catch(() => {})
    }
  }
}

function placeSpotNear (bot) { // wolne miejsce na ziemi obok bota
  const base = bot.entity.position.floored()
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const ground = bot.blockAt(base.offset(dx, -1, dz))
    const spot = bot.blockAt(base.offset(dx, 0, dz))
    const above = bot.blockAt(base.offset(dx, 1, dz))
    if (ground && ground.boundingBox === 'block' && spot && spot.name === 'air' && above && above.name === 'air') return ground
  }
  return null
}

async function placeFromInventory (ctx, itemNameStr) {
  const { bot } = ctx
  const item = findInv(bot, i => i.name === itemNameStr)
  if (!item) return null
  const ground = placeSpotNear(bot)
  if (!ground) throw new Error(`nie mam gdzie postawić ${itemNameStr}`)
  await bot.equip(item, 'hand')
  await bot.placeBlock(ground, new Vec3(0, 1, 0))
  return bot.blockAt(ground.position.offset(0, 1, 0))
}

async function findOrPlace (ctx, blockName, itemNameStr = blockName) {
  const { bot } = ctx
  const near = bot.findBlock({ matching: bot.registry.blocksByName[blockName].id, maxDistance: 32 })
  if (near) return near
  return placeFromInventory(ctx, itemNameStr)
}

// ---------- crafting: plan na „udawanym” ekwipunku, potem wykonanie ----------
function planCraft (bot, itemId, count, depth, stack, inv, table) {
  if (stack.has(itemId)) throw new Error('cykl')
  stack = new Set(stack).add(itemId)
  const tableId = bot.registry.itemsByName.crafting_table.id
  const recipes = bot.recipesAll(itemId, null, true)
  if (!recipes.length) throw new Error(`${itemName(bot, itemId)} trzeba zdobyć`)
  let firstMissing = null
  for (const recipe of recipes) {
    const sim = { ...inv }
    const steps = []
    let hasTable = table
    const times = Math.ceil(count / recipe.result.count)
    try {
      if (recipe.requiresTable && !hasTable) {
        if ((sim[tableId] || 0) === 0) steps.push(...planCraft(bot, tableId, 1, 2, stack, sim, false).steps)
        sim[tableId] -= 1
        hasTable = true
      }
      // Składniki mogą się „podbierać” (patyki zjadają deski na kilof), więc dorabiamy do skutku.
      for (let pass = 0; pass < 4; pass++) {
        const missing = recipe.delta.filter(d => d.count < 0 && -d.count * times > (sim[d.id] || 0))
        if (!missing.length) break
        for (const d of missing) {
          const need = -d.count * times - (sim[d.id] || 0)
          if (need <= 0) continue
          if (depth <= 0) throw new Error(`${need} ${itemName(bot, d.id)}`)
          const r = planCraft(bot, d.id, need, depth - 1, stack, sim, hasTable)
          steps.push(...r.steps)
          hasTable = r.hasTable
        }
      }
      for (const d of recipe.delta) {
        sim[d.id] = (sim[d.id] || 0) + d.count * times
        if (sim[d.id] < 0) throw new Error(`${-sim[d.id]} ${itemName(bot, d.id)}`)
      }
    } catch (e) {
      if (!firstMissing && e.message !== 'cykl') firstMissing = e.message
      continue
    }
    for (const k of Object.keys(sim)) inv[k] = sim[k]
    steps.push({ recipe, times })
    return { steps, hasTable }
  }
  throw new Error(firstMissing || `brak składników na ${itemName(bot, itemId)}`)
}

async function craftId (ctx, itemId, count) {
  const { bot } = ctx
  const inv = {}
  for (const it of bot.inventory.items()) inv[it.type] = (inv[it.type] || 0) + it.count
  const near = !!bot.findBlock({ matching: bot.registry.blocksByName.crafting_table.id, maxDistance: 32 })
  let plan
  try {
    plan = planCraft(bot, itemId, count, 3, new Set(), inv, near)
  } catch (e) {
    const what = /_(log|planks|wood|stem)\b/.test(e.message) ? 'drewna (kłody dowolnego gatunku)' : e.message
    throw new Error(`nie zrobię ${itemName(bot, itemId)}, brakuje: ${what}`)
  }
  for (const { recipe, times } of plan.steps) {
    ctx.token.check()
    let table = null
    if (recipe.requiresTable) {
      table = await findOrPlace(ctx, 'crafting_table')
      if (!table) throw new Error('potrzebny stół rzemieślniczy')
      await goNear(ctx, table.position, 2)
    }
    await bot.craft(recipe, times, table)
  }
}

// ---------- walka i ucieczka ----------
async function fight (ctx, mob, ms = 20000) {
  const { bot } = ctx
  const weapon = bestTool(bot, 'sword') || bestTool(bot, 'axe')
  if (weapon) await bot.equip(weapon, 'hand').catch(() => {})
  const end = Date.now() + ms
  try {
    while (mob.isValid && Date.now() < end) {
      ctx.token.check()
      if (bot.health <= 6) throw new Error('za mało życia na walkę')
      const d = mob.position.distanceTo(bot.entity.position)
      if (d > 3) bot.pathfinder.setGoal(new goals.GoalFollow(mob, 2), true)
      else {
        bot.pathfinder.setGoal(null)
        await bot.lookAt(mob.position.offset(0, (mob.height || 1.6) * 0.8, 0), true)
        bot.attack(mob)
      }
      await sleep(650) // pełna siła ciosu wymaga odczekania
    }
  } finally {
    bot.pathfinder.setGoal(null)
  }
  return mob.isValid ? 'walka przerwana' : 'pokonany'
}

async function flee (ctx, threat, dist = 12, ms = 6000) {
  const { bot } = ctx
  bot.pathfinder.setMovements(walkMoves)
  bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(threat, dist)), true)
  const end = Date.now() + ms
  while (Date.now() < end && threat.isValid && threat.position.distanceTo(bot.entity.position) < dist) await sleep(250)
  bot.pathfinder.setGoal(null)
  return 'uciekłem'
}

// ---------- umiejętności dostępne dla poleceń i AI ----------
const SKILLS = {
  async goto (ctx, a) {
    const p = a.place ? ctx.memory.getPlace(a.place) : { x: Number(a.x), y: Number(a.y), z: Number(a.z) }
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite)) throw new Error(a.place ? `nie znam miejsca "${a.place}"` : 'złe współrzędne')
    if (ctx.bot.entity.position.distanceTo(new Vec3(p.x, p.y, p.z)) > 300) throw new Error('za daleko (max 300 kratek)')
    await goNear(ctx, p, 1, false, 120000)
    return `jestem na ${fmtPos(p)}`
  },

  async come (ctx) {
    const o = owner(ctx)
    if (!o) throw new Error('nie widzę Cię – jesteś za daleko')
    await goNear(ctx, o.position, 2)
    return 'jestem przy Tobie'
  },

  async follow (ctx) {
    const { bot } = ctx
    const dist = ctx.cfg.behavior.followDistance || 3
    try {
      while (true) {
        ctx.token.check()
        const o = owner(ctx)
        if (o && o.position.distanceTo(bot.entity.position) > dist + 1) bot.pathfinder.setGoal(new goals.GoalFollow(o, dist), true)
        await sleep(500)
      }
    } finally {
      bot.pathfinder.setGoal(null)
    }
  },

  async collect (ctx, a) { // wykop i zbierz bloki
    const { bot } = ctx
    const count = Math.min(Math.max(1, Number(a.count) || 1), 64)
    const ids = blockIds(bot, a.block)
    const skip = new Set()
    let mined = 0
    while (mined < count) {
      ctx.token.check()
      const all = bot.findBlocks({ matching: ids, maxDistance: 48, count: 64 }).filter(p => !skip.has(p.toString()))
      const exposed = all.filter(p => isExposed(bot, p)) // najpierw widoczne, bez kopania tuneli
      const pos = (exposed.length ? exposed : all)[0]
      if (!pos) break
      try {
        await goNear(ctx, pos, 2, true)
        const block = bot.blockAt(pos)
        if (!block || !ids.includes(block.type)) { skip.add(pos.toString()); continue }
        const tool = bot.pathfinder.bestHarvestTool(block)
        if (tool) await bot.equip(tool, 'hand')
        if (block.harvestTools && !block.canHarvest(bot.heldItem ? bot.heldItem.type : null)) {
          const need = K.PICKAXE_NEEDED[block.name]
          throw Object.assign(new Error(`do ${block.name} potrzebny ${need ? need + ' ' : 'lepszy '}kilof`), { fatal: true })
        }
        await bot.dig(block)
        mined++
        await goNear(ctx, pos, 0).catch(() => {}) // podnieś drop
      } catch (e) {
        ctx.token.check()
        if (e.fatal) throw e
        skip.add(pos.toString())
        if (skip.size > 10) break
      }
    }
    if (!mined) throw new Error(`nie znalazłem w zasięgu: ${a.block}`)
    return `wykopałem ${mined}x ${a.block}`
  },

  async craft (ctx, a) {
    const count = Math.min(Math.max(1, Number(a.count) || 1), 64)
    let lastErr = null
    for (const item of resolveItems(ctx.bot, a.item)) {
      try { await craftId(ctx, item.id, count); return `zrobiłem ${count}x ${item.name}` } catch (e) {
        if (e.cancelled) throw e
        lastErr = e
      }
    }
    throw lastErr
  },

  async smelt (ctx, a) {
    const { bot } = ctx
    const want = K.translateItem(a.item)
    const count = Math.min(Math.max(1, Number(a.count) || 1), 64)
    // a.item może być wejściem (raw_iron) albo wynikiem (iron_ingot)
    const input = K.smeltResult(want) ? findInv(bot, i => i.name === want)
      : findInv(bot, i => K.smeltResult(i.name) === want)
    if (!input) throw new Error(`nie mam czego przetopić na ${want}`)
    const fuel = bot.inventory.items().filter(i => i !== input && K.fuelValue(i.name) > 0)
      .sort((x, y) => K.fuelValue(y.name) - K.fuelValue(x.name))[0]
    if (!fuel) throw new Error('nie mam paliwa (węgiel, deski, drewno)')

    let furnaceBlock = bot.findBlock({ matching: bot.registry.blocksByName.furnace.id, maxDistance: 32 })
    if (!furnaceBlock) {
      if (!findInv(bot, i => i.name === 'furnace')) await craftId(ctx, bot.registry.itemsByName.furnace.id, 1)
      furnaceBlock = await placeFromInventory(ctx, 'furnace')
    }
    await goNear(ctx, furnaceBlock.position, 2)
    const n = Math.min(count, input.count)
    const fuelNeeded = Math.min(fuel.count, Math.ceil(n / K.fuelValue(fuel.name)))
    const furnace = await bot.openFurnace(furnaceBlock)
    let got = 0
    try {
      if (!furnace.fuelItem()) await furnace.putFuel(fuel.type, null, fuelNeeded)
      await furnace.putInput(input.type, null, n)
      const end = Date.now() + n * 10500 + 5000 // 10 s na sztukę
      while (got < n && Date.now() < end) {
        ctx.token.check()
        await sleep(1000)
        const out = furnace.outputItem()
        if (out) { got += out.count; await furnace.takeOutput() }
      }
    } finally {
      furnace.close()
    }
    if (!got) throw new Error('piec nic nie wydał')
    return `przetopiłem ${got}x na ${K.smeltResult(input.name)}`
  },

  async place (ctx, a) {
    const { bot } = ctx
    const target = new Vec3(Number(a.x), Number(a.y), Number(a.z)).floored()
    const items = resolveItems(bot, a.item)
    const item = findInv(bot, i => items.some(x => x.id === i.type))
    if (!item) throw new Error(`nie mam ${a.item}`)
    const here = bot.blockAt(target)
    if (here && !['air', 'cave_air', 'water', 'short_grass', 'tall_grass'].includes(here.name)) throw new Error(`miejsce zajęte (${here.name})`)
    await goNear(ctx, target, 3)
    for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
      const ref = bot.blockAt(target.offset(dx, dy, dz))
      if (ref && ref.boundingBox === 'block') {
        await bot.equip(item, 'hand')
        await bot.placeBlock(ref, new Vec3(-dx, -dy, -dz))
        return `postawiłem ${item.name}`
      }
    }
    throw new Error('nie ma się o co oprzeć')
  },

  async equip (ctx, a) {
    const items = resolveItems(ctx.bot, a.item)
    const item = findInv(ctx.bot, i => items.some(x => x.id === i.type))
    if (!item) throw new Error(`nie mam ${a.item}`)
    await ctx.bot.equip(item, /_helmet$/.test(item.name) ? 'head' : /_chestplate$/.test(item.name) ? 'torso' : /_leggings$/.test(item.name) ? 'legs' : /_boots$/.test(item.name) ? 'feet' : 'hand')
    return `założyłem ${item.name}`
  },

  async eat (ctx) {
    const { bot } = ctx
    const foods = bot.registry.foodsByName || {}
    const food = bot.inventory.items().filter(i => foods[i.name] && !K.BAD_FOOD.has(i.name))
      .sort((x, y) => (foods[y.name].foodPoints || 0) - (foods[x.name].foodPoints || 0))[0]
    if (!food) throw new Error('nie mam jedzenia')
    if (bot.food >= 20) return 'nie jestem głodny'
    await bot.equip(food, 'hand')
    await bot.consume()
    return `zjadłem ${food.name}`
  },

  async sleep (ctx) {
    const { bot } = ctx
    if (bot.time.isDay && !bot.thunderState) throw new Error('w dzień nie da się spać')
    const bed = bot.findBlock({ matching: b => bot.isABed(b), maxDistance: 48 })
    if (!bed) throw new Error('nie znam łóżka w pobliżu')
    await goNear(ctx, bed.position, 2)
    await bot.sleep(bed)
    ctx.memory.rememberPos('beds', bed.position)
    while (bot.isSleeping) { ctx.token.check(); await sleep(1000) }
    return 'wyspany'
  },

  async attack (ctx, a) {
    const mob = nearestEntity(ctx.bot, e => e.name === a.mob && e.type !== 'player', 24)
    if (!mob) throw new Error(`nie widzę ${a.mob}`)
    return fight(ctx, mob)
  },

  async pickup (ctx) {
    let n = 0
    for (let i = 0; i < 10; i++) {
      ctx.token.check()
      const drop = nearestEntity(ctx.bot, e => e.name === 'item', 12)
      if (!drop) break
      await goNear(ctx, drop.position, 0, false, 10000).catch(() => {})
      n++
      await sleep(250)
    }
    return n ? 'pozbierałem przedmioty' : 'nic nie leży w pobliżu'
  },

  async give (ctx, a) {
    const { bot } = ctx
    const items = resolveItems(bot, a.item)
    const stacks = bot.inventory.items().filter(i => items.some(x => x.id === i.type))
    if (!stacks.length) throw new Error(`nie mam ${a.item}`)
    const o = owner(ctx)
    if (!o) throw new Error('nie widzę Cię')
    await goNear(ctx, o.position, 2)
    await bot.lookAt(o.position.offset(0, 1.6, 0), true)
    let left = Number(a.count) || Infinity
    let given = 0
    for (const s of stacks) {
      if (left <= 0) break
      const n = Math.min(left, s.count)
      await bot.toss(s.type, null, n)
      left -= n; given += n
    }
    return `dałem Ci ${given}x ${stacks[0].name}`
  },

  async deposit (ctx, a) { // odłóż do skrzyni (nie oddaje narzędzi, zbroi i jedzenia, chyba że wskazano przedmiot)
    const { bot } = ctx
    const chest = bot.findBlock({ matching: b => /^(chest|barrel|trapped_chest)$/.test(b.name), maxDistance: 32 })
    if (!chest) throw new Error('nie widzę skrzyni w pobliżu')
    await goNear(ctx, chest.position, 2)
    const keep = (i) => /_(pickaxe|axe|sword|shovel|hoe|helmet|chestplate|leggings|boots)$|^(shield|torch|bow|arrow)$/.test(i.name) || (bot.registry.foodsByName || {})[i.name]
    const want = a.item ? resolveItems(bot, a.item).map(x => x.id) : null
    const container = await bot.openContainer(chest)
    let n = 0
    try {
      for (const it of bot.inventory.items()) {
        if (want ? !want.includes(it.type) : keep(it)) continue
        await container.deposit(it.type, null, it.count).then(() => { n += it.count }).catch(() => {})
      }
    } finally { container.close() }
    ctx.memory.rememberPos('chests', chest.position)
    return n ? `odłożyłem ${n} przedmiotów` : 'nie było czego odłożyć'
  },

  async withdraw (ctx, a) {
    const { bot } = ctx
    const want = resolveItems(bot, a.item).map(x => x.id)
    const chests = bot.findBlocks({ matching: b => /^(chest|barrel|trapped_chest)$/.test(b.name), maxDistance: 32, count: 10 })
    let left = Number(a.count) || 64
    for (const pos of chests) {
      ctx.token.check()
      await goNear(ctx, pos, 2)
      const c = await bot.openContainer(bot.blockAt(pos))
      try {
        for (const it of c.containerItems()) {
          if (left <= 0 || !want.includes(it.type)) continue
          const n = Math.min(left, it.count)
          await c.withdraw(it.type, null, n)
          left -= n
        }
      } finally { c.close() }
      if (left <= 0) break
    }
    if (left === (Number(a.count) || 64)) throw new Error(`nie ma ${a.item} w skrzyniach w pobliżu`)
    return `wziąłem ${a.item}`
  },

  async say (ctx, a) { ctx.say(String(a.text || '').slice(0, 240)); return 'powiedziane' },

  async wait (ctx, a) {
    const s = Math.min(Math.max(0, Number(a.seconds) || 1), 30)
    for (let i = 0; i < s * 4; i++) { ctx.token.check(); await sleep(250) }
    return `czekałem ${s}s`
  },

  async recover (ctx) { // po śmierci: idź na miejsce i zbierz rzeczy
    const d = ctx.memory.data.lastDeath
    if (!d) throw new Error('nie pamiętam, gdzie zginąłem')
    await goNear(ctx, d, 2, false, 180000)
    await SKILLS.pickup(ctx)
    return 'odzyskałem swoje rzeczy'
  },

  async remember (ctx, a) {
    const p = ctx.bot.entity.position
    ctx.memory.setPlace(a.name || 'baza', p)
    return `zapamiętałem „${a.name || 'baza'}” na ${fmtPos(p)}`
  }
}

module.exports = { planCraft, SKILLS, initMovements, goNear, fight, flee, equipBestArmor, bestTool, resolveItems, owner, leaderName, invCounts }
