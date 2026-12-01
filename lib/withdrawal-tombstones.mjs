import assert from "node:assert/strict";
import { createHmac, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import path from "node:path";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]{64}$/;
const FORMAT = "like-turtle-withdrawal-ledger-v1";
const HEAD_FORMAT = "like-turtle-withdrawal-head-v1";
const assertScope = (scope) => assert.match(scope ?? "", /^[a-z0-9]{20}$/, "Supabase project scope is required");

export function parseLedgerKey(encoded) {
  assert.equal(typeof encoded, "string", "withdrawal ledger key is required");
  const key = Buffer.from(encoded, "base64");
  assert.equal(key.length, 32, "withdrawal ledger key must decode to 32 bytes");
  assert.equal(key.toString("base64"), encoded, "withdrawal ledger key must use canonical base64");
  return key;
}

const deriveKey = (key, purpose) => createHmac("sha256", key).update(`like-turtle/${FORMAT}/${purpose}`).digest();
const subjectDigest = (memberId, scope, key) => createHmac("sha256", deriveKey(key, "subject"))
  .update(`${scope}\0${memberId.toLowerCase()}`).digest("hex");
const entryPayload = ({ kind, sequence, subject, scope, recordedAt, previous }) =>
  JSON.stringify([FORMAT, kind, sequence, subject, scope, recordedAt, previous]);
const sign = (payload, key) => createHmac("sha256", deriveKey(key, "integrity")).update(payload).digest("hex");
const headPayload = ({ format, scope, sequence, signature }) => JSON.stringify([format, scope, sequence, signature]);
const signedHead = (scope, entries, key) => {
  const tail = entries.at(-1);
  const payload = { format: HEAD_FORMAT, scope, sequence: tail.sequence, signature: tail.signature };
  return { ...payload, mac: createHmac("sha256", deriveKey(key, "head-anchor")).update(headPayload(payload)).digest("hex") };
};
const makeEntry = ({ kind, sequence, subject, scope, recordedAt, previous }, key) => {
  const payload = { format: FORMAT, kind, sequence, subject, scope, recordedAt, previous };
  return { ...payload, signature: sign(entryPayload(payload), key) };
};
const syncDirectory = async (directory) => {
  let handle;
  try { handle = await open(directory, "r"); await handle.sync(); }
  catch (error) {
    if (!new Set(["EINVAL", "EPERM", "EISDIR", "ENOTSUP"]).has(error?.code)) throw error;
  } finally { await handle?.close(); }
};

export function verifyTombstoneLedger(text, key, expectedScope) {
  assertScope(expectedScope);
  assert.equal(typeof text, "string", "withdrawal ledger is missing");
  const lines = text.split(/\r?\n/).filter(Boolean);
  assert.ok(lines.length > 0, "withdrawal ledger is empty; restore is blocked");
  const subjects = new Set();
  const entries = [];
  let previous = null;
  for (let index = 0; index < lines.length; index++) {
    const entry = JSON.parse(lines[index]);
    assert.deepEqual(Object.keys(entry).sort(), ["format", "kind", "previous", "recordedAt", "scope", "sequence", "signature", "subject"].sort(), "withdrawal ledger entry has unexpected fields");
    assert.equal(entry.format, FORMAT, "unsupported withdrawal ledger format");
    assert.equal(entry.scope, expectedScope, "withdrawal ledger belongs to a different Supabase project");
    if (index === 0) {
      assert.equal(entry.kind, "genesis", "withdrawal ledger must begin with a signed genesis record");
      assert.equal(entry.sequence, 0, "withdrawal ledger genesis sequence is invalid");
      assert.equal(entry.subject, null, "withdrawal ledger genesis must not identify a member");
    } else {
      assert.equal(entry.kind, "withdrawal", "withdrawal ledger contains an unknown record type");
      assert.equal(entry.sequence, index, "withdrawal ledger sequence is incomplete or reordered");
      assert.match(entry.subject, HEX, "withdrawal ledger subject digest is invalid");
      assert.equal(subjects.has(entry.subject), false, "withdrawal ledger contains duplicate subjects");
      subjects.add(entry.subject);
    }
    assert.ok(Number.isFinite(Date.parse(entry.recordedAt)), "withdrawal ledger timestamp is invalid");
    if (index > 0) assert.ok(Date.parse(entry.recordedAt) >= Date.parse(entries[index - 1].recordedAt), "withdrawal ledger timestamps are out of order");
    assert.equal(entry.previous, previous, "withdrawal ledger chain is broken");
    assert.match(entry.signature, HEX, "withdrawal ledger signature is invalid");
    const expected = Buffer.from(sign(entryPayload(entry), key), "hex");
    const actual = Buffer.from(entry.signature, "hex");
    assert.ok(timingSafeEqual(expected, actual), "withdrawal ledger signature verification failed; restore is blocked");
    entries.push(entry);
    previous = entry.signature;
  }
  return {
    entries,
    contains(memberId) {
      assert.match(memberId, UUID, "member identifier is invalid");
      return subjects.has(subjectDigest(memberId, expectedScope, key));
    },
  };
}

