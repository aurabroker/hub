# Linki z UTM w szablonach Resend

Stan na 2026-12-21. Dotyczy 13 szablonów zapisanych w Resend.

HUB sam dopisuje `utm_*` tylko do maili z treścią z Edytora e-mail. Szablon Resend
wychodzi dokładnie taki, jak jest zapisany w Resend (`sender.ts`, gałąź `templateId`).
Link bez UTM w takim mailu nie jest przypisany do kampanii: wejście z niego trafia
w panelu do „wejść bezpośrednich” albo do „Poleceń”. Dlatego parametry trzeba wpisać
w szablonie ręcznie. Wszystkie adresy poniżej są zbudowane funkcją HUB `buildUtmUrl`
(`src/lib/utm.ts`), więc normalizacja jest taka sama jak w generatorze linków.

## Jak podmienić link w Resend

1. Resend → **Templates** → otwórz szablon (nazwa i alias są w nagłówku każdej sekcji niżej).
2. Kliknij element (przycisk, obraz, tekst linku) → w polu linku wklej adres z kolumny
   „link z UTM”. Kolejność w bloku „Do skopiowania” jest taka sama jak w tabeli.
3. Jeśli szablon ma osobną wersję tekstową (**Plain text**), podmień tam te same adresy.
   Uwagi przy szablonach mówią, gdzie to jest potrzebne.
4. **Publish.** Zmiana w szkicu nie wpływa na wysyłki, dopóki nie opublikujesz.
5. HUB trzyma odczyt szablonu w pamięci do 5 minut. Wysyłka zaraz po publikacji może
   jeszcze pójść ze starą wersją, więc odczekaj chwilę przed wysyłką testową.

`{{{RESEND_UNSUBSCRIBE_URL}}}`: żaden z 13 szablonów go nie używa, więc nie ma tu
nic do naprawy. Gdyby pojawił się w nowym szablonie, zamień go na `{{{link_wypisu}}}`.
Przy wysyłce z HUB `RESEND_UNSUBSCRIBE_URL` nie działa (README).

## Konwencja

| Parametr | Wartość | Uwagi |
|---|---|---|
| `utm_source` | `email` | jest w słowniku HUB |
| `utm_medium` | `email` | jest w słowniku HUB |
| `utm_campaign` | kod sekcji HUB po `slugifyUtm`: `utrata_dochodu` → `utrata-dochodu`, `grupa_otwarta_promo_2026` → `grupa-otwarta-promo-2026`, `swieta_2026_zyczenia` → `swieta-2026-zyczenia`, `oc`, `tax`, `grupowe`, `newsletter11102026` | tak samo robi automat HUB dla sekcji z Edytora, więc raporty grupują się jednakowo |
| `utm_campaign` (mail transakcyjny) | krótka nazwa z aliasu: `polisa-wystawiona`, `nnw-polisa-wystawiona` | te szablony nie należą do żadnej sekcji |
| `utm_campaign` (SZKIC) | kod sekcji, którą szkic ma zastąpić: OC → `oc`, TAX → `tax`, utrata dochodu → `utrata-dochodu`, święta z ofertą → `swieta-2026-oferta` | przy każdym szkicu jest napisane, skąd wartość |
| `utm_content` | miejsce linku w mailu: `baner`, `logo`, `przycisk-…`, `link-…`, `podpis-www`, `stopka-www` | unikalne w obrębie jednego szablonu |

**Po co `utm_content` jako miejsce linku.** Jeden mail ma kilka linków, często do tej
samej strony. `utm_content` mówi, który z nich kliknięto: baner, przycisk czy link
w tekście. Automat HUB wpisuje w `utm_content` nazwę kampanii masowej, ale szablon
Resend jest statyczny i nie wie, w której kampanii zostanie wysłany. Dlatego tu
`utm_content` oznacza miejsce, a nie kampanię.

