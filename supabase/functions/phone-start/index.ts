// phone-start  (Twilio Verify)
// -----------------------------------------------------------------------------
// Sends an SMS verification code to the signed-in user's phone via Twilio
// Verify, and records the pending (unverified) phone on their profile. Twilio
// credentials live only in the Edge Function environment.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy phone-start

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
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) return json({ error: "invalid_phone" }, 400);

    // Start a Twilio Verify verification (SMS).
    const res = await fetch(
      `https://verify.twilio.com/v2/Services/${SERVICE}/Verifications`,
      {
        method: "POST",
        headers: {
          "Authorization": "Basic " + btoa(`${SID}:${TOKEN}`),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: phone, Channel: "sms" }),
      },
    );
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("twilio start failed:", res.status, out);
      return json({ error: "send_failed", message: out?.message ?? null }, 502);
    }

    // Record the pending phone (not yet verified).
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    await admin.from("profiles").upsert(
      { user_id: user.id, phone, phone_verified: false, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );

    return json({ ok: true }, 200);
  } catch (e) {
    console.error("phone-start error:", e);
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
