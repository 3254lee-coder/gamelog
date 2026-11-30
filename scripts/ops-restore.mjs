#!/usr/bin/env node
// Full snapshot restore rehearsal. This tool deliberately accepts loopback targets only.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { access, chmod, lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const startedMs = Date.now();
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const fail = (condition, message) => assert.ok(condition, message);
const snapshotArg = value("--snapshot");
const apiUrl = process.env.SUPABASE_URL;
const databaseUrl = process.env.SUPABASE_DB_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY;
const loopback = new Set(["127.0.0.1", "localhost"]);
const dockerClient = process.env.LT_RESTORE_DOCKER_CLIENT === "true";

fail(flag("--execute") && flag("--allow-loopback-test"), "restore requires --execute --allow-loopback-test");
fail(snapshotArg && apiUrl && databaseUrl && serviceKey && anonKey, "snapshot and local Supabase credentials are required");
const api = new URL(apiUrl);
const db = new URL(databaseUrl);
fail(loopback.has(api.hostname) && loopback.has(db.hostname), "restore is restricted to a loopback Supabase project");
const snapshotDir = await realpath(snapshotArg);
const directoryInfo = await lstat(snapshotArg);
fail(directoryInfo.isDirectory() && !directoryInfo.isSymbolicLink(), "snapshot must be a real directory, not a symlink");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const safeRelative = (relative) => {
  fail(typeof relative === "string" && relative.length > 0 && !relative.startsWith("/") && !relative.includes("\\"), "unsafe manifest path");
  const parts = relative.split("/");
  fail(parts.every((part) => part && part !== "." && part !== ".." && !part.includes(":")), "unsafe manifest path segment");
  const resolved = path.resolve(snapshotDir, ...parts);
  fail(resolved.startsWith(snapshotDir + path.sep), "manifest path escaped the snapshot directory");
  return resolved;
};
const assertNoSymlinkComponents = async (filePath) => {
  const relative = path.relative(snapshotDir, filePath);
  fail(relative && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative), "snapshot component escaped the snapshot directory");
  let current = snapshotDir;
  const segments = relative.split(path.sep);
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    current = path.join(current, segment);
    const info = await lstat(current);
    fail(!info.isSymbolicLink(), "snapshot path contains a symbolic link");
    if (index < segments.length - 1) fail(info.isDirectory(), "snapshot path has a non-directory parent component");
  }
};
const manifest = JSON.parse(await readFile(path.join(snapshotDir, "manifest.json"), "utf8"));
fail(manifest.format === "like-turtle-backup-v1" && Array.isArray(manifest.files), "unsupported or malformed snapshot manifest");
fail(manifest.files.length > 0 && new Set(manifest.files.map((file) => file.path)).size === manifest.files.length, "empty or duplicate snapshot file list");
const verifiedFiles = new Map();
for (const entry of manifest.files) {
  const filePath = safeRelative(entry.path);
  await assertNoSymlinkComponents(filePath);
  const info = await lstat(filePath);
  fail(info.isFile() && !info.isSymbolicLink(), `snapshot member is not a regular file: ${entry.path}`);
  const bytes = await readFile(filePath);
  fail(bytes.length === entry.bytes && digest(bytes) === entry.sha256, `snapshot integrity mismatch: ${entry.path}`);
  verifiedFiles.set(entry.path, bytes);
}
fail(verifiedFiles.has("public.dump") && verifiedFiles.has("managed-hooks.dump") && verifiedFiles.has("managed-hooks.list") && verifiedFiles.has("auth-users.json") && verifiedFiles.has("storage-manifest.json"), "snapshot is missing a required restore component");
try {
  await access(path.join(snapshotDir, "INCOMPLETE"));
  fail(false, "snapshot is marked INCOMPLETE");
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
const users = JSON.parse(verifiedFiles.get("auth-users.json").toString("utf8"));
const storage = JSON.parse(verifiedFiles.get("storage-manifest.json").toString("utf8"));
fail(Array.isArray(users) && Array.isArray(storage.buckets) && Array.isArray(storage.objects), "malformed Auth or Storage manifest");
for (const user of users) {
  user.email = typeof user.email === "string" && user.email.trim() ? user.email.trim() : null;
  user.phone = typeof user.phone === "string" && user.phone.trim() ? user.phone.trim() : null;
}
const ids = new Set();
for (const user of users) {
  fail(typeof user.id === "string" && /^[0-9a-f-]{36}$/i.test(user.id) && !ids.has(user.id), "invalid or duplicate Auth UUID in snapshot");
  ids.add(user.id);
}
const bucketMap = new Map();
for (const bucket of storage.buckets) {
  fail(typeof bucket.name === "string" && /^[a-z0-9][a-z0-9._-]{0,62}$/.test(bucket.name) && !bucketMap.has(bucket.name), "invalid or duplicate Storage bucket");
  bucketMap.set(bucket.name, bucket);
}
const objectMap = new Map();
for (const object of storage.objects) {
  safeRelative(`storage/${object.bucket}/${object.path}`);
  fail(bucketMap.has(object.bucket), `Storage object references an absent bucket: ${object.bucket}`);
  const key = `${object.bucket}/${object.path}`;
  fail(!objectMap.has(key), `duplicate Storage object: ${key}`);
  const bytes = verifiedFiles.get(`storage/${key}`);
  fail(bytes && bytes.length === object.bytes && digest(bytes) === object.sha256, `Storage object manifest mismatch: ${key}`);
  objectMap.set(key, object);
}
fail(objectMap.size === [...verifiedFiles.keys()].filter((name) => name.startsWith("storage/")).length, "unlisted Storage files exist in snapshot");

const admin = createClient(api.origin, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const existingUsers = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
assert.ifError(existingUsers.error);
fail(existingUsers.data.users.length === 0, "restore target must not contain Auth users");
const existingBuckets = await admin.storage.listBuckets();
assert.ifError(existingBuckets.error);
fail(existingBuckets.data.length === 0, "restore target must not contain Storage buckets");

const restoredPasswords = new Map();
for (const bucket of storage.buckets) {
  const result = await admin.storage.createBucket(bucket.name, {
    public: bucket.public,
    fileSizeLimit: bucket.file_size_limit ?? undefined,
    allowedMimeTypes: bucket.allowed_mime_types ?? undefined,
  });
  assert.ifError(result.error);
}
const dbPassword = decodeURIComponent(db.password);
const databaseName = decodeURIComponent(db.pathname.slice(1));
const pgEnv = { ...process.env, PGPASSWORD: dbPassword, PGSSLMODE: "disable" };
const run = (command, commandArgs, env, label = command) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.once("error", reject);
  child.once("exit", (code) => {
    if (code === 0) return resolve();
    const diagnostic = stderr.split(/\r?\n/)
      .filter((line) => /(?:pg_restore: error:|(?:ERROR|FATAL):)/i.test(line))
      .map((line) => line
        .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "[uuid]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
        .replace(/(?:DETAIL|CONTEXT|STATEMENT):.*$/i, "[details omitted]")
        .replace(/(invalid input syntax for type [^:]+:)\s*['\"][^'\"]*['\"]/i, "$1 [value omitted]"));
    reject(new Error(`${label} failed with exit ${code}${diagnostic.length ? `: ${diagnostic.join(" | ")}` : ""}`));
  });
});
const runCapture = (command, commandArgs, env) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: ["ignore", "pipe", "ignore"] });
  let output = "";
  child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk) => { output += chunk; });
  child.once("error", reject);
  child.once("exit", (code) => code === 0 ? resolve(output.trim()) : reject(new Error(`${command} verification failed with exit ${code}`)));
});
const targetCountQuery = "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not exists (select from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')";
const targetCountArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", targetCountQuery];
const targetState = await runCapture(dockerClient ? "docker" : "psql", dockerClient
  ? ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...targetCountArgs]
  : targetCountArgs, pgEnv);
