// 3.7 PRACA W ZESPOLE (strona bota): wspólny magazyn, ratowanie rzeczy po śmierci kolegi, strażnik, wspólny cel.
// Kto co dostaje, decyduje team.js; tu jest samo wykonanie, takie samo w wątku głównym i w innych wątkach.
'use strict'
const U = require('./util')
const KU = require('./kumple')

// ---------- WSPÓLNY MAGAZYN: skrzynie, do których drużyna odkłada i z których bierze ----------
// Lista skrzyń jest wspólna (dokument „magazyn”), zawartość pamięta world.setChest – odświeża się przy każdym otwarciu.
const FAR = 128
function createStorage (ctx) {
  const { bot, world } = ctx
  const own = ((ctx.settings ? ctx.settings().bot : null) || {}).teamMode === 'osobno' // samodzielny bot ma swoje rzeczy, nie rusza wspólnych
  const st = own ? ctx.store : (world.sharedStore || ctx.store)
  const D = st.get('magazyn', () => ({ skrzynie: {}, zguby: {} })); D.skrzynie = D.skrzynie || {}
  const M = {}
  M.add = (pos, by) => { D.skrzynie[U.key(U.v(pos).floored())] = { t: Date.now(), by: by || null, dim: world.dim() }; st.mark('magazyn') }
  M.remove = (pos) => { const k = U.key(U.v(pos).floored()); const had = !!D.skrzynie[k]; delete D.skrzynie[k]; if (had) st.mark('magazyn'); return had }
  M.has = (pos) => !!D.skrzynie[U.key(U.v(pos).floored())]
  /** Skrzynie magazynu w tym wymiarze, najbliższe pierwsze: { pos, items, dist } */
  M.list = () => {
    const me = bot.entity.position; const known = world.places().chests || {}
    return Object.entries(D.skrzynie).filter(([, v]) => !v.dim || v.dim === world.dim())
      .map(([k]) => { const pos = k.split(',').map(Number); return { pos, items: (known[k] && known[k].items) || {}, dist: U.v(pos).distanceTo(me) } }).sort((a, b) => a.dist - b.dist)
  }
  M.count = (q) => { const m = ctx.act.matcher(q); let n = 0; for (const c of M.list()) for (const [it, k] of Object.entries(c.items)) if (m(it)) n += k; return n }
  M.totals = () => { const out = {}; for (const c of M.list()) for (const [it, k] of Object.entries(c.items)) out[it] = (out[it] || 0) + k; return out }
  /** Weź z magazynu do count× item (ile się da). Zwraca, ile wziął. */
  M.fetch = async (sig, item, count, job) => {
    const m = ctx.act.matcher(item); let got = 0
    for (const c of M.list()) {
      if (got >= count || c.dist > FAR) break
      if (!Object.keys(c.items).some(m)) continue
      U.check(sig)
      ctx.brain.step('biorę z magazynu: ' + item)
      const r = await ctx.act.take(sig, { pos: c.pos, item, count: count - got }, job)
      if (r.ok) got += r.got; else if (/nie widzę bloku/.test(r.why || '') || gone(c.pos)) M.remove(c.pos)
    }
    return got
  }
  // skrzynia zniknęła (ktoś ją rozebrał) – nie wracać do niej
  const gone = (pos) => { const b = bot.blockAt(U.v(pos)); return !!b && !/chest|barrel|shulker_box/.test(b.name) }
  /** Odłóż item do magazynu. { ok, put, left } */
  M.store = async (sig, item, job) => {
    let put = 0; const tried = []
    for (const c of M.list()) {
      if (!ctx.act.count(item)) break
      U.check(sig)
      const r = await ctx.act.put(sig, { pos: c.pos, item }, job)
      if (r.ok) put += r.put; else { tried.push(c.pos.join(' ') + ': ' + r.why); if (gone(c.pos)) M.remove(c.pos) }
    }
    const left = ctx.act.count(item)
    return left ? { ok: false, put, left, why: M.list().length ? 'magazyn jest pełny (' + tried.slice(-2).join('; ') + ')' : 'nie ma jeszcze wspólnego magazynu – stań przy skrzyni i napisz „wspólny magazyn”' } : { ok: true, put, left: 0 }
  }
  return M
}

