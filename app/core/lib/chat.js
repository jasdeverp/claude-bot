'use strict'
// Rozpoznawanie poleceń z czatu (po polsku). Zwraca { type, ... } albo null.
// Polecenie musi zaczynać się od prefiksu ("claude", "!"), żeby bot nie reagował na zwykłą rozmowę.

const { stripPl } = require('./knowledge')

function stripPrefix (text, prefixes) {
  const t = text.trim()
  const low = stripPl(t)
  for (const p of prefixes) {
    const pl = stripPl(p)
    if (low.startsWith(pl)) return t.slice(p.length).replace(/^[\s,:!.-]+/, '').trim()
  }
  return null
}

const num = (s, def) => (s && /\d+/.test(s) ? Number(s.match(/\d+/)[0]) : def)

// Kolejność ma znaczenie: od najbardziej konkretnych.
const RULES = [
  [/^(stop|stoj|czekaj|zostan|stac|anuluj)\b/, () => ({ type: 'stop' })],
  [/^(za mna|chodz za mna|idz za mna|follow)\b/, () => ({ type: 'mode', mode: 'follow' })],
  [/^(chodz|przyjdz|do mnie|tutaj)\b/, () => ({ type: 'skill', skill: 'come', args: {} })],
  [/^(rob swoje|badz wolny|swobodnie)\b/, () => ({ type: 'mode', mode: 'free' })],
  [/^(pilnuj|bron mnie|ochraniaj)\b/, () => ({ type: 'guard', on: true })],
  [/^(nie pilnuj|nie bron)\b/, () => ({ type: 'guard', on: false })],
  [/^(jedz|zjedz)\b/, () => ({ type: 'skill', skill: 'eat', args: {} })],
  [/^(spij|idz spac|do lozka)\b/, () => ({ type: 'skill', skill: 'sleep', args: {} })],
  [/^(zbierz|pozbieraj) (przedmioty|rzeczy|itemy)\b/, () => ({ type: 'skill', skill: 'pickup', args: {} })],
  [/^(zbierz|zetnij|nazbieraj) ?(\d+)? ?(drewn\w*|drzew\w*|klod\w*)\b/, (m) => ({ type: 'skill', skill: 'collect', args: { block: '*_log', count: num(m[2], 8) } })],
  [/^(wykop|kop|zbierz|nakop) ?(\d+)? (.+)$/, (m) => ({ type: 'skill', skill: 'collect', args: { block: m[3], count: num(m[2], 8) } })],
  [/^(zrob|scraftuj|craftuj|wytworz) ?(\d+)? (.+)$/, (m) => ({ type: 'skill', skill: 'craft', args: { item: m[3], count: num(m[2], 1) } })],
  [/^(przetop|upiecz|wypal) ?(\d+)? (.+)$/, (m) => ({ type: 'skill', skill: 'smelt', args: { item: m[3], count: num(m[2], 64) } })],
  [/^daj (mi )?(\d+ )?(.+)$/, (m) => ({ type: 'skill', skill: 'give', args: { item: m[3], count: num(m[2], 0) || undefined } })],
  [/^(odloz|schowaj)( do skrzyni)?( .+)?$/, (m) => ({ type: 'skill', skill: 'deposit', args: m[3] ? { item: m[3].trim() } : {} })],
  [/^(wez|wyjmij) (ze skrzyni )?(\d+ )?(.+)$/, (m) => ({ type: 'skill', skill: 'withdraw', args: { item: m[4], count: num(m[3], 64) } })],
  [/^(zaatakuj|zabij) (.+)$/, (m) => ({ type: 'skill', skill: 'attack', args: { mob: m[2].trim().replace(/\s+/g, '_') } })],
  [/^(tu jest baza|to jest baza)\b/, () => ({ type: 'skill', skill: 'remember', args: { name: 'baza' } })],
  [/^zapamietaj (to miejsce |tu )?jako (.+)$/, (m) => ({ type: 'skill', skill: 'remember', args: { name: m[2].trim() } })],
  [/^(wracaj do bazy|do bazy)\b/, () => ({ type: 'skill', skill: 'goto', args: { place: 'baza' } })],
  [/^idz do (\-?\d+) (\-?\d+) (\-?\d+)$/, (m) => ({ type: 'skill', skill: 'goto', args: { x: +m[1], y: +m[2], z: +m[3] } })],
  [/^idz do (.+)$/, (m) => ({ type: 'skill', skill: 'goto', args: { place: m[1].trim() } })],
  [/^(co masz|ekwipunek|inwentarz|eq)\b/, () => ({ type: 'info', what: 'inventory' })],
  [/^(status|jak sie masz|co robisz|gdzie jestes)\b/, () => ({ type: 'info', what: 'status' })],
  [/^(co proponujesz|co robimy|sugestie|pomysly)\b/, () => ({ type: 'info', what: 'suggest' })],
  [/^dodaj do listy:? (.+)$/, (m) => ({ type: 'todo', add: m[1] })],
  [/^(lista|zadania|todo)\b/, () => ({ type: 'info', what: 'todo' })],
  [/^(pomoc|help|co umiesz)\b/, () => ({ type: 'info', what: 'help' })],
  [/^(tak|ok|dobra|jasne|zrob to)$/, () => ({ type: 'answer', yes: true })],
  [/^(nie|nie trzeba|zostaw)$/, () => ({ type: 'answer', yes: false })]
]

// opts.noPrefix: wiadomość bez imienia też jest poleceniem (np. właściciel rozmawia z botem „tak o”)
function parse (rawText, prefixes, opts = {}) {
  let body = stripPrefix(rawText, prefixes)
  if (body === null && opts.noPrefix && rawText.trim().length > 1) {
    const t0 = stripPl(rawText.trim())
    if (!/^(tak|nie)$/.test(t0)) body = rawText.trim()
  }
  if (body === null) {
    // „tak/nie” na pytanie bota działa bez prefiksu
    const t = stripPl(rawText.trim())
    if (/^(tak|nie)$/.test(t)) return { type: 'answer', yes: t === 'tak' }
    return null
  }
  if (!body) return { type: 'info', what: 'hello' }
  const t = stripPl(body).replace(/[.!?]+$/, '')
  for (const [re, fn] of RULES) {
    const m = t.match(re)
    if (m) {
      // w argumentach zachowaj oryginalny tekst (polskie znaki), tłumaczy je translateItem
      return fn(m, body)
    }
  }
  return { type: 'ai', task: body } // reszta trafia do modelu AI
}

const HELP = 'Polecenia (zacznij od "Claude" albo "!"): za mną, chodź, stój, pilnuj, jedz, śpij, zbierz 10 drewna, wykop 5 węgla, zrób kamienny kilof, przetop żelazo, daj mi chleb, odłóż do skrzyni, tu jest baza, wracaj do bazy, co masz, status, co proponujesz. Resztę rozumie AI, np. "Claude, zbuduj mały schron".'

module.exports = { parse, stripPrefix, HELP }
