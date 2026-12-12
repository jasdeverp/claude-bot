// Wiedza o mechanice Minecraft Java (26.x) potrzebna botowi.
'use strict'

// ---- Walka (Java Edition, od 1.9) ----
// Szybkość ataku (atak/s) i obrażenia bazowe broni. Cooldown = 20 / szybkość ticków.
// Pełna siła ciosu dopiero po naładowaniu paska; krytyk = cios w trakcie spadania
// (nie na ziemi, nie w wodzie, nie na drabinie, bez sprintu) => x1.5 obrażeń.
const WEAPONS = {
  hand: { speed: 4.0, dmg: 1 },
  wooden_sword: { speed: 1.6, dmg: 4 }, golden_sword: { speed: 1.6, dmg: 4 },
  stone_sword: { speed: 1.6, dmg: 5 }, copper_sword: { speed: 1.6, dmg: 5 },
  iron_sword: { speed: 1.6, dmg: 6 }, diamond_sword: { speed: 1.6, dmg: 7 }, netherite_sword: { speed: 1.6, dmg: 8 },
  wooden_axe: { speed: 0.8, dmg: 7 }, golden_axe: { speed: 1.0, dmg: 7 }, stone_axe: { speed: 0.8, dmg: 9 },
  copper_axe: { speed: 0.8, dmg: 9 }, iron_axe: { speed: 0.9, dmg: 9 }, diamond_axe: { speed: 1.0, dmg: 9 }, netherite_axe: { speed: 1.0, dmg: 10 },
  trident: { speed: 1.1, dmg: 9 }, mace: { speed: 0.6, dmg: 6 },
  wooden_pickaxe: { speed: 1.2, dmg: 2 }, stone_pickaxe: { speed: 1.2, dmg: 3 }, iron_pickaxe: { speed: 1.2, dmg: 4 },
  diamond_pickaxe: { speed: 1.2, dmg: 5 }, netherite_pickaxe: { speed: 1.2, dmg: 6 },
  wooden_shovel: { speed: 1.0, dmg: 2.5 }, stone_shovel: { speed: 1.0, dmg: 3.5 }, iron_shovel: { speed: 1.0, dmg: 4.5 },
  diamond_shovel: { speed: 1.0, dmg: 5.5 }, netherite_shovel: { speed: 1.0, dmg: 6.5 }
}

function weaponStats (itemName) {
  if (!itemName) return WEAPONS.hand
  return WEAPONS[itemName] || { speed: 4.0, dmg: 1 } // inne przedmioty = jak ręka
}

/** Ile ticków czekać na pełny cios. */
function cooldownTicks (itemName) { return Math.ceil(20 / weaponStats(itemName).speed) }

/** DPS przy pełnych ciosach (do wyboru broni). */
function dps (itemName) { const w = weaponStats(itemName); return w.dmg * Math.min(w.speed, 4) }

// Moby: kto jest wrogi, kogo nie ruszać, jak walczyć
const NEUTRAL_UNLESS_ANGRY = new Set(['enderman', 'zombified_piglin', 'piglin', 'spider', 'cave_spider', 'wolf', 'bee', 'iron_golem', 'llama', 'polar_bear', 'panda', 'dolphin', 'goat'])
const ALWAYS_HOSTILE = new Set(['zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'wither_skeleton', 'creeper', 'witch',
  'slime', 'magma_cube', 'phantom', 'pillager', 'vindicator', 'evoker', 'ravager', 'vex', 'blaze', 'ghast', 'guardian', 'elder_guardian',
  'hoglin', 'zoglin', 'piglin_brute', 'shulker', 'silverfish', 'endermite', 'breeze', 'creaking', 'warden', 'parched', 'camel_husk'])
const RANGED = new Set(['skeleton', 'stray', 'bogged', 'pillager', 'witch', 'blaze', 'ghast', 'breeze', 'parched'])
const AVOID = new Set(['warden']) // nie walczyć — uciekać

// Jedzenie: co jeść (kolejność preferencji) i czego nie
const BAD_FOOD = ['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'suspicious_stew', 'chorus_fruit']

// Budowanie
const LOG_SUFFIXES = ['_log', '_stem']
function isLog (n) { return n.endsWith('_log') || n.endsWith('_stem') }
function isPlanks (n) { return n.endsWith('_planks') }
function woodType (logName) { return logName.replace(/^stripped_/, '').replace(/_(log|stem|wood|hyphae)$/, '') }

module.exports = { WEAPONS, weaponStats, cooldownTicks, dps, NEUTRAL_UNLESS_ANGRY, ALWAYS_HOSTILE, RANGED, AVOID, BAD_FOOD, LOG_SUFFIXES, isLog, isPlanks, woodType }
