# Fáza 3 – úlohy, podúlohy, termíny (test)

**Čo pribudlo:** vytváranie úloh priamo v chate, podúlohy v paneli úlohy (len vlastník úlohy), „+ úloha“ z existujúcej správy (správa sa priradí k úlohe), zmena termínu ťuknutím na termín, panel úlohy na iPhone sa prispôsobí klávesnici.
**Ešte nie:** Hotovo / uzavretie / vrátenie (fáza 4) – tlačidlá zatiaľ nie sú, `/hotovo` zobrazí hlášku.

## Syntax
| Napíš | Výsledok |
| --- | --- |
| `+ Pripraviť harmonogram @Tester pi` | úloha, vlastník Tester, termín najbližší piatok |
| `@Tester + Pripraviť harmonogram` | to isté, bez termínu |
| `+ Skontrolovať zmluvu zajtra` | úloha pre teba s termínom zajtra |
| v paneli úlohy: `+ Podklady @Michal 15.12.` | podúloha (len ak si vlastník úlohy) |
Termín: `dnes`, `zajtra`, `po`–`ne` (najbližší taký deň), `15.12.` – vždy ako posledné slovo.

## Testovací zoznam (2 zariadenia: Michal + Tester)
- [ ] **Úloha syntaxou:** Michal v „Ukážka – spoločná téma“ napíše `+ Pripraviť harmonogram @Tester pi` → v chate riadok „Michal vytvoril(a) FD-… · vlastník Tester · do pi …“, úloha v lište hore; Tester ju vidí hneď a má notifikáciu „ti priradil(a)“.
- [ ] **Úloha zo správy:** na PC prejdi myšou nad cudziu správu → „+ úloha“ → pole sa predvyplní `+ text správy` → doplň `@meno` a Enter → pôvodná správa dostane farebný pruh a štítok novej úlohy.
- [ ] **Podúloha:** Tester otvorí svoju úlohu (lišta hore) a v paneli napíše `+ Podklady @Michal zajtra` → podúloha FD-….1 v zozname podúloh. Michal v paneli tej istej úlohy `+ niečo` → hláška „Podúlohy vytvára vlastník úlohy (Tester)“.
- [ ] **Termín:** v paneli úlohy ťukni na termín (podčiarknutý) → výber dátumu → Uložiť → v chate stopa „termín … (predtým …)“, vlastník dostane notifikáciu. „Bez termínu“ ho zruší. Kto nie je tvorca/vlastník/zakladateľ, termín nevidí ako odkaz.
- [ ] **Lepkavý kontext:** ťukni na úlohu v lište → nad poľom čip `→ FD-…`; správy idú k úlohe; Esc (alebo × na čipe) kontext zruší.
- [ ] **iPhone – panel a klávesnica:** otvor panel úlohy, ťukni do poľa dole → pole aj tlačidlo Odoslať sú nad klávesnicou, hlavička panela nezmizne mimo obrazovku. Po skrytí klávesnice panel opäť vyplní obrazovku.
- [ ] **Chyby:** `+ niečo @Neexistujúci` → hláška „nie je členom témy“; text v poli ostane.

## Ak niečo nejde
Pošli screenshot (na iPhone aj s otvorenou klávesnicou).
