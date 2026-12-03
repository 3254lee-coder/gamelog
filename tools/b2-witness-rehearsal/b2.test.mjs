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
import { createRemoteWithdrawalWitness } from "../../lib/remote-withdrawal-witness.mjs";
import { processVerifiedWithdrawal } from "../../lib/withdrawal-runner.mjs";

const now = Date.parse("2026-12-02T00:00:00Z");
const options = {
  accountId: "testaccount123", bucketId: "testbucket123", bucketName: "lt-witness-rehearsal-test",
  keyId: "testkey1234", applicationKey: "testsecret123",
  runId: "0123456789abcdef01234567", verifiedFreeAccount: true, now: () => now,
};
const prefix = SYNTHETIC_PREFIX + options.runId + "/";
const json = (value) => new Response(JSON.stringify(value));
const allowed = ["writeFiles", "readFileRetentions", "listBuckets", "readFiles", "listFiles", "readBucketRetentions"];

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
      async rpc(name) { calls.push(name); return { data: photos }; },
      storage: { from: () => ({ async remove() { calls.push("storage"); photos = []; return {}; } }) },
      auth: { admin: { async deleteUser(id) { calls.push(id); return {}; } } },
    };
  };
  const db = newDatabase();
  state.fail = "b2_list_file_versions";
  await assert.rejects(adapter.process(db, member), /communication failed/);
  assert.deepEqual(db.calls, []);
  state.fail = "";
  state.loseReply = true;
  await assert.rejects(adapter.process(db, member), /communication failed/);
  assert.deepEqual(db.calls, ["lt_prepare_withdrawal"]);
  assert.equal(state.versions.length, 2);
  state.loseReply = false;
  await adapter.process(db, member);
  assert.equal(state.versions.length, 2);
  assert.ok(db.calls.includes("storage") && db.calls.includes(member));

  const recovery = createRemoteWithdrawalWitness({ ledgerPath, headPath, backupRoot, key, scope, transport: await connect() });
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
