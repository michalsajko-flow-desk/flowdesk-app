-- Phase 2 writes, executed with the same role/claims as the app (authenticated + JWT sub).
-- Raises an exception on the first unexpected result.
create or replace function pg_temp.as_email(p_email text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from public.profiles where email = p_email;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  return v;
end $$;
grant execute on function pg_temp.as_email(text) to authenticated;

begin;
do $$
declare
  a uuid; t uuid; shared uuid; priv uuid; newt uuid; n int; m uuid;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into shared from public.topics where name = 'Ukážka – spoločná téma';
  select id into priv from public.topics where name = 'Ukážka – len admin';

  set local role authenticated;

  -- 1. Tester posts with @mention of admin → admin gets a mention notification
  perform pg_temp.as_email('tester@example.com');
  m := public.post_message(shared, null, 'Ahoj @Michal, test fázy 2', array[a]);
  reset role; select count(*) into n from public.notifications where message_id = m and user_id = a and type = 'mention';
  if n <> 1 then raise exception 'mention notification: %', n; end if;
  set local role authenticated;

  -- 2. Tester cannot post into the private topic
  begin
    perform public.post_message(priv, null, 'nesmiem', '{}');
    raise exception 'tester posted into private topic';
  exception when others then
    if sqlerrm not like 'Nie si členom témy%' then raise; end if;
  end;

  -- 3. topic_reads: update (0 rows) → insert → update (1 row), as the app does
  update public.topic_reads set last_read_at = now() where topic_id = shared;
  get diagnostics n = row_count; if n <> 0 then raise exception 'reads update before insert: %', n; end if;
  insert into public.topic_reads (topic_id, last_read_at) values (shared, now());
  update public.topic_reads set last_read_at = now() + interval '1 minute' where topic_id = shared;
  get diagnostics n = row_count; if n <> 1 then raise exception 'reads update: %', n; end if;
  -- cannot mark a topic it is not a member of
  begin
    insert into public.topic_reads (topic_id, last_read_at) values (priv, now());
    raise exception 'tester wrote topic_reads for private topic';
  exception when insufficient_privilege then null; when others then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;

  -- 4. Tester creates a topic → is founder and member; admin is added via p_members
  newt := public.create_topic((select id from public.projects limit 1), 'Test – téma od Testera', null, array[a]);
  select count(*) into n from public.topic_members where topic_id = newt;
  if n <> 2 then raise exception 'new topic members: %', n; end if;

  -- 5. Admin (project admin, not founder) cannot remove the founder, can leave himself
  --    (since 006 a project admin may manage topic members; plain members still cannot – phase7)
  perform pg_temp.as_email('admin@example.com');
  begin
    perform public.remove_topic_member(newt, t);
    raise exception 'founder removed';
  exception when others then
    if sqlerrm not like 'Zakladateľ z témy odísť nemôže%' and sqlerrm not like 'Členov spravuje zakladateľ%' then raise; end if;
  end;
  perform public.remove_topic_member(newt, a);
  select count(*) into n from public.topics where id = newt;    -- RLS: no longer visible
  if n <> 0 then raise exception 'admin still sees topic after leaving'; end if;

  -- 6. Founder (Tester) adds admin back → admin sees it again and the trail is written
  perform pg_temp.as_email('tester@example.com');
  perform public.add_topic_member(newt, a);
  perform pg_temp.as_email('admin@example.com');
  select count(*) into n from public.topics where id = newt;
  if n <> 1 then raise exception 'admin does not see topic after being added'; end if;
  select count(*) into n from public.messages where topic_id = newt and kind = 'system';
  if n <> 2 then raise exception 'member trail: %', n; end if;

  -- 7. Founder cannot leave
  perform pg_temp.as_email('tester@example.com');
  begin
    perform public.remove_topic_member(newt, t);
    raise exception 'founder left';
  exception when others then
    if sqlerrm not like 'Zakladateľ z témy odísť nemôže%' then raise; end if;
  end;

  -- 8. Removing a member hands back his open items: admin assigned to tester, tester removed? (founder=tester, so remove admin who owns a task)
  perform public.create_task(newt, 'Úloha pre admina', a, null);
  perform public.remove_topic_member(newt, a);
  reset role;
  select count(*) into n from public.tasks where topic_id = newt and owner_id = t and status = 'open';
  if n <> 1 then raise exception 'open item not returned to creator: %', n; end if;
end $$;
rollback;
select 'phase2 ok';
