'use strict'
// TEST NA PRAWDZIWYM SERWERZE (GitHub Actions, 2.7): pobiera oficjalny serwer Minecraft (Mojang), uruchamia go
// lokalnie (offline, płaski świat), łączy bota przez mineflayer z naszymi poprawkami bibliotek i sprawdza to,
// czego „udawany świat” w testach nie pokaże:
//   1. połączenie i wejście do świata,
//   2. kopanie: czas z serwera vs czas wyliczony przez bota (błąd „kopie 5× dłużej”) – z siekierą i ręką,
//   3. stawianie: 8 bloków szybko po sobie – czy żaden nie przepadł (błąd „pomija bloki”),
//   4. dźwięki: syk zapalonego creepera i wybuch (percepcja 2.7) + który indeks metadanych to „zapalony”,
//   5. źródło obrażeń: pakiet damage_event po /damage.
//   6. wyjście z mokrego zamknięcia i odwrót przed grupą zombie.
// Wynik: raport w konsoli i w pliku dist/test-serwer.json. Kod wyjścia ≠ 0, gdy zawiodą podstawowe testy ruchu lub przetrwania.
// Użycie: node build/test-serwer.js [wersja]   (domyślnie najnowsza 26.1.x z listy Mojanga)
const fs = require('fs')
const path = require('path')
const os = require('os')
const https = require('https')
const { spawn } = require('child_process')

const ROOT = path.join(__dirname, '..')
const PORT = 25599
const NAME = 'TestBot'
const out = { version: null, checks: {}, notes: [] }
const ok = (k, v, note) => { out.checks[k] = { ok: !!v, note: note || '' }; console.log((v ? '✓ ' : '✗ ') + k + (note ? ' – ' + note : '')) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function get (url, file) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(get(res.headers.location, file))
      if (res.statusCode !== 200) return reject(new Error(url + ': HTTP ' + res.statusCode))
      if (file) { const f = fs.createWriteStream(file); res.pipe(f); f.on('finish', () => f.close(() => resolve(file))) } else { let b = ''; res.on('data', d => { b += d }); res.on('end', () => resolve(JSON.parse(b))) }
    }).on('error', reject)
  })
}

