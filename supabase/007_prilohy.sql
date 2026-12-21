-- =====================================================================
-- Chatdone – migrácia 007: prílohy k úlohám (21. 12. 2026)
-- Spustiť RAZ v Supabase SQL Editore po 006, celý súbor naraz. Dáta sa nemažú.
-- Skript je opakovateľný (druhé spustenie nič nepokazí).
--
-- Rozhodnutie (Michal, 21. 12.): príloha = správa vo vedľajšom chate úlohy,
-- jedno tlačidlo 📎 (na mobile ponúkne aj fotoaparát), už počas pilotu.
--
--   * súkromný bucket `attachments` (Supabase Storage), max 10 MB na súbor,
--     len dokumenty (PDF, Word, Excel, PowerPoint, TXT, CSV) a obrázky
--   * cesta súboru: {topic_id}/{attachment_id}/{nazov}  (+ thumb.jpg pre fotky)
--   * nahrať smie len člen aktívnej témy; čítať len člen témy a len súbor,
--     ktorý patrí k existujúcej prílohe (zmazaná príloha sa hneď nedá otvoriť)
--   * správa s prílohami vzniká cez RPC post_files – veľkosť a typ berie
--     z úložiska, nie od klienta
--   * zmazanie vlastnej správy zmaže aj jej prílohy
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Bucket
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/plain', 'text/csv',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'
])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 2. Tabuľka príloh
-- ---------------------------------------------------------------------
create table if not exists public.attachments (
  id          uuid primary key,                                   -- generuje klient (je súčasťou cesty)
  message_id  uuid not null references public.messages on delete cascade,
  topic_id    uuid not null references public.topics on delete cascade,
  path        text not null unique,
  thumb_path  text unique,                                        -- náhľad fotky (400 px), pri dokumentoch null
  name        text not null,
  mime        text not null,
  size        bigint not null,
  width       int,
  height      int,
  created_by  uuid references public.profiles on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists attachments_message_idx on public.attachments (message_id);
create index if not exists attachments_topic_idx on public.attachments (topic_id, created_at);

alter table public.attachments enable row level security;
drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated
  using (public.is_topic_member(topic_id));
revoke all on public.attachments from anon, authenticated;
grant select on public.attachments to authenticated;

-- ---------------------------------------------------------------------
-- 3. Pravidlá úložiska (storage.objects)
-- ---------------------------------------------------------------------
-- téma z cesty {topic}/{id}/{subor}; pri inom tvare null
create or replace function public._attachment_topic(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- nahrať: člen témy, téma nie je archivovaná
create or replace function public.can_upload_attachment(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public._attachment_topic(p_name) is not null
     and public.is_topic_member(public._attachment_topic(p_name))
     and exists (select 1 from public.topics
                 where id = public._attachment_topic(p_name) and archived_at is null);
$$;

-- čítať: súbor patrí k existujúcej prílohe a ja som členom jej témy
create or replace function public.can_read_attachment(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments a
                 where (a.path = p_name or a.thumb_path = p_name)
                   and public.is_topic_member(a.topic_id));
$$;

drop policy if exists attachments_upload on storage.objects;
drop policy if exists attachments_read   on storage.objects;
drop policy if exists attachments_delete on storage.objects;
create policy attachments_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.can_upload_attachment(name));
create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.can_read_attachment(name));
-- zmazať súbor môže len ten, kto ho nahral (upratanie po zmazaní správy / neúspešnom odoslaní)
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and owner_id = (select auth.uid())::text);

