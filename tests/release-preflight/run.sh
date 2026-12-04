#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
workdir="$(mktemp -d)"
cd "$workdir"
network=lt-release-rehearsal
cleanup() {
  supabase stop --no-backup >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  cd /
  rm -rf -- "$workdir"
}
trap cleanup EXIT
supabase init >/dev/null
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
supabase start --network-id "$network" -x studio,imgproxy,logflare,vector,edge-runtime,realtime,mailpit >/dev/null
supabase status -o env > "$workdir/local.env"
set -a
source "$workdir/local.env"
set +a
[[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
[[ "$DB_URL" == *@127.0.0.1:54322/postgres || "$DB_URL" == *@localhost:54322/postgres ]]
export LT_RELEASE_STATE="$workdir/synthetic.json"
admin_id="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
db() { psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 "$@"; }
db -f "$root/tests/supabase/fixture.sql" >/dev/null
db -f "$root/tests/release-preflight/baseline.sql"
node "$root/tests/release-preflight/storage.mjs" before
object_fingerprint() {
  db -qAt -c "select md5(jsonb_agg(jsonb_build_array(bucket_id,name,owner_id,owner,metadata) order by bucket_id,name)::text) from storage.objects where bucket_id in ('tortoise-growth-photos','tortoise-post-images')"
}
original_objects="$(object_fingerprint)"
[[ "$original_objects" =~ ^[a-f0-9]{32}$ ]]
# Supabase start may bootstrap an empty history catalog. Match the observed
# absence of the history table before the first local migration application.
if [[ "$(db -qAt -c "select to_regclass('supabase_migrations.schema_migrations') is not null")" == t ]]; then
  [[ "$(db -qAt -c 'select count(*) from supabase_migrations.schema_migrations')" == 0 ]]
  db -c 'drop table supabase_migrations.schema_migrations' >/dev/null
fi
mkdir -p "$workdir/supabase/migrations"
for source in "$root"/supabase/migrations/0{01,02,03,04,05,06,07,08,09,10}_*.sql; do
  filename="$(basename "$source")"
  if [[ "$filename" == 001_* ]]; then
    node "$root/tests/supabase/sanitize-admin-migration.mjs" "$source" "$workdir/supabase/migrations/$filename" "$admin_id"
  else
    cp "$source" "$workdir/supabase/migrations/$filename"
  fi
done
supabase migration up --local
[[ "$(db -qAt -c 'select count(*) from supabase_migrations.schema_migrations')" == 10 ]]
[[ "$(db -qAt -c "select public from storage.buckets where id='tortoise-post-images'")" == t ]]
for source in "$root"/supabase/migrations/0{11,12,13,14,15,16,17,18,19}_*.sql; do
  cp "$source" "$workdir/supabase/migrations/"
done
supabase migration up --local
db -f "$root/tests/release-preflight/assertions.sql"
[[ "$(object_fingerprint)" == "$original_objects" ]]
printf '%s\n' 'PASS: tracked migration 001–019, staged resume, grants, constraints, RLS, functions, triggers, and unchanged Storage metadata'
fingerprint() {
  db -qAt -f "$root/supabase/migration_preflight.sql" |
    node -e 'const fs=require("node:fs");const c=require("node:crypto");const d=JSON.parse(fs.readFileSync(0,"utf8"));delete d.generated_at;console.log(c.createHash("sha256").update(JSON.stringify(d)).digest("hex"))'
}
before_retry="$(fingerprint)"
supabase migration up --local
[[ "$(fingerprint)" == "$before_retry" ]]
[[ "$(object_fingerprint)" == "$original_objects" ]]
cat > "$workdir/supabase/migrations/020_release_failure_probe.sql" <<'SQL'
begin;
create table public.lt_release_failure_probe(id integer);
select 1 / 0;
commit;
SQL
if supabase migration up --local > "$workdir/expected-error.log" 2>&1; then
  echo 'Failure injection should have stopped migration 020'
  exit 1
fi
grep -q 'division by zero' "$workdir/expected-error.log"
[[ "$(db -qAt -c "select to_regclass('public.lt_release_failure_probe') is null and not exists(select from supabase_migrations.schema_migrations where version='020')")" == t ]]
[[ "$(fingerprint)" == "$before_retry" ]]
rm -- "$workdir/supabase/migrations/020_release_failure_probe.sql"
printf '%s\n' 'PASS: CLI no-op rerun and failed migration rollback preserve catalog and tracked versions'
db -c "notify pgrst, 'reload schema'" >/dev/null
node "$root/tests/release-preflight/storage.mjs" after
