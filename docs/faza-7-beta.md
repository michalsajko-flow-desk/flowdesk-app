# Fáza 7 – pripravenosť na prvých reálnych používateľov (uzavretá beta)

Rozhodnutia (Michal, 20. 12. 2026): **uzavretá beta** (ľudí pozýva admin projektu v aplikácii), pozývanie a komponenty spravuje **len admin**, notifikácie **zatiaľ len v aplikácii**.

## Čo pribudlo
| Oblasť | V aplikácii | Kto smie |
| --- | --- | --- |
| **Projekty** | prepínač vľavo hore, + Nový projekt (názov + skratka kľúčov, napr. `OR` → OR-12), premenovanie | nový projekt: ktokoľvek prihlásený (stane sa adminom); premenovanie: admin |
| **Členovia projektu** | ⚙ → Členovia: pozvať e-mailom, rola člen/admin, odobrať; čakajúce pozvánky (text pozvánky na skopírovanie, zrušiť) | admin; odísť z projektu môže každý (okrem posledného admina) |
| **Komponenty** | ⚙ → Komponenty: pridať, premenovať, poradie ↑↓, zmazať s presunom tém | admin |
| **Témy** | ⋯ v hlavičke témy: upraviť (názov, komponent), archivovať/obnoviť, zmazať (prepísaním názvu); ⚙ → Archív tém | zakladateľ témy alebo admin projektu |
| **Členovia témy** | ako doteraz + admin projektu môže zastúpiť zakladateľa | zakladateľ / admin |
| **Úlohy** | ⋯ v paneli úlohy aj pri podúlohe: premenovať, odovzdať/preradiť, stiahnuť z kontroly, zrušiť (dôvod), znovu otvoriť (dôvod) | podľa backlogu bod 4 (menu ponúkne len povolené) |
| **Správy** | ⋯ pri vlastnej správe: upraviť („upravené“), zmazať („Správa bola zmazaná“) | autor |
| **Profil** | menu s menom → Môj profil: meno (jedno slovo, jedinečné v tíme) a farba | každý sám sebe |

Pozvánka: **existujúci účet** sa pridá do projektu hneď; **nový e-mail** dostane pozvánku a po prvom prihlásení (e-mail + kód) je členom. Aplikácia zatiaľ neposiela pozývací e-mail – admin skopíruje pripravený text a pošle ho cez Teams/e-mail.

Zrušená úloha: sivá, preškrtnutá, nepočíta sa do pokroku témy (7/9 namiesto 7/10), nie je v Moje úlohy. Znovu otvorená úloha sa riešiteľovi ukáže vo „Vrátené mne“ s dôvodom.

## Nasadenie (poradie je dôležité)
1. **Supabase → SQL Editor:** otvor `supabase/006_beta.sql`, skopíruj celý obsah, **Run**. Dáta sa nemažú. (Ak by hlásilo chybu, nič sa nezapíše – pošli mi text chyby.)
2. Kontrola v SQL Editore: `select public.is_project_admin(id), name from public.projects;` – beží bez chyby (výsledok `false` je v SQL Editore v poriadku, nie si tam prihlásený).
3. **Merge PR** → Cloudflare Pages nasadí novú verziu.
4. Ak **ty nie si admin** projektu (pôvodný seed): `update public.project_members set role = 'admin' where user_id = (select id from public.profiles where email = 'tvoj@email.sk');`

> Pozor na poradie: nová aplikácia bez migrácie 006 nenačíta dáta (chýbajú stĺpce). Stará aplikácia s migráciou 006 funguje ďalej.

## Testovací zoznam (deploy preview, mobil + PC)
- [ ] ⚙ → Členovia: pozvi nový e-mail → objaví sa v „Čakajú“, Kopírovať text funguje; prihlás sa tým e-mailom v anonymnom okne → je členom, vidí projekt.
- [ ] Pozvi e-mail, ktorý už má účet v inom projekte → hneď je členom (bez pozvánky).
- [ ] Rola: urob niekoho adminom a späť; posledného admina nejde zmeniť na člena.
- [ ] Komponenty: pridaj, premenuj, posuň, zmaž s presunom tém → témy sú v cieľovom komponente; člen (nie admin) nemá tlačidlá.
- [ ] Nový projekt `Test` / `TS` → prepne sa naň, prázdny stav ponúkne pozvanie; úloha v ňom má kľúč TS-1; Moje úlohy ukazujú úlohy z oboch projektov.
- [ ] Téma ⋯: premenuj (stopa v chate), presuň do iného komponentu, archivuj → zmizne zo zoznamu, je v ⚙ → Archív tém, dá sa len čítať, obnov; zmaž testovaciu tému.
- [ ] Úloha ⋯: premenuj; odovzdaj inému (zadávateľ dostane notifikáciu); zruš s dôvodom (preškrtnutá, pokrok sa prepočíta); znovu otvor (riešiteľ ju má vo „Vrátené mne“); daj Hotovo a stiahni z kontroly.
- [ ] Správa ⋯: uprav (štítok „upravené“), zmaž (ostane „Správa bola zmazaná“) – na mobile je ⋯ viditeľné stále.
- [ ] Profil: zmeň farbu a meno; meno s medzerou alebo meno kolegu odmietne.
- [ ] Druhé zariadenie: zmeny projektu, komponentov a mien sa objavia bez obnovenia stránky.
