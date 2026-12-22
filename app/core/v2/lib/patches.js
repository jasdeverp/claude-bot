// POPRAWKI BIBLIOTEK – nakładane W PAMIĘCI przy wczytywaniu modułu (pliki na dysku zostają nietknięte,
// więc podpis aplikacji na Macu się nie psuje). Wczytaj ten plik PRZED pierwszym require('mineflayer').
// Dawniej: bot/napraw-biblioteki.js (zapisywał zmienione pliki do node_modules).
'use strict'
const fs = require('fs')
const Module = require('module')

const OLD = "bot.supportFeature('entityActionUsesStringMapper')"
const NEW = "(bot.supportFeature('entityActionUsesStringMapper') || bot.version >= '26')"
const rep = (from, to) => (src) => src.includes(from) ? src.replace(from, to) : src

// moduł wczytany RAZ na plik (dopisany na końcu) – require() w środku gorącej funkcji sprawdza za każdym razem plik na dysku
const mod = (name, file) => (s) => s + '\nvar ' + name + ' = require(' + JSON.stringify(require('path').join(__dirname, file)) + ')\n'
const FIZYKA = '__cmFizyka'; const useFizyka = mod(FIZYKA, 'fizyka.js'); const useTeren = mod('__cmTeren', 'teren.js')

