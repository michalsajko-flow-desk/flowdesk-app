-- =====================================================================
-- FlowDesk MVP – databázová schéma + RLS (návrh v1, 15. 11. 2026)
-- Spustiť v Supabase SQL Editore na prázdnom projekte (celý súbor naraz).
--
-- Princíp:
--   * ČÍTANIE riadi RLS: človek vidí len témy, v ktorých je členom.
--   * ZÁPIS ide (okrem drobností) len cez RPC funkcie. Tie v jednej
--     transakcii overia pravidlá špecifikácie (kto smie uzavrieť, vrátiť…),
--     zapíšu systémovú stopu do chatu a vytvoria notifikácie.
--     Klient teda nemôže obísť stavový automat ani si „vyrobiť“ notifikáciu.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Typy
-- ---------------------------------------------------------------------
create type public.task_status  as enum ('open', 'review', 'closed');
create type public.message_kind as enum ('msg', 'task_created', 'system');
create type public.notif_type   as enum ('mention', 'assigned', 'task_message',
                                         'review', 'returned', 'closed', 'due_changed');

-- ---------------------------------------------------------------------
-- 1. Tabuľky
-- ---------------------------------------------------------------------
create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  key_prefix  text not null unique default 'FD',     -- FD-12
  task_seq    int  not null default 0,               -- počítadlo kľúčov
  created_at  timestamptz not null default now()
);

create table public.profiles (
  id            uuid primary key references auth.users on delete cascade,
  email         text not null,
  display_name  text not null,
  color         text not null default '#0F9D8A',
  created_at    timestamptz not null default now()
);

create table public.project_members (
  project_id  uuid not null references public.projects on delete cascade,
  user_id     uuid not null references public.profiles on delete cascade,
  role        text not null default 'member' check (role in ('admin', 'member')),
  primary key (project_id, user_id)
);

-- Allowlist: prihlásiť sa môže len pozvaný e-mail (pilot = 3–5 ľudí).
create table public.project_invites (
  email         text primary key check (email = lower(email)),
  project_id    uuid not null references public.projects on delete cascade,
  display_name  text not null,
  color         text not null default '#0F9D8A',
  role          text not null default 'member' check (role in ('admin', 'member'))
);

create table public.components (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  sort        int  not null default 0
);

create table public.topics (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects on delete cascade,
  component_id  uuid references public.components on delete set null,  -- voliteľný
  name          text not null check (length(trim(name)) > 0),
  founder_id    uuid not null references public.profiles,
  created_at    timestamptz not null default now()
);

create table public.topic_members (
  topic_id  uuid not null references public.topics on delete cascade,
  user_id   uuid not null references public.profiles on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (topic_id, user_id)
);
create index on public.topic_members (user_id);

-- Úloha aj podúloha v jednej tabuľke; podúloha = parent_id is not null (max. 1 úroveň).
create table public.tasks (
  id             uuid primary key default gen_random_uuid(),
  topic_id       uuid not null references public.topics on delete cascade,
  parent_id      uuid references public.tasks on delete cascade,
  key            text not null unique,                 -- FD-12 / FD-12.1
  sub_seq        int  not null default 0,              -- počítadlo podúloh
  title          text not null check (length(trim(title)) > 0),
  owner_id       uuid not null references public.profiles,  -- vlastník / riešiteľ
  creator_id     uuid not null references public.profiles,  -- kto zadal
  closer_id      uuid not null references public.profiles,  -- kto uzatvára (odvodené, viď nižšie)
  status         public.task_status not null default 'open',
  due_date       date,
  color          text not null,
  return_reason  text,
  returned_by    uuid references public.profiles,
  returned_at    timestamptz,
  review_at      timestamptz,
  closed_by      uuid references public.profiles,
  closed_at      timestamptz,
  applause       boolean not null default false,       -- 👏 od zadávateľa pri uzavretí
  close_note     text,                                 -- „/hotovo vďaka, super“
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (parent_id is null or parent_id <> id),
  check (status <> 'closed' or closed_at is not null)
);
-- closer_id: úloha → tvorca; podúloha → vlastník nadradenej úlohy;
-- ak daný človek odíde z témy → zakladateľ témy. Udržiavajú ho RPC funkcie.
create index on public.tasks (topic_id);
create index on public.tasks (parent_id);
create index on public.tasks (owner_id, status);
create index on public.tasks (closer_id, status);

