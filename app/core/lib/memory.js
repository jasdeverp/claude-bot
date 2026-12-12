'use strict'
// Trwała pamięć bota (data/memory.json): miejsca, łóżka, skrzynie, notatki, lista zadań, miejsce śmierci.

const path = require('path')
const { loadJson, saveJson, fmtPos } = require('./util')

const FILE = path.join(process.env.CLAUDE_BOT_DATA || path.join(__dirname, '..', 'data'), 'memory.json')

class Memory {
  constructor () {
    this.data = Object.assign({ places: {}, beds: [], chests: [], notes: [], todo: [], lastDeath: null }, loadJson(FILE, {}))
    this._timer = null
  }

  save () { // zapis z opóźnieniem, żeby nie pisać na dysk przy każdej drobnej zmianie
    clearTimeout(this._timer)
    this._timer = setTimeout(() => saveJson(FILE, this.data), 500)
  }

  flush () { clearTimeout(this._timer); saveJson(FILE, this.data) }

  setPlace (name, pos) {
    this.data.places[name.toLowerCase()] = { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) }
    this.save()
  }

  getPlace (name) { return this.data.places[String(name).toLowerCase()] || null }

  rememberPos (list, pos, extra = {}) {
    const key = `${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`
    const arr = this.data[list]
    if (!arr.find(e => e.key === key)) { arr.push({ key, x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z), ...extra }); this.save() }
  }

  forgetPos (list, pos) {
    const key = `${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`
    this.data[list] = this.data[list].filter(e => e.key !== key)
    this.save()
  }

  addNote (text) { this.data.notes.push(text); this.data.notes = this.data.notes.slice(-30); this.save() }
  addTodo (text) { const t = { id: Date.now() + Math.floor(Math.random() * 1000), text: String(text).slice(0, 300) }; this.data.todo.push(t); this.save(); return t }
  resetTodo (id) { const t = this.data.todo.find(x => String(x.id) === String(id)); if (t) { delete t.failed; t.attempts = 0; this.save() } return t }
  doneTodo (id) { this.data.todo = this.data.todo.filter(t => String(t.id) !== String(id)); this.save() }

  summary () { // krótko dla modelu AI
    const places = Object.entries(this.data.places).map(([k, p]) => `${k}: ${fmtPos(p)}`).join('; ') || 'brak'
    return {
      places,
      beds: this.data.beds.length,
      chests: this.data.chests.length,
      notes: this.data.notes.slice(-8),
      todo: this.data.todo.map(t => t.text)
    }
  }
}

module.exports = Memory
