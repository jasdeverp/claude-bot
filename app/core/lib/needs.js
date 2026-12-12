'use strict'
// Potrzeby: wolniejsza ocena sytuacji. Z niej biorą się sugestie dla gracza i zajęcia w wolnym czasie.
// Każda potrzeba: { id, score 0..1, text (sugestia), job (co zrobić po „tak”) }.

const K = require('./knowledge')

function foodStock (bot) {
  const foods = bot.registry.foodsByName || {}
  return bot.inventory.items().filter(i => foods[i.name] && !K.BAD_FOOD.has(i.name)).reduce((n, i) => n + i.count, 0)
}

const has = (bot, re) => bot.inventory.items().some(i => re.test(i.name))
const count = (bot, re) => bot.inventory.items().filter(i => re.test(i.name)).reduce((n, i) => n + i.count, 0)

function assess (ctx) {
  const { bot } = ctx
  const needs = []
  const stock = foodStock(bot)
  const raw = count(bot, /^(beef|porkchop|chicken|mutton|rabbit|cod|salmon|potato)$/)

  if (raw >= 3 && bot.inventory.items().some(i => K.fuelValue(i.name) > 0)) {
    needs.push({ id: 'cook', score: 0.6, text: `Mam ${raw} surowego jedzenia. Upiec je w piecu?`, job: { skill: 'smelt', args: { item: bot.inventory.items().find(i => /^(beef|porkchop|chicken|mutton|rabbit|cod|salmon|potato)$/.test(i.name)).name, count: raw } } })
  }
  if (stock < 4) needs.push({ id: 'food', score: 0.7 - stock * 0.1, text: `Mam mało jedzenia (${stock}). Warto coś upolować albo zebrać.`, job: null })

  if (!has(bot, /_pickaxe$/)) {
    const logs = count(bot, /_(log|stem)$/) + count(bot, /_planks$/) / 4
    needs.push(logs >= 3
      ? { id: 'pickaxe', score: 0.8, text: 'Nie mam kilofa, a mam drewno. Zrobić drewniany kilof?', job: { skill: 'craft', args: { item: 'wooden_pickaxe', count: 1 } } }
      : { id: 'wood', score: 0.75, text: 'Nie mam narzędzi ani drewna. Zebrać 6 kłód?', job: { skill: 'collect', args: { block: '*_log', count: 6 } } })
  } else if (!has(bot, /^(stone|iron|diamond|netherite)_pickaxe$/) && count(bot, /^cobblestone$/) >= 3) {
    needs.push({ id: 'stone_pickaxe', score: 0.6, text: 'Mam bruk. Zrobić kamienny kilof?', job: { skill: 'craft', args: { item: 'stone_pickaxe', count: 1 } } })
  }
  if (count(bot, /^raw_iron$/) >= 3) {
    needs.push({ id: 'iron', score: 0.55, text: `Mam ${count(bot, /^raw_iron$/)} surowego żelaza. Przetopić?`, job: { skill: 'smelt', args: { item: 'raw_iron', count: count(bot, /^raw_iron$/) } } })
  }
  if (bot.time && !bot.time.isDay && bot.time.timeOfDay > 12500 && bot.time.timeOfDay < 23000) {
    const bed = bot.findBlock({ matching: b => bot.isABed(b), maxDistance: 48 })
    needs.push(bed
      ? { id: 'night', score: 0.65, text: 'Jest noc, a niedaleko jest łóżko. Idziemy spać?', job: { skill: 'sleep', args: {} } }
      : { id: 'night', score: 0.5, text: 'Jest noc i nie znam łóżka. Uważaj na potwory – może zrobimy łóżko (3 wełny + 3 deski)?', job: null })
  }
  if (bot.inventory.emptySlotCount && bot.inventory.emptySlotCount() <= 3) {
    needs.push({ id: 'inventory', score: 0.6, text: 'Mam prawie pełny ekwipunek. Odłożyć rzeczy do skrzyni?', job: { skill: 'deposit', args: {} } })
  }
  if (bot.health <= 10) needs.push({ id: 'health', score: 0.9 - bot.health / 20, text: `Mam mało życia (${Math.round(bot.health)}/20). Muszę odpocząć i się najeść.`, job: null })

  return needs.sort((a, b) => b.score - a.score)
}

module.exports = { assess, foodStock }