const J = {}

// ---------- RATOWANIE: kolega zginął – najbliższy bot zbiera jego rzeczy (znikają po 5 min) i mu oddaje ----------
J.rescue = {
  label: (a) => 'ratuję rzeczy bota ' + a.to,
  run: async (ctx, job, sig) => {
    const { bot, act, move } = ctx; const a = job.args; const me = bot.username
    try {
      if (!job.cp.have) {
        KU.loot(a.pos, me, 'idzie')
        job.cp.geared = true // bez szukania broni po skrzyniach – liczy się czas
        const r = await ctx.JOBS.recover.run(ctx, { id: job.id, kind: 'recover', args: a, cp: job.cp, grants: {}, for: job.for, by: job.by }, sig)
        if (!r.ok) return { ok: false, why: r.why }
        // ile naprawdę podniosłem ponad to, co miałem wcześniej
        const now = act.carriedInventory(); const was = job.cp.before || {}
        job.cp.have = Object.fromEntries(Object.entries(a.items).map(([n, k]) => [n, Math.min(k, (now[n] || 0) - (was[n] || 0))]).filter(([, k]) => k > 0))
      }
      const have = job.cp.have; const total = Object.values(have).reduce((x, y) => x + y, 0)
      KU.loot(a.pos, me, 'mam', 600000)
      const t0 = Date.now(); const mate = () => bot.players[a.to] && bot.players[a.to].entity
      while (Date.now() - t0 < 300000) {
        U.check(sig)
        const e = mate()
        if (e && e.position.distanceTo(bot.entity.position) <= 3) {
          for (const [n, k] of Object.entries(have)) { const r = await act.drop(sig, { item: n, count: k, toEntity: mate() || e }); if (r.ok) delete have[n] }
          return { ok: true, say: `Uratowałem rzeczy bota ${a.to} (${total} szt.) i oddałem.` }
        }
        const k = KU.mate(a.to); const at = e ? e.position : k && k.pos
        ctx.brain.step(`mam rzeczy bota ${a.to} – ${at ? 'idę do niego' : 'czekam na niego'}`)
        if (at && at.distanceTo(bot.entity.position) > 2.5) await move.goto(sig, at, 2, { maxMs: 15000 }); else await U.wait(sig, 1000)
      }
      // kolega nie wrócił – rzeczy do magazynu (gdy jest), inaczej zostają u mnie
      let put = 0; for (const n of Object.keys(have)) { const r = await ctx.magazyn.store(sig, n, job); put += r.put }
      return { ok: true, say: put ? `${a.to} nie wrócił – jego rzeczy są w magazynie.` : `${a.to} nie wrócił – mam jego rzeczy.` }
    } finally { KU.unloot(a.pos, me) }
  }
}

