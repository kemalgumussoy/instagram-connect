// social-comment  (SocialAPI.ai)
// -----------------------------------------------------------------------------
// Posts a comment for the signed-in user through SocialAPI.ai:
//   - reply to a comment (pass comment_id), or
//   - post a top-level comment on a post/video (omit comment_id).
// Looks up the user's connected account for the chosen platform and calls
//   POST /v1/inbox/comments/{post_id}  with { account_id, text, comment_id? }.
//
// Limits (SocialAPI/platform): each public reply/comment costs 1 interaction
// credit; YouTube allows only 5 replies+top-level comments per channel per day;
// Instagram only on the connected account's OWN posts (not other people's).
//
// Deploy WITH JWT verification (default):
//   supabase functions deploy social-comment

import { createClient } from "jsr:@supabase/supabase-js@2";

const SOCIALAPI_URL = (Deno.env.get("SOCIALAPI_URL") ?? "https://api.social-api.ai/v1").replace(/\/+$/, "");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const SOCIALAPI_KEY = reqEnv("SOCIALAPI_KEY");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SUPABASE_ANON_KEY = reqEnv("SUPABASE_ANON_KEY");

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const platform = String(body?.platform ?? "instagram");
    const postId = String(body?.post_id ?? "").trim();
    const text = String(body?.text ?? "").trim();
    const commentId = body?.comment_id ? String(body.comment_id).trim() : "";
    if (!postId || !text) return json({ error: "missing_fields" }, 400);

    // Find the user's connected account for this platform.
    const { data: conn } = await supabase
      .from("instagram_connections")
      .select("instagram_user_id")
      .eq("user_id", user.id)
      .eq("platform", platform)
      .maybeSingle();
    const accountId = conn?.instagram_user_id;
    if (!accountId) return json({ error: "not_connected", platform }, 400);

    const payload: Record<string, unknown> = { account_id: accountId, text };
    if (commentId) payload.comment_id = commentId;

    const res = await fetch(`${SOCIALAPI_URL}/inbox/comments/${encodeURIComponent(postId)}`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${SOCIALAPI_KEY}`,
        "accept": "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("comment failed:", res.status, out);
      return json({ error: out?.error?.code ?? "comment_failed", message: out?.error?.message ?? null }, res.status);
    }
    return json({ ok: true, comment_id: out?.comment_id ?? out?.id ?? null }, 200);
  } catch (e) {
    console.error("social-comment error:", e);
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
