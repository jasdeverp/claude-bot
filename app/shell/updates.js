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
  const defaultChannel = code.updateChannel
  const channel = () => {
    const selected = o.getSettings().app.updateChannel
    if (selected === 'main') return ''
    return /^[a-z0-9_-]+$/i.test(selected || '') && selected !== 'auto' ? selected : defaultChannel()
  }
  const runningChannel = () => {
    const current = o.current()
    if (current.kind === 'patch') return code.patchInfo(o.patchDir)?.channel ?? defaultChannel()
    if (current.kind === 'dev' && current.root) return code.readJson(path.join(current.root, 'poprawka.json'))?.channel ?? defaultChannel()
    return defaultChannel()
  }

  // Bez API GitHuba (ma limit 60 zapytań na godzinę i odpowiada 403): plik z najnowszego wydania pobieramy
  // bezpośrednim linkiem …/releases/latest/download/poprawka.json – wersja jest w samym pliku.
  async function check () {
    last = null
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
    const switching = ch !== runningChannel()
    if (String(patch.channel || '') !== ch) return { ok: false, error: 'poprawka pochodzi z innego kanału', channel: ch }
    if (!version || (!switching && code.cmpVer(version, cur) <= 0)) return { ok: true, upToDate: true, version: cur, channel: ch }
    if (switching && ch === defaultChannel() && code.cmpVer(version, code.PKG.version) <= 0) {
      last = { bundle: true, channel: ch, version: code.PKG.version }
      return { ok: true, version: last.version, patch: true, size: 0, channel: ch, switching }
    }
    if (patch.fp !== code.FP) return { ok: true, version, full: true, url: page, why: 'nowe biblioteki – potrzebna pełna wersja', channel: ch }
    last = { patch, channel: ch, version }
    return { ok: true, version, patch: true, size: JSON.stringify(patch).length, channel: ch, switching }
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
    fs.writeFileSync(path.join(tmp, 'poprawka.json'), JSON.stringify({ version: patch.version, fp: patch.fp, channel: String(patch.channel || ''), t: Date.now() }))
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
    if (fs.existsSync(o.patchDir)) fs.renameSync(o.patchDir, o.patchDir + '.stara')
    fs.renameSync(tmp, o.patchDir)
    fs.rmSync(o.patchDir + '.stara', { recursive: true, force: true })
  }

  function applyChecked () {
    const { bundle, patch, version } = last
    if (bundle) fs.rmSync(o.patchDir, { recursive: true, force: true })
    else install(patch)
    last = null
    return version
  }

  async function apply () {
    if (!last || last.channel !== channel()) { const c = await check(); if (!c.patch) return c }
    const v = applyChecked()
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
      if (c && c.patch && last?.channel === channel()) return { applied: applyChecked() }
      return c
    } catch (e) { return null }
  }

  const channels = () => ({ default: defaultChannel(), chosen: channel(), running: runningChannel() })
  return { check: (manual) => check().catch(e => ({ ok: false, error: e.message })), apply: () => apply().catch(e => ({ ok: false, error: e.message })), revert, startup, repo, channels }
}

module.exports = { createUpdates }
