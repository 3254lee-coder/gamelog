import { createClient } from "@supabase/supabase-js";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (body?.ageConfirmed !== true || body.termsAgreed !== true || body.privacyRead !== true ||
      typeof body.email !== "string" || body.email.length > 254) {
    return Response.json({ status: "invalid" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return Response.json({ status: "unavailable" }, { status: 503 });

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("lt_issue_adult_signup", { email_address: body.email });
  if (error || typeof data !== "string") {
    return Response.json({ status: "unavailable" }, { status: error?.code === "22023" ? 400 : 503 });
  }
  return Response.json({ admission: data }, { headers: { "Cache-Control": "no-store" } });
}
