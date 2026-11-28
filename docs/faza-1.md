# Fáza 1 – prihlásenie a čítanie dát (test)

**Čo pribudlo:** prihlásenie e-mailom a 6-miestnym kódom, odhlásenie, načítanie projektu, komponentov, tém, členov, úloh, správ a notifikácií zo Supabase. Prepínač používateľov a ukladanie do prehliadača sú preč. Písanie je zatiaľ vypnuté (príde vo fáze 2–4) – pole na písanie je sivé.

## Príprava (raz)
1. Prihlás sa na deploy preview svojím e-mailom (vznikne ti profil).
2. Nech sa aspoň raz prihlási aj druhý človek (lkpravnik@centrum.sk) – stačí na ľubovoľnej adrese aplikácie.
3. Supabase → **SQL Editor → New query** → vlož celý `supabase/003_demo_data.sql` → **Run**. Výsledok: 2 riadky – „Ukážka – len admin“ (1 člen) a „Ukážka – spoločná téma“ (2 členovia).
4. Obnov stránku aplikácie.

## Testovací zoznam
- [ ] **Prihlásenie na PC:** e-mail → príde e-mail „FlowDesk – prihlasovací kód“ → zadáš kód → otvorí sa aplikácia.
- [ ] **Prihlásenie na mobile:** to isté na iPhone (kód sa dá vložiť z návrhu klávesnice, po 6. číslici sa prihlási sám).
- [ ] **Nepozvaný e-mail:** napr. tvoj iný e-mail → hláška „Tento e-mail nie je pozvaný…“ a kód nepríde.
- [ ] **Zlý kód:** zadaj 123456 → hláška „Kód nesedí alebo už vypršal…“.
- [ ] **Dáta:** vidíš obe ukážkové témy, v spoločnej úlohy v lište (FD-… so stavmi), správy, udalosti (na kontrolu, uzavretá 👏, vrátená) a oddeľovač dní. Panel úlohy sa otvára, Moje úlohy ukazujú položky v stĺpcoch, zvonček má notifikácie.
- [ ] **Súkromná téma:** druhý človek (Tester) vidí len „Ukážka – spoločná téma“, nie „Ukážka – len admin“.
- [ ] **Zostaneš prihlásený:** obnov stránku (aj zavri a otvor prehliadač) → nemusíš zadávať kód znova.
- [ ] **Odhlásenie:** avatar vpravo hore → Odhlásiť sa → prihlasovacia obrazovka.

## Ak niečo nejde
| Príznak | Čo spraviť |
| --- | --- |
| Kód nepríde | Resend → **Logs** (bol e-mail odoslaný?), Supabase → **Authentication → Logs**. Pozri spam. |
| „Príliš veľa pokusov“ | Supabase limituje e-maily (cca 1 za minútu na adresu). Počkaj minútu. |
| Prišiel odkaz namiesto kódu | Šablóna v Supabase (Confirm signup / Magic Link) nemá `{{ .Token }}` alebo nie je uložená. |
| „Dáta sa nepodarilo načítať“ | Pošli Claudovi text chyby pod hláškou. |
