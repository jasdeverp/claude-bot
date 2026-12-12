'use strict'
// Wiedza o Minecrafcie: używana przez instynkty, potrzeby i jako ściąga dla modelu AI.

const HOSTILE = new Set([
  'zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'spider', 'cave_spider',
  'creeper', 'witch', 'slime', 'magma_cube', 'phantom', 'pillager', 'vindicator', 'evoker', 'ravager',
  'silverfish', 'endermite', 'blaze', 'ghast', 'wither_skeleton', 'hoglin', 'zoglin', 'piglin_brute',
  'guardian', 'elder_guardian', 'vex', 'breeze', 'creaking', 'warden'
])

// Jak walczyć z danym potworem.
const TACTICS = {
  creeper: 'flee',          // nie walcz wręcz – odejdź, wybuch niszczy teren i rani
  warden: 'flee',           // praktycznie nie do pokonania – uciekaj
  ravager: 'flee',
  ghast: 'avoid',
  enderman: 'ignore',       // neutralny; nie patrz mu w oczy
  skeleton: 'rush',         // strzela z dystansu – skracaj dystans
  stray: 'rush',
  bogged: 'rush',
  pillager: 'rush',
  witch: 'rush',
  default: 'fight'
}

const PASSIVE_FOOD_MOBS = new Set(['cow', 'pig', 'sheep', 'chicken', 'rabbit', 'mooshroom'])

// Kolejność jakości narzędzi i zbroi.
const TIERS = ['wooden', 'golden', 'stone', 'copper', 'iron', 'diamond', 'netherite']
const ARMOR_TIERS = ['leather', 'golden', 'chainmail', 'copper', 'iron', 'diamond', 'netherite']
const tierOf = (name, list = TIERS) => list.findIndex(t => name.startsWith(t + '_'))

// Minimalny kilof dla rud i twardych bloków (1.18+).
const PICKAXE_NEEDED = {
  stone: 'wooden', cobblestone: 'wooden', coal_ore: 'wooden', deepslate_coal_ore: 'wooden',
  copper_ore: 'stone', deepslate_copper_ore: 'stone', iron_ore: 'stone', deepslate_iron_ore: 'stone',
  lapis_ore: 'stone', deepslate_lapis_ore: 'stone',
  gold_ore: 'iron', deepslate_gold_ore: 'iron', redstone_ore: 'iron', deepslate_redstone_ore: 'iron',
  diamond_ore: 'iron', deepslate_diamond_ore: 'iron', emerald_ore: 'iron', deepslate_emerald_ore: 'iron',
  obsidian: 'diamond', ancient_debris: 'diamond', crying_obsidian: 'diamond'
}

// Gdzie szukać rud (wysokość Y, świat od 1.18).
const ORE_HEIGHTS = {
  coal: 'Y 0..190, najwięcej ok. 95 (góry)',
  copper: 'Y -16..112, najwięcej ok. 48',
  iron: 'Y -64..72 (najwięcej ok. 16) i w górach ok. 232',
  lapis: 'Y -64..64, najwięcej ok. 0',
  gold: 'Y -64..32, najwięcej ok. -16 (w badlandach wyżej)',
  redstone: 'Y -64..16, najwięcej ok. -59',
  diamond: 'Y -64..16, najwięcej ok. -59 (warstwa deepslate)',
  emerald: 'tylko góry, Y -16..320'
}

// Przetapianie w piecu: wejście -> wynik.
const SMELTING = {
  raw_iron: 'iron_ingot', raw_gold: 'gold_ingot', raw_copper: 'copper_ingot',
  iron_ore: 'iron_ingot', gold_ore: 'gold_ingot', copper_ore: 'copper_ingot',
  sand: 'glass', red_sand: 'glass', cobblestone: 'stone', clay_ball: 'brick', netherrack: 'nether_brick',
  beef: 'cooked_beef', porkchop: 'cooked_porkchop', chicken: 'cooked_chicken', mutton: 'cooked_mutton',
  rabbit: 'cooked_rabbit', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato',
  kelp: 'dried_kelp', cactus: 'green_dye', wet_sponge: 'sponge'
}
// Logi -> węgiel drzewny (każdy gatunek).
const isLog = (n) => /_(log|wood|stem|hyphae)$/.test(n)
const smeltResult = (n) => SMELTING[n] || (isLog(n) ? 'charcoal' : null)

// Paliwo i ile przedmiotów przetapia jedna sztuka.
const FUEL = { coal: 8, charcoal: 8, coal_block: 80, blaze_rod: 12, lava_bucket: 100, dried_kelp_block: 20 }
const fuelValue = (n) => FUEL[n] || (isLog(n) || /_planks$/.test(n) ? 1.5 : n === 'stick' ? 0.5 : 0)

// Jedzenie, którego nie jemy (trujące / szkodliwe).
const BAD_FOOD = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chorus_fruit', 'suspicious_stew'])

const PROTECTED_BLOCKS = /(chest|barrel|shulker_box|furnace|smoker|crafting_table|_bed$|door|trapdoor|fence_gate|bookshelf|enchanting_table|anvil|beacon|sign|banner|glass|_planks$|_stairs$|_slab$|bricks|wool$|carpet|torch|lantern|campfire|brewing_stand|lectern|jukebox|note_block|_wall$|fence$)/

