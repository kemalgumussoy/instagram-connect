// phone-verify  (Twilio Verify)
// -----------------------------------------------------------------------------
// Checks the SMS code the user entered against Twilio Verify. On "approved",
// marks the user's profile phone_verified = true. Twilio credentials live only
// in the Edge Function environment.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy phone-verify

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const SID = reqEnv("TWILIO_ACCOUNT_SID");
    const TOKEN = reqEnv("TWILIO_AUTH_TOKEN");
    const SERVICE = reqEnv("TWILIO_VERIFY_SERVICE_SID");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const phone = String(body?.phone ?? "").trim();
    const code = String(body?.code ?? "").trim();
    if (!/^\+[1-9]\d{6,14}$/.test(phone) || !code) return json({ error: "invalid_input" }, 400);

    // Check the code with Twilio Verify.
    const res = await fetch(
      `https://verify.twilio.com/v2/Services/${SERVICE}/VerificationCheck`,
      {
        method: "POST",
        headers: {
          "Authorization": "Basic " + btoa(`${SID}:${TOKEN}`),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: phone, Code: code }),
      },
    );
    const out = await res.json().catch(() => ({}));
    if (!res.ok || out?.status !== "approved") {
      return json({ error: "not_approved", status: out?.status ?? null }, 400);
    }

    // Mark verified.
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { error: upErr } = await admin.from("profiles").upsert(
      { user_id: user.id, phone, phone_verified: true, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    if (upErr) {
      console.error("profile update failed:", upErr);
      return json({ error: "db_error" }, 500);
    }

    return json({ ok: true }, 200);
  } catch (e) {
    console.error("phone-verify error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
