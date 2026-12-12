// Pajacyki (podskok + machniecie reka) i przysiady (kucanie).
module.exports = (ctx) => {
  const bot = ctx.bot
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const reps = async (sig, n, control, down, up, swing) => {
    try {
      for (let i = 0; i < n; i++) {
        if (sig && sig.aborted) return { ok: false, why: `przerwane po ${i}` }
        bot.setControlState(control, true); if (swing) bot.swingArm()
        await sleep(down)
        bot.setControlState(control, false); await sleep(up)
      }
      return { ok: true }
    } finally { bot.setControlState(control, false) }
  }
  return {
    name: 'cwiczenia',
    jobs: {
      cwiczenia: {
        label: (a) => `ćwiczę (${a.pajacyki || 0} pajacyków, ${a.przysiady || 0} przysiadów)`,
        run: async (c, job, sig) => {
          const a = job.args || {}
          let r = await reps(sig, a.pajacyki || 0, 'jump', 150, 550, true)
          if (r.ok) r = await reps(sig, a.przysiady || 0, 'sneak', 400, 400, false)
          return r
        }
      }
    }
  }
}
