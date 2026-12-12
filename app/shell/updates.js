'use strict'
// AKTUALIZACJE-POPRAWKI z GitHub Releases: wydanie ma plik „poprawka.json” (sam kod aplikacji, ~300 KB).
// Pasuje → pobieramy tylko go i przeładowujemy kod (bez zamykania aplikacji). Inne biblioteki/Electron →
// trzeba pobrać pełną wersję (link do wydania).
const fs = require('fs')
const path = require('path')
const code = require('./code')

function createUpdates (o) {
  // o: { patchDir, getSettings, current: () => ({version, kind}), reload: (why) => {}, notify: (msg) => {} }
  let last = null
  const repo = () => (o.getSettings().app.updateRepo || (code.readJson(path.join(code.APP, 'update-repo.json')) || {}).repo || '').trim()

  async function getJson (url) {
    const r = await fetch(url, { headers: { 'User-Agent': 'ClaudeBot', Accept: 'application/vnd.github+json' } })
    if (!r.ok) throw new Error(r.status === 404 ? 'nie znalazłem wydań w repozytorium ' + repo() : 'GitHub: ' + r.status)
    return r.json()
  }

  async function check () {
    if (!repo()) return { ok: false, error: 'brak repozytorium aktualizacji (Zachowanie → Aktualizacje)' }
    const rel = await getJson(`https://api.github.com/repos/${repo()}/releases/latest`)
    const version = String(rel.tag_name || '').replace(/^v/, '')
    const cur = o.current().version.replace(/-dev$/, '')
    if (!version || code.cmpVer(version, cur) <= 0) { last = null; return { ok: true, upToDate: true, version: cur } }
    const asset = (rel.assets || []).find(a => a.name === 'poprawka.json')
    const full = (rel.assets || []).find(a => /\.zip$/.test(a.name))
    if (!asset) { last = null; return { ok: true, version, full: true, url: rel.html_url, size: full && full.size } }
    const patch = await getJson(asset.browser_download_url)
    if (patch.fp !== code.FP) { last = null; return { ok: true, version, full: true, url: rel.html_url, size: full && full.size, why: 'nowe biblioteki – potrzebna pełna wersja' } }
    last = patch
    return { ok: true, version, patch: true, size: asset.size, notes: String(rel.body || '').slice(0, 600) }
  }

  /** Zapisz poprawkę obok i podmień (atomowo); potem przeładuj kod. */
  function install (patch) {
    const files = patch.files || {}
    const tmp = o.patchDir + '.nowa'
    fs.rmSync(tmp, { recursive: true, force: true })
    for (const [rel, b64] of Object.entries(files)) {
      if (!/^(core|ui)\/[\w./-]+$/.test(rel) || rel.includes('..')) throw new Error('podejrzana ścieżka w poprawce: ' + rel)
      const f = path.join(tmp, rel)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, Buffer.from(b64, 'base64'))
    }
    if (!fs.existsSync(path.join(tmp, 'core', 'app.js'))) throw new Error('niepełna poprawka')
    fs.writeFileSync(path.join(tmp, 'poprawka.json'), JSON.stringify({ version: patch.version, fp: patch.fp, t: Date.now() }))
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
    if (fs.existsSync(o.patchDir)) fs.renameSync(o.patchDir, o.patchDir + '.stara')
    fs.renameSync(tmp, o.patchDir)
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
  }

  async function apply () {
    if (!last) { const c = await check(); if (!c.patch) return c }
    install(last)
    const v = last.version; last = null
    o.reload('aktualizacja ' + v)
    return { ok: true, applied: v }
  }

  function revert () {
    fs.rmSync(o.patchDir, { recursive: true, force: true })
    o.reload('powrót do wersji z aplikacji')
    return { ok: true }
  }

  /** Przy starcie: sprawdź po cichu; poprawkę instaluj od razu (zanim bot wystartuje). */
  async function startup () {
    if (!o.getSettings().app.autoUpdate || !repo()) return null
    try {
      const c = await Promise.race([check(), new Promise((resolve) => setTimeout(() => resolve(null), 5000))])
      if (c && c.patch && last) { install(last); const v = last.version; last = null; return { applied: v } }
      return c
    } catch (e) { return null }
  }

  return { check: (manual) => check().catch(e => ({ ok: false, error: e.message })), apply: () => apply().catch(e => ({ ok: false, error: e.message })), revert, startup, repo }
}

module.exports = { createUpdates }
