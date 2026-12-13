'use strict'
// AUTOMAT ZGŁOSZEŃ (GitHub Actions, .github/workflows/zgloszenia.yml): czyta formularz z Issues, pobiera załączniki
// i odpisuje komentarzem z wynikiem. Nic z przysłanych plików nie jest uruchamiane – tylko czytane:
//  • 🏠 schemat .json → czy bot umie go postawić (format v1/v2, znane bloki 26.1, stany, rozmiar, lista materiałów)
//  • 🧩 wtyczka (.zip z .js albo kod w ```js) → składnia (node --check), budowa wtyczki, ostrzeżenia (sieć, procesy, pliki)
//  • 🐞 błąd → wersja względem najnowszej, z dziennika (.txt/.log) ostatnie błędy i zawieszenia
// Uruchomienie lokalnie (podgląd bez komentowania): BODY="…" LABELS='["schemat"]' node build/sprawdz-zgloszenie.js --podglad
const fs = require('fs'); const os = require('os'); const path = require('path')
const { spawnSync } = require('child_process')

const MARK = '<!-- claude-bot-automat -->'
const MAX = 3 * 1024 * 1024
const HOSTS = /^(github\.com|objects\.githubusercontent\.com|user-images\.githubusercontent\.com)$/

let U = null; try { U = require('../app/core/v2/lib/util') } catch (e) {}
let reg = null; try { reg = require('minecraft-data')('26.1') } catch (e) { try { reg = require('minecraft-data')('1.21.4') } catch (e2) {} }

