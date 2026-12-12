'use strict'
/* global claude */
const $ = (id) => document.getElementById(id)
let S = null // ustawienia

// ---------- zakładki ----------
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b))
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab))
}))

// ---------- dziennik ----------
function addLog (text, cls = '') {
  const log = $('log')
  const line = document.createElement('div')
  line.className = cls
  line.textContent = text
  log.appendChild(line)
  while (log.children.length > 500) log.removeChild(log.firstChild)
  log.scrollTop = log.scrollHeight
}
claude.onLog(l => addLog(l.line, l.level))
claude.onChat(c => addLog(`<${c.username}> ${c.message}`, 'chat'))
$('clear-log').onclick = () => { $('log').innerHTML = '' }

// ---------- ustawienia <-> formularz ----------
const val = (id) => $(id).value.trim()
const num = (id) => Number($(id).value)
const chk = (id) => $(id).checked
const list = (id) => $(id).value.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20)

function provider () { return (document.querySelector('input[name=provider]:checked') || {}).value || 'ollama' }

function showProvider () {
  const p = provider()
  document.querySelectorAll('.form[data-for]').forEach(f => f.classList.toggle('show', f.dataset.for === p))
}
document.querySelectorAll('input[name=provider]').forEach(r => r.addEventListener('change', showProvider))

function fill () {
  const { server, bot, ai, behavior, app } = S
  $('host').value = server.host; $('port').value = server.port; $('version').value = server.version || 'auto'; $('auth').value = bot.auth || 'offline'
  $('username').value = bot.username; $('owner').value = bot.owner; $('obeyOthers').checked = bot.obeyOthers
  const models = ai.models || {}
  const keys = ai.keys || {}
  document.querySelector(`input[name=provider][value="${ai.provider || 'ollama'}"]`).checked = true
  $('ollamaUrl').value = ai.ollamaUrl
  $('baseUrl').value = ai.baseUrl
  $('apiKey-anthropic').value = keys.anthropic || ''
  $('apiKey-openai').value = keys.openai || ''
  $('model-anthropic').value = models.anthropic || 'claude-haiku-5-5'
  $('model-openai').value = models.openai || 'gpt-4o-mini'
  $('bridgeTimeoutSec').value = ai.bridgeTimeoutSec || 180
  $('bridge-path').textContent = ai.bridgeDir || '~/ClaudeBotBridge'
  $('defaultMode').value = behavior.defaultMode; $('followDistance').value = behavior.followDistance
  for (const k of ['defendOwner', 'autoEat', 'autoArmor', 'suggestions']) $(k).checked = !!behavior[k]
  $('suggestionCooldownSec').value = behavior.suggestionCooldownSec
  $('aiEnabled').checked = ai.enabled; $('maxRounds').value = ai.maxRounds
  const th = ai.thinking || {}
  $('think-on').checked = !!th.enabled; $('think-level').value = th.level || 'medium'
  $('customPrompt').value = ai.customPrompt || ''
  $('sessionNote').value = ai.sessionNote || ''
  const fb = ai.fallback || {}
  $('fb-on').checked = !!fb.enabled; $('fb-provider').value = fb.provider || 'ollama'; $('fb-model').value = fb.model || ''
  $('aliases').value = (bot.aliases || []).join(', ')
  $('noPrefixOwner').checked = !!behavior.noPrefixOwner
  $('ignorePlayers').value = (behavior.ignorePlayers || []).join(', ')
  $('auto-join').checked = !!app.autoJoin
  $('auto-tasks').checked = !!behavior.autoTasks
  showProvider()
  refreshModels(models.ollama || ai.model)
  updateAiCard()
}

