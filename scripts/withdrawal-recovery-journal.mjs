// Operator-only. Use the source project identity and provision a private
// lt-withdrawal-recovery bucket through the Storage API before initialization.
import { open, realpath } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createWithdrawalJournal } from "../lib/withdrawal-journal.mjs";
import { assertLedgerOutsideRoot, parseLedgerKey } from "../lib/withdrawal-tombstones.mjs";

async function main() {
  const [action, scope, output, ...extra] = process.argv.slice(2);
  const {
    SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: serviceKey, BACKUP_ROOT: backupRoot,
    WITHDRAWAL_JOURNAL_GENERATION: generation, WITHDRAWAL_TOMBSTONE_KEY: key,
  } = process.env;
  if (!/^[a-z0-9]{20}$/.test(scope) || url !== `https://${scope}.supabase.co` || !serviceKey ||
      extra.length || (action === "initialize" ? output : action !== "export" || !output || !backupRoot)) {
    throw new Error("Check the action, exact source project and protected destination.");
  }
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", redirect: "error" }) },
  });
  const journal = createWithdrawalJournal(admin.storage, scope, generation, parseLedgerKey(key));
  if (action === "initialize") {
    await journal.initialize();
    console.log("Withdrawal recovery journal initialized.");
    return;
  }

  const directory = await realpath(path.dirname(path.resolve(output)));
  const destination = path.join(directory, path.basename(output));
  await assertLedgerOutsideRoot(destination, backupRoot);
  const { contents, revision } = await journal.exportRecovery();
  const file = await open(destination, "wx", 0o600);
  try {
    await file.writeFile(contents, "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
  console.log(`Withdrawal recovery export verified. Revision: ${revision}`);
}
main().catch(() => {
  console.error("Withdrawal recovery operation failed; no latest revision was issued.");
  process.exitCode = 1;
});
