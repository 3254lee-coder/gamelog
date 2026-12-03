import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { processVerifiedWithdrawal, processWitnessedWithdrawal, withWithdrawalExecutionLock } from "../lib/withdrawal-runner.mjs";
import {
  appendWithdrawalTombstone,
  initializeTombstoneLedger,
  initializeWithdrawalWitness,
  parseLedgerKey,
  readTombstoneLedger,
  readWithdrawalWitness,
} from "../lib/withdrawal-tombstones.mjs";

const syntheticKey = parseLedgerKey(Buffer.alloc(32, 17).toString("base64"));
const syntheticScope = "abcdefghijklmnopqrst";
const memberA = "11111111-1111-4111-8111-111111111111";
const memberB = "22222222-2222-4222-8222-222222222222";
const memberC = "33333333-3333-4333-8333-333333333333";

test("a killed worker leaves a blocking lock until its confirmed exit is reconciled", { timeout: 10000 }, async () => {
  const files = await fixturePaths();
  const source = new URL("../lib/withdrawal-runner.mjs", import.meta.url);
  const child = spawn(process.execPath, ["--input-type=module", "-e", `
    import { withWithdrawalExecutionLock } from ${JSON.stringify(source.href)};
    await withWithdrawalExecutionLock(process.argv[1], () => {
      process.stdout.write("locked");
      return new Promise(() => setInterval(() => {}, 1000));
    });`, files.ledger], { stdio: ["ignore", "pipe", "ignore"] });
  const exited = once(child, "exit");
  try {
    assert.equal(await Promise.race([
      once(child.stdout, "data").then(([bytes]) => bytes.toString()),
      exited.then(() => "exited"),
    ]), "locked");
    assert.equal(child.kill("SIGKILL"), true);
    await exited;
    await assert.rejects(withWithdrawalExecutionLock(files.ledger, async () => {
      assert.fail("stale lock was silently cleared");
    }), { code: "EEXIST" });
    // Only the fixture owner can prove the exact process has exited here.
    await unlink(`${files.ledger}.withdrawal-execution.lock`);
    assert.equal(await withWithdrawalExecutionLock(files.ledger, async () => "recovered"), "recovered");
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
    await rm(files.root, { recursive: true, force: true });
  }
});

test("withdrawal execution lock rejects overlapping work and releases after failure", async () => {
  const files = await fixturePaths();
  try {
    await assert.rejects(withWithdrawalExecutionLock(files.ledger, async () => {
      await assert.rejects(withWithdrawalExecutionLock(files.ledger, async () => {
        assert.fail("duplicate worker started");
      }), { code: "EEXIST" });
      throw new Error("synthetic worker failure");
    }), /synthetic worker failure/);
    assert.equal(await withWithdrawalExecutionLock(files.ledger, async () => "acquired"), "acquired");
  } finally {
    await rm(files.root, { recursive: true, force: true });
  }
});

test("automatic withdrawal requires a pending request and its independent record before mutation", async () => {
  const events = [];
  let pending = false;
  let check = { data: { user: { id: memberA } } };
  const db = {
    from(table) {
      assert.equal(table, "lt_withdrawals");
      return { select: () => ({ eq: (column, member) => {
        assert.equal(column, "owner_id");
        assert.equal(member, memberA);
        return { async maybeSingle() { return { data: pending ? { requested_at: "2026-12-03T00:00:00Z", reauthenticated_at: "2026-12-03T00:00:00Z" } : null }; } };
      } }) };
    },
    async rpc(name) { events.push(name); return { data: [] }; },
    auth: { admin: {
      async deleteUser() { events.push("delete"); return {}; },
      async getUserById() { events.push("verify"); return check; },
    } },
  };
  const record = async () => { events.push("witness"); };
  await assert.rejects(processWitnessedWithdrawal(db, memberA, 3, record), /No verified withdrawal/);
  pending = true;
  await assert.rejects(processWitnessedWithdrawal(db, memberA, 3, async () => {
    throw new Error("Witness unavailable");
  }), /Witness unavailable/);
  assert.deepEqual(events, []);
  await assert.rejects(processWitnessedWithdrawal(db, memberA, 3, record), /Auth deletion could not be verified/);
  assert.deepEqual(events.splice(0), ["witness", "lt_prepare_withdrawal", "lt_withdrawal_photos", "delete", "verify"]);
  check = { error: { status: 404, code: "user_not_found" } };
  assert.equal(await processWitnessedWithdrawal(db, memberA, 3, record), true);
});

