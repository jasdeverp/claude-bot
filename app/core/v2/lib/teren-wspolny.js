// 3.7 WSPÓLNY TEREN MIĘDZY WĄTKAMI: jedna kopia terenu dla wszystkich botów aplikacji, także tych w innych wątkach.
// Pamięć dzielona (SharedArrayBuffer) z trzech części: spis kolumn (hasz: świat, x, z), opis kolumn (sekcje, biomy)
// i kratki 16×16×16 (numer stanu każdego bloku, 2 bajty). Pierwszy wątek, który dostał chunk, rozpakowuje go i tu
// zapisuje; następny bierze gotowy, bez rozpakowywania i bez własnej kopii.
//  • Sekcje z jednego rodzaju bloku (powietrze, sam kamień) nie zajmują kratki – każdy wątek trzyma tylko ich numer.
//    Gdy ktoś coś w nich zmieni, każdy wątek i tak dostaje tę zmianę od serwera do własnych botów.
//  • Zapis bloku to jedna liczba w kratce, więc dwa wątki piszące to samo niczego nie zepsują. Zamek jest tylko przy
//    braniu, dodawaniu i zwalnianiu całej kolumny (mikrosekundy).
//  • Kolumna żyje, dopóki trzyma ją choć jeden wątek (bit wątku). Gdy zabraknie miejsca – wątek ma po prostu swoją kopię.
// Pamięć jest zarezerwowana na zapas, ale system daje ją naprawdę dopiero przy zapisie.
'use strict'

const SECS = 32 // sekcji w kolumnie najwyżej (zwykły świat 24)
const PAL = 64 // tyle rodzajów bloków pamięta spis sekcji (szybkie „czy jest tu ruda?”); więcej = „może być wszystko”
const OPEN_LOCK_MS = 40; const STALE_LOCK_MS = 1000
const HDR = 16 // nagłówek: [0] zamek, [1] od kiedy, [2] kolumn, [3] kratek, [4] najwięcej kratek, [5] wzięte gotowe, [6] dodane, [7] brak miejsca
const ENT = 5 // wpis spisu: stan (0 pusty, 1 zajęty, 2 zwolniony), świat, x, z, numer kolumny
const CB = 4 + SECS * 3 // kolumna: maska wątków, minY, wysokość, sekcji | na sekcję: kratka+1 albo 0, wartość, niepuste
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h | 0 }

const LOG_BYTES = (1 + 1024 * 8) * 4 // dziennik ostatnich zmian bloków (teren.js: change/before)
/** Nowa pamięć dzielona (tworzy ją główny wątek i daje wątkom w workerData). */
function create ({ cols = 4096, slots = 20480 } = {}) {
  const buckets = cols * 2
  const bytes = [HDR * 4, buckets * ENT * 4, cols * CB * 4, (cols + slots) * 4, cols * SECS * 64 * 2, slots * (PAL + 1) * 4, slots * 8192]
  const sab = new SharedArrayBuffer(bytes.reduce((a, b) => a + Math.ceil(b / 8) * 8, 0))
  const g = { log: new SharedArrayBuffer(LOG_BYTES), sab, cols, slots, buckets, bytes }
  const v = views(g)
  for (let i = 0; i < cols; i++) v.free[i] = cols - 1 - i
  for (let i = 0; i < slots; i++) v.free[cols + i] = slots - 1 - i
  v.h[2] = cols; v.h[3] = slots
  return g
}
function views (g) {
  let o = 0; const at = g.bytes.map(b => { const x = o; o += Math.ceil(b / 8) * 8; return x }); const s = g.sab
  return {
    h: new Int32Array(s, at[0], HDR), dir: new Int32Array(s, at[1], g.buckets * ENT), col: new Int32Array(s, at[2], g.cols * CB),
    free: new Int32Array(s, at[3], g.cols + g.slots), bio: new Uint16Array(s, at[4], g.cols * SECS * 64),
    pal: new Int32Array(s, at[5], g.slots * (PAL + 1)), data: new Uint16Array(s, at[6], g.slots * 4096)
  }
}

/** Kratka 16×16×16 w pamięci dzielonej, z tym samym wyglądem co pojemnik z prismarine-chunk (get/set/palette). */
class SharedSection {
  constructor (v, slot) { this.a = v.data.subarray(slot * 4096, slot * 4096 + 4096); this.p = v.pal.subarray(slot * (PAL + 1), (slot + 1) * (PAL + 1)); this._n = -1; this._pal = null }
  get (i) { return this.a[i] }
  set (i, value) {
    if (this.a[i] === value) return this
    if (!this._has(value)) this._note(value)
    this.a[i] = value
    return this
  }
  _has (value) { const n = this.p[0]; if (n > PAL) return true; for (let i = 1; i <= n; i++) if (this.p[i] === value) return true; return false }
  _note (value) { const i = Atomics.add(this.p, 0, 1) + 1; if (i <= PAL) this.p[i] = value; else Atomics.store(this.p, 0, PAL + 1) }
  // rodzaje bloków w sekcji (undefined = za dużo rodzajów, trzeba sprawdzić bloki)
  get palette () {
    const n = this.p[0]; if (n > PAL) return undefined
    if (n !== this._n) { this._pal = Array.from(this.p.subarray(1, n + 1)); this._n = n }
    return this._pal
  }
}
class SharedBiome {
  constructor (a) { this.a = a }
  get (i) { return this.a[i] }
  set (i, v) { this.a[i] = v; return this }
}

