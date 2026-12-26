// unipile-callback  (Unipile API v2)
// -----------------------------------------------------------------------------
// Unipile redirects the user's browser here (GET) after Hosted Auth, with
// ?account_id=&provider=&state= on success, or ?error_type= on failure.
// We verify the signed state (→ Supabase user id + web return URL), fetch the
// account with our secret API key, store it with the service role, then 302 the
// user back to the web app.
//
// No Supabase JWT is present on this redirect, so deploy WITHOUT JWT:
//   supabase functions deploy unipile-callback --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

const UNIPILE_API_URL = (Deno.env.get("UNIPILE_API_URL") ?? "https://api.unipile.com/v2").replace(/\/+$/, "");

const FALLBACK_WEB = "https://kemalgumussoy.github.io/instagram-connect/";

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  let web = reqEnvSafe("FALLBACK_WEB_URL") || FALLBACK_WEB;

  try {
    const STATE_SECRET = reqEnv("UNIPILE_STATE_SECRET");
    const UNIPILE_API_KEY = reqEnv("UNIPILE_API_KEY");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    // State tells us the user and where to return. On a failed auth, Unipile
    // may omit it, so read any error params too and still return to the site.
    const errorType = q.get("error_type");
    const state = q.get("state") ?? "";
    const parsed = await verifyState(state, STATE_SECRET);
    if (parsed?.r) web = parsed.r;

    // Hosted Auth reported a critical error — surface its reason.
    if (errorType) {
      return redirect(web, "error", `${errorType}: ${q.get("error_detail") ?? q.get("error_title") ?? ""}`.trim());
    }
    if (!parsed) return redirect(web, "error", "invalid_state");
    const userId = parsed.u;

    const accountId = q.get("account_id");
    if (!accountId) return redirect(web, "error", "no_account_id");

    // A redirect WITH account_id means Unipile linked the account, so store it
    // no matter what. Reading the display name is best-effort — after an
    // Instagram device-approval checkpoint it can lag behind, and we must not
    // drop a good connection over a missing name.
    let username: string | null = null;
    try {
      const accRes = await fetch(`${UNIPILE_API_URL}/accounts/${accountId}`, {
        headers: { "X-API-KEY": UNIPILE_API_KEY, "accept": "application/json" },
      });
      if (accRes.ok) {
        const acc = await accRes.json();
        username = acc?.name ?? acc?.username ?? null;
      } else {
        console.error("get account non-ok (storing anyway):", accRes.status);
      }
    } catch (e) {
      console.error("get account error (storing anyway):", e);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        instagram_user_id: accountId, // Unipile account id = our handle for API calls
        username,
        access_token: null, // token stays on Unipile's side
        token_expires_at: null,
        scopes: [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (upsertErr) {
      console.error("upsert failed:", upsertErr);
      return redirect(web, "error", "db_error");
    }

    return redirect(web, "success");
  } catch (e) {
    console.error("unipile-callback fatal:", e);
    return redirect(web, "error", "server_error");
  }
});

// --- signed state helpers -----------------------------------------------------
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
function reqEnvSafe(name: string): string | null {
  return Deno.env.get(name) ?? null;
}
