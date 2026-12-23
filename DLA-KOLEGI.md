# Craftmate – instrukcja dla kolegi (kanał jasdeverp)

> **Dla ChatGPT (albo innego AI):** wklej cały ten plik na początku rozmowy. To są zasady projektu i sposób
> wysyłania zmian. Pomagaj tylko w ramach tych zasad: zmieniaj wyłącznie pliki w `app/` i `WYDANIE.txt`.

## Co to jest
Craftmate to aplikacja na Maca (Electron), która uruchamia w Minecrafcie 26.1.2 i 26.3 bota-gracza (Mineflayer).
Bot ma własny „mózg” (instynkty → polecenia → zadania → praca w tle) i może myśleć przez model AI
(Ollama, Claude, OpenAI). Projekt prowadzi Piotrek (`piotrekkulik2014-byte/craftmate`). Ty masz **własny kanał
`jasdeverp`**: swoją gałąź i swoje wydania `jasdeverp-v1.0.0`, `1.0.1`… na tej samej stronie Releases.

## Zasady (automat ich pilnuje)
1. Możesz zmieniać całą aplikację (`app/…` – wygląd, mózg bota, aktualizacje), a także `WYDANIE.txt`, plan `PLAN-3.0.md`,
   `README.md`, `DO-ZROBIENIA.md` i biblioteki (`package.json`, `package-lock.json`). Nie zmieniasz tylko automatów budowania
   i wydań (`.github/`, `build/`, skrypty wysyłki) oraz `LICENSE` i `DLA-*.md` – są wspólne dla Ciebie i Piotrka, więc pilnuje ich automat.
2. `WYDANIE.txt` musi mieć linijkę `kanal: jasdeverp`. Nie zmieniaj jej.
3. Nie masz dostępu do repozytorium Piotrka – i nie potrzebujesz. Skrypt sam robi Twoją kopię (fork)
   i wysyła prośbę o zmiany do gałęzi `jasdeverp`. Automat ją sprawdza, wlewa i robi wydanie.
4. Nie wklejaj nigdzie haseł, tokenów ani kluczy API (ani do kodu, ani do czatu).

## Jak pracować (krok po kroku)
**Raz na początku (Mac):** konto na GitHubie, potem w Terminalu: `brew install gh node`
(bez Homebrew: https://brew.sh). Przy pierwszej wysyłce skrypt sam zaloguje Cię do GitHuba.

**Za każdym razem:**
1. Pobierz NAJNOWSZY kod swojego kanału (ważne – inaczej nadpiszesz poprzednie zmiany):
   https://github.com/piotrekkulik2014-byte/craftmate/archive/refs/heads/jasdeverp.zip i rozpakuj.
2. Zmień kod w `app/…` (z pomocą AI – wklej mu ten plik i pliki, które zmieniasz).
3. Opcjonalnie sprawdź testy: w folderze `npm install`, potem `npm test` (ma wyjść „Wszystkie testy OK”).
4. W `WYDANIE.txt` ustaw rodzaj i opisz zmiany:
   ```
   kanal: jasdeverp
   rodzaj: poprawka        ← same naprawy (1.0.0 → 1.0.1); aktualizacja = nowe funkcje (→ 1.1.0); duza (→ 2.0.0)

   # Co nowego
   - co zmieniłeś, po polsku, krótko
   ```
5. Wyślij: w Terminalu `cd` do folderu i `bash wyslij-na-github.command`.
   **Najprościej z ChatGPT:** wklej mu też `DLA-CHATGPT-WYSYLKA.md` – odda Ci gotowy zip i jedną komendę do wklejenia.
6. Na stronie https://github.com/piotrekkulik2014-byte/craftmate/pulls zobaczysz swoją prośbę i odpowiedź
   automatu (🤖). Gdy wleje – po ok. 10 min jest wydanie „Craftmate (jasdeverp) 1.0.x” w Releases.
   Aplikacja zbudowana z Twojego kanału aktualizuje się sama z Twoich wydań.

## Budowa kodu (gdzie co jest)
- `app/main.js`, `app/shell/` – okno i aktualizacje (rzadko ruszać).
- `app/ui/` – wygląd aplikacji (index.html, renderer.js, style.css).
- `app/core/` – logika: `runner.js` (połączenie z grą), `thinker.js` (myślenie AI), `models.js` (Ollama/API), `defaults.js` (ustawienia).
- `app/core/v2/lib/` – mózg bota: `brain.js` (zadania), `commands.js` (polecenia z czatu), `actions.js` (kopanie,
  stawianie, crafting), `move.js` (chodzenie), `build.js` (domy, dom w skale), `jobs.js`, `combat.js`, `world.js` (pamięć świata), `instinct.js`.
- `app/core/v2/plugins/` – wtyczki. **Najprostszy sposób na nową umiejętność**:
  ```js
  module.exports = (ctx) => ({
    name: 'moja',
    commands: [[/^hej$/iu, (m, text) => 'Cześć!']],            // polecenie z czatu → odpowiedź
    jobs: { taniec: { label: () => 'tańczę', run: async (ctx, job, sig) => ({ ok: true, say: 'Zatańczyłem' }) } }
  })
  ```
- `app/core/v2/test/` – testy na sucho (`npm test`). Nową funkcję warto sprawdzić testem.

## Zasady bota (nie łam ich)
- Bez czitów i obchodzenia logowania Microsoft; komendy serwera tylko na wyraźne polecenie właściciela.
- Bot nigdy nie atakuje właściciela bez polecenia; nie niszczy cudzych budowli, łóżek, skrzyń, drzwi.
- Nie zabija zwierząt w zagrodach (zostawia min. 2 danego gatunku); nie łamie zasad publicznych serwerów.
- Błędy naprawiaj u przyczyny (tak, żeby ten sam błąd nie wrócił w innej postaci), poprawiaj istniejące pliki zamiast dokładać nowe.
- Teksty dla gracza po polsku, krótko.

## Aktualizacje aplikacji z Twojego kanału
W aplikacji: zakładka **Alfa → Kanał aktualizacji** → „Jaś – jasdeverp” → Zapisz. Aplikacja sama pobierze Twoją najnowszą wersję i potem aktualizuje się z Twoich wydań. Powrót: „Piotrek – główny”.

## Plan (zadania dla Ciebie)
Aktualny plan projektu: https://github.com/piotrekkulik2014-byte/craftmate/blob/main/PLAN-3.0.md – sekcja **„Kanał Jasia (jasdeverp) – zadania dla niego”**:
- **Aplikacja ChatGPT jako myślenie bota** – odpowiednik „Aplikacji Claude” (folder-most `~/CraftmateBridge`, `app/core/bridge.js`, `app/core/bridge/most.py`) dla ChatGPT Desktop na Maca; najpierw sprawdź, czy ChatGPT Desktop w ogóle umie tak pracować z plikami/poleceniami. Na Twoim kanale ma być oznaczona jako **polecana**.
- Możesz przeskoczyć numerację od razu na **3.0**: jednorazowo linijka `wersja: 3.0.0` w WYDANIE.txt.

