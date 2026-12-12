'use strict'
// Sterownik bota dla aplikacji (i dla trybu z terminala).
// Uruchamia/zatrzymuje bota, a w trybie „auto” sam dołącza, gdy właściciel wejdzie na serwer, i wychodzi, gdy on wyjdzie.

const EventEmitter = require('events')
const mineflayer = require('mineflayer')
const mc = require('minecraft-protocol')
const { pathfinder } = require('mineflayer-pathfinder')
const log = require('./lib/log')
const Memory = require('./lib/memory')
const { Brain } = require('./lib/brain')
const { initMovements } = require('./lib/skills')
const { fmtPos } = require('./lib/util')

const path = require('path')
const OWNER_GONE_MS = 60000 // tyle czeka po wyjściu właściciela, zanim wyjdzie

async function pingServer (host, port) {
  try {
    const r = await mc.ping({ host, port, closeTimeout: 4000 })
    const names = (r.players && r.players.sample ? r.players.sample : []).map(p => p.name)
    const motd = typeof r.description === 'string' ? r.description : (r.description && (r.description.text || '')) || ''
    return { online: true, version: r.version && r.version.name, players: names, count: r.players ? r.players.online : names.length, max: r.players ? r.players.max : 0, motd }
  } catch (e) {
    return { online: false, error: e.code === 'ECONNREFUSED' ? 'serwer nie odpowiada' : e.message }
  }
}

class BotRunner extends EventEmitter {
  constructor (getCfg) {
    super()
    this.getCfg = getCfg            // funkcja: zawsze aktualne ustawienia z aplikacji
    this.memory = new Memory()
    this.bot = null
    this.brain = null
    this.wanted = false             // czy użytkownik chce, żeby bot był w grze
    this.auto = false
    this.state = 'offline'          // offline | watching | connecting | online
    this.reconnectDelay = 5000
    this._watchTimer = null
    this._ownerGoneTimer = null
    this._statusTimer = setInterval(() => this._emitStatus(), 2000)
  }

  _setState (s) { this.state = s; this._emitStatus() }

  _emitStatus () {
    const b = this.bot
    const info = { state: this.state, auto: this.auto, tasks: this.memory.data.todo, bridge: require('./lib/llm').bridgeStatus(this.getCfg().ai) }
    if (b && b.entity && this.state === 'online') {
      Object.assign(info, {
        pos: fmtPos(b.entity.position), health: Math.round(b.health || 0), food: Math.round(b.food || 0),
        job: this.brain && this.brain.job ? this.brain.job.name : null, mode: this.brain ? this.brain.mode : null,
        players: Object.keys(b.players)
      })
    }
    this.emit('status', info)
  }

  // ---------- ręcznie ----------
  start () { this.wanted = true; if (!this.bot) this._connect() }

  stop (reason = 'zatrzymano') {
    this.wanted = false
    clearTimeout(this._ownerGoneTimer)
    this._disconnect(reason)
    this._setState(this.auto ? 'watching' : 'offline')
  }

  say (text) { if (this.brain && text) this.brain.say(text) }

  // ---------- lista zadań ----------
  addTask (text) { const t = this.memory.addTodo(text); this._emitStatus(); return t }
  removeTask (id) { this.memory.doneTodo(id); this._emitStatus() }
  runTaskNow (id) {
    const t = this.memory.resetTodo(id)
    if (!t) return { ok: false, error: 'nie ma takiego zadania' }
    if (!this.brain || this.state !== 'online') return { ok: false, error: 'bot nie jest w grze' }
    this.brain.runTodo(t, 50)
    return { ok: true }
  }

  // ---------- automat: dołącz, gdy właściciel jest na serwerze ----------
  setAuto (on) {
    this.auto = on
    clearInterval(this._watchTimer)
    if (on) {
      this._watchTimer = setInterval(() => this._watch(), 10000)
      this._watch()
      if (!this.bot) this._setState('watching')
    } else if (!this.bot) this._setState('offline')
  }

  async _watch () {
    if (this.bot || !this.auto) return
    const cfg = this.getCfg()
    const s = await pingServer(cfg.server.host, cfg.server.port)
    this.emit('server', s)
    if (s.online && s.players.includes(cfg.bot.owner)) {
      log.info(`${cfg.bot.owner} jest na serwerze – dołączam.`)
      this.wanted = true
      this._connect()
    }
  }

