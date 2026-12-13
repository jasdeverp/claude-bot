// BUDOWA DOMU (zadanie `build`) — z JEDNEGO gatunku drewna (słupy, ściany, podłoga, dach, drzwi), fundament z bruku
// (jak brak — deski tego samego gatunku), okna ze szkła (jak brak — zostają otwory). Stoi na prostych czynnościach:
// projekt → miejsce → materiały (sam zbiera drewno) → teren → blok po bloku → sprawdzenie → wpis w pamięci (budowla).
// Wznawialne: miejsce, gatunek i postęp w job.cp. „Popraw dom” = to samo zadanie na tej samej budowli (tylko braki).
'use strict'
const U = require('./util')
const { Vec3 } = U

function houseBlueprint (W, D, v2) {
  const blocks = []
  const add = (x, y, z, m, extra) => blocks.push(Object.assign({ p: [x, y, z], m }, extra || {}))
  const isCorner = (x, z) => (x === 0 || x === W - 1) && (z === 0 || z === D - 1)
  const isEdge = (x, z) => x === 0 || x === W - 1 || z === 0 || z === D - 1
  const doorX = Math.floor(W / 2)
  const windows = new Set([`0,${Math.floor(D / 2)}`, `${W - 1},${Math.floor(D / 2)}`, `${Math.floor(W / 2)},${D - 1}`])
  if (W >= 7) { windows.add('1,0'); windows.add(`${W - 2},0`) }
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 0, z, isCorner(x, z) ? 'LOG' : isEdge(x, z) ? 'FOUND' : 'PLANKS')
  for (let y = 1; y <= 3; y++) {
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) {
      if (!isEdge(x, z)) continue
      if (x === doorX && z === 0 && y <= 2) continue
      if (y === 2 && windows.has(`${x},${z}`)) { add(x, y, z, 'GLASS'); continue }
      add(x, y, z, isCorner(x, z) ? 'LOG' : 'PLANKS')
    }
  }
  // dach schodkowy z okapem
  const layers = []
  for (let inset = -1, layer = 4; layer <= 6; inset++, layer++) {
    const x1 = inset, x2 = W - 1 - inset, z1 = inset, z2 = D - 1 - inset
    if (x2 - x1 < 2 || z2 - z1 < 2) break
    layers.push({ layer, x1, x2, z1, z2 })
  }
  layers.forEach((L, idx) => {
    const full = idx === 0 || idx === layers.length - 1
    for (let x = L.x1; x <= L.x2; x++) for (let z = L.z1; z <= L.z2; z++) {
      // pierścień na 2 bloki: następna (węższa) warstwa ma pod sobą oparcie — inaczej dach „wisi” i się nie stawia
      const edge = x <= L.x1 + 1 || x >= L.x2 - 1 || z <= L.z1 + 1 || z >= L.z2 - 1
      if (!full && !edge) continue
      const onWall = L.layer === 4 && (x === 0 || x === W - 1 || z === 0 || z === D - 1) && x >= 0 && x <= W - 1 && z >= 0 && z <= D - 1
      add(x, L.layer, z, onWall && W >= 7 ? 'LOG' : 'PLANKS', { roof: true })
    }
  })
  const furniture = [{ p: [1, 1, D - 2], m: 'TABLE' }, { p: [W - 2, 1, D - 2], m: 'CHEST' }, { p: [1, 1, 1], m: 'TORCH' }, { p: [W - 2, 1, 1], m: 'TORCH' }]
  if (v2) { // nowe budowanie: piec w dużym domu i pochodnie dookoła (na zewnątrz nie spawnują się potwory)
    if (W >= 7) furniture.push({ p: [W - 2, 1, D - 3], m: 'FURNACE' })
    for (const p of [[doorX - 1, 1, -1], [doorX + 1, 1, -1], [-1, 1, -1], [W, 1, -1], [-1, 1, D], [W, 1, D]]) furniture.push({ p, m: 'TORCH', outside: true })
  }
  const top = Math.max(...blocks.map(b => b.p[1]))
  return { W, D, blocks, furniture, door: [doorX, 1, 0], top, name: `dom ${W}x${D}` }
}
// ---------- STYLE (nowe budowanie): najpierw styl, potem projekt – za każdym razem trochę inny dom ----------
// Materiały: jeden gatunek drewna (kłody, deski) + bruk + szkło – tak jak zasada „dom z jednego drewna”.
// Dachy schodkowe zawsze opierają się na warstwie niżej (każda warstwa węższa o 1) – równy sufit i nic nie wisi.
const STYLES = {
  klasyczny: { name: 'klasyczny', roof: 'hip', wall: () => 'PLANKS', win: 'single' },
  chata: { name: 'chata z bali', roof: 'gable', wall: () => 'LOG', win: 'single' },
  dworek: { name: 'kamienny dworek', roof: 'hip', wall: (y) => y === 1 ? 'FOUND' : 'PLANKS', win: 'double' },
  nowoczesny: { name: 'nowoczesny', roof: 'flat', wall: (y) => y === 3 ? 'PLANKS' : 'FOUND', win: 'strip' }
}
const STYLE_PL = { klasyczny: 'klasyczny', chata: 'chata', bale: 'chata', drewniany: 'chata', kamienny: 'dworek', dworek: 'dworek', nowoczesny: 'nowoczesny', modern: 'nowoczesny' }
function styledBlueprint (W, D, styleId) {
  const st = STYLES[styleId] || STYLES.klasyczny
  const blocks = []; const seen = new Set()
  const add = (x, y, z, m, extra) => { const k = x + ',' + y + ',' + z; if (seen.has(k)) return; seen.add(k); blocks.push(Object.assign({ p: [x, y, z], m }, extra || {})) }
  const isCorner = (x, z) => (x === 0 || x === W - 1) && (z === 0 || z === D - 1)
  const isEdge = (x, z) => x === 0 || x === W - 1 || z === 0 || z === D - 1
  const doorX = Math.floor(W / 2)
  // SYMETRIA: wymiary są nieparzyste (prawdziwy środek), drzwi na środku dłuższej ściany, okna lustrzanie
  // co 2 bloki od środka (nie przy narożnikach) – tak samo z przodu i z tyłu, po bokach względem środka ściany.
  const cz = (D - 1) / 2
  const sym = (d, half) => d >= 2 && d % 2 === 0 && d <= half - 1 // odległość od środka ściany
  const win = (x, z, y) => {
    if (isCorner(x, z) || (x === doorX && z === 0)) return false
    if (st.win === 'strip') return y === 2 && ((z === 0 || z === D - 1) ? x % 2 === 1 : z % 2 === 1)
    const front = z === 0 || z === D - 1
    const d = front ? Math.abs(x - doorX) : Math.abs(z - cz)
    const half = front ? (W - 1) / 2 : cz
    const ok = front ? (sym(d, half) || (z === D - 1 && d === 0)) : (d === 0 || (st.win === 'double' && sym(d, half)))
    return ok && (y === 2 || (st.win === 'double' && y === 3 && !front))
  }
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 0, z, isCorner(x, z) ? 'LOG' : isEdge(x, z) ? 'FOUND' : 'PLANKS')
  for (let y = 1; y <= 3; y++) for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) {
    if (!isEdge(x, z)) continue
    if (x === doorX && z === 0 && y <= 2) continue
    if (win(x, z, y)) { add(x, y, z, 'GLASS'); continue }
    add(x, y, z, isCorner(x, z) ? 'LOG' : st.wall(y))
  }
  if (st.roof === 'flat') { // płaski strop + attyka
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) add(x, 4, z, 'PLANKS', { roof: true })
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) if (isEdge(x, z)) add(x, 5, z, 'FOUND', { roof: true })
  } else if (st.roof === 'gable') { // dwuspadowy: warstwy węższe w osi z, szczyty zamknięte
    for (let k = 0; ; k++) {
      const z1 = -1 + k, z2 = D - k; if (z1 > z2) break
      for (let x = -1; x <= W; x++) for (let z = z1; z <= z2; z++) {
        const edge = z <= z1 + 1 || z >= z2 - 1 || x <= 0 || x >= W - 1
        if (k === 0 || edge || z2 - z1 <= 2) add(x, 4 + k, z, (x === -1 || x === W) && k > 0 ? 'PLANKS' : 'PLANKS', { roof: true })
      }
    }
  } else { // czterospadowy schodkowy (jak klasyczny), każda warstwa na pełnej warstwie niżej
    for (let k = 0; ; k++) {
      const x1 = -1 + k, x2 = W - k, z1 = -1 + k, z2 = D - k
      if (x2 - x1 < 0 || z2 - z1 < 0) break
      for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) {
        const edge = x <= x1 + 1 || x >= x2 - 1 || z <= z1 + 1 || z >= z2 - 1
        if (k === 0 || edge) add(x, 4 + k, z, k === 0 && (x === -1 || x === W || z === -1 || z === D) ? 'PLANKS' : 'PLANKS', { roof: true })
      }
    }
  }
  const furniture = [{ p: [1, 1, D - 2], m: 'TABLE' }, { p: [W - 2, 1, D - 2], m: 'CHEST' }, { p: [1, 1, 1], m: 'TORCH' }, { p: [W - 2, 1, 1], m: 'TORCH' }]
  if (W >= 7) furniture.push({ p: [W - 2, 1, D - 3], m: 'FURNACE' })
  for (const p of [[doorX - 1, 1, -1], [doorX + 1, 1, -1], [-1, 1, -1], [W, 1, -1], [-1, 1, D], [W, 1, D]]) furniture.push({ p, m: 'TORCH', outside: true })
  const top = Math.max(...blocks.map(b => b.p[1]))
  return { W, D, blocks, furniture, door: [doorX, 1, 0], top, name: `${st.name} ${W}x${D}`, style: styleId }
}
// rozmiary: lekko różne za każdym razem (styl i wymiary losowane, ale nie taki sam jak poprzedni dom)
// prostokąty o nieparzystych bokach (środek dla drzwi i symetrycznych okien), dłuższy bok = front z drzwiami
const SIZES = { dom: [[7, 5], [7, 5], [9, 5]], duzy: [[9, 7], [9, 7], [11, 7]], wielki: [[11, 7], [11, 9], [13, 9]] }
const PLANS = { dom: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [5, 5]), st) : houseBlueprint(5, 5, v2), duzy: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [7, 7]), st) : houseBlueprint(7, 7, v2), wielki: (v2, st, sz) => v2 ? styledBlueprint(...(sz || [9, 7]), st) : houseBlueprint(9, 7, v2) }
const PLAN_PL = { dom: 'mały dom', duzy: 'duży dom', wielki: 'wielki dom' }

