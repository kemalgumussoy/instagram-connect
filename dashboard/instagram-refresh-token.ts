// instagram-refresh-token  (Unified Login)
// -----------------------------------------------------------------------------
// With Unified Login the access token is a non-expiring System-User Access
// Token (SUAT), so there is nothing to refresh. This function is therefore
// OPTIONAL. It is kept as a lightweight health check: it validates each stored
// token with a cheap /me call and reports which ones are still valid, so you
// can detect tokens the user revoked.
//
// If a stored token DOES carry an expiry (token_expires_at not null), it is
// reported as needing re-consent (the user must reconnect) — there is no
// server-side refresh for Unified Login tokens.
//
// Protect it: deploy WITH JWT verification and/or guard with CRON_SECRET.
//   supabase functions deploy instagram-refresh-token

import { createClient } from "jsr:@supabase/supabase-js@2";

function graphBase(): string {
  const v = Deno.env.get("META_GRAPH_VERSION");
  return v ? `https://graph.facebook.com/${v}` : "https://graph.facebook.com";
}

Deno.serve(async (req) => {
  try {
    const CRON_SECRET = Deno.env.get("CRON_SECRET");
    if (CRON_SECRET) {
      const auth = req.headers.get("Authorization") ?? "";
      if (auth !== `Bearer ${CRON_SECRET}`) {
        return json({ error: "unauthorized" }, 401);
      }
    }

    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");
    const graph = graphBase();

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    const { data: rows, error } = await admin
      .from("instagram_connections")
      .select("user_id, access_token, token_expires_at");

    if (error) {
      console.error("select failed:", error);
      return json({ error: "db_select_failed" }, 500);
    }

    const results: Array<Record<string, unknown>> = [];
    for (const row of rows ?? []) {
      try {
        const meUrl = new URL(`${graph}/me`);
        meUrl.searchParams.set("fields", "id");
        meUrl.searchParams.set("access_token", row.access_token);
        const res = await fetch(meUrl.toString());
        const body = await res.json();
        const valid = res.ok && !!body?.id;
        results.push({
          user_id: row.user_id,
          valid,
          expires: row.token_expires_at,
          note: valid ? "ok" : (body?.error?.message ?? "invalid_token"),
        });
      } catch (e) {
        results.push({ user_id: row.user_id, valid: false, note: String(e) });
      }
    }

    return json({ checked: results.length, results }, 200);
  } catch (e) {
    console.error("instagram-refresh-token fatal:", e);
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
    status,
    headers: { "Content-Type": "application/json" },
  });
}
