'use strict'
// Mózg: jedna kolejka priorytetów. Odruch (100) > Twoje polecenie (50) > zadanie AI / sugestia (40) > zajęcie w wolnym czasie (10).
// Odruch przerywa bieżącą pracę, a po nim bot sam do niej wraca.

const { CancelToken, invCounts, fmtPos, sleep } = require('./util')
const { SKILLS, equipBestArmor } = require('./skills')
const instincts = require('./instincts')
const needs = require('./needs')
const llm = require('./llm')
const chat = require('./chat')

const P = { INSTINCT: 100, COMMAND: 50, TASK: 40, IDLE: 10 }

class Brain {
  constructor (bot, cfg, memory, log) {
    Object.assign(this, { bot, cfg, memory, log })
    this.mode = cfg.behavior.defaultMode || 'follow' // follow | stay | free
    this.leader = cfg.bot.owner                      // za kim idzie i komu pomaga w wolnym czasie
    this.job = null
    this.interrupted = null
    this.pending = null          // sugestia czekająca na „tak/nie”
    this.suggested = {}          // id potrzeby -> czas ostatniej sugestii
    this.lastSuggestAt = 0
    this.chatQueue = []
    this.timers = []
  }

  // ---------- czat ----------
  say (text) {
    if (!text) return
    for (const part of String(text).match(/.{1,240}(\s|$)/g) || []) this.chatQueue.push(part.trim())
  }

  _flushChat () {
    const msg = this.chatQueue.shift()
    if (msg) { try { this.bot.chat(msg) } catch (e) { this.log.warn('czat:', e.message) } }
  }

  ctx (token, requester = this.leader) {
    return { bot: this.bot, cfg: this.cfg, memory: this.memory, log: this.log, say: (t) => this.say(t), token, requester }
  }

  // ---------- zarządzanie zadaniami ----------
  run (desc) { // desc: { name, priority, fn(ctx), quiet, onDone }
    if (this.job && this.job.priority > desc.priority) return false
    if (this.job) this.cancel(desc.priority >= P.INSTINCT ? 'przerwane przez odruch' : 'zastąpione nowym zadaniem')
    const token = new CancelToken()
    const job = { ...desc, token, started: Date.now() }
    this.job = job
    this.log.info(`▶ ${desc.name}`)
    Promise.resolve()
      .then(() => desc.fn(this.ctx(token, desc.requester || this.leader)))
      .then((res) => {
        if (!desc.quiet && res) this.say(typeof res === 'string' ? cap(res) : res.text)
        this.log.info(`✔ ${desc.name}: ${typeof res === 'string' ? res : JSON.stringify(res)}`)
      })
      .catch((e) => {
        if (e.cancelled) { this.log.info(`■ ${desc.name}: ${e.message}`); return }
        this.log.warn(`✗ ${desc.name}: ${e.message}`)
        if (!desc.quietErrors) this.say(`Nie wyszło: ${e.message}`)
      })
      .finally(() => {
        if (this.job === job) {
          this.job = null
          this._stopMoving()
          // po odruchu wracamy do przerwanego zadania
          if (desc.priority >= P.INSTINCT && this.interrupted) {
            const back = this.interrupted
            this.interrupted = null
            setTimeout(() => { if (!this.job) this.run(back) }, 300)
          }
        }
      })
    return true
  }

  cancel (reason = 'przerwano') {
    if (!this.job) return
    this.job.token.cancel(reason)
    this._stopMoving()
    if (this.bot.targetDigBlock) this.bot.stopDigging()
  }

  _stopMoving () {
    try { this.bot.pathfinder.stop(); this.bot.pathfinder.setGoal(null); this.bot.clearControlStates() } catch (e) {}
  }

  skillJob (skill, args, priority = P.COMMAND, opts = {}) {
    return { name: `${skill} ${JSON.stringify(args)}`, priority, fn: (ctx) => SKILLS[skill](ctx, args), ...opts }
  }

  aiJob (task, requester) {
    return {
      name: `AI (${requester}): ${task}`,
      priority: P.TASK,
      requester,
      fn: async (ctx) => {
        if (!this.cfg.ai.enabled) throw new Error('AI jest wyłączone w config.json')
        const r = await llm.runTask(ctx, task, SKILLS, (m) => this.log.info(m))
        return r.text
      }
    }
  }

