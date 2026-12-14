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
  behavior: { statusMessages: true,
    noPrefixOwner: true,     // właściciel może pisać bez imienia bota
    whisper: false,          // odpowiadaj szeptem (/msg) temu, kto pisał
    alertsPublic: true,      // ostrzeżenia i tak na czat publiczny
    plantTrees: true,        // sadzonka po ścince, jeśli bot ją ma
    idleWork: true,          // bez zadań: rób coś pożytecznego (lista, jedzenie, farma, drewno)
    checkpointEvery: 1,      // budowa: zapis postępu na dysk co tyle bloków (1 = najdokładniej, wolniej)
    leashFar: 100, leashNear: 60,
    ignorePlayers: [], chatPrefix: ['!']  // + nazwa bota i przezwiska
  },
  // ALFA: wersja algorytmów AI (bieżąca albo poprzednia) i eksperymenty do przetestowania przed pełnym wydaniem
  lab: { algo: '2.2', pvp2: false, build2: false, instinct2: false, commands: false, goals29: false, channels29: false, kernel30: false },
  app: { autoJoin: true, configured: false, devMode: false, webView: true, viewPort: 3007, viewRefreshMs: 3000, autoUpdate: true, updateRepo: 'piotrekkulik2014-byte/claude-bot', updateChannel: 'auto' }
})

