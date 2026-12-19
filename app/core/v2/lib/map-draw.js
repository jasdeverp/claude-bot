'use strict'
const zlib = require('zlib')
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
  [/water/, [52, 95, 218]], [/lava/, [255, 110, 0]], [/grass_block|moss/, [96, 158, 60]], [/leaves/, [44, 110, 36]], [/_log$|_wood$|_stem$/, [88, 60, 34]],
  [/_door$|_trapdoor$/, [150, 96, 40]], [/crafting_table/, [160, 110, 70]], [/chest|barrel/, [205, 150, 60]], [/furnace|smoker/, [95, 95, 95]],
  [/_planks|_stairs|_slab|_fence/, [196, 158, 100]], [/^cobblestone|cobbled_deepslate|mossy_cobble/, [112, 112, 112]], [/^stone$|smooth_stone|stone_bricks/, [150, 150, 150]], [/dirt|farmland|mud|podzol|path/, [134, 96, 67]], [/sand/, [219, 207, 163]],
  [/cobble|stone|andesite|diorite|granite|tuff|deepslate|gravel/, [125, 125, 125]], [/snow|ice/, [240, 248, 255]], [/glass/, [190, 225, 240]], [/_bed$/, [200, 40, 40]],
  [/torch|lantern|glowstone/, [255, 230, 90]], [/_ore$/, [210, 160, 140]], [/flower|poppy|dandelion|tulip/, [220, 80, 160]], [/short_grass|tall_grass|fern|bush/, [110, 170, 70]],
  [/wool|terracotta|concrete/, [190, 110, 140]], [/iron|gold|diamond|emerald/, [230, 230, 120]]
]
function colorOf (name) { for (const [re, c] of COL) if (re.test(name)) return c; let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return [80 + h % 120, 80 + (h >> 8) % 120, 80 + (h >> 16) % 120] }

