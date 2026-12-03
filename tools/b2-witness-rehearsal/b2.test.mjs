import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  appendWithdrawalTombstone, initializeTombstoneLedger, initializeWithdrawalWitness,
} from "../../lib/withdrawal-tombstones.mjs";
import { openSyntheticB2Witness, SYNTHETIC_PREFIX, SYNTHETIC_SCOPE } from "./b2.mjs";
import { createRemoteWithdrawalWitness, drainVerifiedWithdrawals } from "../../lib/remote-withdrawal-witness.mjs";
import { processVerifiedWithdrawal, WithdrawalRequestBlocked } from "../../lib/withdrawal-runner.mjs";

const now = Date.parse("2026-12-02T00:00:00Z");
const options = {
  accountId: "testaccount123", bucketId: "testbucket123", bucketName: "lt-witness-rehearsal-test",
  keyId: "testkey1234", applicationKey: "testsecret123",
  runId: "0123456789abcdef01234567", verifiedFreeAccount: true, now: () => now,
};
const prefix = SYNTHETIC_PREFIX + options.runId + "/";
const json = (value) => new Response(JSON.stringify(value));
const allowed = ["writeFiles", "readFileRetentions", "listBuckets", "readFiles", "listFiles", "readBucketRetentions"];

test("a fresh queue cycle resumes durable work after a Witness outage", async () => {
  const member = randomUUID();
  const pending = [{ owner_id: member }];
  const attempts = [];
  const db = { from(table) {
    assert.equal(table, "lt_withdrawals");
    return {
      select(column) { assert.equal(column, "owner_id"); return this; },
      not(column, operator, value) {
        assert.deepEqual([column, operator, value], ["reauthenticated_at", "is", null]);
        return this;
      },
      order() { return this; },
      async limit() { return { data: [...pending] }; },
    };
  } };
  await assert.rejects(drainVerifiedWithdrawals(db, { async process(_db, id) {
    attempts.push(id);
    throw new Error("Witness unavailable");
  }, async confirmCompleted() { assert.fail("unknown outage was treated as completion"); } }), /Witness unavailable/);
  assert.deepEqual(await drainVerifiedWithdrawals(db, { async process(_db, id) {
    attempts.push(id);
    pending.shift();
    return true;
  }, async confirmCompleted() { assert.fail("unexpected completion check"); } }),
  { completed: 1, deferred: 0, nextCursor: null });
  assert.deepEqual(attempts, [member, member]);
});

test("a deferred request advances the queue cursor and an ambiguous Auth delete is reconciled read-only", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "lt-worker-reconcile-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ledgerPath = path.join(root, "ledger");
  const headPath = path.join(root, "head");
  const witnessPath = path.join(root, "witness");
  const backupRoot = path.join(root, "backups");
  await mkdir(backupRoot);
  const key = randomBytes(32);
  const scope = SYNTHETIC_SCOPE;
  await initializeTombstoneLedger(ledgerPath, key, scope, headPath);
  await initializeWithdrawalWitness(witnessPath, ledgerPath, key, scope, headPath);
  const state = fixture();
  const transport = await openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  await transport.sync(await readFile(witnessPath, "utf8"), key, { initialize: true });
  const adapter = createRemoteWithdrawalWitness({ ledgerPath, headPath, backupRoot, key, scope, transport });
  const blocked = "00000000-0000-4000-8000-000000000001";
  const member = "00000000-0000-4000-8000-000000000002";
  let deleted = false;
  let deleteCalls = 0;
  const db = {
    from() {
      let pageLimit;
      let cursor = "";
      return {
        select() { return this; },
        not() { return this; },
        order() { return this; },
        limit(value) { pageLimit = value; return this; },
        gt(_column, value) { cursor = value; return this; },
        then(resolve) { resolve({ data: [blocked, member].filter((id) => id > cursor)
          .slice(0, pageLimit).map((owner_id) => ({ owner_id })) }); },
        eq() { return this; },
        async maybeSingle() { return { data: deleted ? null : { requested_at: "known", reauthenticated_at: "known" } }; },
      };
    },
    async rpc() { return { data: [] }; },
    auth: { admin: {
      async deleteUser() { deleteCalls++; deleted = true; throw new Error("response lost"); },
      async getUserById() { return { error: { status: 404, code: "user_not_found" } }; },
    } },
  };
  const processor = {
    async process(client, id) {
      if (id === blocked) throw new WithdrawalRequestBlocked("fixture needs review");
      return adapter.process(client, id);
    },
    confirmCompleted: adapter.confirmCompleted,
  };
  const first = await drainVerifiedWithdrawals(db, processor, 1);
  assert.deepEqual(first, { completed: 0, deferred: 1, nextCursor: blocked });
  assert.deepEqual(await drainVerifiedWithdrawals(db, processor, 2, first.nextCursor),
    { completed: 1, deferred: 0, nextCursor: null });
  assert.equal(deleteCalls, 1);
});