async function verifyHeadAnchor(filename, ledger, key, expectedScope) {
  assert.ok(filename, "independent withdrawal ledger head anchor is required");
  const info = await lstat(filename);
  assert.ok(info.isFile() && !info.isSymbolicLink(), "withdrawal ledger head anchor must be a regular file");
  const anchor = JSON.parse(await readFile(filename, "utf8"));
  assert.deepEqual(Object.keys(anchor).sort(), ["format", "mac", "scope", "sequence", "signature"].sort(), "withdrawal head anchor has unexpected fields");
  assert.equal(anchor.format, HEAD_FORMAT, "unsupported withdrawal head anchor format");
  assert.equal(anchor.scope, expectedScope, "withdrawal head anchor belongs to a different Supabase project");
  assert.equal(anchor.sequence, ledger.entries.at(-1).sequence, "withdrawal ledger rollback or incomplete append detected; restore is blocked");
  assert.equal(anchor.signature, ledger.entries.at(-1).signature, "withdrawal ledger rollback or replacement detected; restore is blocked");
  const expected = createHmac("sha256", deriveKey(key, "head-anchor")).update(headPayload(anchor)).digest();
  const actual = Buffer.from(anchor.mac, "hex");
  assert.equal(actual.length, expected.length, "withdrawal head anchor MAC is invalid");
  assert.ok(timingSafeEqual(expected, actual), "withdrawal head anchor signature verification failed; restore is blocked");
}

async function writeHeadAnchor(filename, ledger, key, scope) {
  const temporary = `${filename}.${process.pid}.${Date.now()}.tmp`;
  await mkdir(path.dirname(path.resolve(filename)), { recursive: true, mode: 0o700 });
  const handle = await open(temporary, "wx", 0o600);
  try { await handle.writeFile(`${JSON.stringify(signedHead(scope, ledger.entries, key))}\n`, "utf8"); await handle.sync(); }
  finally { await handle.close(); }
  await rename(temporary, filename);
  await syncDirectory(path.dirname(path.resolve(filename)));
}

export async function readTombstoneLedger(filename, key, expectedScope, headFilename) {
  const info = await lstat(filename);
  assert.ok(info.isFile() && !info.isSymbolicLink(), "withdrawal ledger must be a regular file");
  assert.ok(info.size > 0 && info.size <= 10 * 1024 * 1024, "withdrawal ledger size is invalid");
  const ledger = verifyTombstoneLedger(await readFile(filename, "utf8"), key, expectedScope);
  await verifyHeadAnchor(headFilename, ledger, key, expectedScope);
  return ledger;
}