function collect () {
  const p = provider()
  const models = { ...(S.ai.models || {}), ollama: $('ollamaModel').value || (S.ai.models || {}).ollama, anthropic: val('model-anthropic'), openai: val('model-openai') }
  const keys = { anthropic: val('apiKey-anthropic'), openai: val('apiKey-openai') }
  return {
    ...S,
    server: { host: val('host'), port: num('port') || 25565, version: $('version').value || 'auto' },
    bot: { ...S.bot, username: val('username') || 'Claude', owner: val('owner'), obeyOthers: chk('obeyOthers'), auth: $('auth').value, aliases: list('aliases') },
    ai: {
      ...S.ai, provider: p, models, keys,
      model: p === 'claude-app' ? 'claude (aplikacja)' : models[p],
      ollamaUrl: val('ollamaUrl'), baseUrl: val('baseUrl'),
      bridgeTimeoutSec: num('bridgeTimeoutSec') || 180,
      thinking: { enabled: chk('think-on'), level: $('think-level').value },
      customPrompt: $('customPrompt').value.slice(0, 2000),
      sessionNote: val('sessionNote'),
      fallback: { enabled: chk('fb-on'), provider: $('fb-provider').value, model: val('fb-model'), ollamaUrl: val('ollamaUrl'), baseUrl: val('baseUrl') },
      enabled: chk('aiEnabled'), maxRounds: num('maxRounds') || 8
    },
    behavior: {
      ...S.behavior, defaultMode: $('defaultMode').value, followDistance: num('followDistance') || 3,
      defendOwner: chk('defendOwner'), autoEat: chk('autoEat'), autoArmor: chk('autoArmor'), suggestions: chk('suggestions'),
      suggestionCooldownSec: num('suggestionCooldownSec') || 240, autoTasks: chk('auto-tasks'),
      noPrefixOwner: chk('noPrefixOwner'), ignorePlayers: list('ignorePlayers')
    },
    app: { ...S.app, autoJoin: chk('auto-join') }
  }
}

async function save (resultEl) {
  S = collect()
  const r = await claude.saveSettings(S)
  S = await claude.getSettings()
  updateAiCard()
  const msg = r.restart ? 'Zapisano. Zmieniłeś serwer, nazwę albo konto – kliknij „Wyjdź” i „Dołącz”.' : 'Zapisano – działa od razu.'
  if (resultEl) { $(resultEl).textContent = msg; setTimeout(() => { $(resultEl).textContent = '' }, 6000) } else addLog(msg)
}
$('btn-save-model').onclick = () => save('test-result')
$('btn-save-server').onclick = () => save('ping-result')
$('btn-save-behavior').onclick = () => save('behavior-result')
$('auto-join').onchange = () => save()
$('auto-tasks').onchange = () => save()

// ---------- Ollama ----------
async function refreshModels (selected) {
  const sel = $('ollamaModel')
  const r = await claude.ollamaModels(val('ollamaUrl'))
  sel.innerHTML = ''
  const list = r.ok ? r.models : []
  if (selected && !list.includes(selected)) list.unshift(selected)
  for (const m of list) { const o = document.createElement('option'); o.value = o.textContent = m; sel.appendChild(o) }
  if (selected) sel.value = selected
  if (!r.ok) addLog(r.error, 'WARN')
}
$('btn-refresh-models').onclick = () => refreshModels($('ollamaModel').value)

// ---------- test modelu ----------
async function testModel (out) {
  const s = collect()
  const ai = { ...s.ai, apiKey: (s.ai.keys || {})[s.ai.provider] || '' }
  $(out).textContent = 'Testuję…'
  const r = await claude.testModel(ai)
  $(out).textContent = r.ok ? `✓ działa (${(r.ms / 1000).toFixed(1)} s): ${r.msg}` : `✗ ${r.error}`
}
$('btn-test').onclick = () => testModel('test-result')
$('btn-test-panel').onclick = () => testModel('ai-detail')
$('btn-open-bridge').onclick = () => claude.openBridge()
$('btn-save-skill').onclick = async () => { const p = await claude.saveSkill(); addLog(`Zapisano umiejętność: ${p}`) }
$('btn-test-bridge').onclick = () => testModel('bridge-test')
document.querySelectorAll('[data-url]').forEach(b => { b.onclick = () => claude.openUrl(b.dataset.url) })
document.querySelectorAll('[data-copy-from]').forEach(b => {
  b.onclick = async () => { await claude.copy($(b.dataset.copyFrom).textContent); const t = b.textContent; b.textContent = 'Skopiowano ✓'; setTimeout(() => { b.textContent = t }, 1500) }
})
$('note-form').onsubmit = async (e) => { e.preventDefault(); await save(); $('note-saved').textContent = 'zapisano – działa od następnego zadania'; setTimeout(() => { $('note-saved').textContent = '' }, 4000) }