test("operator adapter stops deletion on a lost receipt and gates recovery replay on exact remote history", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "lt-remote-operator-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ledgerPath = path.join(root, "ledger");
  const headPath = path.join(root, "head");
  const witnessPath = path.join(root, "witness");
  const backupRoot = path.join(root, "backups");
  await mkdir(backupRoot);
  const key = randomBytes(32);
  const scope = SYNTHETIC_SCOPE;
  await initializeTombstoneLedger(ledgerPath, key, scope, headPath);
  await initializeWithdrawalWitness(witnessPath, ledgerPath, key, scope, headPath);
  const oldLedger = await readFile(ledgerPath);
  const oldHead = await readFile(headPath);
  const state = fixture();
  const connect = () => openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  const transport = await connect();
  await transport.sync(await readFile(witnessPath, "utf8"), key, { initialize: true });
  const adapter = createRemoteWithdrawalWitness({ ledgerPath, headPath, backupRoot, key, scope, transport });
  const member = randomUUID();
  const active = randomUUID();
  const newDatabase = () => {
    const calls = [];
    let photos = [{ bucket: "tortoise-post-images", path: member + "/synthetic.png" }];
    return {
      calls,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => {
        calls.push("pending-request");
        return { data: { requested_at: new Date(now).toISOString(), reauthenticated_at: new Date(now).toISOString() } };
      } }) }) }),
      async rpc(name) { calls.push(name); return { data: photos }; },
      storage: { from: () => ({ async remove() { calls.push("storage"); photos = []; return {}; } }) },
      auth: { admin: {
        async deleteUser(id) { calls.push(id); return {}; },
        async getUserById() { return { error: { status: 404, code: "user_not_found" } }; },
      } },
    };
  };
  const db = newDatabase();
  state.fail = "b2_list_file_versions";
  await assert.rejects(adapter.process(db, member), /communication failed/);
  assert.deepEqual(db.calls, []);
  state.fail = "";
  state.loseReply = true;
  await assert.rejects(adapter.process(db, member), /communication failed/);
  assert.deepEqual(db.calls, ["pending-request"]);
  assert.equal(state.versions.length, 2);
  state.loseReply = false;
  await adapter.process(db, member);
  assert.equal(state.versions.length, 2);
  assert.ok(db.calls.includes("storage") && db.calls.includes(member));

  const recovery = createRemoteWithdrawalWitness({ ledgerPath, headPath, backupRoot, key, scope, transport: await connect() });
  assert.equal(await recovery.confirmCompleted(db, member), true);
  assert.equal(await recovery.confirmCompleted({}, active), false);
  const restored = newDatabase();
  state.fail = "b2_list_file_versions";
  await assert.rejects(recovery.recover(() => assert.fail("restore started without remote verification")), /communication failed/);
  state.fail = "";
  await recovery.recover(async (ledger) => {
    for (const id of [member, active].filter((id) => ledger.contains(id))) {
      await processVerifiedWithdrawal(restored, id);
    }
  });
  assert.ok(restored.calls.includes(member) && !restored.calls.includes(active));

  await writeFile(ledgerPath, oldLedger);
  await writeFile(headPath, oldHead);
  await assert.rejects(recovery.recover(() => assert.fail("restore started")), /rollback detected/);
});

