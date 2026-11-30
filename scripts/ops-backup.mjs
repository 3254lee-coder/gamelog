#!/usr/bin/env node
// Read-only Supabase snapshot exporter. Production mode requires explicit project
// confirmation and a BitLocker-protected Windows volume. CI may opt into loopback only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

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
  assert.equal(db.hostname, `db.${ref}.supabase.co`, "use the matching direct database host");
  assert.equal(confirmedRef, ref, "production export requires --confirm-project-ref <same-ref>");
  assert.ok(serviceKey, "SUPABASE_SERVICE_ROLE_KEY is required");
}
if (!execute) {
  console.log(JSON.stringify({ mode: "plan-only", projectRef: ref, loopback: isLoopback, root, includes: ["public schema/data dump", "Auth user manifest", "Storage bucket settings and object bytes", "SHA-256 file manifest"] }));
  process.exit(0);
}
const pgDumpCheck = dockerTestClient ? null : spawnSync("pg_dump", ["--version"], { stdio: "ignore" });
if (!dockerTestClient) assert.equal(pgDumpCheck.status, 0, "pg_dump is required; install a compatible PostgreSQL client before exporting");
if (!isLoopback) {
  assert.equal(process.platform, "win32", "production export is currently restricted to Windows");
  const volume = path.parse(path.resolve(root)).root;
  const check = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$v=Get-BitLockerVolume -MountPoint $env:LT_BACKUP_VOLUME -ErrorAction Stop; if ($v.ProtectionStatus -ne 'On' -or $v.VolumeStatus -ne 'FullyEncrypted') { exit 1 }"], {
    env: { ...process.env, LT_BACKUP_VOLUME: volume }, stdio: "ignore",
  });
  const code = await new Promise((resolve, reject) => {
    check.once("error", reject); check.once("exit", resolve);
  });
  assert.equal(code, 0, "BACKUP_ROOT must be on a fully encrypted BitLocker volume");
}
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
const run = (command, commandArgs, env) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: "ignore" });
  child.once("error", reject);
  child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} failed with exit ${code}`)));
});
try {
  const pgpass = decodeURIComponent(db.password);
  const dbName = decodeURIComponent(db.pathname.slice(1));
  const dumpPath = path.join(snapshotDir, "public.dump");
  const dbEnv = { ...process.env, PGPASSWORD: pgpass, PGSSLMODE: isLoopback ? "disable" : "require" };
  const dumpArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", dbName, "--format=custom", "--schema=public", "--schema=supabase_migrations", "--no-owner", "--no-acl", "--file", dockerTestClient ? "/backup/public.dump" : dumpPath];
  if (dockerTestClient) {
    assert.ok(isLoopback, "containerized pg_dump is allowed only against loopback");
    await run("docker", ["run", "--rm", "--network", "host", "--volume", `${snapshotDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_dump", ...dumpArgs], dbEnv);
  } else {
    await run("pg_dump", dumpArgs, dbEnv);
  }
  const files = [{ path: "public.dump", bytes: (await stat(dumpPath)).size, sha256: await digestFile(dumpPath) }];
  {
    const admin = createClient(api.origin, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const allUsers = [];
    for (let page = 1; ; page++) {
      const result = await admin.auth.admin.listUsers({ page, perPage: 500 });
      assert.ifError(result.error);
      const batch = result.data.users;
      allUsers.push(...batch.map((u) => ({
        id: u.id, email: u.email ?? null, phone: u.phone ?? null,
        email_confirmed_at: u.email_confirmed_at ?? null,
        phone_confirmed_at: u.phone_confirmed_at ?? null,
        created_at: u.created_at, updated_at: u.updated_at,
        app_metadata: u.app_metadata, user_metadata: u.user_metadata,
      })));
      if (batch.length < 500) break;
    }
    const authPath = path.join(snapshotDir, "auth-users.json");
    await writeFile(authPath, JSON.stringify(allUsers), { mode: 0o600, flag: "wx" });
    files.push({ path: "auth-users.json", bytes: (await stat(authPath)).size, sha256: await digestFile(authPath) });
    const bucketsResult = await admin.storage.listBuckets();
    assert.ifError(bucketsResult.error);
    const buckets = bucketsResult.data.map(({ id, name, public: isPublic, file_size_limit, allowed_mime_types }) => ({ id, name, public: isPublic, file_size_limit, allowed_mime_types }));
    const objectManifest = [];
    const safeObjectPath = (bucket, name) => {
      const segments = [bucket, ...name.split("/")];
      assert.ok(segments.every((part) => part && part !== "." && part !== ".." && !part.includes("\\") && !part.includes(":")), "unsafe Storage object path");
      const resolved = path.resolve(snapshotDir, "storage", ...segments);
      assert.ok(resolved.startsWith(path.resolve(snapshotDir, "storage") + path.sep), "Storage path escaped backup root");
      return resolved;
    };
    for (const bucket of buckets) {
      const walk = async (prefix = "") => {
        for (let offset = 0; ; offset += 100) {
          const listed = await admin.storage.from(bucket.name).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
          assert.ifError(listed.error);
          for (const entry of listed.data) {
            const name = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (!entry.id && !entry.metadata) { await walk(name); continue; }
            const downloaded = await admin.storage.from(bucket.name).download(name);
            assert.ifError(downloaded.error);
            const localPath = safeObjectPath(bucket.name, name);
            await mkdir(path.dirname(localPath), { recursive: true, mode: 0o700 });
            const bytes = Buffer.from(await downloaded.data.arrayBuffer());
            await writeFile(localPath, bytes, { mode: 0o600, flag: "wx" });
            const sha256 = createHash("sha256").update(bytes).digest("hex");
            const relative = path.relative(snapshotDir, localPath).split(path.sep).join("/");
            files.push({ path: relative, bytes: bytes.length, sha256 });
            objectManifest.push({ bucket: bucket.name, path: name, bytes: bytes.length, sha256 });
          }
          if (listed.data.length < 100) break;
        }
      };
      await walk();
    }
    const storagePath = path.join(snapshotDir, "storage-manifest.json");
    await writeFile(storagePath, JSON.stringify({ buckets, objects: objectManifest }), { mode: 0o600, flag: "wx" });
    files.push({ path: "storage-manifest.json", bytes: (await stat(storagePath)).size, sha256: await digestFile(storagePath) });
  }
  const manifest = { format: "like-turtle-backup-v1", projectRef: ref, startedAt, finishedAt: new Date().toISOString(), consistency: "DB dump is transaction-consistent; Auth/Storage exports are API snapshots and may span concurrent changes.", files };
  await writeFile(path.join(snapshotDir, "manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600, flag: "wx" });
  const { unlink } = await import("node:fs/promises");
  await unlink(partial);
  console.log(`PASS: backup snapshot completed; files=${files.length}; personal data was not printed`);
} catch (error) {
  console.error(`Backup incomplete; preserve the partial snapshot for operator review. Error category: ${error.name ?? "unknown"}.`);
  process.exitCode = 1;
}
