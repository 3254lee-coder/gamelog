import { createClient } from "@supabase/supabase-js";
import { processWitnessedWithdrawal, withWithdrawalExecutionLock } from "@/lib/withdrawal-runner.mjs";
import { appendWithdrawalTombstone, assertLedgerOutsideRoot, assertWitnessIndependent, parseLedgerKey } from "@/lib/withdrawal-tombstones.mjs";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (process.env.WITHDRAWAL_PROCESSING_ENABLED !== "true" || !url || !key) {
    return Response.json({ status: "queued" }, { status: 202 });
  }
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return new Response(null, { status: 401 });
  const ledgerPath = process.env.WITHDRAWAL_TOMBSTONE_PATH;
  const headPath = process.env.WITHDRAWAL_TOMBSTONE_HEAD_PATH;
  const witnessPath = process.env.WITHDRAWAL_TOMBSTONE_WITNESS_PATH;
  const ledgerKeyText = process.env.WITHDRAWAL_TOMBSTONE_KEY;
  const ledgerScope = process.env.WITHDRAWAL_TOMBSTONE_SCOPE;
  const backupRoot = process.env.BACKUP_ROOT;
  // Serverless instance filesystems are ephemeral and cannot be the independent
  // durable ledger required before an irreversible account deletion.
  if (process.env.VERCEL === "1" || !ledgerPath || !headPath || !witnessPath || !ledgerKeyText || !ledgerScope || !backupRoot) {
    return Response.json({ status: "pending-review" }, { status: 503 });
  }
  try {
    const ledgerKey = parseLedgerKey(ledgerKeyText);
    await assertLedgerOutsideRoot(ledgerPath, backupRoot);
    await assertLedgerOutsideRoot(headPath, backupRoot);
    await assertLedgerOutsideRoot(witnessPath, backupRoot);
    await assertWitnessIndependent(witnessPath, ledgerPath, headPath, backupRoot);
    const member = data.user.id;
    const done = await withWithdrawalExecutionLock(ledgerPath, () =>
      processWitnessedWithdrawal(db, member, 3, async () => {
        await appendWithdrawalTombstone(ledgerPath, member, ledgerKey, ledgerScope, headPath, new Date().toISOString(), witnessPath);
      })
    );
    return Response.json(
      { status: done ? "complete" : "queued" },
      { status: done ? 200 : 202 },
    );
  } catch (error) {
    // Keep retry details server-side and redact UUIDs before writing diagnostic logs.
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(
      "[withdrawal] processing failed:",
      message.replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        "[uuid]",
      ),
    );
    // The durable request remains available for the trusted retry worker.
    return Response.json({ status: "pending-review" }, { status: 503 });
  }
}
