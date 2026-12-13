'use strict'
// NUMER WERSJI NADAWANY PRZEZ GITHUBA. W repozytorium leży WYDANIE.txt z rodzajem wydania:
//   poprawka → 2.5.2 → 2.5.3 · aktualizacja → 2.6.0 · duza → 3.0.0
// Ten skrypt bierze najwyższy tag v* z GitHuba, podbija go według rodzaju i wpisuje wersję do package.json
// (aplikacja i poprawka dostają ten numer). Tag v* wypchnięty ręcznie (np. uzupełnianie historii) = dokładnie ten numer.
// node build/wersja.js            – w GitHub Actions (wyniki do $GITHUB_OUTPUT)
// node build/wersja.js --podglad  – na Macu: jaki numer nada GitHub (tagi z origin)
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const KINDS = { poprawka: 2, aktualizacja: 1, duza: 0, 'duża': 0 }

function parse (v) { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim()); return m ? m.slice(1, 4).map(Number) : null }
function cmp (a, b) { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0 }
function highest (tags) { return tags.map(parse).filter(Boolean).sort(cmp).pop() || [0, 0, 0] }

/** Rodzaj i opis z WYDANIE.txt. */
function readRelease (file) {
  const txt = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const m = /^\s*rodzaj\s*:\s*(\S+)/im.exec(txt)
  const kind = m ? m[1].toLowerCase() : 'poprawka'
  if (!(kind in KINDS)) throw new Error(`WYDANIE.txt: nieznany rodzaj „${kind}” (poprawka / aktualizacja / duza)`)
  const notes = (txt.split(/^#?\s*co nowego.*$/im)[1] || '').split('\n').filter(l => l.trim() && !l.trim().startsWith('#')).join('\n').trim()
  const f = /^\s*wersja\s*:\s*v?(\d+\.\d+\.\d+)/im.exec(txt) // wymuszony numer (np. po usuniętym wydaniu)
  return { kind, notes, force: f ? f[1] : null }
}

function bump (base, kind) {
  const v = base.slice(); const i = KINDS[kind]
  v[i]++; for (let k = i + 1; k < 3; k++) v[k] = 0
  return v
}

/** Wynik: { version, release, latest } dla danego zdarzenia GitHuba. */
function compute ({ tags, ref, event, kind, headTags, force }) {
  const top = highest(tags)
  let v; let release = false
  // „wersja: 2.8.1” w WYDANIE.txt: dokładnie ten numer, o ile jeszcze nie ma takiego tagu (inaczej zwykłe podbicie)
  if (force && parse(force) && !tags.map(parse).filter(Boolean).some(t => cmp(t, parse(force)) === 0) && !/^refs\/tags\//.test(ref || '')) {
    v = parse(force)
    return { version: v.join('.'), release: (event === 'push' || event === 'workflow_dispatch') && ref === 'refs/heads/main', latest: cmp(v, top) >= 0 }
  }
  const tagged = /^refs\/tags\/(v\d+\.\d+\.\d+)$/.exec(ref || '')
  if (tagged) { v = parse(tagged[1]); release = true } else if ((headTags || []).map(parse).filter(Boolean).length) { v = highest(headTags); release = event === 'push' } else { v = bump(top, kind); release = (event === 'push' || event === 'workflow_dispatch') && ref === 'refs/heads/main' } // ręczne „uruchom jeszcze raz” = też wydanie (np. po usuniętym wydaniu)
  return { version: v.join('.'), release, latest: cmp(v, top) >= 0 }
}

/** KANAŁ (gałąź współpracownika, np. „jasdeverp”): własna numeracja z tagów „jasdeverp-v1.2.3”, pierwsza = 1.0.0.
 * Wydanie testowe (pre-release), nigdy „najnowsze” – aplikacja na kanale głównym go nie pobiera. */
function computeChannel ({ tags, ch, event, kind, force }) {
  const pre = ch + '-v'
  const own = (tags || []).filter(t => t.startsWith(pre)).map(t => t.slice(pre.length))
  // „wersja: 3.0.0” w WYDANIE.txt: jednorazowy przeskok numeru kanału (gdy takiej wersji kanału jeszcze nie ma)
  const forced = force && parse(force) && !own.map(parse).filter(Boolean).some(t => cmp(t, parse(force)) === 0) ? parse(force) : null
  const v = forced || (own.length ? bump(highest(own), kind) : [1, 0, 0])
  return { version: v.join('.'), release: event === 'push' || event === 'workflow_dispatch', latest: false, tag: pre + v.join('.'), channel: ch }
}
/** Nazwa kanału z gałęzi: main → '' (główny), inna → nazwa gałęzi (litery, cyfry, - _). */
const channelOf = (ref) => { const m = /^refs\/heads\/(.+)$/.exec(ref || ''); return !m || m[1] === 'main' ? '' : m[1].replace(/[^\w-]/g, '-') }
/** Kanał z WYDANIE.txt („kanal: jasdeverp”; brak = główny) – dla skryptu wysyłki. */
function readChannel (file) { const txt = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; const m = /^\s*kana[lł]\s*:\s*(\S+)/im.exec(txt); const c = m ? m[1].toLowerCase().replace(/[^\w-]/g, '-') : ''; return c === 'main' || c === 'glowny' || c === 'główny' ? '' : c }

module.exports = { compute, computeChannel, channelOf, readChannel, readRelease, bump, highest, parse }

if (require.main === module) {
  const sh = (c) => { try { return execSync(c, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString() } catch (e) { return '' } }
  const rel = readRelease(path.join(ROOT, 'WYDANIE.txt'))
  if (process.argv.includes('--podglad')) {
    const tags = sh('git ls-remote --tags origin').split('\n').map(l => (l.split('refs/tags/')[1] || '').replace('^{}', '')).filter(Boolean)
    const ch = readChannel(path.join(ROOT, 'WYDANIE.txt'))
    if (ch) { const r = computeChannel({ tags, ch, event: 'push', kind: rel.kind }); console.log(`${ch}: ${r.tag}`); process.exit(0) }
    const top = highest(tags.filter(t => /^v\d/.test(t)))
    console.log(`${rel.kind}: ${top.join('.')} → ${bump(top, rel.kind).join('.')}`)
    process.exit(0)
  }
  const ch = channelOf(process.env.GITHUB_REF)
  const r = ch
    ? computeChannel({ tags: sh(`git tag -l "${ch}-v*"`).split('\n').filter(Boolean), ch, event: process.env.GITHUB_EVENT_NAME, kind: rel.kind, force: rel.force })
    : compute({ tags: sh('git tag -l "v*"').split('\n').filter(Boolean), headTags: sh('git tag --points-at HEAD -l "v*"').split('\n').filter(Boolean), ref: process.env.GITHUB_REF, event: process.env.GITHUB_EVENT_NAME, kind: rel.kind, force: rel.force })
  const pkgFile = path.join(ROOT, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')); pkg.version = r.version
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n')
  fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true })
  fs.writeFileSync(path.join(ROOT, 'dist', 'notatki.md'), `**${rel.kind === 'poprawka' ? 'Poprawka błędów' : rel.kind === 'aktualizacja' ? 'Aktualizacja' : 'Duża aktualizacja'}**\n\n${rel.notes}\n`)
  const out = `version=${r.version}\ntag=${r.tag || 'v' + r.version}\nrelease=${r.release}\nlatest=${r.latest}\nchannel=${ch}\nname=Claude Bot ${ch ? '(' + ch + ') ' : ''}${r.version}\n`
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, out)
  console.log(out.trim())
}
