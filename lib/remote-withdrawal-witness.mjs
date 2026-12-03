import {
  isWithdrawalAuthAccountMissing, processWitnessedWithdrawal, withWithdrawalExecutionLock,
  WithdrawalCompletionUncertain, WithdrawalRequestBlocked,
} from "./withdrawal-runner.mjs";
import {
  appendWithdrawalTombstone, assertLedgerOutsideRoot, readTombstoneLedger, serializeWithdrawalWitness,
} from "./withdrawal-tombstones.mjs";

// A host scheduler can invoke this bounded cycle repeatedly. The database
// request survives restart; the Witness processor owns the mutation lock.
const memberIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function drainVerifiedWithdrawals(db, witness, limit = 10, after = null) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 ||
      (after !== null && (typeof after !== "string" || !memberIdPattern.test(after))) ||
      typeof witness?.process !== "function" || typeof witness.confirmCompleted !== "function") {
    throw new TypeError("A bounded batch and independent Witness processor are required");
  }
  let query = db.from("lt_withdrawals")
    .select("owner_id")
    .not("reauthenticated_at", "is", null)
    .order("owner_id")
    .limit(limit);
  if (after) query = query.gt("owner_id", after);
  const pending = await query;
  if (pending.error || !Array.isArray(pending.data) || pending.data.length > limit) {
    throw new Error("Verified withdrawal queue could not be read");
  }
  let completed = 0;
  let deferred = 0;
  for (const { owner_id: member } of pending.data) {
    if (typeof member !== "string" || !memberIdPattern.test(member) || (after && member.toLowerCase() <= after.toLowerCase())) {
      throw new Error("Invalid member identifier in the withdrawal queue");
    }
    after = member;
    let done;
    try {
      done = await witness.process(db, member);
    } catch (error) {
      if (error instanceof WithdrawalCompletionUncertain) {
        // Recheck independently. If Witness or Auth cannot be read, abort
        // the cycle instead of counting the request as a failure or success.
        done = await witness.confirmCompleted(db, member);
      } else if (!(error instanceof WithdrawalRequestBlocked)) {
        throw error;
      }
    }
    if (done === true) completed++;
    else deferred++;
  }
  return { completed, deferred, nextCursor: pending.data.length === limit ? after : null };
}

// Integration candidate. The caller must supply an independently controlled
// transport with durable, version-pinned sync and read-only exact verification.
// No existing operator or restore command opts into this candidate.
export function createRemoteWithdrawalWitness({
  ledgerPath, headPath, backupRoot, key, scope, transport, coordinator, multiHost = false, maxBatches = 3,
}) {
  if (typeof transport?.sync !== "function" || typeof transport?.verify !== "function") {
    throw new TypeError("Independent Witness transport is required");
  }
  if ((multiHost || coordinator) && typeof coordinator?.runExclusive !== "function") {
    throw new TypeError("Multi-host Witness requires an exclusive shared coordinator");
  }
  if (!Number.isSafeInteger(maxBatches) || maxBatches < 1 || maxBatches > 10) {
    throw new TypeError("A bounded photo cleanup batch is required");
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
        return processWitnessedWithdrawal(db, member, maxBatches, async () => {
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
    // A completion check for a trusted worker after an ambiguous Auth response.
    // The request row may already have cascaded away. This path never deletes.
    confirmCompleted(db, member) {
      return guarded(async () => {
        const ledger = await readLedger();
        if (!ledger.contains(member)) return false;
        await transport.verify(serialize(ledger), key);
        return isWithdrawalAuthAccountMissing(db, member);
      });
    },
  };
}
