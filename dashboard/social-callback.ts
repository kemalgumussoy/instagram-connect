// social-callback  (SocialAPI.ai)
// -----------------------------------------------------------------------------
// SocialAPI.ai redirects the user's browser here (GET) after the Instagram
// consent screen, with ?status=success&account_id=&state= on success, or
// ?status=error&error=&error_description= on failure. We verify the signed
// state (→ Supabase user id + web return URL), store the account_id with the
// service role, then 302 the user back to the web app. SocialAPI keeps the
// Instagram tokens; we only store the account id.
//
// No Supabase JWT is present on this redirect, so deploy WITHOUT JWT:
//   supabase functions deploy social-callback --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

const SOCIALAPI_URL = (Deno.env.get("SOCIALAPI_URL") ?? "https://api.social-api.ai/v1").replace(/\/+$/, "");
const FALLBACK_WEB = "https://kemalgumussoy.github.io/instagram-connect/";

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  let web = reqEnvSafe("FALLBACK_WEB_URL") || FALLBACK_WEB;

  try {
    const STATE_SECRET = reqEnv("STATE_SECRET");
    const SOCIALAPI_KEY = reqEnv("SOCIALAPI_KEY");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    const status = q.get("status");
    const state = q.get("state") ?? "";
    const parsed = await verifyState(state, STATE_SECRET);
    if (parsed?.r) web = parsed.r;

    // Failure from SocialAPI / the platform.
    if (status === "error") {
      const reason = `${q.get("error") ?? "error"}: ${q.get("error_description") ?? ""}`.trim();
      return redirect(web, "error", reason);
    }
    // Instagram Login connects a single account; selection shouldn't occur.
    if (status === "selection_required") {
      return redirect(web, "error", "selection_required");
    }
    if (!parsed) return redirect(web, "error", "invalid_state");
    const userId = parsed.u;
    const platform = parsed.p ?? "instagram";

    const accountId = q.get("account_id") ?? (q.get("account_ids")?.split(",")[0] ?? "");
    if (!accountId) return redirect(web, "error", "no_account_id");

    // Best-effort display name; store the connection regardless.
    let username: string | null = null;
    try {
      const accRes = await fetch(`${SOCIALAPI_URL}/accounts/${accountId}`, {
        headers: { "Authorization": `Bearer ${SOCIALAPI_KEY}`, "accept": "application/json" },
      });
      if (accRes.ok) {
        const acc = await accRes.json();
        username = acc?.username ?? acc?.display_name ?? acc?.account?.username ?? null;
      } else {
        console.error("get account non-ok (storing anyway):", accRes.status);
      }
    } catch (e) {
      console.error("get account error (storing anyway):", e);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        platform,
        instagram_user_id: accountId, // SocialAPI account id = our handle for API calls
        username,
        access_token: null, // tokens stay on SocialAPI's side
        token_expires_at: null,
        scopes: [],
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
    console.error("social-callback fatal:", e);
    return redirect(web, "error", "server_error");
  }
});

// --- signed state helpers -----------------------------------------------------
async function verifyState(state: string, secret: string): Promise<{ u: string; r?: string; p?: string } | null> {
  const dot = state.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expected = await hmac(payload, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const obj = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (typeof obj?.u !== "string") return null;
    return {
      u: obj.u,
      r: typeof obj.r === "string" ? obj.r : undefined,
      p: typeof obj.p === "string" ? obj.p : undefined,
    };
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
function reqEnvSafe(name: string): string | null {
  return Deno.env.get(name) ?? null;
}
