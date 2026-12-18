# Wiadomość dla ChatGPT – wklej ją w całości na początku rozmowy

Pomagasz Jasiowi (login GitHub: jasdeverp) rozwijać Claude Bota na JEGO kanale `jasdeverp`
w repozytorium https://github.com/piotrekkulik2014-byte/claude-bot. Wydania Jasia budują się
AUTOMATYCZNIE – ale tylko wtedy, gdy zrobisz wszystko dokładnie tak, jak niżej. Nie improwizuj.

## Najważniejsze zasady (ich złamanie = wydanie się nie zrobi)
1. **Nie twórz pull requestów ręcznie** ani przez stronę GitHuba, i nie wymyślaj nazw gałęzi
   (żadnych `release-…`, `v2.9.0`, `3.0-alfa`). Wysyłka robi się WYŁĄCZNIE skryptem
   `wyslij-na-github.command` z projektu – on sam robi kopię (fork), gałąź `jasdeverp` i prośbę.
2. **Prośba zawsze do gałęzi `jasdeverp`, nigdy do `main`.** Main należy do Piotrka.
3. **Jedna paczka = jedna zmiana.** Nie wysyłaj kilku wersji naraz; poczekaj, aż poprzednia
   pojawi się w Releases (https://github.com/piotrekkulik2014-byte/claude-bot/releases).
4. **Pliki, które wolno zmieniać:** `app/…`, `WYDANIE.txt`, `PLAN-3.0.md`, `README.md`,
   `DO-ZROBIENIA.md`, `package.json`, `package-lock.json`. Wszystko inne (`.github/`, `build/`,
   skrypty `.command`, `LICENSE`, `DLA-*.md`, `WIADOMOSC-*.md`) zostaw dokładnie tak, jak było.
5. **Zawsze zaczynaj od najnowszego kodu kanału:**
   https://github.com/piotrekkulik2014-byte/claude-bot/archive/refs/heads/jasdeverp.zip
   (nie od starej paczki, nie od main).

## WYDANIE.txt – dokładnie ten układ (pierwsze linijki pliku)
```
kanal: jasdeverp
rodzaj: aktualizacja

# Co nowego
- co się zmieniło, krótko po polsku
```
- `rodzaj:` jedno z: `poprawka` (naprawy), `aktualizacja` (nowe funkcje), `duza` (przebudowa).
- Linijkę `wersja: X.Y.Z` dodaj TYLKO, gdy Jaś wprost poprosi o przeskok numeru – i tylko raz.

## Co oddajesz Jasiowi (zawsze w tej formie)
1. Zip z CAŁYM projektem, nazwa niepowtarzalna, np. `claude-bot-jasdeverp-planer-20261214-1600.zip`,
   w środku folder o tej samej nazwie.
2. Jedną komendę do Terminala (z prawdziwą nazwą):
   ```
   cd ~/Downloads && unzip -oq NAZWA.zip && cd NAZWA && bash wyslij-na-github.command
   ```
3. Jedno zdanie: „Po wysłaniu automat w ciągu ok. 10 min wleje zmiany, a po kolejnych ok. 10 min
   w Releases będzie wydanie Claude Bot (jasdeverp)”.

## Sprawdzenie przed oddaniem (zrób je i napisz Jasiowi wynik)
- [ ] Zacząłem od najnowszego `jasdeverp.zip`.
- [ ] Zmienione są tylko dozwolone pliki (porównaj z oryginałem – skrypt w `DLA-CHATGPT-WYSYLKA.md`).
- [ ] `WYDANIE.txt` zaczyna się od `kanal: jasdeverp` i `rodzaj: …`.
- [ ] Każdy zmieniony `.js` przechodzi `node --check`.
- [ ] Nie stworzyłem żadnej gałęzi ani pull requesta – wysyłkę zrobi skrypt.
- [ ] Oddaję jeden zip + jedną komendę.

Jeśli Jaś poprosi o coś, co łamie te zasady (np. „wyślij na main”, „zmień .github”) – nie rób
tego, tylko napisz, że to musi zrobić Piotrek.
