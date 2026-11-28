-- Phase 4: states, acceptance, applause, return – as role authenticated.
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
  a uuid; t uuid; shared uuid; k uuid; k1 uuid; s1 uuid; own uuid; n int; st text; r record;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into shared from public.topics where name = 'Ukážka – spoločná téma';
  set local role authenticated;

  -- A (admin) assigns to B (tester)
  perform pg_temp.as_email('admin@example.com');
  k := public.create_task(shared, 'Akceptačný test', t, current_date + 1);
  k1 := k;

  -- only the owner marks done
  begin perform public.mark_done(k); raise exception 'non-owner marked done';
  exception when others then if sqlerrm not like 'Hotovo označuje len vlastník%' then raise; end if; end;

  -- B: done → review, A gets 'review' notification
  perform pg_temp.as_email('tester@example.com');
  st := public.mark_done(k, 'hotové');
  if st <> 'review' then raise exception 'mark_done → %', st; end if;
  -- B cannot close or return its own task
  begin perform public.close_task(k); raise exception 'owner closed';
  exception when others then if sqlerrm not like 'Uzatvára ten, kto zadal%' then raise; end if; end;
  begin perform public.return_task(k, t, 'x'); raise exception 'owner returned';
  exception when others then if sqlerrm not like 'Vracia ten, kto zadal%' then raise; end if; end;

  -- A: return needs a reason; then return to B with reason
  perform pg_temp.as_email('admin@example.com');
  begin perform public.return_task(k, t, '  '); raise exception 'empty reason accepted';
  exception when others then if sqlerrm not like 'Dôvod vrátenia je povinný%' then raise; end if; end;
  perform public.return_task(k, t, 'Doplň prílohu');
  select status::text into st from public.tasks where id = k;
  if st <> 'open' then raise exception 'after return: %', st; end if;

  -- B done again, subtask still open → close warns OPEN_SUBTASKS, then bulk close
  perform pg_temp.as_email('tester@example.com');
  s1 := public.create_task(shared, 'Sub', a, null, k);
  perform public.mark_done(k);
  perform pg_temp.as_email('admin@example.com');
  begin perform public.close_task(k, 'vďaka'); raise exception 'closed with open subtasks';
  exception when others then if sqlerrm not like 'OPEN_SUBTASKS:1%' then raise; end if; end;
  perform public.close_task(k, 'vďaka, super', true);
  select count(*) into n from public.tasks where id in (k, s1) and status = 'closed';
  if n <> 2 then raise exception 'bulk close: %', n; end if;
  select count(*) into n from public.tasks where id = k and applause and close_note = 'vďaka, super';
  if n <> 1 then raise exception 'applause/note missing'; end if;
  select count(*) into n from public.tasks where id = s1 and applause;      -- bulk-closed subtask: no 👏
  if n <> 0 then raise exception 'subtask got applause in bulk close'; end if;

  -- self-assigned task: done closes directly, without applause
  own := public.create_task(shared, 'Vlastná', a, null);
  st := public.mark_done(own);
  if st <> 'closed' then raise exception 'self close → %', st; end if;
  select count(*) into n from public.tasks where id = own and not applause;
  if n <> 1 then raise exception 'self close got applause'; end if;

  -- founder as stand-in: tester assigns task to admin (closer = tester); admin (founder) may close it
  perform pg_temp.as_email('tester@example.com');
  k := public.create_task(shared, 'Pre zakladateľa', a, null);
  perform pg_temp.as_email('admin@example.com');
  perform public.mark_done(k);
  perform public.close_task(k);   -- admin is both owner and founder → allowed as founder

  reset role;
  -- notifications: tester got 'returned' + silent 'closed' 👏; admin got 'review'; nobody notified about own action
  select count(*) into n from public.notifications where user_id = t and task_id = k1 and type = 'returned' and body = 'Doplň prílohu';
  if n <> 1 then raise exception 'returned notif: %', n; end if;
  select count(*) into n from public.notifications where user_id = t and task_id = k1 and type = 'closed' and silent;
  if n <> 1 then raise exception 'silent applause notif: %', n; end if;
  select count(*) into n from public.notifications where type = 'review' and user_id = a and actor_id = t;
  if n < 2 then raise exception 'review notif to closer: %', n; end if;
  select count(*) into n from public.notifications where user_id = actor_id;
  if n <> 0 then raise exception 'self notifications: %', n; end if;
  -- trail: review, returned, closed events exist
  select count(*) into n from public.messages where kind = 'system' and meta->>'event' in ('review', 'returned', 'closed');
  if n < 5 then raise exception 'trail: %', n; end if;
end $$;
rollback;
select 'phase4 ok';