function updateAiCard () {
  const names = { ollama: 'Lokalny (Ollama)', 'claude-app': 'Aplikacja Claude', anthropic: 'Claude API', openai: 'API OpenAI' }
  $('ai-state').textContent = S.ai.enabled ? names[S.ai.provider] || S.ai.provider : 'AI wyłączone'
  $('ai-detail').textContent = S.ai.provider === 'claude-app' ? 'przez folder-most' : (S.ai.model || '—')
}

// ---------- serwer ----------
async function ping (out) {
  const s = collect()
  const r = await claude.ping(s.server.host, s.server.port)
  showServer(r)
  if (out) $(out).textContent = r.online ? `✓ ${r.version}, graczy: ${r.count}/${r.max}` : `✗ ${r.error}`
}
function showServer (r) {
  $('srv-state').innerHTML = r.online ? '<span class="dot ok"></span>Online' : '<span class="dot bad"></span>Offline'
  $('srv-detail').textContent = r.online ? `${r.version} · ${r.count}/${r.max} graczy${r.players.length ? ': ' + r.players.join(', ') : ''}` : r.error || '—'
}
claude.onServer(showServer)
$('btn-ping').onclick = () => ping()
$('btn-ping2').onclick = () => ping('ping-result')

// ---------- bot ----------
$('btn-start').onclick = () => claude.start()
$('btn-stop').onclick = () => claude.stop()
$('say-form').onsubmit = (e) => { e.preventDefault(); const t = val('say-input'); if (t) { claude.say(t); $('say-input').value = '' } }

const STATE = { offline: ['Offline', 'bad'], watching: ['Czeka na Ciebie', 'warn'], connecting: ['Łączy…', 'warn'], online: ['W grze', 'ok'] }
claude.onStatus(s => {
  const [label, cls] = STATE[s.state] || [s.state, '']
  $('bot-state').innerHTML = `<span class="dot ${cls}"></span>${label}`
  $('side-state').textContent = label
  $('bot-detail').textContent = s.state === 'online'
    ? `❤ ${s.health}/20 · 🍗 ${s.food}/20 · ${s.pos} · ${s.job || 'wolny'} (${s.mode})`
    : s.state === 'watching' ? `Dołączy, gdy ${S ? S.bot.owner : 'właściciel'} wejdzie na serwer` : '—'
  renderTasks(s.tasks || [])
  if (s.bridge) {
    $('bridge-state').innerHTML = s.bridge.online ? '<span class="dot ok"></span>Claude w aplikacji słucha' : '<span class="dot bad"></span>Claude w aplikacji nie słucha'
  }
})

// ---------- lista zadań ----------
let lastTasks = ''
function renderTasks (tasks) {
  const key = JSON.stringify(tasks)
  if (key === lastTasks) return
  lastTasks = key
  const ul = $('task-list')
  ul.innerHTML = ''
  if (!tasks.length) { ul.innerHTML = '<li class="muted">Lista jest pusta.</li>'; return }
  for (const t of tasks) {
    const li = document.createElement('li')
    if (t.failed) li.className = 'failed'
    const span = document.createElement('span')
    span.className = 't'
    span.textContent = t.text + (t.failed ? ' (nie wyszło – spróbuj „Teraz”)' : '')
    const run = document.createElement('button'); run.textContent = 'Teraz'
    run.onclick = async () => { const r = await claude.runTask(t.id); if (!r.ok) addLog(r.error, 'WARN') }
    const del = document.createElement('button'); del.textContent = 'Usuń'
    del.onclick = () => claude.removeTask(t.id)
    li.append(span, run, del)
    ul.appendChild(li)
  }
}
$('task-form').onsubmit = async (e) => { e.preventDefault(); const t = val('task-input'); if (t) { await claude.addTask(t); $('task-input').value = '' } }

$('open-data').onclick = () => claude.openData()
$('open-wizard').onclick = () => openWizard()

