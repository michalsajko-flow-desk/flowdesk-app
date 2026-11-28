-- Phase 3 writes (tasks, subtasks, due dates) as role authenticated.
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
  a uuid; t uuid; shared uuid; priv uuid; msg uuid; k1 uuid; k2 uuid; s1 uuid; n int; v text;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into shared from public.topics where name = 'Ukážka – spoločná téma';
  select id into priv from public.topics where name = 'Ukážka – len admin';
  set local role authenticated;

  -- 1. task from an existing message (+ úloha): the message gets attached to the task
  perform pg_temp.as_email('admin@example.com');
  msg := public.post_message(shared, null, 'Treba pripraviť harmonogram', '{}');
  k1 := public.create_task(shared, 'Pripraviť harmonogram', t, current_date + 4, null, msg);
  select count(*) into n from public.messages where id = msg and task_id = k1;
  if n <> 1 then raise exception 'source message not attached'; end if;
  select key into v from public.tasks where id = k1;
  if v !~ '^FD-\d+$' then raise exception 'key %', v; end if;
  reset role;   -- notifications of another user are hidden by RLS (correctly) → check as postgres
  select count(*) into n from public.notifications where task_id = k1 and user_id = t and type = 'assigned';
  if n <> 1 then raise exception 'assigned notification: %', n; end if;
  set local role authenticated;

  -- 2. owner must be a topic member
  begin
    perform public.create_task(priv, 'X', t, null);
    raise exception 'non-member owner accepted';
  exception when others then if sqlerrm not like 'Vlastník musí byť členom%' then raise; end if; end;

  -- 3. only the task owner (tester) creates subtasks
  begin
    perform public.create_task(shared, 'Sub od admina', a, null, k1);
    raise exception 'non-owner created a subtask';
  exception when others then if sqlerrm not like 'Podúlohu vytvára len vlastník%' then raise; end if; end;
  perform pg_temp.as_email('tester@example.com');
  s1 := public.create_task(shared, 'Podklady', a, current_date + 2, k1);
  select key into v from public.tasks where id = s1;
  if v !~ '^FD-\d+\.1$' then raise exception 'subtask key %', v; end if;
  select count(*) into n from public.tasks where id = s1 and closer_id = t;   -- closes the parent owner
  if n <> 1 then raise exception 'subtask closer'; end if;
  begin
    perform public.create_task(shared, 'Sub sub', t, null, s1);
    raise exception 'sub-subtask accepted';
  exception when others then if sqlerrm not like 'Podúloha nemôže mať%' then raise; end if; end;

  -- 4. due date: owner may change, trail + notification to owner when someone else changes it
  perform public.change_due(k1, current_date + 7);                  -- tester = owner
  perform pg_temp.as_email('admin@example.com');
  perform public.change_due(k1, null);                               -- admin = creator, clears it
  select count(*) into n from public.messages where ref_task_id = k1 and kind = 'system' and meta->>'event' = 'due_changed';
  if n <> 2 then raise exception 'due trail: %', n; end if;
  reset role;
  select count(*) into n from public.notifications where task_id = k1 and user_id = t and type = 'due_changed';
  if n <> 1 then raise exception 'due notification to owner: %', n; end if;
  set local role authenticated;

  -- 5. a member who is neither creator, owner, closer nor founder cannot change it
  k2 := public.create_task(shared, 'Adminova úloha', a, current_date);   -- creator/owner/closer/founder = admin
  perform pg_temp.as_email('tester@example.com');
  begin
    perform public.change_due(k2, current_date + 1);
    raise exception 'tester changed admin''s due date';
  exception when others then if sqlerrm not like 'Termín mení%' then raise; end if; end;
end $$;
rollback;
select 'phase3 ok';
