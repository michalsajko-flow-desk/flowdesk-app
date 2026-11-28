-- =====================================================================
-- FlowDesk MVP – ukážkové dáta na test fázy 1 (čítanie, RLS)
-- Spusti AŽ KEĎ SA OBAJA POUŽÍVATELIA ASPOŇ RAZ PRIHLÁSILI (vznikne im profil).
-- Celý súbor naraz v SQL Editore. Dá sa spustiť znova – staré ukážky najprv zmaže.
--
-- Vytvorí 2 témy:
--   „Ukážka – spoločná téma“  → admin + všetci ostatní členovia projektu
--   „Ukážka – len admin“      → len admin (druhý človek ju NESMIE vidieť)
-- Všetko ide cez tie isté RPC funkcie ako aplikácia (pravidlá, stopy, notifikácie).
-- Pozn.: témy sa zatiaľ nedajú mazať z aplikácie; tento skript maže len svoje ukážky.
-- =====================================================================

-- pomocník: „prihlásiť sa“ ako daný používateľ (auth.uid() číta request.jwt.claims)
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
-- pomocník: všetko, čo vzniklo v tejto transakcii (created_at = now()), posunie na daný čas,
-- aby správy mali poradie a realistické časy (inak by mali všetky rovnaký čas)
create or replace function pg_temp.tick(p_at timestamptz) returns void language sql as $$
  update public.messages      set created_at = p_at where created_at = now();
  update public.notifications set created_at = p_at where created_at = now();
$$;

do $$
declare
  v_project uuid; v_comp1 uuid; v_comp2 uuid;
  v_admin uuid; v_other uuid; v_others uuid[];
  v_shared uuid; v_private uuid;
  t1 uuid; t2 uuid; t3 uuid; t4 uuid; s1 uuid; m uuid;
  v_t timestamptz := date_trunc('day', now()) - interval '1 day' + interval '9 hours';
  step interval := interval '7 minutes';
begin
  select id into v_project from public.projects order by created_at limit 1;
  select id into v_comp1 from public.components where project_id = v_project order by sort limit 1;
  select id into v_comp2 from public.components where project_id = v_project order by sort offset 1 limit 1;
  select user_id into v_admin from public.project_members where project_id = v_project and role = 'admin' limit 1;
  select array_agg(user_id) into v_others from public.project_members where project_id = v_project and user_id <> v_admin;
  v_other := v_others[1];

  if v_admin is null then raise exception 'Chýba admin s profilom – najprv sa prihlás do aplikácie.'; end if;
  if v_other is null then raise exception 'Chýba druhý človek s profilom – nech sa najprv aspoň raz prihlási.'; end if;

  -- zmazať predchádzajúce ukážky (kaskáda zmaže úlohy, správy, notifikácie)
  delete from public.topics where name in ('Ukážka – spoločná téma', 'Ukážka – len admin');

  -- ---------- spoločná téma ----------
  perform pg_temp.as_user(v_admin);
  v_shared := public.create_topic(v_project, 'Ukážka – spoločná téma', v_comp1, v_others);
  perform public.post_message(v_shared, null, 'Ahoj, toto je ukážková téma na test prihlásenia a čítania.');
  perform pg_temp.tick(v_t); v_t := v_t + step;

  t1 := public.create_task(v_shared, 'Pripraviť ponuku', v_other, (current_date + 3));
  perform public.post_message(v_shared, t1, 'Prosím priprav ponuku, termín je v karte úlohy.', array[v_other]);
  perform pg_temp.tick(v_t); v_t := v_t + step;

  t2 := public.create_task(v_shared, 'Overiť API dokumentáciu', v_other, current_date);
  t3 := public.create_task(v_shared, 'Export za október', v_other, (current_date + 1));
  perform pg_temp.tick(v_t); v_t := v_t + interval '2 minutes';

  perform pg_temp.as_user(v_other);
  perform public.post_message(v_shared, t1, 'Jasné, pustím sa do toho. Cenník dám ako podúlohu.');
  perform pg_temp.tick(v_t); v_t := v_t + step;
  s1 := public.create_task(v_shared, 'Cenník', v_admin, (current_date + 2), t1);
  perform pg_temp.tick(v_t); v_t := v_t + step;

  perform public.mark_done(t2, 'Dokumentácia sedí.');            -- → na kontrolu adminovi
  perform pg_temp.tick(v_t); v_t := v_t + step;
  perform public.mark_done(t3);                                   -- → na kontrolu, admin vráti
  perform pg_temp.tick(v_t); v_t := v_t + interval '1 hour';

  perform pg_temp.as_user(v_admin);
  perform public.close_task(t2, 'Výborne, vďaka!');               -- uzavretá s 👏
  perform pg_temp.tick(v_t); v_t := v_t + step;
  perform public.return_task(t3, v_other, 'Chýba DPH v exporte');
  perform pg_temp.tick(v_t); v_t := v_t + step;
  perform public.post_message(v_shared, null, 'Migrácia stojí aj na úlohách v lište hore. Pozri si „Moje úlohy“.');
  perform pg_temp.tick(now() - interval '20 minutes');           -- posledná správa dnes

  -- ---------- súkromná téma (len admin) ----------
  v_private := public.create_topic(v_project, 'Ukážka – len admin', v_comp2, '{}');
  perform public.post_message(v_private, null, 'Túto tému vidí len admin. Druhý človek ju nesmie vidieť.');
  t4 := public.create_task(v_private, 'Tajná úloha', v_admin, null);
  perform pg_temp.tick(now() - interval '10 minutes');
end $$;

select set_config('request.jwt.claims', '', false);

-- Kontrola: 2 témy, úlohy a počty správ
select t.name, (select count(*) from public.topic_members m where m.topic_id = t.id) členovia,
       (select count(*) from public.tasks k where k.topic_id = t.id) úlohy,
       (select count(*) from public.messages s where s.topic_id = t.id) správy
from public.topics t where t.name like 'Ukážka%' order by t.name;