// Katalog dla zakładki „Alfa” (wersje algorytmów AI – nie aplikacji – i eksperymenty). Flagi czyta rdzeń: U.flag(nazwa).
module.exports.LAB = {
  stage: 'alfa',
  // droga do 3.0.0 (nowe jądro) – przypominajka w zakładce „Alfa”; pełny plan: PLAN-3.0.md w repozytorium
  roadmap: { target: '3.0.0', steps: [
    { v: '2.6', what: 'Przetrwanie i porządek: schronienie na noc, mądry powrót po rzeczy, instynkt upadku, najpierw zniszcz potem idź, pamięć świata po odcisku, strefy miast, kreatywny bez odruchów, symetryczne domy bez dziur' },
    { v: '2.7', what: 'Percepcja (dźwięki: syk creepera, wybuchy; źródło obrażeń) + test na prawdziwym serwerze w GitHub Actions' },
    { v: '2.8', what: 'Bloki ze stanem (schody, półbloki, szyby z kierunkiem) i format schematu – początek „mistrza budowy” (palety, dachy, symetria) + dom wykopany w skale' },
    { v: '2.9', what: 'Planer celów + kanały akcji (nogi, ręce, głowa, czat osobno; je w biegu, tarcza przy budowaniu)' },
    { v: '3.0.0', what: 'Nowe jądro: harmonogram z kanałami + planer celów + własna warstwa ruchu + model świata ze zdarzeniami' }
  ] },
  algos: [
    { id: '2.2', name: 'Algorytmy 2.2', date: '2026-12-12', changes: ['Najpierw zniszcz, potem idź: krzak malin / pajęczyna na drodze znika ZANIM bot na to pole wejdzie', 'Po skosie tylko, gdy obie strony wolne (nie zahacza o blok na wysokości głowy); zawieszenie → zdjęcie + usunięcie bloku, który blokuje', 'Instynkt upadku: przed wykopaniem bloku pod sobą liczy wysokość i obrażenia', 'Noc + brak broni i zbroi: chowa się do domu albo budki; po rzeczy wraca tylko, gdy są warte ryzyka', 'Niebezpieczne bloki: lista z „bólem” (malinowe krzaki, kaktusy, magma, pajęczyny…) – omija; gdy to jedyna droga, idzie tam, gdzie boli najmniej', 'Krzaki malin i pajęczyny przy sobie najpierw niszczy; stojąc w czymś, co rani, od razu wychodzi', 'Walka: cofanie i krążenie nie wchodzą w krzaki/kaktusy', 'Podnoszenie: ostatni krok prosto na przedmiot', 'Budowa: przeszkody po drodze (liście, krzaki, ziemia) usuwa sam – budowli nigdy', 'Jedzenie: patrzy w niebo przy jedzeniu (jagody nie sadzą się pod nogami); brak jedzenia → sam je zdobywa (jagody, chleb, zwierzęta poza zagrodami, pieczenie, pole) zamiast prosić', 'Podnoszenie: czeka, aż kłody spadną, więcej czasu przy wielu przedmiotach, w dzienniku pisze, czego nie podniósł', 'Porządek: rusztowania stawiane po drodze sprząta (koniec z kupkami drewna/ziemi), przy budowie ścina CAŁE drzewa', 'Po rzeczy po śmierci ze strategią: uzbraja się ze skrzyń, odciąga potwory, walczy po kolei, stawia pochodnie, próbuje do skutku; zapalony creeper = natychmiastowy odskok', 'Creeper: liczy czas do wybuchu i odległość razem (ucieka sprintem, gdy nie zdąży; uderza, gdy ma zapas)', 'Drzwi: zawsze zamyka za sobą (także przy tobie); „nie wchodź do domu” = omija środek budynku', 'Zdjęcia oczami bota i „kostka” 6 zdjęć (podgląd AI, „zrób zdjęcie”, „zdjęcie kostka”)'],
      flags: { tools: true, chains: true, body: true, pickup: true, loops: true, danger: true, reach: true, food: true, tidy: true, recover: true, creeper: true, doors: true, preclear: true, stuckfix: true, fall: true, safety: true } },
    { id: '2.1', name: 'Algorytmy 2.1', date: '2026-12-12', changes: ['Narzędzia przy pracy (robi kilof/siekierę sam)', 'Łańcuch problem → rozwiązanie przy materiałach, wykrywanie pętli', 'Ruch dla ciała 2-blokowego (stopy + głowa + podłoże)', 'Podnoszenie: czeka, aż przedmiot wypadnie, pomija niedostępne', 'Myśliciel przerywa, gdy kręci się w kółko'],
      flags: { tools: true, chains: true, body: true, pickup: true, loops: true, danger: false, reach: false, food: false, tidy: false, recover: false, creeper: false, doors: false, preclear: false, stuckfix: false, fall: false, safety: false } },
    { id: '2.0', name: 'Algorytmy 2.0 (poprzednie)', date: '2026-12-12', changes: ['Rdzeń z Claude Loadera v2 bez zmian z 2.1 – do porównania, gdy coś w 2.1 działa gorzej'],
      flags: { tools: false, chains: false, body: false, pickup: false, loops: false, danger: false, reach: false, food: false, tidy: false, recover: false, creeper: false, doors: false, preclear: false, stuckfix: false, fall: false, safety: false } }
  ],
  experiments: [
    { id: 'kernel30', name: 'Jądro 3.0 (Alfa)', desc: 'Łączy planer z akcjami w marszu. Krótkie trasy na równym terenie układa lokalnie i liczy je od nowa po zmianie bloków.',
      howto: 'Wskaż cel do 10 bloków na tym samym poziomie. Zablokuj przejście w trakcie marszu i sprawdź, czy bot je ominie.' },
    { id: 'goals29', name: 'Planer celów (2.9)', desc: 'Po rozpoznaniu braku materiału, narzędzia, jedzenia lub zasięgu próbuje rozwiązać brak i wznawia ten sam krok. Zatrzymuje powtarzające się próby.',
      howto: 'Zleć plan ze sprawdzeniem materiału, którego bot nie ma, i kolejnym krokiem. Sprawdź, czy zdobędzie materiał przed wznowieniem.' },
    { id: 'channels29', name: 'Akcje równoległe (2.9)', desc: 'Na trasie bez kopania, stawiania i otwierania drzwi bot może jeść. Przy podejściu na budowie może podnieść tarczę. W nagłym niebezpieczeństwie działa odruch.',
      howto: 'Daj głodnemu botowi chleb lub pieczone mięso i wskaż odległe miejsce na otwartym terenie. Sprawdź, czy je bez zrywania marszu.' },
    { id: 'pvp2', name: 'Nowe PvP (walka z potworami)', desc: 'Łuk z wyprzedzeniem celu na dystans (creepery i szkielety z daleka), wybór celu po zagrożeniu (kto bije ciebie, creeper obok, łucznicy), odwrót, gdy wrogów jest za dużo jak na jego sprzęt. Graczy nadal nie atakuje.',
      howto: 'Daj botowi łuk i strzały, wieczorem stań przy nim i poczekaj na potwory. Patrz, czy strzela do creeperów z daleka i czy wybiera groźniejszy cel.' },
    { id: 'build2', name: 'Nowe budowanie', desc: 'Najpierw wybiera styl (klasyczny, chata z bali, kamienny dworek, nowoczesny) i lekko inne wymiary – każdy dom trochę inny (albo „zbuduj chatę”, „zbuduj nowoczesny dom”). Fundament do gruntu, pochodnie dookoła, piec w dużym domu, dachy ze schodów i półbloków (2.8: okap, kalenica, schody we właściwą stronę), w kreatywnym palety bloków („zbuduj dom w palecie skandynawskiej”), sadzonki w miejsce ściętych drzew, sam sprawdza i poprawia braki.',
      howto: 'Na nierównym terenie napisz „zbuduj duży dom”. Sprawdź fundament, pochodnie na zewnątrz, czy schody na dachu patrzą w dobrą stronę i czy sam dokończył braki.' },
    { id: 'instinct2', name: 'Nowe instynkty', desc: 'Gdy wrogów jest za dużo i nie ma dokąd uciec – buduje słup 3 bloki w górę i broni się z góry; płonąc biegnie do wody obok; spadając z wysokości z wiadrem wody – ląduje w wodzie (MLG) i zabiera ją z powrotem.',
      howto: 'Noc na otwartym terenie z kilkoma zombie wokół (bot ma bloki ziemi/bruku); skok z wysokości z wiadrem wody w ekwipunku.' },
    { id: 'commands', name: 'Tryb kreatywny i komendy', desc: 'W trybie kreatywnym bierze bloki prosto z ekwipunku kreatywnego (nie zbiera materiałów). Gdy ma uprawnienia do komend (OP), buduje dom komendami /fill i /setblock – w kilka sekund, a potem sprawdza każdy blok i poprawia braki. Właściciel może też kazać mu użyć komendy (np. /summon, /time). Tylko na Twoim świecie: inni gracze komend przez bota nie wydają.',
      howto: 'Świat w trybie kreatywnym z kodami: /gamemode creative ' + '<nick bota> i /op <nick bota> (w LAN: „Zezwól na kody”). Napisz „zbuduj duży dom” i patrz, jak szybko stawia i czy niczego nie brakuje.' }
  ]
}
