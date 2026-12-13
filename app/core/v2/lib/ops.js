// OPERACJE dla Sonneta (przez most: cb.py bot send '{"op":...}'). Sonnet NIE steruje ciałem bezpośrednio —
// dodaje zadania do tego samego mózgu (te same zasady, ten sam stan, jeden głos). Wynik zadania przychodzi
// zdarzeniem job_done (albo od razu, gdy "wait": true).
'use strict'
const U = require('./util')
const { PRIM } = require('./jobs')

function createOps (ctx) {
  const { brain, world, chat, act, bot } = ctx
  const meta = (q, extra) => Object.assign({ by: 'sonnet', for: q.for || U.owner(), why: q.why || null, grants: q.grants || {}, label: q.label }, extra || {})
  const waitJob = async (job, ms) => {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      const h = brain.history(40).find(x => x.id === job.id)
      if (h) return { done: true, status: h.status, ok: h.status === 'gotowe', why: h.why }
      await U.sleep(250)
    }
    return { done: false, status: (brain.get(job.id) || {}).status }
  }
  const ops = {
    ping: () => 'pong',
    say: (q) => { chat.say(q.text, { from: 'sonnet', to: q.to, public: q.public }); return true },
    state: () => Object.assign({ state: brain.brief() }, ctx.situation()),
    query: (q) => world.query(q),
    jobs: () => ({ open: brain.jobs(), history: brain.history(15) }),
    cancel: (q) => brain.cancel(q.id || 'all', q.why || 'Sonnet'),
    confirm: (q) => { const j = brain.answer(!!q.yes); return j ? j.label : null },
    /** Jedna prosta czynność: {"op":"do","do":"dig","pos":[x,y,z]} */
    do: async (q) => {
      if (!PRIM.includes(q.do)) return { error: 'nieznana czynność; dostępne: ' + PRIM.join(', ') }
      const args = Object.assign({}, q); delete args.op; delete args.wait; delete args.grants; delete args.for; delete args.why
      const job = brain.add('prim', args, meta(q))
      return q.wait ? Object.assign({ id: job.id }, await waitJob(job, Math.min(q.wait === true ? 50000 : q.wait, 55000))) : { id: job.id, label: job.label }
    },
    /** Plan z prostych czynności: {"op":"plan","goal":"...","steps":[{do..},...],"done":"tekst po sukcesie"} */
    plan: async (q) => {
      if (!Array.isArray(q.steps) || !q.steps.length) return { error: 'plan bez kroków' }
      const bad = q.steps.find(s => !PRIM.includes(s.do) && !['say', 'wait', 'expect', 'have'].includes(s.do))
      if (bad) return { error: 'nieznany krok: ' + bad.do }
      const job = brain.add('plan', { goal: q.goal, steps: q.steps, done: q.done }, meta(q, { label: q.goal }))
      return q.wait ? Object.assign({ id: job.id }, await waitJob(job, 55000)) : { id: job.id, label: job.label, steps: q.steps.length }
    },
    /** Gotowe zadanie: {"op":"job","kind":"collect","args":{"count":32}} (kinds: follow wait goto come collect eat sleep cleanup demolish stairs recover) */
    job: async (q) => {
      if (!ctx.JOBS[q.kind] || q.kind === 'prim' || q.kind === 'plan') return { error: 'nieznane zadanie; dostępne: ' + Object.keys(ctx.JOBS).filter(k => k !== 'prim' && k !== 'plan').join(', ') }
      const job = brain.add(q.kind, q.args || {}, meta(q))
      return q.wait ? Object.assign({ id: job.id }, await waitJob(job, 55000)) : { id: job.id, label: job.label }
    },
    base: (q) => { world.setBase(q.pos || U.arr(bot.entity.position), q.why || 'Sonnet'); return world.places().base },
    bed: (q) => { world.setBed(q.who === 'owner' ? 'owner' : 'mine', q.pos ? U.v(q.pos) : null); return world.places().beds },
    place: (q) => { if (q.forget) return world.forgetPlace(q.name); world.setPlace(q.name, q.pos || U.arr(bot.entity.position)); return world.place(q.name) },
    building: (q) => {
      if (q.do === 'add') return world.addBuilding({ name: q.name, owner: q.owner || U.owner(), made: q.made || U.owner(), min: q.min, max: q.max, doors: q.doors || [] })
      if (q.do === 'detect') { const d = world.detectBuilding(q.pos, { minBlocks: 12 }); if (!d) return null; return q.save ? world.addBuilding(Object.assign({ name: q.name || 'budowla', owner: q.owner || U.owner(), made: U.owner() }, d)) : d }
      if (q.do === 'update') return world.updateBuilding(q.id, q.patch || {})
      if (q.do === 'remove') return world.removeBuilding(q.id)
      return world.buildings()
    },
    inv: () => act.inventory(),
    /** Komenda serwera (eksperyment „komendy”, tylko dla właściciela): {"op":"cmd","command":"summon zombie ~ ~ ~"} */
    cmd: async (q) => {
      if (!U.flag('commands')) return { error: 'komendy są wyłączone (aplikacja → Alfa → Tryb kreatywny i komendy)' }
      if (q.for && !U.isOwner(q.for)) return { error: 'komend używam tylko na polecenie właściciela' }
      await chat.cmd(String(q.command || '')); return 'wysłane: /' + String(q.command || '').replace(/^\//, '')
    },
    /** Lista rzeczy do zrobienia od Piotrka: {"op":"todo"} | {"op":"todo","add":"tekst"} | {"op":"todo","done":id} */
    todo: (q) => {
      const t = ctx.store.get('todo', () => ({ list: [], next: 1 }))
      if (q.add) t.list.push({ id: t.next++, text: q.add, t: Date.now() })
      if (q.done) t.list = t.list.filter(x => x.id !== q.done)
      ctx.store.mark('todo'); return t.list
    },
    plugins: () => ctx.hot ? ctx.hot.list() : [],
    reload: () => { if (ctx.hot) ctx.hot.reloadPlugins(); return true },
    restart: () => { setTimeout(() => ctx.exit(99), 300); return 'restartuję się' },
    /** Furtka awaryjna: kod JS (bot, ctx, U). Używaj tylko, gdy żadna czynność nie wystarcza. */
    js: async (q) => {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
      const fn = new AsyncFunction('bot', 'ctx', 'U', 'Vec3', q.code)
      const r = await fn(bot, ctx, U, U.Vec3)
      return r === undefined ? null : JSON.parse(JSON.stringify(r, (k, v) => typeof v === 'bigint' ? Number(v) : v))
    }
  }
  return {
    async handle (q) {
      try {
        const f = ops[q.op] || (ctx.hot && ctx.hot.op(q.op))
        if (!f) return { ok: false, error: 'nieznane op: ' + q.op + ' (dostępne: ' + Object.keys(ops).join(', ') + ')' }
        const r = await f(q)
        if (r && r.error) return { ok: false, error: r.error }
        return { ok: true, result: r }
      } catch (e) { return { ok: false, error: e.message } }
    },
    names: () => Object.keys(ops)
  }
}

module.exports = { createOps }
