// INSTYNKT — sprawdzany co tick mózgu (200 ms) i co tick fizyki dla lawy/ognia. Najwyższy priorytet:
// lawa/ogień, tonięcie, pustka, creeper obok, mało HP przy wrogach (ucieczka + złote jabłko), walka w obronie
// siebie i Piotrka (walka Java z cooldownem z combat.js). Każdy odruch ma limit czasu i kończy się sam,
// a przerwane zadanie wraca automatycznie.
'use strict'
const U = require('./util')
const { Vec3 } = U
const { goals } = require('mineflayer-pathfinder')

function createInstinct (ctx) {
  const { bot, combat, move, world } = ctx
  const I = { last: {}, hp: [] }
  const cool = (k, ms) => Date.now() - (I.last[k] || 0) < ms
  const enemies = (r) => Object.values(bot.entities).filter(e => combat.isEnemy(e) && e.position.distanceTo(bot.entity.position) < r)
  const hpDrop = () => { const now = Date.now(); I.hp = I.hp.filter(h => now - h[0] < 2500); return I.hp.length ? Math.max(...I.hp.map(h => h[1])) - bot.health : 0 }
  bot.on('health', () => I.hp.push([Date.now(), bot.health]))

  const blk = (dy) => bot.blockAt(bot.entity.position.offset(0, dy, 0))
  function safeSpot (r) {
    const me = bot.entity.position.floored(); let best = null, bd = 1e9
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 2; dy++) {
      const p = me.offset(dx, dy, dz)
      const b0 = bot.blockAt(p.offset(0, -1, 0)), b1 = bot.blockAt(p), b2 = bot.blockAt(p.offset(0, 1, 0))
      if (!b0 || !b1 || !b2 || b0.boundingBox !== 'block' || /lava|magma|fire/.test(b0.name) || b1.boundingBox !== 'empty' || b2.boundingBox !== 'empty' || /lava|fire|water/.test(b1.name + b2.name)) continue
      const d = Math.abs(dx) + Math.abs(dz) + Math.abs(dy) * 1.5
      if (d < bd) { bd = d; best = p }
    }
    return best
  }
  async function dash (sig, p, ms) {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      if (sig.aborted) break
      await bot.lookAt(p.offset(0.5, 1, 0.5), true).catch(() => {})
      bot.setControlState('forward', true); bot.setControlState('sprint', true); bot.setControlState('jump', true)
      if (bot.entity.position.floored().equals(p) || bot.entity.position.distanceTo(p.offset(0.5, 0, 0.5)) < 0.7) break
      await U.sleep(100)
    }
    bot.clearControlStates()
  }
  async function eatGapple () {
    const g = bot.inventory.items().find(i => /golden_apple/.test(i.name)); if (!g) return false
    try { await bot.equip(g, 'hand'); await bot.consume(); return true } catch (e) { return false }
  }
  async function flee (sig, from, ms) {
    const base = world.base()
    const me = bot.entity.position
    if (base && base.distanceTo(me) > 8 && (!from || base.distanceTo(from.position) > 10)) bot.pathfinder.setGoal(new goals.GoalNear(base.x, base.y, base.z, 2))
    else if (from) bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(from, 14)), true)
    bot.pathfinder.setMovements(move.moves.safe)
    const t0 = Date.now()
    try { while (Date.now() - t0 < ms && !sig.aborted) { if (from && (!from.isValid || from.position.distanceTo(bot.entity.position) > 16)) break; await U.sleep(200) } } finally { bot.pathfinder.setGoal(null); bot.clearControlStates() }
  }

  /** Zwraca odruch do wykonania (albo null). cur = to, co mózg teraz robi. */
  I.check = (cur) => {
    const e = bot.entity; if (!e) return null
    const feet = blk(0), head = blk(1)
    // 1) lawa / ogień
    if ((feet && /lava/.test(feet.name)) || (head && /lava/.test(head.name)) || (e.onFire && !cool('ogień', 3000))) {
      if (!cool('lawa', 400)) {
        I.last.lawa = Date.now()
        return { kind: 'lawa', urgent: true, label: 'wychodzę z lawy/ognia', run: async (sig) => {
          const s = safeSpot(4); if (s) await dash(sig, s, 2500); else { bot.setControlState('jump', true); await U.sleep(800); bot.clearControlStates() }
          if (bot.health < 10) await eatGapple()
          const w = bot.inventory.items().find(i => i.name === 'water_bucket')
          if (w && bot.entity.onFire) { try { await bot.equip(w, 'hand'); await bot.look(bot.entity.yaw, -Math.PI / 2, true); bot.activateItem() } catch (err) {} }
          I.last['ogień'] = Date.now()
        } }
      }
    }
    // 2) tonięcie
    if (bot.oxygenLevel != null && bot.oxygenLevel < 8 && head && /water/.test(head.name) && !cool('tonę', 1500)) {
      I.last['tonę'] = Date.now()
      return { kind: 'tonę', urgent: true, label: 'wypływam po powietrze', run: async (sig) => {
        const t0 = Date.now(); move.diving = false
        while (Date.now() - t0 < 5000 && !sig.aborted) {
          const h = blk(1); if (!h || !/water/.test(h.name)) break
          bot.setControlState('jump', true); await bot.look(bot.entity.yaw, Math.PI / 2.5, true).catch(() => {}); await U.sleep(150)
        }
        bot.clearControlStates()
        const s = safeSpot(5); if (s) await dash(sig, s, 2500)
      } }
    }
    // 3) pustka
    const minY = (bot.game && bot.game.minY != null ? bot.game.minY : -64)
    if (e.position.y < minY + 2) return null // tu już nic się nie da zrobić
    const foes = enemies(10)
    // 4) creeper tuż obok
    const creeper = foes.find(f => f.name === 'creeper' && f.position.distanceTo(e.position) < 4)
    if (creeper && !cool('creeper', 1500) && (!ctx.hasWeapon() || bot.health < 12)) {
      I.last.creeper = Date.now()
      return { kind: 'creeper', urgent: true, label: 'odskakuję od creepera', run: (sig) => flee(sig, creeper, 3000) }
    }
    // 5) mało HP przy wrogach / gwałtowna utrata HP
    if (foes.length && (bot.health <= 6 || (hpDrop() >= 6 && bot.health <= 12)) && !cool('uciekam', 4000) && !(cur && cur.kind === 'uciekam')) {
      I.last.uciekam = Date.now()
      return { kind: 'uciekam', urgent: true, label: `uciekam (mam ${Math.ceil(bot.health)} HP)`, run: async (sig) => { eatGapple(); await flee(sig, foes[0], 6000) } }
    }
    // 6) walka: wróg przy mnie albo przy Piotrku
    if (cur && cur.kind === 'walka') return null
    if (ctx.peaceful && ctx.peaceful()) return null
    const own = ctx.ownerEntity()
    const target = combat.pickTarget(own, 7)
    if (target && !cool('walka', 1000)) {
      const near = enemies(7).length
      if (!combat.canTake(near)) {
        if (!cool('przewaga', 8000)) { I.last.przewaga = Date.now(); return { kind: 'uciekam', label: `uciekam — ${near} wrogów, za dużo na mnie`, run: (sig) => flee(sig, target, 6000) } }
        return null
      }
      return { kind: 'walka', label: 'walczę z ' + target.name, run: async (sig) => {
        combat.engage(target, 'defend')
        const t0 = Date.now()
        try { while (combat.target && Date.now() - t0 < 45000 && !sig.aborted) await U.sleep(150) } finally { combat.stop(); I.last.walka = Date.now() }
      } }
    }
    return null
  }
  return I
}

module.exports = { createInstinct }