// ---------- „DAJ MI 4 DESKI”: weź z plecaka, magazynu albo zrób/zdobądź i przynieś graczowi ----------
const GIVE = [
  [/desk(?:i|ę|e|a)|desek/u, 'PLANKS', 'deski'], [/patyk\p{L}*/u, 'stick', 'patyki'], [/pochodni\p{L}*/u, 'torch', 'pochodnie'], [/skrzyni\p{L}*|skrzyń/u, 'chest', 'skrzynię'],
  [/st[óo][łl]\p{L}*/u, 'crafting_table', 'stół'], [/piec\p{L}*/u, 'furnace', 'piec'], [/drabin\p{L}*/u, 'ladder', 'drabiny'],
  [/drewn\p{L}*|k[łl][óo]d\p{L}*/u, 'LOG', 'drewno'], [/bruk\p{L}*|kamieni\p{L}*|kamień/u, 'cobblestone', 'kamień'], [/w[ęe]g(?:iel|la)/u, 'coal', 'węgiel'],
  [/[żz]elaz\p{L}*/u, 'iron_ingot', 'żelazo'], [/ziemi\p{L}*/u, 'dirt', 'ziemię'], [/pias(?:ek|ku)/u, 'sand', 'piasek'], [/diament\p{L}*/u, 'diamond', 'diamenty']
]
J.give = {
  open: true,
  label: (a) => 'przynoszę: ' + a.what,
  run: async (ctx, job, sig) => {
    const { act } = ctx; const a = job.args
    // „deski”/„drewno” bez gatunku: ten, który już jest w plecaku albo w magazynie; inaczej dąb
    let item = a.item
    if (item === 'PLANKS' || item === 'LOG') {
      if (act.count(item) < a.count) {
        const have = (re) => { const i = act.findItem(re); if (i) return i.name; const m = Object.keys(ctx.magazyn ? ctx.magazyn.totals() : {}).filter(n => re.test(n)); return m[0] }
        const plank = have(/_planks$/); const log = have(/_(log|stem)$/)
        const w = item === 'LOG' ? log : log ? log.replace(/^stripped_/, '').replace(/_(log|stem)$/, '_planks') : plank
        item = w || (item === 'LOG' ? 'oak_log' : 'oak_planks')
      }
    }
    if (act.count(item) < a.count) { const r = await act.obtain(sig, { item, count: a.count }, job); if (!r.ok && !act.count(item)) return { ok: false, why: r.why } }
    return ctx.JOBS.deliver.run(ctx, { id: job.id, kind: 'deliver', args: { item, count: Math.min(a.count, act.count(item)), what: a.what }, cp: {}, grants: job.grants || {}, for: job.for, by: job.by }, sig)
  }
}

// ---------- MIEJSCE: ktoś odbiera rzeczy od kolegi, a ja stoję obok i nic nie robię → odsuwam się, bo podniósłbym je sam ----------
J.aside = {
  label: () => 'robię miejsce',
  run: async (ctx, job, sig) => {
    const me = ctx.bot.entity.position; const c = U.v(job.args.from); const x = me.x - c.x; const z = me.z - c.z; const l = Math.hypot(x, z) || 1
    const r = await ctx.move.goto(sig, [Math.floor(c.x + (x / l || 1) * 8), Math.floor(me.y), Math.floor(c.z + z / l * 8)], 2, { noCrumbs: true, maxMs: 6000 }).catch(e => { U.check(sig); return { ok: false, why: e.message } })
    return { ok: true, moved: !!r.ok }
  }
}
const lc = (x) => String(x || '').toLowerCase()
/** Podniosłem coś, co ktoś z drużyny rzucił dla innego bota (jest o to prośba) → oddaję temu, kto prosił. */
function notMine (ctx, it) {
  const me = lc(ctx.bot.username)
  const w = [...KU.wants.values()].find(x => x.until > Date.now() && x.items[it.name] && lc(x.from) !== me && lc(x.to) !== me); if (!w) return false
  const own = [...KU.wants.values()].some(x => x.until > Date.now() && lc(x.from) === me && x.items[it.name]); if (own) return false // też o to proszę
  const o = ctx._notMine = ctx._notMine || { to: w.from, items: {} }; o.items[it.name] = (o.items[it.name] || 0) + it.count
  KU.claim('zwrot:' + lc(o.to), ctx.bot.username, 20000)
  clearTimeout(o.timer); o.timer = setTimeout(() => {
    ctx._notMine = null; if (ctx.dead) return
    for (const [item, count] of Object.entries(o.items)) ctx.brain.add('deliver', { item, count, to: o.to, what: 'rzeczy' }, { by: 'bot-local', why: 'to było dla ' + o.to })
  }, 1200)
  return true
}
function aside (ctx) {
  const { bot, brain } = ctx; const me = bot.username; if (!bot.entity || brain.top() || !KU.wants.size) return false
  for (const w of KU.wants.values()) {
    if (w.until < Date.now() || lc(w.from) === lc(me) || lc(w.to) === lc(me)) continue
    const e = bot.players[w.to] && bot.players[w.to].entity
    if (e && e.position.distanceTo(bot.entity.position) < 5) { brain.add('aside', { from: U.arr(e.position) }, { by: 'bot-local', why: 'kolega odbiera rzeczy' }); return true }
  }
  return false
}

