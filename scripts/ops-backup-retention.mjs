#!/usr/bin/env node
// Snapshot retention manager. Safe by default: without --execute it only reports candidates.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const rootArg = value("--root");
const days = Number(value("--days") ?? 30);
const execute = has("--execute");
assert.ok(rootArg, "--root is required");
assert.ok(Number.isInteger(days) && days >= 1 && days <= 3650, "--days must be between 1 and 3650");
const rootInfo = await lstat(rootArg);
assert.ok(rootInfo.isDirectory() && !rootInfo.isSymbolicLink(), "backup root must be a real directory");
const root = await realpath(rootArg);
assert.ok(/^like-turtle-backups?$/i.test(path.basename(root)), "backup root must use the dedicated LIKE-TURTLE-backups directory name");
if (execute) {
  const confirmedRoot = path.resolve(value("--confirm-root") ?? "");
  assert.equal(path.relative(root, confirmedRoot), "", "execution requires --confirm-root matching the resolved backup root");
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readCompleteSnapshot = async (dir) => {
  const marker = path.join(dir, "INCOMPLETE");
  try { await stat(marker); return null; } catch (error) { if (error?.code !== "ENOENT") throw error; }
  let manifest;
  try { manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")); } catch { return null; }
  if (manifest.format !== "like-turtle-backup-v1" || !Array.isArray(manifest.files) || !Number.isFinite(Date.parse(manifest.finishedAt))) return null;
  const seen = new Set();
  for (const entry of manifest.files) {
    if (typeof entry.path !== "string" || entry.path.startsWith("/") || entry.path.includes("\\") || seen.has(entry.path)) return null;
    seen.add(entry.path);
    const parts = entry.path.split("/");
    if (parts.some((part) => !part || part === "." || part === ".." || part.includes(":"))) return null;
    const file = path.resolve(dir, ...parts);
    if (!file.startsWith(dir + path.sep)) return null;
    let info, bytes;
    try { info = await lstat(file); bytes = await readFile(file); } catch { return null; }
    if (!info.isFile() || info.isSymbolicLink() || info.size !== entry.bytes || hash(bytes) !== entry.sha256) return null;
  }
  if (!["public.dump", "managed-hooks.dump", "managed-hooks.list", "auth-users.json", "storage-manifest.json"].every((name) => seen.has(name))) return null;
  return manifest;
};

const entries = await readdir(root, { withFileTypes: true });
const complete = [];
for (const entry of entries) {
  if (!entry.name.startsWith("lt-backup-")) continue;
  if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
  const directory = path.join(root, entry.name);
  const manifest = await readCompleteSnapshot(directory);
  if (manifest) complete.push({ name: entry.name, directory, finishedAt: Date.parse(manifest.finishedAt) });
}
complete.sort((a, b) => b.finishedAt - a.finishedAt);
const newest = complete[0]?.name;
const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
const candidates = complete.filter((snapshot) => snapshot.name !== newest && snapshot.finishedAt < cutoff);
const skipped = entries.filter((entry) => entry.name.startsWith("lt-backup-") && !complete.some((snapshot) => snapshot.name === entry.name)).map((entry) => entry.name);
const report = {
  mode: execute ? "execute" : "dry-run",
  retentionDays: days,
  newestValidSnapshotProtected: newest ?? null,
  candidates: candidates.map(({ name, finishedAt }) => ({ name, finishedAt: new Date(finishedAt).toISOString() })),
  skippedIncompleteOrInvalid: skipped,
};
if (execute && candidates.length) {
  const rootCheck = await realpath(rootArg);
  assert.equal(rootCheck, root, "backup root changed during retention evaluation");
  const log = path.join(root, "retention-log.jsonl");
  const started = `${JSON.stringify({ at: new Date().toISOString(), event: "delete-started", retentionDays: days, candidates: candidates.map((entry) => entry.name), protected: newest ?? null })}\n`;
  await writeFile(log, started, { flag: "a", mode: 0o600 });
  for (const candidate of candidates) {
    assert.equal(path.dirname(candidate.directory), root, "retention candidate escaped backup root");
    const info = await lstat(candidate.directory);
    assert.ok(info.isDirectory() && !info.isSymbolicLink(), "retention candidate changed during evaluation");
    await rm(candidate.directory, { recursive: true, force: false, maxRetries: 2, retryDelay: 250 });
  }
  const line = `${JSON.stringify({ at: new Date().toISOString(), event: "delete-completed", retentionDays: days, removed: candidates.map((entry) => entry.name), protected: newest ?? null })}\n`;
  await writeFile(log, line, { flag: "a", mode: 0o600 });
}
console.log(JSON.stringify(report));
