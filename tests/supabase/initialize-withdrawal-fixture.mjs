import {
  assertLedgerOutsideRoot,
  assertWitnessIndependent,
  initializeTombstoneLedger,
  initializeWithdrawalWitness,
  parseLedgerKey,
} from "../../lib/withdrawal-tombstones.mjs";

const {
  WITHDRAWAL_TOMBSTONE_PATH: ledgerPath,
  WITHDRAWAL_TOMBSTONE_HEAD_PATH: headPath,
  WITHDRAWAL_TOMBSTONE_WITNESS_PATH: witnessPath,
  WITHDRAWAL_TOMBSTONE_KEY: encodedKey,
  WITHDRAWAL_TOMBSTONE_SCOPE: scope,
  BACKUP_ROOT: backupRoot,
} = process.env;
if (!ledgerPath || !headPath || !witnessPath || !encodedKey || !scope || !backupRoot) {
  throw new Error("Synthetic loopback witness paths and key are required.");
}
await Promise.all([ledgerPath, headPath, witnessPath].map((file) => assertLedgerOutsideRoot(file, backupRoot)));
const key = parseLedgerKey(encodedKey);
const ledger = await initializeTombstoneLedger(ledgerPath, key, scope, headPath);
if (ledger.entries.length !== 1 || ledger.entries[0].kind !== "genesis") {
  throw new Error("Synthetic witness bootstrap requires a fresh genesis-only ledger.");
}
await initializeWithdrawalWitness(witnessPath, ledgerPath, key, scope, headPath);
await assertWitnessIndependent(witnessPath, ledgerPath, headPath, backupRoot);
console.log("PASS: synthetic tombstone genesis and independent witness initialized on separate storage devices");
