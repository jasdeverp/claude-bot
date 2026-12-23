'use strict'
// Pakuje dane nowej wersji Minecrafta (JSON-y w formacie minecraft-data) do app/core/dane/<wersja>/*.json.br
// Użycie: node build/dane-wersji.js <folder z JSON-ami> 26.3
const fs = require('fs'); const path = require('path'); const zlib = require('zlib')
const [src, ver] = process.argv.slice(2)
// bez: commands, loginPacket (potrzebne tylko do udawania serwera), blockLoot, entityLoot (nikt ich nie czyta)
const KEYS = ['attributes', 'biomes', 'blockCollisionShapes', 'blocks', 'effects', 'enchantments', 'entities', 'foods', 'instruments', 'items', 'language', 'materials', 'particles', 'protocol', 'recipes', 'sounds', 'tints', 'version']
const out = path.join(__dirname, '..', 'app', 'core', 'dane', ver); fs.mkdirSync(out, { recursive: true }); let sum = 0
for (const k of KEYS) {
  const raw = Buffer.from(JSON.stringify(JSON.parse(fs.readFileSync(path.join(src, k + '.json'), 'utf8'))))
  const br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
  fs.writeFileSync(path.join(out, k + '.json.br'), br); sum += br.length
}
console.log(ver + ': ' + KEYS.length + ' plików, ' + Math.round(sum / 1024) + ' KB')
