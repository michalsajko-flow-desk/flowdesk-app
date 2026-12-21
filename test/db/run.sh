#!/bin/bash
# Local check of schema + RLS + demo data + UI mapping/render (needs local PostgreSQL 16, run as root).
# Usage: bash test/db/run.sh
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd); TMP=$(mktemp -d); chmod 755 "$TMP"
cp test/db/*.sql supabase/*.sql "$TMP"/; chmod a+r "$TMP"/*
PSQL="su postgres -c"
pg_ctlcluster 16 main start 2>/dev/null || true
$PSQL "psql -q -c 'drop database if exists fd_test' -c 'create database fd_test'" >/dev/null
for f in supabase_shim 001_schema seed_local 003_demo_data 006_beta 006_beta 007_prilohy 007_prilohy 003_demo_data; do
  $PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/$f.sql" >/dev/null 2>"$TMP/err" || { cat "$TMP/err"; exit 1; }
done
echo "✓ schéma, seed, ukážkové dáta a migrácie 006 + 007 na existujúcich dátach (2× – skripty sú opakovateľné)"
# uninvited e-mail must fail
if $PSQL "psql -q -d fd_test -c \"insert into auth.users (email) values ('cudzi@example.com')\"" 2>/dev/null; then echo "✗ nepozvaný e-mail prešiel"; exit 1; fi
echo "✓ nepozvaný e-mail sa nezaregistruje"
dump() { # $1 email → JSON of what the app loads under RLS
  local uid; uid=$($PSQL "psql -At -d fd_test -c \"select id from public.profiles where email='$1'\"")
  $PSQL "psql -At -d fd_test" <<SQL | awk '/^\{"me"/{f=1} /^ROLLBACK/{f=0} f'
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"$uid","role":"authenticated"}', true) \g /dev/null
select json_build_object('me', '$uid',
 'profiles', (select coalesce(json_agg(x),'[]') from (select id,email,display_name,color from public.profiles) x),
 'projects', (select coalesce(json_agg(x),'[]') from (select id,name,key_prefix from public.projects order by created_at) x),
 'projectMembers', (select coalesce(json_agg(x),'[]') from (select project_id,user_id,role from public.project_members) x),
 'invites', (select coalesce(json_agg(x),'[]') from (select email,project_id,display_name,color,role,created_at from public.project_invites) x),
 'components', (select coalesce(json_agg(x),'[]') from (select id,project_id,name,sort from public.components order by sort) x),
 'topics', (select coalesce(json_agg(x),'[]') from (select id,project_id,component_id,name,founder_id,created_at,archived_at from public.topics order by created_at) x),
 'members', (select coalesce(json_agg(x),'[]') from (select topic_id,user_id,added_at from public.topic_members) x),
 'tasks', (select coalesce(json_agg(x),'[]') from (select * from public.tasks) x),
 'messages', (select coalesce(json_agg(x),'[]') from (select id,topic_id,task_id,ref_task_id,author_id,kind,body,meta,created_at,edited_at,deleted_at from public.messages order by created_at) x),
 'notifications', (select coalesce(json_agg(x),'[]') from (select * from public.notifications order by created_at desc) x));
rollback;
SQL
}
for t in topics messages project_invites; do
  if $PSQL "psql -q -d fd_test -c 'set role anon; select 1 from public.$t limit 1'" >/dev/null 2>&1; then echo "✗ anon číta $t"; exit 1; fi
done
if $PSQL "psql -q -d fd_test -c \"set role authenticated; insert into public.messages (topic_id, body) select id, 'x' from public.topics limit 1\"" >/dev/null 2>&1; then echo "✗ priamy zápis do messages prešiel"; exit 1; fi
echo "✓ anon nevidí nič, priamy zápis do tabuliek je zakázaný"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/phase2.sql" 2>"$TMP/err" | grep -q 'phase2 ok' || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 2: správa s @zmienkou → notifikácia, cudzia téma zakázaná, topic_reads, nová téma, členovia (pridať/odobrať/odísť, vrátenie položiek)"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/phase3.sql" 2>"$TMP/err" | grep -q 'phase3 ok' || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 3: úloha zo správy, kľúče FD-n / FD-n.1, vlastník musí byť člen, podúlohy len vlastník, termín (kto smie, stopa, notifikácia)"
node test/parse.test.mjs >/dev/null && echo "✓ rozbor riadku „+ názov @meno termín“"
node test/timeline.test.mjs >/dev/null && echo "✓ prehľadný chat: zlúčenie udalostí, zbalenie uzavretých úloh, drobné zmeny, „Len správy“"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/phase4.sql" 2>"$TMP/err" | grep -q 'phase4 ok' || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 4: hotovo → kontrola → vrátenie s dôvodom → uzavretie s 👏, OPEN_SUBTASKS, vlastná úloha bez 👏, zakladateľ zastúpi, notifikácie (aj tichá 👏, nikto o vlastnej akcii)"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/phase7.sql" 2>"$TMP/err" | grep -q 'phase7 ok' || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 7 (006): pozvánky a registrácia, nový projekt, roly, komponenty, úprava/archív/zmazanie témy, odobratie z projektu, premenovanie/odovzdanie/zrušenie/znovuotvorenie/stiahnutie úlohy, úprava a zmazanie správy, profil"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/phase8.sql" 2>"$TMP/err" | grep -q 'phase8 ok' || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 8 (007): prílohy – nahrávanie len členom aktívnej témy, post_files (úloha povinná, veľkosť a typ z úložiska, cudzí súbor nejde), notifikácia „📎“, čítanie len pripojených súborov, zmazanie správy zmaže prílohy"
dump admin@example.com > "$TMP/admin.json"; dump tester@example.com > "$TMP/tester.json"
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/004_metrics.sql" >/dev/null 2>"$TMP/err" || { cat "$TMP/err"; exit 1; }
$PSQL "psql -q -v ON_ERROR_STOP=1 -d fd_test -f $TMP/005_pozvanie.sql" >/dev/null 2>"$TMP/err" || { cat "$TMP/err"; exit 1; }
echo "✓ fáza 6: merania (004) a pozvánky (005) bežia bez chyby"
node test/map.test.mjs "$TMP/admin.json" "$TMP/tester.json" | tail -1 | sed 's/^OK$/✓ mapovanie dát (map.test)/'
npx esbuild test/render.test.jsx --bundle --platform=node --format=cjs --jsx=automatic --loader:.js=jsx \
  --define:import.meta.env.VITE_SUPABASE_URL='"http://x"' --define:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY='"k"' \
  --outfile="$TMP/render.cjs" --log-level=error
node "$TMP/render.cjs" "$TMP/admin.json" "$TMP/tester.json"
