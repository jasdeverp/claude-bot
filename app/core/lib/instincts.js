'use strict'
// Instynkty: szybkie odruchy sprawdzane kilka razy na sekundę.
// Zwracają „odruch” (nazwa + funkcja), który mózg uruchamia z najwyższym priorytetem.

const K = require('./knowledge')
const { nearestEntity, sleep } = require('./util')
const { fight, flee, owner } = require('./skills')

function check (ctx) {
  const { bot, cfg } = ctx
  if (!bot.entity) return null
  const me = bot.entity

  // 1. Lawa / ogień: natychmiast w bok i w górę
  if (me.isInLava || (bot.blockAt(me.position.floored()) || {}).name === 'fire') {
    return { name: 'lawa', urgent: true, run: async () => {
      bot.setControlState('jump', true)
      bot.setControlState('back', true)
      await sleep(1200)
      bot.clearControlStates()
      return 'wyskoczyłem z lawy/ognia'
    } }
  }

  // 2. Tonięcie: płyń do góry
  if (me.isInWater && bot.oxygenLevel !== undefined && bot.oxygenLevel < 8) {
    return { name: 'powietrze', urgent: true, run: async () => {
      bot.setControlState('jump', true)
      for (let i = 0; i < 12 && bot.oxygenLevel < 20; i++) await sleep(250)
      bot.setControlState('jump', false)
      return 'złapałem powietrze'
    } }
  }

  // 3. Creeper blisko: odejdź
  const creeper = nearestEntity(bot, e => e.name === 'creeper', 6)
  if (creeper) {
    return { name: 'creeper', urgent: true, run: async () => { await flee(ctx, creeper, 10); return 'odszedłem od creepera' } }
  }

  // 4. Potwór atakuje mnie albo właściciela
  const o = owner(ctx)
  const threat = nearestEntity(bot, e => K.HOSTILE.has(e.name) && (K.TACTICS[e.name] || K.TACTICS.default) !== 'ignore', 7) ||
    (cfg.behavior.defendOwner && o && nearestEntity(bot, e => K.HOSTILE.has(e.name) && e.position.distanceTo(o.position) < 5, 16))
  if (threat) {
    const tactic = K.TACTICS[threat.name] || K.TACTICS.default
    if (tactic === 'flee' || bot.health <= 6) {
      return { name: 'ucieczka', urgent: true, run: async () => { await flee(ctx, threat, 16, 8000); return `uciekłem przed ${threat.name}` } }
    }
    return { name: 'walka', urgent: true, run: async () => `${threat.name}: ${await fight(ctx, threat, 20000)}` }
  }

  // 5. Głód (tylko gdy bezpiecznie)
  const foods = bot.registry.foodsByName || {}
  if (cfg.behavior.autoEat && bot.food <= 14 && bot.inventory.items().some(i => foods[i.name] && !K.BAD_FOOD.has(i.name))) {
    return { name: 'jedzenie', urgent: false, run: async () => {
      const food = bot.inventory.items().filter(i => foods[i.name] && !K.BAD_FOOD.has(i.name))
        .sort((x, y) => (foods[y.name].foodPoints || 0) - (foods[x.name].foodPoints || 0))[0]
      await bot.equip(food, 'hand')
      await bot.consume()
      return `zjadłem ${food.name}`
    } }
  }
  return null
}

module.exports = { check }
