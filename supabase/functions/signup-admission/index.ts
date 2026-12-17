import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.1.3";

const GOOGLE_CLIENT_ID = "202255257537-1hh08kuu26i33lkavgi4taunl5hje894.apps.googleusercontent.com";
const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const POLICY_VERSION = "2026-12-16";
const ALLOWED_ORIGINS = new Set([
  "https://liketurtle.co.kr",
  "https://www.liketurtle.co.kr",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);
const VERCEL_PREVIEW_ORIGIN = /^https:\/\/like-turtle(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function corsHeaders(origin: string | null): HeadersInit {
  if (!origin || (!ALLOWED_ORIGINS.has(origin) && !VERCEL_PREVIEW_ORIGIN.test(origin))) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-region",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}

function json(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers(corsHeaders(origin));
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(body), { status, headers });
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function validNickname(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const nickname = value.trim();
  const length = Array.from(nickname).length;
  return length >= 2 && length <= 20 && !/[\p{C}]/u.test(nickname);
}

async function googleEmail(credential: unknown, nonce: unknown): Promise<string | null> {
  if (typeof credential !== "string" || credential.length > 8192 ||
      typeof nonce !== "string" || !/^[0-9a-f]{64}$/.test(nonce)) return null;
  try {
    const { payload } = await jwtVerify(credential, GOOGLE_KEYS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: GOOGLE_CLIENT_ID,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "nonce", "iat"],
    });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));
    const hashedNonce = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (payload.nonce !== hashedNonce || payload.email_verified !== true || !validEmail(payload.email)) return null;
    return payload.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

async function rpc(name: string, args: Record<string, unknown>) {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error("server configuration missing");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const code = result && typeof result === "object" ? result.code : undefined;
    throw Object.assign(new Error("admission RPC failed"), { invalid: code === "22023" });
  }
  return result;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin) && !VERCEL_PREVIEW_ORIGIN.test(origin)) {
    return new Response(null, { status: 403 });
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") return json(405, { status: "method-not-allowed" }, origin);

  const body = await request.json().catch(() => null);
  if (
    !body || body.ageConfirmed !== true || body.termsAgreed !== true ||
    body.privacyRead !== true
  ) {
    return json(400, { status: "invalid" }, origin);
  }

  try {
    if (body.kind === "email" && validEmail(body.email)) {
      const email = body.email.trim().toLowerCase();
      const admission = await rpc("lt_issue_adult_signup", { email_address: email });
      return typeof admission === "string"
        ? json(200, { admission }, origin)
        : json(503, { status: "unavailable" }, origin);
    }
    if (body.kind === "google" && validNickname(body.nickname)) {
      const email = await googleEmail(body.credential, body.nonce);
      if (!email) return json(403, { status: "invalid-google-credential" }, origin);
      await rpc("lt_issue_google_signup", {
        email_address: email,
        requested_nickname: body.nickname.trim(),
        accepted_terms_version: POLICY_VERSION,
        accepted_privacy_version: POLICY_VERSION,
      });
      return json(200, { status: "ready" }, origin);
    }
    return json(400, { status: "invalid" }, origin);
  } catch (error) {
    return json((error as { invalid?: boolean }).invalid ? 400 : 503, { status: "unavailable" }, origin);
  }
});

