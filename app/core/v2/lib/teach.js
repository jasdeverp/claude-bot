// UCZENIE przez czat (zapis na stałe w claude-pamiec/wiedza.json + wzory w claude-pamiec/wzory/):
//  • „zapamiętaj, że <fakt>” / „pamiętaj: <fakt>” → fakt (Sonnet dostaje je w zapytaniu knowledge)
//  • „naucz się <nazwa>: krok1; krok2” albo „jak powiem <x>, to a, potem b” → własna komenda (kroki po kolei)
//  • „róg 1”, „róg 2”, „zapisz wzór <nazwa> [wysokość N]” → wzór budowli; „zbuduj <nazwa>” → stawia go obok Ciebie
//  • „co umiesz / co wiesz”, „zapomnij <nazwa>”
'use strict'
const fs = require('fs')
const path = require('path')
const U = require('./util')
const { Vec3 } = U

const norm = (s) => String(s || '').trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
const slug = (s) => norm(s).replace(/[^a-z0-9ąćęłńóśźż_-]+/g, '_').slice(0, 40)
const ITEM_OF = { wall_torch: 'torch', soul_wall_torch: 'soul_torch', redstone_wall_torch: 'redstone_torch', redstone_wire: 'redstone', tripwire: 'string' }
const SKIP = /^(air|cave_air|void_air|water|lava|fire|soul_fire|light|moving_piston|piston_head|nether_portal|end_portal|bubble_column|short_grass|tall_grass|fern|large_fern)$/