  // ---------- połączenie ----------
  _connect () {
    const cfg = this.getCfg()
    this._setState('connecting')
    log.info(`Łączę z ${cfg.server.host}:${cfg.server.port} (MC ${cfg.server.version}) jako ${cfg.bot.username}…`)
    if (!cfg.server.host) { log.warn('Nie ustawiono adresu serwera.'); this.wanted = false; this._setState('offline'); return }
    const microsoft = cfg.bot.auth === 'microsoft'
    const bot = mineflayer.createBot({
      host: cfg.server.host,            // IP albo domena – rekordy SRV też działają
      port: Number(cfg.server.port) || 25565,
      username: cfg.bot.username,
      version: !cfg.server.version || cfg.server.version === 'auto' ? false : cfg.server.version,
      auth: microsoft ? 'microsoft' : 'offline',
      profilesFolder: path.join(process.env.CLAUDE_BOT_DATA || path.join(__dirname, 'data'), 'konta'),
      onMsaCode: (data) => {           // logowanie kontem Microsoft: kod do wpisania na stronie
        log.info(`Zaloguj konto bota: wejdź na ${data.verification_uri} i wpisz kod ${data.user_code}`)
        this.emit('msa', { code: data.user_code, url: data.verification_uri })
      },
      checkTimeoutInterval: 60000,
      logErrors: false
    })
    this.bot = bot
    bot.loadPlugin(pathfinder)
    // Mózg czyta ustawienia „na żywo”: zmiana modelu, notatki sesji czy zachowania działa od razu, bez ponownego łączenia.
    const live = new Proxy({}, { get: (_, k) => this.getCfg()[k], set: (_, k, v) => { this.getCfg()[k] = v; return true } })
    const brain = new Brain(bot, live, this.memory, log)
    this.brain = brain
    let diedAt = null

    bot.once('spawn', () => {
      initMovements(bot)
      brain.start()
      this.reconnectDelay = 5000
      this._setState('online')
      log.info(`W grze na ${fmtPos(bot.entity.position)}. Model: ${cfg.ai.provider || 'ollama'} / ${cfg.ai.model}`)
      brain.say(`Cześć! Jestem ${cfg.bot.username}. Napisz „Claude, pomoc”.`)
    })

    bot.on('chat', (username, message) => { this.emit('chat', { username, message }); brain.onChat(username, message) })
    bot.on('whisper', (username, message) => brain.onChat(username, `claude ${message}`))

    // właściciel wyszedł -> w trybie auto po minucie wychodzimy
    bot.on('playerLeft', (p) => {
      if (!this.auto || p.username !== cfg.bot.owner) return
      clearTimeout(this._ownerGoneTimer)
      this._ownerGoneTimer = setTimeout(() => {
        if (!bot.players[cfg.bot.owner]) { log.info('Właściciel wyszedł – wychodzę.'); this.wanted = false; this._disconnect('właściciel wyszedł') }
      }, OWNER_GONE_MS)
    })
    bot.on('playerJoined', (p) => { if (p.username === cfg.bot.owner) clearTimeout(this._ownerGoneTimer) })

    bot.on('death', () => {
      diedAt = bot.entity && bot.entity.position.clone()
      this.memory.data.lastDeath = diedAt && { x: Math.round(diedAt.x), y: Math.round(diedAt.y), z: Math.round(diedAt.z) }
      this.memory.save()
      brain.cancel('śmierć')
      log.warn(`Zginąłem na ${fmtPos(diedAt)}`)
    })
    bot.on('respawn', () => {
      if (!diedAt) return
      brain.pending = { id: 'death', text: '', job: { skill: 'recover', args: {} }, expires: Date.now() + 120000 }
      brain.say(`Zginąłem na ${fmtPos(this.memory.data.lastDeath)}. Iść po moje rzeczy? (tak/nie)`)
      diedAt = null
    })

    bot.on('kicked', (reason) => {
      const text = typeof reason === 'string' ? reason : JSON.stringify(reason)
      log.warn('Wyrzucono:', text)
      if (/verify|authenticat|premium|Failed to log in/i.test(text) && !microsoft) log.warn('Ten serwer wymaga konta Minecraft. Ustaw „Konto bota: Microsoft” (bot potrzebuje własnego, kupionego konta).')
      if (/outdated|version|incompatible/i.test(text)) log.warn('Niezgodna wersja – ustaw wersję „automatycznie” albo taką jak na serwerze.')
    })
    bot.on('error', (err) => {
      log.error(err.message)
      if (err.code === 'ECONNREFUSED') log.warn(`Serwer ${cfg.server.host}:${cfg.server.port} nie odpowiada – sprawdź adres i czy serwer działa.`)
      if (err.code === 'ENOTFOUND') log.warn(`Nie ma takiego adresu: ${cfg.server.host} – sprawdź pisownię.`)
      if (/unsupported|not supported/i.test(err.message)) log.warn('Bot obsługuje Minecrafta od 1.8 do 26.1.x.')
    })
    bot.on('end', (reason) => {
      brain.stop()
      this.memory.flush()
      if (this.bot === bot) { this.bot = null; this.brain = null }
      clearTimeout(this._ownerGoneTimer)
      if (this.wanted) {
        log.warn(`Rozłączono (${reason}). Ponowne łączenie za ${this.reconnectDelay / 1000} s…`)
        this._setState('connecting')
        setTimeout(() => { if (this.wanted && !this.bot) this._connect() }, this.reconnectDelay)
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60000)
      } else {
        log.info(`Bot wyszedł z serwera (${reason}).`)
        this._setState(this.auto ? 'watching' : 'offline')
      }
    })
  }

  _disconnect (reason) {
    const bot = this.bot
    if (!bot) return
    try { this.brain && this.brain.stop() } catch (e) {}
    try { bot.quit(reason) } catch (e) { try { bot.end(reason) } catch (e2) {} }
  }

  dispose () {
    clearInterval(this._statusTimer)
    clearInterval(this._watchTimer)
    this.stop('zamknięto aplikację')
    this.memory.flush()
  }
}

module.exports = { BotRunner, pingServer }
