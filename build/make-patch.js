'use strict'
// Robi dist/poprawka.json: cały kod aplikacji (app/core + app/ui, bez testów) w jednym małym pliku.
// GitHub Actions dokłada go do wydania; aplikacja pobiera tylko jego, gdy biblioteki się nie zmieniły.
const fs = require('fs')
const path = require('path')
const code = require('../app/shell/code')

const ROOT = path.join(__dirname, '..')
const files = {}
function walk (dir) {
  for (const e of fs.readdirSync(path.join(ROOT, 'app', dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name
    if (e.isDirectory()) { if (!/^(test|data)$/.test(e.name)) walk(rel); continue }
    if (/\.(js|html|css|json|py|skill|png|svg|md|br)$/.test(e.name)) files[rel] = fs.readFileSync(path.join(ROOT, 'app', rel)).toString('base64')
  }
}
walk('core'); walk('ui')
const baked = code.readJson(path.join(ROOT, 'app', 'update-repo.json')) || {}
const out = { version: code.PKG.version, fp: code.FP, channel: String(baked.channel || ''), t: Date.now(), files } // kanał: '' = główny
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true })
const f = path.join(ROOT, 'dist', 'poprawka.json')
fs.writeFileSync(f, JSON.stringify(out))
console.log(`poprawka ${out.version}: ${Object.keys(files).length} plików, ${Math.round(fs.statSync(f).size / 1024)} KB`)
