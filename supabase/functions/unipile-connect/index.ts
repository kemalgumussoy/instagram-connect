// unipile-connect
// -----------------------------------------------------------------------------
// Creates a Unipile "Hosted Auth" link for the signed-in Supabase user so they
// can connect their Instagram account through Unipile's already-approved app
// (no Meta App Review on our side). The UNIPILE_API_KEY is secret and used only
// here. We pass the Supabase user id as `name`; Unipile returns it to our
// webhook so we can match the connected account to the user.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy unipile-connect

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const UNIPILE_DSN = reqEnv("UNIPILE_DSN").replace(/\/+$/, ""); // e.g. https://api8.unipile.com:13443
    const UNIPILE_API_KEY = reqEnv("UNIPILE_API_KEY");
    const UNIPILE_WEBHOOK_SECRET = reqEnv("UNIPILE_WEBHOOK_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    // Where the user returns to, and where Unipile notifies us.
    let redirect = SUPABASE_URL;
    try {
      const body = await req.json();
      if (typeof body?.redirect === "string" && body.redirect) redirect = body.redirect;
    } catch { /* defaults */ }

    const successUrl = appendQuery(redirect, { status: "success" });
    const failureUrl = appendQuery(redirect, { status: "error" });
    const notifyUrl = `${SUPABASE_URL}/functions/v1/unipile-webhook?secret=${encodeURIComponent(UNIPILE_WEBHOOK_SECRET)}`;

    const payload = {
      type: "create",
      providers: ["INSTAGRAM"],
      api_url: UNIPILE_DSN,
      expiresOn: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      name: user.id, // our internal id, echoed back to the webhook
      success_redirect_url: successUrl,
      failure_redirect_url: failureUrl,
      notify_url: notifyUrl,
    };

    const res = await fetch(`${UNIPILE_DSN}/api/v1/hosted/accounts/link`, {
      method: "POST",
      headers: {
        "X-API-KEY": UNIPILE_API_KEY,
        "accept": "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    if (!res.ok || !body?.url) {
      console.error("unipile link failed:", body);
      return json({ error: "unipile_link_failed", detail: body?.message ?? null }, 502);
    }

    return json({ url: body.url }, 200);
  } catch (e) {
    console.error("unipile-connect error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
function appendQuery(url: string, params: Record<string, string>): string {
  try {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
  } catch {
    const qs = new URLSearchParams(params).toString();
    return `${url}${url.includes("?") ? "&" : "?"}${qs}`;
  }
}
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