function fixture() {
  const versions = [];
  const methods = [];
  const contents = new Map();
  const state = { versions, methods, contents, allowed: [...allowed], locked: true, fail: "", quota: false };
  state.fetchImpl = async (url, init) => {
    const name = url.pathname.split("/").at(-1);
    methods.push(name);
    assert.equal(init.redirect, "error");
    if (state.fail === name) throw new Error("test transport unavailable");
    switch (name) {
      case "b2_authorize_account":
        return json({ accountId: options.accountId, authorizationToken: "temporary-auth", apiInfo: { storageApi: {
          apiUrl: "https://api001.backblazeb2.com",
          downloadUrl: "https://f001.backblazeb2.com",
          allowed: { buckets: [{ id: options.bucketId, name: options.bucketName }], namePrefix: prefix, capabilities: state.allowed },
        } } });
      case "b2_list_buckets":
        assert.equal(init.method, "POST");
        assert.equal(init.headers.Authorization, "temporary-auth");
        assert.equal(init.headers["Content-Type"], "application/json");
        assert.equal(url.search, "");
        assert.deepEqual(JSON.parse(init.body), { accountId: options.accountId, bucketId: options.bucketId });
        return json({ buckets: [{
          bucketId: options.bucketId, bucketName: options.bucketName, bucketType: "allPrivate", lifecycleRules: [],
          fileLockConfiguration: { isClientAuthorizedToRead: true, value: { isFileLockEnabled: state.locked,
            defaultRetention: { mode: "compliance", period: { duration: 2, unit: "days" } } } },
        }] });
      case "b2_list_file_versions":
        assert.equal(url.searchParams.get("prefix"), prefix);
        if (state.paginated && versions.length > 1) {
          if (!url.searchParams.has("startFileName")) {
            return json({ files: versions.slice(0, 1), nextFileName: versions[1].fileName, nextFileId: versions[1].fileId });
          }
          assert.equal(url.searchParams.get("startFileName"), versions[1].fileName);
          assert.equal(url.searchParams.get("startFileId"), versions[1].fileId);
          return json({ files: state.skipCursor ? [] : versions.slice(1), nextFileName: null, nextFileId: null });
        }
        return json({ files: versions, nextFileName: state.truncated ? prefix + "another.json" : null, nextFileId: null });
      case "b2_download_file_by_id":
        return new Response(contents.get(url.searchParams.get("fileId")));
      case "b2_get_upload_url":
        return json({ bucketId: options.bucketId, uploadUrl: state.uploadEndpoint ?? "https://pod001.backblazeb2.com/upload", authorizationToken: "upload-test-auth" });
      case "upload": {
        if (state.quota) return new Response("do not leak provider response", { status: 403 });
        const fileName = decodeURIComponent(init.headers["X-Bz-File-Name"]);
        const fileId = "file-" + versions.length;
        assert.ok(!("X-Bz-File-Retention-Mode" in init.headers));
        versions.push({ action: "upload", fileName, fileId, contentLength: Buffer.byteLength(init.body),
          fileRetention: { isClientAuthorizedToRead: true, value: { mode: "compliance", retainUntilTimestamp: now + 86400000 } } });
        contents.set(fileId, init.body);
        if (state.loseReply) throw new Error("test response lost after durable write");
        return json({ fileId });
      }
      default:
        throw new Error("unexpected B2 operation");
    }
  };
  return state;
}

