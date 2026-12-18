# Plan: Claude Bot 4.0.0 – własny silnik

## Zasada drogi 3.x → 4.0
Jądro 3.0 zostaje takie, jakie jest. Wersje 3.x **ulepszają, przyspieszają i uczą** bota – bez przebudowy jądra
(zasada Piotrka: najpierw optymalizacja, potem duże zmiany). Każda wersja dokłada 1–2 rzeczy z listy niżej.
Odliczanie widać w aplikacji (pasek „Do 4.0” w menu i zakładka Alfa).

| Wersja | Co | Status |
|---|---|---|
| 3.0 | Nowe jądro (planer celów, kanały akcji, trasy), walka i obrona, mapa wiedzy, miejsca głosem, lekcje | ✅ |
| 3.1 | **Bot uczy się w grze**: biblioteka umiejętności (udane plany → gotowe wzory dla modelu), lekcje z porażek, dziennik decyzji pod przyszły model; **Aplikacja 2.0**: motywy, ikony, animacje, nowe zakładki | ✅ |
| 3.2 | **Optymalizacja**: profiler (ile ms zjada każdy moduł na tick), rzadsze i mniejsze skany świata, szybsze szukanie bloków, mniej zbędnej pracy | plan |
| 3.3 | **Niezawodność**: test na prawdziwym serwerze przy każdym wydaniu (GitHub Actions), przycisk „Zgłoś problem” (dziennik + zdarzenia + zdjęcie) | plan |
| 3.4 | **Windows** (instalator .exe, te same aktualizacje), potem Linux | plan |
| 3.5 | **Instinct++**: mały własny model tylko do grania – douczony na dzienniku decyzji (udane próby), w ustawieniach „Pobierz dodatkowy model” (eksperymentalny); test A/B z Mindcraftem (MIT) | plan |
| 4.0.0 | **Własny silnik** (fork Mineflayera, MIT, nazwa: Cubemind / Mindwalker – do wyboru): sami dodajemy nowe wersje Minecrafta (26.4+), bez czekania ~3 wersje na Mineflayera | cel |

## Jak bot uczy się w grze (3.1)
- **Umiejętności:** każdy plan z prostych czynności, który się udał, zapisuje się jako „cel → kroki”. Model dostaje
  najczęstsze jako wzory, więc podobne rzeczy robi szybciej i rzadziej się myli. Lista w panelu („Czego się nauczył”).
- **Lekcje:** każda porażka (bez przerwań) to lekcja „co → dlaczego”; model ich nie powtarza.
- **Dziennik decyzji:** `claude-pamiec/nauka/decyzje.jsonl` – sytuacja → odpowiedź → wynik. To paliwo dla Instinct++:
  trening na udanych próbach (zostają tylko te, które zadziałały), potem kolejne rundy w grze.

## Pomysły (zbierane)
- Kilka botów współpracujących (podział pracy).
- Mistrz budowy: projekt → makieta → akceptacja → budowa.
- Farmy (pszenica, trzcina, drzewa, kurczaki, prosta farma żelaza).
