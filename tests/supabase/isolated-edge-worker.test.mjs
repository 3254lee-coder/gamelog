import assert from "node:assert/strict";
import test from "node:test";

test("isolated Edge worker authenticates and returns only rehearsal results", async (t) => {
  const origin = "https://ibytkmyneravfwfzmdbs.supabase.co";
  const validToken = "a".repeat(64);
  let handler;
  let databaseCalls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    databaseCalls++;
    assert.equal(url, origin + "/rest/v1/rpc/lt_isolated_withdrawal_tick");
    assert.equal(options.headers.authorization, "Bearer synthetic-test-key");
    const accepted = JSON.parse(options.body).worker_token === validToken;
    return Response.json({ status: accepted ? "witness-required" : "unauthorized" });
  });
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: {
      env: { get: (key) => ({ SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: "synthetic-test-key" })[key] },
      serve: (callback) => { handler = callback; },
    },
  });
  t.after(() => { delete globalThis.Deno; });
  await import("../../supabase/functions/withdrawal-worker-isolated/index.mjs");

  const invoke = (headers = {}) => handler(new Request(origin, { method: "POST", headers }));
  assert.equal((await handler(new Request(origin))).status, 405);
  assert.equal((await invoke()).status, 401);
  assert.equal((await invoke({ "x-withdrawal-worker-token": "malformed" })).status, 401);
  assert.equal(databaseCalls, 0);
  assert.equal((await invoke({ "x-withdrawal-worker-token": "b".repeat(64) })).status, 403);
  const result = await invoke({ "x-withdrawal-worker-token": validToken });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).status, "witness-required");
});