async function fixturePaths() {
  const root = await mkdtemp(path.join(os.tmpdir(), "lt-independent-witness-"));
  const local = path.join(root, "local");
  const external = path.join(root, "witness");
  await Promise.all([mkdir(local), mkdir(external)]);
  return {
    root,
    ledger: path.join(local, "withdrawals.jsonl"),
    head: path.join(local, "withdrawals.head.json"),
    witness: path.join(external, "withdrawals.witness.jsonl"),
  };
}

test("Storage failure leaves Auth intact; retry completes only after the inventory is empty", async () => {
  const member = "member";
  let paths = [{bucket:"tortoise-growth-photos",path:"member/photo"}];
  let fail = true;
  let deleted = false;
  const db = {
    rpc: async () => ({data:paths, error:null}),
    storage:{from:()=>({remove: async () => {
      if(fail) return {error:new Error("storage offline")};
      paths=[];return {error:null};
    }})},
    auth:{admin:{deleteUser:async(id)=>{assert.equal(id,member);assert.deepEqual(paths,[]);deleted=true;return {error:null}}}},
  };
  await assert.rejects(processVerifiedWithdrawal(db, member),/storage offline/);
  assert.equal(deleted,false);
  fail=false;
  assert.equal(await processVerifiedWithdrawal(db,member,1),false);
  assert.equal(deleted,false);
  assert.equal(await processVerifiedWithdrawal(db,member),true);
  assert.equal(deleted,true);
});

test("durable withdrawal marker is written after privacy preparation and before photo deletion", async () => {
  const events = [];
  const db = {
    rpc: async (name) => { events.push(name); return { data: [], error: null }; },
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
    auth: { admin: { deleteUser: async () => { events.push("auth-delete"); return { error: null }; } } },
  };
  await processVerifiedWithdrawal(db, "member", Infinity, async () => { events.push("ledger"); });
  assert.deepEqual(events, ["lt_prepare_withdrawal", "ledger", "lt_withdrawal_photos", "auth-delete"]);
});

test("failure to persist the independent marker prevents Storage and Auth deletion", async () => {
  let photoListCalled = false;
  let authDeleteCalled = false;
  const db = {
    rpc: async (name) => { if (name === "lt_withdrawal_photos") photoListCalled = true; return { data: [], error: null }; },
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
    auth: { admin: { deleteUser: async () => { authDeleteCalled = true; return { error: null }; } } },
  };
  await assert.rejects(processVerifiedWithdrawal(db, "member", Infinity, async () => { throw new Error("ledger unavailable"); }), /ledger unavailable/);
  assert.equal(photoListCalled, false);
  assert.equal(authDeleteCalled, false);
});