/** Załączniki: [nazwa](https://github.com/user-attachments/…) – tylko pliki z GitHuba. */
function attachments (body) {
  const out = []; const re = /\[([^\]]{1,200})\]\((https:\/\/[^)\s]+)\)/g; let m
  while ((m = re.exec(body))) { try { const u = new URL(m[2]); if (HOSTS.test(u.hostname) && /\/(user-attachments\/files|files)\//.test(u.pathname)) out.push({ name: m[1].trim(), url: m[2] }) } catch (e) {} }
  return out
}
async function download (a) {
  const r = await fetch(a.url, { redirect: 'follow' })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  const len = Number(r.headers.get('content-length') || 0); if (len > MAX) throw new Error('plik za duży (max 3 MB)')
  const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > MAX) throw new Error('plik za duży (max 3 MB)')
  return buf
}

/** Schemat: format claude-schem v2 (palette + [x,y,z,i]) albo stary v1 ([x,y,z,blok,przedmiot]). */
function checkSchem (obj) {
  const L = []; let ok = true
  if (!obj || !Array.isArray(obj.blocks)) return { ok: false, lines: ['❌ To nie jest schemat: brak listy `blocks`.'] }
  const v2 = Array.isArray(obj.palette)
  const parse = (s) => U ? U.parseBlock(s) : { name: String(s).replace(/\[.*$/, ''), state: null }
  const need = {}; const unknown = new Set(); const badState = new Set(); let bad = 0; const max = [0, 0, 0]
  for (const b of obj.blocks) {
    if (!Array.isArray(b) || b.length < 4 || b.slice(0, 3).some(n => !Number.isInteger(n) || n < 0)) { bad++; continue }
    const raw = v2 ? obj.palette[b[3]] : b[3]
    const pb = raw != null && parse(raw); if (!pb) { bad++; continue }
    for (let i = 0; i < 3; i++) max[i] = Math.max(max[i], b[i] + 1)
    if (reg) {
      const def = reg.blocksByName[pb.name]; if (!def) { unknown.add(pb.name); continue }
      if (pb.state) for (const [k, v] of Object.entries(pb.state)) { const st = (def.states || []).find(s => s.name === k); if (!st || (st.values && !st.values.map(String).includes(String(v)))) badState.add(`${pb.name}[${k}=${v}]`) }
    }
    need[pb.name] = (need[pb.name] || 0) + 1
  }
  const n = obj.blocks.length - bad
  L.push(`Format: **${v2 ? 'v2 (paleta + stany)' : 'v1 (stary)'}**, ${n} bloków, rozmiar ${max.join('×')}.`)
  if (max[0] * max[1] * max[2] > 48 * 48 * 48) { ok = false; L.push('❌ Za duży – bot stawia wzory do ok. 48×48×48.') }
  if (bad) { ok = false; L.push(`❌ ${bad} wpisów ma zły kształt (powinno być \`[x, y, z, ${v2 ? 'indeks palety' : '"blok"'}]\`, liczby ≥ 0).`) }
  if (unknown.size) { ok = false; L.push('❌ Bloki, których nie ma w Minecraft 26.1: ' + [...unknown].slice(0, 12).map(x => '`' + x + '`').join(', ')) }
  if (badState.size) L.push('⚠️ Nieznane stany (bot postawi blok w domyślnym kierunku): ' + [...badState].slice(0, 8).map(x => '`' + x + '`').join(', '))
  if (!v2) L.push('ℹ️ Stary format – kierunki schodów i drzwi nie są zapisane. Zapisz wzór jeszcze raz w 2.8+, żeby były.')
  const top = Object.entries(need).sort((a, b) => b[1] - a[1]).slice(0, 12)
  if (top.length) L.push('Materiały: ' + top.map(([k, c]) => `${c}× ${k}`).join(', ') + (Object.keys(need).length > 12 ? ' …' : ''))
  return { ok, lines: L }
}

/** Wtyczka: składnia bez uruchamiania + budowa + ostrzeżenia o rzeczach, które warto przeczytać przed instalacją. */
function checkPlugin (name, code) {
  const L = []; let ok = true
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-')); const f = path.join(dir, 'w.js'); fs.writeFileSync(f, code)
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', timeout: 10000 })
  if (r.status !== 0) { ok = false; L.push('❌ Błąd składni: `' + String(r.stderr).split('\n').find(l => /Error/.test(l)) + '`') } else L.push('✅ Składnia OK.')
  if (!/module\.exports\s*=/.test(code)) { ok = false; L.push('❌ Brak `module.exports = (ctx) => ({ … })`.') }
  if (!/\bname\s*:/.test(code)) L.push('⚠️ Brak pola `name`.')
  if (!/commands\s*:|jobs\s*:|ops\s*:/.test(code)) L.push('⚠️ Wtyczka nie dodaje `commands`, `jobs` ani `ops` – nic nie zrobi.')
  const WARN = [[/child_process|\bspawn\(|\bexec(Sync)?\(/, 'uruchamia programy'], [/require\(['"](https?|net|dgram|tls)['"]\)|\bfetch\(|WebSocket/, 'łączy się z internetem'], [/\beval\(|new Function\(/, 'wykonuje tekst jako kod'], [/\b(rm|rmSync|unlink|unlinkSync|rmdir)\(/, 'usuwa pliki'], [/process\.env|homedir\(\)|\.ssh|keychain/i, 'czyta dane z komputera'], [/\/(op|deop|ban|kick|give|gamemode)\b/, 'wysyła komendy serwera']]
  const w = WARN.filter(([re]) => re.test(code)).map(([, t]) => t)
  if (w.length) L.push('⚠️ **Przeczytaj kod przed instalacją** – wtyczka ' + w.join(', ') + '.')
  return { ok, lines: L.map(l => `\`${name}\`: ` + l) }
}

/** Dziennik: ostatnie błędy, zawieszenia i porażki zadań. */
function checkLog (name, text) {
  const lines = text.split(/\r?\n/)
  const hit = lines.filter(l => /Error|TypeError|❌|✗|nie wyszło|utknąłem|zawieszenie|kick|wyrzucon/i.test(l))
  const v = (text.match(/Claude Bot v?(\d+\.\d+\.\d+)/) || [])[1]
  const L = [`\`${name}\`: ${lines.length} linii, ${hit.length} z błędami/porażkami` + (v ? `, wersja w dzienniku ${v}` : '') + '.']
  if (hit.length) L.push('```\n' + hit.slice(-15).map(l => l.slice(0, 220).replace(/```/g, "'''")).join('\n') + '\n```')
  if (/(sk-|api[_-]?key|token)[^\n]{0,4}[:=]\s*\S{12,}/i.test(text)) L.push('⚠️ W dzienniku może być klucz albo token – usuń go z załącznika i wygeneruj nowy.')
  return L
}

async function latest (repo) {
  try { const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } }); const j = await r.json(); return String(j.tag_name || '').replace(/^v/, '') } catch (e) { return '' }
}
const field = (body, label) => { const m = new RegExp('### ' + label + '\\s*\\n+([^#]*)', 'i').exec(body); const v = m ? m[1].trim() : ''; return v === '_No response_' ? '' : v }
const cmpV = (a, b) => { const p = (s) => String(s).split('.').map(Number); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0 }

async function check ({ body, labels, repo, title }) {
  // rodzaj z etykiety albo z tytułu formularza („[Schemat] …”) – etykiety mogą jeszcze nie istnieć w repozytorium
  const t = String(title || '')
  labels = labels.concat(/^\[Schemat\]/i.test(t) ? ['schemat'] : /^\[Wtyczka\]/i.test(t) ? ['wtyczka'] : /^\[B[łl][ąa]d\]/i.test(t) ? ['błąd'] : /^\[Pomys[łl]\]/i.test(t) ? ['pomysł'] : [])
  const kind = labels.includes('schemat') ? 'schemat' : labels.includes('wtyczka') ? 'wtyczka' : labels.includes('błąd') ? 'błąd' : labels.includes('pomysł') ? 'pomysł' : null
  const out = []
  const files = attachments(body)
  if (kind === 'błąd') {
    const v = field(body, 'Wersja aplikacji'); const last = await latest(repo)
    if (v && last && /^\d+\.\d+\.\d+$/.test(v) && cmpV(v, last) < 0) out.push(`ℹ️ Masz wersję ${v}, najnowsza to **${last}** – może to już naprawione. Aplikacja → Sprawdź teraz.`)
    if (!files.some(f => /\.(txt|log)$/i.test(f.name))) out.push('ℹ️ Dołącz `~/ClaudeBotBridge/bot/bot-log.txt` – z dziennika widać, co bot myślał i robił.')
  }
  let schemCount = 0
  const codeBlocks = kind === 'wtyczka' ? [...body.matchAll(/```(?:js|javascript)?\n([\s\S]*?)```/g)].map(m => m[1]) : []
  codeBlocks.forEach((c, i) => out.push(...checkPlugin('kod ' + (i + 1), c).lines))
  for (const f of files.slice(0, 6)) {
    let buf; try { buf = await download(f) } catch (e) { out.push(`⚠️ \`${f.name}\`: nie pobrałem (${e.message}).`); continue }
    if (/\.json$/i.test(f.name)) {
      let obj; try { obj = JSON.parse(buf.toString('utf8')) } catch (e) { out.push(`❌ \`${f.name}\`: zły JSON (${e.message.slice(0, 80)}).`); continue }
      const r = checkSchem(obj); schemCount++
      out.push(`**${r.ok ? '✅' : '❌'} \`${f.name}\`**` + (r.ok ? ' – bot umie to postawić.' : ''), ...r.lines.map(l => '- ' + l))
    } else if (/\.(txt|log)$/i.test(f.name)) out.push(...checkLog(f.name, buf.toString('utf8')))
    else if (/\.zip$/i.test(f.name)) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-')); const z = path.join(dir, 'a.zip'); fs.writeFileSync(z, buf)
      const x = path.join(dir, 'x'); fs.mkdirSync(x)
      spawnSync('unzip', ['-qq', '-j', '-o', z, '*.js', '*.json', '-d', x], { timeout: 15000 }) // -j: bez ścieżek z archiwum
      for (const n of fs.readdirSync(x).slice(0, 10)) {
        const full = path.join(x, n); if (fs.statSync(full).size > MAX) continue
        if (n.endsWith('.js')) out.push(...checkPlugin(n, fs.readFileSync(full, 'utf8')).lines)
        else { try { const r = checkSchem(JSON.parse(fs.readFileSync(full, 'utf8'))); schemCount++; out.push(`**${r.ok ? '✅' : '❌'} \`${n}\`**`, ...r.lines.map(l => '- ' + l)) } catch (e) { out.push(`❌ \`${n}\`: zły JSON.`) } }
      }
    }
  }
  if (kind === 'schemat' && !schemCount) out.push('❌ Nie widzę pliku schematu – przeciągnij plik `.json` do pola „Plik schematu” (edycja zgłoszenia uruchomi sprawdzanie jeszcze raz).')
  if (kind === 'wtyczka' && !codeBlocks.length && !files.some(f => /\.zip$/i.test(f.name))) out.push('❌ Nie widzę kodu – dołącz `.zip` z plikiem `.js` albo wklej kod w bloku ```js.')
  if (!out.length) return null
  return `${MARK}\n### 🤖 Automat sprawdził zgłoszenie\n\n${out.join('\n')}\n\n<sub>Sprawdzam tylko czytając pliki – niczego nie uruchamiam. Popraw zgłoszenie, a sprawdzę jeszcze raz.</sub>`
}

async function comment (repo, num, text, token) {
  const H = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }
  const list = await (await fetch(`https://api.github.com/repos/${repo}/issues/${num}/comments?per_page=100`, { headers: H })).json()
  const mine = Array.isArray(list) && list.find(c => String(c.body || '').startsWith(MARK))
  const url = mine ? `https://api.github.com/repos/${repo}/issues/comments/${mine.id}` : `https://api.github.com/repos/${repo}/issues/${num}/comments`
  const r = await fetch(url, { method: mine ? 'PATCH' : 'POST', headers: H, body: JSON.stringify({ body: text }) })
  if (!r.ok) throw new Error('komentarz: HTTP ' + r.status)
}

module.exports = { check, checkSchem, checkPlugin, checkLog, attachments }

if (require.main === module) {
  (async () => {
    const env = process.env
    const text = await check({ body: env.BODY || '', labels: JSON.parse(env.LABELS || '[]'), title: env.TITLE || '', repo: env.REPO || 'piotrekkulik2014-byte/claude-bot' })
    if (!text) return console.log('nic do sprawdzenia')
    if (process.argv.includes('--podglad') || !env.GITHUB_TOKEN) return console.log(text)
    await comment(env.REPO, env.NUMBER, text, env.GITHUB_TOKEN); console.log('skomentowane')
  })().catch(e => { console.error(e.message); process.exit(1) })
}
