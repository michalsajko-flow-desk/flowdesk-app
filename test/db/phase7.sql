-- Phase 7 (migration 006): projects, invites, roles, components, topics, task transitions, messages, profile.
create or replace function pg_temp.as_email(p_email text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from public.profiles where email = p_email;
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  return v;
end $$;
grant execute on function pg_temp.as_email(text) to authenticated;

-- expect an error whose message starts with p_like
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

-- 1. invites: admin invites a new e-mail; member cannot
begin;
do $$
declare a uuid; t uuid; p uuid; r text; n int;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into p from public.projects where key_prefix = 'FD';
  set local role authenticated;

  perform pg_temp.as_email('tester@example.com');
  perform pg_temp.fails(format('select public.invite_member(%L, %L, %L)', p, 'nova@example.com', 'Nova'), 'Pozývať môže admin');
  perform pg_temp.fails(format('select public.create_component(%L, %L)', p, 'X'), 'Komponenty spravuje admin');
  select count(*) into n from public.project_invites;           -- member sees no invites
  if n <> 0 then raise exception 'member sees invites'; end if;

  perform pg_temp.as_email('admin@example.com');
  perform pg_temp.fails(format('select public.invite_member(%L, %L, %L)', p, 'zle', 'Nova'), 'Neplatný e-mail');
  perform pg_temp.fails(format('select public.invite_member(%L, %L, %L)', p, 'nova@example.com', 'Nová Žena'), 'Meno musí byť jedno slovo');
  perform pg_temp.fails(format('select public.invite_member(%L, %L, %L)', p, 'nova@example.com', 'tester'), 'V projekte už je niekto s menom');
  perform pg_temp.fails(format('select public.invite_member(%L, %L, %L)', p, 'tester@example.com', 'X'), 'Tester už je členom');
  r := public.invite_member(p, 'Nova@Example.com', 'Ľubica');
  if r <> 'invited' then raise exception 'invite → %', r; end if;
  select count(*) into n from public.project_invites where email = 'nova@example.com';
  if n <> 1 then raise exception 'admin does not see invite'; end if;
end $$;
commit;

-- signup of the invited e-mail → profile + membership; revoke works
insert into auth.users (email) values ('nova@example.com');
do $$ begin
  if not exists (select 1 from public.profiles p join public.project_members m on m.user_id = p.id
                  where p.email = 'nova@example.com' and p.display_name = 'Ľubica' and m.role = 'member') then
    raise exception 'invited signup failed';
  end if;
  if exists (select 1 from public.project_invites where email = 'nova@example.com') then raise exception 'invite not consumed'; end if;
end $$;

-- 2. new project, adding an existing account, roles, components
begin;
do $$
declare a uuid; t uuid; l uuid; p uuid; q uuid; c1 uuid; c2 uuid; c3 uuid; tp uuid; r text; n int; s text;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  l := pg_temp.as_email('nova@example.com');
  select id into p from public.projects where key_prefix = 'FD';
  set local role authenticated;

  perform pg_temp.as_email('tester@example.com');
  perform pg_temp.fails('select public.create_project(''Portál'', ''FD'')', 'Skratka FD sa už používa');
  perform pg_temp.fails('select public.create_project(''Portál'', ''P1'')', 'Skratka má 1–6');
  q := public.create_project('Portál', 'pt');
  if not public.is_project_admin(q) then raise exception 'creator not admin'; end if;
  r := public.invite_member(q, 'admin@example.com', null);
  if r <> 'added' then raise exception 'existing account → %', r; end if;
  perform pg_temp.fails(format('select public.set_member_role(%L, %L, ''member'')', q, t), 'Projekt musí mať aspoň jedného admina');
  perform pg_temp.fails(format('select public.remove_project_member(%L, %L)', q, t), 'Si jediný admin');
  perform public.set_member_role(q, a, 'admin');
  perform public.set_member_role(q, t, 'member');

  -- components (admin of FD)
  perform pg_temp.as_email('admin@example.com');
  c1 := public.create_component(p, 'Alfa');
  c2 := public.create_component(p, 'Beta');
  perform public.move_component(c2, -1);
  select string_agg(name, ',' order by sort) into s from public.components where project_id = p and name in ('Alfa', 'Beta');
  if s <> 'Beta,Alfa' then raise exception 'reorder: %', s; end if;
  perform public.rename_component(c1, 'Gama');
  tp := public.create_topic(p, 'Komp test', c1, array[t]);
  perform public.delete_component(c1, c2);
  select component_id::text into s from public.topics where id = tp;
  if s <> c2::text then raise exception 'topic not moved on delete'; end if;
  perform public.delete_component(c2, null);
  select count(*) into n from public.topics where id = tp and component_id is null;
  if n <> 1 then raise exception 'topic lost on delete'; end if;
  perform pg_temp.fails(format('insert into public.components (project_id, name) values (%L, ''x'')', p), 'permission denied');
end $$;
commit;

-- 3. topics: rename/move, archive blocks writes, delete with confirmation; project member removal
begin;
do $$
declare a uuid; t uuid; l uuid; p uuid; tp uuid; k uuid; n int; s text;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  l := pg_temp.as_email('nova@example.com');
  select id into p from public.projects where key_prefix = 'FD';
  set local role authenticated;

  -- tester founds a topic with Ľubica; admin (project admin) is not founder
  perform pg_temp.as_email('tester@example.com');
  tp := public.create_topic(p, 'Tester téma', null, array[l, a]);
  perform pg_temp.as_email('nova@example.com');
  perform pg_temp.fails(format('select public.update_topic(%L, ''X'', null)', tp), 'Tému upravuje zakladateľ');
  perform pg_temp.as_email('admin@example.com');
  perform public.update_topic(tp, 'Premenovaná', null);
  select count(*) into n from public.messages where topic_id = tp and meta->>'event' = 'topic_renamed';
  if n <> 1 then raise exception 'rename trail'; end if;

  perform pg_temp.as_email('tester@example.com');
  k := public.create_task(tp, 'Úloha pre Ľubicu', l);
  perform public.archive_topic(tp, true);
  perform pg_temp.fails(format('select public.post_message(%L, null, ''ahoj'')', tp), 'Téma je archivovaná');
  perform pg_temp.fails(format('select public.create_task(%L, ''x'', %L)', tp, t), 'Téma je archivovaná');
  perform public.archive_topic(tp, false);
  perform public.post_message(tp, null, 'späť');

  -- admin removes tester from the project → admin inherits the topic, tester's items go back
  perform pg_temp.as_email('admin@example.com');
  perform public.remove_project_member(p, t);
  select founder_id::text into s from public.topics where id = tp;
  if s <> a::text then raise exception 'founder not inherited'; end if;
  select closer_id::text into s from public.tasks where id = k;
  if s <> a::text then raise exception 'closer not inherited'; end if;
  if exists (select 1 from public.topic_members tm join public.topics x on x.id = tm.topic_id
              where x.project_id = p and tm.user_id = t) then raise exception 'tester still in topics'; end if;

  perform pg_temp.fails(format('select public.delete_topic(%L, ''zlý názov'')', tp), 'Na potvrdenie prepíš');
  perform public.delete_topic(tp, 'Premenovaná');
  select count(*) into n from public.tasks where id = k;
  if n <> 0 then raise exception 'topic delete did not cascade'; end if;
end $$;
rollback;   -- keep tester in the project for the next blocks

-- 4. task transitions: rename, hand over, reassign, cancel, reopen, withdraw
begin;
do $$
declare a uuid; t uuid; l uuid; p uuid; tp uuid; k uuid; s1 uuid; s2 uuid; n int; st text; x record;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  l := pg_temp.as_email('nova@example.com');
  select id into p from public.projects where key_prefix = 'FD';
  set local role authenticated;

  perform pg_temp.as_email('admin@example.com');
  tp := public.create_topic(p, 'Prechody', null, array[t, l]);
  k := public.create_task(tp, 'Hlavná', t);

  -- rename: Ľubica (only a member) cannot, owner can
  perform pg_temp.as_email('nova@example.com');
  perform pg_temp.fails(format('select public.rename_task(%L, ''x'')', k), 'Názov mení');
  perform pg_temp.as_email('tester@example.com');
  perform public.rename_task(k, 'Hlavná úloha');

  -- owner (tester) hands over to Ľubica; subtasks follow when asked; assigner (admin) notified
  s1 := public.create_task(tp, 'Moja sub', t, null, k);
  s2 := public.create_task(tp, 'Adminova sub', a, null, k);
  perform public.mark_done(k);
  perform public.reassign_task(k, l, 'preberáš', true);
  select * into x from public.tasks where id = k;
  if x.owner_id <> l or x.status::text <> 'open' or x.closer_id <> a then raise exception 'hand over: %', row_to_json(x); end if;
  select owner_id::text into st from public.tasks where id = s1;
  if st <> l::text then raise exception 'my subtask not moved'; end if;
  select count(*) into n from public.tasks where parent_id = k and closer_id = l;
  if n <> 2 then raise exception 'sub closer not updated'; end if;
  perform pg_temp.as_email('admin@example.com');
  select count(*) into n from public.notifications where user_id = a and type = 'reassigned' and not silent;
  if n <> 1 then raise exception 'assigner not told: %', n; end if;

  -- withdraw: only the owner, only from review
  perform pg_temp.as_email('nova@example.com');
  perform pg_temp.fails(format('select public.withdraw_review(%L)', k), 'Úloha nie je na kontrole');
  perform public.mark_done(s1);  -- Ľubica owns s1 and also closes it (parent owner) → closed
  select status::text into st from public.tasks where id = s1;
  if st <> 'closed' then raise exception 's1: %', st; end if;

  -- cancel: owner cannot; assigner with open subtask → OPEN_SUBTASKS, then cascade
  perform pg_temp.fails(format('select public.cancel_task(%L, ''x'')', k), 'Zrušiť môže ten, kto zadal');
  perform pg_temp.as_email('admin@example.com');
  perform pg_temp.fails(format('select public.cancel_task(%L, ''  '')', k), 'Dôvod zrušenia je povinný');
  perform pg_temp.fails(format('select public.cancel_task(%L, ''netreba'')', k), 'OPEN_SUBTASKS:1');
  perform public.cancel_task(k, 'netreba', true);
  select count(*) into n from public.tasks where id in (k, s2) and status = 'cancelled';
  if n <> 2 then raise exception 'cancel cascade: %', n; end if;
  select status::text into st from public.tasks where id = s1;
  if st <> 'closed' then raise exception 'closed sub touched by cancel'; end if;
  perform pg_temp.fails(format('select public.close_task(%L)', k), 'Úloha je zrušená');
  perform pg_temp.fails(format('select public.change_due(%L, current_date)', k), 'Úloha je uzavretá alebo zrušená');
  perform pg_temp.fails(format('select public.reassign_task(%L, %L)', k, t), 'Úloha je uzavretá alebo zrušená');
  perform pg_temp.fails(format('select public.create_task(%L, ''x'', %L, null, %L)', tp, a, k), 'Úloha je uzavretá alebo zrušená');

  -- reopen a subtask of a cancelled parent → parent reopens too
  perform pg_temp.as_email('nova@example.com');   -- closer of s2 is Ľubica (parent owner)
  perform public.reopen_task(s2, 'ešte treba');
  select count(*) into n from public.tasks where id in (k, s2) and status = 'open';
  if n <> 2 then raise exception 'reopen with parent: %', n; end if;
  select return_reason into st from public.tasks where id = s2;
  if st <> 'ešte treba' then raise exception 'reopen reason'; end if;

  -- reassign by assigner: old owner gets a silent notification
  perform pg_temp.as_email('admin@example.com');
  perform public.reassign_task(k, t, null);
  perform pg_temp.as_email('nova@example.com');
  select count(*) into n from public.notifications where user_id = l and type = 'reassigned' and silent;
  if n <> 1 then raise exception 'old owner silent info: %', n; end if;

  -- withdraw by the owner
  perform pg_temp.as_email('tester@example.com');
  perform public.mark_done(k, null);
  perform pg_temp.fails(format('select public.close_task(%L)', k), 'Uzatvára ten, kto zadal');
end $$;
commit;

begin;
do $$
declare t uuid; k uuid; st text;
begin
  t := pg_temp.as_email('tester@example.com');
  select id into k from public.tasks where title = 'Hlavná úloha';
  set local role authenticated;
  perform pg_temp.as_email('tester@example.com');
  perform public.withdraw_review(k);
  select status::text into st from public.tasks where id = k;
  if st <> 'open' then raise exception 'withdraw: %', st; end if;
end $$;
commit;

-- 5. messages and profile
begin;
do $$
declare a uuid; t uuid; tp uuid; m uuid; n int; b text;
begin
  a := pg_temp.as_email('admin@example.com');
  t := pg_temp.as_email('tester@example.com');
  select id into tp from public.topics where name = 'Prechody';
  set local role authenticated;

  perform pg_temp.as_email('admin@example.com');
  m := public.post_message(tp, null, 'Ahoj @Tester', array[t]);
  perform pg_temp.as_email('tester@example.com');
  perform pg_temp.fails(format('select public.edit_message(%L, ''x'')', m), 'Upraviť môžeš len vlastnú');
  perform pg_temp.fails(format('select public.delete_message(%L)', m), 'Zmazať môžeš len vlastnú');
  perform pg_temp.as_email('admin@example.com');
  perform public.edit_message(m, 'Ahoj @Tester, opravené');
  select body into b from public.messages where id = m and edited_at is not null;
  if b <> 'Ahoj @Tester, opravené' then raise exception 'edit'; end if;
  perform public.delete_message(m);
  select count(*) into n from public.notifications where message_id = m;
  if n <> 0 then raise exception 'notification of deleted message kept'; end if;
  select count(*) into n from public.messages where id = m and body = '' and deleted_at is not null;
  if n <> 1 then raise exception 'delete'; end if;

  -- profile: unique one-word name, valid color
  perform pg_temp.fails('select public.update_profile(''tester'', ''#112233'')', 'Meno tester už v tíme');
  perform pg_temp.fails('select public.update_profile(''Mi chal'', ''#112233'')', 'Meno musí byť jedno slovo');
  perform pg_temp.fails('select public.update_profile(''Michal'', ''red'')', 'Neplatná farba');
  perform public.update_profile('Michal', '#112233');
  perform pg_temp.fails(format('update public.profiles set display_name = ''X'' where id = %L', a), 'permission denied');
end $$;
commit;

select 'phase7 ok';
