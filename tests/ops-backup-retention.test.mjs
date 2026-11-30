import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/ops-backup-retention.mjs");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function snapshot(root, name, finishedAt, { incomplete = false } = {}) {
  const directory = path.join(root, name);
  await mkdir(directory, { recursive: true });
  const bytes = Buffer.from(`synthetic ${name}`);
  const files = [
    ["sample.bin", bytes],
    ["public.dump", Buffer.from("synthetic database")],
    ["managed-hooks.dump", Buffer.from("synthetic hooks")],
    ["managed-hooks.list", Buffer.from("synthetic hooks list")],
    ["auth-users.json", Buffer.from("[]")],
    ["storage-manifest.json", Buffer.from(JSON.stringify({ buckets: [], objects: [] }))],
  ];
  for (const [file, content] of files) await writeFile(path.join(directory, file), content);
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify({
    format: "like-turtle-backup-v1", finishedAt,
    files: files.map(([file, content]) => ({ path: file, bytes: content.length, sha256: hash(content) })),
  }));
  if (incomplete) await writeFile(path.join(directory, "INCOMPLETE"), "synthetic");
  return directory;
}
function run(root, ...extra) {
  return spawnSync(process.execPath, [script, "--root", root, "--days", "30", ...extra], { encoding: "utf8" });
}

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "lt-retention-"));
const root = path.join(tempRoot, "LIKE-TURTLE-backups");
await mkdir(root);
try {
  const now = Date.now();
  const newest = await snapshot(root, "lt-backup-newest", new Date(now - 1_000).toISOString());
  const oldOne = await snapshot(root, "lt-backup-old-1", new Date(now - 90 * 86400_000).toISOString());
  const oldTwo = await snapshot(root, "lt-backup-old-2", new Date(now - 100 * 86400_000).toISOString());
  const partial = await snapshot(root, "lt-backup-partial", new Date(now - 120 * 86400_000).toISOString(), { incomplete: true });

  const dryRun = run(root);
  assert.equal(dryRun.status, 0, dryRun.stderr);
  const dryReport = JSON.parse(dryRun.stdout.trim());
  assert.equal(dryReport.mode, "dry-run");
  assert.deepEqual(dryReport.candidates.map((entry) => entry.name).sort(), ["lt-backup-old-1", "lt-backup-old-2"]);
  assert.ok(dryReport.skippedIncompleteOrInvalid.includes("lt-backup-partial"));
  await readFile(path.join(oldOne, "sample.bin"));
  await readFile(path.join(oldTwo, "sample.bin"));

  const noConfirm = run(root, "--execute");
  assert.notEqual(noConfirm.status, 0, "destructive mode must require exact root confirmation");
  const execute = run(root, "--execute", "--confirm-root", root);
  assert.equal(execute.status, 0, execute.stderr);
  assert.deepEqual(JSON.parse(execute.stdout.trim()).candidates.map((entry) => entry.name).sort(), ["lt-backup-old-1", "lt-backup-old-2"]);
  await assert.rejects(readFile(path.join(oldOne, "sample.bin")), { code: "ENOENT" });
  await assert.rejects(readFile(path.join(oldTwo, "sample.bin")), { code: "ENOENT" });
  await readFile(path.join(newest, "sample.bin"));
  await readFile(path.join(partial, "sample.bin"));
  const log = (await readFile(path.join(root, "retention-log.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.deepEqual(log.map((entry) => entry.event), ["delete-started", "delete-completed"]);
  assert.deepEqual(log[1].removed.sort(), ["lt-backup-old-1", "lt-backup-old-2"]);
  assert.equal(log[1].protected, "lt-backup-newest");
  console.log("PASS: retention defaults to dry-run, preserves newest/partial snapshots, confirms root and records synthetic deletion");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