-- Jedna tabuľka správ pre hlavný aj vedľajší chat:
--   task_id is null      → bežná správa hlavného chatu
--   task_id = úloha      → správa k úlohe (v hlavnom chate s pruhom + štítkom, vo vedľajšom chate úlohy)
--   ref_task_id          → pri kartách/stopách: ktorej (pod)úlohy sa udalosť týka
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  topic_id     uuid not null references public.topics on delete cascade,
  task_id      uuid references public.tasks on delete set null,
  ref_task_id  uuid references public.tasks on delete set null,
  author_id    uuid references public.profiles,         -- pri systémovej stope = kto akciu spravil
  kind         public.message_kind not null default 'msg',
  body         text not null default '',
  meta         jsonb not null default '{}',             -- systémové udalosti: {event, ...}
  created_at   timestamptz not null default now()
);
create index on public.messages (topic_id, created_at);
create index on public.messages (task_id, created_at);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles on delete cascade,
  type        public.notif_type not null,
  actor_id    uuid references public.profiles,
  topic_id    uuid references public.topics on delete cascade,
  task_id     uuid references public.tasks on delete cascade,
  message_id  uuid references public.messages on delete cascade,
  body        text,                       -- úryvok správy / dôvod vrátenia / poznámka
  silent      boolean not null default false,   -- tiché (👏) – bez zvýraznenia
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

-- Pre odznaky neprečítaných v sidebari.
create table public.topic_reads (
  user_id       uuid not null references public.profiles on delete cascade default auth.uid(),
  topic_id      uuid not null references public.topics on delete cascade,
  last_read_at  timestamptz not null default now(),
  primary key (user_id, topic_id)
);

-- ---------------------------------------------------------------------
-- 2. Pomocné funkcie (security definer → bez rekurzie v RLS)
-- ---------------------------------------------------------------------
create function public.is_project_member(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members
                 where project_id = p_project and user_id = auth.uid());
$$;

create function public.is_topic_member(p_topic uuid, p_user uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.topic_members
                 where topic_id = p_topic and user_id = coalesce(p_user, auth.uid()));
$$;

create function public.shares_project(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members a
                 join public.project_members b on b.project_id = a.project_id
                 where a.user_id = auth.uid() and b.user_id = p_user);
$$;