// ---------- logowanie Microsoft (konto bota) ----------
let msaUrl = ''
claude.onMsa(m => { msaUrl = m.url; $('msa-code').textContent = m.code; $('msa').classList.add('show') })
$('msa-open').onclick = () => claude.openUrl(msaUrl)
$('msa-close').onclick = () => $('msa').classList.remove('show')

// ---------- kreator pierwszego uruchomienia ----------
let step = 1
function showStep () {
  document.querySelectorAll('.wiz-step').forEach(s => s.classList.toggle('show', Number(s.dataset.step) === step))
  $('wiz-step-label').textContent = `Krok ${step} z 4`
  $('w-back').style.visibility = step === 1 ? 'hidden' : 'visible'
  $('w-next').textContent = step === 4 ? 'Zakończ' : 'Dalej'
  $('w-err').textContent = ''
  if (step === 3) wizModels()
  if (step === 4) $('w-hint').textContent = `${val('w-username') || 'Claude'}, pomoc`
}
async function wizModels () {
  const r = await claude.ollamaModels(S.ai.ollamaUrl)
  const sel = $('w-ollama-model')
  sel.innerHTML = ''
  for (const m of (r.ok ? r.models : [])) { const o = document.createElement('option'); o.value = o.textContent = m; sel.appendChild(o) }
  if (!r.ok || !r.models.length) { const o = document.createElement('option'); o.textContent = r.ok ? 'brak modeli – ollama pull gemma4:12b' : 'Ollama nie działa'; o.value = ''; sel.appendChild(o) }
}
$('w-refresh').onclick = wizModels
$('w-ping').onclick = async () => {
  $('w-ping-res').textContent = 'Sprawdzam…'
  const r = await claude.ping(val('w-host'), num('w-port') || 25565)
  $('w-ping-res').textContent = r.online ? `✓ ${r.version}, graczy: ${r.count}/${r.max}` : `✗ ${r.error}`
}
$('w-back').onclick = () => { if (step > 1) { step--; showStep() } }
$('w-next').onclick = async () => {
  if (step === 1 && !/^[A-Za-z0-9_]{3,16}$/.test(val('w-owner'))) return ($('w-err').textContent = 'Wpisz swój nick (3–16 znaków: litery, cyfry, _).')
  if (step === 1 && !/^[A-Za-z0-9_]{3,16}$/.test(val('w-username'))) return ($('w-err').textContent = 'Nazwa bota: 3–16 znaków (litery, cyfry, _).')
  if (step === 2 && !val('w-host')) return ($('w-err').textContent = 'Wpisz adres serwera.')
  if (step < 4) { step++; showStep(); return }
  const prov = document.querySelector('input[name=w-provider]:checked').value
  S = {
    ...S,
    server: { ...S.server, host: val('w-host'), port: num('w-port') || 25565, version: 'auto' },
    bot: { ...S.bot, owner: val('w-owner'), username: val('w-username'), auth: $('w-auth').value },
    ai: prov === 'later' ? S.ai : { ...S.ai, provider: prov, model: prov === 'ollama' ? ($('w-ollama-model').value || S.ai.model) : 'claude (aplikacja)', models: { ...(S.ai.models || {}), ollama: $('w-ollama-model').value || (S.ai.models || {}).ollama } },
    app: { ...S.app, autoJoin: $('w-auto').checked, configured: true }
  }
  await claude.saveSettings(S)
  S = await claude.getSettings()
  fill()
  $('wizard').classList.remove('show')
  ping()
}
function openWizard () {
  $('w-owner').value = S.bot.owner || ''
  $('w-username').value = S.bot.username || 'Claude'
  $('w-host').value = S.server.host || ''
  $('w-port').value = S.server.port || 25565
  $('w-auth').value = S.bot.auth || 'offline'
  step = 1; showStep()
  $('wizard').classList.add('show')
}

// ---------- start ----------
;(async () => {
  S = await claude.getSettings()
  fill()
  if (!S.app.configured || !S.bot.owner || !S.server.host) openWizard() // przy pierwszym uruchomieniu trzeba skonfigurować
  else ping()
})()
