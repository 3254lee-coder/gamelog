#!/usr/bin/env node
// Snapshot retention manager. Safe by default: without --execute it only reports candidates.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const rootArg = value("--root");
const days = Number(value("--days") ?? 30);
const execute = has("--execute");
const projectRef = value("--project-ref");
const snapshotName = /^lt-backup-\d{8}T\d{6}\.\d{3}Z-([a-z0-9]{20})$/;
const rootFiles = new Set(["public.dump", "public.list", "managed-hooks.dump", "managed-hooks.list",
  "managed-hooks-preupload.list", "managed-hooks-deferred.list", "auth-users.json", "storage-manifest.json"]);
assert.ok(rootArg, "--root is required");
assert.ok(Number.isInteger(days) && days >= 1 && days <= 3650, "--days must be between 1 and 3650");
assert.ok((!execute && projectRef === undefined) || /^[a-z0-9]{20}$/.test(projectRef ?? ""), "--project-ref is required for execution");
const rootInfo = await lstat(rootArg);
assert.ok(rootInfo.isDirectory() && !rootInfo.isSymbolicLink(), "backup root must be a real directory");
const root = await realpath(rootArg);
assert.ok(/^like-turtle-backups?$/i.test(path.basename(root)), "backup root must use the dedicated LIKE-TURTLE-backups directory name");
if (execute) {
  const confirmedRoot = path.resolve(value("--confirm-root") ?? "");
  assert.equal(path.relative(root, confirmedRoot), "", "execution requires --confirm-root matching the resolved backup root");
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readCompleteSnapshot = async (dir, ref) => {
  const marker = path.join(dir, "INCOMPLETE");
  try { await lstat(marker); return null; } catch (error) { if (error?.code !== "ENOENT") throw error; }
  let manifest;
  try {
    const metadata = path.join(dir, "manifest.json");
    const info = await lstat(metadata);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) return null;
    manifest = JSON.parse(await readFile(metadata, "utf8"));
  } catch { return null; }
  if (manifest?.format !== "like-turtle-backup-v1" || manifest.projectRef !== ref ||
      !Array.isArray(manifest.files) || !Number.isFinite(Date.parse(manifest.finishedAt))) return null;
  const seen = new Set();
  const directories = new Set();
  const storageFiles = new Map();
  for (const entry of manifest.files) {
    if (typeof entry?.path !== "string" || entry.path.startsWith("/") || entry.path.includes("\\") || seen.has(entry.path)) return null;
    seen.add(entry.path);
    const parts = entry.path.split("/");
    if (parts.some((part) => !part || part === "." || part === ".." || part.includes(":"))) return null;
    if (!rootFiles.has(entry.path)) {
      if (parts[0] !== "storage" || parts.length < 3) return null;
      storageFiles.set(entry.path, entry);
    }
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join("/"));
  }
  const inventory = async (relative = "") => {
    for (const entry of await readdir(path.join(dir, relative), { withFileTypes: true })) {
      const name = relative ? relative + "/" + entry.name : entry.name;
      if (entry.isDirectory() && !entry.isSymbolicLink() && directories.has(name)) {
        if (!(await inventory(name))) return false;
      } else if (!(entry.isFile() && (seen.has(name) || name === "manifest.json"))) return false;
    }
    return true;
  };
  if (!(await inventory())) return null;
  let storageInventory;
  for (const entry of manifest.files) {
    const parts = entry.path.split("/");
    const file = path.resolve(dir, ...parts);
    if (!file.startsWith(dir + path.sep)) return null;
    let info, bytes;
    try {
      info = await lstat(file);
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size !== entry.bytes ||
          (await realpath(file)) !== file) return null;
      bytes = await readFile(file);
    } catch { return null; }
    if (hash(bytes) !== entry.sha256) return null;
    if (entry.path === "storage-manifest.json") {
      try { storageInventory = JSON.parse(bytes.toString("utf8")); } catch { return null; }
    }
  }
  if (!["public.dump", "managed-hooks.dump", "managed-hooks.list", "auth-users.json", "storage-manifest.json"].every((name) => seen.has(name))) return null;
  if (!Array.isArray(storageInventory?.objects) || !Array.isArray(storageInventory?.buckets) ||
      storageInventory.objects.length !== storageFiles.size) return null;
  const buckets = new Set(storageInventory.buckets.map((bucket) => bucket?.name));
  for (const object of storageInventory.objects) {
    if (typeof object?.path !== "string" || !buckets.has(object.bucket)) return null;
    const key = `storage/${object.bucket}/${object.path}`;
    const member = storageFiles.get(key);
    if (!member || member.bytes !== object.bytes || member.sha256 !== object.sha256) return null;
    storageFiles.delete(key);
  }
  return { finishedAt: Date.parse(manifest.finishedAt), files: [...seen], directories: [...directories].sort((a, b) => b.length - a.length) };
};

