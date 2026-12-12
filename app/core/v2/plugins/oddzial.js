// Idzie za Piotrkiem i od razu atakuje illagerow, gdy sa blisko.
const { goals } = require('mineflayer-pathfinder')
module.exports = (ctx) => {
  const bot = ctx.bot
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const foe = () => Object.values(bot.entities)
    .filter(e => e.isValid && /^(pillager|vindicator|evoker|ravager|vex|witch)$/.test(e.name) && e.position.distanceTo(bot.entity.position) < 32)
    .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0]
  return {
    name: 'oddzial',
    jobs: {
      oddzial: {
        label: () => 'idę z Tobą i atakuję pillagerów',
        run: async (c, job, sig) => {
          let killed = 0
          while (!(sig && sig.aborted)) {
            const e = foe()
            if (e) { const r = await ctx.act.attack(sig, { entity: e.id }, job); if (r.ok) killed++; else await sleep(500); continue }
            const o = ctx.ownerEntity()
            if (o && o.position.distanceTo(bot.entity.position) > 4) await ctx.move.pf(sig, new goals.GoalFollow(o, 3), ctx.move.moves.safe, { maxMs: 1500, stuckMs: 8000 })
            await sleep(250)
          }
          return { ok: true, killed }
        }
      }
    }
  }
}