const RULES = [
  // pathfinder: po otwarciu furtki zostawał placing=true bez bloku → błąd co tick i bot stał w miejscu
  { end: 'mineflayer-pathfinder/index.js', fn: (s) => rep('      // Open gates or doors', '      if (placing && !placingBlock) { placing = false; return }\n\n      // Open gates or doors')(s)
    .replace('if (astarContext && astartTimedout) {', 'if (astarContext && astartTimedout && !bot._catchup) {') },
  // 3.7: szukanie drogi liczy się porcjami; pierwsza porcja bez ani jednego kroku („partial”, pusta droga) znaczyła dla goto „koniec”.
  // Przy kilku botach porcje są małe, więc bot rezygnował po chwili („nie doszedłem”), choć droga była. Teraz czeka na wynik.
  { end: 'mineflayer-pathfinder/lib/goto.js', fn: rep('if (results.path.length === 0) {', "if (results.path.length === 0 && results.status === 'partial') return\n      if (results.path.length === 0) {") },
  // mineflayer nie wie, że 26.x używa nazw akcji → wysyłał stare numery (sprint, wstawanie z łóżka)
  // 3.7: fizyka dostaje lekkie bloki (fizyka.js); po zacięciu nadrabia do 4 ticków naraz, ale szuka drogi tylko w pierwszym
  // (wcześniej przy 4 botach jedno zacięcie dokładało 16 porcji szukania drogi i robiło następne)
  { end: 'mineflayer/lib/plugins/physics.js', fn: (s) => useFizyka(s).split(OLD).join(NEW)
    .replace('{ return bot.blockAt(pos, false) }', '{ return ' + FIZYKA + '.block(bot, pos) }')
    .replace('      tickPhysics(now)\n', '      bot._catchup = catchupTicks > 0\n      tickPhysics(now)\n      bot._catchup = false\n') },
  { end: 'mineflayer/lib/plugins/bed.js', fn: (s) => s.replace('actionId: 2,', 'actionId: ' + OLD + " ? 'stop_sleeping' : 2,").split(OLD).join(NEW) },
  // kopanie: po wysłaniu „koniec kopania” mineflayer od razu zmieniał blok na powietrze U SIEBIE – nawet gdy serwer jeszcze
  // go nie zniszczył (serwer liczy swój czas). Bot myślał, że skończył, a blok wracał i kopanie ciągnęło się kilka razy
  // dłużej. Teraz koniec kopania = dopiero potwierdzenie z serwera (blok naprawdę zniknął).
  { end: 'mineflayer/lib/plugins/digging.js', fn: (s) => s
    .replace('      bot.lastDigTime = performance.now()\n      bot._updateBlockState(block.position, 0)\n    }', '      bot.lastDigTime = performance.now()\n    }')
    .replace('setTimeout(finishDigging, waitTime)', 'setTimeout(finishDigging, Math.ceil(waitTime / 50) * 50 + 50)') },
  // 3.4 (pamięć): światło bloków (jasność 0–15 dla każdego bloku, ~100 KB na chunk) – bot go nigdzie nie używa,
  // a przy zasięgu 10 chunków to ~45 MB RAM i parsowanie przy każdym wczytanym chunku. Nie zapisujemy go.
  // 3.6 (wspólny teren): boty z jednej aplikacji trzymają jedną kopię chunka (v2/lib/teren.js) – drugi bot
  // w tym samym miejscu nie rozpakowuje terenu jeszcze raz
  { end: 'mineflayer/lib/plugins/blocks.js', fn: (s) => useFizyka(useTeren(s)).replace('const oldBlock = blockAt(point)', 'const oldBlock = ' + FIZYKA + '.block(bot, point)').replace('const newBlock = blockAt(point)', 'const newBlock = ' + FIZYKA + '.block(bot, point)').split('column.loadParsedLight(').join('void 0 && column.loadParsedLight(')
    .replace('    let column = bot.world.getColumn(args.x, args.z)\n    if (!column) {',
      "    const TEREN = __cmTeren\n    const shared = TEREN.take(bot, args.x, args.z, Chunk)\n    if (shared) { bot.world.setColumn(args.x, args.z, shared); return }\n    let column = bot.world.getColumn(args.x, args.z)\n    if (!column) {")
    .replace('      bot.world.setColumn(args.x, args.z, column)\n    } catch (e) {', '      bot.world.setColumn(args.x, args.z, column)\n      TEREN.put(bot, args.x, args.z, column)\n    } catch (e) {')
    .replace('  function delColumn (chunkX, chunkZ) {\n', "  function delColumn (chunkX, chunkZ) {\n    __cmTeren.drop(bot, chunkX, chunkZ)\n")
    .replace('  bot.findBlocks = (options) => {\n', '  bot.findBlocks = (options) => {\n    const quick = ' + FIZYKA + '.find(bot, options)\n    if (quick) return quick\n')
    .replace('  async function switchWorld () {\n', "  async function switchWorld () {\n    __cmTeren.dropAll(bot)\n") },
  // 3.4 (CPU): fizyka przy każdym ticku (20×/s, też na postoju) od nowa szukała i wczytywała dane gry – raz na wersję wystarczy
  { end: 'prismarine-physics/index.js', fn: rep("const mcData = require('minecraft-data')(bot.version)", "const mcData = (PlayerState.mcData ||= {})[bot.version] ||= require('minecraft-data')(bot.version)") },
  // 3.7 (zacięcia przy wielu botach): lekkie bloki do fizyki i krótsze „czy dojdę prosto” – patrz fizyka.js
  { end: 'mineflayer-pathfinder/lib/physics.js', fn: (s) => useFizyka(s).replace('{ return bot.blockAt(pos, false) }', '{ return ' + FIZYKA + '.block(bot, pos) }')
    .replace('this.simulateUntil(reached, this.getController(path[0], false, sprint), 200)', FIZYKA + '.straight(this, path[0], sprint, reached)') },
  { end: 'prismarine-world/src/worldsync.js', fn: (s) => useFizyka(s).replace(/(  setBlockStateId \(pos, stateId\) \{[\s\S]*?\n  \}\n)/, (m) => m.replace('const oldBlock = chunk.getBlock(pInChunk)', 'const oldBlock = ' + FIZYKA + '.oldBlock(this, chunk, pInChunk, pos, stateId)').replace('chunk.getBlock(pInChunk)', FIZYKA + '.stateBlock(chunk, pInChunk)')) },
  // tlen bota był nadpisywany powietrzem INNYCH istot (ryby itd.) → fałszywe „tonę”
  { end: 'mineflayer/lib/plugins/entities.js', fn: rep('if (metas.air_supply != null) {', 'if (metas.air_supply != null && packet.entityId === bot.entity?.id) {') }
]

const applied = new Set()
if (!Module._extensions['.js'].__claudePatched) {
  const orig = Module._extensions['.js']
  const hook = function (module, filename) {
    const f = filename.replace(/\\/g, '/')
    const rule = RULES.find(r => f.endsWith('/node_modules/' + r.end))
    if (!rule) return orig(module, filename)
    let src = fs.readFileSync(filename, 'utf8')
    const before = src
    src = rule.fn(src)
    if (src !== before) applied.add(rule.end)
    module._compile(src, filename)
  }
  hook.__claudePatched = true
  Module._extensions['.js'] = hook
}

module.exports = { applied, RULES }
