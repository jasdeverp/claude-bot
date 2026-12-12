// Wtyczka: WIDOK ŚWIATA (PNG) — z bloków na żywo, a dalej z pamięci świata.
// Rysuje obrazek PNG z prawdziwych bloków wokół gracza / bota / bazy:
//  - "top"  — widok z góry (mapa: teren, woda, drzewa, budowle, gracz, bot, moby)
//  - "side" — przekrój pionowy (np. dom: ściany, dach, dziury, latające bloki)
// Plik: claude-bridge/widok/<nazwa>.png  (Sonnet otwiera go jak zwykły obrazek).
// Op:   {"op":"view","at":"owner|bot|base|[x,y,z]","mode":"top|side","r":24,"axis":"x|z"}
// Czat: „pokaż mapę”, „pokaż przekrój”
'use strict'
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const U = require('../lib/util')

// ---- minimalny zapis PNG (bez dodatkowych bibliotek) ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32 (buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk (type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]) }
function png (w, h, rgb) { // rgb: Uint8Array w*h*3
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy ? rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3) : raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ---- kolory bloków ----
const COL = [
  [/water/, [52, 95, 218]], [/lava/, [255, 110, 0]], [/grass_block|moss/, [96, 158, 60]], [/leaves/, [44, 110, 36]], [/_log$|_wood$|_stem$/, [102, 76, 44]],
  [/_planks|_stairs|_slab|_fence|_door|crafting_table|chest|barrel/, [176, 140, 86]], [/dirt|farmland|mud|podzol|path/, [134, 96, 67]], [/sand/, [219, 207, 163]],
  [/cobble|stone|andesite|diorite|granite|tuff|deepslate|gravel/, [125, 125, 125]], [/snow|ice/, [240, 248, 255]], [/glass/, [190, 225, 240]], [/_bed$/, [200, 40, 40]],
  [/torch|lantern|glowstone/, [255, 230, 90]], [/_ore$/, [210, 160, 140]], [/flower|poppy|dandelion|tulip/, [220, 80, 160]], [/short_grass|tall_grass|fern|bush/, [110, 170, 70]],
  [/wool|terracotta|concrete/, [190, 110, 140]], [/iron|gold|diamond|emerald/, [230, 230, 120]]
]
function colorOf (name) { for (const [re, c] of COL) if (re.test(name)) return c; let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return [80 + h % 120, 80 + (h >> 8) % 120, 80 + (h >> 16) % 120] }