export async function appendWithdrawalTombstone(filename, memberId, key, scope, headFilename, recordedAt = new Date().toISOString()) {
  assertScope(scope);
  assert.match(memberId ?? "", UUID, "member identifier is invalid");
  assert.ok(Number.isFinite(Date.parse(recordedAt)), "withdrawal ledger timestamp is invalid");
  const directory = path.dirname(path.resolve(filename));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = `${filename}.lock`;
  const lock = await open(lockPath, "wx", 0o600);
  try {
    let current = { entries: [], contains: () => false };
    try { current = await readTombstoneLedger(filename, key, scope, headFilename); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      assert.equal(error?.path, filename, "ledger head anchor is missing; restore is blocked");
      try { await lstat(headFilename); assert.fail("withdrawal ledger rollback detected: ledger is missing but its head anchor exists"); }
      catch (headError) { if (headError?.code !== "ENOENT") throw headError; }
    }
    if (current.contains(memberId)) return false;
    const records = [...current.entries];
    if (!records.length) records.push(makeEntry({ kind: "genesis", sequence: 0, subject: null, scope, recordedAt, previous: null }, key));
    const previous = records.at(-1).signature;
    records.push(makeEntry({ kind: "withdrawal", sequence: records.length, subject: subjectDigest(memberId, scope, key), scope, recordedAt, previous }, key));
    const ledgerFile = await open(filename, "a", 0o600);
    try {
      const newLines = (current.entries.length ? [records.at(-1)] : records).map((entry) => JSON.stringify(entry)).join("\n") + "\n";
      await ledgerFile.writeFile(newLines, "utf8");
      await ledgerFile.sync();
    } finally {
      await ledgerFile.close();
    }
    await syncDirectory(directory);
    await writeHeadAnchor(headFilename, verifyTombstoneLedger(records.map((entry) => JSON.stringify(entry)).join("\n") + "\n", key, scope), key, scope);
    return true;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

export async function initializeTombstoneLedger(filename, key, scope, headFilename, recordedAt = new Date().toISOString()) {
  assertScope(scope);
  assert.ok(Number.isFinite(Date.parse(recordedAt)), "withdrawal ledger timestamp is invalid");
  await mkdir(path.dirname(path.resolve(filename)), { recursive: true, mode: 0o700 });
  const lockPath = `${filename}.lock`;
  const lock = await open(lockPath, "wx", 0o600);
  try {
    try { return await readTombstoneLedger(filename, key, scope, headFilename); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      assert.equal(error?.path, filename, "ledger head anchor is missing; restore is blocked");
      try { await lstat(headFilename); assert.fail("withdrawal ledger rollback detected: ledger is missing but its head anchor exists"); }
      catch (headError) { if (headError?.code !== "ENOENT") throw headError; }
    }
    const genesis = makeEntry({ kind: "genesis", sequence: 0, subject: null, scope, recordedAt, previous: null }, key);
    const ledgerFile = await open(filename, "wx", 0o600);
    try { await ledgerFile.writeFile(`${JSON.stringify(genesis)}\n`, "utf8"); await ledgerFile.sync(); }
    finally { await ledgerFile.close(); }
    await syncDirectory(path.dirname(path.resolve(filename)));
    const ledger = verifyTombstoneLedger(`${JSON.stringify(genesis)}\n`, key, scope);
    await writeHeadAnchor(headFilename, ledger, key, scope);
    return ledger;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

export async function assertLedgerOutsideSnapshot(ledgerPath, snapshotPath) {
  const ledger = await realpath(ledgerPath);
  const snapshot = await realpath(snapshotPath);
  const relative = path.relative(snapshot, ledger);
  assert.ok(relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative), "withdrawal ledger must be stored outside the backup snapshot");
  return ledger;
}

export function assertNotBackupChild(ledgerPath, backupRoot) {
  const relative = path.relative(path.resolve(backupRoot), path.resolve(ledgerPath));
  assert.ok(relative.startsWith("..") || path.isAbsolute(relative), "withdrawal ledger must be stored independently of backup retention");
}

export async function assertLedgerOutsideRoot(ledgerPath, backupRoot) {
  const [root, directory] = await Promise.all([realpath(backupRoot), realpath(path.dirname(path.resolve(ledgerPath)))]);
  const target = path.join(directory, path.basename(ledgerPath));
  const relative = path.relative(root, target);
  assert.ok(relative.startsWith("..") || path.isAbsolute(relative), "withdrawal ledger must be stored independently of backup retention");
}