fail(targetState === "0", "restore target must be a blank public schema without application or other user tables");
const sqlLiteral = (value) => value === null || value === undefined ? "NULL" : `'${String(value).replaceAll("'", "''")}'`;
const authRows = users.map((user) => {
  fail(Boolean(user.created_at && user.updated_at), "Auth snapshot lacks required timestamps");
  return `(${sqlLiteral(user.id)}::uuid,'authenticated','authenticated',${sqlLiteral(user.email)}::text,${sqlLiteral(user.phone)}::text,${sqlLiteral(user.email_confirmed_at)}::timestamptz,${sqlLiteral(user.phone_confirmed_at)}::timestamptz,${sqlLiteral(user.created_at)}::timestamptz,${sqlLiteral(user.updated_at)}::timestamptz,${sqlLiteral(JSON.stringify(user.app_metadata ?? {}))}::jsonb,${sqlLiteral(JSON.stringify(user.user_metadata ?? {}))}::jsonb,${Boolean(user.is_anonymous)})`;
});
const identityRows = users.filter((user) => user.email || user.phone).map((user) => {
  const provider = user.email ? "email" : "phone";
  const providerId = user.id;
  const identityData = user.email
    ? { sub: user.id, email: user.email, email_verified: Boolean(user.email_confirmed_at), phone_verified: false }
    : { sub: user.id, phone: user.phone, phone_verified: Boolean(user.phone_confirmed_at) };
  return `(${sqlLiteral(randomUUID())}::uuid,${sqlLiteral(user.id)}::uuid,${sqlLiteral(JSON.stringify(identityData))}::jsonb,${sqlLiteral(provider)},${sqlLiteral(providerId)},${sqlLiteral(user.created_at)}::timestamptz,${sqlLiteral(user.updated_at)}::timestamptz)`;
});
const authRestoreSql = [
  "BEGIN;",
  ...(authRows.length ? [`INSERT INTO auth.users(id,aud,role,email,phone,email_confirmed_at,phone_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,is_anonymous) VALUES ${authRows.join(",\n")};`] : []),
  ...(identityRows.length ? [`INSERT INTO auth.identities(id,user_id,identity_data,provider,provider_id,created_at,updated_at) VALUES ${identityRows.join(",\n")};`] : []),
  "COMMIT;",
].join("\n");
const authSqlDir = await mkdtemp(path.join(os.tmpdir(), "lt-auth-restore-"));
await chmod(authSqlDir, 0o700);
const authSqlPath = path.join(authSqlDir, "restore.sql");
await writeFile(authSqlPath, authRestoreSql, { mode: 0o600, flag: "wx" });
try {
  if (dockerClient) {
    await run("docker", ["run", "--rm", "--network", "host", "--volume", `${authSqlDir}:/auth`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-v", "ON_ERROR_STOP=1", "--file", "/auth/restore.sql"], pgEnv, "Auth UUID seed");
  } else {
    await run("psql", ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-v", "ON_ERROR_STOP=1", "--file", authSqlPath], pgEnv);
  }
} finally {
  await rm(authSqlDir, { recursive: true, force: true });
}
for (const user of users) {
  const password = `Restore-${randomUUID()}-Aa9!`;
  const updated = await admin.auth.admin.updateUserById(user.id, { password });
  assert.ifError(updated.error);
  fail(updated.data.user.id === user.id, "Auth Admin API did not retain the restored synthetic UUID");
  restoredPasswords.set(user.id, password);
}
const pgArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "--exit-on-error", "--no-owner", "/backup/public.dump"];
if (dockerClient) {
  const archiveDir = path.dirname(snapshotDir);
  const archiveName = path.basename(snapshotDir);
  await run("docker", ["run", "--rm", "--network", "host", "--volume", `${archiveDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_restore", ...pgArgs.map((arg) => arg === "/backup/public.dump" ? `/backup/${archiveName}/public.dump` : arg)], pgEnv, "public database restore");
  await run("docker", ["run", "--rm", "--network", "host", "--volume", `${archiveDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_restore", "--exit-on-error", "--no-owner", "--use-list", `/backup/${archiveName}/managed-hooks.list`, "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), `/backup/${archiveName}/managed-hooks.dump`], pgEnv, "managed Auth/Storage hook restore");
  const hookCounts = await runCapture("docker", ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", "select (select count(*) from pg_trigger where not tgisinternal and tgname in ('lt_finish_withdrawal','lt_deny_pending_auth_update','lt_check_photo_write','lt_deny_pending_photo_write'))::text || '|' || (select count(*) from pg_policies where schemaname='storage' and tablename='objects')::text"], pgEnv);
  const [triggerCount, storagePolicyCount] = hookCounts.split("|").map(Number);
  fail(triggerCount >= 4 && storagePolicyCount > 0, "restored managed Auth/Storage trigger or policy definitions are incomplete");
  await run("docker", ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-c", "NOTIFY pgrst, 'reload schema'"], pgEnv);
} else {
  await run("pg_restore", [...pgArgs.slice(0, -1), path.join(snapshotDir, "public.dump")], pgEnv);
  await run("pg_restore", ["--exit-on-error", "--no-owner", "--use-list", path.join(snapshotDir, "managed-hooks.list"), "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), path.join(snapshotDir, "managed-hooks.dump")], pgEnv);
  const hookCounts = await runCapture("psql", ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", "select (select count(*) from pg_trigger where not tgisinternal and tgname in ('lt_finish_withdrawal','lt_deny_pending_auth_update','lt_check_photo_write','lt_deny_pending_photo_write'))::text || '|' || (select count(*) from pg_policies where schemaname='storage' and tablename='objects')::text"], pgEnv);
  const [triggerCount, storagePolicyCount] = hookCounts.split("|").map(Number);
  fail(triggerCount >= 4 && storagePolicyCount > 0, "restored managed Auth/Storage trigger or policy definitions are incomplete");
  await run("psql", ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-c", "NOTIFY pgrst, 'reload schema'"], pgEnv);
}

const clientsByUser = new Map();
for (const user of users) {
  const password = restoredPasswords.get(user.id);
  const client = createClient(api.origin, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const credentials = user.email ? { email: user.email, password } : user.phone ? { phone: user.phone, password } : null;
  if (credentials) {
    const signedIn = await client.auth.signInWithPassword(credentials);
    assert.ifError(signedIn.error);
    clientsByUser.set(user.id, client);
  }
}
for (const [key, object] of objectMap) {
  const ownerId = object.path.split("/")[0];
  const ownerClient = clientsByUser.get(ownerId);
  fail(ownerClient, `Storage object does not belong to a restorable Auth user path: ${key}`);
  const bytes = verifiedFiles.get(`storage/${key}`);
  const uploaded = await ownerClient.storage.from(object.bucket).upload(object.path, bytes, {
    upsert: false,
    contentType: object.contentType || undefined,
    cacheControl: object.cacheControl || undefined,
  });
  assert.ifError(uploaded.error);
  const ownRead = await ownerClient.storage.from(object.bucket).download(object.path);
  assert.ifError(ownRead.error);
  fail(digest(Buffer.from(await ownRead.data.arrayBuffer())) === object.sha256, `restored owner cannot read their Storage object: ${key}`);
}

const expectedTables = ["reviews", "tortoise_comments", "tortoise_growth_records", "tortoise_notifications", "tortoise_pinned_posts", "tortoise_post_likes", "tortoise_posts", "tortoises"];
for (const table of expectedTables) {
  const result = await admin.from(table).select("*", { count: "exact", head: true });
  assert.ifError(result.error);
}
const [posts, comments, tortoises, growth] = await Promise.all([
  admin.from("tortoise_posts").select("id,author_id,image_paths"),
  admin.from("tortoise_comments").select("id,author_id,post_id,parent_id"),
  admin.from("tortoises").select("id,user_id,photo_path"),
  admin.from("tortoise_growth_records").select("id,user_id,tortoise_id,photo_path"),
]);
for (const result of [posts, comments, tortoises, growth]) assert.ifError(result.error);
const exists = (bucket, name) => objectMap.has(`${bucket}/${name}`);
for (const post of posts.data) {
  fail(ids.has(post.author_id), "post author is missing from restored Auth UUID set");
  for (const name of post.image_paths ?? []) fail(exists("tortoise-post-images", name), "post image path is absent from restored Storage objects");
}
for (const comment of comments.data) {
  fail(comment.author_id === null || ids.has(comment.author_id), "comment author is missing from restored Auth UUID set");
}
for (const turtle of tortoises.data) {
  fail(ids.has(turtle.user_id), "tortoise owner is missing from restored Auth UUID set");
  if (turtle.photo_path) fail(exists("tortoise-growth-photos", turtle.photo_path) || exists("tortoise-post-images", turtle.photo_path), "tortoise photo path is absent from Storage");
}
for (const record of growth.data) {
  fail(ids.has(record.user_id), "growth-record owner is missing from restored Auth UUID set");
  if (record.photo_path) fail(exists("tortoise-growth-photos", record.photo_path), "growth photo path is absent from Storage");
}
for (const [key, object] of objectMap) {
  const downloaded = await admin.storage.from(object.bucket).download(object.path);
  assert.ifError(downloaded.error);
  fail(digest(Buffer.from(await downloaded.data.arrayBuffer())) === object.sha256, `restored Storage bytes differ: ${key}`);
}
if (users.length > 1 && objectMap.size) {
  const other = [...clientsByUser.entries()].find(([id]) => id !== [...objectMap.keys()].map((key) => objectMap.get(key).path.split("/")[0])[0]);
  const firstObject = objectMap.values().next().value;
  if (other && firstObject) {
    const owner = firstObject.path.split("/")[0];
    const attempt = await other[1].storage.from(firstObject.bucket).list(owner, { limit: 100 });
    fail(!attempt.data?.some((entry) => `${owner}/${entry.name}` === firstObject.path), "non-owner Auth session can list another member's restored Storage object");
  }
}
const restoredAuth = [];
for (let page = 1; ; page++) {
  const result = await admin.auth.admin.listUsers({ page, perPage: 500 });
  assert.ifError(result.error);
  restoredAuth.push(...result.data.users);
  if (result.data.users.length < 500) break;
}
fail(restoredAuth.length === users.length && users.every((user) => restoredAuth.some((row) => row.id === user.id)), "restored Auth UUID inventory differs from snapshot");
if (users.length) {
  const first = users.find((user) => user.email && restoredPasswords.has(user.id));
  if (first) {
    const authClient = createClient(api.origin, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await authClient.auth.signInWithPassword({ email: first.email, password: restoredPasswords.get(first.id) });
    assert.ifError(signedIn.error);
    fail(signedIn.data.user.id === first.id, "restored synthetic Auth user could not sign in");
    const reset = await admin.auth.admin.generateLink({ type: "recovery", email: first.email });
    assert.ifError(reset.error);
    fail(Boolean(reset.data.properties?.hashed_token), "password reset link was not generated by local Auth API");
  }
}
console.log(`PASS: captured synthetic snapshot components restored; users=${users.length}; objects=${objectMap.size}; tables=${expectedTables.length}; public database RLS/grants/RPC, selected Auth/Storage triggers, Storage policies, data links and bytes verified; durationMs=${Date.now() - startedMs}`);
console.log("NOTE: Auth password hashes, external-provider identities, MFA factors, signing keys, sessions and project settings are not captured; password reset and managed-service reconfiguration are required after recovery.");