-- Interné (nie sú volateľné z klienta)
create function public._notify(p_user uuid, p_type public.notif_type, p_actor uuid,
                               p_topic uuid, p_task uuid, p_message uuid,
                               p_body text, p_silent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user = p_actor then return; end if;   -- nenotifikujem sám seba
  insert into public.notifications (user_id, type, actor_id, topic_id, task_id, message_id, body, silent)
  values (p_user, p_type, p_actor, p_topic, p_task, p_message, left(p_body, 200), p_silent);
end $$;

create function public._sys(p_topic uuid, p_task uuid, p_ref uuid, p_actor uuid, p_meta jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.messages (topic_id, task_id, ref_task_id, author_id, kind, meta)
  values (p_topic, p_task, p_ref, p_actor, 'system', p_meta)
  returning id into v_id;
  return v_id;
end $$;

-- Uzavretie (spoločné pre close_task, self-close a hromadné uzavretie podúloh)
create function public._close(p_task uuid, p_actor uuid, p_note text, p_applause boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  update public.tasks
     set status = 'closed', closed_by = p_actor, closed_at = now(),
         close_note = nullif(trim(p_note), ''),
         applause = (p_applause and owner_id <> p_actor),
         updated_at = now()
   where id = p_task
  returning * into t;

  -- tichá stopa: úloha → hlavný chat (task_id = úloha), podúloha → chat nadradenej
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, p_actor,
          jsonb_build_object('event', 'closed', 'applause', t.applause, 'note', t.close_note));

  if t.applause then
    perform public._notify(t.owner_id, 'closed', p_actor, t.topic_id, t.id, null, t.close_note, true);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. Registrácia: profil + členstvo z pozvánky (inak registrácia zlyhá)
-- ---------------------------------------------------------------------
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare inv public.project_invites;
begin
  select * into inv from public.project_invites where email = lower(new.email);
  if not found then
    raise exception 'FlowDesk: e-mail % nie je pozvaný', new.email;
  end if;
  insert into public.profiles (id, email, display_name, color)
  values (new.id, lower(new.email), inv.display_name, inv.color);
  insert into public.project_members (project_id, user_id, role)
  values (inv.project_id, new.id, inv.role);
  delete from public.project_invites where email = inv.email;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 4. RPC – témy a členovia
-- ---------------------------------------------------------------------
create function public.create_topic(p_project uuid, p_name text,
                                    p_component uuid default null, p_members uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if not public.is_project_member(p_project) then raise exception 'Nie si členom projektu'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Názov témy je povinný'; end if;
  if p_component is not null and not exists
     (select 1 from public.components where id = p_component and project_id = p_project) then
    raise exception 'Neplatný komponent';
  end if;

  insert into public.topics (project_id, component_id, name, founder_id)
  values (p_project, p_component, trim(p_name), v_uid) returning id into v_id;

  insert into public.topic_members (topic_id, user_id)
  select v_id, pm.user_id from public.project_members pm
   where pm.project_id = p_project
     and (pm.user_id = v_uid or pm.user_id = any (coalesce(p_members, '{}')));
  return v_id;
end $$;

create function public.add_topic_member(p_topic uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  if not found or tp.founder_id <> v_uid then raise exception 'Členov spravuje zakladateľ témy'; end if;
  if not exists (select 1 from public.project_members where project_id = tp.project_id and user_id = p_user) then
    raise exception 'Používateľ nie je členom projektu';
  end if;
  insert into public.topic_members (topic_id, user_id) values (p_topic, p_user) on conflict do nothing;
  perform public._sys(p_topic, null, null, v_uid, jsonb_build_object('event', 'member_added', 'user', p_user));
end $$;

-- Odstránenie člena (zakladateľ) alebo odchod (sám). Otvorené položky sa vrátia zadávateľovi.
create function public.remove_topic_member(p_topic uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); tp public.topics;
begin
  select * into tp from public.topics where id = p_topic;
  if not found then raise exception 'Téma neexistuje'; end if;
  if v_uid <> tp.founder_id and v_uid <> p_user then raise exception 'Členov spravuje zakladateľ témy'; end if;
  if p_user = tp.founder_id then raise exception 'Zakladateľ z témy odísť nemôže'; end if;

  -- 1. kde uzatváral odchádzajúci → uzatvára zakladateľ
  update public.tasks set closer_id = tp.founder_id, updated_at = now()
   where topic_id = p_topic and status <> 'closed' and closer_id = p_user;
  -- 2. jeho otvorené položky → späť zadávateľovi (tomu, kto uzatvára)
  update public.tasks set owner_id = closer_id, updated_at = now()
   where topic_id = p_topic and status <> 'closed' and owner_id = p_user;
  -- 3. podúlohy: uzatvára aktuálny vlastník nadradenej úlohy
  update public.tasks s set closer_id = p.owner_id
    from public.tasks p
   where s.parent_id = p.id and p.topic_id = p_topic and s.status <> 'closed';

  delete from public.topic_members where topic_id = p_topic and user_id = p_user;
  perform public._sys(p_topic, null, null, v_uid, jsonb_build_object('event', 'member_removed', 'user', p_user));
end $$;

-- ---------------------------------------------------------------------
-- 5. RPC – správy
-- ---------------------------------------------------------------------
create function public.post_message(p_topic uuid, p_task uuid, p_body text, p_mentions uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_msg uuid; t public.tasks; v_body text := trim(p_body);
begin
  if not public.is_topic_member(p_topic) then raise exception 'Nie si členom témy'; end if;
  if coalesce(v_body, '') = '' then raise exception 'Prázdna správa'; end if;

  if p_task is not null then
    select * into t from public.tasks where id = p_task and topic_id = p_topic;
    if not found then raise exception 'Úloha nepatrí do témy'; end if;
    if t.parent_id is not null then            -- podúloha nemá vlastný chat
      select * into t from public.tasks where id = t.parent_id;
    end if;
  end if;

  insert into public.messages (topic_id, task_id, author_id, kind, body)
  values (p_topic, t.id, v_uid, 'msg', v_body) returning id into v_msg;

  -- @zmienky (len členovia témy)
  perform public._notify(m.user_id, 'mention', v_uid, p_topic, t.id, v_msg, v_body)
     from public.topic_members m
    where m.topic_id = p_topic and m.user_id = any (coalesce(p_mentions, '{}'));

  -- správa k úlohe → vlastník + riešitelia otvorených podúloh (ak už nedostali @)
  if t.id is not null then
    perform public._notify(r.uid, 'task_message', v_uid, p_topic, t.id, v_msg, v_body)
       from (select t.owner_id as uid
             union
             select owner_id from public.tasks where parent_id = t.id and status <> 'closed') r
      where not (r.uid = any (coalesce(p_mentions, '{}')));
  end if;
  return v_msg;
end $$;

-- ---------------------------------------------------------------------
-- 6. RPC – úlohy a stavový automat
-- ---------------------------------------------------------------------
create function public.create_task(p_topic uuid, p_title text, p_owner uuid,
                                   p_due date default null, p_parent uuid default null,
                                   p_source_message uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); par public.tasks;
  v_seq int; v_prefix text; v_key text; v_color text; v_closer uuid; v_id uuid;
  c_colors text[] := array['#0F9D8A','#7C5CC4','#2D7FD3','#D9822B','#C2477A','#4C9A2A','#B8860B','#3A8E9E'];
begin
  if not public.is_topic_member(p_topic) then raise exception 'Nie si členom témy'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Názov úlohy je povinný'; end if;
  if not public.is_topic_member(p_topic, p_owner) then raise exception 'Vlastník musí byť členom témy'; end if;

  if p_parent is null then
    update public.projects p set task_seq = p.task_seq + 1
      from public.topics tp
     where tp.id = p_topic and p.id = tp.project_id
    returning p.task_seq, p.key_prefix into v_seq, v_prefix;
    v_key    := v_prefix || '-' || v_seq;
    v_color  := c_colors[1 + (v_seq - 1) % array_length(c_colors, 1)];
    v_closer := v_uid;                               -- uzatvára tvorca
  else
    select * into par from public.tasks where id = p_parent and topic_id = p_topic for update;
    if not found then raise exception 'Nadradená úloha neexistuje'; end if;
    if par.parent_id is not null then raise exception 'Podúloha nemôže mať ďalšiu podúlohu'; end if;
    if par.status = 'closed' then raise exception 'Úloha je uzavretá'; end if;
    if par.owner_id <> v_uid then raise exception 'Podúlohu vytvára len vlastník úlohy'; end if;
    update public.tasks set sub_seq = sub_seq + 1 where id = p_parent returning sub_seq into v_seq;
    v_key    := par.key || '.' || v_seq;
    v_color  := par.color;
    v_closer := par.owner_id;                        -- uzatvára vlastník nadradenej
  end if;

  insert into public.tasks (topic_id, parent_id, key, title, owner_id, creator_id, closer_id, due_date, color)
  values (p_topic, p_parent, v_key, trim(p_title), p_owner, v_uid, v_closer, p_due, v_color)
  returning id into v_id;

  -- karta „vytvorená úloha“ v chate
  insert into public.messages (topic_id, task_id, ref_task_id, author_id, kind)
  values (p_topic, coalesce(p_parent, v_id), v_id, v_uid, 'task_created');

  -- „správa → úloha jedným gestom“: pôvodná správa sa priradí k úlohe
  if p_source_message is not null and p_parent is null then
    update public.messages set task_id = v_id
     where id = p_source_message and topic_id = p_topic and kind = 'msg' and task_id is null;
  end if;

  perform public._notify(p_owner, 'assigned', v_uid, p_topic, v_id, null, trim(p_title));
  return v_id;
end $$;

-- ✅ / „/hotovo“ od vlastníka: → Na kontrolu (ak uzatvára sám seba → rovno Uzavretá, bez 👏)
create function public.mark_done(p_task uuid, p_note text default null)
returns public.task_status language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if t.owner_id <> v_uid then raise exception 'Hotovo označuje len vlastník/riešiteľ'; end if;
  if t.status <> 'open' then raise exception 'Úloha nie je otvorená'; end if;

  if t.closer_id = v_uid then
    perform public._close(p_task, v_uid, p_note, false);
    return 'closed';
  end if;

  update public.tasks set status = 'review', review_at = now(), updated_at = now() where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
                      jsonb_build_object('event', 'review', 'note', nullif(trim(p_note), '')));
  perform public._notify(t.closer_id, 'review', v_uid, t.topic_id, t.id, null, p_note);
  return 'review';
end $$;

-- Uzavretie zadávateľom (alebo zakladateľom ako náhradníkom). Pridá 👏.
create function public.close_task(p_task uuid, p_note text default null, p_close_subtasks boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_open int; s record;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if v_uid <> t.closer_id and v_uid <> (select founder_id from public.topics where id = t.topic_id) then
    raise exception 'Uzatvára ten, kto zadal';
  end if;
  if t.status = 'closed' then raise exception 'Úloha je už uzavretá'; end if;

  if t.parent_id is null then
    select count(*) into v_open from public.tasks where parent_id = p_task and status <> 'closed';
    if v_open > 0 and not p_close_subtasks then
      raise exception 'OPEN_SUBTASKS:%', v_open;      -- klient zobrazí varovanie s hromadným uzavretím
    end if;
    for s in select id from public.tasks where parent_id = p_task and status <> 'closed' loop
      perform public._close(s.id, v_uid, null, false);
    end loop;
  end if;

  perform public._close(p_task, v_uid, p_note, true);
end $$;

-- ↩ Vrátenie z „Na kontrolu“ tomu istému alebo inému členovi, dôvod povinný.
create function public.return_task(p_task uuid, p_new_owner uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  if v_uid <> t.closer_id and v_uid <> (select founder_id from public.topics where id = t.topic_id) then
    raise exception 'Vracia ten, kto zadal';
  end if;
  if t.status <> 'review' then raise exception 'Vrátiť sa dá len úloha na kontrole'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Dôvod vrátenia je povinný'; end if;
  if not public.is_topic_member(t.topic_id, p_new_owner) then raise exception 'Nový vlastník musí byť členom témy'; end if;

  update public.tasks
     set status = 'open', owner_id = p_new_owner, review_at = null,
         return_reason = trim(p_reason), returned_by = v_uid, returned_at = now(), updated_at = now()
   where id = p_task;

  -- podúlohy uzatvára nový vlastník nadradenej úlohy
  if t.parent_id is null then
    update public.tasks set closer_id = p_new_owner, updated_at = now()
     where parent_id = p_task and status <> 'closed';
  end if;

  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'returned', 'to', p_new_owner, 'reason', trim(p_reason)));
  perform public._notify(p_new_owner, 'returned', v_uid, t.topic_id, t.id, null, trim(p_reason));
end $$;

-- Zmena termínu (oprava chyby č. 1): tvorca, vlastník, uzatvárateľ alebo zakladateľ.
create function public.change_due(p_task uuid, p_due date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); t public.tasks; v_founder uuid;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_topic_member(t.topic_id) then raise exception 'Úloha neexistuje'; end if;
  select founder_id into v_founder from public.topics where id = t.topic_id;
  if v_uid not in (t.creator_id, t.owner_id, t.closer_id, v_founder) then
    raise exception 'Termín mení tvorca alebo vlastník';
  end if;
  if t.status = 'closed' then raise exception 'Úloha je uzavretá'; end if;
  if t.due_date is not distinct from p_due then return; end if;

  update public.tasks set due_date = p_due, updated_at = now() where id = p_task;
  perform public._sys(t.topic_id, coalesce(t.parent_id, t.id), t.id, v_uid,
          jsonb_build_object('event', 'due_changed', 'from', t.due_date, 'to', p_due));
  perform public._notify(t.owner_id, 'due_changed', v_uid, t.topic_id, t.id, null, p_due::text);
end $$;

-- ---------------------------------------------------------------------
-- 7. RLS
-- ---------------------------------------------------------------------
alter table public.projects        enable row level security;
alter table public.profiles        enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;   -- bez politík = nedostupné
alter table public.components      enable row level security;
alter table public.topics          enable row level security;
alter table public.topic_members   enable row level security;
alter table public.tasks           enable row level security;
alter table public.messages        enable row level security;
alter table public.notifications   enable row level security;
alter table public.topic_reads     enable row level security;

create policy projects_select        on public.projects        for select to authenticated using (public.is_project_member(id));
create policy profiles_select        on public.profiles        for select to authenticated using (id = auth.uid() or public.shares_project(id));
create policy profiles_update_own    on public.profiles        for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy project_members_select on public.project_members for select to authenticated using (public.is_project_member(project_id));
create policy components_select      on public.components      for select to authenticated using (public.is_project_member(project_id));
create policy components_insert      on public.components      for insert to authenticated with check (public.is_project_member(project_id));
create policy topics_select          on public.topics          for select to authenticated using (public.is_topic_member(id));
create policy topic_members_select   on public.topic_members   for select to authenticated using (public.is_topic_member(topic_id));
create policy tasks_select           on public.tasks           for select to authenticated using (public.is_topic_member(topic_id));
create policy messages_select        on public.messages        for select to authenticated using (public.is_topic_member(topic_id));
create policy notifications_select   on public.notifications   for select to authenticated using (user_id = auth.uid());
create policy notifications_update   on public.notifications   for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy topic_reads_all        on public.topic_reads     for all    to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_topic_member(topic_id));

-- Druhá poistka: práva na úrovni stĺpcov. Priamy zápis len tam, kde dáva zmysel.
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.project_invites from authenticated;
grant update (display_name, color) on public.profiles      to authenticated;
grant update (read_at)             on public.notifications to authenticated;
grant insert (project_id, name, sort) on public.components to authenticated;
grant insert (topic_id, last_read_at), update (last_read_at) on public.topic_reads to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_project_member(uuid), public.is_topic_member(uuid, uuid), public.shares_project(uuid),
  public.create_topic(uuid, text, uuid, uuid[]), public.add_topic_member(uuid, uuid),
  public.remove_topic_member(uuid, uuid), public.post_message(uuid, uuid, text, uuid[]),
  public.create_task(uuid, text, uuid, date, uuid, uuid), public.mark_done(uuid, text),
  public.close_task(uuid, text, boolean), public.return_task(uuid, uuid, text),
  public.change_due(uuid, date)
to authenticated;

-- ---------------------------------------------------------------------
-- 8. Realtime (postgres_changes rešpektuje RLS → každý dostane len svoje témy)
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.messages, public.tasks, public.notifications, public.topic_members, public.topics;
