// youtube-callback  (Google OAuth 2.0, direct)
// -----------------------------------------------------------------------------
// Google redirects the user's browser here (GET) with ?code=&state= (or
// ?error=). We verify the signed state (→ Supabase user id + web URL), exchange
// the code for access + refresh tokens using GOOGLE_CLIENT_SECRET, read the
// channel name, store the tokens with the service role, then 302 back.
//
// No Supabase JWT is present, so deploy WITHOUT JWT:
//   supabase functions deploy youtube-callback --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

const FALLBACK_WEB = "https://kemalgumussoy.github.io/instagram-connect/";

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  let web = FALLBACK_WEB;

  try {
    const GOOGLE_CLIENT_ID = reqEnv("GOOGLE_CLIENT_ID");
    const GOOGLE_CLIENT_SECRET = reqEnv("GOOGLE_CLIENT_SECRET");
    const STATE_SECRET = reqEnv("STATE_SECRET");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    const state = q.get("state") ?? "";
    const parsed = await verifyState(state, STATE_SECRET);
    if (parsed?.r) web = parsed.r;

    const err = q.get("error");
    if (err) return redirect(web, "error", err);
    if (!parsed) return redirect(web, "error", "invalid_state");
    const userId = parsed.u;

    const code = q.get("code");
    if (!code) return redirect(web, "error", "no_code");

    const redirectUri = `${SUPABASE_URL}/functions/v1/youtube-callback`;

    // Exchange the code for tokens.
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tok = await tokenRes.json();
    if (!tokenRes.ok || !tok?.access_token) {
      console.error("token exchange failed:", tokenRes.status, tok);
      return redirect(web, "error", tok?.error ?? "token_exchange_failed");
    }
    const accessToken = tok.access_token as string;
    const refreshToken = (tok.refresh_token as string) ?? null;
    const expiresIn = Number(tok.expires_in ?? 3600);
    const expiresAt = new Date(Date.now() + (expiresIn - 60) * 1000).toISOString();

    // Read the channel (its id is our handle; title is the display name).
    let channelId: string | null = null;
    let channelTitle: string | null = null;
    try {
      const chRes = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      const ch = await chRes.json();
      const item = ch?.items?.[0];
      channelId = item?.id ?? null;
      channelTitle = item?.snippet?.title ?? null;
    } catch (e) {
      console.error("channel fetch error:", e);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        platform: "youtube",
        instagram_user_id: channelId ?? userId, // channel id = our handle
        username: channelTitle,
        access_token: accessToken,
        refresh_token: refreshToken,
        token_expires_at: expiresAt,
        scopes: ["youtube.force-ssl"],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,platform" },
    );
    if (upsertErr) {
      console.error("upsert failed:", upsertErr);
      return redirect(web, "error", "db_error");
    }

    return redirect(web, "success");
  } catch (e) {
    console.error("youtube-callback fatal:", e);
    return redirect(web, "error", "server_error");
  }
});

async function verifyState(state: string, secret: string): Promise<{ u: string; r?: string } | null> {
  const dot = state.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expected = await hmac(payload, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const obj = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (typeof obj?.u !== "string") return null;
    return { u: obj.u, r: typeof obj.r === "string" ? obj.r : undefined };
  } catch {
    return null;
  }
}
async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return b64url(new Uint8Array(sig));
}
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function redirect(web: string, status: "success" | "error", reason?: string): Response {
  const params: Record<string, string> = { status };
  if (reason) params.reason = reason;
  const url = appendQuery(web || FALLBACK_WEB, params);
  return new Response(null, { status: 302, headers: { Location: url } });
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
function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
