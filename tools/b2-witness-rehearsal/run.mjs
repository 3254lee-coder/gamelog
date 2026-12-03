import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  appendWithdrawalTombstone, initializeTombstoneLedger, initializeWithdrawalWitness, readTombstoneLedger,
} from "../../lib/withdrawal-tombstones.mjs";
import { openSyntheticB2Witness, SYNTHETIC_SCOPE } from "./b2.mjs";

const {
  LT_B2_REHEARSAL_ACCOUNT: accountId, LT_B2_REHEARSAL_BUCKET_ID: bucketId,
  LT_B2_REHEARSAL_BUCKET: bucketName, LT_B2_REHEARSAL_KEY_ID: keyId,
  LT_B2_REHEARSAL_KEY: applicationKey, LT_B2_REHEARSAL_RUN: runId,
  LT_B2_REHEARSAL_FREE_VERIFIED: free,
} = process.env;

const root = await mkdtemp(path.join(tmpdir(), "lt-b2-synthetic-"));
try {
  const ledger = path.join(root, "ledger.jsonl");
  const head = path.join(root, "head.json");
  const witness = path.join(root, "witness.jsonl");
  const key = randomBytes(32);
  await initializeTombstoneLedger(ledger, key, SYNTHETIC_SCOPE, head);
  await initializeWithdrawalWitness(witness, ledger, key, SYNTHETIC_SCOPE, head);
  const genesis = await readFile(witness, "utf8");
  const options = { accountId, bucketId, bucketName, keyId, applicationKey, runId, verifiedFreeAccount: free === "1" };
  const remote = await openSyntheticB2Witness(options);
  await remote.sync(genesis, key, { initialize: true });
  await appendWithdrawalTombstone(ledger, randomUUID(), key, SYNTHETIC_SCOPE, head, new Date().toISOString(), witness);
  const finalWitness = await readFile(witness, "utf8");
  const ledgerState = await readTombstoneLedger(ledger, key, SYNTHETIC_SCOPE, head);
  if (ledgerState.entries.length !== 2) throw new Error("Synthetic ledger preparation failed");
  const result = await remote.sync(finalWitness, key);
  const replay = await remote.sync(finalWitness, key);
  if (replay.writes !== result.writes) throw new Error("Repeated sync created another version");
  const fresh = await openSyntheticB2Witness(options);
  await fresh.verify(finalWitness, key);
  try {
    await fresh.verify(genesis, key);
    throw new Error("Synthetic rollback was accepted");
  } catch (error) {
    if (!/rollback detected/.test(error.message)) throw error;
  }
  console.log("PASS: live synthetic B2 retention, fresh verification, replay and local rollback");
} catch {
  console.error("B2 synthetic rehearsal stopped. Check the scoped test account, retention and API response.");
  process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
