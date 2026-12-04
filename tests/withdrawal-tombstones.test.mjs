import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appendWithdrawalTombstone, assertLedgerOutsideRoot, assertLedgerOutsideSnapshot, assertWitnessIndependent, assertWitnessMatchesLedger, initializeTombstoneLedger, initializeWithdrawalWitness, parseLedgerKey, readTombstoneLedger, readWithdrawalWitness } from "../lib/withdrawal-tombstones.mjs";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SCOPE = "abcdefghijklmnopqrst";

test("external tombstone ledger is append-only, idempotent and identifies only with the HMAC key", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lt-tombstone-"));
  const file = path.join(directory, "withdrawals.jsonl");
  const head = `${file}.head.json`;
  const key = parseLedgerKey(Buffer.alloc(32, 9).toString("base64"));
  try {
    assert.equal(await appendWithdrawalTombstone(file, A, key, SCOPE, head, "2026-12-01T00:00:00.000Z"), true);
    assert.equal(await appendWithdrawalTombstone(file, A, key, SCOPE, head, "2026-12-01T00:00:01.000Z"), false);
    assert.equal(await appendWithdrawalTombstone(file, B, key, SCOPE, head, "2026-12-01T00:00:02.000Z"), true);
    const raw = await readFile(file, "utf8");
    assert.ok(!raw.includes(A) && !raw.includes(B), "ledger must not store raw member identifiers");
    const ledger = await readTombstoneLedger(file, key, SCOPE, head);
    assert.equal(ledger.entries.length, 3);
    assert.equal(ledger.entries[0].kind, "genesis");
    assert.equal(ledger.contains(A), true);
    assert.equal(ledger.contains(B), true);
    assert.equal(ledger.contains("33333333-3333-4333-8333-333333333333"), false);
    await assert.rejects(readTombstoneLedger(file, Buffer.alloc(32, 8), SCOPE, head), /signature verification failed/);
    await assert.rejects(readTombstoneLedger(file, key, "zyxwvutsrqponmlkjihg", head), /different Supabase project/);

    await writeFile(file, raw.split("\n").slice(0, 2).join("\n") + "\n");
    await assert.rejects(readTombstoneLedger(file, key, SCOPE, head), /rollback or incomplete append detected/);
    await writeFile(file, raw);

    await writeFile(file, raw.replace(/\n$/, "") + "\n{}");
    await assert.rejects(readTombstoneLedger(file, key, SCOPE, head));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("restore requires the ledger and head checkpoint outside the snapshot tree", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lt-snapshot-path-"));
  const snapshot = path.join(directory, "backup");
  const outside = path.join(directory, "withdrawals.jsonl");
  const inside = path.join(snapshot, "withdrawals.jsonl");
  try {
    await mkdir(snapshot);
    await writeFile(outside, "outside");
    await writeFile(inside, "inside");
    assert.equal(path.basename(await assertLedgerOutsideSnapshot(outside, snapshot)), path.basename(outside));
    await assert.rejects(assertLedgerOutsideSnapshot(inside, snapshot), /outside the backup snapshot/);
    await assertLedgerOutsideRoot(outside, snapshot);
    await assert.rejects(assertLedgerOutsideRoot(path.join(snapshot, "..recovery"), snapshot), /independently/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("restore blocks a missing, lagging, or mismatched independent witness", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lt-witness-restore-"));
  const ledgerPath = path.join(root, "ledger", "withdrawals.jsonl");
  const headPath = path.join(root, "ledger", "head.json");
  const witnessPath = path.join(root, "witness", "witness.jsonl");
  const backupRoot = path.join(root, "backup");
  await Promise.all([mkdir(path.dirname(ledgerPath)), mkdir(path.dirname(witnessPath)), mkdir(backupRoot)]);
  try {
    const key = parseLedgerKey(Buffer.alloc(32, 4).toString("base64"));
    await initializeTombstoneLedger(ledgerPath, key, SCOPE, headPath,
      new Date(Date.now() - 60_000).toISOString());
    await initializeWithdrawalWitness(witnessPath, ledgerPath, key, SCOPE, headPath);
    await appendWithdrawalTombstone(ledgerPath, A, key, SCOPE, headPath,
      new Date(Date.now() + 1_000).toISOString());
    const ledger = await readTombstoneLedger(ledgerPath, key, SCOPE, headPath);
    await assert.rejects(assertWitnessMatchesLedger(path.join(root, "missing", "witness.jsonl"), ledger, key, SCOPE), /ENOENT/);
    await assert.rejects(assertWitnessMatchesLedger(witnessPath, ledger, key, SCOPE), /exactly match/);
    assert.equal((await readWithdrawalWitness(witnessPath, key, SCOPE)).entries.length, 1);

    const alternateLedgerPath = path.join(root, "alternate", "withdrawals.jsonl");
    const alternateHeadPath = path.join(root, "alternate", "head.json");
    await mkdir(path.dirname(alternateLedgerPath));
    await initializeTombstoneLedger(alternateLedgerPath, key, SCOPE, alternateHeadPath,
      new Date(Date.now() + 30_000).toISOString());
    const alternateLedger = await readTombstoneLedger(alternateLedgerPath, key, SCOPE, alternateHeadPath);
    await assert.rejects(assertWitnessMatchesLedger(witnessPath, alternateLedger, key, SCOPE), /does not match/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("witness placement must be outside backup storage and on a separate device", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lt-witness-device-"));
  const ledgerPath = path.join(root, "local", "withdrawals.jsonl");
  const headPath = path.join(root, "local", "head.json");
  const backupRoot = path.join(root, "backup");
  const sameDeviceWitness = path.join(root, "witness", "witness.jsonl");
  await Promise.all([mkdir(path.dirname(ledgerPath)), mkdir(path.dirname(sameDeviceWitness)), mkdir(backupRoot)]);
  try {
    await assert.rejects(assertWitnessIndependent(sameDeviceWitness, ledgerPath, headPath, backupRoot), /separate storage device/);
    if (process.platform !== "linux" || !process.env.LT_WITNESS_TEST_ROOT) {
      t.skip("cross-device placement is exercised by the Ubuntu integration job using /dev/shm");
      return;
    }
    const externalRoot = await mkdtemp(path.join(process.env.LT_WITNESS_TEST_ROOT, "lt-witness-")).catch(() => null);
    if (!externalRoot) {
      t.skip("a second writable storage device is unavailable in this environment");
      return;
    }
    try {
      const externalWitness = path.join(externalRoot, "witness.jsonl");
      await writeFile(externalWitness, "synthetic");
      await assertWitnessIndependent(externalWitness, ledgerPath, headPath, backupRoot);
    } finally {
      await rm(externalRoot, { recursive: true, force: true });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