async function witnessText(t) {
  const root = await mkdtemp(path.join(tmpdir(), "lt-b2-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ledger = path.join(root, "ledger");
  const head = path.join(root, "head");
  const witness = path.join(root, "witness");
  const key = randomBytes(32);
  const at = new Date(now).toISOString();
  await initializeTombstoneLedger(ledger, key, SYNTHETIC_SCOPE, head, at);
  await initializeWithdrawalWitness(witness, ledger, key, SYNTHETIC_SCOPE, head);
  const genesis = await readFile(witness, "utf8");
  await appendWithdrawalTombstone(ledger, randomUUID(), key, SYNTHETIC_SCOPE, head, at, witness);
  return { key, genesis, latest: await readFile(witness, "utf8") };
}

test("verifies bounded pages and blocks a missing cursor version, cross-page fork or replacement HMAC key", async (t) => {
  const { key, genesis, latest } = await witnessText(t);
  const state = fixture();
  const remote = await openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  await remote.sync(genesis, key, { initialize: true });
  await remote.sync(latest, key);
  state.paginated = true;
  await remote.verify(latest, key);
  const longerRecoveryWindow = await openSyntheticB2Witness({
    ...options, fetchImpl: state.fetchImpl, minimumRemainingRetentionMs: 2 * 86400000,
  });
  await assert.rejects(longerRecoveryWindow.verify(latest, key), /lacks active Compliance retention/);
  state.skipCursor = true;
  await assert.rejects(remote.verify(latest, key), /incomplete/);
  state.skipCursor = false;
  await assert.rejects(remote.verify(latest, randomBytes(32)), /signature verification failed/);
  await remote.verify(latest, key);
  state.versions.splice(1, 0, { ...state.versions[0], fileId: "another-host-version" });
  await assert.rejects(remote.verify(latest, key), /shadowed, or duplicate/);
});

test("multi-host gate rejects uncoordinated writers and a stale host after the first writer commits", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "lt-multi-host-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const key = randomBytes(32);
  const scope = SYNTHETIC_SCOPE;
  const backupRoot = path.join(root, "backups");
  await mkdir(backupRoot);
  const paths = (host) => ({ ledgerPath: path.join(root, host, "ledger"), headPath: path.join(root, host, "head") });
  const a = paths("a");
  const b = paths("b");
  await initializeTombstoneLedger(a.ledgerPath, key, scope, a.headPath);
  await mkdir(path.dirname(b.ledgerPath));
  await writeFile(b.ledgerPath, await readFile(a.ledgerPath));
  await writeFile(b.headPath, await readFile(a.headPath));
  const witness = path.join(root, "witness");
  await initializeWithdrawalWitness(witness, a.ledgerPath, key, scope, a.headPath);
  const state = fixture();
  const connect = () => openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  const transport = await connect();
  await transport.sync(await readFile(witness, "utf8"), key, { initialize: true });
  const shared = { backupRoot, key, scope, multiHost: true };
  assert.throws(() => createRemoteWithdrawalWitness({ ...shared, ...a, transport }), /shared coordinator/);
  let held = false;
  const coordinator = { async runExclusive(scopeKey, action) {
    assert.equal(scopeKey, scope);
    if (held) throw new Error("writer already holds scope");
    held = true;
    try { return await action(); } finally { held = false; }
  } };
  const first = createRemoteWithdrawalWitness({ ...shared, ...a, transport, coordinator });
  const second = createRemoteWithdrawalWitness({ ...shared, ...b, transport: await connect(), coordinator });
  const member = randomUUID();
  let signalPrepared;
  let release;
  const prepared = new Promise((resolve) => { signalPrepared = resolve; });
  const continueFirst = new Promise((resolve) => { release = resolve; });
  const firstRun = first.process({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: { requested_at: new Date(now).toISOString(), reauthenticated_at: new Date(now).toISOString() },
    }) }) }) }),
    async rpc(name) {
      if (name === "lt_prepare_withdrawal") { signalPrepared(); await continueFirst; }
      return { data: [] };
    },
    auth: { admin: {
      async deleteUser() { return {}; },
      async getUserById() { return { error: { status: 404, code: "user_not_found" } }; },
    } },
  }, member);
  try {
    await Promise.race([prepared, firstRun]);
    await assert.rejects(second.process({}, randomUUID()), /already holds scope/);
  } finally {
    release();
    await firstRun;
  }
  await assert.rejects(second.process({}, randomUUID()), /rollback detected/);
  assert.equal(state.versions.length, 2);
});