**Link do strony w stopce.** W stopkach 13 szablonów Resend (stan 2026-12-21) nie ma
dziś żadnego linku do strony: są tylko PDF-y na `pliki.auraexpert.pl` (niemierzone),
adresy e-mail, profile social i strony ERGO Hestii — nie ma tu czego oznaczać. Wyjątek
to podpis w mailach „polisa wystawiona” (link do utratadochodu.pl, `podpis-www`, niżej).
Stopka z repo (`docs/email-footer.html`) linkuje do `auraexpert.pl`; w treściach
z Edytora HUB dopisuje UTM sam. Jeśli wkleisz ją do szablonu Resend albo dodasz w stopce
link do strony, użyj (podstaw kod sekcji; `auraexpert.pl` bez `www.`, bo tylko taki
adres mierzy analityka):
`https://auraexpert.pl/?utm_source=email&utm_medium=email&utm_campaign=<kod-sekcji>&utm_content=stopka-www`
Dla stopki z linkiem do utratadochodu.pl:
`https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=<kod-sekcji>&utm_content=stopka-www`

**Pełny adres, nie krótki link.** Resend sam liczy kliknięcia każdego linku, a krótki
link dokłada jedno przekierowanie. W mailu wklejaj pełny adres z UTM. Krótki link
`hub.utratadochodu.pl/l/…` przydaje się w druku i w kodach QR.

**Czego nie oznaczamy.** Linki wypisu (`{{{link_wypisu}}}` i `mailto:…?subject=Wypisz…`),
`{{{pliki_html}}}`, `mailto:`, `tel:`, profile w social mediach (Facebook, YouTube itd.)
i obce serwisy (Outlook, ergohestia.pl, bsbox.pl, beautyrazem.pl). Na naszych hostach,
których analityka nie mierzy (`pliki.`, `media.`, `wnioski.auraexpert.pl`,
`app.utratadochodu.pl`), **UTM nic nie da — analityka nie mierzy tego adresu.** Takie
linki zostają, jak są. Mierzone hosty: `MEASURED_HOSTS` w `src/lib/analytics.ts`.

## Spis szablonów

| Szablon | Alias | Status | Sekcja HUB | Linki do zmiany |
|---|---|---|---|---|
| Beauty Insurance Details | `beauty-insurance-details` | opublikowany | `oc` | 1 (martwy baner, wymaga decyzji o celu) |
| Tax Protect Proposal | `tax-protect-proposal` | opublikowany | `tax` | 0 (brak linków do stron) |
| Beauty Polisa Offer | `beauty-polisa-offer` | opublikowany | `utrata_dochodu` | 1 (HTML + wersja tekstowa) |
| Grupa Otwarta | `grupa-otwarta` | opublikowany | `grupowe` | 3 (w tym martwy baner) |
| Utrata Dochodu Newsletter | `utrata-dochodu-newsletter` | opublikowany | `newsletter11102026` | 11 |
| Grupa Otwarta – promocja 2026 | `grupa-otwarta-promocja-2026` | opublikowany | `grupa_otwarta_promo_2026` | 5 (4 w HTML, 1 w wersji tekstowej) |
| Święta 2026 – życzenia | `swieta-2026-zyczenia` | opublikowany | `swieta_2026_zyczenia` | 0 (brak linków do stron) |
| Beauty Polisa – polisa wystawiona | `beauty-polisa-wystawiona` | opublikowany | brak (transakcyjny) | 1 |
| Beauty Polisa – NNW polisa wystawiona | `beauty-nnw-polisa-wystawiona` | opublikowany | brak (transakcyjny) | 1 |
| SZKIC Beauty OC v3 + wniosek mienie | `szkic-beauty-oc-v3-wniosek-mienie` | szkic | brak (zastąpi `oc`) | 2 (ręcznie, zmienna w adresie) |
| SZKIC TAX Protect v3 + wniosek mienie | `szkic-tax-protect-v3-wniosek-mienie` | szkic | brak (zastąpi `tax`) | 0 |
| SZKIC Utrata dochodu v3 + wniosek mienie | `szkic-utrata-dochodu-v3-wniosek-mienie` | szkic | brak (zastąpi `utrata_dochodu`) | 2 |
| SZKIC Święta 2026 – z ofertą | `szkic-swieta-2026-oferta` | szkic | brak (`swieta-2026-oferta`) | 1 |

**Uwaga: zepsute linki.** Sprawdzone 2026-12-21 (adres bez parametrów, z podążaniem
za przekierowaniami): wszystkie strony docelowe na `utratadochodu.pl` (`/`, `/wniosek/`,
`/kalkulator/`, trzy artykuły z newslettera), `ergo.beautypolisa.eu/` i
`ergo.auraexpert.pl/wniosek` odpowiadają 200, bez przekierowań. Zepsutych nie ma.
**Niesprawdzony** został `konsultacja.beautypolisa.eu` (proponowany cel banera
w „Beauty Insurance Details” i wartość domyślna `{{{link_wniosku}}}`), bo sieć, z której
robiono sprawdzenie, nie dopuszcza tego hosta. Otwórz go ręcznie przed wklejeniem.

