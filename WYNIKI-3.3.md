# Craftmate Performance 2 na Apple Silicon

## Postój bota

Trzy procesy Node uruchomiono równolegle. Każdy po 12 s rozgrzewki pracował przez trzy kolejne okna po 20 s. Oryginał to kod repozytorium d8146d6 zgodny ze zainstalowaną wersją 3.2.7. Wersja 1 to pierwszy pakiet Performance. Wersja 2 zawiera kolejne zmiany.

| Wersja | CPU 1, ms | CPU 2, ms | CPU 3, ms | Łącznie, ms | RSS na koniec, MiB | Wywołania findBlocks | Ticki |
|---|---:|---:|---:|---:|---:|---:|---:|
| Oryginał | 365,393 | 317,252 | 287,093 | 969,738 | 59,68 | 401 | 1180 |
| Performance 1 | 182,955 | 206,641 | 179,273 | 568,869 | 49,35 | 20 | 1182 |
| Performance 2 | 128,812 | 140,735 | 127,375 | 396,922 | 48,07 | 4 | 1178 |

W symulacji czas CPU spadł o 59,1% względem oryginału i o 30,2% względem pierwszej optymalizacji. W przeliczeniu na pojedynczy rdzeń średnie wykorzystanie wyniosło 1,62%, 0,95% i 0,66%. W oddzielnym porównaniu dwóch procesów oryginał zużył 896,44 ms, nowa wersja 338,31 ms. Końcowy RSS procesu Node był w teście trzech wersji o 19,5% mniejszy od oryginału i o 2,6% od pierwszej optymalizacji. RSS zależy też od momentu sprzątania pamięci.

Test działa bez serwera i otwartego okna, na płaskim świecie symulowanym przez testy projektu. AI i własna praca bota są wyłączone. Wywołania modelu są zaślepione, a zdarzenia fizyki generowane co 50 ms. Wszystkie procesy korzystały z tych samych bibliotek. Pomiar obejmuje proces Node i koszt generowania zdarzeń. Wynik nie określa zużycia CPU w walce, w trakcie podróży ani całkowitego użycia RAM aplikacji z Electronem i Ollamą. Poprzedni krótki pomiar uwzględniał rozruch i miał inne warunki.

Uruchomienie z katalogu projektu po instalacji zależności poleceniem `npm ci` wymaga `node build/bench-idle.js`. Do porównania innej wersji uruchom ten sam skrypt z jej katalogu roboczego. Testy funkcjonalne uruchamia `npm test`. Wszystkie 15 zestawów przeszło lokalnie, w tym test HTTP na 127.0.0.1. Na prawdziwym serwerze warto porównać co najmniej trzy próby po 5 min po załadowaniu świata w tym samym miejscu, oddzielnie z otwartym i zamkniętym podglądem.

## Co się zmieniło

- Spokojny postój bez innych istot, z pełnym zdrowiem i bez zadań pozwala ograniczyć sprawdzanie decyzji do około raz na sekundę. Ruch, zagrożenia i pobliskie zmiany bloków przywracają częstsze kontrole. Nowe zadania budzą mózg, fizyka nadal działa około 20 razy na sekundę.
- Wspólny tick obsługuje ruch, walkę i odruchy. Bot ponownie sprawdza drzwi po ruchu lub zmianie otoczenia. Oczekiwanie na przerwanie zadania korzysta z powiadomienia. Niezmieniony status mostu jest zapisywany co około 5 sekund.
- Pamięć 16 kolumn płaskiego świata zajęła 1 MiB zamiast 3 MiB w samych tablicach bloków. Puste górne sekcje nie wymagają miejsca w tych tablicach. Pliki świata nadal zachowują pełną wysokość. Test obejmuje również postawienie bloku na wysokości 319 i jego usunięcie.
- Przy ustawieniu mniejszego zużycia zasobów Ollama ładuje model na pierwsze pytanie. Żądany czas przechowywania modelu po odpowiedzi spadł z 10 do 2 minut. Pierwsza odpowiedź po przerwie może potrwać dłużej. Ustawienia zrównoważone i wysokie zachowują dotychczasowe czasy.
- Statyczny widok z góry wykorzystuje gotowy PNG. Powtórzenie testowe trwało około 0,06 ms zamiast około 6 ms w pierwszej wersji. Pierwsza klatka zajęła około 53 ms. Test HTTP potwierdził odpowiedź 304 bez danych obrazu. Zmienione bloki odświeżają mapę. Wątek kończy pracę po 6 sekundach bez rysowania. Widoki 3D i przekrój nadal są rysowane w głównym wątku.
- Przeglądarka pomija aktualizacje niezmienionego panelu. Ostrzeżenie o niskim stanie pasków pulsuje cztery razy. Dostępny licznik GPU dotyczył całego Maca, dlatego nie podajemy procentowej oszczędności GPU dla Craftmate.

## Paczka

Alfa → Wydajność pokazuje CPU procesu względem jednego rdzenia, RSS oraz czasy synchroniczne modułów w oknach pięciosekundowych. Raport wydajnosc.json zapisuje się w pamięci danego świata. Profilowanie ma koszt, więc sam test 1000 wywołań fizyki może być wolniejszy niż w oryginale.

Wersja testowa zachowuje numer 3.2.7 i lokalny podpis ad hoc bez notaryzacji Apple. Aplikacja używa dotychczasowych ustawień, pamięci i aktualizacji. Zamknij poprzednią instancję przed testem. Aktywny tryb deweloperski lub nowsza poprawka może przesłonić kod z paczki. Oryginalna instalacja nie została zmieniona.

## Test na serwerze Minecraft Java 1.21.8 z AI i mapą

Porównano 3.2.7 i Performance 2 na Apple M5. Każda wersja przeszła dwa razy po trzy etapy po 20 s. Kolejność serii to Performance 2, oryginał, oryginał, Performance 2. Bot przechodził około 65 bloków, stawiał ścianę 5 × 4 i zadawał 22–23 trafienia huskowi. Qwen3 4B przez Ollamę odpowiadał dwa razy na etap, a skrypt sterował zadaniami. Po nieudanej próbie wstępnej jawnie wyłączono rozszerzone rozumowanie w żądaniach obu wersji. Chrome bez okna odświeżał mapę co 2 s.

| Etap | CPU rdzenia bota | CPU łącznie | Suma RSS | Czas GPU Metal |
|---|---:|---:|---:|---:|
| Chodzenie | −32,4% | −21,8% | +0,2% | +5,3% |
| Budowanie | −54,7% | −40,4% | +0,2% | +4,8% |
| Walka | −26,1% | −13,2% | +0,4% | +6,0% |
| Zmiana średniej | −36,7% | −23,8% | +0,2% | +5,4% |

Łącznie uwzględniono proces Node bota, Chrome i Ollamę. Pominięto serwer Java oraz okno Electron. Suma RSS może liczyć wielokrotnie pamięć współdzieloną. Czas GPU to przyrost licznika Metal dla przeglądarki i Ollamy. Liczba wygenerowanych tokenów wzrosła z 464 do 515. Wyniki tych krótkich prób nie potwierdzają oszczędności RAM ani GPU w aktywnej grze.
