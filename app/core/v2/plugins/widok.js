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
  [/water/, [52, 95, 218]], [/lava/, [255, 110, 0]], [/grass_block|moss/, [96, 158, 60]], [/leaves/, [44, 110, 36]], [/_log$|_wood$|_stem$/, [88, 60, 34]],
  [/_door$|_trapdoor$/, [150, 96, 40]], [/crafting_table/, [160, 110, 70]], [/chest|barrel/, [205, 150, 60]], [/furnace|smoker/, [95, 95, 95]],
  [/_planks|_stairs|_slab|_fence/, [196, 158, 100]], [/^cobblestone|cobbled_deepslate|mossy_cobble/, [112, 112, 112]], [/^stone$|smooth_stone|stone_bricks/, [150, 150, 150]], [/dirt|farmland|mud|podzol|path/, [134, 96, 67]], [/sand/, [219, 207, 163]],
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

  // ---- ZDJĘCIE „OCZAMI BOTA” (jak zrzut ekranu, mała rozdzielczość): promień z oczu przez każdy piksel ----
  // Bloki z kolorami, cieniowanie po ścianie i odległości, potwory na czerwono, gracze na fioletowo, niebo/ciemność.
  function eye (o) {
    const w = Math.max(16, Math.min(320, o.w || 192)); const h = Math.max(12, Math.min(240, o.h || Math.round(w * 0.66)))
    const from = (o.from || bot.entity.position.offset(0, 1.62, 0))
    const yaw = o.yaw != null ? o.yaw : bot.entity.yaw; const pitch = o.pitch != null ? o.pitch : bot.entity.pitch
    const fov = (o.fov || 90) * Math.PI / 180; const tan = Math.tan(fov / 2)
    const fwd = new Vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
    const right = new Vec3(Math.cos(yaw), 0, -Math.sin(yaw))
    const up = new Vec3(right.y * fwd.z - right.z * fwd.y, right.z * fwd.x - right.x * fwd.z, right.x * fwd.y - right.y * fwd.x)
    const ents = Object.values(bot.entities).filter(e => e !== bot.entity && e.position && e.position.distanceTo(from) < 48)
    const night = !o.day && bot.time && bot.time.timeOfDay > 12540 && bot.time.timeOfDay < 23460
    const rgb = Buffer.alloc(w * h * 3)
    const seen = {}; const ents2 = new Map(); let center = null // opis tego, co widać (pewność dla AI – nie tylko piksele)
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const sx = (2 * (px + 0.5) / w - 1) * tan; const sy = (1 - 2 * (py + 0.5) / h) * tan * h / w
      let d = fwd.plus(right.scaled(sx)).plus(up.scaled(sy)); const L = Math.hypot(d.x, d.y, d.z); d = d.scaled(1 / L)
      let col = night ? [18, 22, 40] : (d.y > 0 ? [120, 167, 255] : [150, 180, 230])
      // DDA przez kratki
      let x = Math.floor(from.x), y = Math.floor(from.y), z = Math.floor(from.z)
      const sX = Math.sign(d.x), sY = Math.sign(d.y), sZ = Math.sign(d.z)
      const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z)
      let tx = (sX > 0 ? x + 1 - from.x : from.x - x) * tdx, ty = (sY > 0 ? y + 1 - from.y : from.y - y) * tdy, tz = (sZ > 0 ? z + 1 - from.z : from.z - z) * tdz
      let t = 0; let face = 1; let hitT = Infinity; let tint = null
      for (let i = 0; i < 200 && t < 64; i++) {
        if (tx < ty && tx < tz) { x += sX; t = tx; tx += tdx; face = 0 } else if (ty < tz) { y += sY; t = ty; ty += tdy; face = 1 } else { z += sZ; t = tz; tz += tdz; face = 2 }
        const b = blockAt(new Vec3(x, y, z)); if (!b) continue
        if (b.name === 'air' || b.name === 'cave_air' || (b.boundingBox === 'empty' && !/water|lava|torch|flower|grass|fern|bush|door/.test(b.name))) continue
        if (/glass/.test(b.name) && !tint) { tint = colorOf(b.name); seen[b.name] = (seen[b.name] || 0) + 1; continue } // szkło: widać przez nie (lekko zabarwione)
        const c = colorOf(b.name); let shade = (face === 1 ? (sY < 0 ? 1 : 0.72) : face === 0 ? 0.82 : 0.68) * Math.max(0.3, 1 - t / 80) * (night ? 0.55 : 1)
        // krawędzie bloków ciemniejsze – widać pojedyncze bloki, szczeliny i nierówności
        const hx = from.x + d.x * t, hy = from.y + d.y * t, hz = from.z + d.z * t
        const fr = (v) => { const f = v - Math.floor(v); return Math.min(f, 1 - f) }
        const e1 = face === 0 ? fr(hy) : fr(hx); const e2 = face === 2 ? fr(hy) : fr(hz)
        if (Math.min(e1, e2) < 0.045 + t * 0.002) shade *= 0.62
        col = [c[0] * shade, c[1] * shade, c[2] * shade]; hitT = t
        seen[b.name] = (seen[b.name] || 0) + 1
        if (Math.abs(px - w / 2) < 1 && Math.abs(py - h / 2) < 1) center = { block: b.name, pos: [x, y, z], dist: Math.round(t * 10) / 10 }
        break
      }
      if (tint && hitT < Infinity) col = [col[0] * 0.7 + tint[0] * 0.3, col[1] * 0.7 + tint[1] * 0.3, col[2] * 0.7 + tint[2] * 0.3]
      for (const e of ents) { // byty: prosty prostopadłościan
        const hw = (e.width || 0.6) / 2; const eh = e.height || 1.8
        const mn = [e.position.x - hw, e.position.y, e.position.z - hw]; const mx = [e.position.x + hw, e.position.y + eh, e.position.z + hw]
        let t0 = 0, t1 = hitT; const o3 = [from.x, from.y, from.z], d3 = [d.x, d.y, d.z]; let ok = true
        for (let k = 0; k < 3 && ok; k++) { if (Math.abs(d3[k]) < 1e-9) { if (o3[k] < mn[k] || o3[k] > mx[k]) ok = false; continue } let a = (mn[k] - o3[k]) / d3[k], bb = (mx[k] - o3[k]) / d3[k]; if (a > bb) [a, bb] = [bb, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, bb); if (t0 > t1) ok = false }
        if (ok) { ents2.set(e.id, { name: e.username || e.name, pos: U.arr(e.position), dist: Math.round(e.position.distanceTo(from) * 10) / 10 }); col = e.type === 'player' ? [200, 60, 230] : e.name === 'item' ? [255, 255, 255] : (/zombie|skeleton|creeper|spider|drowned|witch|enderman|husk|stray|phantom|slime/.test(e.name || '') ? [235, 30, 30] : [240, 190, 120]); hitT = t0 }
      }
      const i3 = (py * w + px) * 3; rgb[i3] = col[0]; rgb[i3 + 1] = col[1]; rgb[i3 + 2] = col[2]
    }
    const top = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, k]) => n + ' ' + Math.round(k * 100 / (w * h)) + '%')
    return { w, h, rgb, info: { center, seen: top, entities: [...ents2.values()], from: U.arr(from), yaw: Math.round(yaw * 100) / 100, pitch: Math.round(pitch * 100) / 100 } }
  }
  /** Zdjęcie oczami bota albo kostka budowli (6 zdjęć z zewnątrz + 6 od środka). */
  function photo (opts) {
    opts = opts || {}
    const dir = opts.dir || OUT
    const at = opts.at && opts.at !== 'bot' ? centerOf(opts.at).offset(0.5, 1.62, 0.5) : bot.entity.position.offset(0, 1.62, 0)
    if (opts.mode === 'eye') {
      const im = eye({ from: at, yaw: opts.yaw, pitch: opts.pitch, w: opts.w, fov: opts.fov })
      const file = path.join(dir, opts.file || 'oczami.png'); fs.writeFileSync(file, png(im.w, im.h, im.rgb))
      return Object.assign({ file, w: im.w, h: im.h }, im.info)
    }
    return cube(opts)
  }

  // ---- KOSTKA: dokładnie 6 zdjęć budowli z zewnątrz + 6 od środka (rzut prosty: 1 blok = 1 kratka, KAŻDY blok widać) ----
  // Zdjęcie = promień prostopadły do ściany przez każdą kratkę; pierwszy blok, który trafi. Głębiej = ciemniej
  // (wnęki, odstające bloki, nierówny sufit), przelot na wylot = różowa kratka (DZIURA). Folder widok/kostka/
  // jest czyszczony przy każdej kostce – zawsze leży w nim tylko ostatni projekt.
  const SEE = /^(air|cave_air|void_air|light|short_grass|tall_grass|fern|large_fern|dead_bush|torch|wall_torch|soul_torch|soul_wall_torch|redstone_torch|redstone_wall_torch|snow|.*_carpet|.*_flower|dandelion|poppy|blue_orchid|allium|azure_bluet|.*_tulip|oxeye_daisy|cornflower|lily_of_the_valley)$/
  const DIRS = { N: [0, 0, -1], S: [0, 0, 1], E: [1, 0, 0], W: [-1, 0, 0] }
  const NAMES = { N: 'północ', S: 'południe', E: 'wschód', W: 'zachód' }
  function cubeTarget (opts) {
    if (opts.box) return { min: opts.box.min, max: opts.box.max, name: opts.box.name || 'obszar', id: opts.box.id || null, doors: opts.box.doors || [] }
    const b = (opts.id && world.building(opts.id)) || (opts.at && opts.at !== 'bot' && opts.at !== 'owner' && world.buildingAt(centerOf(opts.at), 2)) ||
      world.buildingAt(bot.entity.position, 3) ||
      world.buildings().filter(q => !q.demolish).map(q => [q, U.v(q.min).plus(U.v(q.max)).scaled(0.5).distanceTo(bot.entity.position)]).filter(x => x[1] < 32).sort((x, y) => x[1] - y[1]).map(x => x[0])[0]
    if (b) return { min: b.min, max: b.max, name: b.name, id: b.id, doors: b.doors || [] }
    const c = bot.entity.position.floored()
    return { min: [c.x - 4, c.y - 1, c.z - 4], max: [c.x + 4, c.y + 5, c.z + 4], name: 'okolica bota', id: null, doors: [] }
  }
  // przód = strona z drzwiami (inaczej południe); lewo/prawo = jak stoisz przed przodem i patrzysz na dom
  function frontOf (t) {
    const cx = (t.min[0] + t.max[0]) / 2, cz = (t.min[2] + t.max[2]) / 2
    const d = (t.doors || [])[0]; const p = d && (d.pos || d)
    if (!Array.isArray(p)) return 'S'
    const dx = p[0] - cx, dz = p[2] - cz
    return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'E' : 'W') : (dz > 0 ? 'S' : 'N')
  }
  function ortho (t, d, inside) {
    const [x0, y0, z0] = t.min, [x1, y1, z1] = t.max
    const vert = d[1] !== 0
    // osie obrazka: poziome widoki – prawo = prawa ręka patrzącego, góra = niebo; pionowe – jak mapa (góra = północ, prawo = wschód)
    const R = vert ? [1, 0, 0] : [-d[2], 0, d[0]], UP = vert ? [0, 0, -1] : [0, 1, 0]
    const rng = (a) => { const i = a.findIndex(v => v !== 0); return i === 0 ? [x0, x1] : i === 1 ? [y0, y1] : [z0, z1] }
    const [ra, rb] = rng(R), [ua, ub] = rng(UP), [da, db] = rng(d)
    const iR = R.findIndex(v => v !== 0), iU = UP.findIndex(v => v !== 0), iD = d.findIndex(v => v !== 0), sR = R[iR], sU = UP[iU], sD = d[iD]
    const cols = rb - ra + 1, rows = ub - ua + 1, deep = db - da + 1
    // promień: z zewnątrz od skrajnej warstwy budowli; od środka – od środka budowli w stronę ściany
    const mid = Math.floor((da + db) / 2)
    const start = inside ? mid : (sD > 0 ? da : db), end = sD > 0 ? db : da
    const len = Math.abs(end - start) + 1
    const S = Math.max(8, Math.min(24, Math.floor(288 / Math.max(cols, rows))))
    const W = cols * S, H = rows * S; const rgb = Buffer.alloc(W * H * 3)
    const count = {}; const holes = []; const depths = []
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = [0, 0, 0]
      p[iR] = sR > 0 ? ra + c : rb - c; p[iU] = sU > 0 ? ua + (rows - 1 - r) : ub - (rows - 1 - r)
      let hit = null, k = 0
      for (; k < len; k++) { p[iD] = start + sD * k; const b = blockAt(new Vec3(p[0], p[1], p[2])); if (!b) { hit = { name: '?' }; break } if (!SEE.test(b.name)) { hit = b; break } }
      let col
      // dziura: przelot na wylot, a z zewnątrz także widok w głąb przez pół budowli (dziura w ścianie/dachu)
      if (!hit || (!inside && k >= Math.max(2, len / 2))) { col = [255, 0, 200]; const q = p.slice(); q[iD] = inside ? end : start; holes.push(q) } else {
        count[hit.name] = (count[hit.name] || 0) + 1; depths.push(k)
        const base = hit.name === '?' ? [40, 40, 40] : colorOf(hit.name); const sh = Math.max(0.4, 1 - k * (inside ? 0.06 : 0.16))
        col = base.map(v => v * sh)
      }
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const edge = x === 0 || y === 0 || x === S - 1 || y === S - 1; const i = ((r * S + y) * W + c * S + x) * 3
        rgb[i] = edge ? col[0] * 0.6 : col[0]; rgb[i + 1] = edge ? col[1] * 0.6 : col[1]; rgb[i + 2] = edge ? col[2] * 0.6 : col[2]
      }
    }
    const axis = (a, s) => (a === 0 ? (s > 0 ? 'wschód (+X)' : 'zachód (-X)') : a === 1 ? 'góra (+Y)' : (s > 0 ? 'południe (+Z)' : 'północ (-Z)'))
    const lvl = {}; depths.forEach(k => { lvl[k] = (lvl[k] || 0) + 1 })
    return {
      w: W, h: H, rgb, px: S,
      info: {
        size: [cols, rows], right: axis(iR, sR), up: axis(iU, sU),
        blocks: Object.entries(count).sort((a, b) => b[1] - a[1]).map(([n, k]) => n + ' ' + k),
        holes: holes.length, holesAt: holes.slice(0, 24),
        depth: Object.keys(lvl).length > 1 ? Object.entries(lvl).map(([k, n]) => `${k} w głąb: ${n}`) : 'równo'
      }
    }
  }
  let lastCube = null
  function cube (opts) {
    const t = cubeTarget(opts)
    const key = [t.min, t.max, opts.w].join('|') // panel odświeża co 3 s – ten sam projekt przez 15 s z pamięci
    if (!opts.fresh && lastCube && lastCube.key === key && Date.now() - lastCube.t < 15000) { if (opts.dir) fs.copyFileSync(lastCube.out.folder + '/kostka.png', path.join(opts.dir, opts.file || 'kostka.png')); return lastCube.out }
    const f = frontOf(t); const order = ['N', 'E', 'S', 'W']; const i = order.indexOf(f)
    // stoisz przed przodem twarzą do domu: np. przód = południe → patrzysz na północ, prawa ręka = wschód
    const back = order[(i + 2) % 4], right = order[(i + 3) % 4], left = order[(i + 1) % 4]
    const toward = (s) => DIRS[s].map(v => -v) // patrzę z zewnątrz NA ścianę s
    const views = [
      ['1-gora', 'dach z góry', [0, -1, 0], false, 'sufit od środka', [0, 1, 0]],
      ['2-dol', 'spód (podłoga od spodu)', [0, 1, 0], false, 'podłoga od środka', [0, -1, 0]],
      ['3-przod', `przód (${NAMES[f]})`, toward(f), false, `przód od środka (${NAMES[f]})`, DIRS[f]],
      ['4-tyl', `tył (${NAMES[back]})`, toward(back), false, `tył od środka (${NAMES[back]})`, DIRS[back]],
      ['5-lewo', `lewa ściana (${NAMES[left]})`, toward(left), false, `lewa ściana od środka (${NAMES[left]})`, DIRS[left]],
      ['6-prawo', `prawa ściana (${NAMES[right]})`, toward(right), false, `prawa ściana od środka (${NAMES[right]})`, DIRS[right]]
    ]
    // KAMERY 3D: z zewnątrz – z ukosa i trochę z góry (widać 2 ściany + dach i to, co koliduje dookoła);
    // od środka – z pokoju, lekko przechylone. Dokładne dane (dziury, nierówności) liczy rzut prosty → opis.
    const V = (a) => new Vec3(a[0], a[1], a[2])
    const C = V(t.min).plus(V(t.max)).offset(1, 1, 1).scaled(0.5)
    const size = [t.max[0] - t.min[0] + 1, t.max[1] - t.min[1] + 1, t.max[2] - t.min[2] + 1]
    const D = Math.max(size[0], size[1], size[2]) * 1.15 + 4
    const rot = (d, deg) => { const r = deg * Math.PI / 180; return new Vec3(d[0] * Math.cos(r) - d[2] * Math.sin(r), 0, d[0] * Math.sin(r) + d[2] * Math.cos(r)) }
    const lookAt = (from, to) => { const v = to.minus(from); return { from, yaw: Math.atan2(-v.x, -v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) } }
    const outCam = (s) => { const n = rot(DIRS[s], 25); return lookAt(C.plus(n.scaled(D)).offset(0, D * 0.45, 0), C.offset(0, -size[1] * 0.1, 0)) }
    const fd = rot(DIRS[f], 0)
    // od środka: oczy nad podłogą na środku budowli
    let fy = t.min[1]; for (let y = t.min[1]; y < t.max[1]; y++) { const a = blockAt(new Vec3(Math.floor(C.x), y, Math.floor(C.z))), u = blockAt(new Vec3(Math.floor(C.x), y - 1, Math.floor(C.z))); if (a && SEE.test(a.name) && u && !SEE.test(u.name)) { fy = y; break } }
    const eyeIn = new Vec3(C.x, fy + 1.62, C.z)
    const inCam = (s, pitchDeg) => { const n = rot(DIRS[s], 12); return { from: eyeIn, yaw: Math.atan2(-n.x, -n.z), pitch: pitchDeg * Math.PI / 180 } }
    const cams = {
      '1-gora': [lookAt(C.plus(fd.scaled(D * 0.45)).plus(rot(DIRS[left], 0).scaled(D * 0.25)).offset(0, D * 0.8, 0), C), inCam(f, 72)],
      '2-dol': [lookAt(C.plus(rot(DIRS[f], 35).scaled(D * 1.1)).offset(0, -size[1] / 2 + 2, 0), C.offset(0, -size[1] / 2 + 0.5, 0)), inCam(back, -68)],
      '3-przod': [outCam(f), inCam(f, -8)], '4-tyl': [outCam(back), inCam(back, -8)],
      '5-lewo': [outCam(left), inCam(left, -8)], '6-prawo': [outCam(right), inCam(right, -8)]
    }
    const tw = Math.max(96, Math.min(320, opts.w || 240)), th = Math.round(tw * 0.72)
    const dir = path.join(OUT, 'kostka')
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch (e) {} // nowy projekt nadpisuje stary
    fs.mkdirSync(dir, { recursive: true })
    const shots = []
    for (const inside of [false, true]) { // najpierw z zewnątrz, potem od środka
      for (const [n, outName, outD, , inName, inD] of views) {
        const cam = cams[n][inside ? 1 : 0]
        const im = eye({ from: cam.from, yaw: cam.yaw, pitch: cam.pitch, w: tw, h: th, fov: inside ? 100 : 70, day: true })
        const exact = ortho(t, inside ? inD : outD, inside).info
        const file = path.join(dir, (inside ? '2-wewnatrz-' : '1-zewnatrz-') + n + '.png')
        fs.writeFileSync(file, png(im.w, im.h, im.rgb))
        shots.push({ w: im.w, h: im.h, rgb: im.rgb, label: inside ? inName : outName, file: path.basename(file), inside, camera: { from: U.arr(cam.from), yaw: im.info.yaw, pitch: im.info.pitch }, seen: im.info.seen.slice(0, 8), center: im.info.center, entities: im.info.entities, exact })
      }
    }
    // arkusz 3×4: dwa górne rzędy z zewnątrz (1–6), dwa dolne od środka (1–6)
    const G = 3; const SW = 3 * tw + 2 * G, SH = 4 * th + 3 * G + G; const sheet = Buffer.alloc(SW * SH * 3, 30)
    shots.forEach((s, i) => {
      const ox = (i % 3) * (tw + G), oy = Math.floor(i / 3) * (th + G) + (s.inside ? G : 0)
      for (let y = 0; y < s.h; y++) s.rgb.copy(sheet, ((oy + y) * SW + ox) * 3, y * s.w * 3, (y + 1) * s.w * 3)
    })
    const sheetFile = path.join(dir, 'kostka.png'); fs.writeFileSync(sheetFile, png(SW, SH, sheet))
    const file = opts.dir ? path.join(opts.dir, opts.file || 'kostka.png') : sheetFile
    if (file !== sheetFile) fs.copyFileSync(sheetFile, file)
    const out = {
      file, folder: dir, w: SW, h: SH,
      project: { id: t.id, name: t.name, min: t.min, max: t.max, front: NAMES[f] },
      legend: 'Kostka = 12 zdjęć 3D budowli: 2 górne rzędy z ZEWNĄTRZ (z ukosa, trochę z góry, z okolicą), 2 dolne od ŚRODKA (z pokoju, lekko przechylone). ' +
        'Kolejność w każdej szóstce: 1 góra (dach / sufit), 2 dół (fundament przy ziemi / podłoga), 3 przód, 4 tył, 5 lewo, 6 prawo. ' +
        'Krawędzie bloków są przyciemnione, potwory czerwone, gracze fioletowi. Lewo/prawo = jak stoisz przed przodem twarzą do domu. ' +
        'Pole „exact” przy każdym zdjęciu: dokładny rzut tej strony – bloki, dziury (holesAt = kordy) i nierówności (depth).',
      views: shots.map(s => ({ name: s.label, file: s.file, inside: s.inside, camera: s.camera, seen: s.seen, center: s.center, entities: s.entities, exact: s.exact }))
    }
    fs.writeFileSync(path.join(dir, 'opis.json'), JSON.stringify(out, null, 1))
    lastCube = { key, t: Date.now(), out }
    return out
  }

  function render (opts) {
    opts = opts || {}
    if (opts.mode === 'eye' || opts.mode === 'cube') return photo(opts)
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
      // 1) wysokości i bloki na wierzchu
      const N = 2 * r + 1; const names = new Array(N * N); const hs = new Float32Array(N * N); const water = new Uint8Array(N * N)
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        let name = '?', y = c.y, wd = 0
        for (let yy = c.y + 20; yy >= c.y - 24; yy--) {
          const b = blockAt(new Vec3(c.x + dx, yy, c.z + dz)); if (!b) continue
          if (/water/.test(b.name)) { if (!wd) { name = b.name; y = yy } wd++; continue } // woda: liczymy głębokość
          if (b.name !== 'air' && b.name !== 'cave_air' && b.name !== 'void_air' && (b.boundingBox !== 'empty' || /lava/.test(b.name))) { if (!wd) { name = b.name; y = yy } break }
        }
        const k = (dz + r) * N + dx + r; names[k] = name; hs[k] = y; water[k] = Math.min(wd, 8)
      }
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
      for (const b of world.buildings().filter(q => !q.demolish && q.min && q.max)) {
        const x0 = (b.min[0] - c.x + r) * S, z0 = (b.min[2] - c.z + r) * S, x1 = (b.max[0] - c.x + r + 1) * S - 1, z1 = (b.max[2] - c.z + r + 1) * S - 1
        if (x1 < 0 || z1 < 0 || x0 >= W || z0 >= H) continue
        const col = b.made === 'Claude' ? [255, 150, 40] : b.made === 'wykryta' ? [235, 235, 235] : [190, 80, 255]
        for (let X = x0; X <= x1; X++) for (const t of [0, 1]) { setPx(X, z0 + t, col); setPx(X, z1 - t, col) }
        for (let Y = z0; Y <= z1; Y++) for (const t of [0, 1]) { setPx(x0 + t, Y, col); setPx(x1 - t, Y, col) }
        legend.push(`budowla „${b.name}” ${b.min[0]} ${b.min[2]} → ${b.max[0]} ${b.max[2]}`)
      }
      // 4) miejsca: baza (żółty romb), łóżka (czerwone), skrzynie (pomarańczowe kropki), zapisane miejsca (białe)
      const dot = (p, col, rad) => { const v = inView(p); if (!v) return; const cx0 = v[0] * S + S / 2, cy0 = v[1] * S + S / 2; for (let yy = -rad; yy <= rad; yy++) for (let xx = -rad; xx <= rad; xx++) if (Math.abs(xx) + Math.abs(yy) <= rad) setPx(Math.round(cx0 + xx), Math.round(cy0 + yy), col) }
      const P = world.places ? world.places() : {}
      if (P.base) { dot(P.base, [20, 20, 20], 5); dot(P.base, [255, 220, 40], 4); legend.push('baza ' + P.base.join(' ')) }
      for (const k of ['mine', 'owner']) if (P.beds && P.beds[k]) { dot(P.beds[k], [200, 30, 30], 3); legend.push((k === 'mine' ? 'łóżko bota ' : 'łóżko gracza ') + P.beds[k].join(' ')) }
      for (const key of Object.keys(P.chests || {})) dot(key.split(',').map(Number), [230, 140, 30], 3)
      for (const [n, p] of Object.entries(P.named || {})) { dot(p, [20, 20, 20], 4); dot(p, [255, 255, 255], 3); legend.push('miejsce „' + n + '” ' + p.join(' ')) }
      for (const sp of (world.spots ? world.spots() : [])) { dot(sp.pos, [20, 20, 20], 4); dot(sp.pos, [255, 255, 255], 3); legend.push(sp.label + (sp.town ? ' (' + sp.town + ')' : '') + ' ' + sp.pos.join(' ')) }
      // 5) gracz, bot, potwory – kółka z ciemną obwódką
      for (const [p, col, label] of marks) {
        const v = inView([p.x, p.y, p.z]); if (!v) continue
        const cx0 = v[0] * S + S / 2, cy0 = v[1] * S + S / 2; const R = Math.max(3, S / 2 + 1)
        for (let yy = -R - 1; yy <= R + 1; yy++) for (let xx = -R - 1; xx <= R + 1; xx++) { const d = Math.hypot(xx, yy); if (d <= R + 1) setPx(Math.round(cx0 + xx), Math.round(cy0 + yy), d > R ? [15, 15, 15] : col) }
        legend.push(`${label} ${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`)
      }
      legend.unshift(`Widok z góry, środek ${c.x} ${c.y} ${c.z}, ±${r} bloków. Góra = północ (-Z), prawo = wschód (+X). 1 kratka = 1 blok, ciemne linie = granice chunków, cień = zbocze, ciemniejsza woda = głębiej. Kółka: fiolet – ${U.owner()}, turkus – bot, czerwone – potwory. Obrysy: pomarańczowy – domy bota, fiolet – gracza, biały – wykryte. Żółty romb – baza, czerwony – łóżko, pomarańczowe kropki – skrzynie, białe – zapisane miejsca.`)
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

  // zawieszenie w drodze (ruch → 'claude_stuck'): zdjęcie oczami do analizy, co blokuje (widok/zawieszenie.png)
  if (bot._stuckPhoto) bot.removeListener('claude_stuck', bot._stuckPhoto)
  bot._stuckPhoto = (info) => {
    if (Date.now() - (bot._stuckPhotoT || 0) < 20000) return
    bot._stuckPhotoT = Date.now()
    try { const r = photo({ mode: 'eye', file: 'zawieszenie.png' }); U.emit('stuck', Object.assign({ photo: r.file }, info)) } catch (e) {}
  }
  bot.on('claude_stuck', bot._stuckPhoto)
  // zdjęcie na prośbę rdzenia (np. wybrane miejsce na dom): widok z góry do widok/<name>.png + zdarzenie dla AI
  if (bot._corePhoto) bot.removeListener('claude_photo', bot._corePhoto)
  bot._corePhoto = (q) => { try { const r = render({ at: q.at, mode: 'top', r: q.r || 16, file: (q.name || 'zdjecie') + '.png' }); U.emit('photo', { name: q.name, file: r.file, at: q.at }) } catch (e) {} }
  bot.on('claude_photo', bot._corePhoto)

  return {
    name: 'widok',
    render,
    ops: { view: async (q) => render(q) },
    commands: [
      [/^(pokaż|pokaz) (mapę|mape|widok|teren)/i, () => { const r = render({ at: 'owner', mode: 'top', r: 32 }); api.emit('view', r); return 'Narysowałem mapę wokół ciebie (plik widok/mapa.png).' }],
      [/^(zr[óo]b )?(zdj[ęe]ci[ae]|zrzut|fot[kp][aię]?)( kostk[aęi])?/i, (m) => { const r = photo({ mode: m[3] ? 'cube' : 'eye', fresh: true }); api.emit('view', r); return m[3] ? `Zrobiłem kostkę „${r.project.name}”: 6 zdjęć z zewnątrz i 6 od środka (folder widok/kostka)` + (r.views.some(v => v.holes) ? ', są dziury – różowe kratki.' : ', bez dziur.') : 'Zrobiłem zdjęcie (plik widok/' + require('path').basename(r.file) + ').' }],
      [/^(pokaż|pokaz) przekr[óo]j/i, () => { const r = render({ at: 'owner', mode: 'side', r: 16 }); api.emit('view', r); return 'Narysowałem przekrój (plik widok/przekroj.png).' }]
    ]
  }
}
