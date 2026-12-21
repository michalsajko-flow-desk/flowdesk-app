-- Phase 8 (migration 007): attachments – storage rules, post_files, reading, deleting.
create or replace function pg_temp.as_email(p_email text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from public.profiles where email = p_email;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  return v;
end $$;
grant execute on function pg_temp.as_email(text) to authenticated;

create or replace function pg_temp.fails(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm like p_like || '%' then return; end if;
    raise exception 'expected "%" from [%], got "%"', p_like, p_sql, sqlerrm;
  end;
  raise exception 'expected error "%" from [%], but it passed', p_like, p_sql;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;

-- "upload" = what the Storage API does: insert into storage.objects as the signed-in user
create or replace function pg_temp.upload(p_name text, p_mime text, p_size int) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  values ('attachments', p_name, jsonb_build_object('mimetype', p_mime, 'size', p_size));
$$;
grant execute on function pg_temp.upload(text, text, int) to authenticated;

begin;
do $$
declare
  a uuid; t uuid; shared uuid; priv uuid; task uuid; sub uuid; ptask uuid;
  f1 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); f3 uuid := gen_random_uuid();
  p1 text; p1t text; p2 text; msg uuid; msg2 uuid; n int; r record;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into shared from public.topics where name = 'Ukážka – spoločná téma';
  select id into priv   from public.topics where name = 'Ukážka – len admin';
  select id into task   from public.tasks where topic_id = shared and title = 'Pripraviť ponuku';
  select id into sub    from public.tasks where parent_id = task limit 1;
  select id into ptask  from public.tasks where topic_id = priv limit 1;
  p1  := shared || '/' || f1 || '/faktura.pdf';
  p1t := shared || '/' || f2 || '/thumb.jpg';
  p2  := shared || '/' || f2 || '/foto.jpg';
  set local role authenticated;

  -- 1. upload rules: member of an active topic, path {topic}/{id}/{file}
  perform pg_temp.as_email('admin@example.com');
  perform pg_temp.upload(p1, 'application/pdf', 123456);
  perform pg_temp.upload(p2, 'image/jpeg', 300000);
  perform pg_temp.upload(p1t, 'image/jpeg', 20000);
  perform pg_temp.fails(format('select pg_temp.upload(%L, %L, 1)', shared || '/zly/x.pdf', 'application/pdf'), 'new row violates row-level security');
  perform pg_temp.fails(format('select pg_temp.upload(%L, %L, 1)', 'x.pdf', 'application/pdf'), 'new row violates row-level security');
  perform pg_temp.as_email('tester@example.com');
  perform pg_temp.fails(format('select pg_temp.upload(%L, %L, 1)', priv || '/' || f3 || '/x.pdf', 'application/pdf'), 'new row violates row-level security');

  -- uploaded but not yet attached → nobody can read it (not even the uploader)
  perform pg_temp.as_email('admin@example.com');
  select count(*) into n from storage.objects where bucket_id = 'attachments';
  if n <> 0 then raise exception 'unattached upload is readable (%)', n; end if;

  -- 2. post_files validation
  perform pg_temp.fails(format('select public.post_files(%L, null, %L, %L, %L)', shared, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f1, 'path', p1, 'name', 'faktura.pdf'))), 'Prílohu pridáš v úlohe');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, 'x', '{}', '[]'), 'Chýba príloha');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f3, 'path', shared || '/' || f3 || '/nic.pdf', 'name', 'nic.pdf'))), 'Súbor sa nenahral');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f3, 'path', p1, 'name', 'faktura.pdf'))), 'Neplatná cesta prílohy');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'path', 'x')) from generate_series(1, 6))), 'Naraz najviac 5 príloh');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, ptask, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f1, 'path', p1, 'name', 'faktura.pdf'))), 'Úloha nepatrí do témy');
  -- someone else cannot attach my upload
  perform pg_temp.as_email('tester@example.com');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f1, 'path', p1, 'name', 'faktura.pdf'))), 'Súbor sa nenahral');

  -- 3. OK: empty text + PDF; size and type come from storage, not the client
  perform pg_temp.as_email('admin@example.com');
  msg := public.post_files(shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f1, 'path', p1, 'name', 'faktura.pdf', 'width', 'x')));
  select * into r from public.attachments where id = f1;
  if r.mime <> 'application/pdf' or r.size <> 123456 or r.message_id <> msg or r.width is not null then raise exception 'bad attachment row %', row_to_json(r); end if;
  if (select body from public.messages where id = msg) <> '' then raise exception 'body'; end if;
  if (select task_id from public.messages where id = msg) <> task then raise exception 'message not on task'; end if;
  -- task owner (tester) is notified with the file name
  perform pg_temp.as_email('tester@example.com');
  select count(*) into n from public.notifications where message_id = msg and type = 'task_message' and body = '📎 faktura.pdf';
  if n <> 1 then raise exception 'notification (%)', n; end if;
  perform pg_temp.as_email('admin@example.com');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f1, 'path', p1, 'name', 'faktura.pdf'))), 'Príloha už bola odoslaná');

  -- photo with thumbnail from a subtask → lands in the parent task's chat
  msg2 := public.post_files(shared, sub, 'Fotka z miesta @Tester', array[t],
    jsonb_build_array(jsonb_build_object('id', f2, 'path', p2, 'thumb', p1t, 'name', 'foto.jpg', 'width', 1600, 'height', 1200)));
  if (select task_id from public.messages where id = msg2) <> task then raise exception 'subtask file not in parent chat'; end if;
  select * into r from public.attachments where id = f2;
  if r.thumb_path <> p1t or r.width <> 1600 then raise exception 'photo row %', row_to_json(r); end if;
  perform pg_temp.as_email('tester@example.com');
  select count(*) into n from public.notifications where message_id = msg2;
  if n <> 1 then raise exception 'mention + task_message must be one notification (%)', n; end if;

  -- 4. reading: members of the topic see rows and files; tester is a member of the shared topic
  perform pg_temp.as_email('tester@example.com');
  select count(*) into n from public.attachments where topic_id = shared;
  if n <> 2 then raise exception 'tester sees % attachments', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'attachments';
  if n <> 3 then raise exception 'tester sees % files', n; end if;
  -- tester cannot delete admin's files
  delete from storage.objects where name = p1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'tester deleted admin file'; end if;
  perform pg_temp.fails(format('select public.delete_message(%L)', msg), 'Zmazať môžeš len vlastnú správu');
  perform pg_temp.fails('insert into public.attachments (id, message_id, topic_id, path, name, mime, size) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ''x'', ''x'', ''x'', 1)', 'permission denied');

  -- 5. deleting the message removes its attachments; the file is no longer readable
  perform pg_temp.as_email('admin@example.com');
  perform public.delete_message(msg);
  if exists (select 1 from public.attachments where id = f1) then raise exception 'attachment survived delete'; end if;
  perform pg_temp.as_email('tester@example.com');
  if exists (select 1 from storage.objects where name = p1) then raise exception 'deleted file still readable'; end if;
  -- the uploader can remove the file itself
  perform pg_temp.as_email('admin@example.com');
  delete from storage.objects where name = p2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'uploader cannot delete own file'; end if;
end $$;
rollback;

-- 6. archived topic: no uploads, no posts
begin;
do $$
declare shared uuid; task uuid; f uuid := gen_random_uuid(); p text;
begin
  perform pg_temp.as_email('admin@example.com');
  select id into shared from public.topics where name = 'Ukážka – spoločná téma';
  select id into task from public.tasks where topic_id = shared and parent_id is null limit 1;
  p := shared || '/' || f || '/a.pdf';
  update public.topics set archived_at = now() where id = shared;
  set local role authenticated;
  perform pg_temp.fails(format('select pg_temp.upload(%L, %L, 1)', p, 'application/pdf'), 'new row violates row-level security');
  perform pg_temp.fails(format('select public.post_files(%L, %L, %L, %L, %L)', shared, task, '', '{}',
    jsonb_build_array(jsonb_build_object('id', f, 'path', p))), 'Téma je archivovaná');
end $$;
rollback;

select 'phase8 ok';
