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
  const baked = () => code.readJson(path.join(code.APP, 'update-repo.json')) || {}
  const repo = () => (o.getSettings().app.updateRepo || baked().repo || 'piotrekkulik2014-byte/claude-bot').trim()
  // kanał wbudowany przy budowaniu: '' = główny (wydanie „latest”), np. „jasdeverp” = wersje kolegi (stałe wydanie kanal-jasdeverp)
  const channel = () => String(baked().channel || '').trim()

  // Bez API GitHuba (ma limit 60 zapytań na godzinę i odpowiada 403): plik z najnowszego wydania pobieramy
  // bezpośrednim linkiem …/releases/latest/download/poprawka.json – wersja jest w samym pliku.
  async function check () {
    if (!repo()) return { ok: false, error: 'brak repozytorium aktualizacji (Aplikacja → Repozytorium)' }
    const ch = channel()
    const page = ch ? `https://github.com/${repo()}/releases/tag/kanal-${ch}` : `https://github.com/${repo()}/releases/latest`
    const file = ch ? `https://github.com/${repo()}/releases/download/kanal-${ch}/poprawka.json` : page + '/download/poprawka.json'
    const r = await fetch(file, { headers: { 'User-Agent': 'ClaudeBot' } })
    if (r.status === 404) return { ok: false, error: 'nie ma jeszcze wydania z poprawką (GitHub buduje ok. 10 min) albo repozytorium jest prywatne' }
    if (!r.ok) throw new Error('GitHub: ' + r.status)
    const patch = await r.json()
    const version = String(patch.version || '')
    const cur = o.current().version.replace(/-dev$/, '')
    if (!version || code.cmpVer(version, cur) <= 0) { last = null; return { ok: true, upToDate: true, version: cur } }
    if (patch.fp !== code.FP) { last = null; return { ok: true, version, full: true, url: page, why: 'nowe biblioteki – potrzebna pełna wersja' } }
    last = patch
    return { ok: true, version, patch: true, size: JSON.stringify(patch).length }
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
