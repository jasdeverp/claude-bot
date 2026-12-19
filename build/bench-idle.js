'use strict'
// Uruchom z katalogu wersji do porównania. Świat offline, brak zapytań do prawdziwego modelu.
const root = process.cwd() + '/app/core/'
const fs = require('fs')
const tmp = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'cm-idle-'))
const { BotRunner } = require(root + 'runner')
const { makeBot, flat } = require(root + 'v2/test/fake')
const cfg = require(root + 'defaults')()
cfg.ai.bridgeDir = tmp
cfg.ai.enabled = cfg.behavior.idleWork = cfg.app.autoJoin = false
cfg.server.host = 'example.invalid'
global.fetch = async () => ({ ok: true, json: async () => ({ models: [] }) })
const r = new BotRunner(() => cfg, { dataDir: tmp })
const b = makeBot()
flat(b, 32)
require('module').createRequire(root + 'runner.js')('mineflayer-pathfinder').pathfinder(b)
const watch = fs.watch
fs.watch = (...args) => watch(...args).on('error', () => {})
r.bot = b
r._onSpawn(b)
let ticks = 0, scans = 0
const find = b.findBlocks
b.findBlocks = o => { scans++; return find(o) }
setInterval(() => { ticks++; b.emit('physicsTick') }, 50)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function run () {
  await sleep(12000)
  for (let i = 0; i < 3; i++) {
    ticks = scans = 0
    const start = process.cpuUsage()
    await sleep(20000)
    const u = process.cpuUsage(start)
    console.log(JSON.stringify({ msCPU: (u.user + u.system) / 1000, ticks, scans, rssMiB: process.memoryUsage().rss / 1048576 }))
  }
  r.c.stop()
  process.exit()
}
run().catch(e => { console.error(e); process.exit(1) })