const woodOf = (n) => n.replace(/^stripped_/, '').replace(/_(log|stem|wood|hyphae|planks)$/, '')
const logName = (w) => /^(crimson|warped)$/.test(w) ? w + '_stem' : w + '_log'

/** Budowa komendami: czyszczenie obrysu, fundament, bloki ciągami /fill, drzwi i wyposażenie /setblock. */
async function cmdBuild (ctx, job, sig, O, plan, W) {
  const { bot, chat } = ctx
  const P = (v) => `${v.x} ${v.y} ${v.z}`
  const mat = (m) => m === 'LOG' ? logName(W) : m === 'PLANKS' ? W + '_planks' : m === 'FOUND' ? 'cobblestone' : m === 'GLASS' ? 'glass' : null
  const at = (p) => O.offset(p[0], p[1], p[2])
  // próba uprawnień: „nie” pamiętane 10 min; próbny blok musi być INNY niż jest (inaczej „udało się” bez komendy),
  // a odpowiedź serwera czekamy do 3 s (wcześniej 0,9 s – stąd raz komendami, raz ręcznie)
  if (ctx._cmdPerm === false && Date.now() - (ctx._cmdPermT || 0) < 600000) return { ok: false, noPerm: true }
  {
    const probe = plan.blocks.find(b => { const x = bot.blockAt(at(b.p)); return x && x.name !== mat(b.m) })
    if (probe) {
      await chat.cmd(`setblock ${P(at(probe.p))} ${mat(probe.m)}`)
      const t = Date.now(); let fb = null
      while (Date.now() - t < 3000) { U.check(sig); fb = bot.blockAt(at(probe.p)); if (fb && fb.name === mat(probe.m)) break; await U.sleep(150) }
      ctx._cmdPerm = !!(fb && fb.name === mat(probe.m)); ctx._cmdPermT = Date.now()
      if (!ctx._cmdPerm) return { ok: false, noPerm: true }
    }
  }
  ctx.brain.step('buduję komendami')
  await chat.cmd(`fill ${P(O.offset(-1, 1, -1))} ${P(O.offset(plan.W, plan.top + 1, plan.D))} air`) // obrys wolny
  if (U.flag('build2')) await chat.cmd(`fill ${P(O.offset(0, -4, 0))} ${P(O.offset(plan.W - 1, -1, plan.D - 1))} dirt replace air`) // fundament do gruntu
  // ciągi wzdłuż x tego samego bloku → jedna komenda /fill
  const rows = {}
  for (const b of plan.blocks) { const k = b.p[1] + ',' + b.p[2] + ',' + mat(b.m); (rows[k] = rows[k] || []).push(b.p[0]) }
  for (const [k, xs] of Object.entries(rows).sort((a, b) => Number(a[0].split(',')[0]) - Number(b[0].split(',')[0]))) {
    U.check(sig)
    const [y, z, m] = k.split(','); xs.sort((a, b) => a - b)
    let s = xs[0]
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === xs[i - 1] + 1) continue
      const a = O.offset(s, Number(y), Number(z)); const e = O.offset(xs[i - 1], Number(y), Number(z))
      await chat.cmd(s === xs[i - 1] ? `setblock ${P(a)} ${m}` : `fill ${P(a)} ${P(e)} ${m}`)
      s = xs[i]
    }
  }
  const d = plan.door
  await chat.cmd(`setblock ${P(at(d))} ${W}_door[facing=south,half=lower]`)
  await chat.cmd(`setblock ${P(at([d[0], d[1] + 1, d[2]]))} ${W}_door[facing=south,half=upper]`)
  for (const f of plan.furniture) {
    const it = f.m === 'TABLE' ? 'crafting_table' : f.m === 'CHEST' ? 'chest[facing=north]' : f.m === 'FURNACE' ? 'furnace[facing=north]' : 'torch'
    if (f.outside) { const g = bot.blockAt(O.offset(f.p[0], 0, f.p[2])); if (!g || g.boundingBox !== 'block') continue }
    await chat.cmd(`setblock ${P(at(f.p))} ${it}`)
  }
  await U.wait(sig, 1500) // serwer stawia, klient dostaje zmiany
  return { ok: true }
}

