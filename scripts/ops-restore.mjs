#!/usr/bin/env node
// Full snapshot restore rehearsal. This tool deliberately accepts loopback targets only.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { access, lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createWithdrawalJournal, withdrawalJournalBucket } from "../lib/withdrawal-journal.mjs";
import { processVerifiedWithdrawal } from "../lib/withdrawal-runner.mjs";
import { assertLedgerOutsideRoot, assertLedgerOutsideSnapshot, assertWitnessIndependent, assertWitnessMatchesLedger, parseLedgerKey, readTombstoneLedger } from "../lib/withdrawal-tombstones.mjs";
import { publicCatalogTablesSql, verifyPublicArchiveTables } from "./ops-backup-data.mjs";

const args = process.argv.slice(2);
const startedMs = Date.now();
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const fail = (condition, message) => assert.ok(condition, message);
const snapshotArg = value("--snapshot");
const ledgerArg = value("--withdrawal-ledger");
const headArg = value("--withdrawal-head");
const witnessArg = value("--withdrawal-witness");
const recoveryArg = value("--withdrawal-recovery-export");
const backupRootArg = value("--backup-root");
const apiUrl = process.env.SUPABASE_URL;
const databaseUrl = process.env.SUPABASE_DB_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY;
const ledgerKeyText = process.env.WITHDRAWAL_TOMBSTONE_KEY;
const loopback = new Set(["127.0.0.1", "localhost"]);
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dockerClient = process.env.LT_RESTORE_DOCKER_CLIENT === "true";