  // ---------- pętle ----------
  start () {
    const every = (ms, fn) => this.timers.push(setInterval(() => { try { fn() } catch (e) { this.log.error(e) } }, ms))
    every(1300, () => this._flushChat())
    every(250, () => this._instinctTick())
    every(2000, () => this._idleTick())
    every(5000, () => { if (this.cfg.behavior.autoArmor && !this.job) equipBestArmor(this.bot) })
    every(20000, () => this._suggestTick())
  }

  stop () { this.timers.forEach(clearInterval); this.timers = []; this.cancel('koniec') }

  _instinctTick () {
    if (!this.bot.entity || (this.job && this.job.priority >= P.INSTINCT)) return
    const reflex = instincts.check(this.ctx(new CancelToken()))
    if (!reflex) return
    if (!reflex.urgent && this.job && this.job.priority >= P.COMMAND) return // jedzenie poczeka na koniec polecenia
    if (this.job && this.job.priority >= P.TASK) this.interrupted = { ...this.job, token: undefined }
    this.run({ name: `odruch: ${reflex.name}`, priority: P.INSTINCT, fn: () => reflex.run(), quiet: true, quietErrors: true })
  }

  // Zadanie z listy: model je planuje i wykonuje; udane znika z listy, po 2 porażkach zostaje oznaczone.
  runTodo (t, priority = P.TASK) {
    return this.run({
      name: `Lista: ${t.text}`,
      priority,
      requester: this.cfg.bot.owner,
      fn: async (ctx) => {
        if (!this.cfg.ai.enabled) throw new Error('AI jest wyłączone')
        const r = await llm.runTask(ctx, t.text, SKILLS, (m) => this.log.info(m))
        if (r.ok) { this.memory.doneTodo(t.id); return `Zrobione z listy: ${t.text}` }
        t.attempts = (t.attempts || 0) + 1
        if (t.attempts >= 2) t.failed = true
        this.memory.save()
        throw new Error(`${t.text} – ${r.text}`)
      }
    })
  }

  _idleTick () {
    if (this.job || !this.bot.entity) return
    if (this.cfg.behavior.autoTasks && this.cfg.ai.enabled && Date.now() - (this._lastTodo || 0) > 15000) {
      const t = this.memory.data.todo.find(x => !x.failed)
      if (t) { this._lastTodo = Date.now(); this.runTodo(t); return }
    }
    if (this.mode === 'follow') {
      this.run({ ...this.skillJob('follow', {}, P.IDLE), name: 'idę za Tobą', quiet: true, quietErrors: true })
    } else if (this.mode === 'free') {
      this.run({ ...this.skillJob('pickup', {}, P.IDLE), quiet: true, quietErrors: true })
    }
  }

  _suggestTick () {
    if (!this.cfg.behavior.suggestions || this.pending || !this.bot.entity) return
    if (this.job && this.job.priority >= P.TASK) return
    const cooldown = (this.cfg.behavior.suggestionCooldownSec || 240) * 1000
    if (Date.now() - this.lastSuggestAt < cooldown) return
    const top = needs.assess(this.ctx(new CancelToken()))
      .find(n => n.score >= 0.5 && Date.now() - (this.suggested[n.id] || 0) > 10 * 60 * 1000)
    if (!top) return
    this.suggested[top.id] = this.lastSuggestAt = Date.now()
    if (top.job) {
      this.pending = { ...top, expires: Date.now() + 90000 }
      this.say(`${top.text} (tak/nie)`)
    } else this.say(top.text)
  }