function createBuildJob () {
  const J = {}
  J.build = {
    label: (a) => (a.fix ? 'poprawiam ' : 'buduję ') + (PLAN_PL[a.plan] || 'dom') + (a.wood ? ' (' + a.wood + ')' : ''),
    run: async (ctx, job, sig) => {
      const { bot, act, world, brain } = ctx
      const a = job.args; const cp = job.cp
      const v2 = U.flag('build2')
      // nowe budowanie: najpierw styl i wymiary (z polecenia albo inny niż ostatnio) – zapamiętane w postępie zadania
      if (v2 && !cp.style) {
        const hist = ctx.store.get('style', () => ({ last: [] }))
        const keys = Object.keys(STYLES)
        cp.style = (a.style && STYLE_PL[a.style]) || keys.filter(k => !hist.last.includes(k))[Math.floor(Math.random() * Math.max(1, keys.filter(k => !hist.last.includes(k)).length))] || 'klasyczny'
        const opts = SIZES[a.plan] || SIZES.dom; cp.size = opts[Math.floor(Math.random() * opts.length)]
        hist.last = [cp.style].concat(hist.last).slice(0, 2); ctx.store.mark('style')
      }
      const plan = (PLANS[a.plan] || PLANS.dom)(v2, cp.style, cp.size)
      // --- budowla do poprawy: ta sama działka i gatunek ---
      if (a.id && !cp.origin) {
        const b = world.building(a.id); if (!b || !b.origin) return { ok: false, why: 'nie pamiętam tej budowy' }
        cp.origin = b.origin; cp.wood = b.wood; cp.bid = b.id
      }
      // --- gatunek: z polecenia, albo ten, którego mam / widzę najwięcej (bez akacji, brzoza na końcu) ---
      if (!cp.wood) cp.wood = a.wood || chooseWood(ctx)
      const W = cp.wood
      // --- miejsce ---
      if (!cp.origin) {
        const near = a.near ? U.v(a.near) : (ctx.ownerPos() ? ctx.ownerPos().pos : bot.entity.position)
        const o = findSite(ctx, plan, near); if (!o) return { ok: false, why: 'nie znalazłem płaskiego, wolnego miejsca w pobliżu (spróbuj stanąć gdzie indziej)' }
        cp.origin = U.arr(o)
        const b = world.addBuilding({ name: (PLAN_PL[a.plan] || 'dom') + ' z ' + W, owner: U.owner(), made: 'Claude', plan: a.plan || 'dom', wood: W, origin: cp.origin,
          min: [cp.origin[0] - 1, cp.origin[1], cp.origin[2] - 1], max: [cp.origin[0] + plan.W, cp.origin[1] + plan.top, cp.origin[2] + plan.D], doors: [], status: 'w budowie' })
        cp.bid = b.id
        if (job.by !== 'sonnet') ctx.chat.say(`Buduję ${PLAN_PL[a.plan] || 'dom'} z drewna ${W} na ${cp.origin.join(' ')}.`, { to: job.for })
      }
      const O = U.v(cp.origin)
      const B = world.building(cp.bid)
      // dig: przeszkody po drodze (liście, krzaki, ziemia, drzewa obok budowy) może usuwać – budowli nigdy
      job.grants = Object.assign({}, job.grants, { area: [[O.x - 1, O.y, O.z - 1], [O.x + plan.W, O.y + plan.top + 1, O.z + plan.D]], build: true, dig: true })
      // rusztowanie tylko z zewnątrz: obrys domu z okapem jest dla pathfindera strefą „nie stawiaj” (zdejmowaną po budowie)
      ctx.move.noPlaceZone = { min: [O.x - 1, O.y, O.z - 1], max: [O.x + plan.W, O.y + plan.top + 1, O.z + plan.D] }
      if (act.creative && act.creative() && !U.flag('commands') && !ctx._cmdHint) { ctx._cmdHint = true; ctx.chat.say('Jestem w kreatywnym – mogę budować komendami (/fill) w kilka sekund. Włącz w aplikacji: Alfa → „Tryb kreatywny i komendy”. Na razie latam i stawiam ręcznie.', { to: job.for }) }
      // --- eksperyment „komendy”: z uprawnieniami OP buduje /fill i /setblock w kilka sekund, potem sprawdza każdy blok ---
      if (U.flag('commands') && U.ownerOrder(job) && !cp.cmdTried) { // komendy tylko w zadaniach od właściciela
        cp.cmdTried = true
        const r = await cmdBuild(ctx, job, sig, O, plan, W)
        if (r.noPerm) { if (!ctx._cmdPermSaid) ctx.chat.say('Nie mam uprawnień do komend (OP) – buduję normalnie.', { to: job.for }); ctx._cmdPermSaid = true }
        else { cp.cleared = true; cp.filled = true; cp.table = cp.chest = true; cp.found = 'cobblestone'; brain.step('sprawdzam każdy blok po komendach') }
      }
      const want = (m) => m === 'LOG' ? logName(W) : m === 'PLANKS' ? W + '_planks' : m === 'FOUND' ? (act.count('cobblestone') >= 4 || cp.found === 'cobblestone' ? 'cobblestone' : W + '_planks') : m === 'GLASS' ? 'glass' : null
      const isDone = (b, item) => { const x = bot.blockAt(U.v(b)); return x && (x.name === item || (item === 'glass' && /glass/.test(x.name))) }
      const todo = () => plan.blocks.filter(b => { const it = want(b.m); if (b.m === 'GLASS' && !act.count('glass')) return false; return !isDone(O.offset(...b.p), it) })

      // --- materiały (liczone tylko na BRAKI) ---
      for (let round = 0; round < 3; round++) {
        U.check(sig)
        const left = todo()
        if (!left.length) break
        const need = { LOG: 0, PLANKS: 0, FOUND: 0 }
        for (const b of left) if (need[b.m] != null) need[b.m]++
        if (!cp.found) cp.found = act.count('cobblestone') >= need.FOUND ? 'cobblestone' : 'planks'
        let planks = need.PLANKS + (cp.found === 'planks' ? need.FOUND : 0)
        if (!act.count(/_door$/) && !doorPlaced(ctx, O, plan)) planks += 6
        if (!act.count('crafting_table') && !cp.table) planks += 4
        if (!act.count('chest') && !cp.chest) planks += 8
        planks += 2 // patyki na pochodnie
        const logsNeed = need.LOG + Math.max(0, Math.ceil((planks - act.count(W + '_planks')) / 4))
        const logsHave = act.count(logName(W))
        if (logsHave < logsNeed) {
          brain.step(`brakuje ${logsNeed - logsHave} kłód ${W} — zbieram`)
          const sub = cp.sub || (cp.sub = { kind: 'collect', args: { count: logsNeed - logsHave + 2, species: W }, cp: {}, grants: {}, label: 'drewno na dom' })
          const r = await ctx.JOBS.collect.run(ctx, sub, sig)
          cp.sub = null
          if (!r.ok) return { ok: false, why: 'za mało drewna ' + W + ': ' + r.why, keepBuilding: true }
          continue
        }
        // deski i rzeczy do wyposażenia
        const pl = planks - act.count(W + '_planks')
        if (pl > 0) { const r = await act.craft(sig, { item: W + '_planks', count: pl }, job); if (!r.ok && act.count(W + '_planks') < planks - 12) return { ok: false, why: 'nie zrobiłem desek: ' + r.why } }
        break
      }
      if (!act.count(/_door$/) && !doorPlaced(ctx, O, plan)) await act.craft(sig, { item: W + '_door', count: 1 }, job)
      if (!act.count('crafting_table') && !cp.table) await act.craft(sig, { item: 'crafting_table', count: 1 }, job)
      if (!act.count('chest') && !cp.chest) await act.craft(sig, { item: 'chest', count: 1 }, job)
      const torchesNeed = plan.furniture.filter(f => f.m === 'TORCH').length
      if (act.count('torch') < torchesNeed && (act.count('coal') || act.count('charcoal'))) { if (!act.count('stick')) await act.craft(sig, { item: 'stick', count: 4 }, job); await act.craft(sig, { item: 'torch', count: Math.ceil((torchesNeed - act.count('torch')) / 4) * 4 }, job) }
      if (v2 && plan.furniture.some(f => f.m === 'FURNACE') && !act.count('furnace') && act.count(/^(cobblestone|cobbled_deepslate|blackstone)$/) >= 8) await act.craft(sig, { item: 'furnace', count: 1 }, job)

      // --- drzewa w obrysie i tuż przy nim: CAŁE (nie tylko gałęzie/liście w obrysie – inaczej zostaje pół drzewa przy ścianie) ---
      if (!cp.trees && U.flag('tidy') && !(ctx.creative && ctx.creative())) { // kreatywny: drzew obok nie ścina
        cp.removedTrees = cp.removedTrees || []
        const { chopTree } = require('./jobs')
        for (let guard = 0; guard < 12; guard++) {
          U.check(sig)
          let log = null
          for (let y = O.y; y <= O.y + plan.top + 6 && !log; y++) for (let x = O.x - 2; x <= O.x + plan.W + 1 && !log; x++) for (let z = O.z - 2; z <= O.z + plan.D + 1 && !log; z++) {
            const b = bot.blockAt(new Vec3(x, y, z)); if (b && /_log$|_stem$/.test(b.name) && !world.isProtected(b.position, b.name) && !world.isManMade(b.name)) log = b
          }
          if (!log) break
          const species = log.name.replace(/_(log|stem)$/, '')
          // pień: najniższa kłoda tego gatunku połączona z tą (gałąź w obrysie może należeć do drzewa obok)
          let base = log.position; const seen = new Set([U.key(base)]); const q = [base]
          while (q.length && seen.size < 120) { const p = q.shift(); if (p.y < base.y) base = p; for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1]]) { const n = p.offset(dx, dy, dz); const k = U.key(n); if (seen.has(k)) continue; seen.add(k); const nb = bot.blockAt(n); if (nb && nb.name === log.name) q.push(n) } }
          brain.step('ścinam całe drzewo przy budowie (' + U.fmt(base) + ')')
          await chopTree(ctx, job, sig, { base, species })
          cp.removedTrees.push({ pos: U.arr(base), species })
          const still = bot.blockAt(log.position); if (still && still.name === log.name) break // nie dał rady – nie kręć się
        }
        cp.trees = true
      }

      // --- teren: usuń to, co przeszkadza w obrysie (trawa, kwiaty, ziemia ponad poziomem) ---
      if (!cp.cleared) {
        brain.step('przygotowuję teren')
        const rm = []
        for (let y = O.y + plan.top + 1; y >= O.y; y--) for (let x = O.x - 1; x <= O.x + plan.W; x++) for (let z = O.z - 1; z <= O.z + plan.D; z++) {
          U.check(sig)
          const p = new Vec3(x, y, z); const b = bot.blockAt(p)
          if (!b || /^(air|cave_air|water)$/.test(b.name)) continue
          const inPlan = plan.blocks.find(q => q.p[0] === x - O.x && q.p[1] === y - O.y && q.p[2] === z - O.z)
          if (inPlan && isDone(p, want(inPlan.m))) continue
          if (y === O.y && !inPlan) continue // poziom fundamentu poza obrysem zostaje
          // nigdy nie ruszaj wyposażenia, drzwi, łóżek, skrzyń (zawartość!) ani rzeczy postawionych przez Piotrka
          if (/_door$|_bed$|chest|barrel|furnace|smoker|crafting_table|torch|lantern|shulker|anvil|enchanting|brewing|_sign$|_banner$|flower_pot|ladder/.test(b.name)) continue
          if (!inPlan && world.isManMade(b.name)) continue // coś dobudowanego — nie moje, zostaje
          if (b.boundingBox !== 'block' && !act.REPLACEABLE_RE.test(b.name)) rm.push([p, false])
          else if (b.boundingBox === 'block') rm.push([p, true])
        }
        // najpierw ocena, ile tego jest (drewno/kamień/ziemia) → odpowiednie narzędzie, potem kopanie
        act.planWork(rm.map(([p]) => U.arr(p)), job)
        for (const [p, collect] of rm) { U.check(sig); await act.dig(sig, { pos: U.arr(p), collect }, job) }
        cp.cleared = true
      }

      // --- nowe budowanie: pustki pod podłogą wypełnij do gruntu (dom nie wisi nad dziurą, nic się pod nim nie spawnuje) ---
      if (v2 && !cp.filled) {
        brain.step('dopełniam fundament do gruntu')
        for (let x = 0; x < plan.W; x++) for (let z = 0; z < plan.D; z++) {
          for (let dy = 1; dy <= 4; dy++) {
            U.check(sig)
            const p = O.offset(x, -dy, z); const b = bot.blockAt(p)
            if (!b || b.boundingBox === 'block') break
            if (!act.count('SCAFFOLD')) break
            await act.place(sig, { pos: U.arr(p), item: 'SCAFFOLD', tag: 'fundament' }, job)
          }
        }
        cp.filled = true
      }

      // --- budowa: warstwami od dołu, kilka przejść (dach potrzebuje podparcia) ---
      const failed = {}
      // poprawianie: ile złych bloków trzeba zdjąć (np. drewno) → narzędzie do tego od razu
      act.planWork(todo().map(b => O.offset(...b.p)).filter(p => { const c = bot.blockAt(p); return c && c.boundingBox === 'block' }).map(U.arr), job)
      // kreatywny: wszystkie materiały z ekwipunku twórczego OD RAZU (inaczej np. szkło „pomijane, bo brak” = dziury w oknach)
      if (act.creative && act.creative()) {
        cp.found = 'cobblestone'
        for (const it of new Set(plan.blocks.map(b => want(b.m)).concat(['cobblestone', W + '_door', 'torch', 'chest', 'crafting_table']).filter(Boolean))) { U.check(sig); if (act.count(it) < 32) await act.creativeGive(it, 64) }
      }
      for (let pass = 0; pass < 3; pass++) {
        let left = todo()
        if (!left.length) break
        job.progress = `${plan.blocks.length - left.length}/${plan.blocks.length}`
        // KOLEJNOŚĆ: warstwa po warstwie od dołu, a w warstwie zawsze NAJBLIŻSZY blok – co sięga ręką z miejsca, stawia
        // od razu, zamiast biegać od lewej do prawej po 2 bloki (cała ściana za jednym przejściem)
        // warstwa po warstwie; po każdej warstwie sprawdzenie i dołożenie pominiętych, ZANIM pójdzie wyżej
        const order = []
        while (left.length) {
          const y = Math.min(...left.map(b => b.p[1])); const layer = left.filter(b => b.p[1] === y); left = left.filter(b => b.p[1] !== y)
          const all = layer.slice()
          const lastB = [...order].reverse().find(q => q.p); let at = lastB ? O.offset(...lastB.p) : bot.entity.position
          while (layer.length) {
            let bi = 0, bd = Infinity
            for (let i = 0; i < layer.length; i++) { const d = O.offset(...layer[i].p).distanceTo(at); if (d < bd) { bd = d; bi = i } }
            const b = layer.splice(bi, 1)[0]; order.push(b); at = O.offset(...b.p)
          }
          order.push({ check: all })
        }
        for (const b of order) {
          U.check(sig)
          if (b.check) { // koniec warstwy: czego brakuje? → dołóż od razu (bez zwalniania budowy)
            for (const m of b.check.filter(q => !isDone(O.offset(...q.p), want(q.m)) && act.count(want(q.m)))) { U.check(sig); await act.place(sig, { pos: U.arr(O.offset(...m.p)), item: want(m.m), tag: 'dom' }, job).catch(() => {}) }
            continue
          }
          const item = want(b.m)
          if (!act.count(item)) { failed['brak ' + item] = (failed['brak ' + item] || 0) + 1; continue }
          const p = O.offset(...b.p)
          const cur = bot.blockAt(p)
          if (cur && cur.boundingBox === 'block' && cur.name !== item) await act.dig(sig, { pos: U.arr(p), collect: true }, job)
          const r = await act.place(sig, { pos: U.arr(p), item, tag: 'dom' }, job)
          if (!r.ok) failed[r.why.split(' (')[0]] = (failed[r.why.split(' (')[0]] || 0) + 1
          job.progress = `${plan.blocks.length - todo().length}/${plan.blocks.length}`
          // ważne zadanie: co N bloków (domyślnie każdy) zapis postępu na dysk + w pamięci budowli (po restarcie/kicku wraca dokładnie tu)
          const every = Math.max(1, Math.min(20, Number(((ctx.settings && ctx.settings()) || {}).behavior?.checkpointEvery) || 1)) // ustawienia: co ile bloków
          if ((cp.placed = (cp.placed || 0) + 1) % every === 0) { brain.checkpoint && brain.checkpoint(); world.updateBuilding(cp.bid, { progress: job.progress, t: Date.now() }) }
        }
      }
      // --- drzwi i wyposażenie ---
      if (!doorPlaced(ctx, O, plan) && act.count(/_door$/)) {
        const dp = O.offset(...plan.door)
        const out = O.offset(plan.door[0], 1, -2)
        await ctx.move.goto(sig, out, 0).catch(() => {})
        await act.place(sig, { pos: U.arr(dp), item: act.findItem(/_door$/).name, tag: 'dom' }, job)
      }
      for (const f of plan.furniture) {
        U.check(sig)
        const it = f.m === 'TABLE' ? 'crafting_table' : f.m === 'CHEST' ? 'chest' : f.m === 'FURNACE' ? 'furnace' : 'torch'
        if (f.outside) { const g = bot.blockAt(O.offset(f.p[0], 0, f.p[2])); if (!g || g.boundingBox !== 'block') continue } // pochodnia na zewnątrz tylko na gruncie
        const p = O.offset(...f.p)
        const cur = bot.blockAt(p); if (cur && (cur.name === it || (it === 'torch' && /torch/.test(cur.name)))) { if (f.m === 'TABLE') cp.table = true; if (f.m === 'CHEST') cp.chest = true; continue }
        if (!act.count(it)) continue
        const r = await act.place(sig, { pos: U.arr(p), item: it, tag: 'dom' }, job)
        if (r.ok && f.m === 'TABLE') cp.table = true
        if (r.ok && f.m === 'CHEST') cp.chest = true
      }
      // --- nowe budowanie: za każde ścięte drzewo sadzonka kawałek od domu (wygląd), nie na drodze do drzwi ---
      if (v2 && (cp.removedTrees || []).length && !cp.replanted) {
        for (const t of cp.removedTrees) {
          U.check(sig)
          const sap = act.findItem(new RegExp('^' + t.species + '_sapling$')) || act.findItem(/_sapling$/); if (!sap) break
          let spot = null
          for (let r = 4; r <= 8 && !spot; r++) for (let k = 0; k < 12 && !spot; k++) {
            const x = Math.round(O.x + plan.W / 2 + Math.cos(k / 12 * Math.PI * 2 + r) * (plan.W / 2 + r)); const z = Math.round(O.z + plan.D / 2 + Math.sin(k / 12 * Math.PI * 2 + r) * (plan.D / 2 + r))
            if (z < O.z && Math.abs(x - (O.x + plan.door[0])) <= 2) continue // przed drzwiami zostaw przejście
            for (let y = O.y + 2; y >= O.y - 3; y--) { const g = bot.blockAt(new Vec3(x, y, z)); const up = bot.blockAt(new Vec3(x, y + 1, z)); const up2 = bot.blockAt(new Vec3(x, y + 2, z)); if (g && /^(grass_block|dirt|podzol|coarse_dirt|rooted_dirt)$/.test(g.name) && up && up.name === 'air' && up2 && up2.name === 'air') { spot = new Vec3(x, y + 1, z); break } }
          }
          if (spot) await act.place(sig, { pos: U.arr(spot), item: sap.name, tag: 'drzewo' }, job)
        }
        cp.replanted = true
      }
      // --- najpierw sprzątnij rusztowanie (tylko bloki robocze, NIGDY bloki planu domu), potem sprawdź na żywo ---
      const keep = plan.blocks.map(b => U.arr(O.offset(...b.p)).join(','))
      await ctx.JOBS.cleanup.run(ctx, Object.assign({}, job, { args: { since: job.t, keep, quiet: true }, cp: job.cp }), sig).catch(() => {})
      // --- sprawdzenie: liczę bloki na żywo, nie wierzę sobie na słowo (każda dziura w ścianie/podłodze/fundamencie) ---
      const left = plan.blocks.filter(b => !isDone(O.offset(...b.p), want(b.m)) && !(b.m === 'GLASS' && !act.count('glass') && !(act.creative && act.creative())))
      const holes = left.filter(b => { const x = bot.blockAt(O.offset(...b.p)); return !x || x.boundingBox !== 'block' })
      if (holes.length) U.log(`sprawdzenie domu: ${holes.length} dziur – np. ${holes.slice(0, 4).map(b => U.fmt(O.offset(...b.p))).join(', ')}`)
      const d = world.detectBuilding(O.offset(plan.door[0], 1, 0), { minBlocks: 10 })
      const patch = { status: left.length ? 'niedokończony' : 'gotowy', missing: left.length, doors: d ? d.doors : B.doors, t: Date.now() }
      world.updateBuilding(cp.bid, patch)
      if (left.length && v2 && !cp.selfFix) { // nowe budowanie: sam sprawdza i raz dokańcza (z dozbieraniem materiałów)
        cp.selfFix = true
        brain.step(`brakuje ${left.length} bloków – dokańczam sam`)
        return J.build.run(ctx, job, sig)
      }
      if (left.length) {
        const why = Object.entries(failed).map(([k, v]) => `${k} (${v})`).join(', ') || 'nie wszystko się postawiło'
        return { ok: false, why: `prawie gotowe — brakuje ${left.length} bloków (np. ${left.slice(0, 3).map(b => U.fmt(O.offset(...b.p))).join(', ')}): ${why}. Napisz „popraw dom”, dokończę`, missing: left.map(b => U.arr(O.offset(...b.p))) }
      }
      return { ok: true, say: `Dom gotowy (${plan.name}, ${W}${cp.style ? ', styl: ' + (STYLES[cp.style] || {}).name : ''}). Drzwi od północy.` }
    }
  }

  function doorPlaced (ctx, O, plan) { const b = ctx.bot.blockAt(O.offset(...plan.door)); return !!(b && /_door$/.test(b.name)) }

  function chooseWood (ctx) {
    const { bot, act, world } = ctx
    const score = {}
    for (const [n, c] of Object.entries(act.inventory())) if (/_log$|_stem$|_planks$/.test(n)) { const t = woodOf(n); score[t] = (score[t] || 0) + (/_planks$/.test(n) ? c : c * 4) }
    const share = world.treeShare()
    for (const [t, s] of Object.entries(share)) score[t] = (score[t] || 0) + s * 40
    let best = null; let bs = -1
    for (let [t, v] of Object.entries(score)) { if (t === 'acacia') continue; if (t === 'birch') v *= 0.35; if (v > bs) { bs = v; best = t } }
    return best || 'oak'
  }

  /** Płaskie, wolne miejsce (bez drzew, wody i budowli) w spirali wokół punktu. */
  function findSite (ctx, plan, near) {
    const { bot, world } = ctx
    // GRUNT = naturalny teren pod gołym niebem: nie kupa ziemi postawiona przez kogoś, nie podłoga ani dach
    // innego domu, nie rusztowanie. (Historia: bot postawił dom na kupie ziemi w środku innego domu.)
    const NATURAL_RE = /^(grass_block|dirt|coarse_dirt|podzol|mycelium|rooted_dirt|moss_block|mud|sand|red_sand|gravel|clay|snow_block|stone|andesite|diorite|granite|tuff|deepslate|calcite|dripstone_block|.*terracotta|sandstone|red_sandstone)$/
    const groundY = (x, z, y0) => {
      for (let y = y0 + 8; y >= y0 - 8; y--) {
        const b = bot.blockAt(new Vec3(x, y, z)); if (!b) return null
        if (/water|lava/.test(b.name)) return null
        if (/_log$|_stem$/.test(b.name)) return null
        if (b.boundingBox === 'block' && !/_leaves$/.test(b.name)) {
          if (!NATURAL_RE.test(b.name) || world.placedAt(b.position)) return null // postawione / budowla – to nie grunt
          if (world.openSky && !world.openSky(new Vec3(x, y + 1, z))) return null // pod dachem / w jaskini
          return y
        }
      }
      return null
    }
    const cx = Math.floor(near.x), cz = Math.floor(near.z), cy = Math.floor(near.y)
    for (let r = 4; r <= 24; r++) {
      for (let k = 0; k < 16; k++) {
        const x0 = Math.round(cx + Math.cos(k / 16 * Math.PI * 2) * r) - Math.floor(plan.W / 2)
        const z0 = Math.round(cz + Math.sin(k / 16 * Math.PI * 2) * r) - Math.floor(plan.D / 2)
        const hs = []; let bad = false
        for (let x = x0 - 1; x <= x0 + plan.W && !bad; x++) for (let z = z0 - 1; z <= z0 + plan.D && !bad; z++) {
          const g = groundY(x, z, cy); if (g == null) { bad = true; break }
          hs.push(g)
          if (world.buildingAt(new Vec3(x, g + 1, z), 3)) bad = true // z odstępem od innych domów
          for (let y = g + 1; y <= g + plan.top + 1 && !bad; y++) { const b = bot.blockAt(new Vec3(x, y, z)); if (b && b.boundingBox === 'block' && !/_leaves$/.test(b.name)) bad = true }
        }
        // nie buduj na sobie ani na Piotrku
        for (const e of [bot.entity, ctx.ownerEntity()].filter(Boolean)) if (e.position.x >= x0 - 2 && e.position.x <= x0 + plan.W + 1 && e.position.z >= z0 - 2 && e.position.z <= z0 + plan.D + 1) bad = true
        if (bad || Math.max(...hs) - Math.min(...hs) > 1) continue
        const freq = {}; for (const h of hs) freq[h] = (freq[h] || 0) + 1
        const g = +Object.entries(freq).sort((p, q) => q[1] - p[1])[0][0]
        const site = new Vec3(x0, g + 1, z0)
        U.log(`miejsce na dom: ${U.fmt(site)} – naturalny grunt, płasko (różnica ${Math.max(...hs) - Math.min(...hs)}), wolne niebo`)
        bot.emit('claude_photo', { name: 'miejsce-budowy', at: [x0 + Math.floor(plan.W / 2), g + 1, z0 + Math.floor(plan.D / 2)], r: Math.max(plan.W, plan.D) + 6 })
        return site
      }
    }
    return null
  }

  // ---------- ŁÓŻKO: zrób (3 wełny + 3 deski) i postaw w bazie / w domu ----------
  J.bed = {
    label: () => 'robię i stawiam swoje łóżko',
    run: async (ctx, job, sig) => {
      const { act, world, bot } = ctx
      if (!act.count(/_bed$/)) {
        const wool = Object.entries(act.inventory()).find(([n, c]) => /_wool$/.test(n) && c >= 3)
        if (!wool) return { ok: false, why: 'na łóżko potrzebuję 3 wełny jednego koloru' }
        if (act.count(/_planks$/) < 3) { const lg = act.findItem(/_log$|_stem$/); if (lg) await act.craft(sig, { item: woodOf(lg.name) + '_planks', count: 4 }, job) }
        const r = await act.craft(sig, { item: wool[0].replace('_wool', '_bed'), count: 1 }, job); if (!r.ok) return r
      }
      const home = world.buildings().find(b => b.made === 'Claude' && b.status === 'gotowy') || world.buildingAt(bot.entity.position, 1)
      const center = home && home.origin ? U.v(home.origin).offset(2, 1, 2) : (world.base() || bot.entity.position)
      await ctx.move.goto(sig, center, 2)
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [2, 0], [0, 2]]) {
        U.check(sig)
        const p = U.v(center).floored().offset(dx, 0, dz)
        const b = bot.blockAt(p), u = bot.blockAt(p.offset(0, -1, 0))
        if (!b || !u || b.name !== 'air' || u.boundingBox !== 'block') continue
        const r = await act.place(sig, { pos: U.arr(p), item: act.findItem(/_bed$/).name, tag: 'łóżko' }, Object.assign({}, job, { grants: { build: true } }))
        if (r.ok) { world.setBed('mine', p); return { ok: true, say: 'Łóżko stoi (' + U.fmt(p) + '). W nocy w nim śpię.' } }
      }
      return { ok: false, why: 'nie znalazłem miejsca na łóżko' }
    }
  }
  { const inner = J.build.run; J.build.run = async (ctx, job, sig) => { try { return await inner(ctx, job, sig) } finally { if (ctx.move) ctx.move.noPlaceZone = null } } } // strefa „nie stawiaj” tylko na czas budowy
  return J
}

module.exports = { createBuildJob, houseBlueprint, styledBlueprint, PLANS, STYLES }
