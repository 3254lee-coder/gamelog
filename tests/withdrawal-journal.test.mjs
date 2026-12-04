import assert from "node:assert/strict";
import { test } from "node:test";
import { createWithdrawalJournal, withdrawalJournalBucket } from "../lib/withdrawal-journal.mjs";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function fixture() {
  const files = new Map();
  const pending = new Set([A, B]);
  const mutations = [];
  let failAfterUpdate = false;
  const bucket = {
    async upload(name, data, { upsert }) {
      assert.equal(upsert, false);
      if (files.has(name)) return { error: true };
      files.set(name, data);
      return {};
    },
    async download(name) {
      return files.has(name) ? { data: new Blob([files.get(name)]) } : { error: true };
    },
    async update(name, data) {
      files.set(name, data);
      if (failAfterUpdate) throw new Error("lost acknowledgement");
      return {};
    },
    async remove([name]) {
      files.delete(name);
      return { data: [{ name }] };
    },
  };
  const storage = {
    from: () => bucket,
    async getBucket(id) { return { data: { id, public: false } }; },
  };
  const journal = createWithdrawalJournal(storage, "abcdefghijklmnopqrst", "33333333-3333-4333-8333-333333333333", Buffer.alloc(32, 21));
  const db = {
    from(table) {
      assert.equal(table, "lt_withdrawals");
      return { select() {
        return {
          eq(_column, member) {
            return { async maybeSingle() {
              return { data: pending.has(member) ? { requested_at: "verified", reauthenticated_at: "verified" } : null };
            } };
          },
          not() {
            let after = "";
            let limit;
            return {
              order() { return this; },
              limit(count) { limit = count; return this; },
              gt(_column, value) { after = value; return this; },
              then(resolve) {
                resolve({ data: [...pending].sort().filter((id) => id > after).slice(0, limit).map((owner_id) => ({ owner_id })) });
              },
            };
          },
        };
      } };
    },
    async rpc(name, { member }) {
      if (name === "lt_prepare_withdrawal") {
        const saved = await journal.exportRecovery();
        assert.ok(journal.verifyRecovery(saved.contents, saved.revision).contains(member));
        mutations.push(member);
      }
      return { data: [] };
    },
    auth: { admin: {
      async deleteUser(member) { pending.delete(member); return {}; },
      async getUserById(member) {
        return pending.has(member) ? { data: { user: { id: member } } } : { error: { status: 404, code: "user_not_found" } };
      },
    } },
  };
  return { files, pending, mutations, journal, db, storage, loseUpdate() { failAfterUpdate = true; }, resume() { failAfterUpdate = false; } };
}

test("Storage journal refuses missing files and a second worker, and rejects an old or modified recovery export", async () => {
  const f = fixture();
  await assert.rejects(f.journal.drain(f.db), /file is unavailable/);
  await f.journal.initialize();
  const before = await f.journal.exportRecovery();
  const runs = await Promise.allSettled([f.journal.drain(f.db, 1), f.journal.drain(f.db, 1)]);
  assert.equal(runs.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(runs.find((result) => result.status === "rejected").reason.message, "Withdrawal execution lock could not be acquired");
  assert.deepEqual(f.mutations, [A]);
  const after = await f.journal.exportRecovery();
  assert.equal(after.contents.includes(A), false);
  assert.equal(f.journal.verifyRecovery(after.contents, after.revision).contains(A), true);
  assert.throws(() => f.journal.verifyRecovery(before.contents, after.revision), /revision/);
  const altered = JSON.parse(after.contents);
  altered.payload[0] = [];
  assert.throws(() => f.journal.verifyRecovery(JSON.stringify(altered), after.revision), /verification/);
  assert.deepEqual(await f.journal.drain(f.db, 1), { completed: 1, deferred: 0 });
  assert.deepEqual(f.mutations, [A, B]);
});

test("lost Storage write acknowledgement blocks all mutation and allows an idempotent later retry", async () => {
  const f = fixture();
  await f.journal.initialize();
  f.loseUpdate();
  await assert.rejects(f.journal.drain(f.db), /update could not be confirmed/);
  assert.deepEqual(f.mutations, []);
  const after = await f.journal.exportRecovery();
  assert.ok(f.journal.verifyRecovery(after.contents, after.revision).contains(A));
  f.resume();
  assert.deepEqual(await f.journal.drain(f.db), { completed: 2, deferred: 0 });
  assert.deepEqual(f.mutations, [A, B]);
});

test("a public bucket and an unreconciled execution lock each stop the worker", async () => {
  const f = fixture();
  await f.journal.initialize();
  f.files.set("worker.lock", Buffer.from("unreconciled owner"));
  await assert.rejects(f.journal.drain(f.db), /lock could not be acquired/);
  f.storage.getBucket = async () => ({ data: { id: withdrawalJournalBucket, public: true } });
  await assert.rejects(f.journal.drain(f.db), /Private withdrawal recovery bucket/);
  assert.deepEqual(f.mutations, []);
});
