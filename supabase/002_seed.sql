-- =====================================================================
-- FlowDesk MVP – seed pre pilotný tím
-- Spusti AŽ PO 001_schema.sql. E-maily nahraď skutočnými, MALÝMI písmenami.
-- Prihlásiť sa dá len e-mail z tabuľky project_invites (pozvánka sa pri
-- prvom prihlásení zmení na profil + členstvo a z tabuľky zmizne).
--
-- Fáza 0–1: stačí tvoj e-mail (+ 1 ďalší na test „druhý človek nevidí tému“).
-- Pozor: kým nie je nastavený vlastný SMTP, Supabase pošle kód len adresám,
-- ktoré sú členmi tímu v Supabase organizácii (a max. ~2 e-maily/hod.).
-- Ďalších ľudí môžeš pozvať neskôr tým istým insertom (blok 3).
-- =====================================================================

-- 1. Projekt
insert into public.projects (name, key_prefix) values ('Pilot', 'FD');

-- 2. Komponenty (voliteľné, uprav podľa pilotného tímu)
insert into public.components (project_id, name, sort)
select id, c.name, c.sort
from public.projects, (values ('Integrácie', 1), ('Portál', 2)) c(name, sort)
where key_prefix = 'FD';

-- 3. Pozvánky – NAHRAĎ e-maily a mená
insert into public.project_invites (email, project_id, display_name, color, role)
select lower(v.email), p.id, v.name, v.color, v.role
from public.projects p,
  (values ('michal@example.com', 'Michal', '#2F6F9F', 'admin'),
          ('clen2@example.com',  'Jana',   '#B5536B', 'member'),
          ('clen3@example.com',  'Peter',  '#7A5BB5', 'member'),
          ('clen4@example.com',  'Lucia',  '#C47A2C', 'member')) v(email, name, color, role)
where p.key_prefix = 'FD';

-- Kontrola: má vrátiť 1 projekt, 2 komponenty a tvoje pozvánky
select 'projekty' co, count(*) from public.projects
union all select 'komponenty', count(*) from public.components
union all select 'pozvánky', count(*) from public.project_invites;