async function main () {
  const want = process.argv[2]
  const man = await get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')
  const v = want ? man.versions.find(x => x.id === want) : man.versions.find(x => /^26\.1(\.\d+)?$/.test(x.id))
  if (!v) throw new Error('nie ma wersji ' + (want || '26.1.x') + ' na liście Mojanga')
  out.version = v.id
  const meta = await get(v.url)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-test-'))
  console.log('Serwer ' + v.id + ' → ' + dir)
  await get(meta.downloads.server.url, path.join(dir, 'server.jar'))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  fs.writeFileSync(path.join(dir, 'server.properties'), [
    'online-mode=false', 'server-ip=127.0.0.1', 'server-port=' + PORT, 'level-type=minecraft\\:flat', 'spawn-protection=0', 'difficulty=easy',
    'spawn-monsters=false', 'generate-structures=false', 'view-distance=4', 'simulation-distance=4', 'gamemode=survival', 'motd=claude-bot-test'
  ].join('\n') + '\n')
  const srv = spawn('java', ['-Xmx1500M', '-jar', 'server.jar', 'nogui'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] })
  let log = ''
  srv.stdout.on('data', d => { log += d; process.stdout.write('[serwer] ' + d) })
  srv.stderr.on('data', d => { log += d })
  const cmd = (c) => srv.stdin.write(c + '\n')
  const t0 = Date.now(); while (!/Done \(/.test(log)) { if (Date.now() - t0 > 300000 || srv.exitCode != null) throw new Error('serwer nie wstał'); await sleep(500) }

  require(path.join(ROOT, 'app/core/v2/lib/patches.js')) // nasze poprawki bibliotek – tak jak w aplikacji
  const mineflayer = require('mineflayer')
  // Test uruchamia konkretną wersję serwera i może od razu użyć jej protokołu.
  const bot = mineflayer.createBot({ host: '127.0.0.1', port: PORT, username: NAME, auth: 'offline', version: v.id })
  const errors = []
  bot.on('error', e => errors.push(e.message)); bot.on('kicked', r => errors.push('kick: ' + JSON.stringify(r)))
  const spawned = await Promise.race([new Promise(r => bot.once('spawn', () => r(true))), sleep(60000).then(() => false)])
  ok('połączenie i spawn', spawned, spawned ? 'wersja ' + bot.version : errors.join('; '))
  if (!spawned) { srv.kill(); return finish(1) }
  await sleep(2000)
  cmd('op ' + NAME); cmd('gamerule doDaylightCycle false'); cmd('time set day'); await sleep(800)
  const Vec3 = require('vec3').Vec3
  const me = bot.entity.position.floored()

  // --- 2. kopanie: czas serwera vs czas wyliczony ---
  cmd(`give ${NAME} iron_axe`); cmd(`give ${NAME} oak_planks 32`); await sleep(800)
  const digTest = async (label, tool) => {
    const p = me.offset(2, 0, 0)
    cmd(`setblock ${p.x} ${p.y} ${p.z} oak_planks`); await sleep(600)
    const it = tool ? bot.inventory.items().find(i => i.name === tool) : null
    if (it) await bot.equip(it, 'hand'); else await bot.unequip('hand').catch(() => {})
    await sleep(300)
    const b = bot.blockAt(p); const expect = bot.digTime(b); const t = Date.now()
    try { await Promise.race([bot.dig(b, true), sleep(20000).then(() => { throw new Error('timeout') })]) } catch (e) { return ok('kopanie ' + label, false, e.message) }
    const took = Date.now() - t; const ratio = took / Math.max(50, expect)
    out.notes.push({ dig: label, expectMs: expect, tookMs: took, held: bot.heldItem && bot.heldItem.name, onGround: bot.entity.onGround })
    ok('kopanie ' + label, ratio < 2, `oczekiwane ${expect} ms, serwer ${took} ms (×${ratio.toFixed(1)}), w ręce: ${bot.heldItem ? bot.heldItem.name : 'nic'}`)
  }
  await digTest('siekierą', 'iron_axe')
  await digTest('ręką', null)

  // --- 3. stawianie: 8 bloków szybko po sobie, żaden nie może przepaść ---
  const planks = bot.inventory.items().find(i => i.name === 'oak_planks')
  if (planks) await bot.equip(planks, 'hand')
  let placed = 0; const spots = []
  for (let i = 0; i < 8; i++) {
    const p = me.offset(-2 + (i % 4), 0, 2 + Math.floor(i / 4)); spots.push(p)
    const ref = bot.blockAt(p.offset(0, -1, 0))
    try { await bot.lookAt(p.offset(0.5, 0, 0.5), true); await bot.placeBlock(ref, new Vec3(0, 1, 0)); placed++ } catch (e) {}
  }
  await sleep(1500)
  const stand = spots.filter(p => { const b = bot.blockAt(p); return b && b.name === 'oak_planks' }).length
  ok('stawianie 8 bloków szybko', stand === 8, `stoi ${stand}/8 (placeBlock zgłosił ${placed})`)

  // --- 4. dźwięki + metadane zapalonego creepera ---
  const heard = []
  bot.on('soundEffectHeard', (n) => heard.push(n))
  bot._client.on('explosion', () => heard.push('explosion-packet'))
  cmd(`gamemode creative ${NAME}`); await sleep(500)
  const cp = me.offset(6, 0, 0)
  cmd(`summon creeper ${cp.x} ${cp.y} ${cp.z} {NoAI:1b}`); await sleep(1500)
  const cr = Object.values(bot.entities).find(e => e.name === 'creeper')
  const before = cr ? JSON.stringify(cr.metadata) : null
  cmd(`data merge entity @e[type=creeper,limit=1] {ignited:1b}`); await sleep(500)
  const after = cr ? JSON.stringify(cr.metadata) : null
  if (cr) {
    const diff = (cr.metadata || []).map((v, i) => [i, v]).filter(([i, v]) => JSON.stringify((JSON.parse(before) || [])[i]) !== JSON.stringify(v))
    out.notes.push({ creeperMetaChanged: diff })
    ok('metadane: zapalony creeper', diff.length > 0, 'zmienione indeksy: ' + diff.map(([i, v]) => i + '=' + JSON.stringify(v)).join(', '))
  } else ok('metadane: zapalony creeper', false, 'nie widzę creepera')
  await sleep(2500)
  ok('dźwięk: syk creepera', heard.some(n => /creeper\.primed/.test(n)), heard.filter(n => /creeper|explo/.test(n)).join(', ') || 'nic')
  ok('dźwięk: wybuch', heard.some(n => /explode|explosion/.test(n)), '')

  // --- 5. źródło obrażeń ---
  cmd(`gamemode survival ${NAME}`); await sleep(500)
  const dmg = new Promise(r => { bot._client.once('damage_event', (pk) => r(pk)); setTimeout(() => r(null), 5000) })
  cmd(`damage ${NAME} 2 minecraft:cactus`)
  const pk = await dmg
  ok('źródło obrażeń (damage_event)', !!pk && pk.entityId === bot.entity.id, pk ? 'typ obrażeń id ' + pk.sourceTypeId : 'brak pakietu')

  // --- 6. Przetrwanie: mokre zamknięcie i odwrót przed grupą ---
  bot.loadPlugin(require('mineflayer-pathfinder').pathfinder)
  const U = require('../app/core/v2/lib/util')
  const { createStore } = require('../app/core/v2/lib/store')
  const { createCore } = require('../app/core/v2/lib/core')
  U.init(path.join(dir, 'bot'))
  const core = createCore(bot, createStore(U.MEM), { CFG: {}, flags: { idleWork: false }, settings: () => ({}) })
  core.brain.stop() // Wywołujemy odruch po przygotowaniu każdego scenariusza.
  const at = p => [p.x, p.y, p.z].join(' ')
  const teleport = p => cmd(`tp ${NAME} ${at(p.offset(0.5, 0, 0.5))}`)
  const scenario = async (label, run) => {
    const sig = U.signal()
    const timeout = setTimeout(() => sig.abort('limit czasu scenariusza'), 12000)
    try { await run(sig); ok(label, true) } catch (e) { ok(label, false, e.message) } finally { clearTimeout(timeout); core.move.stop() }
  }
  try {
    await scenario('wyjście z zamknięcia z wodą', async (sig) => {
      const room = me.offset(18, 0, 0)
      const east = room.offset(1, 0, 0)
      for (const p of [east, room.offset(-1, 0, 0), room.offset(0, 0, 1), room.offset(0, 0, -1)]) {
        const name = p.equals(east) ? 'dirt' : 'oak_planks'
        cmd(`fill ${at(p)} ${at(p.offset(0, 1, 0))} ${name}`)
      }
      cmd(`setblock ${at(room.offset(0, 2, 0))} dirt`)
      cmd(`fill ${at(room)} ${at(room.offset(0, 1, 0))} water`)
      cmd(`give ${NAME} iron_shovel`)
      teleport(room)
      await sleep(900)
      const reflex = core.instinct.check(null)
      if (reflex?.kind !== 'zamknięcie') throw new Error('bot nie wykrył zamknięcia')
      const result = await reflex.run(sig)
      if (!result.ok || bot.entity.position.x < east.x + 1 ||
        bot.blockAt(room.offset(0, 2, 0))?.name !== 'dirt' ||
        bot.blockAt(room.offset(-1, 0, 0))?.name !== 'oak_planks') throw new Error(result.why || 'bot nie dotarł do wyjścia albo uszkodził obudowę')
    })
    await scenario('odwrót przed trzema zombie', async (sig) => {
      const start = me.offset(0, 0, -18)
      teleport(start)
      cmd('time set midnight')
      for (const p of [start.offset(-2, 0, 0), start.offset(-3, 0, 3), start.offset(-2, 0, -3)]) {
        cmd(`summon zombie ${at(p.offset(0.5, 0, 0.5))} {Tags:["test-group"]}`)
      }
      await sleep(900)
      const reflex = core.instinct.check(null)
      if (reflex?.kind !== 'odwrót grupowy') throw new Error('bot nie wykrył przewagi grupy')
      await reflex.run(sig)
      if (bot.entity.position.x < start.x + 3 || core.combat.target) throw new Error('bot nie oddalił się od grupy')
    })
  } finally { core.stop() }

  bot.quit(); cmd('stop'); await sleep(3000); try { srv.kill() } catch (e) {}
  const must = ['połączenie i spawn', 'kopanie siekierą', 'kopanie ręką', 'stawianie 8 bloków szybko', 'wyjście z zamknięcia z wodą', 'odwrót przed trzema zombie']
  finish(must.every(k => out.checks[k] && out.checks[k].ok) ? 0 : 1)
}

function finish (code) {
  try { fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'dist', 'test-serwer.json'), JSON.stringify(out, null, 1)) } catch (e) {}
  console.log('\nRaport: dist/test-serwer.json')
  process.exit(code)
}

main().catch(e => { console.error('✗ ' + e.message); out.error = e.message; finish(1) })
