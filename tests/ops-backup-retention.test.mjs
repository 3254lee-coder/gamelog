import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inspectDatabaseLsnRange, canReuseStorageBytes, toBackupAuthUser } from "../scripts/ops-backup-data.mjs";

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/ops-backup-retention.mjs");
const minimalUser = toBackupAuthUser({
  id: "synthetic-user",
  email: "turtle@example.invalid",
  phone: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  email_confirmed_at: null,
  phone_confirmed_at: null,
  is_anonymous: false,
  app_metadata: { provider: "email", providers: ["email"], internal_flag: "never-backup" },
  user_metadata: { nickname: " Synthetic Turtle ", display_name: "Turtle", name: "Synthetic", address: "private", birthdate: "2000-01-01", access_level: "admin" },
});
assert.deepEqual(minimalUser.user_metadata, { nickname: "Synthetic Turtle", display_name: "Turtle", name: "Synthetic" });
assert.equal(Object.hasOwn(minimalUser, "app_metadata"), false);
assert.equal(Object.hasOwn(minimalUser.user_metadata, "address"), false);
assert.equal(Object.hasOwn(minimalUser.user_metadata, "birthdate"), false);
assert.equal(Object.hasOwn(minimalUser.user_metadata, "access_level"), false);
assert.deepEqual(inspectDatabaseLsnRange("0/1234", "0/1234"), {
  beforeDump: "0/1234", afterDump: "0/1234", advancedDuringDump: false,
});
assert.deepEqual(inspectDatabaseLsnRange("0/1234", "0/1235"), {
  beforeDump: "0/1234", afterDump: "0/1235", advancedDuringDump: true,
}, "concurrent WAL writes are diagnostic; pg_dump's serializable snapshot remains the consistency boundary");
assert.throws(() => inspectDatabaseLsnRange("0/1235", "0/1234"), /moved backwards/);
assert.throws(() => inspectDatabaseLsnRange("0/1234", ""), /could not be verified/);
const previousObject = { id: "synthetic-object", updatedAt: "2026-11-30T00:00:00Z", reportedSize: 3, bytes: 3,
  etag: '"synthetic-etag-1"', contentType: "image/png", cacheControl: "3600" };
const currentObject = { id: previousObject.id, updated_at: previousObject.updatedAt,
  metadata: { size: 3, eTag: previousObject.etag, mimetype: "image/png", cacheControl: "3600" } };
assert.equal(canReuseStorageBytes(previousObject, currentObject), true);
assert.equal(canReuseStorageBytes({ ...previousObject, etag: null }, currentObject), false,
  "objects without a stable API validator must be downloaded again");
assert.equal(canReuseStorageBytes(previousObject, { ...currentObject, metadata: { ...currentObject.metadata, eTag: '"synthetic-etag-2"' } }), false,
  "same-size content changes with a different validator must be downloaded again");
assert.equal(canReuseStorageBytes(previousObject, { ...currentObject, metadata: { ...currentObject.metadata, cacheControl: "7200" } }), false,
  "changed object metadata must be downloaded and recorded again");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const ref = "abcdefghijklmnopqrst";
const nameAt = (time) => "lt-backup-" + new Date(time).toISOString().replaceAll(":", "").replaceAll("-", "") + "-" + ref;
async function snapshot(root, name, finishedAt, { incomplete = false } = {}) {
  const directory = path.join(root, name);
  await mkdir(directory, { recursive: true });
  const bytes = Buffer.from(`synthetic ${name}`);
  const files = [
    ["storage/tortoise-post-images/sample.bin", bytes],
    ["public.dump", Buffer.from("synthetic database")],
    ["managed-hooks.dump", Buffer.from("synthetic hooks")],
    ["managed-hooks.list", Buffer.from("synthetic hooks list")],
    ["auth-users.json", Buffer.from("[]")],
    ["storage-manifest.json", Buffer.from(JSON.stringify({
      buckets: [{ name: "tortoise-post-images" }],
      objects: [{ bucket: "tortoise-post-images", path: "sample.bin", bytes: bytes.length, sha256: hash(bytes) }],
    }))],
  ];
  for (const [file, content] of files) {
    const target = path.join(directory, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify({
    format: "like-turtle-backup-v1", projectRef: ref, finishedAt,
    files: files.map(([file, content]) => ({ path: file, bytes: content.length, sha256: hash(content) })),
  }));
  if (incomplete) await writeFile(path.join(directory, "INCOMPLETE"), "synthetic");
  return directory;
}
function run(root, ...extra) {
  return spawnSync(process.execPath, [script, "--root", root, "--days", "30", "--project-ref", ref, ...extra], { encoding: "utf8" });
}

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "lt-retention-"));
const root = path.join(tempRoot, "LIKE-TURTLE-backups");
await mkdir(root);
try {
  const now = Date.now();
  const atAge = (age) => now - age * 86400_000;
  const make = (age, options) => snapshot(root, nameAt(atAge(age)), new Date(atAge(age)).toISOString(), options);
  const newest = await make(0);
  const oldOne = await make(90);
  const oldTwo = await make(100);
  const partial = await make(120, { incomplete: true });
  const unexpected = await make(101);
  await writeFile(path.join(unexpected, "unrelated.txt"), "must survive");
  const expected = [path.basename(oldOne), path.basename(oldTwo)].sort();
  const image = "storage/tortoise-post-images/sample.bin";

  const dryRun = run(root);
  assert.equal(dryRun.status, 0, dryRun.stderr);
  const dryReport = JSON.parse(dryRun.stdout.trim());
  assert.equal(dryReport.mode, "dry-run");
  assert.deepEqual(dryReport.candidates.map((entry) => entry.name).sort(), expected);
  assert.ok(dryReport.skippedIncompleteOrInvalid.includes(path.basename(partial)));
  await readFile(path.join(oldOne, image));
  await readFile(path.join(oldTwo, image));

  const noConfirm = run(root, "--execute");
  assert.notEqual(noConfirm.status, 0, "destructive mode must require exact root confirmation");
  const execute = run(root, "--execute", "--confirm-root", root);
  assert.equal(execute.status, 1, "overdue unverified folders must report failure for operator review");
  const report = JSON.parse(execute.stdout.trim());
  assert.deepEqual(report.candidates.map((entry) => entry.name).sort(), expected);
  assert.deepEqual(report.overdueUnverified.sort(), [path.basename(partial), path.basename(unexpected)].sort());
  await assert.rejects(readFile(path.join(oldOne, image)), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(oldTwo, image)), { code: "ENOENT" });
  await readFile(path.join(newest, image));
  await readFile(path.join(partial, image));
  assert.equal(await readFile(path.join(unexpected, "unrelated.txt"), "utf8"), "must survive");
  const log = (await readFile(path.join(root, "retention-log.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.deepEqual(log.map((entry) => entry.event), ["delete-started", "delete-completed"]);
  assert.deepEqual(log[1].removed.sort(), expected);
  assert.equal(log[1].protected, path.basename(newest));
  console.log("PASS: retention defaults to dry-run, preserves newest/partial snapshots, confirms root and records synthetic deletion");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}

