import { processWitnessedWithdrawal, withWithdrawalExecutionLock } from "./withdrawal-runner.mjs";
import {
  appendWithdrawalTombstone, assertLedgerOutsideRoot, readTombstoneLedger, serializeWithdrawalWitness,
} from "./withdrawal-tombstones.mjs";

// Integration candidate. The caller must supply an independently controlled
// transport with durable, version-pinned sync and read-only exact verification.
// No existing operator or restore command opts into this candidate.
export function createRemoteWithdrawalWitness({
  ledgerPath, headPath, backupRoot, key, scope, transport, coordinator, multiHost = false,
}) {
  if (typeof transport?.sync !== "function" || typeof transport?.verify !== "function") {
    throw new TypeError("Independent Witness transport is required");
  }
  if ((multiHost || coordinator) && typeof coordinator?.runExclusive !== "function") {
    throw new TypeError("Multi-host Witness requires an exclusive shared coordinator");
  }
  const readLedger = () => readTombstoneLedger(ledgerPath, key, scope, headPath);
  const serialize = (ledger) => serializeWithdrawalWitness(ledger, key, scope);

  async function withLock(action) {
    await assertLedgerOutsideRoot(ledgerPath, backupRoot);
    await assertLedgerOutsideRoot(headPath, backupRoot);
    return withWithdrawalExecutionLock(ledgerPath, action);
  }

  async function synchronize(ledger) {
    const text = serialize(ledger);
    // The transport must never bootstrap a missing Witness during an operator run.
    await transport.sync(text, key);
    await transport.verify(text, key);
  }

  // The shared coordinator must keep exclusive ownership until the callback
  // settles; timeout-only takeover is unsafe while a previous writer can run.
  const guarded = (action) => coordinator
    ? coordinator.runExclusive(scope, () => withLock(action))
    : withLock(action);
  return {
    process(db, member) {
      return guarded(async () => {
        await synchronize(await readLedger());
        return processWitnessedWithdrawal(db, member, Infinity, async () => {
          await appendWithdrawalTombstone(ledgerPath, member, key, scope, headPath);
          await synchronize(await readLedger());
        });
      });
    },
    recover(restore) {
      return guarded(async () => {
        const ledger = await readLedger();
        await transport.verify(serialize(ledger), key);
        return restore(ledger);
      });
    },
  };
}
