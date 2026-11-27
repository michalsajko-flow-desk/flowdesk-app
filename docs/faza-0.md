# Fáza 0 – príprava prostredia (návod)

Cieľ: Netlify URL sa otvorí, push do GitHubu sa nasadí automaticky a stránka `/?diag` potvrdí spojenie so Supabase.
Aplikácia je zatiaľ prototyp (localStorage) – napojenie na databázu príde vo fáze 1.

## 1. GitHub repo (2 min)
1. V organizácii `michalsajko-flow-desk` → **New repository** → názov `flowdesk-app`.
2. Viditeľnosť: **Private** (odporúčam – je tam schéma aj zoznam pozvaných e-mailov v seede; Netlify so súkromným repom funguje).
3. **Nezaškrtávaj** README, .gitignore ani licenciu – repo musí byť prázdne.
4. Napíš mi do chatu „repo je“ – pripojím ho do session a pushnem pripravený kód (vetva `main`).

## 2. Supabase projekt (5 min)
1. supabase.com → **New project** → organizácia podľa seba, názov `flowdesk`, región **Central EU (Frankfurt)**, silné heslo DB si ulož do správcu hesiel.
2. Počkaj, kým sa projekt vytvorí (~2 min).

## 3. Databáza (3 min)
1. **SQL Editor → New query** → vlož celý `supabase/001_schema.sql` → **Run**. Má skončiť „Success. No rows returned“.
2. V `supabase/002_seed.sql` nahraď e-maily (malými písmenami). Na fázu 0–1 stačí:
   - tvoj e-mail ako `admin`,
   - druhý e-mail (napr. súkromný) ako `member` – na test, že druhý človek nevidí cudziu tému.
   Ostatné riadky môžeš zmazať, ďalších ľudí pozveš pred pilotom.
3. Nová query → vlož upravený seed → **Run**. Posledný výsledok ukáže: projekty 1, komponenty 2, pozvánky N.

## 4. Prihlásenie 6-miestnym kódom (3 min)
1. **Authentication → Sign In / Providers → Email**: Email zapnutý. **Confirm email** môže zostať zapnuté. Ak je tam pole **Email OTP Length**, nastav **6**. Uložiť.
2. **Authentication → Emails → Templates**. Kód musí byť v **dvoch** šablónach (prvé prihlásenie = registrácia, ďalšie = magic link):
   - **Confirm signup** → Subject: `FlowDesk – prihlasovací kód` → Body:
     ```html
     <h2>Prihlásenie do FlowDesk</h2>
     <p>Tvoj kód: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
     <p>Kód platí 1 hodinu. Ak si oň nežiadal(a), e-mail ignoruj.</p>
     ```
   - **Magic Link** → rovnaký subject a body.
3. **Authentication → URL Configuration → Site URL**: zadaj Netlify URL z kroku 5 (môžeš doplniť až potom).

**Dôležité – e-maily:** kým nie je nastavený vlastný SMTP, Supabase pošle kód **len adresám, ktoré sú členmi tímu tvojej Supabase organizácie**, a najviac ~2 e-maily za hodinu.
- Fáza 0–1: tvoj e-mail je v tíme automaticky. Druhý testovací e-mail pridaj cez **Organization → Team → Invite**.
- Pred pilotom (najneskôr fáza 6) nastavíme vlastný SMTP (napr. Brevo alebo Resend s doménou michalsajko.sk) – samostatný krok.

## 5. Netlify (5 min)
1. Netlify → **Add new project → Import an existing project → GitHub** → `michalsajko-flow-desk/flowdesk-app` (pri súkromnom repe povoľ Netlify prístup k nemu).
2. Build nastavenia sa načítajú z `netlify.toml` (build `npm run build`, publish `dist`) – nič nemeň.
3. **Site configuration → Environment variables → Add variable** (pre všetky kontexty, vrátane Deploy Previews):
   - `VITE_SUPABASE_URL` = Supabase **Project Settings → Data API → Project URL** (`https://xxxx.supabase.co`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = Supabase **Project Settings → API Keys → Publishable key** (`sb_publishable_…`). Ak ho nevidíš, klikni „Create new API keys“. Starý `anon` kľúč nepoužívaj – Supabase ho koncom 2026 ruší.
   - Nikdy sem nedávaj **secret** / `service_role` kľúč.
4. **Deploys → Trigger deploy → Deploy site** (premenné sa prejavia až v novom builde).
5. Voliteľne: **Domain management → Options → Edit site name** → napr. `flowdesk-app` → URL `flowdesk-app.netlify.app`. Túto URL zadaj do Supabase Site URL (krok 4.3).

## Test fázy 0
- [ ] Netlify URL sa otvorí na mobile aj PC a zobrazí aplikáciu (zatiaľ dáta prototypu).
- [ ] `https://<tvoja-url>/?diag` ukáže ✅ „Spojenie OK – kľúč platí a schéma 001 je nahraná“.
- [ ] V Supabase **Table Editor** vidíš tabuľky `projects`, `tasks`, `messages`… a v `project_invites` svoje e-maily.
- [ ] Automatické nasadenie: urobím malý PR → Netlify k nemu pridá deploy preview → po merge sa zmena objaví na produkcii.

Keď je všetko ✅, napíš mi – začneme fázou 1 (prihlásenie kódom a čítanie dát).

## Ak niečo nejde
| Príznak na `/?diag` | Čo spraviť |
| --- | --- |
| ❌ Chýba VITE_SUPABASE_URL… | Premenné v Netlify chýbajú alebo nebol nový deploy (krok 5.4). |
| ❌ Invalid API key / 401 | Skopíruj kľúč znova (celý, bez medzier); skontroluj, že URL patrí k tomu istému projektu. |
| ❌ funkcia sa nenašla | `001_schema.sql` neprebehlo celé – pozri chybu v SQL Editore. Pri opakovanom spustení na tom istom projekte zlyhá na „already exists“ – vtedy mi pošli text chyby. |