test("reads pinned versions, survives a lost receipt without duplicate writes, blocks joint local rollback", async (t) => {
  const state = fixture();
  const witnesses = await witnessText(t);
  const open = () => openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  const remote = await open();
  await remote.sync(witnesses.genesis, witnesses.key, { initialize: true });
  state.loseReply = true;
  await assert.rejects(remote.sync(witnesses.latest, witnesses.key), /communication failed/);
  state.loseReply = false;
  const fresh = await open();
  assert.equal((await fresh.sync(witnesses.latest, witnesses.key)).writes, 0);
  await fresh.verify(witnesses.latest, witnesses.key);
  await assert.rejects(fresh.verify(witnesses.genesis, witnesses.key), /rollback detected/);
  assert.equal(state.versions.length, 2);
  assert.deepEqual([...new Set(state.methods)].sort(), [
    "b2_authorize_account", "b2_download_file_by_id", "b2_get_upload_url", "b2_list_buckets", "b2_list_file_versions", "upload",
  ]);
});

test("stops on hidden, duplicate, missing, expired or tampered versions and incomplete listings", async (t) => {
  const { key, genesis } = await witnessText(t);
  for (const anomaly of ["hide", "duplicate", "missing", "expired", "tampered", "truncated"]) {
    const state = fixture();
    const remote = await openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
    await remote.sync(genesis, key, { initialize: true });
    const version = state.versions[0];
    if (anomaly === "hide") version.action = "hide";
    if (anomaly === "duplicate") state.versions.push({ ...version });
    if (anomaly === "missing") state.versions.length = 0;
    if (anomaly === "expired") version.fileRetention.value.retainUntilTimestamp = now;
    if (anomaly === "tampered") {
      const data = state.contents.get(version.fileId);
      state.contents.set(version.fileId, data.replace(/"signature":"[a-f0-9]+"/, '"signature":"' + "0".repeat(64) + '"'));
    }
    if (anomaly === "truncated") state.truncated = true;
    await assert.rejects(remote.verify(genesis, key), undefined, anomaly);
  }
});

test("requires no-payment verification, exact key permissions, active retention and approved transport", async (t) => {
  const { key, genesis, latest } = await witnessText(t);
  const unverified = fixture();
  await assert.rejects(openSyntheticB2Witness({ ...options, verifiedFreeAccount: false, fetchImpl: unverified.fetchImpl }), /no-payment/);
  assert.deepEqual(unverified.methods, []);

  const broad = fixture();
  broad.allowed.push("deleteFiles");
  await assert.rejects(openSyntheticB2Witness({ ...options, fetchImpl: broad.fetchImpl }), /excess capabilities/);
  assert.deepEqual(broad.methods, ["b2_authorize_account"]);

  const state = fixture();
  const remote = await openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  state.locked = false;
  await assert.rejects(remote.sync(genesis, key, { initialize: true }), /Compliance/);
  state.locked = true;
  state.uploadEndpoint = "https://backblazeb2.com.evil.example/upload";
  await assert.rejects(remote.sync(genesis, key, { initialize: true }), /unexpected Backblaze endpoint/);
  delete state.uploadEndpoint;
  assert.equal(state.versions.length, 0);
  await remote.sync(genesis, key, { initialize: true });
  state.fail = "b2_list_file_versions";
  await assert.rejects(remote.sync(latest, key), /communication failed/);
  state.fail = "";
  state.quota = true;
  await assert.rejects(remote.sync(latest, key), /B2 returned HTTP 403/);
  assert.equal(state.versions.length, 1);
});

test("stops before sending an upload after its bounded write budget", async (t) => {
  const { key, genesis } = await witnessText(t);
  const state = fixture();
  const remote = await openSyntheticB2Witness({ ...options, fetchImpl: state.fetchImpl });
  state.quota = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    await assert.rejects(remote.sync(genesis, key, { initialize: true }), /HTTP 403/);
  }
  await assert.rejects(remote.sync(genesis, key, { initialize: true }), /write budget/);
  assert.equal(state.methods.filter((item) => item === "upload").length, 4);
});