---

## Szablony używane w sekcjach HUB

### Beauty Insurance Details

Alias `beauty-insurance-details` · opublikowany · sekcja `oc` (Ubezpieczenie OC) ·
temat: „Beauty❤️Polisa - Propozycja ubezpieczenia OC dla Ciebie!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | baner główny w nagłówku (obraz) | obraz „Beauty Polisa” | `#` (martwy) | `https://konsultacja.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=baner` |

Do skopiowania:

```
https://konsultacja.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=baner
```

Nie ruszaj: 6 PDF-ów na `pliki.auraexpert.pl` (listy zabiegów, ankieta, informacja
o dystrybutorze, RODO; analityka nie mierzy tego adresu), „Zarezerwuj termin”
(outlook.office.com, obcy serwis), `tel:`, 2 × `mailto:`, ikona Facebooka.

Uwagi:
- **Do decyzji: cel banera.** Dziś baner prowadzi do `#`, czyli donikąd. `beautypolisa.eu`
  nie ma jeszcze strony, więc proponuję `konsultacja.beautypolisa.eu` (mierzony host).
  Przed wklejeniem otwórz ten adres i sprawdź, czy to właściwa strona dla oferty OC.
  Przy innym celu zostaw te same parametry, zmień tylko początek adresu.
- W szablonie nie ma żadnego linku wypisu (ani `{{{link_wypisu}}}`, ani mailto). To nie
  jest sprawa UTM, ale przy wysyłce ofertowej warto go dodać.

### Tax Protect Proposal

Alias `tax-protect-proposal` · opublikowany · sekcja `tax` (Ochrona karno-skarbowa) ·
temat: „Beauty❤️Polisa - Propozycja ubezpieczenia podatkowego - TAX Protect!”

Nie ma linków do oznaczenia. Mail ma tylko `tel:`, `mailto:` i wypis przez mailto,
a baner i logo nie są klikalne.

Jeśli mail ma dawać ruch widoczny w analityce, trzeba **dodać** link, np. owinąć baner
w link do mierzonej strony z `utm_campaign=tax&utm_content=baner`. Nie linkuj na
`beautypolisa.eu`, bo ta strona jeszcze nie działa.

Nie ruszaj: `tel:`, `mailto:zgloszenie@…`, „Wypisz się z listy” (mailto).

### Beauty Polisa Offer

Alias `beauty-polisa-offer` · opublikowany · sekcja `utrata_dochodu` (Ubezpieczenie utraty
dochodu) · temat: „[Beauty❤️Polisa] Ubezpieczenie utraty dochodu - wypełnij wniosek i czekaj na ofertę!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | ostatni blok „Przygotowanie wiążącej oferty”, zdanie „Wejdź na stronę … i wypełnij wniosek”, **także w wersji tekstowej** | utratadochodu.pl | `https://bit.ly/utrata_dochodu` | `https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=link-wniosek` |

Do skopiowania:

```
https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=link-wniosek
```

Uwagi:
- Dziś bit.ly przekierowuje na
  `https://utratadochodu.pl/?utm_source=beauty&utm_medium=email&utm_campaign=hub2026&utm_content=link`.
  Zmiana: `utm_source` beauty → email, `utm_campaign` hub2026 → utrata-dochodu,
  `utm_content` link → link-wniosek.
- Cel zmieniam ze strony głównej na `/wniosek/`, bo treść mówi „wypełnij wniosek”
  (`utratadochodu.pl/wniosek/` odpowiada 200). Jeśli wolisz zostać przy stronie głównej:
  `https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=link-wniosek`
- **Nie zmieniaj celu w Bitly.** To zmieniłoby link także we wszystkich wysłanych już mailach.
  Podmień adres w szablonie.
- Podmień adres w obu wersjach: w HTML i w wersji tekstowej (tam bit.ly stoi jawnie).
- Tekst linku pokazuje domenę, a href prowadzi na bit.ly. Filtry antyspamowe źle to
  oceniają, więc bezpośredni adres pomaga też w dostarczalności.