fail(flag("--execute") && flag("--allow-loopback-test"), "restore requires --execute --allow-loopback-test");
fail(snapshotArg && backupRootArg && apiUrl && databaseUrl && serviceKey && anonKey && ledgerKeyText, "snapshot, backup root, withdrawal key and local Supabase credentials are required");
fail(recoveryArg ? !ledgerArg && !headArg && !witnessArg : ledgerArg && headArg && witnessArg, "provide a withdrawal recovery export or the legacy ledger, checkpoint and witness");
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
if (manifest.withdrawalRecovery !== undefined || process.env.WITHDRAWAL_PROCESSING_MODE === "storage-journal") {
  fail((manifest.withdrawalRecovery === undefined || manifest.withdrawalRecovery === "storage-journal") && recoveryArg,
    "a confirmed current withdrawal recovery export is required for this snapshot");
}
const ledgerKey = parseLedgerKey(ledgerKeyText);
let ledger;
let withdrawalEntryCount;
if (recoveryArg) {
  const recoveryPath = await assertLedgerOutsideSnapshot(recoveryArg, snapshotDir);
  await assertLedgerOutsideRoot(recoveryPath, backupRootArg);
  const info = await lstat(recoveryPath);
  fail(info.isFile() && info.size <= 1024 * 1024, "withdrawal recovery export is invalid");
  const journal = createWithdrawalJournal(null, manifest.projectRef, process.env.WITHDRAWAL_JOURNAL_GENERATION, ledgerKey);
  ledger = journal.verifyRecovery(await readFile(recoveryPath, "utf8"), process.env.WITHDRAWAL_EXPECTED_REVISION);
  withdrawalEntryCount = ledger.count;
} else {
  const ledgerPath = await assertLedgerOutsideSnapshot(ledgerArg, snapshotDir);
  const headPath = await assertLedgerOutsideSnapshot(headArg, snapshotDir);
  const witnessPath = await assertLedgerOutsideSnapshot(witnessArg, snapshotDir);
  fail(headPath !== ledgerPath && witnessPath !== ledgerPath && witnessPath !== headPath, "withdrawal ledger, head anchor, and witness must be separate files");
  await assertLedgerOutsideRoot(ledgerPath, backupRootArg);
  await assertLedgerOutsideRoot(headPath, backupRootArg);
  await assertLedgerOutsideRoot(witnessPath, backupRootArg);
  await assertWitnessIndependent(witnessPath, ledgerPath, headPath, backupRootArg);
  ledger = await readTombstoneLedger(ledgerPath, ledgerKey, manifest.projectRef, headPath);
  await assertWitnessMatchesLedger(witnessPath, ledger, ledgerKey, manifest.projectRef);
  withdrawalEntryCount = ledger.entries.length;
}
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
fail(verifiedFiles.has("public.dump") && verifiedFiles.has("public.list") && verifiedFiles.has("managed-hooks.dump") && verifiedFiles.has("managed-hooks.list") && verifiedFiles.has("managed-hooks-preupload.list") && verifiedFiles.has("managed-hooks-deferred.list") && verifiedFiles.has("auth-users.json") && verifiedFiles.has("storage-manifest.json"), "snapshot is missing a required restore component");
const fullHookEntries = verifiedFiles.get("managed-hooks.list").toString("utf8").split(/\r?\n/).filter((line) => /^\d+;/.test(line));
const preUploadHookEntries = verifiedFiles.get("managed-hooks-preupload.list").toString("utf8").split(/\r?\n/).filter((line) => /^\d+;/.test(line));
const deferredGuardEntries = verifiedFiles.get("managed-hooks-deferred.list").toString("utf8").split(/\r?\n/).filter((line) => /^\d+;/.test(line));
const partitionedHookEntries = [...preUploadHookEntries, ...deferredGuardEntries];
fail(partitionedHookEntries.length === fullHookEntries.length
  && new Set(partitionedHookEntries).size === fullHookEntries.length
  && fullHookEntries.every((line) => partitionedHookEntries.includes(line)),
"managed Auth/Storage restore phases do not partition the complete hook inventory");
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
const withdrawnUsers = users.filter((user) => ledger.contains(user.id));
const activeSnapshotUsers = users.filter((user) => !ledger.contains(user.id));
const bucketMap = new Map();
for (const bucket of storage.buckets) {
  fail(typeof bucket.name === "string" && /^[a-z0-9][a-z0-9._-]{0,62}$/.test(bucket.name) && !bucketMap.has(bucket.name), "invalid or duplicate Storage bucket");
  fail(bucket.name !== withdrawalJournalBucket, "application backup contains the excluded withdrawal journal bucket");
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
const dbPassword = decodeURIComponent(db.password);
const databaseName = decodeURIComponent(db.pathname.slice(1));
const pgEnv = { ...process.env, PGPASSWORD: dbPassword, PGSSLMODE: "disable" };
const run = (command, commandArgs, env, label = command) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  let stdout = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.once("error", reject);
  child.once("close", (code) => {
    if (code === 0) return resolve();
    const diagnostic = `${stderr}\n${stdout}`.split(/\r?\n/)
      .filter((line) => /(?:pg_restore:.*(?:error|failed|could not|connection)|(?:ERROR|FATAL):|docker:.*(?:error|failed))/i.test(line))
      .map((line) => line
        .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "[uuid]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
        .replace(/(?:DETAIL|CONTEXT|STATEMENT):.*$/i, "[details omitted]")
        .replace(/relation\s+(?:\x22[^\x22]+\x22|\x27[^\x27]+\x27)/gi, "relation [object]")
        .replace(/(invalid input syntax for type [^:]+:)\s*['\"][^'\"]*['\"]/i, "$1 [value omitted]"));
    const stages = `${stderr}\n${stdout}`.split(/\r?\n/)
      .filter((line) => /^pg_restore:/i.test(line))
      .map((line) => /creating schema/i.test(line) ? "schema" : /creating table data|processing data/i.test(line) ? "table-data" : /creating table/i.test(line) ? "table" : /creating (?:index|constraint)/i.test(line) ? "index-or-constraint" : /creating (?:function|trigger|policy)/i.test(line) ? "function-trigger-policy" : /connecting/i.test(line) ? "connect" : "other")
      .slice(-12);
    const safeOutput = (stderr + "\n" + stdout).split(/\r?\n/).filter(Boolean).slice(-3).map((line) => line
      .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "[uuid]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:DETAIL|CONTEXT|STATEMENT):.*$/i, "[details omitted]")
      .replace(/\/(?:home|tmp|var)\/\S+/g, "[path]")
      .replace(/\x27[^\x27]{0,200}\x27|\x22[^\x22]{0,200}\x22/g, "[value omitted]"));
    const detail = (diagnostic.length ? diagnostic.join(" | ") : safeOutput.join(" | ") || "stdoutBytes=" + Buffer.byteLength(stdout) + " stderrBytes=" + Buffer.byteLength(stderr)) + " stages=" + (stages.join(",") || "none");
    reject(new Error(`${label} failed with exit ${code}: ${detail}`));
  });
});
const runCapture = (command, commandArgs, env, label = command) => new Promise((resolve, reject) => {
  const child = spawn(command, commandArgs, { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  let stderr = "";
  child.stdout.setEncoding("utf8"); child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8"); child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.once("error", reject);
  child.once("close", (code) => {
    if (code === 0) return resolve(output.trim());
    const safeError = stderr.split(/\r?\n/)
      .filter((line) => /^(?:ERROR|FATAL|WARNING):/i.test(line.trim()))
      .slice(-2)
      .map((line) => line
        .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "[uuid]")
        .replace(/(?:DETAIL|CONTEXT|STATEMENT):.*$/i, "[details omitted]")
        .replace(/relation\s+(?:\x22[^\x22]+\x22|\x27[^\x27]+\x27)/gi, "relation [object]")
        .replace(/\x22[^\x22]{1,100}\x22/g, "[identifier]"));
    reject(new Error(`${label} verification failed with exit ${code}${safeError.length ? `: ${safeError.join(" | ")}` : ""}`));
  });
});
const targetCountQuery = "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not exists (select from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')";
const targetCountArgs = ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", targetCountQuery];
const targetState = await runCapture(dockerClient ? "docker" : "psql", dockerClient
  ? ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...targetCountArgs]
  : targetCountArgs, pgEnv, "restore target catalog verification");
fail(targetState === "0", "restore target must be a blank public schema without application or other user tables");
const archivePath = path.join(snapshotDir, "public.dump");
const archiveList = await runCapture(dockerClient ? "docker" : "pg_restore", dockerClient
  ? ["run", "--rm", "--network", "none", "--volume", `${snapshotDir}:/backup:ro`, "postgres:17", "pg_restore", "--list", "/backup/public.dump"]
  : ["--list", archivePath], pgEnv, "public archive catalog");
const publicTables = verifyPublicArchiveTables(archiveList, verifiedFiles.get("public.list").toString("utf8"), manifest.publicTables);
const hasReviews = publicTables.includes("reviews");
fail(manifest.schemaStage !== "pre-001" || hasReviews, "pre-001 snapshots must include the original reviews table");

for (const bucket of storage.buckets) {
  const result = await admin.storage.createBucket(bucket.name, {
    public: bucket.public,
    fileSizeLimit: bucket.file_size_limit ?? undefined,
    allowedMimeTypes: bucket.allowed_mime_types ?? undefined,
  });
  assert.ifError(result.error);
}

for (const user of users) {
  fail(Boolean(user.created_at && user.updated_at), "Auth snapshot lacks required timestamps");
  const password = `Restore-${randomUUID()}-Aa!`;
  const attrs = {
    id: user.id,
    password,
    user_metadata: user.user_metadata ?? {},
    email_confirm: Boolean(user.email_confirmed_at),
    phone_confirm: Boolean(user.phone_confirmed_at),
    is_anonymous: Boolean(user.is_anonymous),
  };
  if (user.email) attrs.email = user.email;
  if (user.phone) attrs.phone = user.phone;
  const created = await admin.auth.admin.createUser(attrs);
  assert.ifError(created.error);
  fail(created.data.user.id === user.id, "Auth Admin API did not retain the restored synthetic UUID");
  restoredPasswords.set(user.id, password);
}
const pgArgs = ["--verbose", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "--exit-on-error", "--no-owner", "--use-list", "/backup/public.list", "/backup/public.dump"];
if (dockerClient) {
  const archiveDir = path.dirname(snapshotDir);
  const archiveName = path.basename(snapshotDir);
  await run("docker", ["run", "--rm", "--network", "host", "--volume", `${archiveDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_restore", ...pgArgs.map((arg) => arg === "/backup/public.list" ? `/backup/${archiveName}/public.list` : arg === "/backup/public.dump" ? `/backup/${archiveName}/public.dump` : arg)], pgEnv, "public database restore");
  await run("docker", ["run", "--rm", "--network", "host", "--volume", `${archiveDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_restore", "--exit-on-error", "--no-owner", "--use-list", `/backup/${archiveName}/managed-hooks-preupload.list`, "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), `/backup/${archiveName}/managed-hooks.dump`], pgEnv, "managed Auth/Storage policy restore");
} else {
  await run("pg_restore", [...pgArgs.slice(0, -3), "--use-list", path.join(snapshotDir, "public.list"), path.join(snapshotDir, "public.dump")], pgEnv);
  await run("pg_restore", ["--exit-on-error", "--no-owner", "--use-list", path.join(snapshotDir, "managed-hooks-preupload.list"), "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), path.join(snapshotDir, "managed-hooks.dump")], pgEnv, "managed Auth/Storage policy restore");
}

const clientsByUser = new Map();
const storageOwnerIds = new Set([...objectMap.values()].map((object) => object.path.split("/")[0]));
for (const user of users) {
  const confirmed = user.email ? user.email_confirmed_at : user.phone_confirmed_at;
  // An unconfirmed account without a Storage upload needs no owner session.
  if (!confirmed && !storageOwnerIds.has(user.id)) continue;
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
  // Backups may contain unfinished uploads that intentionally have no public
  // post link and are therefore unreadable under the private-image RLS policy.
  // The restore service verifies every object's bytes; member access is tested
  // separately for linked images in the isolated API suite.
  const restoredObject = await admin.storage.from(object.bucket).download(object.path);
  assert.ifError(restoredObject.error);
  fail(digest(Buffer.from(await restoredObject.data.arrayBuffer())) === object.sha256, `restored Storage bytes differ: ${object.bucket}`);
}

const expectedTables = ["tortoise_comments", "tortoise_growth_records", "tortoise_notifications", "tortoise_pinned_posts", "tortoise_post_likes", "tortoise_posts", "tortoises"];
if (hasReviews) expectedTables.push("reviews");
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
  fail(post.author_id === null || ids.has(post.author_id), "post author is missing from restored Auth UUID set");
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
  const owner = object.path.split("/")[0];
  if (uuidPattern.test(owner) && ledger.contains(owner)) continue;
  const downloaded = await admin.storage.from(object.bucket).download(object.path);
  assert.ifError(downloaded.error);
  fail(digest(Buffer.from(await downloaded.data.arrayBuffer())) === object.sha256, `restored Storage bytes differ: ${key}`);
}

const deferredListPath = path.join(snapshotDir, "managed-hooks-deferred.list");
if (dockerClient) {
  const archiveDir = path.dirname(snapshotDir);
  const archiveName = path.basename(snapshotDir);
  await run("docker", ["run", "--rm", "--network", "host", "--volume", `${archiveDir}:/backup`, "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "pg_restore", "--exit-on-error", "--no-owner", "--use-list", `/backup/${archiveName}/managed-hooks-deferred.list`, "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), `/backup/${archiveName}/managed-hooks.dump`], pgEnv, "deferred withdrawal guard restore");
} else {
  await run("pg_restore", ["--exit-on-error", "--no-owner", "--use-list", deferredListPath, "--dbname", databaseName, "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), path.join(snapshotDir, "managed-hooks.dump")], pgEnv, "deferred withdrawal guard restore");
}
const runRestoreSql = (sql, label) => {
  const args = ["--host", db.hostname, "--port", db.port || "5432", "--username",
    decodeURIComponent(db.username), "--dbname", databaseName, "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", sql];
  return runCapture(dockerClient ? "docker" : "psql", dockerClient
    ? ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", ...args]
    : args, pgEnv, label);
};
const restoredCatalog = await runRestoreSql(publicCatalogTablesSql, "restored public table catalog");
assert.deepEqual(JSON.parse(restoredCatalog).sort(), publicTables, "restored public catalog differs from dump");
if (manifest.schemaStage === "pre-001") {
  // This tool operates only on the blank loopback restore target. Upgrade the
  // recovered baseline before checking grants and replaying current deletions.
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migrations = (await readdir(directory)).filter(name => /^0\d\d_.*\.sql$/.test(name)).sort();
  fail(migrations.length === 19 && migrations.every((name, index) =>
    Number(name.slice(0, 3)) === index + 1), "review the baseline upgrade sequence before restoring");
  for (const name of migrations) {
    await runRestoreSql(await readFile(new URL(name, directory), "utf8"), "isolated baseline upgrade " + name.slice(0, 3));
  }
}
const hookCounts = await runCapture(dockerClient ? "docker" : "psql", dockerClient
  ? ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", "select (select count(*) from pg_trigger where not tgisinternal and tgname in ('lt_finish_withdrawal','lt_deny_pending_auth_update','lt_check_photo_write','lt_deny_pending_photo_write'))::text || '|' || (select count(*) from pg_policies where schemaname='storage' and tablename='objects')::text || '|' || (select (has_table_privilege('anon','public.tortoise_posts','SELECT') and has_table_privilege('authenticated','public.tortoise_posts','SELECT') and has_table_privilege('authenticated','public.tortoise_posts','INSERT') and has_table_privilege('authenticated','public.tortoise_posts','UPDATE') and has_table_privilege('authenticated','public.tortoise_posts','DELETE'))::text)"]
  : ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-XAt", "-c", "select (select count(*) from pg_trigger where not tgisinternal and tgname in ('lt_finish_withdrawal','lt_deny_pending_auth_update','lt_check_photo_write','lt_deny_pending_photo_write'))::text || '|' || (select count(*) from pg_policies where schemaname='storage' and tablename='objects')::text || '|' || (select (has_table_privilege('anon','public.tortoise_posts','SELECT') and has_table_privilege('authenticated','public.tortoise_posts','SELECT') and has_table_privilege('authenticated','public.tortoise_posts','INSERT') and has_table_privilege('authenticated','public.tortoise_posts','UPDATE') and has_table_privilege('authenticated','public.tortoise_posts','DELETE'))::text)"], pgEnv, "restored Auth/Storage and public grant verification");
const [triggerCount, storagePolicyCount, publicPostGrants] = hookCounts.split("|");
fail(Number(triggerCount) >= 4 && Number(storagePolicyCount) > 0 && publicPostGrants === "true", "restored managed Auth/Storage triggers, policies, or representative API grants are incomplete");
await run(dockerClient ? "docker" : "psql", dockerClient
  ? ["run", "--rm", "--network", "host", "--env", "PGPASSWORD", "--env", "PGSSLMODE", "postgres:17", "psql", "--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-c", "NOTIFY pgrst, 'reload schema'"]
  : ["--host", db.hostname, "--port", db.port || "5432", "--username", decodeURIComponent(db.username), "--dbname", databaseName, "-X", "-c", "NOTIFY pgrst, 'reload schema'"], pgEnv);

// Do not expose a recovered project until withdrawals newer than the snapshot
// have been re-applied through the same Storage/Auth APIs as normal processing.
if (withdrawnUsers.length) {
  const withdrawnIds = new Set(withdrawnUsers.map((user) => user.id));
  // Old snapshots can contain the earlier anonymising function. Install the
  // current policy on the isolated restore before replaying any deletion.
  const installed = await runRestoreSql("select position('unlinked member photo needs review' in pg_get_functiondef('public.lt_prepare_withdrawal(uuid)'::regprocedure)) > 0", "withdrawal policy version");
  if (installed !== "t") {
    const migration = await readFile(new URL("../supabase/migrations/019_complete_withdrawal.sql", import.meta.url), "utf8");
    await runRestoreSql(migration, "restore current withdrawal policy");
  }
  for (const id of withdrawnIds) fail(uuidPattern.test(id), "invalid recovery member UUID");
  const memberList = [...withdrawnIds].map(id => "'" + id + "'::uuid").join(",");
  // Compare the entire independent ID set before and after, without API pagination.
  const independentGraph = `with recursive removed(id) as (
    select c.id from public.tortoise_comments c where c.author_id in (${memberList})
      or exists(select from public.tortoise_posts p where p.id=c.post_id and p.author_id in (${memberList}))
    union select c.id from public.tortoise_comments c join removed r on c.parent_id=r.id
  ) select md5(coalesce(string_agg(item, ',' order by item),''))
    from (select 'p'||id as item from public.tortoise_posts
            where author_id is null or author_id not in (${memberList})
          union all select 'c'||id from public.tortoise_comments
            where id not in (select id from removed)) surviving`;
  const expectedGraph = await runRestoreSql(independentGraph, "expected independent discussion");
  const preservedObjects = [...objectMap.values()].filter((object) => {
    const owner = object.path.split("/")[0];
    return !uuidPattern.test(owner) || !withdrawnIds.has(owner);
  });
  const requests = await admin.from("lt_withdrawals").select("owner_id").in("owner_id", [...withdrawnIds]);
  assert.ifError(requests.error);
  const requested = new Set((requests.data ?? []).map((row) => row.owner_id));
  const missingRequests = [...withdrawnIds].filter((id) => !requested.has(id));
  if (missingRequests.length) {
    const inserted = await admin.from("lt_withdrawals").insert(missingRequests.map((owner_id) => ({ owner_id })));
    assert.ifError(inserted.error);
  }
  for (const member of withdrawnUsers) await processVerifiedWithdrawal(admin, member.id);

  const authAfterReplay = await admin.auth.admin.listUsers({ page: 1, perPage: 500 });
  assert.ifError(authAfterReplay.error);
  fail(withdrawnUsers.every((user) => !authAfterReplay.data.users.some((row) => row.id === user.id)), "withdrawn account was recreated from an older snapshot");
  const restoredGraph = await runRestoreSql("select md5(coalesce(string_agg(item, ',' order by item),'')) from (select 'p'||id as item from public.tortoise_posts union all select 'c'||id from public.tortoise_comments) actual", "replayed discussion");
  fail(restoredGraph === expectedGraph, "restored discussion differs from expected independent posts and replies");
  for (const object of objectMap.values()) {
    const owner = object.path.split("/")[0];
    if (!uuidPattern.test(owner) || !withdrawnIds.has(owner)) continue;
    const result = await admin.storage.from(object.bucket).download(object.path);
    fail(Boolean(result.error), "withdrawn member photo remained after replay");
  }
  for (const object of preservedObjects) {
    const result = await admin.storage.from(object.bucket).download(object.path);
    assert.ifError(result.error);
    fail(digest(Buffer.from(await result.data.arrayBuffer())) === object.sha256, "another member's photo changed during withdrawal replay");
  }
  const privateData = await Promise.all([
    admin.from("tortoise_growth_records").select("id", { count: "exact", head: true }).in("user_id", [...withdrawnIds]),
    admin.from("tortoises").select("id", { count: "exact", head: true }).in("user_id", [...withdrawnIds]),
    admin.from("tortoise_post_likes").select("post_id", { count: "exact", head: true }).in("user_id", [...withdrawnIds]),
    ...(hasReviews
      ? [admin.from("reviews").select("id", { count: "exact", head: true }).in("user_id", [...withdrawnIds])]
      : []),
  ]);
  for (const result of privateData) { assert.ifError(result.error); fail(result.count === 0, "private or cascading member data survived withdrawal replay"); }
}

const pendingResult = await admin.from("lt_withdrawals").select("owner_id").not("started_at", "is", null);
assert.ifError(pendingResult.error);
const pendingIds = new Set((pendingResult.data ?? []).map((row) => row.owner_id));
for (const userId of pendingIds) {
  const user = users.find((row) => row.id === userId);
  const client = clientsByUser.get(userId);
  if (!user || !client) continue;
  const credentials = user.email ? { email: user.email, password: restoredPasswords.get(userId) }
    : user.phone ? { phone: user.phone, password: restoredPasswords.get(userId) } : null;
  if (credentials) {
    const fresh = createClient(api.origin, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const deniedLogin = await fresh.auth.signInWithPassword(credentials);
    fail(Boolean(deniedLogin.error), "pending withdrawal account could sign in after full restore");
  }
  const deniedWrite = await client.from("tortoise_posts").insert({
    author_id: userId, category: "free", title: "복원 보호 점검", content: "복원 격리환경 합성 쓰기 차단 검사"
  });
  fail(Boolean(deniedWrite.error), "pending withdrawal account could write after full restore");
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
fail(restoredAuth.length === activeSnapshotUsers.length && activeSnapshotUsers.every((user) => restoredAuth.some((row) => row.id === user.id)), "restored Auth UUID inventory differs from snapshot and withdrawal ledger");
fail(activeSnapshotUsers.every((user) => {
  const row = restoredAuth.find(({ id }) => id === user.id);
  return Boolean(row.email_confirmed_at) === Boolean(user.email_confirmed_at)
    && Boolean(row.phone_confirmed_at) === Boolean(user.phone_confirmed_at);
}), "restored Auth confirmation states differ from snapshot");
if (activeSnapshotUsers.length) {
  const first = activeSnapshotUsers.find((user) => user.email && user.email_confirmed_at
    && !pendingIds.has(user.id) && restoredPasswords.has(user.id));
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
console.log(`PASS: captured snapshot components restored; users=${restoredAuth.length}; withdrawalLedgerEntries=${withdrawalEntryCount}; replayedWithdrawals=${withdrawnUsers.length}; objects=${objectMap.size}; tables=${expectedTables.length}; public database RLS/grants/RPC, selected Auth/Storage triggers, Storage policies, data links and bytes verified; durationMs=${Date.now() - startedMs}`);
console.log("NOTE: Auth password hashes, external-provider identities, MFA factors, signing keys, sessions and project settings are not captured; password reset and managed-service reconfiguration are required after recovery.");
