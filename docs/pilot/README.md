# Pilot – príprava a priebeh

Cieľ: 3–5 ľudí z jedného tímu používa aplikáciu **2 týždne** na reálnu prácu. Overujeme, či inline diskusia + akceptácia („uzatvára ten, kto zadal“) **znižujú počet stratených a nedotiahnutých úloh**.

## Pred štartom (checklist)
- [ ] **Názov produktu** rozhodnutý → `src/lib/brand.js`, `index.html` (`<title>`, `apple-mobile-web-app-title`), `public/manifest.webmanifest`, Supabase → Authentication → Emails (predmet šablón, Sender name v SMTP).
- [ ] **Vlastná adresa** (voliteľné), napr. `app.michalsajko.sk`: Cloudflare Pages → projekt → Custom domains → Set up → zadaj adresu → v Netlify DNS pridaj CNAME `app` → `flowdesk-pilot.pages.dev`. Potom v Supabase zmeň **Site URL**.
- [ ] **Ukážkové dáta preč:** v SQL Editore `delete from public.topics where name like 'Ukážka%' or name like 'Test%';` (zmaže aj ich úlohy a správy).
- [ ] **Pozvi tím:** `supabase/005_pozvanie.sql` (meno = jedno slovo, jedinečné – kvôli @zmienkam).
- [ ] **Záloha:** Supabase Free nemá obnovu k bodu v čase. Pred štartom a raz týždenne: Table Editor → každá tabuľka → Export → CSV (aspoň `topics`, `topic_members`, `tasks`, `messages`), alebo `supabase db dump` cez Supabase CLI.
- [ ] **Úvodný dotazník** (nižšie) – každý vyplní pred prvým dňom.
- [ ] **Generálka:** ty + 1–2 kolegovia jeden pracovný deň naostro → zoznam opráv → až potom štart.
- [ ] **Úvodných 15 minút s tímom:** čo je téma/úloha, `+ názov @meno pi`, Hotovo → kontrola → Uzavrieť/Vrátiť, Moje úlohy, Pridať na plochu.

## Počas pilotu
- Raz týždenne spusti `supabase/004_metrics.sql` (bloky [1]–[4]) a ulož si výsledky (screenshot/CSV) – porovnanie týždňa 1 a 2.
- Blok [3] = „visiace“ úlohy (5+ dní bez aktivity alebo po termíne) – dobrý podklad na krátke stretnutie.
- Supabase Free sa pozastaví po 7 dňoch nečinnosti – počas pilotu nehrozí.
- Zbieraj postrehy priamo v aplikácii v téme „Spätná väzba k aplikácii“.

## Úvodný dotazník (pred pilotom)
1. Kde dnes zadávaš a sleduješ úlohy pre kolegov? (e-mail / Teams-Slack / Jira / Excel / ústne / iné)
2. Koľko úloh týždenne zadáš iným? Koľko dostaneš?
3. Koľko z úloh, ktoré si za posledný mesiac zadal(a), sa podľa teba „stratilo“ alebo sa nedotiahli bez pripomínania? (0 / 1–2 / 3–5 / viac)
4. Ako často musíš niekomu pripomínať úlohu, ktorú si zadal(a)? (denne / týždenne / zriedka)
5. Ako zistíš, že je úloha naozaj hotová a v poriadku? (nijako / povie mi to / kontrolujem / iné)
6. Kde prebieha diskusia k úlohe – na tom istom mieste ako úloha? (áno / nie / niekedy)
7. Čo ťa na dnešnom spôsobe najviac otravuje? (voľný text)

## Záverečný dotazník (po 2 týždňoch)
1. Koľko úloh sa ti za tie 2 týždne „stratilo“ alebo ich bolo treba pripomínať? (0 / 1–2 / 3–5 / viac) – porovnaj s úvodom.
2. Pomohlo, že úlohu uzatvára ten, kto ju zadal? (1–5)
3. Pomohlo, že diskusia k úlohe je v tom istom chate? (1–5)
4. Bolo jednoduché vytvoriť úlohu zápisom `+ názov @meno`? (1–5)
5. Používal(a) si aplikáciu aj na mobile? Čo tam nefungovalo?
6. Chýbalo ti niečo natoľko, že si radšej použil(a) iný nástroj? (voľný text)
7. Chcel(a) by si v tom pokračovať? Čo by muselo byť inak? (áno / možno / nie + text)
8. Odporučil(a) by si to inému tímu? (0–10)

## Vyhodnotenie
- **Hypotéza potvrdená**, ak: menej „stratených“ úloh v záverečnom dotazníku než v úvodnom, väčšina úloh prejde cez akceptáciu (podiel uzavretých, vrátenia > 0 ukazujú, že kontrola reálne prebieha), málo úloh bez aktivity 5+ dní, tím chce pokračovať (otázka 7).
- Výsledky zapíš do projektu (`flowdesk/` – nový súbor o pilote) – podklad pre rozhodnutie: vlastný chat vs. doplnok do Teams/Slack.
