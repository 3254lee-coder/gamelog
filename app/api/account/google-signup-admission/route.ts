import { createClient } from "@supabase/supabase-js";
import { SIGNUP_POLICY_VERSION } from "@/lib/signup-policy";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const nickname = typeof body?.nickname === "string" ? body.nickname.trim() : "";
  if (
    body?.ageConfirmed !== true ||
    body.termsAgreed !== true ||
    body.privacyRead !== true ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    Array.from(nickname).length < 2 ||
    Array.from(nickname).length > 20 ||
    /[\p{C}]/u.test(nickname)
  ) {
    return Response.json({ status: "invalid" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return Response.json({ status: "unavailable" }, { status: 503 });

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.rpc("lt_issue_google_signup", {
    email_address: email,
    requested_nickname: nickname,
    accepted_terms_version: SIGNUP_POLICY_VERSION,
    accepted_privacy_version: SIGNUP_POLICY_VERSION,
  });
  if (error) {
    return Response.json(
      { status: "unavailable" },
      { status: error.code === "22023" ? 400 : 503 },
    );
  }
  return Response.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
}