function draw ({ c, r, S, names, hs, water, marks, buildings, P, spots, owner }, legend = []) {
  const N = 2 * r + 1, W = N * S, H = W
  const px = Buffer.alloc(W * H * 3)
  // 2) kolor + cieniowanie zboczy (światło z północnego zachodu) + głębia wody
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const k = (dz + r) * N + dx + r; const name = names[k]
    let col = name === '?' ? [20, 20, 20] : colorOf(name)
    if (water[k]) { const f = 1 - water[k] * 0.07; col = col.map(v => v * f) } else if (name !== '?') {
      const hW = dx > -r ? hs[k - 1] : hs[k]; const hN = dz > -r ? hs[k - N] : hs[k]
      const slope = (hs[k] - hW) + (hs[k] - hN) // wyżej niż sąsiad od światła = jaśniej
      const light = Math.max(-45, Math.min(45, slope * 18)) + Math.max(-25, Math.min(25, (hs[k] - c.y) * 3))
      col = col.map(v => Math.max(0, Math.min(255, v + light)))
    }
    for (let py = 0; py < S; py++) for (let pxx = 0; pxx < S; pxx++) {
      const X = (dx + r) * S + pxx, Y = (dz + r) * S + py; const i = (Y * W + X) * 3
      const grid = ((c.x + dx) % 16 === 0 && pxx === 0) || ((c.z + dz) % 16 === 0 && py === 0) // granice chunków
      px[i] = grid ? col[0] * 0.7 : col[0]; px[i + 1] = grid ? col[1] * 0.7 : col[1]; px[i + 2] = grid ? col[2] * 0.7 : col[2]
    }
  }
  const setPx = (X, Y, col) => { if (X < 0 || Y < 0 || X >= W || Y >= H) return; const i = (Y * W + X) * 3; px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2] }
  const inView = (p) => { const X = Math.floor(p[0]) - c.x + r, Y = Math.floor(p[2]) - c.z + r; return X >= 0 && Y >= 0 && X <= 2 * r && Y <= 2 * r ? [X, Y] : null }
  // 3) obrysy budowli (moje – pomarańczowe, gracza – fioletowe, wykryte – białe)
  for (const b of buildings.filter(q => !q.demolish && q.min && q.max)) {
    const x0 = (b.min[0] - c.x + r) * S, z0 = (b.min[2] - c.z + r) * S, x1 = (b.max[0] - c.x + r + 1) * S - 1, z1 = (b.max[2] - c.z + r + 1) * S - 1
    if (x1 < 0 || z1 < 0 || x0 >= W || z0 >= H) continue
    const col = b.made === 'Claude' ? [255, 150, 40] : b.made === 'wykryta' ? [235, 235, 235] : [190, 80, 255]
    for (let X = x0; X <= x1; X++) for (const t of [0, 1]) { setPx(X, z0 + t, col); setPx(X, z1 - t, col) }
    for (let Y = z0; Y <= z1; Y++) for (const t of [0, 1]) { setPx(x0 + t, Y, col); setPx(x1 - t, Y, col) }
    legend.push(`budowla „${b.name}” ${b.min[0]} ${b.min[2]} → ${b.max[0]} ${b.max[2]}`)
  }
  // 4) miejsca: baza (żółty romb), łóżka (czerwone), skrzynie (pomarańczowe kropki), zapisane miejsca (białe)
  const dot = (p, col, rad) => { const v = inView(p); if (!v) return; const cx0 = v[0] * S + S / 2, cy0 = v[1] * S + S / 2; for (let yy = -rad; yy <= rad; yy++) for (let xx = -rad; xx <= rad; xx++) if (Math.abs(xx) + Math.abs(yy) <= rad) setPx(Math.round(cx0 + xx), Math.round(cy0 + yy), col) }

  if (P.base) { dot(P.base, [20, 20, 20], 5); dot(P.base, [255, 220, 40], 4); legend.push('baza ' + P.base.join(' ')) }
  for (const k of ['mine', 'owner']) if (P.beds && P.beds[k]) { dot(P.beds[k], [200, 30, 30], 3); legend.push((k === 'mine' ? 'łóżko bota ' : 'łóżko gracza ') + P.beds[k].join(' ')) }
  for (const key of Object.keys(P.chests || {})) dot(key.split(',').map(Number), [230, 140, 30], 3)
  for (const [n, p] of Object.entries(P.named || {})) { dot(p, [20, 20, 20], 4); dot(p, [255, 255, 255], 3); legend.push('miejsce „' + n + '” ' + p.join(' ')) }
  for (const sp of spots) { dot(sp.pos, [20, 20, 20], 4); dot(sp.pos, [255, 255, 255], 3); legend.push(sp.label + (sp.town ? ' (' + sp.town + ')' : '') + ' ' + sp.pos.join(' ')) }
  // 5) gracz, bot, potwory – kółka z ciemną obwódką
  for (const [p, col, label] of marks) {
    const v = inView([p.x, p.y, p.z]); if (!v) continue
    const cx0 = v[0] * S + S / 2, cy0 = v[1] * S + S / 2; const R = Math.max(3, S / 2 + 1)
    for (let yy = -R - 1; yy <= R + 1; yy++) for (let xx = -R - 1; xx <= R + 1; xx++) { const d = Math.hypot(xx, yy); if (d <= R + 1) setPx(Math.round(cx0 + xx), Math.round(cy0 + yy), d > R ? [15, 15, 15] : col) }
    legend.push(`${label} ${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`)
  }
  legend.unshift(`Widok z góry, środek ${c.x} ${c.y} ${c.z}, ±${r} bloków. Góra = północ (-Z), prawo = wschód (+X). 1 kratka = 1 blok, ciemne linie = granice chunków, cień = zbocze, ciemniejsza woda = głębiej. Kółka: fiolet – ${owner}, turkus – bot, czerwone – potwory. Obrysy: pomarańczowy – domy bota, fiolet – gracza, biały – wykryte. Żółty romb – baza, czerwony – łóżko, pomarańczowe kropki – skrzynie, białe – zapisane miejsca.`)
  return px
}
module.exports = { png, colorOf, draw }
