'use strict'
// Logger: konsola + plik data/bot.log (z prostą rotacją).

const fs = require('fs')
const path = require('path')

const FILE = path.join(process.env.CLAUDE_BOT_DATA || path.join(__dirname, '..', 'data'), 'bot.log')
const MAX = 2 * 1024 * 1024
const listeners = new Set() // np. okno aplikacji

function write (level, args) {
  const time = new Date().toLocaleTimeString('pl-PL')
  const line = `[${time}] ${level} ${args.map(a => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`
  console.log(line)
  for (const fn of listeners) { try { fn({ level: level.trim(), line }) } catch (e) {} }
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true })
    if (fs.existsSync(FILE) && fs.statSync(FILE).size > MAX) fs.renameSync(FILE, FILE + '.old')
    fs.appendFileSync(FILE, line + '\n')
  } catch (e) { /* log do pliku nie jest krytyczny */ }
}

module.exports = {
  onLine: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
  info: (...a) => write('INFO ', a),
  warn: (...a) => write('WARN ', a),
  error: (...a) => write('BŁĄD ', a),
  debug: (...a) => { if (process.env.DEBUG) write('DEBUG', a) }
}
