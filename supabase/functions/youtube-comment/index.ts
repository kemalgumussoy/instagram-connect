// youtube-comment  (YouTube Data API v3, direct)
// -----------------------------------------------------------------------------
// Posts a YouTube comment for the signed-in user using their stored Google
// tokens. With comment_id it replies to that comment; without, it posts a
// top-level comment on the video. Refreshes the access token when expired.
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy youtube-comment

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
    const GOOGLE_CLIENT_ID = reqEnv("GOOGLE_CLIENT_ID");
    const GOOGLE_CLIENT_SECRET = reqEnv("GOOGLE_CLIENT_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const videoId = String(body?.video_id ?? body?.post_id ?? "").trim();
    const text = String(body?.text ?? "").trim();
    const commentId = body?.comment_id ? String(body.comment_id).trim() : "";
    if (!text || (!videoId && !commentId)) return json({ error: "missing_fields" }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: row } = await admin.from("instagram_connections")
      .select("access_token, refresh_token, token_expires_at")
      .eq("user_id", user.id).eq("platform", "youtube").maybeSingle();
    if (!row?.access_token) return json({ error: "not_connected" }, 400);

    // Refresh the access token if it is expired or about to expire.
    let accessToken = row.access_token as string;
    const exp = row.token_expires_at ? Date.parse(row.token_expires_at) : 0;
    if (!exp || exp <= Date.now() + 30_000) {
      if (!row.refresh_token) return json({ error: "needs_reconnect" }, 400);
      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          refresh_token: row.refresh_token as string,
          grant_type: "refresh_token",
        }),
      });
      const t = await r.json();
      if (!r.ok || !t?.access_token) {
        console.error("refresh failed:", r.status, t);
        return json({ error: "refresh_failed", message: t?.error ?? null }, 400);
      }
      accessToken = t.access_token;
      const expiresAt = new Date(Date.now() + (Number(t.expires_in ?? 3600) - 60) * 1000).toISOString();
      await admin.from("instagram_connections")
        .update({ access_token: accessToken, token_expires_at: expiresAt })
        .eq("user_id", user.id).eq("platform", "youtube");
    }

    // Build the YouTube API call.
    let apiUrl: string;
    let payload: unknown;
    if (commentId) {
      apiUrl = "https://www.googleapis.com/youtube/v3/comments?part=snippet";
      payload = { snippet: { parentId: commentId, textOriginal: text } };
    } else {
      apiUrl = "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet";
      payload = { snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } };
    }

    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("youtube comment failed:", res.status, out);
      const reason = out?.error?.errors?.[0]?.reason ?? out?.error?.message ?? "comment_failed";
      return json({ error: reason, status: res.status }, res.status);
    }
    return json({ ok: true, comment_id: out?.id ?? null }, 200);
  } catch (e) {
    console.error("youtube-comment error:", e);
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
