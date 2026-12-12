'use strict'
// Domyślne ustawienia (aplikacja zapisuje własne w ~/Library/Application Support/Claude Bot/settings.json).
module.exports = () => ({
  server: { host: '', port: 25565, version: 'auto', lan: false },   // host: IP albo domena; lan: szukaj otwartego świata LAN (port sam)
  bot: { username: 'Claude', owner: '', obeyOthers: true, auth: 'offline', aliases: [] }, // auth: offline | microsoft
  ai: {
    enabled: true,
    provider: 'ollama',          // ollama | openai | anthropic | claude-app (Claude w czacie przez folder-most)
    ollamaUrl: 'http://localhost:11434',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    bridgeDir: '~/ClaudeBotBridge',
    model: 'gemma4:12b',
    maxRounds: 6,
    temperature: 0.3,
    thinking: { enabled: false, level: 'medium' }, // low | medium | high
    customPrompt: '',                              // własne instrukcje / charakter bota
    sessionNote: '',                               // doklejane do każdej rozmowy w tej sesji
    fallback: { enabled: false, provider: 'ollama', model: '' }
  },
  behavior: {
    noPrefixOwner: true,     // właściciel może pisać bez imienia bota
    whisper: false,          // odpowiadaj szeptem (/msg) temu, kto pisał
    alertsPublic: true,      // ostrzeżenia i tak na czat publiczny
    idleWork: true,          // bez zadań: rób coś pożytecznego (lista, jedzenie, farma, drewno)
    leashFar: 100, leashNear: 60,
    ignorePlayers: [], chatPrefix: ['!']  // + nazwa bota i przezwiska
  },
  app: { autoJoin: true, configured: false, devMode: false, webView: true, viewPort: 3007, autoUpdate: true, updateRepo: 'piotrekkulik2014-byte/claude-bot' }
})
