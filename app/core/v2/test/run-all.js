'use strict'
// Wszystkie testy na sucho po kolei (każdy w osobnym procesie, bo mają własny udawany świat).
const { execFileSync } = require('child_process')
const fs = require('fs'); const path = require('path')
let bad = 0
for (const f of fs.readdirSync(__dirname).filter(f => /^t\d.*\.js$/.test(f)).sort()) {
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] })
    const fails = out.split('\n').filter(l => l.startsWith('✗'))
    console.log((fails.length ? '✗ ' : '✓ ') + f + ' — ' + (out.trim().split('\n').pop()))
    fails.forEach(l => console.log('    ' + l)); bad += fails.length
  } catch (e) { bad++; console.log('✗ ' + f + ' — ' + String(e.stdout || e.message).split('\n').filter(l => l.startsWith('✗')).join(' | ')) }
}
console.log(bad ? `\n${bad} błędów` : '\nWszystkie testy OK')
process.exit(bad ? 1 : 0)