// ---------- STRAŻNIK: chodzi z Tobą, bije razem z innymi tego samego moba, pomaga rannym ----------
J.guard = {
  open: true,
  label: (a) => 'pilnuję: ' + (a.player || U.owner()),
  run: async (ctx, job, sig) => {
    const { bot, move } = ctx
    ctx.guarding = true
    try {
      while (true) {
        U.check(sig)
        const me = bot.entity.position
        // ranny bot z drużyny, przy którym jest wróg – najpierw do niego
        const hurt = KU.hurtMates(bot.username).filter(m => m.pos.distanceTo(me) < 32).sort((a, b) => a.pos.distanceTo(me) - b.pos.distanceTo(me))[0]
        if (hurt && hurt.pos.distanceTo(me) > 5 && bot.health > 10) { ctx.brain.step('osłaniam bota ' + hurt.nick); await move.goto(sig, hurt.pos, 3, { maxMs: 8000 }); continue }
        const e = ctx.ownerEntity()
        if (e) { ctx.brain.step('pilnuję cię'); if (e.position.distanceTo(me) > 4) await move.follow(sig, e, 3) } else {
          const o = ctx.ownerPos(); const at = o ? o.pos : KU.leaderPos()
          if (at && at.distanceTo(me) > 6) await move.goto(sig, at, 4); else await U.wait(sig, 1000)
        }
        await U.wait(sig, 400)
      }
    } finally { ctx.guarding = false }
  }
}

