// instagram-refresh-token
// -----------------------------------------------------------------------------
// Refreshes long-lived Instagram tokens that are close to expiry. Instagram
// long-lived tokens last 60 days and can be refreshed once they are at least
// 24 hours old (and before they expire). We refresh anything with < 7 days
// left and update the row.
//
// Run it on a schedule (Supabase cron / pg_cron / external cron). It uses the
// service role, so protect it: deploy WITH JWT verification and call it with a
// privileged key, or guard it with a shared CRON_SECRET header.
//   supabase functions deploy instagram-refresh-token
//
// Invoke example (cron):
//   curl -X POST "$SUPABASE_URL/functions/v1/instagram-refresh-token" \
//        -H "Authorization: Bearer $CRON_SECRET"

import { createClient } from "jsr:@supabase/supabase-js@2";

const REFRESH_WINDOW_DAYS = 7;

Deno.serve(async (req) => {
  try {
    // Optional shared-secret guard (in addition to platform JWT checks).
    const CRON_SECRET = Deno.env.get("CRON_SECRET");
    if (CRON_SECRET) {
      const auth = req.headers.get("Authorization") ?? "";
      if (auth !== `Bearer ${CRON_SECRET}`) {
        return json({ error: "unauthorized" }, 401);
      }
    }

    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    const cutoff = new Date(
      Date.now() + REFRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    const { data: rows, error } = await admin
      .from("instagram_connections")
      .select("user_id, access_token, token_expires_at")
      .lt("token_expires_at", cutoff);

    if (error) {
      console.error("select failed:", error);
      return json({ error: "db_select_failed" }, 500);
    }

    const results: Array<Record<string, unknown>> = [];

    for (const row of rows ?? []) {
      try {
        const refreshUrl = new URL(
          "https://graph.instagram.com/refresh_access_token",
        );
        refreshUrl.searchParams.set("grant_type", "ig_refresh_token");
        refreshUrl.searchParams.set("access_token", row.access_token);

        const res = await fetch(refreshUrl.toString());
        const body = await res.json();

        if (!res.ok || !body?.access_token) {
          console.error("refresh failed for user", row.user_id, body);
          results.push({ user_id: row.user_id, ok: false, reason: body?.error ?? "refresh_failed" });
          continue;
        }

        const expiresIn = Number(body.expires_in ?? 60 * 24 * 60 * 60);
        const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

        const { error: updErr } = await admin
          .from("instagram_connections")
          .update({
            access_token: body.access_token,
            token_expires_at: expiresAt,
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", row.user_id);

        if (updErr) {
          console.error("update failed for user", row.user_id, updErr);
          results.push({ user_id: row.user_id, ok: false, reason: "db_update_failed" });
          continue;
        }

        results.push({ user_id: row.user_id, ok: true, token_expires_at: expiresAt });
      } catch (e) {
        console.error("refresh loop error for user", row.user_id, e);
        results.push({ user_id: row.user_id, ok: false, reason: "exception" });
      }
    }

    return json({ processed: results.length, results }, 200);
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
