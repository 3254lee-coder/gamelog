import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createWithdrawalJournal } from "@/lib/withdrawal-journal.mjs";
import { parseLedgerKey } from "@/lib/withdrawal-tombstones.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || secret.length < 32 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response(null, { status: 401 });
  }
  if (process.env.WITHDRAWAL_PROCESSING_ENABLED !== "true" ||
      process.env.WITHDRAWAL_PROCESSING_MODE !== "storage-journal") {
    return new Response(null, { status: 204 });
  }

  const scope = process.env.WITHDRAWAL_TOMBSTONE_SCOPE;
  const generation = process.env.WITHDRAWAL_JOURNAL_GENERATION;
  const key = process.env.WITHDRAWAL_TOMBSTONE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!scope || !generation || !key || !serviceKey || url !== `https://${scope}.supabase.co`) {
    return new Response(null, { status: 503 });
  }
  try {
    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", redirect: "error" }) },
    });
    const sessionGuard = await db.rpc("lt_has_live_session");
    if (sessionGuard.error || sessionGuard.data !== false) {
      return new Response(null, { status: 503 });
    }
    const result = await createWithdrawalJournal(db.storage, scope, generation, parseLedgerKey(key)).drain(db);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[withdrawal] scheduled processing stopped");
    return new Response(null, { status: 503 });
  }
}