// ---------- WSPÓLNY CEL: „zróbcie mi żelazną zbroję” – jedni kopią żelazo, ktoś węgiel, główny przetapia i robi ----------
const GOALS = {
  zbroja: { name: 'żelazną zbroję', make: { iron_helmet: 5, iron_chestplate: 8, iron_leggings: 7, iron_boots: 4 } },
  narzedzia: { name: 'żelazne narzędzia', make: { iron_pickaxe: 3, iron_axe: 3, iron_sword: 2, iron_shovel: 1 } }
}
const ironOf = (goal) => Object.values(GOALS[goal].make).reduce((a, b) => a + b, 0)
J.teamGoal = {
  label: (a) => 'robię ' + (GOALS[a.goal] || { name: 'coś, czego nie znam' }).name,
  run: async (ctx, job, sig) => {
    const { act, brain } = ctx; const G = GOALS[job.args.goal]; const cp = job.cp
    if (!G) return { ok: false, why: 'nie znam takiego celu (umiem: ' + Object.keys(GOALS).join(', ') + ')' }
    if (!cp.t) { cp.t = Date.now(); cp.had = {}; for (const it of Object.keys(G.make)) cp.had[it] = act.count(it); cp.made = {} }
    const todo = () => Object.keys(G.make).filter(it => !cp.made[it])
    let fails = 0
    while (todo().length) {
      U.check(sig)
      const ingots = act.count('iron_ingot'); const raw = act.count('raw_iron')
      const need = todo().reduce((n, it) => n + G.make[it], 0)
      job.progress = `${Object.keys(cp.made).length}/${Object.keys(G.make).length}`
      const next = todo().find(it => G.make[it] <= ingots)
      if (next) {
        const r = await act.craft(sig, { item: next, count: 1 }, job)
        if (r.ok) { cp.made[next] = true; fails = 0; ctx.store.mark('zadania'); continue }
        if (++fails >= 3) return { ok: false, why: next + ': ' + r.why }
        await U.wait(sig, 1000); continue
      }
      // z pieca, który już skończył
      if (cp.furnace && Date.now() > cp.furnace.ready) { const f = cp.furnace; cp.furnace = null; const r = await act.furnaceCollect(sig, { pos: f.pos })
        // część wsadu jeszcze w piecu → wracam po nią, zamiast kopać to samo drugi raz
        if (r.ok && r.left && (f.again || 0) < 6) cp.furnace = { pos: f.pos, n: r.left, ready: Date.now() + Math.min(r.left, 8) * 10000 + 1000, again: (f.again || 0) + 1 }
        continue
      }
      const missing = need - ingots - (cp.furnace ? cp.furnace.n : 0)
      if (!cp.furnace && raw > 0 && (raw >= 4 || raw >= missing)) {
        const r = await act.smelt(sig, { item: 'iron_ingot', count: Math.min(raw, 32) }, job)
        if (r.ok) { fails = 0; if (r.pending) cp.furnace = { pos: r.furnace, n: r.pending, ready: Date.now() + r.pending * 10000 + 1000 }; continue }
        if (r.blocked && r.blocked.kind === 'fuel') { const c = await act.obtain(sig, { item: 'coal', count: 3 }, job); if (c.ok) continue }
        if (++fails >= 3) return { ok: false, why: r.why }
        await U.wait(sig, 1000); continue
      }
      if (missing - raw <= 0) { brain.step('czekam, aż piec skończy'); await U.wait(sig, 2000); continue }
      if (ctx.magazyn.count('raw_iron') || ctx.magazyn.count('iron_ingot')) { const n = await ctx.magazyn.fetch(sig, 'iron_ingot', missing, job); const k = n < missing ? await ctx.magazyn.fetch(sig, 'raw_iron', missing - n, job) : 0; if (n + k) continue }
      // główny nie schodzi pod ziemię: pomocnicy muszą go znaleźć, żeby oddać żelazo (na próbie gonili go 80 bloków w dół)
      if (job.args.helpers > 0 && Date.now() - cp.t < 1500000) { brain.step(`czekam na żelazo od drużyny (${ingots + raw + (need - ingots - missing)}/${need})`); await U.wait(sig, 2000); continue }
      // sam albo drużyna już skończyła, a dalej brakuje
      const r = await act.obtain(sig, { item: 'raw_iron', count: raw + Math.min(6, missing - raw) }, job)
      if (!r.ok && act.count('raw_iron') <= raw && ++fails >= 2) return { ok: false, why: `brakuje ${missing - raw} żelaza: ` + r.why }
    }
    for (let i = 0; i < 3; i++) {
      const o = ctx.ownerPos(); if (!o) break
      const g = await act.goto(sig, { pos: U.arr(o.pos), range: 1 }, job); if (!g.ok || !ctx.ownerEntity()) continue
      for (const it of Object.keys(G.make)) if (act.count(it)) await act.drop(sig, { item: it, count: 1, toOwner: true })
      return { ok: true, say: `Masz ${G.name}!` }
    }
    return { ok: true, say: `Mam ${G.name} – podejdź, to oddam.` }
  }
}

