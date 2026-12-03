import { open, unlink } from "node:fs/promises";

export class WithdrawalRequestBlocked extends Error {}
export class WithdrawalCompletionUncertain extends Error {}

export async function isWithdrawalAuthAccountMissing(db, member) {
  const account = await db.auth.admin.getUserById(member);
  if (account.error?.status === 404 && account.error?.code === "user_not_found" && !account.data?.user) return true;
  if (!account.error && account.data?.user?.id === member) return false;
  throw new Error("Auth deletion could not be verified");
}

// A queued, reauthenticated request must exist before recording the deletion
// intent. The independent record must be durable before any destructive RPC.
export async function processWitnessedWithdrawal(db, member, maxBatches, recordWitness) {
  if (typeof recordWitness !== "function") throw new TypeError("Independent Witness callback is required");
  const pending = await db.from("lt_withdrawals")
    .select("requested_at,reauthenticated_at")
    .eq("owner_id", member)
    .maybeSingle();
  if (pending.error) throw new Error("Withdrawal request could not be verified");
  if (!pending.data?.requested_at || !pending.data?.reauthenticated_at) {
    throw new WithdrawalCompletionUncertain("No verified withdrawal request");
  }
  await recordWitness();
  const done = await processVerifiedWithdrawal(db, member, maxBatches);
  if (!done) return false;
  if (!await isWithdrawalAuthAccountMissing(db, member)) {
    throw new Error("Auth deletion could not be verified");
  }
  return true;
}

export async function processVerifiedWithdrawal(
  db,
  member,
  maxBatches = Infinity,
  onPrepared = async () => {},
) {
  const prepared = await db.rpc("lt_prepare_withdrawal", { member });
  if (prepared.error) throw prepared.error;
  await onPrepared();
  let previous = "";
  for (let batch = 0; batch < maxBatches; batch++) {
    const { data, error } = await db.rpc("lt_withdrawal_photos", { member });
    if (error?.code === "P0001" && error.message === "photo ownership needs review") {
      throw new WithdrawalRequestBlocked("Photo ownership needs review");
    }
    if (error) throw error;
    if (!Array.isArray(data))
      throw new Error("사진 목록을 확인하지 못했습니다.");
    if (!data.length) {
      try {
        const result = await db.auth.admin.deleteUser(member);
        if (result.error) throw result.error;
      } catch {
        throw new WithdrawalCompletionUncertain("Auth deletion could not be acknowledged");
      }
      return true;
    }
    const signature = JSON.stringify(data);
    if (signature === previous)
      throw new WithdrawalRequestBlocked(
        "사진 정리가 진행되지 않았습니다. Storage 상태 확인 후 재시도하세요.",
      );
    previous = signature;
    for (const bucket of new Set(data.map((row) => row.bucket))) {
      const paths = data
        .filter((row) => row.bucket === bucket)
        .map((row) => row.path);
      if (
        !["tortoise-growth-photos", "tortoise-post-images"].includes(bucket) ||
        paths.some((path) => !path.startsWith(member + "/"))
      )
        throw new WithdrawalRequestBlocked("사진 소유 범위를 확인하세요.");
      const removed = await db.storage.from(bucket).remove(paths);
      if (removed.error) throw removed.error;
    }
  }
  return false;
}
export async function withWithdrawalExecutionLock(ledgerPath, action) {
  const lockPath = `${ledgerPath}.withdrawal-execution.lock`;
  const lock = await open(lockPath, "wx", 0o600);
  try {
    return await action();
  } finally {
    try { await lock.close(); }
    finally { await unlink(lockPath); }
  }
}