// Polskie nazwy przedmiotów -> identyfikatory Minecrafta (gwiazdka = dowolny gatunek).
const MATERIALS = { drewniany: 'wooden', drewniana: 'wooden', drewniane: 'wooden', kamienny: 'stone', kamienna: 'stone', kamienne: 'stone', zelazny: 'iron', zelazna: 'iron', zelazne: 'iron', zloty: 'golden', zlota: 'golden', zlote: 'golden', diamentowy: 'diamond', diamentowa: 'diamond', diamentowe: 'diamond', miedziany: 'copper', miedziana: 'copper' }
const TOOLS = { kilof: 'pickaxe', siekiera: 'axe', siekierke: 'axe', siekierka: 'axe', miecz: 'sword', lopata: 'shovel', lopate: 'shovel', motyka: 'hoe', motyke: 'hoe', helm: 'helmet', napiersnik: 'chestplate', spodnie: 'leggings', buty: 'boots' }
const POLISH_ITEMS = {
  drewno: '*_log', drzewo: '*_log', klody: '*_log', kloda: '*_log', deski: '*_planks', deska: '*_planks',
  patyk: 'stick', patyki: 'stick', kamien: 'cobblestone', bruk: 'cobblestone', wegiel: 'coal', wegla: 'coal',
  zelazo: 'iron_ingot', sztabki: 'iron_ingot', zloto: 'gold_ingot', diament: 'diamond', diamenty: 'diamond',
  pochodnia: 'torch', pochodnie: 'torch', stol: 'crafting_table', warsztat: 'crafting_table', piec: 'furnace',
  skrzynia: 'chest', skrzynie: 'chest', lozko: '*_bed', chleb: 'bread', jablko: 'apple', jablka: 'apple',
  pszenica: 'wheat', nasiona: 'wheat_seeds', marchewka: 'carrot', marchewki: 'carrot', ziemniak: 'potato', ziemniaki: 'potato',
  piasek: 'sand', szklo: 'glass', ziemia: 'dirt', zwir: 'gravel', wiaderko: 'bucket', wiadro: 'bucket',
  drewna: '*_log', kamienia: 'cobblestone', zelaza: 'iron_ingot', diamentow: 'diamond', zlota: 'gold_ingot', piasku: 'sand', ziemi: 'dirt', zwiru: 'gravel',
  klod: '*_log', desek: '*_planks', patykow: 'stick', pochodni: 'torch', chleba: 'bread', jablek: 'apple', miesa: 'cooked_beef',
  'surowe zelazo': 'raw_iron', 'surowego zelaza': 'raw_iron', 'surowe zloto': 'raw_gold', 'surowa miedz': 'raw_copper', miedz: 'copper_ingot', miedzi: 'copper_ingot',
  luk: 'bow', strzaly: 'arrow', tarcza: 'shield', wolowina: 'beef', stek: 'cooked_beef', wieprzowina: 'porkchop', kurczak: 'chicken'
}

function stripPl (s) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
}

// "żelazny kilof" -> "iron_pickaxe", "drewno" -> "*_log", "oak_log" -> "oak_log"
function translateItem (text) {
  const t = stripPl(String(text || '').trim()).replace(/^minecraft:/, '')
  const words = t.split(/\s+/)
  if (words.length === 2) {
    const [a, b] = words
    if (MATERIALS[a] && TOOLS[b]) return `${MATERIALS[a]}_${TOOLS[b]}`
    if (MATERIALS[b] && TOOLS[a]) return `${MATERIALS[b]}_${TOOLS[a]}`
  }
  if (POLISH_ITEMS[t]) return POLISH_ITEMS[t]
  if (TOOLS[t]) return `*_${TOOLS[t]}`
  return t.replace(/\s+/g, '_')
}

// Ściąga dla modelu: krótko, konkretnie.
function knowledgeText () {
  return [
    'MINECRAFT FACTS (survival, version 26.1):',
    '- Tool chain: log -> planks (4) -> sticks / crafting_table -> wooden_pickaxe -> mine stone -> stone tools -> iron (smelt raw_iron) -> iron tools.',
    '- Pickaxe needed: stone/coal=wooden+, iron/copper/lapis=stone+, gold/redstone/diamond/emerald=iron+, obsidian=diamond.',
    '- Ore heights: ' + Object.entries(ORE_HEIGHTS).map(([k, v]) => `${k} ${v}`).join('; ') + '.',
    '- Smelting needs a furnace (8 cobblestone) and fuel (coal/charcoal smelts 8, planks 1.5). Logs smelt into charcoal.',
    '- Food: cook raw meat in a furnace. Never eat rotten_flesh, spider_eye, poisonous_potato, pufferfish.',
    '- Night is dangerous (mobs spawn in darkness). Sleep in a bed to skip night. Torches stop mob spawning.',
    '- Creeper: keep distance. Skeleton: close in fast. Enderman: neutral, do not attack.',
    '- Never dig straight down; never break chests, beds, doors or player builds.'
  ].join('\n')
}

// Przedmiot -> blok rudy, z którego go wykopiemy.
const ORE_FOR = { coal: 'coal_ore', iron_ingot: 'iron_ore', raw_iron: 'iron_ore', gold_ingot: 'gold_ore', raw_gold: 'gold_ore', diamond: 'diamond_ore', emerald: 'emerald_ore', lapis_lazuli: 'lapis_ore', redstone: 'redstone_ore', copper_ingot: 'copper_ore', raw_copper: 'copper_ore', cobblestone: 'stone' }

module.exports = {
  ORE_FOR,
  HOSTILE, TACTICS, PASSIVE_FOOD_MOBS, TIERS, ARMOR_TIERS, tierOf, PICKAXE_NEEDED, ORE_HEIGHTS,
  SMELTING, smeltResult, isLog, FUEL, fuelValue, BAD_FOOD, PROTECTED_BLOCKS, translateItem, stripPl, knowledgeText
}