/** Polecenia z czatu. */
function commands (on, ctx, L) {
  const { bot, world, brain } = ctx
  const owner = () => !ctx._asker || U.isOwner(ctx._asker)
  const spot = () => { const o = ctx.ownerPos && ctx.ownerPos(); return o ? o.pos : bot.entity.position }
  const chestNear = () => bot.findBlock({ matching: ['chest', 'barrel', 'trapped_chest'].map(n => bot.registry.blocksByName[n]?.id).filter(Number.isInteger), maxDistance: 5, point: spot() })
  // 3.7: „daj mi 4 deski” – bez AI bot odpowiadał, że nie ma głowy do rozmowy
  on(new RegExp('^(?:daj|podaj|przynie[śs])(?: mi| nam) (?:(\\d+) ?(?:szt\\.?|sztuk)? ?)?(?:troch[ęe] )?(' + GIVE.map(g => g[0].source).join('|') + ')[.!]*$', 'iu'), (m) => {
    const g = GIVE.find(x => new RegExp('^(?:' + x[0].source + ')$', 'iu').test(m[2])); if (!g) return null
    const count = Math.min(256, Math.max(1, parseInt(m[1] || (/^(chest|crafting_table|furnace)$/.test(g[1]) ? '1' : '16'), 10)))
    brain.add('give', { item: g[1], count, what: g[2] }, L()); return `Przyniosę ${g[2]} (${count}).`
  })
  on(/^(?:(?:tu|to|tutaj)(?: jest)? )?(?:nasz |ten )?wsp[óo]ln(?:y magazyn|a skrzynia)[.!]*$/iu, () => {
    if (!owner()) return 'Magazyn wyznacza tylko ' + U.owner() + '.'
    const b = chestNear(); if (!b) return 'Nie widzę skrzyni przy tobie – stań obok niej i napisz jeszcze raz.'
    ctx.magazyn.add(b.position, ctx._asker || U.owner())
    return `OK, skrzynia ${U.fmt(b.position)} to wspólny magazyn drużyny (skrzyń: ${ctx.magazyn.list().length}).`
  })
  on(/^(?:to |tu )?(?:ju[żz] )?nie (?:jest )?(?:wsp[óo]lny )?magazyn[.!]*$|^usu[nń] magazyn$/iu, () => {
    if (!owner()) return 'Magazyn wyznacza tylko ' + U.owner() + '.'
    const b = chestNear(); return b && ctx.magazyn.remove(b.position) ? 'OK, ta skrzynia nie jest już wspólnym magazynem.' : 'Przy tobie nie ma skrzyni wspólnego magazynu.'
  })
  on(/^(?:co (?:jest|mamy) w magazynie|stan magazynu|magazyn)\??$/iu, () => {
    const n = ctx.magazyn.list().length; if (!n) return 'Nie ma jeszcze wspólnego magazynu – stań przy skrzyni i napisz „wspólny magazyn”.'
    const t = Object.entries(ctx.magazyn.totals()).sort((a, b) => b[1] - a[1]).slice(0, 12)
    return t.length ? 'W magazynie: ' + t.map(([k, v]) => v + ' ' + k).join(', ') + '.' : 'Magazyn jest pusty albo jeszcze do niego nie zaglądałem.'
  })
  on(/^(?:od[łl][óo][żz]|schowaj|w[łl][óo][żz]|zanie[śs]) (?:rzeczy|wszystko|to) do magazynu/iu, () => { brain.add('deposit', {}, L()); return null })
  on(/^(?:pilnuj|chro[nń]|os[łl]aniaj|bro[nń]) mnie(?![\p{L}\d])|^b[ąa]d[źz] (?:moim )?stra[żz]nikiem/iu, () => { brain.add('guard', {}, L()); return 'Pilnuję cię.' })
  on(/^(?:zr[óo]b(?:cie)?|przygotuj(?:cie)?|skombinuj(?:cie)?)(?: mi| nam)? (?:ca[łl][ąa] )?[żz]elazn\p{L}* (zbroj\p{L}*|narz[ęe]dzia)/iu, (m) => {
    const me = KU.me(bot.username); if (KU.team() && me && !me.leader && ctx._how === 'wszyscy') return null // „wszyscy, zróbcie…” – prowadzi główny
    const goal = /^zbroj/i.test(m[1]) ? 'zbroja' : 'narzedzia'
    if (brain.has(j => j.kind === 'teamGoal')) return 'Już to robię.'
    brain.add('teamGoal', { goal }, L()); return `Robię ${GOALS[goal].name} (${ironOf(goal)} żelaza).`
  })
}

module.exports = { createStorage, aside, notMine, JOBS: J, GOALS, ironOf, commands }
