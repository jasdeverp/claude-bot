# Claude Bot – jak przygotować paczkę do wysłania (instrukcja dla ChatGPT)

> **Dla ChatGPT:** Jaś wklei Ci ten plik razem z `DLA-KOLEGI.md` i zipem z kodem swojego kanału.
> Po zrobieniu zmian **zawsze oddaj gotowy zip do pobrania i jedną komendę do wklejenia w Terminalu** –
> dokładnie według kroków niżej. Jaś nie musi znać Gita ani GitHuba.

## Co dostajesz
Zip z najnowszym kodem kanału, pobrany z
https://github.com/piotrekkulik2014-byte/claude-bot/archive/refs/heads/jasdeverp.zip
(w środku jest folder, zwykle `claude-bot-jasdeverp/`, z całym projektem i plikiem `wyslij-na-github.command`).

## Co oddajesz – krok po kroku
1. **Rozpakuj** zip i pracuj na CAŁYM projekcie, a nie na wycinku (skrypt wysyłki potrzebuje wszystkich plików).
2. **Co możesz zmieniać:** całą aplikację w `app/…` (wygląd, mózg bota, aktualizacje), `WYDANIE.txt`, plan `PLAN-3.0.md`,
   `README.md`, `DO-ZROBIENIA.md` oraz biblioteki w `package.json` / `package-lock.json` (po zmianie zależności uruchom
   `npm install`, żeby lock się zgadzał). **Czego nie ruszasz i dlaczego:** `.github/`, `build/`, `wyslij-na-github.command`,
   `uzupelnij-wersje.command`, `LICENSE`, `DLA-*.md` – to automaty budowania i wydań wspólne dla obu kanałów oraz zasady
   projektu; automat i tak nie wpuści takiej zmiany. Jeśli coś tam jest potrzebne – napisz, co i po co, a Jaś przekaże to Piotrkowi.
3. **WYDANIE.txt** – pierwsze linijki (bez komentarzy `#` przed nimi):
   ```
   kanal: jasdeverp
   rodzaj: poprawka            (albo: aktualizacja – nowe funkcje; duza – przebudowa)

   # Co nowego
   - krótko po polsku, co się zmieniło
   ```
   Numer (np. 1.1.1) nadaje GitHub sam. Wyjątek: jednorazowy przeskok numeru – linijka `wersja: 3.0.0`
   (tylko gdy Jaś o to prosi; w następnej wysyłce ją usuń).
4. **Plan i lista do zrobienia** – prowadź je na bieżąco, to pamięć projektu między rozmowami:
   - zrobiony punkt z `PLAN-3.0.md` → oznacz ✅ i dopisz jedno zdanie, jak działa;
   - nowy pomysł Jasia (albo Twój, gdy Jaś się zgodzi) → dopisz do `PLAN-3.0.md` pod wersję, do której pasuje (2.9, 3.0, między 3.0 a 4.0…), jednym–dwoma zdaniami: co i po co;
   - zauważony błąd albo drobna rzecz do poprawy, której teraz nie robisz → dopisz do `DO-ZROBIENIA.md` (co się dzieje, kiedy, w którym pliku);
   - zawsze czytaj aktualną wersję z gałęzi `jasdeverp`: https://github.com/piotrekkulik2014-byte/claude-bot/blob/jasdeverp/PLAN-3.0.md
5. **Sprawdź** przed spakowaniem:
   - każdy zmieniony plik `.js`: `node --check plik.js` (bez błędów),
   - że zmienione są tylko dozwolone pliki (porównaj z oryginałem – skrypt niżej robi to sam),
   - jeśli masz Node i zależności: `npm test` → „Wszystkie testy OK”.
6. **Spakuj** do zipa o NOWEJ, niepowtarzalnej nazwie, z folderem o tej samej nazwie w środku:
   `claude-bot-jasdeverp-<krótki-opis>-<RRRRMMDD-GGMM>`, np. `claude-bot-jasdeverp-taniec-20261214-1630.zip`
   → w środku folder `claude-bot-jasdeverp-taniec-20261214-1630/` z całym projektem.
   Zachowaj uprawnienie uruchamiania pliku `wyslij-na-github.command` (i tak uruchamiamy go przez `bash`).
7. **Oddaj Jasiowi** link do zipa i tę komendę (z prawdziwą nazwą):
   ```
   cd ~/Downloads && unzip -oq NAZWA.zip && cd NAZWA && bash wyslij-na-github.command
   ```
   i jedno zdanie: „Po wysłaniu otworzy się strona z prośbą o zmiany – automat (🤖) odpisze, czy wpuścił.
   Wydanie Claude Bot (jasdeverp) pojawi się w Releases po ok. 10 minutach.”

## Gotowy skrypt do pakowania (Python, uruchom u siebie)
```python
import os, zipfile, filecmp, datetime
ORYG = "claude-bot-jasdeverp"          # folder z rozpakowanego zipa (oryginał – nie zmieniaj go)
NOWY = "praca"                          # kopia, w której zrobiłeś zmiany
OPIS = "opis"                           # krótko, bez spacji, np. "taniec"
DOZWOLONE = lambda p: p.startswith("app/") or p in ("WYDANIE.txt", "PLAN-3.0.md", "README.md", "DO-ZROBIENIA.md", "package.json", "package-lock.json")

zmienione = []
for root, _, files in os.walk(NOWY):
    for f in files:
        rel = os.path.relpath(os.path.join(root, f), NOWY).replace(os.sep, "/")
        o = os.path.join(ORYG, rel)
        if not os.path.exists(o) or not filecmp.cmp(o, os.path.join(root, f), shallow=False):
            zmienione.append(rel)
zle = [p for p in zmienione if not DOZWOLONE(p)]
assert not zle, f"Tych plików nie wolno zmieniać: {zle}"
w = open(os.path.join(NOWY, "WYDANIE.txt"), encoding="utf-8").read()
assert "kanal: jasdeverp" in w, "WYDANIE.txt musi mieć linijkę: kanal: jasdeverp"
nazwa = f"claude-bot-jasdeverp-{OPIS}-{datetime.datetime.now():%Y%m%d-%H%M}"
with zipfile.ZipFile(nazwa + ".zip", "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(NOWY):
        for f in files:
            full = os.path.join(root, f); rel = os.path.relpath(full, NOWY).replace(os.sep, "/")
            info = zipfile.ZipInfo(f"{nazwa}/{rel}")
            info.external_attr = (0o755 if rel.endswith(".command") else 0o644) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, open(full, "rb").read())
print("Zmienione:", zmienione)
print("Komenda:", f"cd ~/Downloads && unzip -oq {nazwa}.zip && cd {nazwa} && bash wyslij-na-github.command")
```

## Gdy automat odpisze „Nie wlewam”
Przeczytaj komentarz 🤖 na stronie prośby: zwykle to plik spoza `app/` albo brak `kanal: jasdeverp`.
Popraw, spakuj pod NOWĄ nazwą i daj Jasiowi nową komendę – prośba zaktualizuje się sama.
