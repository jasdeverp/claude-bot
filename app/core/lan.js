'use strict'
// ŚWIATY LAN: gra z „Otwórz w sieci LAN” rozgłasza co ~1,5 s na 224.0.2.60:4445 wiadomość
// „[MOTD]Gracz - Świat[/MOTD][AD]port[/AD]”. Port jest losowy przy każdym otwarciu, więc szukamy go na bieżąco.
const dgram = require('dgram')

const GROUP = '224.0.2.60'
const PORT = 4445

/** Słuchaj przez ms milisekund; zwraca listę światów [{motd, host, port, seen}]. */
function scan (ms = 3500) {
  return new Promise((resolve) => {
    const found = new Map()
    let sock
    const done = () => { try { sock.close() } catch (e) {} resolve([...found.values()]) }
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      sock.on('error', () => done())
      sock.on('message', (msg, rinfo) => {
        const s = msg.toString('utf8')
        const motd = (s.match(/\[MOTD\](.*?)\[\/MOTD\]/) || [])[1]
        const port = Number((s.match(/\[AD\](\d+)\[\/AD\]/) || [])[1])
        if (!port) return
        const host = rinfo.address
        found.set(host + ':' + port, { motd: motd || 'Świat LAN', host, port, seen: Date.now() })
      })
      sock.bind(PORT, () => {
        try { sock.addMembership(GROUP) } catch (e) {}
        setTimeout(done, ms)
      })
    } catch (e) { resolve([]) }
  })
}

/** Wybierz świat: najpierw ten, którego opis zawiera nick właściciela („Piotrek - Nowy świat”), potem pierwszy. */
function pick (worlds, owner) {
  if (!worlds.length) return null
  const o = String(owner || '').toLowerCase()
  return (o && worlds.find(w => w.motd.toLowerCase().includes(o))) || worlds[0]
}

module.exports = { scan, pick }
