#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
workdir="$(mktemp -d)"
cd "$workdir"
supabase init >/dev/null
web_pid=""
restore_workdir=""
full_restore_workdir=""
witness_workdir=""
otp_workdir=""
cleanup() {
  if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; fi
  (cd "$workdir" && supabase stop --no-backup >/dev/null 2>&1) || true
  if [[ -n "$restore_workdir" ]]; then
    (cd "$restore_workdir" && supabase stop --no-backup >/dev/null 2>&1) || true
  fi
  if [[ -n "$full_restore_workdir" ]]; then
    (cd "$full_restore_workdir" && supabase stop --no-backup >/dev/null 2>&1) || true
  fi
  if [[ -n "$otp_workdir" ]]; then
    (cd "$otp_workdir" && supabase stop --no-backup >/dev/null 2>&1) || true
  fi
  if [[ -n "$witness_workdir" ]]; then rm -rf "$witness_workdir"; fi
}
trap cleanup EXIT
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 withdrawal-local >/dev/null
supabase start --network-id withdrawal-local -x studio,imgproxy,logflare,vector,edge-runtime,realtime,mailpit >/dev/null
# Use only the loopback stack created here. Never read a linked project's credentials.
supabase status -o env > "$workdir/local.env"
set -a
source "$workdir/local.env"
set +a
[[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
[[ "$DB_URL" == *@127.0.0.1:54322/postgres || "$DB_URL" == *@localhost:54322/postgres ]]
export TEST_ADMIN_ID="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
export WITHDRAWAL_TOMBSTONE_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))')"
export WITHDRAWAL_TOMBSTONE_PATH="$workdir/withdrawal-tombstones.jsonl"
export WITHDRAWAL_TOMBSTONE_HEAD_PATH="$workdir/withdrawal-tombstones.head.json"
if [[ -d /dev/shm && -w /dev/shm ]]; then
  witness_workdir="$(mktemp -d /dev/shm/lt-witness.XXXXXX)"
else
  echo "independent witness test requires a separate writable device mounted at /dev/shm" >&2
  exit 1
fi
export WITHDRAWAL_TOMBSTONE_WITNESS_PATH="$witness_workdir/withdrawal-tombstones.witness.jsonl"
export WITHDRAWAL_TOMBSTONE_SCOPE="abcdefghijklmnopqrst"
export WITHDRAWAL_JOURNAL_GENERATION="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
export WITHDRAWAL_REPLAY_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomUUID() + "-Aa!")')"
export LT_WITNESS_TEST_ROOT=/dev/shm
export WITHDRAWAL_REPLAY_FIXTURE="$workdir/withdrawal-replay-fixture.json"

psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$root/tests/supabase/fixture.sql"
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c "DO \$check\$ DECLARE failure_rpc oid:=to_regprocedure('public.lt_test_fail_photo_delete()'); owner_helper oid:=to_regprocedure('public.lt_test_set_storage_owner_id(text,text,text)'); BEGIN IF has_function_privilege('anon',failure_rpc,'execute') OR has_function_privilege('authenticated',failure_rpc,'execute') THEN RAISE EXCEPTION 'failure-injection trigger function must not be callable by application roles'; END IF; IF has_function_privilege('anon',owner_helper,'execute') OR has_function_privilege('authenticated',owner_helper,'execute') OR NOT has_function_privilege('service_role',owner_helper,'execute') THEN RAISE EXCEPTION 'legacy owner metadata helper has an invalid grant'; END IF; END \$check\$;"
apply_test_migrations() {
  for file in "$root"/supabase/migrations/*.sql; do
    if [[ "$(basename "$file")" == "001_moderation.sql" ]]; then
      local synthetic_file="$workdir/001_moderation.synthetic.$(node -e 'process.stdout.write(require("node:crypto").randomUUID())').sql"
      node "$root/tests/supabase/sanitize-admin-migration.mjs" "$file" "$synthetic_file" "$TEST_ADMIN_ID"
      psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$synthetic_file"
    else
      psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$file"
    fi
  done
}
apply_test_migrations
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$root/tests/supabase/withdrawal-intake.sql"
# Exercise the managed-only worker SQL on loopback in one rolled-back transaction.
# Revoke a synthetic old token, then rerun legacy setup before checking invariants.
{
  echo 'begin;'
  sed -e '/^begin;$/d' -e '/^commit;$/d' \
    "$root/tests/supabase/managed-isolated-withdrawal-worker.sql" \
    "$root/tests/supabase/managed-isolated-withdrawal-wake.sql"
  echo "update lt_isolated_worker.state set token=repeat('a',64) where singleton;"
  sed -e '/^begin;$/d' -e '/^commit;$/d' "$root/tests/supabase/managed-isolated-withdrawal-containment.sql"
  sed -e '/^begin;$/d' -e '/^commit;$/d' "$root/tests/supabase/managed-isolated-withdrawal-wake.sql"
  cat "$root/tests/supabase/managed-isolated-withdrawal-worker-check.sql"
  echo 'rollback;'
} > "$workdir/worker-check.sql"
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$workdir/worker-check.sql"
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c "create schema recovery_probe; create table recovery_probe.synthetic_records(id uuid primary key,payload jsonb not null)"
# Supabase CLI normally records applied migration versions in this catalog.
# The harness applies SQL files directly, so mirror its metadata with synthetic versions.
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c "create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key, statements text[], name text)"
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c "insert into supabase_migrations.schema_migrations(version) values ('001'),('002'),('003'),('004'),('005'),('006'),('007'),('008'),('009'),('010'),('011'),('012'),('013'),('014'),('015'),('016'),('017'),('018'),('019')"
# Execute the operator-facing preflight only against this disposable loopback database.
psql --dbname="$DB_URL" -X -qAt -v ON_ERROR_STOP=1 \
  -f "$root/supabase/migration_preflight.sql" > "$workdir/migration_preflight.json"
node -e 'const fs=require("node:fs");const assert=require("node:assert/strict");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));assert.equal(d.format,"like-turtle-migration-preflight-v1");assert.equal(d.storage_protect_delete_definition_re_read,false);assert.ok(d.tables.some(t=>t.schema==="public"&&t.name==="reviews"&&t.present));assert.ok(d.tables.some(t=>t.schema==="storage"&&t.name==="objects"&&t.present));assert.ok(d.migration_rpc_metadata.some(f=>f.name==="lt_deny_pending_auth_update"));assert.deepEqual(d.applied_migration_versions,["001","002","003","004","005","006","007","008","009","010","011","012","013","014","015","016","017","018","019"]);assert.ok(!JSON.stringify(d).includes("synthetic-game"));' \
  "$workdir/migration_preflight.json"
psql --dbname="$DB_URL" -X -c "notify pgrst, 'reload schema'"
sleep 2
# Compile the same browser configuration used by the application, with this stack's public key.
(cd "$root" && NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" NEXT_PUBLIC_MEMBER_SAFETY=true NEXT_PUBLIC_TURTLE_ADMIN_UID="$TEST_ADMIN_ID" pnpm build && pnpm exec tsc --noEmit)
mkdir -p "$workdir/ops-backup"
WITHDRAWAL_TOMBSTONE_PATH="$WITHDRAWAL_TOMBSTONE_PATH" WITHDRAWAL_TOMBSTONE_HEAD_PATH="$WITHDRAWAL_TOMBSTONE_HEAD_PATH" WITHDRAWAL_TOMBSTONE_WITNESS_PATH="$WITHDRAWAL_TOMBSTONE_WITNESS_PATH" WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" WITHDRAWAL_TOMBSTONE_SCOPE="$WITHDRAWAL_TOMBSTONE_SCOPE" BACKUP_ROOT="$workdir/ops-backup" node "$root/tests/supabase/initialize-withdrawal-fixture.mjs"
(cd "$root" && export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_TURTLE_ADMIN_UID="$TEST_ADMIN_ID" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" WITHDRAWAL_TOMBSTONE_PATH="$WITHDRAWAL_TOMBSTONE_PATH" WITHDRAWAL_TOMBSTONE_HEAD_PATH="$WITHDRAWAL_TOMBSTONE_HEAD_PATH" WITHDRAWAL_TOMBSTONE_WITNESS_PATH="$WITHDRAWAL_TOMBSTONE_WITNESS_PATH" WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" WITHDRAWAL_TOMBSTONE_SCOPE="$WITHDRAWAL_TOMBSTONE_SCOPE" BACKUP_ROOT="$workdir/ops-backup" WITHDRAWAL_PROCESSING_ENABLED=true && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3218) >"$workdir/web.log" 2>&1 &
web_pid=$!
for attempt in {1..40}; do
  if curl -fsS http://127.0.0.1:3218/login -o /dev/null; then break; fi
  sleep 1
done
API_URL="$API_URL" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node "$root/tests/supabase/storage-protection.mjs" prepare
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c "DO \$probe\$ BEGIN BEGIN DELETE FROM storage.objects WHERE bucket_id='storage-protect-probe' AND name='storage-protect-probe/direct-delete.txt'; RAISE EXCEPTION 'direct SQL deletion unexpectedly succeeded'; EXCEPTION WHEN SQLSTATE '42501' THEN RAISE NOTICE 'PASS: storage.protect_delete denied direct SQL deletion'; END; END \$probe\$;"
API_URL="$API_URL" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node "$root/tests/supabase/storage-protection.mjs" cleanup
if ! node "$root/tests/supabase/live.mjs"; then
  cat "$workdir/web.log"
  exit 1
fi
node "$root/tests/supabase/account-browser.mjs"
node "$root/tests/supabase/auth-otp-ui.mjs"
node "$root/tests/supabase/policy-pages.mjs"
node --test "$root/tests/withdrawal-runner.test.mjs"
node --test "$root/tests/withdrawal-journal.test.mjs"
node --test "$root/tests/withdrawal-tombstones.test.mjs"
node --test "$root/tests/ops-backup-retention.test.mjs"

# Free-tier recovery rehearsal: only synthetic data in ephemeral local projects.
mkdir -p "$workdir/recovery-backup"
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "insert into recovery_probe.synthetic_records values ('11111111-1111-4111-8111-111111111111','{\"label\":\"synthetic restore rehearsal\"}'::jsonb)"
supabase db dump --schema recovery_probe --file "$workdir/recovery-backup/schema.sql"
supabase db dump --data-only --schema recovery_probe --file "$workdir/recovery-backup/data.sql"
API_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
  BACKUP_DIR="$workdir/recovery-backup" node "$root/tests/supabase/backup-restore.mjs" export
mkdir -p "$workdir/ops-backup"
API_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node "$root/tests/supabase/prepare-tombstone-snapshot.mjs" prepare
API_URL="$API_URL" SUPABASE_URL="$API_URL" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
  SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
  BACKUP_ROOT="$workdir/ops-backup" LT_BACKUP_DOCKER_CLIENT=true \
  node "$root/scripts/ops-backup.mjs" --execute --allow-loopback-test --project-ref abcdefghijklmnopqrst
backup_dir="$(find "$workdir/ops-backup" -mindepth 1 -maxdepth 1 -type d -name 'lt-backup-*' -print -quit)"
[[ -n "$backup_dir" && -f "$backup_dir/manifest.json" && -f "$backup_dir/public.dump" && -f "$backup_dir/public.list" && -f "$backup_dir/managed-hooks.dump" && -f "$backup_dir/managed-hooks.list" && -f "$backup_dir/auth-users.json" && -f "$backup_dir/storage-manifest.json" ]]
grep -q ' TABLE lt_signup admissions ' "$backup_dir/public.list"
if grep -q ' TABLE DATA lt_signup admissions ' "$backup_dir/public.list"; then
  echo 'Temporary signup admission rows must not be restored from a backup' >&2
  exit 1
fi
# Keep the old wire format for the existing reviews-present restore.
node -e 'const fs=require("node:fs"),a=require("node:assert/strict"),p=process.argv[1],m=JSON.parse(fs.readFileSync(p,"utf8"));a.ok(m.publicTables.includes("reviews"));delete m.publicTables;fs.writeFileSync(p,JSON.stringify(m));' "$backup_dir/manifest.json"

mkdir "$workdir/ops-backup-without-reviews"
[[ "$DB_URL" == *@127.0.0.1:54322/postgres || "$DB_URL" == *@localhost:54322/postgres ]]
psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -c 'drop table public.reviews' -c "notify pgrst, 'reload schema'"
SUPABASE_URL="$API_URL" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
  BACKUP_ROOT="$workdir/ops-backup-without-reviews" LT_BACKUP_DOCKER_CLIENT=true \
  node "$root/scripts/ops-backup.mjs" --execute --allow-loopback-test --project-ref abcdefghijklmnopqrst
no_reviews_backup="$(find "$workdir/ops-backup-without-reviews" -mindepth 1 -maxdepth 1 -type d -name 'lt-backup-*' -print -quit)"
node -e 'const fs=require("node:fs"),a=require("node:assert/strict"),m=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));a.ok(Array.isArray(m.publicTables));a.ok(!m.publicTables.includes("reviews"));' "$no_reviews_backup/manifest.json"
API_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node "$root/tests/supabase/prepare-tombstone-snapshot.mjs" record
export WITHDRAWAL_EXPECTED_REVISION="$(cat "$WITHDRAWAL_REPLAY_FIXTURE.revision")"
docker run --rm --volume "$backup_dir:/backup" postgres:17 pg_restore --list /backup/public.dump >/dev/null
docker run --rm --volume "$backup_dir:/backup" postgres:17 pg_restore --list /backup/managed-hooks.dump >/dev/null
node -e 'const fs=require("node:fs"),crypto=require("node:crypto"),assert=require("node:assert/strict"),p=process.argv[1],m=JSON.parse(fs.readFileSync(p+"/manifest.json","utf8")),s=JSON.parse(fs.readFileSync(p+"/storage-manifest.json","utf8"));assert.equal(m.format,"like-turtle-backup-v1");assert.ok(Date.parse(m.startedAt)<=Date.parse(m.finishedAt));assert.ok(m.inventory.authUsers>=0);assert.ok(m.files.some(f=>f.path==="public.dump"&&f.bytes>0));assert.ok(m.files.some(f=>f.path==="public.list"&&f.bytes>0));assert.ok(m.files.some(f=>f.path==="managed-hooks.dump"));assert.ok(m.files.some(f=>f.path==="managed-hooks.list"));assert.ok(m.files.some(f=>f.path==="auth-users.json"));assert.ok(m.files.some(f=>f.path==="storage-manifest.json"));for(const o of s.objects){const b=fs.readFileSync(p+"/storage/"+o.bucket+"/"+o.path);assert.equal(b.length,o.bytes);assert.equal(crypto.createHash("sha256").update(b).digest("hex"),o.sha256)}' "$backup_dir"
echo "PASS: loopback backup captured transactional public schema/data/grants, Auth users, managed Auth/Storage hooks, policies and Storage bytes with SHA-256 checks"

if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; web_pid=""; fi
(cd "$workdir" && supabase stop --no-backup >/dev/null)
restore_workdir="$(mktemp -d)"
(
  cd "$restore_workdir"
  supabase init >/dev/null
  supabase start -x studio,imgproxy,logflare,vector,edge-runtime,realtime,mailpit >/dev/null
  set -a
  source <(supabase status -o env)
  set +a
  [[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
  [[ "$DB_URL" == *@127.0.0.1:54322/postgres || "$DB_URL" == *@localhost:54322/postgres ]]
  psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$root/tests/supabase/fixture.sql"
  apply_test_migrations
  psql --dbname="$DB_URL" -X -c "notify pgrst, 'reload schema'"
  sleep 2
  psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$workdir/recovery-backup/schema.sql"
  psql --dbname="$DB_URL" -X -v ON_ERROR_STOP=1 -f "$workdir/recovery-backup/data.sql"
  API_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
    BACKUP_DIR="$workdir/recovery-backup" node "$root/tests/supabase/backup-restore.mjs" restore
  restored_label="$(psql --dbname="$DB_URL" -XAt -v ON_ERROR_STOP=1 -c \
    "select payload->>'label' from recovery_probe.synthetic_records where id='11111111-1111-4111-8111-111111111111'")"
  [[ "$restored_label" == "synthetic restore rehearsal" ]]
  echo "PASS: isolated CLI schema/data backup restored into a fresh local Supabase project"
  supabase stop --no-backup >/dev/null
)

# Restore the exact ops-backup snapshot into a third, blank, disposable Supabase project.
full_restore_workdir="$(mktemp -d)"
(
  cd "$full_restore_workdir"
  supabase init >/dev/null
  supabase start -x studio,imgproxy,logflare,vector,edge-runtime,realtime,mailpit >/dev/null
  set -a
  source <(supabase status -o env)
  set +a
  [[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
  [[ "$DB_URL" == *@127.0.0.1:54322/postgres || "$DB_URL" == *@localhost:54322/postgres ]]
  cp -a "$backup_dir" "$workdir/corrupt-snapshot"
  printf 'corrupt' >> "$workdir/corrupt-snapshot/auth-users.json"
  if SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
    WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" LT_RESTORE_DOCKER_CLIENT=true node "$root/scripts/ops-restore.mjs" --execute --allow-loopback-test --snapshot "$workdir/corrupt-snapshot" --withdrawal-recovery-export "$WITHDRAWAL_REPLAY_FIXTURE.journal" --backup-root "$workdir/ops-backup" >"$workdir/corrupt-restore.log" 2>&1; then
    echo "corrupt backup was accepted" >&2
    exit 1
  fi
  if ! grep -q 'snapshot integrity mismatch' "$workdir/corrupt-restore.log"; then
    echo 'Unexpected corrupted-snapshot failure in synthetic restore' >&2
    grep -m1 -E '^(Error|TypeError|AssertionError)' "$workdir/corrupt-restore.log" >&2 || true
    exit 1
  fi
  if SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
    WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" LT_RESTORE_DOCKER_CLIENT=true node "$root/scripts/ops-restore.mjs" --execute --allow-loopback-test --snapshot "$backup_dir" --withdrawal-recovery-export "$WITHDRAWAL_REPLAY_FIXTURE.old" --backup-root "$workdir/ops-backup" >"$workdir/stale-recovery.log" 2>&1; then
    echo "stale withdrawal recovery export was accepted" >&2
    exit 1
  fi
  if ! grep -q 'Current withdrawal recovery revision was not independently confirmed' "$workdir/stale-recovery.log"; then
    echo 'Unexpected stale-journal failure in synthetic restore' >&2
    grep -m1 -E '^(Error|TypeError|AssertionError)' "$workdir/stale-recovery.log" >&2 || true
    exit 1
  fi
  untouched_users="$(NODE_PATH="$root/node_modules" API_URL="$API_URL" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node -e 'const {createClient}=require("@supabase/supabase-js");(async()=>{const c=createClient(process.env.API_URL,process.env.SERVICE_ROLE_KEY);const r=await c.auth.admin.listUsers({page:1,perPage:1});if(r.error)process.exit(2);process.stdout.write(String(r.data.users.length))})()')"
  [[ "$untouched_users" == "0" ]]
  echo "PASS: damaged full snapshot was rejected before the isolated target changed"
  echo "PASS: stale withdrawal export was rejected before the isolated target changed"
  SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
    WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" LT_RESTORE_DOCKER_CLIENT=true node "$root/scripts/ops-restore.mjs" --execute --allow-loopback-test --snapshot "$backup_dir" --withdrawal-recovery-export "$WITHDRAWAL_REPLAY_FIXTURE.journal" --backup-root "$workdir/ops-backup"
  supabase stop --no-backup >/dev/null
)

(
  cd "$(mktemp -d)"
  supabase init >/dev/null
  supabase start -x studio,imgproxy,logflare,vector,edge-runtime,realtime,mailpit >/dev/null
  trap 'supabase stop --no-backup >/dev/null' EXIT
  set -a
  source <(supabase status -o env)
  set +a
  [[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
  SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" SUPABASE_DB_URL="$DB_URL" \
    WITHDRAWAL_TOMBSTONE_KEY="$WITHDRAWAL_TOMBSTONE_KEY" LT_RESTORE_DOCKER_CLIENT=true node "$root/scripts/ops-restore.mjs" --execute --allow-loopback-test --snapshot "$no_reviews_backup" --withdrawal-recovery-export "$WITHDRAWAL_REPLAY_FIXTURE.journal" --backup-root "$workdir/ops-backup-without-reviews"
  [[ "$(psql --dbname="$DB_URL" -XAt -c "select to_regclass('public.reviews') is null")" == t ]]
  echo "PASS: reviews-free snapshot restored and replayed without a reviews dependency"
)

# Use a separate, throwaway Auth project that captures messages locally; no external SMTP or mailbox is used.
otp_workdir="$(mktemp -d)"
(
  cd "$otp_workdir"
  supabase init >/dev/null
  supabase config convert --to toml --reason ci-or-deploy >/dev/null
  node "$root/tests/supabase/prepare-email-otp-project.mjs" "$otp_workdir"
  supabase config validate
  supabase start -x studio,imgproxy,logflare,vector,edge-runtime,realtime >/dev/null
  set -a
  source <(supabase status -o env)
  set +a
  [[ "$API_URL" == http://127.0.0.1:54321 || "$API_URL" == http://localhost:54321 ]]
  # Auth can load its built-in templates if Kong's local template endpoint is not ready at Auth startup.
  # Restart Auth after the stack is healthy so the email tests exercise the configured files.
  auth_container="$(docker ps --filter 'name=supabase_auth_otp-' --format '{{.Names}}' | head -n1)"
  [[ -n "$auth_container" ]]
  docker restart "$auth_container" >/dev/null
  auth_ready=false
  for _ in {1..30}; do
    if node -e 'fetch(`${process.env.API_URL}/auth/v1/settings`, { headers: { apikey: process.env.ANON_KEY } }).then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))'; then
      auth_ready=true
      break
    fi
    sleep 1
  done
  [[ "$auth_ready" == true ]]
  API_URL="$API_URL" ANON_KEY="$ANON_KEY" MAILPIT_URL="http://127.0.0.1:55424" \
    node "$root/tests/supabase/email-otp.mjs"
  node "$root/tests/supabase/signup-admission.mjs"
  supabase stop --no-backup >/dev/null
)

