import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const mailpitUrl = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const otpOnly = process.env.LT_OTP_ONLY === "true";
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(apiUrl));
assert.ok(["http://127.0.0.1:54324", "http://127.0.0.1:55424"].includes(mailpitUrl));
const clientFor = () => createClient(apiUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const server = createClient(apiUrl, process.env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url) {
  const response = await fetch(url);
  const text = await response.text();
  assert.ok(response.ok, `Mailpit returned ${response.status}`);
  return text ? JSON.parse(text) : {};
}

async function listFor(email) {
  const index = await fetchJson(`${mailpitUrl}/api/v1/messages?limit=100`);
  const rows = index.messages ?? index.Messages ?? [];
  const matches = [];
  for (const row of rows) {
    const id = row.ID ?? row.id;
    if (!id) continue;
    const message = await fetchJson(`${mailpitUrl}/api/v1/message/${encodeURIComponent(id)}`);
    if (JSON.stringify(message).toLowerCase().includes(email.toLowerCase())) matches.push({ id, message });
  }
  return matches;
}

async function waitForEmail(email, previousIds = new Set()) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const found = (await listFor(email)).filter(({ id }) => !previousIds.has(id));
    if (found.length) return found[0].message;
    await pause(250);
  }
  assert.fail(`Auth email was not captured by Mailpit for synthetic recipient ${email}`);
}

