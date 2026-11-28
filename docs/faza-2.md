# Fáza 2 – realtime chat, témy a členovia (test)

**Čo pribudlo:** písanie správ v hlavnom chate aj v paneli úlohy, @zmienky (notifikácia označenému), správy sa objavia ostatným bez obnovenia stránky (Supabase Realtime), po návrate do aplikácie sa zmeškané správy doplnia, nová téma, členovia témy (pridať / odobrať / odísť), odznaky neprečítaných správ pri témach.
**Ešte nie:** vytváranie úloh `+ …` (fáza 3), Hotovo / uzavretie / vrátenie (fáza 4) – pri pokuse sa zobrazí hláška.

Potrebuješ **2 zariadenia** (napr. PC = Michal, mobil alebo anonymné okno = Tester).

## Testovací zoznam
- [ ] **Realtime:** Michal napíše do „Ukážka – spoločná téma“ → Testerovi sa správa objaví do ~1 s bez obnovenia. A naopak.
- [ ] **Vlastná správa** sa ukáže hneď (najprv bledšia, po potvrdení normálna).
- [ ] **@zmienka:** Tester napíše `@Michal pozri prosím` → Michalovi pribudne notifikácia v zvončeku.
- [ ] **Správa k úlohe:** otvor úlohu FD-… v lište, napíš do poľa v paneli → v paneli aj v hlavnom chate (s farebným pruhom a štítkom) sa správa objaví obom; vlastník úlohy dostane notifikáciu.
- [ ] **Zamknutý mobil:** zamkni mobil na 2–3 minúty, z PC pošli 3 správy, odomkni → po pár sekundách sú všetky 3.
- [ ] **Odznak neprečítaných:** keď je Tester v inej téme (alebo na zozname), pri spoločnej téme sa mu po Michalovej správe ukáže číslo; po otvorení témy zmizne (aj po obnovení stránky).
- [ ] **Nová téma:** Michal → „+ Nová téma“, názov, komponent, člen Tester → Testerovi sa téma objaví bez obnovenia stránky.
- [ ] **Členovia:** v hlavičke témy ťukni na avatary → zoznam členov. Zakladateľ vie pridať a odobrať; odobratý človek tému prestane vidieť (bez obnovenia) a jeho otvorené úlohy sa vrátia zadávateľovi. Nezakladateľ vidí „Odísť z témy“.
- [ ] **Úlohy zatiaľ nie:** `+ test` → hláška „Vytváranie úloh príde vo fáze 3“, text v poli ostane.
- [ ] **Výpadok siete:** vypni na mobile wifi/dáta → po chvíli vľavo dole „Spojenie prerušené“; po zapnutí sa dáta doplnia.

## Ak niečo nejde
| Príznak | Čo spraviť |
| --- | --- |
| Správy sa druhému neukážu bez obnovenia | Supabase → **Database → Publications → supabase_realtime**: musia tam byť tabuľky messages, tasks, notifications, topic_members, topics. Pošli screenshot. |
| „Správa sa neodoslala: …“ | Pošli Claudovi text hlášky. |
| Vľavo dole stále „Pripájam sa…“ | Obnov stránku; ak trvá, pošli screenshot konzoly prehliadača. |
