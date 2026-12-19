'use strict'
// Po spakowaniu usuń zbędne dane i pliki deweloperskie.
const fs = require('fs')
const path = require('path')
const app = process.argv[2]
const modules = path.join(app, 'Contents/Resources/app/node_modules')
if (fs.lstatSync(modules).isSymbolicLink()) throw Error('Oczekiwano kopii node_modules')
const base = path.join(app, 'Contents/Resources/app/node_modules/minecraft-data/minecraft-data/data')
const dp = JSON.parse(fs.readFileSync(path.join(base, 'dataPaths.json'), 'utf8'))
// Wersje obsługiwane przez Mineflayera (1.8–26.1) – bot działa na prawie każdym serwerze. Reszta to zbędne dane.
const VERSIONS = ['1.8', '1.9.4', '1.10.2', '1.11.2', '1.12.2', '1.13.2', '1.14.4', '1.15.2', '1.16.5', '1.17.1', '1.18.2',
  '1.19', '1.19.2', '1.19.3', '1.19.4', '1.20', '1.20.1', '1.20.2', '1.20.3', '1.20.4', '1.20.5', '1.20.6',
  '1.21', '1.21.1', '1.21.3', '1.21.4', '1.21.5', '1.21.6', '1.21.8', '1.21.9', '1.21.10', '1.21.11', '26.1']
const keep = new Set()
for (const v of VERSIONS) if (dp.pc[v]) for (const p of Object.values(dp.pc[v])) keep.add(p)
let removed = 0
for (const d of fs.readdirSync(path.join(base, 'pc'))) {
  if (d === 'common' || keep.has('pc/' + d)) continue
  fs.rmSync(path.join(base, 'pc', d), { recursive: true }); removed++
}
for (const d of fs.readdirSync(path.join(base, 'bedrock'))) {
  if (d !== 'common') fs.rmSync(path.join(base, 'bedrock', d), { recursive: true }) // bedrock/common jest wymagane przy starcie
}
console.log(`minecraft-data: usunięto ${removed} folderów, zostało ${keep.size} (wersje ${VERSIONS[0]}–${VERSIONS[VERSIONS.length - 1]})`)

// Tylko paczka produkcyjna. Zostaw pliki licencji, kod CommonJS i wszystkie obsługiwane wersje gry.
for (const part of ['src', 'dist/bundles', 'dist/esm', 'dist/esm5', 'dist/types']) {
  fs.rmSync(path.join(modules, 'rxjs', part), { recursive: true, force: true })
}
function compact (dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) compact(file)
    else if (entry.isFile() && /\.(js\.map|d\.ts|d\.ts\.map)$/.test(entry.name)) fs.unlinkSync(file)
    else if (entry.isFile() && file.startsWith(base + path.sep) && file.endsWith('.json')) {
      const raw = fs.readFileSync(file, 'utf8')
      const data = JSON.stringify(JSON.parse(raw))
      if (data.length < raw.length) fs.writeFileSync(file, data)
    }
  }
}
compact(modules)
