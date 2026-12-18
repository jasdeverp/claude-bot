# Do zrobienia

Zrobione w 2.1.0 (12.12): punkty 1–5 poniżej (testy: t11-tools.js, t10-runner.js, t8-models.js).

## Lista z 12.12 (zrobione)
1. **Narzędzia przy pracy** – przy „zbierz dużo drewna” (i każdej pracy) bot nie robi sobie narzędzi.
   Ma sam zrobić siekierę/kilof, zanim zacznie, i nowe, gdy się zepsują.
2. **Problem → rozwiązanie, aż do skutku** – każda porażka ma schemat przyczyna → rozwiązanie; gdy rozwiązanie
   ma swój problem, szuka rozwiązania dla niego (łańcuch). Stop dopiero, gdy wykryje, że kręci się w kółko
   (ten sam problem/stan wraca) – wtedy mówi, czego konkretnie potrzebuje.
3. **Ruch: 2 bloki wysokości** – bot utyka, bo nie sprawdza, czy przed nim jest wolne i na wysokości stóp,
   i na wysokości głowy (oraz czy jest podłoże). Znaleźć PRZYCZYNĘ w move.js / odklinowaniu.
4. **Podnoszenie przedmiotów** – czasem nie zbiera tego, co wypadło (po kopaniu/ścinaniu). Sprawdzić pickup
   (promień, czas, kiedy się odpala po zadaniu).
5. **Podgląd „co widzi AI” na localhoście** (np. http://localhost:3007 w przeglądarce): dokładnie to, co dostaje
   myślenie – stan bota (co robi, dla kogo, kolejka), sytuacja (HP, wrogowie, ekwipunek), model świata
   (budowle, miejsca, skrzynie), mapa z góry/przekrój odświeżana na żywo (z wtyczki widok – prismarine-viewer
   nie obsługuje 26.1), zdarzenia na bieżąco oraz ostatnie pytanie do modelu i jego odpowiedź (prompt + JSON).
   Zrobić przez rozbudowę istniejących części (widok.js, status w runner.js, zdarzenia z U.bus), nie osobny program.

## Lista z 18.12
1. **Instalator .dmg – wygląd jeszcze nie idealny** (3.1.0, test Piotrka): ikony stoją w dobrych miejscach i okno
   ma stały rozmiar, ale **tło ze strzałką i napisami się nie pokazuje** – okno jest ciemne i puste, a okno jest
   większe niż tło. Sprawdzić: czy appdmg wkleja tło (.background, @2x → TIFF) tak, jak czyta je Finder na
   nowym macOS; rozmiar okna = rozmiar tła (660×420 pt); czy ciemny motyw systemu czegoś nie zasłania.
   W razie potrzeby zrobić .dmg innym sposobem (np. create-dmg albo własny .DS_Store). Cel: wygląd jak w innych
   aplikacjach – tło, strzałka „przeciągnij do Aplikacji”, ładne ikony.

## Zasady pracy (Piotrek)
- Patrz na problem całościowo: „napraw A” = napraw PRZYCZYNĘ, żeby znikł każdy błąd z tej samej przyczyny,
  także taki, który objawia się inaczej – nie pojedynczy przypadek.
- Naprawiaj, ulepszając istniejący moduł (np. move.js, actions.js), a nie doklejając nowy moduł obok.
  Nowy plik tylko wtedy, gdy naprawdę nie ma gdzie tego sensownie umieścić.
