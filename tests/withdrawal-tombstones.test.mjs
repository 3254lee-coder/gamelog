import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appendWithdrawalTombstone, assertLedgerOutsideSnapshot, parseLedgerKey, readTombstoneLedger } from "../lib/withdrawal-tombstones.mjs";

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
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
