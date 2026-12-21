// 3.5 KUMPLE: boty z tej samej aplikacji (drużyna) i rozpoznane boty Craftmate innych graczy.
// Wspólne dla wszystkich botów w procesie (nie per bot) – tu boty z drużyny widzą się nawzajem.
//  • kumpli bot nigdy nie atakuje, ich wiadomości nie są dla niego poleceniami (bez pętli bot↔bot),
//    nie zgaduje z nich właściciela i nie rusza bloków, które postawili;
//  • zajęte miejsca (drzewo, ruda): dwa boty z drużyny nie biorą tego samego drzewa;
//  • powitanie: „[Craftmate 3.5.0] boty gracza jas985: Claude, Pomocnik – cześć!” – inny Craftmate je rozpoznaje.
'use strict'
const lc = (s) => String(s || '').toLowerCase()

const K = { local: new Map(), friends: new Map(), claims: new Map(), version: '' }

/** list: [{ nick, mode: 'razem'|'osobno', leader }] – boty tej aplikacji (także główny). */
K.setLocal = (list) => { K.local = new Map((list || []).filter(b => b && b.nick).map(b => [lc(b.nick), { nick: b.nick, mode: b.mode || 'razem', leader: !!b.leader }])) }
K.me = (nick) => K.local.get(lc(nick)) || null
K.team = () => K.local.size > 1
K.isLocal = (n) => K.local.has(lc(n))
K.isFriend = (n) => !!n && (K.local.has(lc(n)) || K.friends.has(lc(n)))
K.addFriend = (n, info) => { if (n && !K.local.has(lc(n))) { const f = Object.assign({ nick: n, t: Date.now() }, info || {}); K.friends.set(lc(n), f); share({ op: 'friend', nick: n, info: f }) } }
K.friendList = () => [...K.friends.values()]
// 3.5.2: gdzie ostatnio widziano gracza (dowolny bot z drużyny) i gdzie jest główny bot – pomocnik, który
// sam gracza nie widzi (wszedł setki bloków dalej), wie, dokąd iść
K.seen = new Map()
K.sawOwner = (name, pos, dim) => { if (name && pos) K.seen.set(lc(name), { pos: pos.clone ? pos.clone() : pos, dim, t: Date.now() }) }
K.ownerSeen = (name, dim, ms = 120000) => { const s = K.seen.get(lc(name)); return s && Date.now() - s.t < ms && (!dim || !s.dim || s.dim === dim) ? s : null }
K.leaderPos = () => null // ustawia drużyna (team.js)
K.pathing = new Set() // 3.6: boty z drużyny, które właśnie liczą/idą trasą (wspólny czas na szukanie drogi)
K.others = (me) => [...K.local.values()].filter(b => lc(b.nick) !== lc(me)).map(b => b.nick)

/** Zajmij miejsce (klucz „x,y,z”) na ms; czy zajął je ktoś inny z drużyny? */
K.claim = (key, by, ms = 120000) => { const c = { by: lc(by), until: Date.now() + ms }; K.claims.set(key, c); share({ op: 'claim', key, c }) }
K.release = (key, by) => { const c = K.claims.get(key); if (c && c.by === lc(by)) { K.claims.delete(key); share({ op: 'release', key, by: lc(by) }) } }
K.claimedByOther = (key, me) => { const c = K.claims.get(key); if (!c) return false; if (c.until < Date.now()) { K.claims.delete(key); return false } return c.by !== lc(me) }

// 3.6.1 MIEJSCA BUDOWY: bot, który zaczyna budowę, rezerwuje prostokąt (x0,z0 – x1,z1) na kilka godzin; inne boty
// z drużyny (także z roju – zajęcia płyną między wątkami) nie zaczynają tam swojej budowy
const SITE = 'miejsce:'
K.claimSite = (x0, z0, x1, z1, by, ms = 6 * 3600000) => K.claim(SITE + [x0, z0, x1, z1].map(Math.floor).join(','), by, ms)
K.sites = (me) => {
  const now = Date.now(); const out = []
  for (const [k, c] of K.claims) {
    if (!k.startsWith(SITE)) continue
    if (c.until < now) { K.claims.delete(k); continue }
    if (me && c.by === lc(me)) continue
    const [x0, z0, x1, z1] = k.slice(SITE.length).split(',').map(Number); out.push({ x0, z0, x1, z1, by: c.by })
  }
  return out
}
K.siteTaken = (x0, z0, x1, z1, me, gap = 4) => K.sites(me).some(s => x0 <= s.x1 + gap && x1 >= s.x0 - gap && z0 <= s.z1 + gap && z1 >= s.z0 - gap)

// 3.6.1 ZAGROŻENIA: lawa, urwisko, miejsce śmierci – jeden bot zauważa, wszyscy z drużyny omijają (na pewien czas)
const DANGER = 'zagrozenie:'
K.danger = (pos, kind, by, ms = 30 * 60000) => K.claim(DANGER + [pos.x, pos.y, pos.z].map(Math.floor).join(',') + ',' + kind, by, ms)
K.dangers = (near, r = 32) => {
  const now = Date.now(); const out = []
  for (const [k, c] of K.claims) {
    if (!k.startsWith(DANGER)) continue
    if (c.until < now) { K.claims.delete(k); continue }
    const p = k.slice(DANGER.length).split(','); const d = { x: +p[0], y: +p[1], z: +p[2], kind: p[3], by: c.by }
    if (!near || Math.abs(d.x - near.x) <= r && Math.abs(d.z - near.z) <= r && Math.abs(d.y - near.y) <= r) out.push(d)
  }
  return out
}

const HELLO_RE = /^\[Craftmate (\d+(?:\.\d+){1,2})\] boty? gracza (\S+): ([^–]+?) – cześć!$/
K.hello = (owner, bots) => `[Craftmate ${K.version || '3.5'}] ${bots.length > 1 ? 'boty' : 'bot'} gracza ${owner}: ${bots.join(', ')} – cześć!`
K.parseHello = (text) => {
  const m = HELLO_RE.exec(String(text || '').trim()); if (!m) return null
  return { version: m[1], owner: m[2], bots: m[3].split(',').map(s => s.trim()).filter(Boolean) }
}
// 3.6.3 RÓJ: boty w osobnych wątkach mają własną kopię K. Zmiany (zajęcia, lista botów, kumple) płyną wiadomościami:
// K.link(wyślij) – dokąd wysyłać własne zmiany; K.apply(m) – przyjmij zmianę z innego wątku (bez odsyłania dalej).
let sink = null
const share = (m) => { if (sink) try { sink(m) } catch (e) {} }
K.link = (fn) => { sink = fn }
K.apply = (m) => {
  if (!m) return
  if (m.op === 'claim') K.claims.set(m.key, m.c)
  else if (m.op === 'release') { const c = K.claims.get(m.key); if (c && c.by === m.by) K.claims.delete(m.key) }
  else if (m.op === 'local') K.local = new Map(m.list.map(b => [lc(b.nick), b]))
  else if (m.op === 'friend') { if (!K.local.has(lc(m.nick))) K.friends.set(lc(m.nick), m.info) }
}
K.snapshot = () => ({ op: 'local', list: [...K.local.values()] })
K.reset = () => { K.local.clear(); K.friends.clear(); K.claims.clear() }

module.exports = K
