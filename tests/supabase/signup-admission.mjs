import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const { API_URL: url, ANON_KEY: anon, SERVICE_ROLE_KEY: service, DB_URL: database } = process.env;
assert.ok(["http://127.0.0.1:54321", "http://localhost:54321"].includes(url));
assert.match(database, /@(127\.0\.0\.1|localhost):54322\/postgres$/);
const client = (key) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const db = client(anon);
const server = client(service);
const newEmail = () => `signup-${randomUUID()}@example.test`;
const signup = (email, band, code) => db.auth.signUp({
  email, password: `${randomUUID()}-Aa!`,
  options: { data: { signup_age_band: band, signup_admission: code, terms_agreed: true, privacy_read: true } },
});
const denied = async (email, band, code) => {
  const { error } = await signup(email, band, code);
  assert.ok(error, "Auth must reject signup without matching admission");
  assert.match(error.message, /Signup approval is missing, invalid or expired/);
};

// This disposable project has no production dashboard. Simulate its existing
// administrator check for RPC tests and exercise actual Auth for admissions.
function sql(statement) {
  return execFileSync("psql", ["--dbname", database, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", statement], { encoding: "utf8" }).trim();
}
sql(`
  create function public.get_tortoise_admin_dashboard() returns jsonb language plpgsql set search_path = '' as $$
  begin
    if auth.uid() is distinct from '11111111-1111-4111-8111-111111111111'::uuid then
      raise insufficient_privilege;
    end if;
    return '{}'::jsonb;
  end $$;
  revoke all on function public.get_tortoise_admin_dashboard() from public, anon, authenticated;
`);
const asAdmin = (statement) => sql(`
  set role authenticated;
  set request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
  ${statement}
`);
const approve = (email, band) => asAdmin(`
  select public.lt_review_minor_signup('${email}','${band}','approve',true,true,${band === "under14"});
`);

assert.ok((await db.rpc("lt_issue_adult_signup", { email_address: newEmail() })).error);
assert.ok((await db.rpc("lt_review_minor_signup", {
  email_address: newEmail(), band: "under14", decision: "approve",
  authority_verified: true, contract_consented: true, privacy_consented: true,
})).error);
const adultEmail = newEmail();
const adult = await server.rpc("lt_issue_adult_signup", { email_address: adultEmail });
assert.ifError(adult.error);
await denied(adultEmail, "adult", undefined);
await denied(adultEmail, "under14", adult.data);
await denied(newEmail(), "adult", adult.data);
assert.ifError((await signup(adultEmail, "adult", adult.data)).error);
assert.equal(sql(`select count(*) from lt_signup.admissions where code_digest = sha256(convert_to('${adult.data}','UTF8'))`), "0");

const under14Email = newEmail();
const under14Code = approve(under14Email, "under14");
await denied(under14Email, "under14", under14Code);

const teenEmail = newEmail();
await denied(teenEmail, "14to18", undefined);
assert.ifError((await signup(teenEmail, "14to18", approve(teenEmail, "14to18"))).error);
const withdrawnEmail = newEmail();
const withdrawn = approve(withdrawnEmail, "under14");
asAdmin(`select public.lt_review_minor_signup('${withdrawnEmail}','under14','revoke',false,false,false);`);
await denied(withdrawnEmail, "under14", withdrawn);

const expiredEmail = newEmail();
const expired = sql(`select lt_signup.issue('${expiredEmail}','14to18',interval '-1 minute');`);
await denied(expiredEmail, "14to18", expired);
asAdmin("select public.lt_review_minor_signup('','under14','purge',false,false,false);");
assert.equal(sql(`select count(*) from lt_signup.admissions where code_digest = sha256(convert_to('${expired}','UTF8'))`), "0");

// Rejection should leave no admission and must verify each condition separately.
const refusedEmail = newEmail();
sql(`do $$ begin
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
  begin
    perform public.lt_review_minor_signup('${refusedEmail}','under14','approve',true,true,false);
    raise exception 'missing privacy consent was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.lt_review_minor_signup('${refusedEmail}','14to18','approve',true,false,true);
    raise exception 'missing contract consent was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.lt_review_minor_signup('${refusedEmail}','under14','approve',false,true,true);
    raise exception 'missing authority verification was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
  begin
    perform public.lt_review_minor_signup('${refusedEmail}','under14','approve',true,true,true);
    raise exception 'nonadmin approval was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;`);
await denied(refusedEmail, "under14", undefined);
console.log("PASS: Auth admission for all age bands, direct signup rejection, one-use consumption, withdrawal, expiry and separated consent checks");