  // ---------- polecenia z czatu ----------
  onChat (username, message) {
    if (username === this.bot.username) return
    const isOwner = username === this.cfg.bot.owner
    const ignored = (this.cfg.behavior.ignorePlayers || []).map(s => s.toLowerCase())
    if (ignored.includes(username.toLowerCase())) return // np. inne boty na serwerze
    if (!isOwner && !this.cfg.bot.obeyOthers) return
    if (!this.bot.players[username]) return // tylko prawdziwi gracze z serwera (nie komunikaty systemowe)
    // imię bota + przezwiska (np. „Klaudek”, „bot”) + prefiks „!”; dłuższe najpierw, żeby „claudek” nie zostało ucięte do „claude”
    const prefixes = [this.bot.username, this.cfg.bot.username, ...(this.cfg.bot.aliases || []), ...(this.cfg.behavior.chatPrefix || ['!'])]
      .filter(Boolean).map(p => String(p).trim().toLowerCase()).filter(Boolean)
    const sorted = [...new Set(prefixes)].sort((a, b) => b.length - a.length)
    const cmd = chat.parse(message, sorted, { noPrefix: isOwner && this.cfg.behavior.noPrefixOwner })
    if (!cmd) return
    this.log.info(`<${username}> ${message} → ${cmd.type}`)
    switch (cmd.type) {
      case 'stop':
        this.mode = 'stay'
        this.interrupted = null
        this.cancel('zatrzymano')
        return this.say('Stoję. Napisz „Claude, za mną”, żebym znowu szedł.')
      case 'mode':
        this.mode = cmd.mode
        if (cmd.mode === 'follow') this.leader = username
        this.cancel('zmiana trybu')
        return this.say(cmd.mode === 'follow' ? `Idę za Tobą, ${username}.` : 'Dobra, robię swoje w pobliżu.')
      case 'guard':
        if (!isOwner) return this.say(`Tryb obrony zmienia tylko ${this.cfg.bot.owner}.`)
        this.cfg.behavior.defendOwner = cmd.on
        return this.say(cmd.on ? 'Pilnuję Cię przed potworami.' : 'Nie będę Cię już bronić.')
      case 'skill':
        if (cmd.skill === 'come') this.mode = 'stay'
        this.interrupted = null
        if (!this.run({ ...this.skillJob(cmd.skill, cmd.args), requester: username })) this.say('Chwila, najpierw muszę się obronić.')
        return
      case 'ai':
        this.interrupted = null
        this.say(isOwner ? 'Już się za to biorę.' : `Jasne, ${username}, już się biorę.`)
        this.run(this.aiJob(cmd.task, username))
        return
      case 'answer':
        if (!this.pending || Date.now() > this.pending.expires) return
        if (cmd.yes) this.run({ ...this.skillJob(this.pending.job.skill, this.pending.job.args, P.TASK), requester: username })
        else this.say('Okej, nie.')
        this.pending = null
        return
      case 'todo':
        this.memory.addTodo(cmd.add)
        return this.say(`Dopisane do listy (${this.memory.data.todo.length}).`)
      case 'info':
        return this.say(this.info(cmd.what))
    }
  }

  info (what) {
    const bot = this.bot
    if (what === 'help') return chat.HELP
    if (what === 'hello') return 'Jestem! Napisz „Claude, pomoc”, żeby zobaczyć, co umiem.'
    if (what === 'inventory') {
      const inv = Object.entries(invCounts(bot)).map(([k, v]) => `${v} ${k}`)
      return inv.length ? `Mam: ${inv.join(', ')}` : 'Mam pusty ekwipunek.'
    }
    if (what === 'todo') {
      const t = this.memory.data.todo
      return t.length ? 'Lista: ' + t.map((x, i) => `${i + 1}. ${x.text}`).join(' | ') : 'Lista jest pusta.'
    }
    if (what === 'suggest') {
      const top = needs.assess(this.ctx(new CancelToken())).slice(0, 2)
      if (!top.length) return 'Wszystko gra. Może poszukamy żelaza albo rozbudujemy bazę?'
      const withJob = top.find(n => n.job)
      if (withJob) this.pending = { ...withJob, expires: Date.now() + 90000 }
      return top.map(n => n.text).join(' ') + (withJob ? ' (tak/nie)' : '')
    }
    return `Życie ${Math.round(bot.health)}/20, jedzenie ${Math.round(bot.food)}/20, jestem na ${fmtPos(bot.entity.position)}. ` +
      (this.job ? `Robię: ${this.job.name}.` : 'Nic nie robię.') + ` Tryb: ${this.mode}.`
  }
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.')

module.exports = { Brain, P }
