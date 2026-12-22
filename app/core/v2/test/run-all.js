'use strict'
// Wszystkie testy na sucho (każdy w osobnym procesie, bo mają własny udawany świat i własny folder tymczasowy).
// 3.7: kilka naraz (najwyżej 4, zawsze zostaje połowa rdzeni); test wydajności mierzy czas, więc idzie na końcu sam.
const { execFile } = require('child_process')
const fs = require('fs'); const path = require('path'); const os = require('os')
const ALONE = /^t15-/
const files = fs.readdirSync(__dirname).filter(f => /^t\d.*\.js$/.test(f)).sort()
let bad = 0
const run = (f) => new Promise((resolve) => {
  execFile(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1048576 }, (err, stdout) => {
    const fails = String(stdout || '').split('\n').filter(l => l.startsWith('✗'))
    if (err) { bad++; console.log('✗ ' + f + ' — ' + (fails.join(' | ') || String(err.message).split('\n')[0])) } else {
      console.log((fails.length ? '✗ ' : '✓ ') + f + ' — ' + stdout.trim().split('\n').pop())
      fails.forEach(l => console.log('    ' + l)); bad += fails.length
    }
    resolve()
  })
})
async function main () {
  const queue = files.filter(f => !ALONE.test(f))
  const lanes = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)))
  await Promise.all(Array.from({ length: lanes }, async () => { while (queue.length) await run(queue.shift()) }))
  for (const f of files.filter(f => ALONE.test(f))) await run(f)
  console.log(bad ? `\n${bad} błędów` : '\nWszystkie testy OK')
  process.exit(bad ? 1 : 0)
}
main()
