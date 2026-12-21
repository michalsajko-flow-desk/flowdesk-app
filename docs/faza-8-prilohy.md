# Fáza 8 – prílohy k úlohám

Rozhodnutia (Michal, 21. 12. 2026): príloha je **správa v chate úlohy** (variant A), **jedno tlačidlo 📎** (na mobile ponúkne fotoaparát, knižnicu aj súbory), nasadiť **už počas pilotu**.

## Čo pribudlo
| Oblasť | V aplikácii |
| --- | --- |
| **📎 v poli na písanie** | v paneli úlohy vždy; v hlavnom chate, len keď píšeš k úlohe (čip „→ FD-12“). Naraz až 5 súborov, voliteľne s textom a @zmienkou. Na PC funguje aj vloženie obrázka (Ctrl+V) a pretiahnutie súboru. |
| **Fotky** | pred nahratím sa zmenšia v prehliadači (dlhšia strana 1600 px, JPEG, zvyčajne 200–400 kB) + náhľad 400 px. Fotka z fotoaparátu iPhonu dostane názov `foto-2026-12-21-14-20.jpg`. |
| **Dokumenty** | PDF, Word, Excel, PowerPoint, ODT/ODS, TXT, CSV, max 10 MB. Iné typy (zip, exe…) aplikácia odmietne. |
| **Zobrazenie** | v chate pod správou: fotky ako náhľady (ťuk → na celú obrazovku + Stiahnuť), dokumenty ako riadok s typom, názvom a veľkosťou (ťuk → otvorí/stiahne). V paneli úlohy sekcia **Prílohy (n)** – všetky súbory úlohy, najnovšie prvé. |
| **Notifikácia** | vlastník úlohy dostane „Nová správa v FD-12“ (pri správe bez textu je v notifikácii „📎 názov súboru“). |
| **Zmazanie** | ⋯ pri vlastnej správe → Zmazať zmaže správu aj jej prílohy (aj súbory v úložisku). |

Bezpečnosť (vynúti databáza, migrácia `007_prilohy.sql`): súkromný bucket `attachments`; nahrávať smie len člen aktívnej (nearchivovanej) témy; súbor otvorí len člen témy a len kým patrí k existujúcej prílohe (podpísaný odkaz platí 1 hodinu); veľkosť a typ súboru berie databáza z úložiska, nie od aplikácie; cudzí nahratý súbor nejde pripojiť k svojej správe.

## Nasadenie (poradie je dôležité)
1. **Supabase → SQL Editor:** otvor `supabase/007_prilohy.sql`, skopíruj celý obsah, **Run**. Dáta sa nemažú.
2. Kontrola: **Supabase → Storage** – je tam bucket `attachments` (Private, limit 10 MB). V SQL Editore `select count(*) from public.attachments;` vráti 0.
3. **Merge PR** → Cloudflare Pages nasadí novú verziu.

> Na rozdiel od 006 tu poradie nevadí: nová aplikácia bez migrácie 007 funguje ďalej (bez príloh – odoslanie prílohy skončí hláškou). Migrácia bez novej aplikácie nič nezmení.

**Miesto:** Supabase Free má 1 GB na súbory. Pri zmenšených fotkách je to rádovo tisíce fotiek – na pilot dosť. Obsadenie: Supabase → Storage → Usage (alebo Settings → Usage).

## Testovací zoznam (deploy preview)
**iPhone (Safari aj ikona na ploche)**
- [ ] V paneli úlohy ťukni na 📎 → ponúkne **Odfotiť / Knižnica fotiek / Vybrať súbor**.
- [ ] Odfoť niečo → v poli sa ukáže náhľad → Odoslať → „Nahrávam…“ → fotka je v chate úlohy aj v hlavnom chate (s pruhom úlohy).
- [ ] Ťukni na fotku → celá obrazovka, otočená správne (na výšku aj na šírku), Stiahnuť funguje, ✕ zavrie.
- [ ] Prilož PDF zo Súborov → riadok „PDF · názov · veľkosť“, ťuk ho otvorí.
- [ ] Pošli 2 fotky + text „@Meno pozri“ naraz → jedna správa, označený človek dostane notifikáciu.
- [ ] Pole na písanie s prílohou nie je odrezané klávesnicou.

**Android (Chrome)**
- [ ] 📎 ponúkne fotoaparát aj súbory; fotka z fotoaparátu a Word/Excel z úložiska sa odošlú.

**PC**
- [ ] 📎 → výber viacerých súborov; Ctrl+V snímky obrazovky do poľa; pretiahnutie súboru do poľa.
- [ ] Súbor .zip alebo PDF nad 10 MB → zrozumiteľná hláška, nič sa neodošle.
- [ ] 6 súborov naraz → hláška „najviac 5“.
- [ ] V hlavnom chate bez kontextu úlohy 📎 nie je; po kliknutí na úlohu (čip „→ FD-…“) sa objaví.

**Pravidlá (2 ľudia)**
- [ ] Druhý člen témy vidí fotku aj PDF bez obnovenia stránky.
- [ ] Človek, ktorý nie je členom témy, súbor neotvorí ani cez skopírovaný odkaz (po hodine odkaz vyprší vždy).
- [ ] Zmaž vlastnú správu s prílohou → zmizne aj z „Prílohy (n)“; v Supabase → Storage súbor nie je.
- [ ] Archivovaná téma: 📎 nie je (pole na písanie je skryté), staré prílohy sa dajú otvoriť.

## Mimo rozsahu (backlog)
- Zmazanie jednej prílohy zo správy (dnes sa maže celá správa).
- Náhľad dokumentov v aplikácii (dnes sa otvoria v prehliadači / systémovej aplikácii).
- Upratanie súborov po zmazaní celej témy – súbory zostanú v úložisku; SQL na ich nájdenie je na konci `007_prilohy.sql`.
