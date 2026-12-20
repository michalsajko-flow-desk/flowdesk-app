-- =====================================================================
-- Chatdone – meranie pilotu (hypotéza: inline diskusia + akceptácia
-- znižujú počet stratených a nedotiahnutých úloh)
--
-- Supabase SQL Editor ukazuje výsledok len poslednej query. Preto:
-- označ myšou JEDEN blok (od „-- [n]“ po bodkočiarku) a daj Run (spustí len označené).
-- Obdobie nastavíš v bloku `params` (predvolene posledných 14 dní).
-- Ukážkové témy („Ukážka…“, „Test…“) sa nerátajú.
-- =====================================================================

-- [1] SÚHRN – jedna tabuľka s hlavnými číslami
with params as (select now() - interval '14 days' as od, now() as do_),
t as (
  select k.* from public.tasks k
  join public.topics tp on tp.id = k.topic_id
  where tp.name not like 'Ukážka%' and tp.name not like 'Test%'
    and k.created_at between (select od from params) and (select do_ from params)
),
ev as (   -- udalosti stavov zo systémovej stopy
  select m.ref_task_id as task_id, m.meta->>'event' as event, m.created_at
  from public.messages m join t on t.id = m.ref_task_id
  where m.kind = 'system' and m.meta->>'event' in ('review', 'closed', 'returned')
),
review_time as (  -- od „na kontrolu“ po rozhodnutie (uzavretie / vrátenie)
  select extract(epoch from (nxt - created_at)) / 3600.0 as hodiny
  from (select task_id, event, created_at,
               lead(created_at) over (partition by task_id order by created_at) as nxt
        from ev) x
  where event = 'review' and nxt is not null
),
last_activity as (
  select t.id, greatest(t.updated_at, coalesce(max(m.created_at), t.updated_at)) as posledna
  from t left join public.messages m on m.task_id = t.id or m.ref_task_id = t.id
  group by t.id, t.updated_at
)
select 'Úlohy a podúlohy spolu' as ukazovatel, count(*)::text as hodnota from t
union all select 'z toho podúlohy', count(*) filter (where parent_id is not null)::text from t
union all select 'Uzavreté', count(*) filter (where status = 'closed')::text from t
union all select 'Zrušené (už netreba)', count(*) filter (where status::text = 'cancelled')::text from t
union all select 'Podiel uzavretých (bez zrušených)', coalesce(round(100.0 * count(*) filter (where status = 'closed') / nullif(count(*) filter (where status::text <> 'cancelled'), 0))::text || ' %', '–') from t
union all select 'Na kontrole teraz', count(*) filter (where status = 'review')::text from t
union all select 'Otvorené teraz', count(*) filter (where status = 'open')::text from t
union all select 'Vrátenia (počet udalostí ↩)', (select count(*) from ev where event = 'returned')::text
union all select 'Úlohy vrátené aspoň raz', (select count(distinct task_id) from ev where event = 'returned')::text
union all select 'Priemerný čas na kontrole (hod.)', coalesce((select round(avg(hodiny)::numeric, 1)::text from review_time), '–')
union all select 'Medián času na kontrole (hod.)', coalesce((select round((percentile_cont(0.5) within group (order by hodiny))::numeric, 1)::text from review_time), '–')
union all select 'Po termíne teraz (neuzavreté)', count(*) filter (where status::text in ('open', 'review') and due_date < current_date)::text from t
union all select 'Uzavreté po termíne', count(*) filter (where status = 'closed' and closed_at::date > due_date)::text from t
union all select 'Bez termínu', count(*) filter (where due_date is null)::text from t
union all select 'Bez aktivity 5+ dní (neuzavreté) = „stratené“', (select count(*) from last_activity la join t on t.id = la.id where t.status::text in ('open', 'review') and la.posledna < now() - interval '5 days')::text
union all select 'Uzavreté s 👏', count(*) filter (where applause)::text from t
union all select 'Úlohy vytvorené zo správy (+ úloha)', (select count(distinct m.task_id) from public.messages m join t on t.id = m.task_id where m.kind = 'msg' and m.created_at < t.created_at)::text
union all select 'Správy v tímových témach', (select count(*) from public.messages m join public.topics tp on tp.id = m.topic_id
  where m.kind = 'msg' and tp.name not like 'Ukážka%' and tp.name not like 'Test%'
    and m.created_at between (select od from params) and (select do_ from params))::text;

-- [2] PO TÉMACH
select tp.name as tema,
       count(k.*) as ulohy,
       count(k.*) filter (where k.status = 'closed') as uzavrete,
       count(k.*) filter (where k.status = 'review') as na_kontrole,
       count(k.*) filter (where k.status = 'open') as otvorene,
       count(k.*) filter (where k.status::text in ('open', 'review') and k.due_date < current_date) as po_termine,
       (select count(*) from public.messages m where m.topic_id = tp.id and m.kind = 'msg') as spravy
from public.topics tp left join public.tasks k on k.topic_id = tp.id
where tp.name not like 'Ukážka%' and tp.name not like 'Test%'
group by tp.id, tp.name order by ulohy desc;

-- [3] ZOZNAM „VISIACICH“ ÚLOH – neuzavreté bez aktivity 5+ dní alebo po termíne
select k.key, k.title, tp.name as tema, k.status,
       o.display_name as vlastnik, c.display_name as uzatvara, k.due_date as termin,
       greatest(k.updated_at, coalesce(max(m.created_at), k.updated_at))::date as posledna_aktivita
from public.tasks k
join public.topics tp on tp.id = k.topic_id
join public.profiles o on o.id = k.owner_id
join public.profiles c on c.id = k.closer_id
left join public.messages m on m.task_id = k.id or m.ref_task_id = k.id
where k.status::text in ('open', 'review') and tp.name not like 'Ukážka%' and tp.name not like 'Test%'
group by k.id, tp.name, o.display_name, c.display_name
having greatest(k.updated_at, coalesce(max(m.created_at), k.updated_at)) < now() - interval '5 days'
    or k.due_date < current_date
order by posledna_aktivita;

-- [4] AKTIVITA PO DŇOCH (koľko ľudí reálne používa aplikáciu)
select m.created_at::date as den,
       count(distinct m.author_id) filter (where m.kind = 'msg') as aktivni_ludia,
       count(*) filter (where m.kind = 'msg') as spravy,
       count(*) filter (where m.kind = 'task_created') as nove_ulohy,
       count(*) filter (where m.kind = 'system' and m.meta->>'event' = 'closed') as uzavretia
from public.messages m join public.topics tp on tp.id = m.topic_id
where tp.name not like 'Ukážka%' and tp.name not like 'Test%'
group by 1 order by 1 desc;
