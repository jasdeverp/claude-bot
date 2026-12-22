// 3.7: co robi dodatkowy bot między zadaniami – ta sama logika dla botów z wątku głównego i z innych wątków:
// po wejściu do gry idzie do Ciebie (albo do głównego), a po skończonej części pracy oddaje, co zebrał.
'use strict'
const U = require('./v2/lib/util')
const K = require('./v2/lib/kumple')

/**
 * m: { nick, jobs: Map(id → {deliver}|{redeliver, tries}), owed, arrivedT }
 * d: { core() → rdzeń albo null, online(), mode() → tryb, main() → nick głównego, run(fn) – w kontekście bota, arrived() – wszedł, retryMs, owed(n) }
 */
function onHelperEvent (m, d, ev) {
  // bot_ready = wejście do gry (rdzeń powstaje po pierwszym „spawn”, więc samo bot_spawn przychodzi dopiero po śmierci)
  if ((ev.type === 'bot_ready' || ev.type === 'bot_spawn') && /^(razem|zadanie)$/.test(d.mode())) {
    if (Date.now() - (m.arrivedT || 0) < 3000) return // wejście i pierwszy „spawn” naraz – raz wystarczy
    m.arrivedT = Date.now()
    setTimeout(() => d.run(() => {
      const c = d.core(); const me = c && c.bot && c.bot.entity; if (!me) return
      if (d.arrived) d.arrived()
      const o = c.ownerPos()
      if (o && o.pos.distanceTo(me.position) <= 32) return
      if (c.brain.has(j => j.kind === 'come' || (j.kind === 'goto' && j.args && j.args.join))) return
      if (o) {
        U.log(`Dołączam do ${c.ownerName() || 'gracza'} (${Math.round(o.pos.distanceTo(me.position))} bloków).`)
        c.brain.add('come', {}, { by: 'bot-local', for: c.ownerName(), why: 'dołączam do drużyny', label: 'idę do ciebie (dołączam)' })
        return
      }
      // gracza nikt nie widzi – idę do głównego bota (on trzyma się gracza)
      const lead = K.leaderPos()
      if (!lead || lead.distanceTo(me.position) <= 32) return
      U.log(`Dołączam do ${d.main()} (${Math.round(lead.distanceTo(me.position))} bloków).`)
      c.brain.add('goto', { pos: [Math.floor(lead.x), Math.floor(lead.y), Math.floor(lead.z)], range: 3, join: true }, { by: 'bot-local', for: c.ownerName(), why: 'dołączam do drużyny', label: 'idę do ' + d.main() + ' (dołączam)' })
    }), d.mode() === 'zadanie' ? 2500 : 4000)
    return
  }
  if (ev.type !== 'job_done') return
  const t = m.jobs.get(ev.id); if (!t) return
  m.jobs.delete(ev.id)
  const owe = (n) => { m.owed = n; if (d.owed) d.owed(n) }
  const deliver = (what, tries) => {
    const c = d.core(); if (!c || !d.online()) { owe(0); return }
    const j = c.brain.add('deliver', what, { by: 'bot-local', why: 'oddaję, co zebrałem' })
    m.jobs.set(j.id, { redeliver: what, tries }); owe(1)
  }
  if (t.deliver) { if (ev.ok) deliver(t.deliver, 1); return }
  // 3.6: oddanie się nie udało (np. gracz stoi tam, gdzie nie ma jak podejść) – spróbuj znowu za chwilę,
  // a do tego czasu pomocnik na żądanie nie wychodzi z gry z cudzymi rzeczami
  if (t.redeliver) {
    if (ev.ok || t.tries >= 3) { owe(0); return }
    setTimeout(() => d.run(() => deliver(t.redeliver, t.tries + 1)), d.retryMs || 15000)
  }
}
module.exports = { onHelperEvent }
