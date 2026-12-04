const isolatedProject = "https://ibytkmyneravfwfzmdbs.supabase.co";
const project = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const token = request.headers.get("x-withdrawal-worker-token");
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return new Response(null, { status: 401 });
  if (project !== isolatedProject || !serviceKey) return new Response(null, { status: 503 });
  const started = performance.now();
  try {
    const result = await fetch(project + "/rest/v1/rpc/lt_isolated_withdrawal_tick", {
      method: "POST",
      headers: {
        apikey: serviceKey,
        authorization: "Bearer " + serviceKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ worker_token: token }),
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    if (!result.ok) return new Response(null, { status: 503 });
    const tick = await result.json();
    if (tick.status === "unauthorized") return new Response(null, { status: 403 });
    return Response.json({ ...tick, elapsedMs: Math.ceil(performance.now() - started) });
  } catch {
    return new Response(null, { status: 503 });
  }
});
