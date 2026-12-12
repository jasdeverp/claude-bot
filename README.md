# ✳ Claude Bot

Inteligentny bot-gracz do Minecrafta (Java 1.8 – 26.1.x) jako aplikacja na Maca.
Bot wchodzi na serwer jako osobny gracz, chodzi za Tobą, broni Cię, wykonuje polecenia z czatu
i sam planuje zadania dzięki modelowi AI – lokalnemu (Ollama), z aplikacji Claude albo przez API.

## Funkcje
- **Instynkty**: ucieczka z lawy, wypływanie po powietrze, unikanie creeperów, walka z potworami, jedzenie.
- **Mózg z priorytetami**: odruch > polecenie > zadanie AI > chodzenie za Tobą; po odruchu wraca do pracy.
- **Umiejętności**: kopanie z doborem narzędzi, crafting całych łańcuchów (kłody → deski → patyki → stół → narzędzie),
  piec i paliwo, skrzynie, dawanie przedmiotów, walka, sen, pamięć miejsc, powrót po rzeczy po śmierci.
- **Lista zadań** wykonywana w wolnym czasie, **sugestie** „(tak/nie)”, polskie polecenia na czacie.
- **Modele AI**: Ollama (np. Gemma), aplikacja Claude (subskrypcja, przez folder-most), Claude API, API zgodne z OpenAI.
- **Aplikacja**: kreator konfiguracji, panel ze stanem bota i serwera, automatyczne dołączanie, gdy wejdziesz na serwer.
- **Serwery**: IP albo domena (SRV), automatyczne wykrywanie wersji, konto offline lub Microsoft.

## Pobieranie
Gotowa aplikacja: zakładka **[Releases](../../releases)** → `Claude-Bot-mac-arm64.zip` (Mac z procesorem Apple).

```bash
cd ~/Downloads/"Claude Bot-darwin-arm64"
xattr -cr .
./Zainstaluj.command
```
Aplikacja nie pochodzi z App Store, dlatego instalator zdejmuje blokadę i podpisuje ją lokalnie.

## Polecenia w grze
Zacznij od nazwy bota albo `!`: `Claude, za mną` · `chodź` · `stój` · `pilnuj` · `zbierz 10 drewna` · `wykop 5 węgla` ·
`zrób kamienny kilof` · `przetop żelazo` · `daj mi chleb` · `odłóż do skrzyni` · `tu jest baza` · `wracaj do bazy` ·
`co masz` · `co proponujesz` · `dodaj do listy: …` · dowolne zadanie, np. `Claude, zrób mi zestaw kamiennych narzędzi`.

## Dla programistów
```bash
npm install
npm start          # aplikacja w trybie deweloperskim
npm test           # 20 testów logiki bota (bez serwera)
npm run bot        # bot bez okna, ustawienia z config.json
npm run pack:mac   # zbudowanie .app (dist/)
```
Struktura: `app/main.js` (okno), `app/ui/` (interfejs), `app/core/runner.js` (sterownik bota),
`app/core/lib/` – `brain` (priorytety), `instincts`, `needs`, `skills`, `knowledge`, `llm` (dostawcy modeli), `chat`, `memory`.

Każdy tag `v*` (np. `git tag v1.2.0 && git push --tags`) buduje aplikację na GitHub Actions i publikuje wydanie.

## Uwaga
Na publicznych serwerach boty bywają zakazane – sprawdź regulamin. Bot nigdy nie atakuje graczy i nie niszczy cudzych budowli.

Licencja MIT.