-- ---------------------------------------------------------------------
-- 4. RPC – správa s prílohami
--    p_files: [{ "id": uuid, "path": text, "thumb": text|null, "name": text,
--                "width": int|null, "height": int|null }]
-- ---------------------------------------------------------------------
create or replace function public.post_files(p_topic uuid, p_task uuid, p_body text,
                                             p_mentions uuid[], p_files jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_msg uuid; t public.tasks; v_body text := trim(coalesce(p_body, ''));
  f jsonb; v_id uuid; v_path text; v_thumb text; v_prefix text; o storage.objects;
  v_first text; v_note text; n int;
begin
  if not public.is_topic_member(p_topic) then raise exception 'Nie si členom témy'; end if;
  perform public._assert_topic_active(p_topic);
  if length(v_body) > 10000 then raise exception 'Správa je príliš dlhá'; end if;
  n := coalesce(jsonb_array_length(case when jsonb_typeof(p_files) = 'array' then p_files end), 0);
  if n = 0 then raise exception 'Chýba príloha'; end if;
  if n > 5 then raise exception 'Naraz najviac 5 príloh'; end if;

  if p_task is null then raise exception 'Prílohu pridáš v úlohe'; end if;
  select * into t from public.tasks where id = p_task and topic_id = p_topic;
  if not found then raise exception 'Úloha nepatrí do témy'; end if;
  if t.parent_id is not null then select * into t from public.tasks where id = t.parent_id; end if;

  insert into public.messages (topic_id, task_id, author_id, kind, body)
  values (p_topic, t.id, v_uid, 'msg', v_body) returning id into v_msg;

  for f in select * from jsonb_array_elements(p_files) loop
    begin v_id := (f ->> 'id')::uuid;
    exception when others then raise exception 'Neplatná príloha'; end;
    v_prefix := p_topic::text || '/' || v_id::text || '/';
    v_path  := f ->> 'path';
    v_thumb := nullif(f ->> 'thumb', '');
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
       or (v_thumb is not null and left(v_thumb, length(v_prefix)) <> v_prefix) then
      raise exception 'Neplatná cesta prílohy';
    end if;
    select * into o from storage.objects
     where bucket_id = 'attachments' and name = v_path and owner_id = v_uid::text;
    if not found then raise exception 'Súbor sa nenahral – skús to znova'; end if;
    if v_thumb is not null and not exists (select 1 from storage.objects
        where bucket_id = 'attachments' and name = v_thumb and owner_id = v_uid::text) then
      v_thumb := null;                                  -- bez náhľadu sa ukáže plná fotka
    end if;
    if exists (select 1 from public.attachments where id = v_id or path = v_path) then
      raise exception 'Príloha už bola odoslaná';
    end if;
    insert into public.attachments (id, message_id, topic_id, path, thumb_path, name, mime, size, width, height, created_by)
    values (v_id, v_msg, p_topic, v_path, v_thumb,
            left(coalesce(nullif(trim(f ->> 'name'), ''), split_part(v_path, '/', 3)), 200),
            coalesce(o.metadata ->> 'mimetype', 'application/octet-stream'),
            coalesce((o.metadata ->> 'size')::bigint, 0),
            case when f ->> 'width'  ~ '^\d{1,5}$' then (f ->> 'width')::int end,
            case when f ->> 'height' ~ '^\d{1,5}$' then (f ->> 'height')::int end,
            v_uid);
    v_first := coalesce(v_first, left(coalesce(nullif(trim(f ->> 'name'), ''), 'príloha'), 200));
  end loop;

  v_note := case when v_body <> '' then v_body
                 else '📎 ' || v_first || case when n > 1 then ' + ' || (n - 1) else '' end end;

  perform public._notify(m.user_id, 'mention', v_uid, p_topic, t.id, v_msg, v_note)
     from public.topic_members m
    where m.topic_id = p_topic and m.user_id = any (coalesce(p_mentions, '{}'));

  perform public._notify(r.uid, 'task_message', v_uid, p_topic, t.id, v_msg, v_note)
     from (select t.owner_id as uid
           union
           select owner_id from public.tasks where parent_id = t.id and public._is_open(status)) r
    where not (r.uid = any (coalesce(p_mentions, '{}')));
  return v_msg;
end $$;

-- zmazanie vlastnej správy zmaže aj prílohy (súbory v úložisku zmaže aplikácia)
create or replace function public.delete_message(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or m.author_id <> auth.uid() or m.kind <> 'msg' then raise exception 'Zmazať môžeš len vlastnú správu'; end if;
  update public.messages set body = '', deleted_at = now() where id = p_message;
  delete from public.attachments where message_id = p_message;
  delete from public.notifications where message_id = p_message;
end $$;

-- ---------------------------------------------------------------------
-- 5. Práva a realtime
-- ---------------------------------------------------------------------
revoke execute on function public._attachment_topic(text), public.can_upload_attachment(text),
  public.can_read_attachment(text), public.post_files(uuid, uuid, text, uuid[], jsonb)
  from public, anon;
grant execute on function public._attachment_topic(text), public.can_upload_attachment(text),
  public.can_read_attachment(text), public.post_files(uuid, uuid, text, uuid[], jsonb),
  public.delete_message(uuid)
to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attachments') then
    alter publication supabase_realtime add table public.attachments;
  end if;
end $$;

-- Súbory, ktoré nepatria k žiadnej prílohe (napr. po zmazaní témy) – na občasné upratanie:
-- select name, created_at from storage.objects o where bucket_id = 'attachments'
--    and not exists (select 1 from public.attachments a where a.path = o.name or a.thumb_path = o.name)
--    and created_at < now() - interval '1 day';
-- Zmazať ich treba v Supabase → Storage (priamy DELETE v SQL súbor z úložiska neodstráni).
