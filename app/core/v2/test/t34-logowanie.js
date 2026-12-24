'use strict'
// 3.9: serwery z /register i /login – bot sam wpisuje hasło z ustawień, tylko na prośbę serwera i tylko raz.
const assert = require('assert')
const EventEmitter = require('events')
const { authAsk, autoLogin } = require('../../runner')
let ok = 0
const T = (name, fn) => { try { fn(); ok++; console.log('✓ ' + name) } catch (e) { console.log('✗ ' + name + ': ' + e.message); process.exitCode = 1 } }
const make = (pass, now) => {
  const bot = new EventEmitter(); bot.sent = []; bot.logs = []; bot.chat = (t) => bot.sent.push(t)
  autoLogin(bot, () => pass, (m) => bot.logs.push(m), now)
  bot.say = (t, pos = 'system') => bot.emit('messagestr', t, pos)
  return bot
}
T('rozpoznaje prośby, a adresy i inne komendy pomija', () => {
  assert.deepStrictEqual(authAsk('Please, register to the server with the command: /register <password> <ConfirmPassword>'), { kind: 'register', cmd: 'register' })
  assert.deepStrictEqual(authAsk('Zaloguj się: /login hasło'), { kind: 'login', cmd: 'login' })
  assert.deepStrictEqual(authAsk('Użyj /zarejestruj haslo haslo'), { kind: 'register', cmd: 'zarejestruj' })
  for (const t of ['Zapraszamy na discord.com/register', 'Wpisz /lobby albo /regulamin', 'Witaj!']) assert.strictEqual(authAsk(t), null, t)
})
T('rejestracja, potem logowanie – każde tylko raz', () => {
  const b = make('tajne1')
  b.say('Zarejestruj się: /register haslo powtorz_haslo'); b.say('/register <hasło> <hasło>')
  b.say('Teraz /login <hasło>'); b.say('/login <hasło>')
  assert.deepStrictEqual(b.sent, ['/register tajne1 tajne1', '/login tajne1'])
  assert(!b.logs.join(' ').includes('tajne1'), 'hasło nie trafia do dziennika')
})
T('czat graczy i pasek akcji po czasie nic nie wywołują', () => {
  let t = 0; const b = make('tajne1', () => t)
  b.say('<Ktos> wpisz /login', 'chat'); t = 10 * 60000; b.say('/login <hasło>')
  assert.deepStrictEqual(b.sent, [])
})
T('bez hasła albo ze spacją – tylko podpowiedź', () => {
  for (const pass of ['', 'ma spacje']) {
    const b = make(pass); b.say('/login <hasło>')
    assert.deepStrictEqual(b.sent, []); assert(/Ustawienia → Serwer/.test(b.logs[0]))
  }
})
console.log(ok + '/4')
