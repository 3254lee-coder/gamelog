import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyWithdrawalWitness } from "../../lib/withdrawal-tombstones.mjs";

export const SYNTHETIC_SCOPE = "witnessrehearsal0000";
export const SYNTHETIC_PREFIX = "lt-witness-synthetic-v1/";
const capabilities = ["listBuckets", "listFiles", "readBucketRetentions", "readFileRetentions", "readFiles", "writeFiles"];
const maxEntries = 4;
const maxRecordBytes = 4096;
const maxRequests = 72;
const dayMs = 24 * 60 * 60 * 1000;

function b2Url(input, suffix = "") {
  const url = new URL(input);
  assert.ok(url.protocol === "https:" && url.hostname.endsWith(".backblazeb2.com") &&
    !url.port && !url.username && !url.password && !url.search && !url.hash,
    "unexpected Backblaze endpoint");
  if (suffix) {
    assert.equal(url.pathname, "/", "unexpected Backblaze base endpoint");
    url.pathname = "/b2api/v4/" + suffix;
  }
  return url;
}

async function readBounded(response, limit) {
  assert.ok(response.body, "empty B2 response");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      assert.ok(length <= limit, "B2 response exceeded rehearsal budget");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function openSyntheticB2Witness({
  accountId, bucketId, bucketName, keyId, applicationKey, runId, verifiedFreeAccount,
  fetchImpl = globalThis.fetch, now = Date.now,
}) {
  assert.equal(verifiedFreeAccount, true, "verify the dedicated no-payment test account before connecting");
  assert.match(bucketName ?? "", /^lt-witness-rehearsal-[a-z0-9-]{4,40}$/);
  assert.match(runId ?? "", /^[0-9a-f]{24}$/);
  for (const id of [accountId, bucketId, keyId]) assert.match(id ?? "", /^[a-zA-Z0-9]{8,128}$/);
  assert.match(applicationKey ?? "", /^[a-zA-Z0-9]{8,128}$/, "missing restricted rehearsal application key");
  const prefix = SYNTHETIC_PREFIX + runId + "/";
  let requests = 0;
  let writes = 0;
  let synchronizing = false;

  async function request(url, { method = "GET", headers = {}, body, limit = 65536 } = {}) {
    assert.ok(requests < maxRequests, "B2 rehearsal request budget exhausted");
    requests++;
    let response;
    try {
      response = await fetchImpl(url, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(8000) });
    } catch {
      throw new Error("B2 communication failed; processing stopped");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error("B2 returned HTTP " + response.status + "; processing stopped");
    }
    try {
      return await readBounded(response, limit);
    } catch {
      throw new Error("B2 response could not be safely read; processing stopped");
    }
  }

  const authUrl = b2Url("https://api.backblazeb2.com", "b2_authorize_account");
  const basic = Buffer.from(keyId + ":" + applicationKey).toString("base64");
  const auth = JSON.parse(await request(authUrl, { headers: { Authorization: "Basic " + basic } }));
  const api = auth.apiInfo?.storageApi;
  assert.ok(auth.accountId === accountId && typeof auth.authorizationToken === "string" && auth.authorizationToken &&
    api?.allowed?.buckets?.length === 1 && api.allowed.buckets[0].id === bucketId &&
    api.allowed.buckets[0].name === bucketName && api.allowed.namePrefix === prefix,
    "B2 key must be restricted to the dedicated bucket and run prefix");
  assert.ok(Array.isArray(api.allowed.capabilities) &&
    [...api.allowed.capabilities].sort().join(",") === capabilities.join(","),
    "B2 rehearsal key has incorrect or excess capabilities");

  const authHeaders = { Authorization: auth.authorizationToken };
  const uploadName = (seq) => prefix + String(seq).padStart(8, "0") + ".json";

  async function query(operation, values) {
    const url = b2Url(api.apiUrl, operation);
    for (const [name, value] of Object.entries(values)) url.searchParams.set(name, String(value));
    return JSON.parse(await request(url, { headers: authHeaders }));
  }

  async function confirmBucket() {
    const result = await query("b2_list_buckets", { accountId, bucketId });
    const bucket = result.buckets?.[0];
    const lock = bucket?.fileLockConfiguration;
    const retention = lock?.value?.defaultRetention;
    const retentionDays = retention?.period?.duration;
    assert.ok(result.buckets?.length === 1 && bucket.bucketId === bucketId && bucket.bucketName === bucketName &&
      bucket.bucketType === "allPrivate" && lock.isClientAuthorizedToRead === true && lock.value.isFileLockEnabled === true &&
      retention.mode === "compliance" && retention.period.unit === "days" && Number.isInteger(retentionDays) &&
      retentionDays >= 1 && retentionDays <= 7,
      "B2 private bucket must have default Compliance retention of one to seven days");
    assert.ok(Array.isArray(bucket.lifecycleRules) && bucket.lifecycleRules.length === 0 &&
      !(bucket.replicationConfiguration?.asReplicationSource?.replicationRules?.length),
      "B2 rehearsal bucket must not use lifecycle transitions or replication");
  }

  async function verifyRemote(expected, key) {
    const result = await query("b2_list_file_versions", { bucketId, prefix, maxFileCount: maxEntries + 1 });
    assert.ok(Array.isArray(result.files) && !result.nextFileName && !result.nextFileId && result.files.length <= maxEntries,
      "incomplete or excessive B2 version listing");
    const seen = new Set();
    const contents = [];
    for (const [seq, version] of result.files.entries()) {
      assert.ok(version.action === "upload" && !seen.has(version.fileName) && version.fileName === uploadName(seq) &&
        typeof version.fileId === "string" && version.fileId && Number.isSafeInteger(version.contentLength) &&
        version.contentLength > 0 && version.contentLength <= maxRecordBytes,
        "unexpected, missing, shadowed, or duplicate B2 version");
      seen.add(version.fileName);
      const retention = version.fileRetention;
      assert.ok(retention?.isClientAuthorizedToRead === true && retention.value?.mode === "compliance" &&
        Number.isSafeInteger(retention.value.retainUntilTimestamp) && retention.value.retainUntilTimestamp > now(),
        "B2 version lacks active Compliance retention");
      const url = b2Url(api.downloadUrl, "b2_download_file_by_id");
      url.searchParams.set("fileId", version.fileId);
      const text = await request(url, { headers: authHeaders, limit: maxRecordBytes });
      assert.equal(Buffer.byteLength(text), version.contentLength, "B2 version length differs");
      contents.push(text);
    }
    if (!contents.length) return [];
    const { entries } = verifyWithdrawalWitness(contents.join("\n"), key, SYNTHETIC_SCOPE);
    assert.ok(entries.length <= expected.length, "B2 Witness is ahead of local ledger; rollback detected");
    for (const [seq, entry] of entries.entries()) {
      assert.equal(entry.signature === expected[seq].signature, true, "B2 Witness does not match local history");
    }
    return entries;
  }

  return {
    async verify(witnessText, key) {
      const { entries } = verifyWithdrawalWitness(witnessText, key, SYNTHETIC_SCOPE);
      assert.ok(entries.length <= maxEntries, "synthetic Witness entry budget exceeded");
      await confirmBucket();
      assert.equal((await verifyRemote(entries, key)).length, entries.length, "B2 Witness is incomplete; processing stopped");
    },
    async sync(witnessText, key, { initialize = false } = {}) {
      assert.ok(!synchronizing, "B2 Witness synchronization already in progress");
      synchronizing = true;
      try {
        const { entries } = verifyWithdrawalWitness(witnessText, key, SYNTHETIC_SCOPE);
        assert.ok(entries.length <= maxEntries, "synthetic Witness entry budget exceeded");
        await confirmBucket();
        let remote = await verifyRemote(entries, key);
        assert.ok(remote.length || (initialize && entries.length === 1), "B2 Witness genesis is unavailable; processing stopped");
        while (remote.length < entries.length) {
          assert.ok(writes < maxEntries, "synthetic Witness write budget exceeded");
          const sequence = remote.length;
          const body = JSON.stringify(entries[sequence]);
          assert.ok(Buffer.byteLength(body) <= maxRecordBytes, "synthetic Witness entry exceeds the byte budget");
          const upload = await query("b2_get_upload_url", { bucketId });
          assert.ok(upload.bucketId === bucketId && typeof upload.authorizationToken === "string" && upload.authorizationToken,
            "B2 upload target was not verified");
          writes++;
          await request(b2Url(upload.uploadUrl), {
            method: "POST",
            headers: {
              Authorization: upload.authorizationToken,
              "Content-Type": "application/json",
              "X-Bz-File-Name": encodeURIComponent(uploadName(sequence)),
              "X-Bz-Content-Sha1": createHash("sha1").update(body).digest("hex"),
            },
            body,
          });
          remote = await verifyRemote(entries, key);
          assert.equal(remote.length, sequence + 1, "B2 write was not confirmed; processing stopped");
        }
        return { entries: remote.length, writes, requests };
      } finally {
        synchronizing = false;
      }
    },
  };
}
