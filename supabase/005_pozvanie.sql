-- =====================================================================
-- Chatdone – pozvanie ľudí do pilotu
-- Uprav e-maily (malými písmenami), mená a farby a spusti celé v SQL Editore.
-- Meno sa zobrazuje v aplikácii a používa sa v @zmienkach → JEDNO slovo bez medzier
-- a v tíme jedinečné (napr. „Jana“, „PeterK“).
-- Pozvaný sa potom prihlási e-mailom a kódom; kým sa neprihlási, je len v project_invites.
-- Od migrácie 006 sa dá pozývať priamo v aplikácii (Nastavenia projektu → Členovia, len admin);
-- tento skript ostáva ako záloha pre správcu.
-- =====================================================================

insert into public.project_invites (email, project_id, display_name, color, role)
select lower(v.email), p.id, v.name, v.color, 'member'
from public.projects p,
  (values ('meno1@firma.sk', 'Jana',  '#B5536B'),
          ('meno2@firma.sk', 'Peter', '#7A5BB5'),
          ('meno3@firma.sk', 'Lucia', '#C47A2C')) v(email, name, color)
where p.key_prefix = 'FD'
on conflict (email, project_id) do update set display_name = excluded.display_name, color = excluded.color;

-- Kontrola: kto je pozvaný a kto už má účet
select 'pozvaný (ešte sa neprihlásil)' stav, email, display_name from public.project_invites
union all
select 'člen projektu', p.email, p.display_name from public.profiles p
order by 1, 3;

-- Ďalšie farby: #2F6F9F #B5536B #7A5BB5 #C47A2C #0F9D8A #4C9A2A #C2477A #3A8E9E
-- Premenovanie človeka po prihlásení:
--   update public.profiles set display_name = 'NoveMeno' where email = 'meno@firma.sk';
