'use strict'
// Tryb bez okna: node app/core/cli.js [plik-ustawień.json]
const path = require('path')
const { loadJson } = require('./lib/util')
const defaults = require('./defaults')
const { BotRunner } = require('./runner')

const file = process.argv[2] || path.join(__dirname, '..', '..', 'config.json')
const user = loadJson(file, {})
const d = defaults()
const cfg = { ...d, ...user, server: { ...d.server, ...user.server }, bot: { ...d.bot, ...user.bot }, ai: { ...d.ai, ...user.ai }, behavior: { ...d.behavior, ...user.behavior } }
const runner = new BotRunner(() => cfg)
if (cfg.app && cfg.app.autoJoin) runner.setAuto(true); else runner.start()
process.on('SIGINT', () => { runner.dispose(); setTimeout(() => process.exit(0), 300) })