- W szablonie nie ma linku wypisu. To nie jest sprawa UTM, ale warto dodać `{{{link_wypisu}}}`.

### Grupa Otwarta

Alias `grupa-otwarta` · opublikowany · sekcja `grupowe` (Ubezpieczenia grupowe) ·
temat: „Beauty❤️Polisa - Grupa Otwarta!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | baner/logo w nagłówku (obraz) | obraz „Beauty Polisa” | pusty (martwy) | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=baner` |
| 2 | przycisk główny 1, lewa kolumna („Wybieram polisę grupową!”) | Wybierz → | `https://ergo.auraexpert.pl/wniosek?branza=beauty` | `https://ergo.auraexpert.pl/wniosek?branza=beauty&utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=przycisk-polisa-grupowa` |
| 3 | przycisk główny 2, prawa kolumna („Wybieram Grupę Otwartą!”) | Wybierz → | `https://ergo.beautypolisa.eu/` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=przycisk-grupa-otwarta` |

Do skopiowania:

```
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=baner
https://ergo.auraexpert.pl/wniosek?branza=beauty&utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=przycisk-polisa-grupowa
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupowe&utm_content=przycisk-grupa-otwarta
```

Nie ruszaj: miniatura wideo (youtu.be), „Zarezerwuj termin” (outlook.office.com),
`tel:`, 2 PDF-y na `pliki.auraexpert.pl` (analityka nie mierzy tego adresu),
2 × `mailto:`, ikona Facebooka, wypis „tutaj” (mailto).

Uwagi:
- Link 2 ma już parametr `branza=beauty`. Zostaje, a UTM-y idą po nim przez `&`.
- Baner proponuję skierować na kalkulator ERGO Razem (`ergo.beautypolisa.eu`). Jeśli
  ma prowadzić gdzie indziej, zmień tylko początek adresu.
- Dwa przyciski prowadzą w różne miejsca. Dzięki różnym `utm_content` widać, który zadziałał.
- Wersja tekstowa ma te same adresy jako gołe URL-e, więc podmień je i tam.
- Poza UTM: ukryty tekst podglądu (preheader) mówi o OC dla salonów, a mail jest
  o ubezpieczeniu grupowym. Najpewniej został skopiowany z szablonu OC.

### Utrata Dochodu Newsletter

Alias `utrata-dochodu-newsletter` · opublikowany · sekcja `newsletter11102026`
(NewsletterUD_11-10-2026) · temat: „ZUS liczy zasiłek od deklaracji, nie od faktur.”

Wszystkie 11 linków ma już UTM, ale z innymi wartościami: `utm_source=newsletter` → `email`,
`utm_campaign=newsletter_2026_10` → `newsletter11102026` (kod sekcji). Do tego
`utm_content` było wspólne dla kilku linków (np. trzy razy `temat-numeru`), więc
dostaje końcówkę z miejscem: `-obraz`, `-tytul`, `-przycisk`/`-link`. Początek zostaje,
więc wpisy łatwo zsumować po artykule.

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | logo w nagłówku | UtrataDochodu.pl (logo) | `https://utratadochodu.pl/?utm_source=newsletter&utm_medium=email&utm_campaign=newsletter_2026_10&utm_content=logo` | `https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=logo` |
| 2 | Temat numeru: obraz | (obraz) Zawał albo udar… | `…/blog/zawal-udar-utrata-dochodu/?…&utm_content=temat-numeru` | `https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-obraz` |
| 3 | Temat numeru: tytuł (H1) | Zawał albo udar… | `…/blog/zawal-udar-utrata-dochodu/?…&utm_content=temat-numeru` | `https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-tytul` |
| 4 | Temat numeru: przycisk | Przeczytaj artykuł | `…/blog/zawal-udar-utrata-dochodu/?…&utm_content=temat-numeru` | `https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-przycisk` |
| 5 | Warto przeczytać, lewa kolumna: obraz | (obraz) Wypadek przy pracy… | `…/blog/wypadek-przy-pracy-…-po-182-dniach/?…&utm_content=artykul-2` | `https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-obraz` |
| 6 | Warto przeczytać, lewa kolumna: tytuł (H3) | Wypadek przy pracy… | `…/blog/wypadek-przy-pracy-…-po-182-dniach/?…&utm_content=artykul-2` | `https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-tytul` |
| 7 | Warto przeczytać, lewa kolumna: link pod opisem | Czytaj dalej → | `…/blog/wypadek-przy-pracy-…-po-182-dniach/?…&utm_content=artykul-2` | `https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-link` |
| 8 | Warto przeczytać, prawa kolumna: obraz | (obraz) 290 000 000 dni… | `…/blog/290000000-dni-na-zwolnieniu-l4/?…&utm_content=artykul-3` | `https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-obraz` |
| 9 | Warto przeczytać, prawa kolumna: tytuł (H3) | 290 000 000 dni na zwolnieniu L4 | `…/blog/290000000-dni-na-zwolnieniu-l4/?…&utm_content=artykul-3` | `https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-tytul` |
| 10 | Warto przeczytać, prawa kolumna: link pod opisem | Czytaj dalej → | `…/blog/290000000-dni-na-zwolnieniu-l4/?…&utm_content=artykul-3` | `https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-link` |
| 11 | ramka kalkulatora: przycisk | Otwórz kalkulator | `…/kalkulator/?…&utm_content=kalkulator` | `https://utratadochodu.pl/kalkulator/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=kalkulator` |

