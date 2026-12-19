'use strict'
const { performance } = require('perf_hooks')

// Czas synchroniczny, bez oczekiwania na sieć i bez podwójnego liczenia zagnieżdżeń.
module.exports = function profile (store) {
  let cpu = process.cpuUsage()
  let start = performance.now(), nested = 0, depth = 0, totals = {}, peak = {}, report
  function measure (name, fn) {
    const t = performance.now(), prior = nested
    depth++
    nested = 0
    try { return fn() } finally {
      const elapsed = performance.now() - t
      const row = totals[name] ||= { ms: 0, calls: 0 }
      row.ms += elapsed - nested
      row.calls++
      nested = --depth ? prior + elapsed : 0
    }
  }
  function sample () {
    const now = performance.now(), seconds = (now - start) / 1000
    const rows = Object.entries(totals).map(([name, v]) => {
      const rate = v.ms / seconds
      peak[name] = Math.max(peak[name] || 0, rate)
      return { name, calls: v.calls, mean: v.calls ? +(v.ms / v.calls).toFixed(4) : 0, rate: +rate.toFixed(3), peak: +peak[name].toFixed(3) }
    }).sort((a, b) => b.rate - a.rate)
    const usage = process.cpuUsage(cpu)
    cpu = process.cpuUsage()
    const cpuPercent = +((usage.user + usage.system) / seconds / 10000).toFixed(2)
    report = { rows, cpuPercent, seconds: +seconds.toFixed(2), rss: Math.round(process.memoryUsage().rss / 1048576) }
    totals = Object.fromEntries(rows.map(r => [r.name, { ms: 0, calls: 0 }]))
    start = now
  }
  const timer = setInterval(sample, 5000)
  function save () { if (report) store.set('wydajnosc', report) }
  const disk = setInterval(save, 60000)
  return { measure, read: () => report, stop () { clearInterval(timer); clearInterval(disk); save() } }
}
