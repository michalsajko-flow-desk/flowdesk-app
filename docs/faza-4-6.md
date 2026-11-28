# Fázy 4–6 – stavy a akceptácia, notifikácie, pripravenosť na pilot (test)

Náhľad: `https://faza-4-6-stavy-notifikacie-p.flowdesk-pilot.pages.dev` (Cloudflare skracuje názov vetvy) (adresu nájdeš aj v komentári Cloudflare v PR).
Na test akceptácie sú ideálne **3 prehliadače / ľudia** (A, B, C). S dvomi účtami (Michal, Tester) sa dá prejsť všetko okrem „vráť inému“ – vtedy vráť tomu istému.

## Fáza 4 – stavy a akceptácia
- [ ] **A zadá úlohu B:** `+ Akceptačný test @Tester zajtra` (Michal).
- [ ] **B: Hotovo** – v paneli úlohy tlačidlo **Hotovo** (alebo v paneli napíš `/hotovo`). Krátka animácia „✓ … na kontrolu“, stav **Na kontrolu**, A dostane notifikáciu.
- [ ] **B nevie uzavrieť:** u B nie je tlačidlo Uzavrieť; `/hotovo` znova → hláška „čaká na kontrolu – uzatvára Michal“.
- [ ] **A vráti s dôvodom:** **Vrátiť** → vyber člena, dôvod je povinný (bez neho tlačidlo nejde). Alebo syntax v paneli `↩ @Tester doplň prílohu`. Úloha je opäť Otvorená, B ju má v Moje úlohy → **Vrátené mne** s dôvodom.
- [ ] **B Hotovo → A Uzavrieť 👏:** výraznejšia animácia 👏; v chate riadok „✔ … uzavretá 👏 · Michal“; v paneli „👏 Uzavrel(a) Michal“. Skús aj `/hotovo vďaka, super` – poznámka sa ukáže pri 👏.
- [ ] **B vidí 👏:** Moje úlohy → v stĺpci Riešim sekcia „Uzavreté s 👏 (7 dní)“; v zvončeku tichá zelená notifikácia (číslo na zvončeku sa kvôli nej nezvýši).
- [ ] **Podúlohy:** úloha s otvorenou podúlohou → Uzavrieť → modál „Uzavrieť všetko?“.
- [ ] **Vlastná úloha:** `+ Niečo pre seba` → Hotovo a uzavrieť → uzavrie sa hneď, bez 👏.
- [ ] **Pokrok témy** v lište (napr. 2/5) sa po uzavretí zmení.
- [ ] **Moje úlohy:** Riešim · Na moju kontrolu (najdlhšie čakajúce hore, štítok „⏳ čaká N dní“ od 1 dňa) · Vrátené mne · Čakám na iných – u oboch účtov sedia stĺpce.

## Fáza 5 – notifikácie
- [ ] Každá udalosť príde správnemu človeku: @zmienka → označený; nová úloha/podúloha → vlastník/riešiteľ; správa k úlohe → vlastník (+ riešitelia otvorených podúloh); Na kontrolu → kto uzatvára; vrátenie → nový riešiteľ; zmena termínu → vlastník; uzavretie → riešiteľ dostane tichú 👏.
- [ ] Autor nedostane notifikáciu o vlastnej akcii.
- [ ] Nová notifikácia počas otvorenej aplikácie: krátka hláška dole + číslo na zvončeku a v názve karty prehliadača „(1) FlowDesk“.
- [ ] Klik na notifikáciu otvorí úlohu a označí ju ako prečítanú (aj po obnovení stránky). Staršie notifikácie majú dátum („včera 14:05“).

## Fáza 6 – pilot
- [ ] **Prázdna téma:** nová téma bez správ ukáže návod „Napíš prvú správu alebo zadaj úlohu…“.
- [ ] **Pomocník (?)** – aktuálny popis vrátane 👏 a „Pridať na plochu“.
- [ ] **iPhone:** Safari → Zdieľať → Pridať na plochu → ikona so ✓; po otvorení z plochy beží bez lišty Safari, prihlásenie ostane.
- [ ] **Android:** Chrome → menu → Inštalovať aplikáciu / Pridať na plochu.
- [ ] **Merania:** v Supabase SQL Editore otvor `supabase/004_metrics.sql`, označ blok [1] a Run → tabuľka ukazovateľov (ukážkové témy sa nerátajú, takže teraz budú väčšinou nuly).