W kolumnie „obecny link” `?…` oznacza `?utm_source=newsletter&utm_medium=email&utm_campaign=newsletter_2026_10`.

Do skopiowania:

```
https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=logo
https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-obraz
https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-tytul
https://utratadochodu.pl/blog/zawal-udar-utrata-dochodu/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=temat-numeru-przycisk
https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-obraz
https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-tytul
https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-2-link
https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-obraz
https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-tytul
https://utratadochodu.pl/blog/290000000-dni-na-zwolnieniu-l4/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=artykul-3-link
https://utratadochodu.pl/kalkulator/?utm_source=email&utm_medium=email&utm_campaign=newsletter11102026&utm_content=kalkulator
```

Nie ruszaj: `tel:` w ramce kalkulatora, wypis „się wypisać z newslettera” (mailto).

Uwagi:
- Numer z października jest już wysłany. Zmiana szablonu nie zmieni wysłanych maili,
  więc stare wejścia zostaną w danych pod kampanią `newsletter-2026-10`. Nowe nazwy
  obowiązują od następnej wysyłki tym szablonem.
- Przy kolejnym numerze (nowa sekcja w HUB) podmień `utm_campaign` na kod nowej sekcji.
- Wersja tekstowa jest generowana z HTML, więc nie trzeba jej poprawiać osobno.

### Grupa Otwarta – promocja 2026

Alias `grupa-otwarta-promocja-2026` · opublikowany · sekcja `grupa_otwarta_promo_2026` ·
temat: „Codziennie dbacie o innych. A kto zadba o Was?”

UTM-y już są i `utm_content` dobrze opisuje miejsce. Zmienia się tylko kampania:
`grupa-otwarta-promocja-2026` (z aliasu) → `grupa-otwarta-promo-2026` (kod sekcji).

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | zdjęcie główne pod banerem (tylko HTML) | (obraz) trzy przyjaciółki z konfetti | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promocja-2026&utm_content=zdjecie` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=zdjecie` |
| 2 | przycisk pod sekcją korzyści (także w wersji tekstowej) | Sprawdźcie swoją składkę → | `…&utm_campaign=grupa-otwarta-promocja-2026&utm_content=korzysci` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=korzysci` |
| 3 | link pod tabelą składek (tylko HTML) | ergo.beautypolisa.eu | `…&utm_campaign=grupa-otwarta-promocja-2026&utm_content=skladki` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=skladki` |
| 4 | główny przycisk CTA (różowy) | Chcę przystąpić do ERGO Razem → | `…&utm_campaign=grupa-otwarta-promocja-2026&utm_content=przycisk` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=przycisk` |
| 5 | **tylko wersja tekstowa**, odpowiednik głównego CTA | Chcę przystąpić do ERGO Razem | `…&utm_campaign=grupa-otwarta-promocja-2026&utm_content=tekst` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=tekst` |

Do skopiowania:

```
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=zdjecie
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=korzysci
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=skladki
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=przycisk
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=grupa-otwarta-promo-2026&utm_content=tekst
```