module.exports = (ctx) => {
  const { bot, world } = ctx
  const { Vec3 } = require('vec3')
  const api = { BRIDGE: ctx.BRIDGE, emit: require('../lib/util').emit, ownerPos: ctx.ownerPos, AI: { get guardPos () { return world.base() } } }
  const OUT = path.join(api.BRIDGE, 'widok')
  try { fs.mkdirSync(OUT, { recursive: true }) } catch (e) {}
  // blok na żywo, a gdy daleko — z pamięci świata (mapa także tam, gdzie bot był dawno)
  const blockAt = (v) => { const b = bot.blockAt(v); if (b) return b; const m = world.blockAt(v); return m ? { name: m.name, boundingBox: /^(air|cave_air|void_air|water|lava|short_grass|tall_grass|fern|torch|wall_torch|.*_flower|dandelion|poppy|snow)$/.test(m.name) ? 'empty' : 'block' } : null }

  function centerOf (at) {
    if (Array.isArray(at)) return new Vec3(at[0], at[1], at[2])
    if (at === 'bot') return bot.entity.position.floored()
    if (at === 'base' && api.AI.guardPos) return api.AI.guardPos.floored()
    const o = api.ownerPos(); return o ? o.pos.floored() : bot.entity.position.floored()
  }

  function render (opts) {
    opts = opts || {}
    const c = centerOf(opts.at || 'owner')
    const r = Math.max(8, Math.min(64, opts.r || 24))
    const S = opts.mode === 'side' ? 10 : 8 // pikseli na blok
    const marks = []
    const own = api.ownerPos(); if (own) marks.push([own.pos, [255, 0, 255], U.owner()])
    marks.push([bot.entity.position, [0, 230, 230], 'Claude'])
    for (const e of Object.values(bot.entities)) if (e !== bot.entity && e.position && e.position.distanceTo(c) < r * 1.5 && (e.type === 'hostile' || /zombie|skeleton|creeper|spider|drowned|witch|enderman/.test(e.name || ''))) marks.push([e.position, [230, 20, 20], e.name])
    let W, H, px
    const legend = []
    if (opts.mode !== 'side') {
      W = (2 * r + 1) * S; H = W; px = Buffer.alloc(W * H * 3)
      const tops = []
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        let name = '?', y = c.y
        for (let yy = c.y + 20; yy >= c.y - 24; yy--) { const b = blockAt(new Vec3(c.x + dx, yy, c.z + dz)); if (b && b.name !== 'air' && b.name !== 'cave_air' && b.name !== 'void_air' && b.boundingBox !== 'empty' || (b && /water|lava/.test(b.name))) { name = b.name; y = yy; break } }
        tops.push([name, y])
        let col = name === '?' ? [20, 20, 20] : colorOf(name)
        const shade = Math.max(-40, Math.min(40, (y - c.y) * 5)); col = col.map(v => Math.max(0, Math.min(255, v + shade)))
        for (let py = 0; py < S; py++) for (let pxx = 0; pxx < S; pxx++) {
          const X = (dx + r) * S + pxx, Y = (dz + r) * S + py; const i = (Y * W + X) * 3
          const grid = ((c.x + dx) % 16 === 0 && pxx === 0) || ((c.z + dz) % 16 === 0 && py === 0) // granice chunków
          px[i] = grid ? col[0] * 0.7 : col[0]; px[i + 1] = grid ? col[1] * 0.7 : col[1]; px[i + 2] = grid ? col[2] * 0.7 : col[2]
        }
      }
      for (const [p, col, label] of marks) {
        const X = Math.floor(p.x) - c.x + r, Y = Math.floor(p.z) - c.z + r
        if (X < 0 || Y < 0 || X > 2 * r || Y > 2 * r) continue
        for (let py = 1; py < S - 1; py++) for (let pxx = 1; pxx < S - 1; pxx++) { const i = ((Y * S + py) * W + X * S + pxx) * 3; px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2] }
        legend.push(`${label} ${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`)
      }
      legend.unshift(`Widok z góry, środek ${c.x} ${c.y} ${c.z}, ±${r} bloków. Góra obrazka = północ (-Z), prawo = wschód (+X). 1 kratka = 1 blok, ciemne linie = granice chunków. Jaśniej = wyżej.`)
    } else {
      // przekrój: oś X (domyślnie) w płaszczyźnie z = c.z; pion y od c.y-6 do c.y+14
      const axis = opts.axis === 'z' ? 'z' : 'x'
      const y0 = c.y - 6, y1 = c.y + 14
      W = (2 * r + 1) * S; H = (y1 - y0 + 1) * S; px = Buffer.alloc(W * H * 3)
      for (let d = -r; d <= r; d++) for (let y = y0; y <= y1; y++) {
        const v = axis === 'x' ? new Vec3(c.x + d, y, c.z) : new Vec3(c.x, y, c.z + d)
        const b = blockAt(v)
        let col = !b ? [20, 20, 20] : (b.name === 'air' || b.name === 'cave_air') ? [170, 205, 255] : colorOf(b.name)
        for (let py = 0; py < S; py++) for (let pxx = 0; pxx < S; pxx++) { const X = (d + r) * S + pxx, Y = (y1 - y) * S + py; const i = (Y * W + X) * 3; const edge = py === 0 || pxx === 0; px[i] = edge ? col[0] * 0.85 : col[0]; px[i + 1] = edge ? col[1] * 0.85 : col[1]; px[i + 2] = edge ? col[2] * 0.85 : col[2] }
      }
      legend.push(`Przekrój pionowy wzdłuż osi ${axis.toUpperCase()} przez ${c.x} ${c.y} ${c.z} (${axis === 'x' ? 'z=' + c.z : 'x=' + c.x}), wysokość ${y0}..${y1} (góra obrazka = wyżej). Niebieskie = powietrze.`)
    }
    try { fs.mkdirSync(OUT, { recursive: true }) } catch (e) {}
    const name = opts.file || ((opts.mode === 'side' ? 'przekroj' : 'mapa') + '.png')
    const file = opts.dir ? path.join(opts.dir, name) : path.join(OUT, name)
    if (opts.dir) { try { fs.mkdirSync(opts.dir, { recursive: true }) } catch (e) {} }
    fs.writeFileSync(file, png(W, H, px))
    // mała wersja tekstowa (ASCII) — do szybkiego podglądu bez obrazka
    let ascii = ''
    if (opts.mode !== 'side' && r <= 24) {
      const ch = (n) => /water/.test(n) ? '~' : /lava/.test(n) ? '!' : /leaves|_log/.test(n) ? 'T' : /_planks|_door|crafting|chest|_stairs|_slab/.test(n) ? '#' : /cobble|stone/.test(n) ? 'S' : /sand/.test(n) ? ':' : /_bed/.test(n) ? 'B' : /grass|dirt/.test(n) ? '.' : '?'
      for (let dz = -Math.min(r, 12); dz <= Math.min(r, 12); dz += 1) {
        let line = ''
        for (let dx = -Math.min(r, 20); dx <= Math.min(r, 20); dx++) {
          const m = marks.find(([p]) => Math.floor(p.x) === c.x + dx && Math.floor(p.z) === c.z + dz)
          if (m) { line += m[2] === U.owner() ? 'P' : m[2] === 'Claude' ? 'C' : 'M'; continue }
          let n = '?'; for (let yy = c.y + 20; yy >= c.y - 24; yy--) { const b = blockAt(new Vec3(c.x + dx, yy, c.z + dz)); if (b && (b.boundingBox === 'block' || /water|lava/.test(b.name))) { n = b.name; break } }
          line += ch(n)
        }
        ascii += line + '\n'
      }
    }
    return { file, size: [W, H], legend, ascii: ascii || undefined }
  }

  return {
    name: 'widok',
    render,
    ops: { view: async (q) => render(q) },
    commands: [
      [/^(pokaż|pokaz) (mapę|mape|widok|teren)/i, () => { const r = render({ at: 'owner', mode: 'top', r: 32 }); api.emit('view', r); return 'Narysowałem mapę wokół ciebie (plik widok/mapa.png).' }],
      [/^(pokaż|pokaz) przekr[óo]j/i, () => { const r = render({ at: 'owner', mode: 'side', r: 16 }); api.emit('view', r); return 'Narysowałem przekrój (plik widok/przekroj.png).' }]
    ]
  }
}