test("independent witness detects a joint rollback of the ledger and local head", async () => {
  const files = await fixturePaths();
  try {
    await initializeTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head,
      "2026-12-02T00:00:00.000Z");
    await initializeWithdrawalWitness(files.witness, files.ledger, syntheticKey, syntheticScope, files.head);
    const originalLedger = await readFile(files.ledger, "utf8");
    const originalHead = await readFile(files.head, "utf8");

    await appendWithdrawalTombstone(files.ledger, memberA, syntheticKey, syntheticScope, files.head,
      "2026-12-02T00:01:00.000Z", files.witness);
    await appendWithdrawalTombstone(files.ledger, memberB, syntheticKey, syntheticScope, files.head,
      "2026-12-02T00:02:00.000Z", files.witness);
    assert.equal((await readWithdrawalWitness(files.witness, syntheticKey, syntheticScope)).entries.length, 3);

    // Simulate restoring both local files to the same valid older checkpoint.
    await writeFile(files.ledger, originalLedger, "utf8");
    await writeFile(files.head, originalHead, "utf8");
    assert.equal((await readTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head)).entries.length, 1,
      "the local ledger and local head alone accept their coordinated rollback");

    await assert.rejects(
      appendWithdrawalTombstone(files.ledger, memberC, syntheticKey, syntheticScope, files.head,
        "2026-12-02T00:03:00.000Z", files.witness),
      /independent witness is ahead/,
    );
    assert.equal(await readFile(files.ledger, "utf8"), originalLedger,
      "a witness mismatch must stop before the local ledger is changed");
    assert.equal((await readWithdrawalWitness(files.witness, syntheticKey, syntheticScope)).entries.length, 3);
  } finally {
    await rm(files.root, { recursive: true, force: true });
  }
});

test("a retry catches a witness up after local commit failure and remains idempotent", async () => {
  const files = await fixturePaths();
  try {
    await initializeTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head,
      "2026-12-02T01:00:00.000Z");
    await initializeWithdrawalWitness(files.witness, files.ledger, syntheticKey, syntheticScope, files.head);

    // Model a crash after the local ledger/head commit but before witness persistence.
    await appendWithdrawalTombstone(files.ledger, memberA, syntheticKey, syntheticScope, files.head,
      "2026-12-02T01:01:00.000Z");
    assert.equal((await readWithdrawalWitness(files.witness, syntheticKey, syntheticScope)).entries.length, 1);

    assert.equal(await appendWithdrawalTombstone(files.ledger, memberA, syntheticKey, syntheticScope, files.head,
      "2026-12-02T01:02:00.000Z", files.witness), false);
    assert.equal((await readWithdrawalWitness(files.witness, syntheticKey, syntheticScope)).entries.length, 2,
      "retry must durably catch the witness up without duplicating the member record");
    assert.equal((await readTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head)).contains(memberA), true);

    await assert.rejects(
      initializeWithdrawalWitness(files.witness, files.ledger, syntheticKey, syntheticScope, files.head),
      /fresh genesis ledger/,
      "witness bootstrap must not be used to bless a non-empty ledger after a missing witness",
    );
  } finally {
    await rm(files.root, { recursive: true, force: true });
  }
});

test("concurrent withdrawal appends remain serialized and the independent witness catches up", async () => {
  const files = await fixturePaths();
  try {
    await initializeTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head,
      "2026-12-02T02:00:00.000Z");
    await initializeWithdrawalWitness(files.witness, files.ledger, syntheticKey, syntheticScope, files.head);

    const appendWithContentionRetry = async (member) => {
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          return await appendWithdrawalTombstone(files.ledger, member, syntheticKey, syntheticScope,
            files.head, "2026-12-02T02:01:00.000Z", files.witness);
        } catch (error) {
          if (error?.code !== "EEXIST" || attempt === 29) throw error;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      }
      assert.fail("concurrent append did not acquire the ledger and witness locks");
    };

    const results = await Promise.all([
      appendWithContentionRetry(memberA),
      appendWithContentionRetry(memberB),
    ]);
    assert.deepEqual(results, [true, true]);

    const ledger = await readTombstoneLedger(files.ledger, syntheticKey, syntheticScope, files.head);
    const witness = await readWithdrawalWitness(files.witness, syntheticKey, syntheticScope);
    assert.equal(ledger.entries.length, 3);
    assert.equal(witness.entries.length, 3);
    assert.equal(ledger.contains(memberA), true);
    assert.equal(ledger.contains(memberB), true);
    assert.deepEqual(witness.entries.map((entry) => entry.ledgerSignature),
      ledger.entries.map((entry) => entry.signature));
  } finally {
    await rm(files.root, { recursive: true, force: true });
  }
});