Nie ruszaj: `tel:`, `mailto:` (kontakt, IOD), regulamin promocji (cdn.bsbox.pl),
2 linki do ergohestia.pl, 2 PDF-y na `pliki.auraexpert.pl` (analityka nie mierzy tego
adresu), wypis (mailto), ikona Facebooka.

Uwagi:
- **Do decyzji przed zmianą.** Jeśli kampania tą sekcją już wysyła, po zmianie raport
  pokaże dwie nazwy: `grupa-otwarta-promocja-2026` (wcześniejsze wysyłki)
  i `grupa-otwarta-promo-2026` (późniejsze). Promocja trwa do 04.01.2027, więc
  rozsądnie jest zmienić przed następną wysyłką albo zostawić do końca promocji.
- Link 5 jest tylko w wersji tekstowej i tam trzeba go podmienić. Link 2 jest w obu wersjach.
- W wersji tekstowej w miejscu linku 3 stoi goły napis `ergo.beautypolisa.eu` bez UTM.
  Klient poczty może zrobić z niego link, a wejście z niego policzy się jako bezpośrednie.

### Święta 2026 – życzenia

Alias `swieta-2026-zyczenia` · opublikowany · sekcja `swieta_2026_zyczenia` ·
temat: „Spokojnych Świąt, Beauty❤️Rodzino!”

Nie ma linków do oznaczenia: 3 × `mailto:`, `tel:` i 2 PDF-y na `pliki.auraexpert.pl`
(analityka nie mierzy tego adresu). Logo nie jest klikalne.

Jeśli chcesz mierzyć ruch z tego maila, dodaj link (np. logo) do mierzonej strony
z `utm_campaign=swieta-2026-zyczenia&utm_content=logo`.

Nie ruszaj: `mailto:` (kontakt, IOD), `tel:`, PDF-y, wypis (mailto).

---

## Maile transakcyjne (bez sekcji HUB)

### Beauty Polisa – polisa wystawiona

Alias `beauty-polisa-wystawiona` · opublikowany · bez sekcji ·
temat: „[POLISA {{{NR_POLISY}}}] Twoja Beauty❤️Polisa! Jesteś ubezpieczona!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | podpis, link do strony (lewy) | utratadochodu.pl | `https://utratadochodu.pl` | `https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=polisa-wystawiona&utm_content=podpis-www` |

Do skopiowania:

```
https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=polisa-wystawiona&utm_content=podpis-www
```

Nie ruszaj: 8 PDF-ów na `pliki.auraexpert.pl` (analityka nie mierzy tego adresu),
`mailto:`, `tel:`, `beautyrazem.pl/polisa` (nie jest mierzony), Facebook, YouTube.

Uwagi:
- Jeśli szablon ma własną wersję tekstową z tym adresem, podmień go i tam.
- Mail Beauty❤️Polisa linkuje w podpisie do utratadochodu.pl. Docelowo pasowałby
  `beautypolisa.eu`, ale ta strona jeszcze nie działa.

### Beauty Polisa – NNW polisa wystawiona

Alias `beauty-nnw-polisa-wystawiona` · opublikowany · bez sekcji ·
temat: „[POLISA {{{NR_POLISY}}}] Twoja Beauty❤️Polisa NNW! Jesteś ubezpieczona!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | podpis, link do strony (lewy) | utratadochodu.pl | `https://utratadochodu.pl` | `https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=nnw-polisa-wystawiona&utm_content=podpis-www` |

Do skopiowania:

```
https://utratadochodu.pl/?utm_source=email&utm_medium=email&utm_campaign=nnw-polisa-wystawiona&utm_content=podpis-www
```

Nie ruszaj: 7 PDF-ów na `pliki.auraexpert.pl` (analityka nie mierzy tego adresu),
ergohestia.pl, 3 × `tel:`, `mailto:`, `beautyrazem.pl/polisa` (nie jest mierzony),
Facebook, YouTube.

Uwaga: wersja tekstowa ma te same adresy co HTML, więc podmień adres w obu.

---

## Szkice (SZKIC)

Szkice nie są opublikowane, więc HUB ich jeszcze nie wysyła. Linki poprawione teraz
będą od razu dobre w dniu publikacji.

### SZKIC Beauty OC v3 + wniosek mienie