/** Dostęp jednego wątku do wspólnej pamięci (nr 0–30). */
function open (g, thread) {
  const v = views(g); const BIT = 1 << thread; const { h, dir, col, free, bio, pal, data } = v
  const S = { thread, log: g.log ? new Int32Array(g.log) : null }
  function lock () {
    const t0 = Date.now()
    while (Atomics.compareExchange(h, 0, 0, thread + 1) !== 0) {
      const since = Atomics.load(h, 1); const now = Date.now()
      // wątek zginął z zamkiem w ręku – po sekundzie przejmujemy
      if (since && ((now & 0x7fffffff) - since) > STALE_LOCK_MS) { const who = Atomics.load(h, 0); if (who && Atomics.compareExchange(h, 0, who, thread + 1) === who) break }
      if (now - t0 > OPEN_LOCK_MS) return false
    }
    Atomics.store(h, 1, Date.now() & 0x7fffffff)
    return true
  }
  const unlock = () => { Atomics.store(h, 1, 0); Atomics.store(h, 0, 0) }
  const under = (fn, def) => { if (!lock()) return def; try { return fn() } finally { unlock() } }
  // miejsce wpisu (świat, x, z) w spisie; make = pierwsze wolne, gdy go nie ma
  function find (w, x, z, make) {
    let i = ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ w) >>> 0) % g.buckets; let hole = -1
    for (let n = 0; n < g.buckets; n++, i = (i + 1) % g.buckets) {
      const e = i * ENT; const s = dir[e]
      if (s === 1 && dir[e + 1] === w && dir[e + 2] === x && dir[e + 3] === z) return e
      if (s === 2 && hole < 0) hole = e
      if (s === 0) return make ? (hole >= 0 ? hole : e) : -1
    }
    return make ? hole : -1
  }
  function release (e) {
    const c = dir[e + 4]; const o = c * CB
    for (let s = 0; s < col[o + 3]; s++) { const k = col[o + 4 + s * 3]; if (k) free[g.cols + h[3]++] = k - 1 }
    free[h[2]++] = c
    // wpis przed pustym też jest pusty (inaczej spis z czasem byłby pełen „zwolnionych”)
    const next = ((e / ENT + 1) % g.buckets) * ENT
    dir[e] = dir[next] === 0 ? 0 : 2
    if (dir[e] === 0) for (let p = (e / ENT - 1 + g.buckets) % g.buckets; dir[p * ENT] === 2; p = (p - 1 + g.buckets) % g.buckets) dir[p * ENT] = 0
  }
  /** Gotowa kolumna z innego wątku (nowy obiekt nad wspólną pamięcią) albo null. */
  S.take = (world, x, z, Chunk) => {
    const w = hash(world)
    const o = under(() => {
      const e = find(w, x, z, false); if (e < 0) return -1
      const c = dir[e + 4] * CB
      if (!(col[c] & ~BIT)) return -1 // trzyma ją najwyżej ten wątek – nie ma skąd wziąć świeżej
      col[c] |= BIT; h[5]++
      return c
    }, -1)
    return o < 0 ? null : build(o, Chunk)
  }
  function build (o, Chunk) {
    const n = col[o + 3]; const c = o / CB; const probe = new Chunk({ minY: col[o + 1], worldHeight: 16 })
    const { noSizePrefix, hasFluidCount } = probe.sections[0]; const Section = Chunk.section; const Biome = probe.biomes[0].constructor
    const sections = []; const biomes = []
    for (let s = 0; s < n; s++) {
      const slot = col[o + 4 + s * 3]
      const sec = slot ? new Section({ noSizePrefix, hasFluidCount, data: new SharedSection(v, slot - 1), solidBlockCount: col[o + 6 + s * 3], fluidCount: 0 })
        : new Section({ noSizePrefix, hasFluidCount, singleValue: col[o + 5 + s * 3], solidBlockCount: col[o + 6 + s * 3], fluidCount: 0, maxBitsPerBlock: probe.maxBitsPerBlock })
      if (slot) live(sec)
      sections.push(sec)
      const b = (c * SECS + s) * 64
      biomes.push(new Biome({ noSizePrefix, data: new SharedBiome(bio.subarray(b, b + 64)) }))
    }
    return new Chunk({ minY: col[o + 1], worldHeight: col[o + 2], sections, biomes })
  }
  // spis rodzajów w sekcji zawsze aktualny (biblioteka zapamiętuje go raz, a dopisać może inny wątek)
  const live = (sec) => Object.defineProperty(sec, 'palette', { get () { return this.data.palette }, set () {}, configurable: true })
  /** Ten wątek rozpakował chunk – przenieś go do wspólnej pamięci (obiekt zostaje ten sam, zmienia się tylko miejsce danych). */
  S.put = (world, x, z, column) => {
    const secs = column.sections; const bs = column.biomes
    if (!Array.isArray(secs) || !secs.length || secs.length > SECS || !secs[0].data || !Array.isArray(bs) || !bs[0] || !bs[0].data) return false // stare wersje gry (< 1.18) mają inny układ
    const w = hash(world); const need = secs.filter(s => s.data.palette || s.data.value === undefined).length
    const got = under(() => {
      const e = find(w, x, z, true); if (e < 0) return null
      if (dir[e] === 1) {
        const o = dir[e + 4] * CB
        if (col[o] & ~BIT) return null // ma ją już inny wątek – zostajemy przy swojej kopii (następnym razem weźmiemy wspólną)
        release(e); return claim(find(w, x, z, true), w, x, z, need)
      }
      return claim(e, w, x, z, need)
    }, null)
    if (!got) return false
    const { c, slots } = got; const o = c * CB; let k = 0
    for (let s = 0; s < secs.length; s++) {
      const d = secs[s].data; const one = !d.palette && d.value !== undefined
      if (!one) {
        const slot = slots[k++]; const a = data.subarray(slot * 4096, slot * 4096 + 4096); const p = pal.subarray(slot * (PAL + 1), (slot + 1) * (PAL + 1))
        const src = d.palette
        if (src) { const raw = d.data; for (let i = 0; i < 4096; i++) a[i] = src[raw.get(i)] } else for (let i = 0; i < 4096; i++) a[i] = d.get(i)
        if (src && src.length <= PAL) { for (let i = 0; i < src.length; i++) p[i + 1] = src[i]; p[0] = src.length } else p[0] = PAL + 1
        col[o + 4 + s * 3] = slot + 1
        secs[s].data = new SharedSection(v, slot); live(secs[s])
      } else { col[o + 4 + s * 3] = 0; col[o + 5 + s * 3] = d.value }
      col[o + 6 + s * 3] = secs[s].solidBlockCount
      const b = (c * SECS + s) * 64; for (let i = 0; i < 64; i++) bio[b + i] = bs[s].data.get(i)
    }
    col[o + 1] = column.minY; col[o + 2] = column.worldHeight; col[o + 3] = secs.length
    // dopiero teraz widoczna dla innych; ktoś mógł w tym czasie dodać tę samą – wtedy nasza zostaje tylko nasza
    const shown = under(() => {
      const e = find(w, x, z, true)
      if (e < 0 || dir[e] === 1) return false
      dir[e + 1] = w; dir[e + 2] = x; dir[e + 3] = z; dir[e + 4] = c; col[o] = BIT; dir[e] = 1; h[6]++
      return true
    }, false)
    if (!shown) S.lost = (S.lost || 0) + 1 // kratki zostają przy tym obiekcie (rzadkie: dwa wątki dodały ten sam chunk w tej samej chwili)
    return shown
  }
  // wolna kolumna i kratki (pod zamkiem); null = brak miejsca
  function claim (e, w, x, z, need) {
    if (e < 0 || h[2] < 1 || h[3] < need) { h[7]++; return null }
    const c = free[--h[2]]; const slots = []; for (let i = 0; i < need; i++) slots.push(free[g.cols + --h[3]])
    h[4] = Math.max(h[4], g.slots - h[3])
    return { c, slots }
  }
  /** Żaden bot tego wątku nie trzyma już kolumny. */
  S.drop = (world, x, z) => { const w = hash(world); under(() => { const e = find(w, x, z, false); if (e < 0) return; const o = dir[e + 4] * CB; col[o] &= ~BIT; if (!col[o]) release(e) }) }
  /** Wątek skończył pracę (albo padł) – puść wszystko, co trzymał. */
  S.dropThread = (t) => under(() => { const bit = ~(1 << t); for (let e = 0; e < dir.length; e += ENT) if (dir[e] === 1) { const o = dir[e + 4] * CB; if (col[o] & ~bit) { col[o] &= bit; if (!col[o]) release(e) } } })
  S.stats = () => ({ kolumn: g.cols - h[2], kratek: g.slots - h[3], najwiecej: h[4], MB: Math.round(h[4] * 8192 / 1048576), wziete: h[5], dodane: h[6], brak: h[7] })
  return S
}

module.exports = { create, open }
