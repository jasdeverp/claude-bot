'use strict'
// Domyślne ustawienia (aplikacja zapisuje własne w ~/Library/Application Support/Claude Bot/settings.json).
module.exports = () => ({
  server: { host: '', port: 25565, version: 'auto' },   // host: IP albo domena (np. mojserwer.pl); version: auto = wykryj
  bot: { username: 'Claude', owner: '', obeyOthers: true, auth: 'offline', aliases: [] }, // auth: offline (serwer bez kont) | microsoft (serwery z kontami)
  ai: {
    enabled: true,
    provider: 'ollama',          // ollama | openai | anthropic
    ollamaUrl: 'http://localhost:11434',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    bridgeDir: '~/ClaudeBotBridge',
    bridgeTimeoutSec: 180,
    model: 'gemma4:12b',
    maxRounds: 8,
    temperature: 0.3,
    thinking: { enabled: false, level: 'medium' }, // low | medium | high
    customPrompt: '',                              // własne instrukcje / charakter bota
    sessionNote: '',                               // doklejane do każdego zadania w tej sesji
    fallback: { enabled: false, provider: 'ollama', model: '' }
  },
  behavior: {
    defaultMode: 'follow', followDistance: 3, defendOwner: true, autoSleep: true, autoEat: true,
    autoArmor: true, suggestions: true, autoTasks: true, noPrefixOwner: false, ignorePlayers: [], suggestionCooldownSec: 240, chatPrefix: ['!']  // + nazwa bota (np. „Claude, …”) dodawana automatycznie
  },
  app: { autoJoin: true, configured: false }
})
