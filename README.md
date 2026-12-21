# Chatdone – MVP

Chat-first správa úloh: Projekt → Komponent → Téma (hlavný chat) → Úloha (vedľajší chat) → Podúloha. Uzatvára ten, kto zadal.

- **Stack:** React 18 + Vite 5, Supabase (Postgres, Auth, Realtime, RLS), Netlify z GitHubu.
- **Prototyp (referencia):** `michalsajko-flow-desk/flowdesk-prototyp` → https://endearing-mermaid-b17529.netlify.app
- **Plán a špecifikácia:** v claude.ai projekte o Chatdone (`flowdesk/mvp/plan-implementacie.md`, `flowdesk/02-specifikacia.md`).

## Štruktúra
```
supabase/001_schema.sql   schéma, RLS, RPC funkcie (spustiť raz na prázdnom projekte)
supabase/002_seed.sql     projekt Pilot, komponenty, pozvánky (e-maily nahradiť)
supabase/006_beta.sql     beta: projekty, pozvánky z aplikácie, roly, komponenty, úpravy tém/úloh/správ, profil
docs/faza-7-beta.md       čo prinieslo 006, poradie nasadenia, testovací zoznam
supabase/007_prilohy.sql  prílohy k úlohám: bucket attachments, tabuľka, pravidlá úložiska, post_files
docs/faza-8-prilohy.md    prílohy – nasadenie a testovací zoznam (iPhone, Android, PC)
src/lib/supabase.js       klient Supabase (premenné VITE_*)
src/Diag.jsx              /?diag – kontrola spojenia so Supabase
src/App.jsx …             UI z prototypu (od fázy 1 sa delí na moduly)
docs/faza-0.md            návod na nastavenie prostredia
```

## Lokálne spustenie
```
cp .env.example .env.local   # doplň URL a publishable key
npm install
npm run dev
```

## Postup zmien
Vetva → PR do `main` → test na Netlify deploy preview (mobil + PC) → merge = produkcia.