function parseEmail(message) {
  const strings = [];
  const walk = (value, path = "message") => {
    if (typeof value === "string") strings.push({ path, value });
    else if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${path}[${index}]`));
    else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
    }
  };
  walk(message);
  const body = strings.map(({ value }) => value).join("\n");
  const code = body.match(/One-time code:\s*([0-9]{8})/i)?.[1];
  const tokenHash = body.match(/[?&]token=([A-Za-z0-9_-]+)/i)?.[1];
  if (otpOnly) {
    if (!code) console.error(JSON.stringify({
      configuredSubject: /local (signup|recovery) test/i.test(String(message?.Subject ?? "")),
      hasLabel: /One-time code:/i.test(body),
      hasDefaultLink: /auth\/v1\/verify/i.test(body),
    }));
    assert.ok(code, "code-only template must deliver an eight-digit OTP");
    assert.ok(!tokenHash && !/auth\/v1\/verify|\btoken_hash=|href\s*=/i.test(body), "code-only mail must not contain a credential-bearing link");
    return { code };
  }
  if (!code || !tokenHash) {
    // Keep diagnostics useful without ever printing an address, OTP, token hash, URL, or message body.
    const safeShape = {
      rootKeys: Object.keys(message ?? {}).sort(),
      hasConfiguredSubject: /local (signup|recovery) test/i.test(String(message?.Subject ?? "")),
      bodyFieldPaths: strings.map(({ path }) => path).filter((path) => /text|html|body|message/i.test(path)),
      hasTemplateLabel: /One-time code:/i.test(body),
      hasEightDigitLabel: /One-time code:\s*[0-9]{8}(?![0-9])/i.test(body),
      hasOtpLikeRun: /\b[0-9]{6,10}\b/.test(body),
      hasLinkToken: /[?&]token=[A-Za-z0-9_-]+/i.test(body),
      hasConfirmationUrl: /ConfirmationURL|auth\/v1\/verify/i.test(body),
    };
    console.error(`Sanitized Mailpit shape: ${JSON.stringify(safeShape)}`);
  }
  assert.ok(code, "email template must deliver an 8-digit OTP");
  assert.ok(tokenHash, "email template must retain a link-verification token hash");
  return { code, tokenHash };
}

function otherCode(code) {
  return code === "00000000" ? "00000001" : "00000000";
}

async function signUp(label) {
  const email = `${label}-${randomUUID()}@example.test`;
  const password = `${randomUUID()}Aa!`;
  const client = clientFor();
  const { data: admission, error } = await server.rpc("lt_issue_adult_signup", { email_address: email });
  assert.ifError(error);
  const result = await client.auth.signUp({ email, password, options: {
    emailRedirectTo: "http://localhost:3000/login?verified=1",
    data: { signup_admission: admission, signup_age_band: "adult", terms_agreed: true, privacy_read: true },
  } });
  assert.ifError(result.error);
  assert.ok(result.data.user);
  assert.equal(result.data.session, null, "confirmation-enabled signup must wait for email verification");
  return { email, password, client };
}

const signup = await signUp("signup-otp");
const signupMail = await waitForEmail(signup.email);
const signupCodes = parseEmail(signupMail);
if (otpOnly) {
  const confirmed = await signup.client.auth.verifyOtp({ email: signup.email, token: signupCodes.code, type: "signup" });
  assert.ifError(confirmed.error);
  assert.ok(confirmed.data.session);
  await pause(1100);
  const previous = new Set((await listFor(signup.email)).map(({ id }) => id));
  assert.ifError((await signup.client.auth.resetPasswordForEmail(signup.email)).error);
  const { code } = parseEmail(await waitForEmail(signup.email, previous));
  const verified = await signup.client.auth.verifyOtp({ email: signup.email, token: code, type: "recovery" });
  assert.ifError(verified.error);
  assert.ok(verified.data.session);
  const password = `${randomUUID()}Bb!`;
  assert.ifError((await signup.client.auth.updateUser({ password })).error);
  assert.ifError((await clientFor().auth.signInWithPassword({ email: signup.email, password })).error);
  const removed = await server.auth.admin.deleteUser(confirmed.data.user.id);
  assert.ifError(removed.error);
  assert.equal((await server.auth.admin.getUserById(confirmed.data.user.id)).error?.status, 404);
  console.log("PASS: isolated code-only signup and recovery, password login, and synthetic account cleanup");
  process.exit(0);
}
assert.ok((await signup.client.auth.verifyOtp({ email: signup.email, token: otherCode(signupCodes.code), type: "signup" })).error,
  "wrong signup OTP must be rejected");
const signupVerification = await signup.client.auth.verifyOtp({ email: signup.email, token: signupCodes.code, type: "signup" });
assert.ifError(signupVerification.error);
assert.ok(signupVerification.data.session, "valid signup OTP must establish a session");
const current = await signup.client.auth.getUser();
assert.ifError(current.error);
assert.equal(current.data.user.user_metadata.signup_admission, undefined, "admission must not remain in Auth");
assert.equal(current.data.user.user_metadata.signup_age_band, undefined, "age band must not remain in Auth");
assert.ok((await signup.client.auth.verifyOtp({ email: signup.email, token: signupCodes.code, type: "signup" })).error,
  "signup OTP must not be reusable");
assert.ifError((await signup.client.auth.signOut()).error);
assert.ifError((await signup.client.auth.signInWithPassword({ email: signup.email, password: signup.password })).error);
console.log("PASS: signup email delivered, wrong OTP rejected, valid 8-digit OTP confirmed, duplicate use rejected, login succeeds");

const rateLimited = await signUp("signup-resend-limit");
const rateFirst = await waitForEmail(rateLimited.email);
const beforeResend = new Set((await listFor(rateLimited.email)).map(({ id }) => id));
const limitedResend = await rateLimited.client.auth.resend({ type: "signup", email: rateLimited.email, options: { emailRedirectTo: "http://localhost:3000/login?verified=1" } });
assert.ok(limitedResend.error, "immediate resend must respect the configured email frequency limit");
await pause(200);
assert.equal((await listFor(rateLimited.email)).length, beforeResend.size, "rate-limited resend must not emit another email");
await pause(1100);
const acceptedResend = await rateLimited.client.auth.resend({ type: "signup", email: rateLimited.email, options: { emailRedirectTo: "http://localhost:3000/login?verified=1" } });
assert.ifError(acceptedResend.error);
const rateSecond = await waitForEmail(rateLimited.email, beforeResend);
const resentCode = parseEmail(rateSecond).code;
assert.ok((await rateLimited.client.auth.verifyOtp({ email: rateLimited.email, token: parseEmail(rateFirst).code, type: "signup" })).error,
  "resending must invalidate the older signup OTP");
assert.ifError((await rateLimited.client.auth.verifyOtp({ email: rateLimited.email, token: resentCode, type: "signup" })).error);
console.log("PASS: resend throttling emits no new mail during cooldown; later resend replaces and verifies the older code");

const expiredSignup = await signUp("signup-expiry");
const expiredSignupCode = parseEmail(await waitForEmail(expiredSignup.email)).code;
await pause(2600);
assert.ok((await expiredSignup.client.auth.verifyOtp({ email: expiredSignup.email, token: expiredSignupCode, type: "signup" })).error,
  "expired signup OTP must be rejected");
console.log("PASS: expired signup OTP is rejected");

await pause(1100);
const recoveryMailIds = new Set((await listFor(signup.email)).map(({ id }) => id));
assert.ifError((await signup.client.auth.resetPasswordForEmail(signup.email, { redirectTo: "http://localhost:3000/reset-password" })).error);
const recoveryMail = await waitForEmail(signup.email, recoveryMailIds);
const recoveryCode = parseEmail(recoveryMail).code;
assert.ok((await signup.client.auth.verifyOtp({ email: signup.email, token: otherCode(recoveryCode), type: "recovery" })).error,
  "wrong recovery OTP must be rejected");
const recovery = await signup.client.auth.verifyOtp({ email: signup.email, token: recoveryCode, type: "recovery" });
assert.ifError(recovery.error);
assert.ok(recovery.data.session, "valid recovery OTP must establish a password-change session");
const nextPassword = `${randomUUID()}Bb!`;
assert.ifError((await signup.client.auth.updateUser({ password: nextPassword })).error);
assert.ok((await signup.client.auth.verifyOtp({ email: signup.email, token: recoveryCode, type: "recovery" })).error,
  "recovery OTP must not be reusable");
assert.ifError((await signup.client.auth.signOut()).error);
assert.ifError((await signup.client.auth.signInWithPassword({ email: signup.email, password: nextPassword })).error);
assert.ok((await signup.client.auth.signInWithPassword({ email: signup.email, password: signup.password })).error,
  "old password must stop working after OTP-based reset");
console.log("PASS: recovery email delivered, wrong OTP rejected, valid OTP changes password, duplicate code rejected, new login succeeds and old password fails");

await pause(1100);
const expiredRecoveryIds = new Set((await listFor(signup.email)).map(({ id }) => id));
assert.ifError((await signup.client.auth.resetPasswordForEmail(signup.email, { redirectTo: "http://localhost:3000/reset-password" })).error);
const expiredRecoveryCode = parseEmail(await waitForEmail(signup.email, expiredRecoveryIds)).code;
await pause(2600);
assert.ok((await signup.client.auth.verifyOtp({ email: signup.email, token: expiredRecoveryCode, type: "recovery" })).error,
  "expired recovery OTP must be rejected");
console.log("PASS: expired recovery OTP is rejected");

const signupLink = await signUp("signup-link-compat");
const signupLinkSecret = parseEmail(await waitForEmail(signupLink.email)).tokenHash;
assert.ifError((await signupLink.client.auth.verifyOtp({ token_hash: signupLinkSecret, type: "email" })).error);
const signupLinkLogin = await signupLink.client.auth.signInWithPassword({ email: signupLink.email, password: signupLink.password });
assert.ok(signupLinkLogin.data.session, "email link token hash and OTP verification paths must both confirm signup");
const linkRecoveryIds = new Set((await listFor(signupLink.email)).map(({ id }) => id));
assert.ifError((await signupLink.client.auth.resetPasswordForEmail(signupLink.email, { redirectTo: "http://localhost:3000/reset-password" })).error);
const linkRecoverySecret = parseEmail(await waitForEmail(signupLink.email, linkRecoveryIds)).tokenHash;
assert.ifError((await signupLink.client.auth.verifyOtp({ token_hash: linkRecoverySecret, type: "recovery" })).error);
const linkPassword = `${randomUUID()}Cc!`;
assert.ifError((await signupLink.client.auth.updateUser({ password: linkPassword })).error);
assert.ifError((await signupLink.client.auth.signOut()).error);
assert.ifError((await signupLink.client.auth.signInWithPassword({ email: signupLink.email, password: linkPassword })).error);
console.log("PASS: signup and password-reset email link token_hash paths remain compatible alongside the 8-digit OTP flows");

