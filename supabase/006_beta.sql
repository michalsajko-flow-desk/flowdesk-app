-- =====================================================================
-- Chatdone – migrácia 006: pripravenosť na uzavretú betu (20. 12. 2026)
-- Spustiť RAZ v Supabase SQL Editore na existujúcej databáze (po 001–005),
-- celý súbor naraz. Dáta sa nemažú.
--
-- Prináša (všetko cez RPC, pravidlá vynucuje databáza):
--   * viac projektov: nový projekt, premenovanie, prepínanie v aplikácii
--   * pozvánky z aplikácie (admin): nový e-mail → pozvánka; existujúci účet → rovno člen
--   * správa členov projektu: roly admin/člen, odobratie, odchod z projektu
--   * komponenty: vytvoriť, premenovať, poradie, zmazať (s presunom tém) – admin
--   * témy: premenovať, presunúť do komponentu, archivovať/obnoviť, zmazať
--   * úlohy: premenovať, odovzdať/preradiť, zrušiť, znovu otvoriť, stiahnuť z kontroly
--   * správy: úprava a zmazanie vlastnej správy
--   * profil: zmena mena a farby (meno = jedno slovo, jedinečné v tíme)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Typy (nové hodnoty enumov sa v tejto transakcii používajú len vnútri
--    plpgsql funkcií – tie sa vyhodnocujú až pri volaní, takže je to v poriadku)
-- ---------------------------------------------------------------------
alter type public.task_status add value if not exists 'cancelled';
alter type public.notif_type  add value if not exists 'cancelled';
alter type public.notif_type  add value if not exists 'reopened';
alter type public.notif_type  add value if not exists 'reassigned';
alter type public.notif_type  add value if not exists 'withdrawn';

-- ---------------------------------------------------------------------
-- 1. Stĺpce a pozvánky
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists created_by uuid references public.profiles on delete set null;

alter table public.topics   add column if not exists archived_at timestamptz;
alter table public.topics   add column if not exists archived_by uuid references public.profiles on delete set null;

alter table public.tasks    add column if not exists cancelled_by  uuid references public.profiles;
alter table public.tasks    add column if not exists cancelled_at  timestamptz;
alter table public.tasks    add column if not exists cancel_reason text;

alter table public.messages add column if not exists edited_at  timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;

-- jeden e-mail môže mať pozvánky do viacerých projektov
alter table public.project_invites drop constraint if exists project_invites_pkey;
alter table public.project_invites add primary key (email, project_id);
alter table public.project_invites add column if not exists invited_by uuid references public.profiles on delete set null;
alter table public.project_invites add column if not exists created_at timestamptz not null default now();

-- ---------------------------------------------------------------------
-- 2. Pomocné funkcie
-- ---------------------------------------------------------------------
create or replace function public.is_project_admin(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members
                 where project_id = p_project and user_id = auth.uid() and role = 'admin');
$$;

-- otvorené = ešte sa na nej robí (nie uzavretá ani zrušená)
create or replace function public._is_open(s public.task_status)
returns boolean language sql immutable set search_path = '' as $$
  select s::text in ('open', 'review');
$$;