Alias `szkic-beauty-oc-v3-wniosek-mienie` · szkic · bez sekcji, ma zastąpić szablon
sekcji `oc`, stąd `utm_campaign=oc` · temat: „Beauty❤️Polisa - Propozycja ubezpieczenia OC dla Ciebie!”

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | główny przycisk w granatowym bloku na górze | Wypełnij wniosek OC | `{{{link_wniosku}}}` | ręcznie, patrz niżej |
| 2 | drugi przycisk, pod sekcją „Podstawowe wyłączenia” | Wypełnij wniosek OC | `{{{link_wniosku}}}` | ręcznie, patrz niżej |

**Zmienna w adresie — ręcznie.** `{{{link_wniosku}}}` jest wstawiana przy wysyłce
i najpewniej jest inna dla każdego odbiorcy („link osobisty, działa 30 dni”). Końcówkę
z UTM można dokleić w szablonie za zmienną, ale znak łączący zależy od tego, co jest
w zmiennej:
- adres bez `?` (np. wartość domyślna `https://konsultacja.beautypolisa.eu/w`) → dopisz `?`,
- adres, który ma już `?` (np. `…/w?t=abc123`) → dopisz `&`.

Wariant z `?`:

```
{{{link_wniosku}}}?utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=wniosek-oc-gora
{{{link_wniosku}}}?utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=wniosek-oc-dol
```

Wariant z `&`:

```
{{{link_wniosku}}}&utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=wniosek-oc-gora
{{{link_wniosku}}}&utm_source=email&utm_medium=email&utm_campaign=oc&utm_content=wniosek-oc-dol
```

Pierwsza linia to przycisk górny, druga dolny. Najpewniej jest dopisać UTM tam, gdzie
powstaje wartość `link_wniosku`. HUB tej zmiennej nie ustawia (w repo nie ma do niej
odwołań), więc trzeba ustalić, co ją wypełnia. Do tego czasu sprawdź na teście, czy
doklejony adres się otwiera.

Nie ruszaj: przycisk „Wypełnij wniosek o ubezpieczenie mienia” na `wnioski.auraexpert.pl`
(ma UTM z `utm_campaign=oferta-oc`, ale analityka nie mierzy tego adresu, więc UTM nic
nie da), 6 PDF-ów na `pliki.auraexpert.pl`, kalendarz Outlook, `tel:`, 2 × `mailto:`.

Uwagi:
- Zmienna `link_konsultacji` jest zadeklarowana, ale nieużyta. Kalendarz jest wpisany na
  sztywno jako adres Outlooka, więc kliknięcie omija mierzony `konsultacja.beautypolisa.eu`.
- Brak linku wypisu. Przed wysyłką ofertową dodaj `{{{link_wypisu}}}`.

### SZKIC TAX Protect v3 + wniosek mienie

Alias `szkic-tax-protect-v3-wniosek-mienie` · szkic · bez sekcji, ma zastąpić szablon
sekcji `tax` · temat: „Beauty❤️Polisa: TAX Protect od 1532 zł rocznie”

Nie ma linków do oznaczenia. Oba główne przyciski to `mailto:` z gotowym tematem
(UTM nie da się dodać do maila). Przycisk mienia prowadzi na `wnioski.auraexpert.pl`:
UTM nic nie da, analityka nie mierzy tego adresu.

Nie ruszaj: 2 × przycisk „Poproś o wniosek TAX Protect” (mailto), przycisk mienia
(`wnioski.`), kalendarz Outlook, `tel:`, 2 × `mailto:`, 2 PDF-y.

Uwagi:
- Dwa identyczne przyciski mailto nie dadzą się rozróżnić. Jeśli to ważne, różnicuj
  temat maila, np. „[góra]” i „[dół]”.
- Brak linku wypisu. Przed wysyłką dodaj `{{{link_wypisu}}}`.

### SZKIC Utrata dochodu v3 + wniosek mienie

Alias `szkic-utrata-dochodu-v3-wniosek-mienie` · szkic · bez sekcji, ma zastąpić szablon
sekcji `utrata_dochodu`, stąd `utm_campaign=utrata-dochodu` · temat: „Beauty❤️Polisa:
co, jeśli przez 6 tygodni nie możesz pracować?”

