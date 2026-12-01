import { assertLedgerOutsideRoot, initializeTombstoneLedger, parseLedgerKey } from "../lib/withdrawal-tombstones.mjs";

const { WITHDRAWAL_TOMBSTONE_PATH: ledgerPath, WITHDRAWAL_TOMBSTONE_HEAD_PATH: headPath, WITHDRAWAL_TOMBSTONE_KEY: encodedKey, WITHDRAWAL_TOMBSTONE_SCOPE: scope, BACKUP_ROOT: backupRoot } = process.env;
if (!ledgerPath || !headPath || !encodedKey || !scope || !backupRoot) throw new Error("Independent withdrawal ledger/head paths, key, project scope and BACKUP_ROOT are required.");
await assertLedgerOutsideRoot(ledgerPath, backupRoot);
await assertLedgerOutsideRoot(headPath, backupRoot);
const ledger = await initializeTombstoneLedger(ledgerPath, parseLedgerKey(encodedKey), scope, headPath);
console.log(`Verified independent withdrawal ledger and head anchor; entries=${ledger.entries.length}.`);