-- meno = jedno slovo bez číslic a interpunkcie (kvôli @zmienkam), max. 30 znakov
create or replace function public._check_name(p_name text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := trim(coalesce(p_name, ''));
begin
  if v = '' then raise exception 'Meno je povinné'; end if;
  if length(v) > 30 then raise exception 'Meno je príliš dlhé (max. 30 znakov)'; end if;
  if v ~ '[[:space:][:digit:][:punct:]]' then
    raise exception 'Meno musí byť jedno slovo bez medzier, číslic a znakov (kvôli @zmienkam), napr. „Jana“ alebo „PeterK“';
  end if;
  return v;
end $$;

create or replace function public._check_color(p_color text)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if p_color is null or p_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Neplatná farba'; end if;
  return p_color;
end $$;

-- je meno v projekte voľné? (členovia + čakajúce pozvánky; p_except = koho nerátať)
create or replace function public._name_free(p_project uuid, p_name text, p_except uuid default null, p_except_email text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.project_members pm join public.profiles p on p.id = pm.user_id
                      where pm.project_id = p_project and lower(p.display_name) = lower(p_name)
                        and p.id is distinct from p_except)
     and not exists (select 1 from public.project_invites i
                      where i.project_id = p_project and lower(i.display_name) = lower(p_name)
                        and i.email is distinct from p_except_email);
$$;

create or replace function public._assert_topic_active(p_topic uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.topics where id = p_topic and archived_at is not null) then
    raise exception 'Téma je archivovaná – najprv ju obnov';
  end if;
end $$;

-- smie spravovať tému? zakladateľ alebo admin projektu
create or replace function public._can_manage_topic(p_topic uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.topics tp
                  where tp.id = p_topic
                    and (tp.founder_id = auth.uid() or public.is_project_admin(tp.project_id)));
$$;

-- odobratie človeka z témy (spoločné pre tému aj projekt); otvorené položky → zadávateľom
create or replace function public._leave_topic(p_topic uuid, p_user uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  -- 1. kde uzatváral odchádzajúci → uzatvára zakladateľ
  update public.tasks set closer_id = tp.founder_id, updated_at = now()
   where topic_id = p_topic and public._is_open(status) and closer_id = p_user;
  -- 2. jeho otvorené položky → späť zadávateľovi (tomu, kto uzatvára); z kontroly späť na otvorenú
  update public.tasks set owner_id = closer_id, status = 'open', review_at = null, updated_at = now()
   where topic_id = p_topic and public._is_open(status) and owner_id = p_user;
  -- 3. podúlohy: uzatvára aktuálny vlastník nadradenej úlohy
  update public.tasks s set closer_id = p.owner_id
    from public.tasks p
   where s.parent_id = p.id and p.topic_id = p_topic and public._is_open(s.status);

  delete from public.topic_members where topic_id = p_topic and user_id = p_user;
  perform public._sys(p_topic, null, null, p_actor, jsonb_build_object('event', 'member_removed', 'user', p_user));
end $$;

-- ---------------------------------------------------------------------
-- 3. Registrácia: profil z prvej pozvánky, členstvo vo všetkých pozvaných projektoch
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare inv public.project_invites;
begin
  select * into inv from public.project_invites where email = lower(new.email) order by created_at limit 1;
  if not found then
    raise exception 'Chatdone: e-mail % nie je pozvaný', new.email;
  end if;
  insert into public.profiles (id, email, display_name, color)
  values (new.id, lower(new.email), inv.display_name, inv.color);
  insert into public.project_members (project_id, user_id, role)
  select project_id, new.id, role from public.project_invites where email = lower(new.email)
  on conflict do nothing;
  delete from public.project_invites where email = lower(new.email);
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. Projekty a členovia projektu
-- ---------------------------------------------------------------------
create or replace function public.create_project(p_name text, p_prefix text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_prefix text := upper(trim(coalesce(p_prefix, '')));
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then raise exception 'Nie si prihlásený'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Názov projektu je povinný'; end if;
  if v_prefix !~ '^[A-Z]{1,6}$' then raise exception 'Skratka má 1–6 veľkých písmen bez diakritiky, napr. OR alebo PB'; end if;
  if exists (select 1 from public.projects where key_prefix = v_prefix) then
    raise exception 'Skratka % sa už používa – zvoľ inú', v_prefix;
  end if;
  insert into public.projects (name, key_prefix, created_by) values (trim(p_name), v_prefix, v_uid) returning id into v_id;
  insert into public.project_members (project_id, user_id, role) values (v_id, v_uid, 'admin');
  return v_id;
end $$;

create or replace function public.rename_project(p_project uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_project_admin(p_project) then raise exception 'Projekt spravuje admin'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Názov projektu je povinný'; end if;
  update public.projects set name = trim(p_name) where id = p_project;
end $$;

-- Pozvanie: existujúci účet → rovno člen ('added'); nový e-mail → pozvánka ('invited')
create or replace function public.invite_member(p_project uuid, p_email text, p_name text,
                                                p_role text default 'member', p_color text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text := lower(trim(coalesce(p_email, ''))); v_name text;
  v_prof public.profiles; v_color text;
  c_colors text[] := array['#2F6F9F','#B5536B','#7A5BB5','#C47A2C','#0F9D8A','#4C9A2A','#C2477A','#3A8E9E'];
begin
  if not public.is_project_admin(p_project) then raise exception 'Pozývať môže admin projektu'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Neplatný e-mail'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Neplatná rola'; end if;

  select * into v_prof from public.profiles where email = v_email;
  if found then
    if exists (select 1 from public.project_members where project_id = p_project and user_id = v_prof.id) then
      raise exception '% už je členom projektu', v_prof.display_name;
    end if;
    if not public._name_free(p_project, v_prof.display_name, v_prof.id) then
      raise exception 'V projekte už je niekto s menom % – jeden z vás si musí zmeniť meno v profile', v_prof.display_name;
    end if;
    insert into public.project_members (project_id, user_id, role) values (p_project, v_prof.id, p_role);
    return 'added';
  end if;

  v_name := public._check_name(p_name);
  if not public._name_free(p_project, v_name, null, v_email) then
    raise exception 'V projekte už je niekto s menom % – zvoľ iné (napr. %K)', v_name, v_name;
  end if;
  v_color := case when p_color is null
                  then c_colors[1 + (select count(*) from public.project_members where project_id = p_project)::int % 8]
                  else public._check_color(p_color) end;
  insert into public.project_invites (email, project_id, display_name, color, role, invited_by)
  values (v_email, p_project, v_name, v_color, p_role, v_uid)
  on conflict (email, project_id) do update
     set display_name = excluded.display_name, role = excluded.role, invited_by = excluded.invited_by;
  return 'invited';
end $$;

create or replace function public.revoke_invite(p_project uuid, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_project_admin(p_project) then raise exception 'Pozvánky spravuje admin projektu'; end if;
  delete from public.project_invites where project_id = p_project and email = lower(trim(p_email));
end $$;

create or replace function public.set_member_role(p_project uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_project_admin(p_project) then raise exception 'Roly mení admin projektu'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Neplatná rola'; end if;
  if p_role = 'member' and not exists (select 1 from public.project_members
       where project_id = p_project and role = 'admin' and user_id <> p_user) then
    raise exception 'Projekt musí mať aspoň jedného admina';
  end if;
  update public.project_members set role = p_role where project_id = p_project and user_id = p_user;
  if not found then raise exception 'Používateľ nie je členom projektu'; end if;
end $$;

-- Odobratie z projektu (admin) alebo odchod (sám). Témy, ktoré založil, prevezme admin.
create or replace function public.remove_project_member(p_project uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_heir uuid; tp record;
begin
  if v_uid <> p_user and not public.is_project_admin(p_project) then raise exception 'Členov projektu spravuje admin'; end if;
  if not exists (select 1 from public.project_members where project_id = p_project and user_id = p_user) then
    raise exception 'Používateľ nie je členom projektu';
  end if;
  -- dedič tém: ten, kto odoberá (admin), inak najstarší iný admin
  if v_uid <> p_user then v_heir := v_uid;
  else
    select user_id into v_heir from public.project_members
     where project_id = p_project and role = 'admin' and user_id <> p_user order by user_id limit 1;
    if v_heir is null then raise exception 'Si jediný admin – najprv urob adminom niekoho iného'; end if;
  end if;

  for tp in select id, founder_id from public.topics where project_id = p_project loop
    if tp.founder_id = p_user then
      insert into public.topic_members (topic_id, user_id) values (tp.id, v_heir) on conflict do nothing;
      update public.topics set founder_id = v_heir where id = tp.id;
      update public.tasks set closer_id = v_heir, updated_at = now()
       where topic_id = tp.id and public._is_open(status) and closer_id = p_user;
    end if;
    if exists (select 1 from public.topic_members where topic_id = tp.id and user_id = p_user) then
      perform public._leave_topic(tp.id, p_user, v_uid);
    end if;
  end loop;

  delete from public.project_members where project_id = p_project and user_id = p_user;
end $$;

-- ---------------------------------------------------------------------
-- 5. Komponenty (admin projektu)
-- ---------------------------------------------------------------------
create or replace function public.create_component(p_project uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_project_admin(p_project) then raise exception 'Komponenty spravuje admin projektu'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Názov komponentu je povinný'; end if;
  insert into public.components (project_id, name, sort)
  values (p_project, trim(p_name), coalesce((select max(sort) + 1 from public.components where project_id = p_project), 1))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.rename_component(p_component uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.components;
begin
  select * into c from public.components where id = p_component;
  if not found or not public.is_project_admin(c.project_id) then raise exception 'Komponenty spravuje admin projektu'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Názov komponentu je povinný'; end if;
  update public.components set name = trim(p_name) where id = p_component;
end $$;

-- p_dir: -1 = vyššie, 1 = nižšie
create or replace function public.move_component(p_component uuid, p_dir int)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.components; ids uuid[]; i int; j int;
begin
  select * into c from public.components where id = p_component;
  if not found or not public.is_project_admin(c.project_id) then raise exception 'Komponenty spravuje admin projektu'; end if;
  select array_agg(id order by sort, name) into ids from public.components where project_id = c.project_id;
  i := array_position(ids, p_component); j := i + sign(p_dir)::int;
  if j < 1 or j > array_length(ids, 1) then return; end if;
  ids[i] := ids[j]; ids[j] := p_component;
  update public.components x set sort = s.n
    from (select id, n from unnest(ids) with ordinality u(id, n)) s where x.id = s.id;
end $$;

-- Zmazanie: témy sa presunú do p_move_to (alebo ostanú „Bez komponentu“). Nič iné sa nemaže.
create or replace function public.delete_component(p_component uuid, p_move_to uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.components;
begin
  select * into c from public.components where id = p_component;
  if not found or not public.is_project_admin(c.project_id) then raise exception 'Komponenty spravuje admin projektu'; end if;
  if p_move_to is not null and (p_move_to = p_component or not exists
     (select 1 from public.components where id = p_move_to and project_id = c.project_id)) then
    raise exception 'Neplatný cieľový komponent';
  end if;
  update public.topics set component_id = p_move_to where component_id = p_component;
  delete from public.components where id = p_component;
end $$;

-- ---------------------------------------------------------------------
-- 6. Témy: úprava, archivácia, zmazanie, členovia
-- ---------------------------------------------------------------------
create or replace function public.update_topic(p_topic uuid, p_name text, p_component uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); tp public.topics; v_name text := trim(coalesce(p_name, ''));
begin
  select * into tp from public.topics where id = p_topic;
  if not found or not public._can_manage_topic(p_topic) then raise exception 'Tému upravuje zakladateľ alebo admin projektu'; end if;
  if v_name = '' then raise exception 'Názov témy je povinný'; end if;
  if p_component is not null and not exists
     (select 1 from public.components where id = p_component and project_id = tp.project_id) then
    raise exception 'Neplatný komponent';
  end if;
  update public.topics set name = v_name, component_id = p_component where id = p_topic;
  if v_name <> tp.name then
    perform public._sys(p_topic, null, null, v_uid, jsonb_build_object('event', 'topic_renamed', 'from', tp.name, 'to', v_name));
  end if;
  if p_component is distinct from tp.component_id then
    perform public._sys(p_topic, null, null, v_uid, jsonb_build_object('event', 'topic_moved',
            'to', (select name from public.components where id = p_component)));
  end if;
end $$;

create or replace function public.archive_topic(p_topic uuid, p_archive boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not public._can_manage_topic(p_topic) then raise exception 'Tému archivuje zakladateľ alebo admin projektu'; end if;
  update public.topics
     set archived_at = case when p_archive then coalesce(archived_at, now()) end,
         archived_by = case when p_archive then v_uid end
   where id = p_topic;
  perform public._sys(p_topic, null, null, v_uid,
          jsonb_build_object('event', case when p_archive then 'topic_archived' else 'topic_restored' end));
end $$;

-- Zmazanie natrvalo (s úlohami a správami) – potvrdenie prepísaním názvu
create or replace function public.delete_topic(p_topic uuid, p_confirm text)
returns void language plpgsql security definer set search_path = '' as $$
declare tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  if not found or not public._can_manage_topic(p_topic) then raise exception 'Tému maže zakladateľ alebo admin projektu'; end if;
  if trim(coalesce(p_confirm, '')) <> tp.name then raise exception 'Na potvrdenie prepíš presný názov témy'; end if;
  delete from public.topics where id = p_topic;
end $$;

create or replace function public.add_topic_member(p_topic uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  if not found or not public._can_manage_topic(p_topic) then raise exception 'Členov spravuje zakladateľ témy'; end if;
  perform public._assert_topic_active(p_topic);
  if not exists (select 1 from public.project_members where project_id = tp.project_id and user_id = p_user) then
    raise exception 'Používateľ nie je členom projektu';
  end if;
  if exists (select 1 from public.topic_members where topic_id = p_topic and user_id = p_user) then return; end if;
  insert into public.topic_members (topic_id, user_id) values (p_topic, p_user);
  perform public._sys(p_topic, null, null, v_uid, jsonb_build_object('event', 'member_added', 'user', p_user));
end $$;

create or replace function public.remove_topic_member(p_topic uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  if not found then raise exception 'Téma neexistuje'; end if;
  if v_uid <> p_user and not public._can_manage_topic(p_topic) then raise exception 'Členov spravuje zakladateľ témy'; end if;
  if p_user = tp.founder_id then raise exception 'Zakladateľ z témy odísť nemôže'; end if;
  if not exists (select 1 from public.topic_members where topic_id = p_topic and user_id = p_user) then return; end if;
  perform public._leave_topic(p_topic, p_user, v_uid);
end $$;

-- ---------------------------------------------------------------------
-- 7. Správy: nové pravidlá (archív, zrušené podúlohy) + úprava a zmazanie
-- ---------------------------------------------------------------------
create or replace function public.post_message(p_topic uuid, p_task uuid, p_body text, p_mentions uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_msg uuid; t public.tasks; v_body text := trim(p_body);
begin
  if not public.is_topic_member(p_topic) then raise exception 'Nie si členom témy'; end if;
  perform public._assert_topic_active(p_topic);
  if coalesce(v_body, '') = '' then raise exception 'Prázdna správa'; end if;
  if length(v_body) > 10000 then raise exception 'Správa je príliš dlhá'; end if;

  if p_task is not null then
    select * into t from public.tasks where id = p_task and topic_id = p_topic;
    if not found then raise exception 'Úloha nepatrí do témy'; end if;
    if t.parent_id is not null then            -- podúloha nemá vlastný chat
      select * into t from public.tasks where id = t.parent_id;
    end if;
  end if;

  insert into public.messages (topic_id, task_id, author_id, kind, body)
  values (p_topic, t.id, v_uid, 'msg', v_body) returning id into v_msg;

  perform public._notify(m.user_id, 'mention', v_uid, p_topic, t.id, v_msg, v_body)
     from public.topic_members m
    where m.topic_id = p_topic and m.user_id = any (coalesce(p_mentions, '{}'));

  if t.id is not null then
    perform public._notify(r.uid, 'task_message', v_uid, p_topic, t.id, v_msg, v_body)
       from (select t.owner_id as uid
             union
             select owner_id from public.tasks where parent_id = t.id and public._is_open(status)) r
      where not (r.uid = any (coalesce(p_mentions, '{}')));
  end if;
  return v_msg;
end $$;

create or replace function public.edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages; v_body text := trim(coalesce(p_body, ''));
begin
  select * into m from public.messages where id = p_message;
  if not found or m.author_id <> auth.uid() or m.kind <> 'msg' then raise exception 'Upraviť môžeš len vlastnú správu'; end if;
  if m.deleted_at is not null then raise exception 'Správa je zmazaná'; end if;
  perform public._assert_topic_active(m.topic_id);
  if v_body = '' then raise exception 'Prázdna správa – ak ju nechceš, zmaž ju'; end if;
  if length(v_body) > 10000 then raise exception 'Správa je príliš dlhá'; end if;
  if v_body = m.body then return; end if;
  update public.messages set body = v_body, edited_at = now() where id = p_message;
end $$;

create or replace function public.delete_message(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or m.author_id <> auth.uid() or m.kind <> 'msg' then raise exception 'Zmazať môžeš len vlastnú správu'; end if;
  update public.messages set body = '', deleted_at = now() where id = p_message;
  delete from public.notifications where message_id = p_message;
end $$;

-- ---------------------------------------------------------------------
-- 8. Úlohy: existujúce funkcie so stavom „Zrušená“ a archívom
-- ---------------------------------------------------------------------
create or replace function public.create_task(p_topic uuid, p_title text, p_owner uuid,
                                              p_due date default null, p_parent uuid default null,
                                              p_source_message uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); par public.tasks;
  v_seq int; v_prefix text; v_key text; v_color text; v_closer uuid; v_id uuid;
  c_colors text[] := array['#0F9D8A','#7C5CC4','#2D7FD3','#D9822B','#C2477A','#4C9A2A','#B8860B','#3A8E9E'];
begin
  if not public.is_topic_member(p_topic) then raise exception 'Nie si členom témy'; end if;
  perform public._assert_topic_active(p_topic);
  if coalesce(trim(p_title), '') = '' then raise exception 'Názov úlohy je povinný'; end if;
  if not public.is_topic_member(p_topic, p_owner) then raise exception 'Vlastník musí byť členom témy'; end if;

  if p_parent is null then
    update public.projects p set task_seq = p.task_seq + 1
      from public.topics tp
     where tp.id = p_topic and p.id = tp.project_id
    returning p.task_seq, p.key_prefix into v_seq, v_prefix;
    v_key    := v_prefix || '-' || v_seq;
    v_color  := c_colors[1 + (v_seq - 1) % array_length(c_colors, 1)];
    v_closer := v_uid;
  else
    select * into par from public.tasks where id = p_parent and topic_id = p_topic for update;
    if not found then raise exception 'Nadradená úloha neexistuje'; end if;
    if par.parent_id is not null then raise exception 'Podúloha nemôže mať ďalšiu podúlohu'; end if;
    if not public._is_open(par.status) then raise exception 'Úloha je uzavretá alebo zrušená'; end if;
    if par.owner_id <> v_uid then raise exception 'Podúlohu vytvára len vlastník úlohy'; end if;
    update public.tasks set sub_seq = sub_seq + 1 where id = p_parent returning sub_seq into v_seq;
    v_key    := par.key || '.' || v_seq;
    v_color  := par.color;
    v_closer := par.owner_id;
  end if;

  insert into public.tasks (topic_id, parent_id, key, title, owner_id, creator_id, closer_id, due_date, color)
  values (p_topic, p_parent, v_key, trim(p_title), p_owner, v_uid, v_closer, p_due, v_color)
  returning id into v_id;

  insert into public.messages (topic_id, task_id, ref_task_id, author_id, kind)
  values (p_topic, coalesce(p_parent, v_id), v_id, v_uid, 'task_created');

  if p_source_message is not null and p_parent is null then
    update public.messages set task_id = v_id
     where id = p_source_message and topic_id = p_topic and kind = 'msg' and task_id is null;
  end if;

  perform public._notify(p_owner, 'assigned', v_uid, p_topic, v_id, null, trim(p_title));
  return v_id;
end $$;

create or replace function public.close_task(p_task uuid, p_note text default null, p_close_subtasks boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_open int; s record;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if v_uid <> t.closer_id and v_uid <> (select founder_id from public.topics where id = t.topic_id) then
    raise exception 'Uzatvára ten, kto zadal';
  end if;
  if t.status = 'closed' then raise exception 'Úloha je už uzavretá'; end if;
  if not public._is_open(t.status) then raise exception 'Úloha je zrušená'; end if;

  if t.parent_id is null then
    select count(*) into v_open from public.tasks where parent_id = p_task and public._is_open(status);
    if v_open > 0 and not p_close_subtasks then
      raise exception 'OPEN_SUBTASKS:%', v_open;
    end if;
    for s in select id from public.tasks where parent_id = p_task and public._is_open(status) loop
      perform public._close(s.id, v_uid, null, false);
    end loop;
  end if;

  perform public._close(p_task, v_uid, p_note, true);
end $$;

create or replace function public.change_due(p_task uuid, p_due date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_founder uuid;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  select founder_id into v_founder from public.topics where id = t.topic_id;
  if v_uid not in (t.creator_id, t.owner_id, t.closer_id, v_founder) then
    raise exception 'Termín mení tvorca alebo vlastník';
  end if;
  if not public._is_open(t.status) then raise exception 'Úloha je uzavretá alebo zrušená'; end if;
  if t.due_date is not distinct from p_due then return; end if;

  update public.tasks set due_date = p_due, updated_at = now() where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'due_changed', 'from', t.due_date, 'to', p_due));
  perform public._notify(t.owner_id, 'due_changed', v_uid, t.topic_id, t.id, null, p_due::text);
end $$;

-- ---------------------------------------------------------------------
-- 9. Úlohy: nové prechody
-- ---------------------------------------------------------------------
-- Premenovanie: tvorca, vlastník, uzatvárateľ alebo zakladateľ témy
create or replace function public.rename_task(p_task uuid, p_title text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_founder uuid; v_title text := trim(coalesce(p_title, ''));
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  select founder_id into v_founder from public.topics where id = t.topic_id;
  if v_uid not in (t.creator_id, t.owner_id, t.closer_id, v_founder) then raise exception 'Názov mení tvorca, vlastník alebo zadávateľ'; end if;
  if v_title = '' then raise exception 'Názov úlohy je povinný'; end if;
  if v_title = t.title then return; end if;
  update public.tasks set title = v_title, updated_at = now() where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'renamed', 'from', t.title, 'to', v_title));
end $$;

-- Odovzdanie (vlastník) / preradenie (zadávateľ alebo zakladateľ) inému členovi témy
create or replace function public.reassign_task(p_task uuid, p_new_owner uuid, p_note text default null,
                                                p_move_my_subtasks boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_founder uuid; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  select founder_id into v_founder from public.topics where id = t.topic_id;
  if v_uid not in (t.owner_id, t.closer_id, v_founder) then raise exception 'Preradiť môže vlastník, zadávateľ alebo zakladateľ témy'; end if;
  if not public._is_open(t.status) then raise exception 'Úloha je uzavretá alebo zrušená'; end if;
  if p_new_owner = t.owner_id then raise exception 'Úlohu už rieši tento človek'; end if;
  if not public.is_topic_member(t.topic_id, p_new_owner) then raise exception 'Nový vlastník musí byť členom témy'; end if;

  update public.tasks
     set owner_id = p_new_owner, status = 'open', review_at = null, updated_at = now()
   where id = p_task;

  if t.parent_id is null then
    if p_move_my_subtasks then
      update public.tasks set owner_id = p_new_owner, updated_at = now()
       where parent_id = p_task and public._is_open(status) and owner_id = t.owner_id;
    end if;
    -- podúlohy uzatvára vlastník nadradenej úlohy
    update public.tasks set closer_id = p_new_owner, updated_at = now()
     where parent_id = p_task and public._is_open(status);
  end if;

  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', case when v_uid = t.owner_id then 'handed_over' else 'reassigned' end,
                             'from', t.owner_id, 'to', p_new_owner, 'note', v_note));
  perform public._notify(p_new_owner, 'reassigned', v_uid, t.topic_id, t.id, null, v_note);
  if v_uid = t.owner_id then
    perform public._notify(t.closer_id, 'reassigned', v_uid, t.topic_id, t.id, null, v_note);           -- zadávateľ vie o odovzdaní
  else
    perform public._notify(t.owner_id, 'reassigned', v_uid, t.topic_id, t.id, null, v_note, true);      -- pôvodný vlastník ticho
  end if;
end $$;

-- Zrušenie (už netreba): zadávateľ alebo zakladateľ, dôvod povinný, bez 👏
create or replace function public.cancel_task(p_task uuid, p_reason text, p_cancel_subtasks boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_open int; s record; v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if v_uid <> t.closer_id and v_uid <> (select founder_id from public.topics where id = t.topic_id) then
    raise exception 'Zrušiť môže ten, kto zadal';
  end if;
  if not public._is_open(t.status) then raise exception 'Úloha je už uzavretá alebo zrušená'; end if;
  if v_reason = '' then raise exception 'Dôvod zrušenia je povinný'; end if;

  if t.parent_id is null then
    select count(*) into v_open from public.tasks where parent_id = p_task and public._is_open(status);
    if v_open > 0 and not p_cancel_subtasks then raise exception 'OPEN_SUBTASKS:%', v_open; end if;
    update public.tasks set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(),
                            cancel_reason = v_reason, review_at = null, updated_at = now()
     where parent_id = p_task and public._is_open(status);
  end if;

  update public.tasks set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(),
                          cancel_reason = v_reason, review_at = null, updated_at = now()
   where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'cancelled', 'reason', v_reason));
  perform public._notify(t.owner_id, 'cancelled', v_uid, t.topic_id, t.id, null, v_reason);
end $$;

-- Znovu otvorenie uzavretej/zrušenej: zadávateľ alebo zakladateľ, dôvod povinný
create or replace function public.reopen_task(p_task uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; par public.tasks; v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if v_uid <> t.closer_id and v_uid <> (select founder_id from public.topics where id = t.topic_id) then
    raise exception 'Znovu otvoriť môže ten, kto zadal';
  end if;
  if public._is_open(t.status) then raise exception 'Úloha je otvorená'; end if;
  if v_reason = '' then raise exception 'Dôvod je povinný'; end if;
  perform public._assert_topic_active(t.topic_id);

  -- podúloha pri neotvorenej nadradenej → otvorí sa aj nadradená
  if t.parent_id is not null then
    select * into par from public.tasks where id = t.parent_id for update;
    if not public._is_open(par.status) then
      update public.tasks set status = 'open', closed_at = null, closed_by = null, applause = false, close_note = null,
                              cancelled_at = null, cancelled_by = null, cancel_reason = null, review_at = null, updated_at = now()
       where id = par.id;
      perform public._sys(par.topic_id, par.id, par.id, v_uid,
              jsonb_build_object('event', 'reopened', 'reason', 'otvorená podúloha ' || t.key));
    end if;
  end if;

  update public.tasks
     set status = 'open', closed_at = null, closed_by = null, applause = false, close_note = null,
         cancelled_at = null, cancelled_by = null, cancel_reason = null, review_at = null,
         return_reason = v_reason, returned_by = v_uid, returned_at = now(), updated_at = now()
   where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'reopened', 'reason', v_reason));
  perform public._notify(t.owner_id, 'reopened', v_uid, t.topic_id, t.id, null, v_reason);
end $$;

-- Stiahnutie z kontroly: vlastník zistí, že ešte nie je hotovo
create or replace function public.withdraw_review(p_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if t.owner_id <> v_uid then raise exception 'Z kontroly sťahuje vlastník/riešiteľ'; end if;
  if t.status <> 'review' then raise exception 'Úloha nie je na kontrole'; end if;
  update public.tasks set status = 'open', review_at = null, updated_at = now() where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid, jsonb_build_object('event', 'withdrawn'));
  perform public._notify(t.closer_id, 'withdrawn', v_uid, t.topic_id, t.id, null, null, true);
end $$;

-- ---------------------------------------------------------------------
-- 10. Profil
-- ---------------------------------------------------------------------
create or replace function public.update_profile(p_name text, p_color text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_name text := public._check_name(p_name); p record;
begin
  perform public._check_color(p_color);
  for p in select project_id from public.project_members where user_id = v_uid loop
    if not public._name_free(p.project_id, v_name, v_uid) then
      raise exception 'Meno % už v tíme niekto má – zvoľ iné (napr. %K)', v_name, v_name;
    end if;
  end loop;
  update public.profiles set display_name = v_name, color = p_color where id = v_uid;
end $$;

-- ---------------------------------------------------------------------
-- 11. RLS, práva, realtime
-- ---------------------------------------------------------------------
-- komponenty a profil už len cez RPC (kvôli roliam a kontrole mena)
drop policy if exists components_insert on public.components;
revoke insert on public.components from authenticated;
revoke update (display_name, color) on public.profiles from authenticated;
drop policy if exists profiles_update_own on public.profiles;

-- admin vidí čakajúce pozvánky svojho projektu
drop policy if exists project_invites_select on public.project_invites;
create policy project_invites_select on public.project_invites for select to authenticated
  using (public.is_project_admin(project_id));
grant select (email, project_id, display_name, color, role, created_at) on public.project_invites to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_project_member(uuid), public.is_topic_member(uuid, uuid), public.shares_project(uuid),
  public.is_project_admin(uuid),
  public.create_topic(uuid, text, uuid, uuid[]), public.add_topic_member(uuid, uuid),
  public.remove_topic_member(uuid, uuid), public.post_message(uuid, uuid, text, uuid[]),
  public.create_task(uuid, text, uuid, date, uuid, uuid), public.mark_done(uuid, text),
  public.close_task(uuid, text, boolean), public.return_task(uuid, uuid, text),
  public.change_due(uuid, date),
  public.create_project(text, text), public.rename_project(uuid, text),
  public.invite_member(uuid, text, text, text, text), public.revoke_invite(uuid, text),
  public.set_member_role(uuid, uuid, text), public.remove_project_member(uuid, uuid),
  public.create_component(uuid, text), public.rename_component(uuid, text),
  public.move_component(uuid, int), public.delete_component(uuid, uuid),
  public.update_topic(uuid, text, uuid), public.archive_topic(uuid, boolean), public.delete_topic(uuid, text),
  public.edit_message(uuid, text), public.delete_message(uuid),
  public.rename_task(uuid, text), public.reassign_task(uuid, uuid, text, boolean),
  public.cancel_task(uuid, text, boolean), public.reopen_task(uuid, text), public.withdraw_review(uuid),
  public.update_profile(text, text)
to authenticated;

do $$
declare t text;
begin
  foreach t in array array['projects', 'project_members', 'components', 'profiles', 'project_invites'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
