import { assertLedgerOutsideRoot, initializeTombstoneLedger, parseLedgerKey } from "../lib/withdrawal-tombstones.mjs";

const { WITHDRAWAL_TOMBSTONE_PATH: ledgerPath, WITHDRAWAL_TOMBSTONE_KEY: encodedKey, WITHDRAWAL_TOMBSTONE_SCOPE: scope, BACKUP_ROOT: backupRoot } = process.env;
if (!ledgerPath || !encodedKey || !scope || !backupRoot) throw new Error("Independent withdrawal ledger path, key, project scope and BACKUP_ROOT are required.");
await assertLedgerOutsideRoot(ledgerPath, backupRoot);
const ledger = await initializeTombstoneLedger(ledgerPath, parseLedgerKey(encodedKey), scope);
console.log(`Verified independent withdrawal ledger; entries=${ledger.entries.length}.`);
