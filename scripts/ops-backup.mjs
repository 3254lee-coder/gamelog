#!/usr/bin/env node
// Read-only Supabase snapshot exporter. Production mode requires explicit project
// confirmation and a verified encrypted Windows directory. CI may opt into loopback only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { constants as fsConstants, copyFile, lstat, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { withdrawalJournalBucket } from "../lib/withdrawal-journal.mjs";
import { canReuseStorageBytes, inspectDatabaseLsnRange, publicCatalogTablesSql, toBackupAuthUser, verifyPublicArchiveTables } from "./ops-backup-data.mjs";

const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const has = (name) => args.includes(name);
const ref = value("--project-ref");
const confirmedRef = value("--confirm-project-ref");
const root = process.env.BACKUP_ROOT;
const apiUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_DB_URL;
const testLoopback = has("--allow-loopback-test");
const dockerTestClient = process.env.LT_BACKUP_DOCKER_CLIENT === "true";
const baseline = has("--pre-migration-baseline");
const execute = has("--execute");
const iso = new Date().toISOString().replaceAll(":", "").replaceAll("-", "");
const loopbackHosts = new Set(["127.0.0.1", "localhost"]);

assert.ok(ref && /^[a-z0-9]{20}$/.test(ref), "--project-ref is required");
assert.ok(root, "BACKUP_ROOT is required");
assert.ok(apiUrl && databaseUrl, "Supabase URL and database URL are required");
const api = new URL(apiUrl);
const db = new URL(databaseUrl);
const isLoopback = loopbackHosts.has(api.hostname) && loopbackHosts.has(db.hostname);
if (isLoopback) {
  assert.ok(testLoopback, "loopback export requires --allow-loopback-test");
  assert.ok(!dockerTestClient || testLoopback, "container client is test-only");
} else {
  assert.equal(api.origin, `https://${ref}.supabase.co`, "project ref does not match API host");
  const direct = db.hostname === `db.${ref}.supabase.co`;
  const sessionPooler = /^aws-\d+-[a-z]+(?:-[a-z]+)+-\d+\.pooler\.supabase\.com$/.test(db.hostname)
    && [`postgres.${ref}`, `cli_login_postgres.${ref}`].includes(decodeURIComponent(db.username))
    && (db.port === "" || db.port === "5432");
  assert.ok(direct || sessionPooler, "use the matching direct database host or project-scoped session pooler");
  assert.equal(confirmedRef, ref, "production export requires --confirm-project-ref <same-ref>");
  assert.ok(serviceKey, "SUPABASE_SERVICE_ROLE_KEY is required");
}
if (!execute) {
  console.log(JSON.stringify({ mode: "plan-only", projectRef: ref, loopback: isLoopback, root, includes: ["public schema/data dump", "Auth user manifest", "Storage bucket settings and object bytes", "SHA-256 file manifest"] }));
  process.exit(0);
}
const pgDumpCheck = dockerTestClient ? null : spawnSync("pg_dump", ["--version"], { stdio: "ignore" });
if (!dockerTestClient) assert.equal(pgDumpCheck.status, 0, "pg_dump is required; install a compatible PostgreSQL client before exporting");
function assertWindowsBackupEncryption(target, verifyFiles = false) {
  assert.equal(process.platform, "win32", "production export is currently restricted to Windows");
  const script = fileURLToPath(new URL("./assert-backup-encryption.ps1", import.meta.url));
  const args = ["-NoProfile", "-NonInteractive", "-File", script, "-TargetPath", target];
  if (verifyFiles) args.push("-VerifyFiles");
  assert.equal(spawnSync("powershell.exe", args, { stdio: "ignore" }).status, 0,
    "backup encryption could not be verified");
}
if (!isLoopback) assertWindowsBackupEncryption(path.resolve(root));
assert.ok(serviceKey, "SUPABASE_SERVICE_ROLE_KEY is required for an executed snapshot");
const targetRoot = path.resolve(root);
await mkdir(targetRoot, { recursive: true, mode: 0o700 });
const rootInfo = await stat(targetRoot);
assert.ok(rootInfo.isDirectory(), "BACKUP_ROOT must be a directory");
const snapshotDir = path.join(targetRoot, `lt-backup-${iso}-${ref}`);
await mkdir(snapshotDir, { mode: 0o700 });
const startedAt = new Date().toISOString();
const partial = path.join(snapshotDir, "INCOMPLETE");
await writeFile(partial, "Export started; do not restore this folder unless manifest.json exists.\n", { mode: 0o600 });
const digestFile = async (filename) => createHash("sha256").update(await readFile(filename)).digest("hex");
const digestJson = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const run = (command, commandArgs, env) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: "ignore" });
  child.once("error", reject);
  child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} failed with exit ${code}`)));
});
const runCapture = (command, commandArgs, env) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: ["ignore", "pipe", "ignore"] });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.once("error", reject);
  child.once("exit", (code) => code === 0 ? resolve(output.trim()) : reject(new Error(`${command} failed with exit ${code}`)));
});
let phase = "project metadata and initial inventories";
try {
  const admin = createClient(api.origin, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const listAllUsers = async () => {
    const result = [];
    for (let page = 1; ; page++) {
      const response = await admin.auth.admin.listUsers({ page, perPage: 500 });
      assert.ifError(response.error);
      result.push(...response.data.users);
      if (response.data.users.length < 500) break;
    }
    return result;
  };
  const authFingerprint = (rows) => digestJson(rows.map((u) => [u.id, u.updated_at, u.email ?? null, u.phone ?? null]).sort((a, b) => a[0].localeCompare(b[0])));
  const initialUsers = await listAllUsers();
  const initialAuthFingerprint = authFingerprint(initialUsers);
  const bucketResult = await admin.storage.listBuckets();
  assert.ifError(bucketResult.error);
  const recoveryBucket = bucketResult.data.find(({ id }) => id === withdrawalJournalBucket);
  assert.ok(!recoveryBucket || recoveryBucket.public === false, "withdrawal recovery bucket must be private");
  const applicationBuckets = (rows) => rows.filter(({ id }) => id !== withdrawalJournalBucket)
    .map(({ id, name, public: isPublic, file_size_limit, allowed_mime_types }) => ({ id, name, public: isPublic, file_size_limit, allowed_mime_types }));
  const buckets = applicationBuckets(bucketResult.data);
  const initialBucketFingerprint = digestJson(buckets);
  const listStorageInventory = async () => {
    const entries = [];
    for (const bucket of buckets) {
      const walk = async (prefix = "") => {
        for (let offset = 0; ; offset += 100) {
          const listed = await admin.storage.from(bucket.name).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
          assert.ifError(listed.error);
          for (const entry of listed.data) {
            const name = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (!entry.id && !entry.metadata) { await walk(name); continue; }
            entries.push([bucket.name, name, entry.id ?? null, entry.updated_at ?? null, entry.metadata?.size ?? null]);
          }
          if (listed.data.length < 100) break;
        }
      };
      await walk();
    }
    return entries.sort((a, b) => `${a[0]}/${a[1]}`.localeCompare(`${b[0]}/${b[1]}`));
  };
  const initialStorageInventory = await listStorageInventory();
  const initialStorageFingerprint = digestJson(initialStorageInventory);
  const pgpass = decodeURIComponent(db.password);
  const dumpRoleArgs = !isLoopback && decodeURIComponent(db.username) === `cli_login_postgres.${ref}`
    ? ["--role=postgres"]
    : [];
  const dbName = decodeURIComponent(db.pathname.slice(1));
  const dumpPath = path.join(snapshotDir, "public.dump");
  const dbEnv = { ...process.env, PGPASSWORD: pgpass, PGSSLMODE: isLoopback ? "disable" : "require" };
  const lsnArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", dbName, "-XAt", "-c", "select pg_catalog.pg_current_wal_lsn()::text"];
  const readDatabaseLsn = async () => {
    const output = dockerTestClient
      ? await runCapture("docker", ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...lsnArgs], dbEnv)
      : await runCapture("psql", lsnArgs, dbEnv);
    assert.match(output, /^[0-9A-F]+\/[0-9A-F]+$/i, "database WAL position could not be verified");
    return output;
  };
  phase = "public database snapshot dump and WAL consistency check";
  const databaseLsnBeforeDump = await readDatabaseLsn();
  if (baseline) {
    const check = "select to_regclass('public.lt_withdrawals') is null and to_regclass('public.lt_reports') is null and to_regnamespace('lt_signup') is null and to_regclass('supabase_migrations.schema_migrations') is null";
    const args = [...lsnArgs.slice(0, -1), check];
    const pristine = dockerTestClient
      ? await runCapture("docker", ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...args], dbEnv)
      : await runCapture("psql", args, dbEnv);
    assert.equal(pristine, "t", "pre-migration baseline requires the verified original schema");
  }
  const dumpArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", dbName, "--format=custom", "--serializable-deferrable", "--schema=public", ...(baseline ? [] : ["--schema=supabase_migrations", "--schema=lt_signup", "--exclude-table-data=lt_signup.admissions"]), "--no-owner", "--file", dockerTestClient ? "/backup/public.dump" : dumpPath];
  if (dockerTestClient) {
    assert.ok(isLoopback, "containerized pg_dump is allowed only against loopback");
    await run("docker", ["run", "--rm", "--network", "host", "--volume", `${snapshotDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_dump", ...dumpArgs], dbEnv);
  } else {
    await run("pg_dump", [...dumpRoleArgs, ...dumpArgs], dbEnv);
  }
  phase = "post-dump WAL diagnostic check";
  const databaseLsnAfterDump = await readDatabaseLsn();
  const databaseLsn = inspectDatabaseLsnRange(databaseLsnBeforeDump, databaseLsnAfterDump);
  if (databaseLsn.advancedDuringDump) {
    console.warn("WAL advanced during the serializable-deferrable database snapshot; archive consistency is verified from the snapshot and restore checks.");
  }
  const dockerPrefix = ["run", "--rm", "--network", "host", "--volume", `${snapshotDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17"];
  const files = [{ path: "public.dump", bytes: (await stat(dumpPath)).size, sha256: await digestFile(dumpPath) }];
  const publicToc = dockerTestClient
    ? await new Promise((resolve, reject) => {
      const child = spawn("docker", [...dockerPrefix, "pg_restore", "--list", "/backup/public.dump"], { env: dbEnv, stdio: ["ignore", "pipe", "ignore"] });
      let output = "";
      child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk) => { output += chunk; });
      child.once("error", reject); child.once("exit", (code) => code === 0 ? resolve(output) : reject(new Error(`pg_restore list failed with exit ${code}`)));
    })
    : spawnSync("pg_restore", ["--list", dumpPath], { encoding: "utf8" }).stdout;
  assert.ok(publicToc, "public database archive inventory could not be read");
  // A portable managed-service restore cannot replay role-specific DEFAULT ACL
  // entries owned by Supabase-managed roles. Preserve ordinary object ACLs and
  // policies; the target project's managed defaults remain in force.
  const publicEntries = publicToc.split(/\r?\n/).filter((line) => {
    if (/^\d+;\s+\d+\s+\d+\s+DEFAULT ACL\b/.test(line)) return false;
    return line.startsWith(";") || (/^\d+;\s+\d+\s+\d+\s+/.test(line) && !/^\d+;\s+\d+\s+\d+\s+(SCHEMA - public|COMMENT - SCHEMA public)\b/.test(line));
  });
  const publicListPath = path.join(snapshotDir, "public.list");
  const restoreList = `${publicEntries.join("\n")}\n`;
  const publicTables = verifyPublicArchiveTables(publicToc, restoreList);
  await writeFile(publicListPath, restoreList, { mode: 0o600, flag: "wx" });
  files.push({ path: "public.list", bytes: (await stat(publicListPath)).size, sha256: await digestFile(publicListPath) });
  phase = "managed Auth and Storage hook inventory";
  const managedHooksPath = path.join(snapshotDir, "managed-hooks.dump");
  const hooksArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", dbName, "--format=custom", "--schema=auth", "--schema=storage", "--schema-only", "--section=post-data", "--no-owner", "--no-acl", "--file", dockerTestClient ? "/backup/managed-hooks.dump" : managedHooksPath];
  if (dockerTestClient) await run("docker", [...dockerPrefix, "pg_dump", ...hooksArgs], dbEnv);
  else await run("pg_dump", [...dumpRoleArgs, ...hooksArgs], dbEnv);
  const toc = dockerTestClient
    ? await new Promise((resolve, reject) => {
      const child = spawn("docker", [...dockerPrefix, "pg_restore", "--list", "/backup/managed-hooks.dump"], { env: dbEnv, stdio: ["ignore", "pipe", "ignore"] });
      let output = "";
      child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk) => { output += chunk; });
      child.once("error", reject); child.once("exit", (code) => code === 0 ? resolve(output) : reject(new Error(`pg_restore list failed with exit ${code}`)));
    })
    : spawnSync("pg_restore", ["--list", managedHooksPath], { encoding: "utf8" }).stdout;
  assert.ok(toc, "managed Auth/Storage hook inventory could not be read");
  const tocLines = toc.split(/\r?\n/);
  const hookEntries = tocLines.filter((line) => line.startsWith(";") || /^\d+;\s+\d+\s+\d+\s+POLICY\s+storage\s+objects\s/.test(line) || /^\d+;\s+\d+\s+\d+\s+TRIGGER\s+(auth\s+users|storage\s+objects)\s+lt_/.test(line));
  if (baseline) assert.ok(!hookEntries.some(line => / TRIGGER (auth users|storage objects) lt_/.test(line)), "unexpected application trigger before migrations");
  for (const expected of baseline ? [] : ["lt_finish_withdrawal", "lt_deny_pending_auth_update", "lt_check_photo_write", "lt_deny_pending_photo_write"]) assert.ok(hookEntries.some((line) => line.includes(` ${expected} `)), `managed trigger is absent from hook inventory: ${expected}`);
  assert.ok(hookEntries.some((line) => line.includes(" POLICY storage objects ")), "Storage object RLS policies are missing from hook inventory");
  const deferredGuardNames = new Set(baseline ? [] : ["lt_deny_pending_auth_update", "lt_check_photo_write", "lt_deny_pending_photo_write"]);
  const deferredGuardEntries = hookEntries.filter((line) =>
    [...deferredGuardNames].some((name) => line.includes(` ${name} `))
  );
  const deferredGuardCounts = [...deferredGuardNames].map((name) =>
    hookEntries.filter((line) => line.includes(` ${name} `)).length
  );
  assert.ok(deferredGuardEntries.length === deferredGuardNames.size
    && deferredGuardCounts.every((count) => count === 1),
  `withdrawal guard inventory mismatch: count=${deferredGuardEntries.length}; matches=${deferredGuardCounts.join(",")}`);
  const preUploadHookEntries = hookEntries.filter((line) => line.startsWith(";") || !deferredGuardEntries.includes(line));
  const hookListPath = path.join(snapshotDir, "managed-hooks.list");
  const preUploadHookListPath = path.join(snapshotDir, "managed-hooks-preupload.list");
  const deferredGuardListPath = path.join(snapshotDir, "managed-hooks-deferred.list");
  await writeFile(hookListPath, `${hookEntries.join("\n")}\n`, { mode: 0o600, flag: "wx" });
  await writeFile(preUploadHookListPath, `${preUploadHookEntries.join("\n")}\n`, { mode: 0o600, flag: "wx" });
  await writeFile(deferredGuardListPath, `${["; Withdrawal write guards are installed only after owner-scoped Storage API upload in an isolated loopback restore.", ...tocLines.filter((line) => line.startsWith(";")).slice(0, 8), ...deferredGuardEntries].join("\n")}\n`, { mode: 0o600, flag: "wx" });
  files.push({ path: "managed-hooks.dump", bytes: (await stat(managedHooksPath)).size, sha256: await digestFile(managedHooksPath) });
  files.push({ path: "managed-hooks.list", bytes: (await stat(hookListPath)).size, sha256: await digestFile(hookListPath) });
  files.push({ path: "managed-hooks-preupload.list", bytes: (await stat(preUploadHookListPath)).size, sha256: await digestFile(preUploadHookListPath) });
  files.push({ path: "managed-hooks-deferred.list", bytes: (await stat(deferredGuardListPath)).size, sha256: await digestFile(deferredGuardListPath) });
  phase = "Auth manifest and Storage object byte export";
  const storageTransfer = { baseline: null, downloadedObjects: 0, downloadedBytes: 0, reusedObjects: 0, reusedBytes: 0 };
  {
    const allUsers = initialUsers.map(toBackupAuthUser);
    const authPath = path.join(snapshotDir, "auth-users.json");
    await writeFile(authPath, JSON.stringify(allUsers), { mode: 0o600, flag: "wx" });
    files.push({ path: "auth-users.json", bytes: (await stat(authPath)).size, sha256: await digestFile(authPath) });
    const objectManifest = [];
    const safeObjectPath = (bucket, name) => {
      const segments = [bucket, ...name.split("/")];
      assert.ok(segments.every((part) => part && part !== "." && part !== ".." && !part.includes("\\") && !part.includes(":")), "unsafe Storage object path");
      const resolved = path.resolve(snapshotDir, "storage", ...segments);
      assert.ok(resolved.startsWith(path.resolve(snapshotDir, "storage") + path.sep), "Storage path escaped backup root");
      return resolved;
    };
    // Reuse bytes only from a completed, same-project snapshot whose manifest
    // and candidate object hashes verify. This is Storage transfer reuse only;
    // database dumps and each new snapshot remain complete and self-contained.
    const prior = [];
    for (const entry of await readdir(targetRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || !entry.name.startsWith("lt-backup-") || entry.name === path.basename(snapshotDir)) continue;
      const directory = path.join(targetRoot, entry.name);
      try {
        await lstat(path.join(directory, "INCOMPLETE"));
        continue;
      } catch (error) { if (error?.code !== "ENOENT") throw error; }
      try {
        const manifest = JSON.parse(await readFile(path.join(directory, "manifest.json"), "utf8"));
        const storageManifestPath = path.join(directory, "storage-manifest.json");
        const storageManifestBytes = await readFile(storageManifestPath);
        const recordedManifest = manifest.files?.find((file) => file.path === "storage-manifest.json");
        if (manifest.format !== "like-turtle-backup-v1" || manifest.projectRef !== ref || !recordedManifest
          || recordedManifest.bytes !== storageManifestBytes.length || recordedManifest.sha256 !== createHash("sha256").update(storageManifestBytes).digest("hex")) continue;
        const storageManifest = JSON.parse(storageManifestBytes.toString("utf8"));
        if (!Array.isArray(storageManifest.objects)) continue;
        prior.push({ directory, name: entry.name, finishedAt: Date.parse(manifest.finishedAt), manifest, objects: storageManifest.objects });
      } catch { /* Invalid or incomplete snapshots are never used as baselines. */ }
    }
    prior.sort((a, b) => b.finishedAt - a.finishedAt);
    const baseline = prior[0];
    if (baseline) storageTransfer.baseline = baseline.name;
    const baselineObjects = new Map((baseline?.objects ?? [])
      .filter((object) => object.id && object.updatedAt && Number.isFinite(object.reportedSize))
      .map((object) => [`${object.bucket}/${object.path}`, object]));
    for (const bucket of buckets) {
      const walk = async (prefix = "") => {
        for (let offset = 0; ; offset += 100) {
          const listed = await admin.storage.from(bucket.name).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
          assert.ifError(listed.error);
          for (const entry of listed.data) {
            const name = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (!entry.id && !entry.metadata) { await walk(name); continue; }
            const localPath = safeObjectPath(bucket.name, name);
            await mkdir(path.dirname(localPath), { recursive: true, mode: 0o700 });
            const previous = baselineObjects.get(`${bucket.name}/${name}`);
            const unchanged = previous && canReuseStorageBytes(previous, entry)
              && Number.isFinite(previous.bytes) && previous.bytes === (entry.metadata?.size ?? previous.bytes);
            let bytes;
            let contentType;
            let cacheControl;
            if (unchanged) {
              const priorFile = path.join(baseline.directory, path.relative(snapshotDir, localPath));
              const priorInfo = await lstat(priorFile).catch(() => null);
              const priorRecord = baseline.manifest.files.find((file) => file.path === path.relative(baseline.directory, priorFile).split(path.sep).join("/"));
              if (priorInfo?.isFile() && !priorInfo.isSymbolicLink() && priorRecord
                && priorInfo.size === priorRecord.bytes) {
                bytes = await readFile(priorFile);
                const priorHash = createHash("sha256").update(bytes).digest("hex");
                if (priorHash === priorRecord.sha256 && bytes.length === previous.bytes) {
                  await copyFile(priorFile, localPath, fsConstants.COPYFILE_EXCL);
                  contentType = previous.contentType ?? "application/octet-stream";
                  cacheControl = previous.cacheControl ?? null;
                  storageTransfer.reusedObjects++;
                  storageTransfer.reusedBytes += bytes.length;
                } else bytes = undefined;
              }
            }
            if (!bytes) {
              const downloaded = await admin.storage.from(bucket.name).download(name);
              assert.ifError(downloaded.error);
              bytes = Buffer.from(await downloaded.data.arrayBuffer());
              await writeFile(localPath, bytes, { mode: 0o600, flag: "wx" });
              contentType = downloaded.data.type || entry.metadata?.mimetype || "application/octet-stream";
              cacheControl = entry.metadata?.cacheControl ?? null;
              storageTransfer.downloadedObjects++;
              storageTransfer.downloadedBytes += bytes.length;
            }
            const sha256 = createHash("sha256").update(bytes).digest("hex");
            const relative = path.relative(snapshotDir, localPath).split(path.sep).join("/");
            files.push({ path: relative, bytes: bytes.length, sha256 });
            objectManifest.push({
              bucket: bucket.name,
              path: name,
              id: entry.id ?? null,
              updatedAt: entry.updated_at ?? null,
              reportedSize: entry.metadata?.size ?? null,
              etag: entry.metadata?.eTag ?? entry.metadata?.etag ?? null,
              bytes: bytes.length,
              sha256,
              contentType,
              cacheControl,
            });
          }
          if (listed.data.length < 100) break;
        }
      };
      await walk();
    }
    phase = "cross-service inventory and relational reference verification";
    const afterAuth = await listAllUsers();
    const afterStorageInventory = await listStorageInventory();
    const afterBuckets = await admin.storage.listBuckets();
    assert.ifError(afterBuckets.error);
    const currentBuckets = applicationBuckets(afterBuckets.data);
    assert.equal(authFingerprint(afterAuth), initialAuthFingerprint, "Auth users changed during backup; snapshot was not finalized");
    assert.equal(digestJson(afterStorageInventory), initialStorageFingerprint, "Storage object list changed during backup; snapshot was not finalized");
    assert.equal(digestJson(currentBuckets), initialBucketFingerprint, "Storage bucket settings changed during backup; snapshot was not finalized");
    assert.equal(digestJson(objectManifest.map((row) => [row.bucket, row.path]).sort((a, b) => `${a[0]}/${a[1]}`.localeCompare(`${b[0]}/${b[1]}`))), digestJson(initialStorageInventory.map(([bucket, name]) => [bucket, name])), "Storage listing and downloaded file set differ");
    const authIds = new Set(initialUsers.map((user) => user.id));
    const storageKeys = new Set(objectManifest.map((object) => `${object.bucket}/${object.path}`));
    const readAll = async (table, columns) => {
      const rows = [];
      for (let offset = 0; ; offset += 500) {
        const result = await admin.from(table).select(columns).range(offset, offset + 499);
        assert.ifError(result.error);
        rows.push(...result.data);
        if (result.data.length < 500) break;
      }
      return rows;
    };
    const [reviews, posts, comments, growth, tortoises, notifications, likes] = await Promise.all([
      publicTables.includes("reviews") ? readAll("reviews", "user_id") : [],
      readAll("tortoise_posts", "author_id,image_paths"),
      readAll("tortoise_comments", "author_id"),
      readAll("tortoise_growth_records", "user_id,photo_path,tortoise_id"),
      readAll("tortoises", "user_id,photo_path"),
      readAll("tortoise_notifications", "recipient_id"),
      readAll("tortoise_post_likes", "user_id"),
    ]);
    for (const userId of [...reviews.map((r) => r.user_id), ...posts.map((r) => r.author_id), ...comments.map((r) => r.author_id), ...growth.map((r) => r.user_id), ...tortoises.map((r) => r.user_id), ...notifications.map((r) => r.recipient_id), ...likes.map((r) => r.user_id)].filter((id) => id !== null)) {
      assert.ok(authIds.has(userId), "database Auth UUID reference is missing from the Auth snapshot");
    }
    for (const post of posts) for (const objectPath of post.image_paths ?? []) assert.ok(storageKeys.has(`tortoise-post-images/${objectPath}`), "post photo reference is missing from the Storage snapshot");
    for (const record of growth) if (record.photo_path) assert.ok(storageKeys.has(`tortoise-growth-photos/${record.photo_path}`), "growth photo reference is missing from the Storage snapshot");
    for (const tortoise of tortoises) if (tortoise.photo_path) assert.ok(storageKeys.has(`tortoise-growth-photos/${tortoise.photo_path}`), "tortoise photo reference is missing from the Storage snapshot");
    const storagePath = path.join(snapshotDir, "storage-manifest.json");
    await writeFile(storagePath, JSON.stringify({ buckets, objects: objectManifest }), { mode: 0o600, flag: "wx" });
    files.push({ path: "storage-manifest.json", bytes: (await stat(storagePath)).size, sha256: await digestFile(storagePath) });
  }
  phase = "public catalog stability check";
  const catalogArgs = [...lsnArgs.slice(0, -1), publicCatalogTablesSql];
  const catalog = dockerTestClient
    ? await runCapture("docker", ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...catalogArgs], dbEnv)
    : await runCapture("psql", catalogArgs, dbEnv);
  assert.deepEqual(JSON.parse(catalog).sort(), publicTables, "public table catalog changed after the dump");
  phase = "snapshot manifest finalization";
  const finishedAt = new Date().toISOString();
  const manifest = { format: "like-turtle-backup-v1", projectRef: ref, startedAt, finishedAt, databaseLsn, storageTransfer, consistency: "The public database dump uses PostgreSQL pg_dump's serializable-deferrable transaction snapshot; concurrent WAL activity is recorded diagnostically and does not invalidate that snapshot. The archive inventory and all snapshot files are SHA-256 verified. CI restores the archive into isolated targets and verifies rows, policies, grants, functions and relationships. Auth users, Storage object inventories and bucket settings are hashed before and after export; changed cross-service inventories leave the snapshot incomplete. Cross-service atomicity is not available, and application path references are checked against Storage objects before completion.", inventory: { authUsers: initialUsers.length, authSha256: initialAuthFingerprint, storageObjects: initialStorageInventory.length, storageSha256: initialStorageFingerprint, storageBuckets: buckets.length, bucketSettingsSha256: initialBucketFingerprint }, limitations: ["Auth passwords, identities, MFA factors, signing keys, sessions, and Auth settings are not included; restore generates temporary passwords and requires password reset.", "Supabase-managed database objects and project settings outside public/supabase_migrations plus selected Auth/Storage policies and project-owned triggers require separate managed-service setup."], files };
  if (baseline) manifest.schemaStage = "pre-001";
  manifest.publicTables = publicTables;
  if (recoveryBucket) manifest.withdrawalRecovery = "storage-journal";
  await writeFile(path.join(snapshotDir, "manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600, flag: "wx" });
  if (!isLoopback) assertWindowsBackupEncryption(snapshotDir, true);
  const { unlink } = await import("node:fs/promises");
  await unlink(partial);
  console.log(`PASS: backup snapshot completed; files=${files.length}; personal data was not printed`);
} catch (error) {
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code) ? error.code : "none";
  console.error(`Backup incomplete; preserve the partial snapshot for operator review. Phase: ${phase}; category: ${error.name ?? "unknown"}; code: ${code}.`);
  process.exitCode = 1;
}

