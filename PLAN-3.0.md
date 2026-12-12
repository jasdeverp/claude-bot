# Plan: Claude Bot 3.0.0 – nowe jądro

## Numeracja wersji (zasada Piotrka)
- **X.0.0** – duża aktualizacja: zmiana jądra albo sposobu działania (następna: **3.0.0**)
- **X.Y.0** – wersja z nowymi funkcjami albo mocno ulepszonymi starymi (2.6.0, 2.7.0, …)
- **X.Y.Z** – wersja poprawkowa, same błędy (2.5.1, 2.5.2, …)
- Numer nadaje GitHub sam przy wysyłce: w `WYDANIE.txt` jest tylko rodzaj (`poprawka` / `aktualizacja` / `duza`), a GitHub podbija ostatnie wydanie. Nazwy zipów są robocze; to, co naprawdę jest na GitHubie, widać po tagach.

## Droga do 3.0.0
Około 5 wersji funkcyjnych: **2.6 → 2.7 → 2.8 → 2.9 → 3.0.0**. Jeśli będzie trzeba, dochodzą kolejne 2.x (2.10, …), zanim nowe jądro będzie gotowe.
Każda wersja 2.x dokłada 1–2 kawałki przyszłego jądra, za przełącznikiem w zakładce „Alfa”. W 3.0 nie ma skoku w ciemno, tylko złożenie sprawdzonych części.

| Wersja | Kawałek nowego jądra (przygotowanie) | Status |
|---|---|---|
| 2.5 | algorytmy wersjonowane (Alfa), niebezpieczne bloki z kosztem, zdjęcia oczami bota, porządek po pathfinderze | ✅ |
| 2.6 | **Percepcja**: dźwięki z serwera (syk creepera, kroki, wybuchy), źródło obrażeń przy każdym trafieniu; **test na prawdziwym serwerze w GitHub Actions** (bez zgadywania „na sucho”) | plan |
| 2.7 | **Bloki ze stanem**: schody, półbloki, szyby, drzwi, zapadnie z kierunkiem; format schematu → ładne dachy i style | plan |
| 2.8 | **Planer celów** (GOAP): cel → warunki → podcele dla każdej porażki (nie tylko materiały/narzędzia/jedzenie), wbudowane wykrywanie pętli | plan |
| 2.9 | **Kanały akcji**: nogi, ręce, głowa, czat osobno (je w biegu, tarcza przy budowaniu, patrzy na zagrożenie w trakcie pracy) | plan |
| 3.0.0 | złożenie: nowy harmonogram (kanały + planer), własna warstwa ruchu, model świata ze zdarzeniami | cel |

## Błędy łatwe (naprawialne w 2.x)
- Drzwi poza zasięgiem ręki (bot odbiegł sprintem): wrócić i zamknąć.
- Indeks metadanych „zapalony creeper” zgadywany (15–17); sprawdzić dla 26.1 na prawdziwym serwerze.
- Małe modele (Ollama) czasem nie dają poprawnego JSON-a: lepsza naprawa odpowiedzi.
- Szept: nie każdy serwer ma `/msg` (bywa `/tell`, `/w`), więc dobierać komendę.
- Świat LAN wpuszcza tylko konta Minecraft; jasny komunikat już jest, ewentualnie instrukcja moda.
- Podnoszenie: zbierać dane z dziennika „zostało N” i poprawiać konkretne przypadki.
- Strategia „po rzeczy po śmierci” i nowe style domów: niesprawdzone w prawdziwej grze, wymagają testów.

## Błędy ciężkie (do usunięcia dopiero nowym jądrem)
1. **Jedno ciało = jedna rzecz naraz.** Odruch przerywa zadanie, zadanie to jedna długa funkcja. Nie da się jeść w biegu ani trzymać tarczy przy budowaniu. *3.0: kanały akcji + harmonogram (utility AI / drzewo zachowań).*
2. **Problem → rozwiązanie tylko w wybranych miejscach** (materiały, narzędzia, jedzenie). Inne porażki (brak drogi, ciemno, pełny ekwipunek, za dużo wrogów) obsługują osobne łatki. *3.0: ogólny planer celów: każda porażka to brakujący warunek z własnym rozwiązaniem.*
3. **Ruch oparty na cudzym pathfinderze z łatkami** (drzwi, koszty niebezpieczeństwa, rusztowania, zakazy wejścia). *3.0: własna warstwa ruchu z jednym modelem kosztów i ponownym planowaniem w biegu.*
4. **Kto postawił blok – zgadywane po odległości gracza.** Stąd pomyłki: cudze bloki brane za własne i odwrotnie. *3.0: model świata ze zdarzeniami (pakiety: machnięcie ręką, trzymany blok, dźwięk stawiania).*
5. **Budowanie z ręcznie pisanych planów bez stanów bloków.** Brak schodów i półbloków, więc ograniczone piękno. *3.0: silnik schematów + biblioteka stylów + kolejność stawiania wg podparcia + sprawdzanie zdjęciami.*
6. **Walka na heurystykach co tick.** *3.0: przewidywanie ruchu potworów, pozycjonowanie, taktyka grupowa, mikstury.*
7. **Flagi algorytmów rozsiane po kodzie (`U.flag`).** *3.0: algorytmy jako wymienne moduły z wersjami (Alfa przełącza moduł, a nie pojedyncze `if`).*
8. **Testy tylko w udawanym świecie.** *3.0: stały test na prawdziwym serwerze przy każdym wydaniu.*

## Pomysły do 3.0 (zbierane na bieżąco)
- Pamięć długoterminowa „lekcji”: co się nie udało gdzie i dlaczego, żeby nie powtarzać.
- Kilka botów współpracujących (podział pracy).
- Tryb „mistrz budowy”: projekt → makieta (zdjęcia) → akceptacja właściciela → budowa.