const entries = await readdir(root, { withFileTypes: true });
const complete = [];
for (const entry of entries) {
  const ref = snapshotName.exec(entry.name)?.[1];
  if (!ref || (projectRef && ref !== projectRef)) continue;
  if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
  const directory = path.join(root, entry.name);
  const snapshot = await readCompleteSnapshot(directory, ref);
  if (snapshot) complete.push({ name: entry.name, directory, ref, ...snapshot });
}
complete.sort((a, b) => b.finishedAt - a.finishedAt);
const newest = complete[0]?.name;
const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
const candidates = complete.filter((snapshot) => snapshot.name !== newest && snapshot.finishedAt <= cutoff);
const skipped = entries.filter((entry) => entry.name.startsWith("lt-backup-") && !complete.some((snapshot) => snapshot.name === entry.name)).map((entry) => entry.name);
const overdueUnverified = skipped.filter((name) => {
  const ref = snapshotName.exec(name)?.[1];
  if (!ref || (projectRef && ref !== projectRef)) return false;
  const date = name.slice(10, 30).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6");
  return Date.parse(date) <= cutoff;
});
const report = {
  mode: execute ? "execute" : "dry-run",
  retentionDays: days,
  newestValidSnapshotProtected: newest ?? null,
  candidates: candidates.map(({ name, finishedAt }) => ({ name, finishedAt: new Date(finishedAt).toISOString() })),
  skippedIncompleteOrInvalid: skipped,
  overdueUnverified,
  recoveryPointOverdue: Boolean(newest && complete[0].finishedAt <= cutoff),
};
if (execute && candidates.length) {
  const rootCheck = await realpath(rootArg);
  assert.equal(rootCheck, root, "backup root changed during retention evaluation");
  const log = path.join(root, "retention-log.jsonl");
  try {
    const info = await lstat(log);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, "invalid retention log");
  } catch (error) { if (error?.code !== "ENOENT") throw error; }
  const started = `${JSON.stringify({ at: new Date().toISOString(), event: "delete-started", retentionDays: days, candidates: candidates.map((entry) => entry.name), protected: newest ?? null })}\n`;
  await writeFile(log, started, { flag: "a", mode: 0o600 });
  for (const candidate of candidates) {
    assert.equal(path.dirname(candidate.directory), root, "retention candidate escaped backup root");
    assert.equal(await realpath(candidate.directory), candidate.directory, "retention candidate changed during evaluation");
    const verified = await readCompleteSnapshot(candidate.directory, candidate.ref);
    assert.deepEqual(verified, { finishedAt: candidate.finishedAt, files: candidate.files, directories: candidate.directories },
      "retention candidate changed during evaluation");
    // Delete only verified manifest members. An unexpected entry stops rmdir.
    for (const relative of candidate.files) {
      const file = path.join(candidate.directory, ...relative.split("/"));
      assert.equal(await realpath(file), file, "retention file changed during evaluation");
      await unlink(file);
    }
    for (const relative of candidate.directories) await rmdir(path.join(candidate.directory, ...relative.split("/")));
    await unlink(path.join(candidate.directory, "manifest.json"));
    await rmdir(candidate.directory);
  }
  const line = `${JSON.stringify({ at: new Date().toISOString(), event: "delete-completed", retentionDays: days, removed: candidates.map((entry) => entry.name), protected: newest ?? null })}\n`;
  await writeFile(log, line, { flag: "a", mode: 0o600 });
}
console.log(JSON.stringify(report));
if (execute && (!newest || report.recoveryPointOverdue || overdueUnverified.length)) process.exitCode = 1;