function createTeach (ctx) {
  const { store, world, chat, brain, bot } = ctx
  const K = store.get('wiedza', () => ({ facts: [], macros: {}, schem: {} }))
  K.facts = K.facts || []; K.macros = K.macros || {}; K.schem = K.schem || {}
  const WZ = path.join(store.dir, 'wzory'); fs.mkdirSync(WZ, { recursive: true })
  const marks = {}
  const save = () => store.mark('wiedza')
  const ownerSpot = () => { const o = ctx.ownerPos(); return (o ? o.pos : bot.entity.position).floored() }

  function scan (name, a, b) {
    const min = new Vec3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z))
    const max = new Vec3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z))
    const size = max.minus(min).offset(1, 1, 1)
    if (size.x * size.y * size.z > 48 * 48 * 48) return 'Za duże (max ok. 48x48x48).'
    const blocks = []; let old = 0, unknown = 0
    for (let y = min.y; y <= max.y; y++) for (let x = min.x; x <= max.x; x++) for (let z = min.z; z <= max.z; z++) {
      const bl = world.blockAt([x, y, z]); if (!bl) { unknown++; continue }
      if (!bl.live) old++
      if (SKIP.test(bl.name)) continue
      if (bl.block) { const pr = bl.block.getProperties(); if (pr.half === 'upper' || pr.part === 'head') continue }
      let item = ITEM_OF[bl.name] || bl.name
      if (/_wall_(sign|hanging_sign|banner|head|skull)$/.test(item)) item = item.replace('_wall_', '_')
      if (!bot.registry.itemsByName[item]) continue
      blocks.push([x - min.x, y - min.y, z - min.z, bl.name, item])
    }
    if (!blocks.length) return 'Nic tam nie widzę do zapisania.'
    const file = path.join(WZ, slug(name) + '.json')
    U.writeJson(file, { name, size: [size.x, size.y, size.z], blocks })
    const need = {}; for (const b of blocks) need[b[4]] = (need[b[4]] || 0) + 1
    K.schem[norm(name)] = { file: path.basename(file), size: [size.x, size.y, size.z], count: blocks.length, need }; save()
    return `Zapisałem wzór „${name}” (${size.x}x${size.y}x${size.z}, ${blocks.length} bloków).` + (unknown ? ` ${unknown} bloków nie znałem.` : '') + (old ? ` ${old} z pamięci (stare).` : '')
  }

  const RULES = [
    [/^(zapami[ęe]taj|pami[ęe]taj),? ?(,|:)? ?(że|ze)? (.+)$/iu, (m) => { if (/^miejsce /i.test(m[4])) return false; K.facts.push({ text: m[4].trim(), t: Date.now() }); if (K.facts.length > 200) K.facts.shift(); save(); return 'Zapamiętane.' }],
    [/^naucz si[ęe] (.+?): (.+)$/iu, (m) => { K.macros[norm(m[1])] = m[2].split(/;|,? potem |,? następnie /i).map(s => s.trim()).filter(Boolean); save(); return `Nauczyłem się „${norm(m[1])}” (${K.macros[norm(m[1])].length} kroków).` }],
    [/^jak powiem (.+?),? to (.+)$/iu, (m) => { K.macros[norm(m[1])] = m[2].split(/;|,? potem |,? następnie /i).map(s => s.trim()).filter(Boolean); save(); return `OK — na „${norm(m[1])}” zrobię: ${K.macros[norm(m[1])].join(' → ')}.` }],
    [/^r[óo]g ([12])$/iu, (m) => { marks[m[1]] = ownerSpot(); return `Róg ${m[1]}: ${U.fmt(marks[m[1]])}.` }],
    [/^zapisz wz[óo]r (.+?)( wysoko[śs][ćc] (\d+))?$/iu, (m) => {
      if (!marks[1] || !marks[2]) return 'Najpierw zaznacz rogi: stań w jednym i napisz „róg 1”, potem w drugim „róg 2”.'
      const b = marks[2].clone(); if (m[3]) b.y = marks[1].y + parseInt(m[3], 10) - 1
      return scan(m[1], marks[1], b)
    }],
    [/^(co umiesz|co wiesz|czego si[ęe] nauczy[łl]e[śs])\??$/iu, () => {
      const p = []
      if (Object.keys(K.macros).length) p.push('komendy: ' + Object.keys(K.macros).join(', '))
      if (Object.keys(world.places().named).length) p.push('miejsca: ' + Object.keys(world.places().named).join(', '))
      if (Object.keys(K.schem).length) p.push('wzory: ' + Object.keys(K.schem).join(', '))
      if (K.facts.length) p.push('fakty: ' + K.facts.length + ' (ostatni: ' + K.facts[K.facts.length - 1].text + ')')
      return p.length ? p.join(' | ') : false
    }],
    [/^zapomnij (o )?(.+)$/iu, (m) => {
      const k = norm(m[2]); const out = []
      if (K.macros[k]) { delete K.macros[k]; out.push('komendę') }
      if (K.schem[k]) { delete K.schem[k]; out.push('wzór') }
      if (world.forgetPlace(k)) out.push('miejsce')
      const n = K.facts.length; K.facts = K.facts.filter(f => !norm(f.text).includes(k)); if (K.facts.length < n) out.push('fakty: ' + (n - K.facts.length))
      if (!out.length) return `Nie znam niczego o nazwie „${k}”.`
      save(); return `Zapomniałem: ${out.join(', ')}.`
    }],
    [/^(zbuduj|postaw) (wz[óo]r )?(.+)$/iu, (m) => {
      const k = norm(m[3]); if (!K.schem[k]) return false
      const o = ownerSpot().offset(2, 0, 2)
      brain.add('schem', { name: k, origin: U.arr(o) }, { by: 'bot-local', why: 'kazałeś', grants: { build: true } })
      return `Stawiam wzór „${k}” obok ciebie.`
    }]
  ]

  return {
    handle (text) {
      const t = norm(text)
      if (K.macros[t]) { brain.add('macro', { name: t, steps: K.macros[t] }, { by: 'bot-local' }); return { handled: true, reply: null } }
      for (const [re, fn] of RULES) { const m = re.exec(String(text).trim()); if (!m) continue; const r = fn(m); if (r === false) continue; if (r) chat.say(r); return { handled: true, reply: r } }
      return { handled: false }
    },
    data: () => K,
    jobs: {
      macro: {
        label: (a) => 'robię „' + a.name + '”',
        run: async (c, job, sig) => {
          const steps = job.args.steps; let i = job.cp.i || 0
          for (; i < steps.length; i++) {
            U.check(sig); job.cp.i = i; job.progress = `${i + 1}/${steps.length}`
            const before = new Set(c.brain.jobs().map(j => j.id))
            const r = c.commands.handle(steps[i])
            if (!r.handled) { U.emit('chat', { player: c.ownerName(), text: steps[i], from_macro: job.args.name, handled: false, state: c.brain.brief() }); continue }
            // poczekaj, aż zadanie dodane przez ten krok się skończy
            const added = c.brain.jobs().filter(j => !before.has(j.id))
            const t0 = Date.now()
            while (added.some(j => !c.brain.history(80).find(h => h.id === j.id)) && Date.now() - t0 < 20 * 60000) await U.wait(sig, 1000)
          }
          return { ok: true }
        }
      },
      schem: {
        label: (a) => 'stawiam wzór „' + a.name + '”',
        run: async (c, job, sig) => {
          const meta = K.schem[job.args.name]; if (!meta) return { ok: false, why: 'nie znam wzoru' }
          const s = U.readJson(path.join(WZ, meta.file)); if (!s) return { ok: false, why: 'plik wzoru zniknął' }
          const O = U.v(job.args.origin)
          job.grants = Object.assign({}, job.grants, { build: true, area: [U.arr(O), [O.x + s.size[0], O.y + s.size[1], O.z + s.size[2]]] })
          const miss = Object.entries(meta.need).filter(([it, n]) => c.act.count(it) < n).map(([it, n]) => `${n - c.act.count(it)}× ${it}`)
          if (miss.length && !job.confirmed && miss.length > Object.keys(meta.need).length / 2) return { ok: false, why: 'brakuje materiałów: ' + miss.slice(0, 6).join(', ') }
          const bl = s.blocks.slice().sort((a, b) => a[1] - b[1])
          let done = 0; const bad = {}
          for (const b of bl) {
            U.check(sig)
            const p = O.offset(b[0], b[1], b[2])
            const cur = c.bot.blockAt(p); if (cur && cur.name === b[3]) { done++; continue }
            if (!c.act.count(b[4])) { bad['brak ' + b[4]] = (bad['brak ' + b[4]] || 0) + 1; continue }
            const r = await c.act.place(sig, { pos: U.arr(p), item: b[4], tag: 'wzór' }, job)
            if (r.ok) done++; else bad[r.why.split(' (')[0]] = (bad[r.why.split(' (')[0]] || 0) + 1
            job.progress = `${done}/${bl.length}`
          }
          return Object.keys(bad).length ? { ok: false, why: `postawiłem ${done}/${bl.length}; ` + Object.entries(bad).map(([k, v]) => k + ' ' + v).join(', ') } : { ok: true, say: `Wzór „${job.args.name}” postawiony.` }
        }
      }
    }
  }
}

module.exports = { createTeach }