Zmienia się tylko kampania: `oferta-utrata-dochodu` → `utrata-dochodu`. `utm_content` zostaje.

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | główny przycisk w granatowym nagłówku | Policz swoją składkę | `https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=oferta-utrata-dochodu&utm_content=przycisk` | `https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=przycisk` |
| 2 | drugi przycisk pod sekcją „Za co polisa nie zapłaci” | Policz swoją składkę | `…&utm_campaign=oferta-utrata-dochodu&utm_content=przycisk-dol` | `https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=przycisk-dol` |

Do skopiowania:

```
https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=przycisk
https://utratadochodu.pl/wniosek/?utm_source=email&utm_medium=email&utm_campaign=utrata-dochodu&utm_content=przycisk-dol
```

Nie ruszaj: przycisk mienia na `wnioski.auraexpert.pl` (analityka nie mierzy tego adresu),
kalendarz Outlook, `tel:`, 2 × `mailto:`, 2 PDF-y.

Uwagi:
- Wersja tekstowa ma te same 9 linków co HTML, więc podmień oba adresy także w niej.
- Brak linku wypisu. Przed wysyłką dodaj `{{{link_wypisu}}}`.

### SZKIC Święta 2026 – z ofertą

Alias `szkic-swieta-2026-oferta` · szkic · bez sekcji · `utm_campaign=swieta-2026-oferta`
(z aliasu, bo szkic nie zastępuje żadnego istniejącego szablonu) · temat: „Spokojnych
Świąt! I trzy rzeczy do sprawdzenia przed Nowym Rokiem”

Zmienia się tylko kampania: `swieta-2026` → `swieta-2026-oferta`.

| # | Gdzie w mailu | Tekst linku | Obecny link | Link z UTM |
|---|---|---|---|---|
| 1 | ramka promocji ERGO Razem, przycisk (granatowy) | Sprawdź swoją składkę | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=swieta-2026&utm_content=ergo-przycisk` | `https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=swieta-2026-oferta&utm_content=ergo-przycisk` |

Do skopiowania:

```
https://ergo.beautypolisa.eu/?utm_source=email&utm_medium=email&utm_campaign=swieta-2026-oferta&utm_content=ergo-przycisk
```

Nie ruszaj: przycisk mienia na `wnioski.auraexpert.pl` i link `beautyrazem.pl/polisa`
(oba mają UTM, ale analityka nie mierzy tych adresów), 5 PDF-ów na `pliki.auraexpert.pl`,
2 linki do ergohestia.pl, 2 × `mailto:` (kontakt, IOD), `tel:`, wypis (mailto).

Uwagi:
- Jeśli założysz dla tego maila sekcję w HUB, `utm_campaign` ma być jej kodem po
  `slugifyUtm`. Kod `swieta_2026_oferta` da `swieta-2026-oferta`, czyli to samo.
  Jeśli wyślesz go w sekcji `swieta_2026_zyczenia`, użyj `swieta-2026-zyczenia`.

---

## Jak sprawdzić, że działa

1. Po publikacji odczekaj ok. 5 minut (pamięć podręczna HUB) i wyślij test: wysyłką testową z Resend
   albo z HUB na własny adres.
2. Kliknij każdy podmieniony link. Sprawdź w pasku adresu, że strona otworzyła się
   z kompletem `utm_*`, a nie przez przekierowanie, które je gubi.
3. **`/utm/raport`**: kampania = kod sekcji (np. `utrata-dochodu`), źródło `email`.
   Wejścia z pełnych adresów pokazują się w kolumnie wejść. W kolumnie kliknięć będzie 0,
   bo to nie są krótkie linki `/l/…`, i to jest w porządku.
4. **`/analityka` → „Ruch z kampanii”**: najpewniej następnego dnia. Wejście ma tam
   `utm_source=email` i `utm_content` z miejscem linku.
5. Kliknięcia każdego linku osobno liczy też Resend (statystyki wysyłki). Różne
   `utm_content` sprawiają, że linki do tej samej strony liczą się tam osobno.

Sekcje z treścią z Edytora HUB (np. konsultacja) HUB oznacza automatycznie przy wysyłce,
dlatego nie ma ich w tym dokumencie.

Adresy w tym pliku wygenerował skrypt, który woła `buildUtmUrl` z `src/lib/utm.ts`.
Przy nowej sekcji zbuduj link w generatorze UTM w HUB (`/utm`) albo według tej samej
konwencji.
