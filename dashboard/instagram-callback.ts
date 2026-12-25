// =============================================================================
// instagram-callback  (DASHBOARD single-file version)
// Supabase Dashboard -> Edge Functions -> Deploy a new function
//   Name:        instagram-callback
//   Verify JWT:  OFF  (turn this OFF — Meta's redirect carries no Supabase JWT)
// Paste this whole file as the function code.
// =============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

// --- signed state verify (inlined) ---
const encoder = new TextEncoder();
function b64urlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function importKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
  );
}
interface StatePayload { uid: string; redirect: string; nonce: string; iat: number }
async function verifyState(
  state: string, secret: string, maxAgeSeconds = 600,
): Promise<StatePayload> {
  const parts = state.split(".");
  if (parts.length !== 2) throw new Error("malformed_state");
  const [body, sigPart] = parts;
  const key = await importKey(secret);
  const ok = await crypto.subtle.verify("HMAC", key, b64urlDecode(sigPart), encoder.encode(body));
  if (!ok) throw new Error("bad_signature");
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as StatePayload;
  if (!payload?.uid || !payload?.redirect || typeof payload.iat !== "number") {
    throw new Error("incomplete_state");
  }
  const age = Math.floor(Date.now() / 1000) - payload.iat;
  if (age > maxAgeSeconds || age < -60) throw new Error("expired_state");
  return payload;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error") ?? url.searchParams.get("error_type");
  const oauthErrorReason = url.searchParams.get("error_reason") ??
    url.searchParams.get("error_description") ?? oauthError ?? "unknown";

  const FALLBACK_REDIRECT =
    (Deno.env.get("ALLOWED_REDIRECTS") ?? "").split(",")[0]?.trim() || "/";
  let redirect = FALLBACK_REDIRECT;

  try {
    const STATE_SECRET = reqEnv("STATE_SECRET");

    if (oauthError) {
      if (state) {
        try { redirect = (await verifyState(state, STATE_SECRET)).redirect; } catch { /**/ }
      }
      return redirectToApp(redirect, { status: "error", reason: oauthErrorReason });
    }
    if (!code || !state) {
      return redirectToApp(redirect, { status: "error", reason: "missing_code_or_state" });
    }

    let payload;
    try { payload = await verifyState(state, STATE_SECRET); }
    catch (e) {
      return redirectToApp(redirect, { status: "error", reason: `invalid_state_${(e as Error).message}` });
    }
    redirect = payload.redirect || FALLBACK_REDIRECT;
    const userId = payload.uid;

    const INSTAGRAM_APP_ID = reqEnv("INSTAGRAM_APP_ID");
    const INSTAGRAM_APP_SECRET = reqEnv("INSTAGRAM_APP_SECRET");
    const INSTAGRAM_REDIRECT_URI = reqEnv("INSTAGRAM_REDIRECT_URI");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    // 1. short-lived token
    const form = new URLSearchParams();
    form.set("client_id", INSTAGRAM_APP_ID);
    form.set("client_secret", INSTAGRAM_APP_SECRET);
    form.set("grant_type", "authorization_code");
    form.set("redirect_uri", INSTAGRAM_REDIRECT_URI);
    form.set("code", code);
    const shortRes = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const shortJson = await shortRes.json();
    if (!shortRes.ok || !shortJson?.access_token) {
      console.error("short-token exchange failed:", shortJson);
      return redirectToApp(redirect, { status: "error", reason: "short_token_exchange_failed" });
    }
    const shortToken = shortJson.access_token as string;
    const grantedScopes: string[] = Array.isArray(shortJson.permissions)
      ? shortJson.permissions
      : typeof shortJson.permissions === "string"
      ? String(shortJson.permissions).split(",").filter(Boolean) : [];

    // 2. long-lived (60 day) token
    const llUrl = new URL("https://graph.instagram.com/access_token");
    llUrl.searchParams.set("grant_type", "ig_exchange_token");
    llUrl.searchParams.set("client_secret", INSTAGRAM_APP_SECRET);
    llUrl.searchParams.set("access_token", shortToken);
    const llRes = await fetch(llUrl.toString());
    const llJson = await llRes.json();
    if (!llRes.ok || !llJson?.access_token) {
      console.error("long-token exchange failed:", llJson);
      return redirectToApp(redirect, { status: "error", reason: "long_token_exchange_failed" });
    }
    const longToken = llJson.access_token as string;
    const expiresIn = Number(llJson.expires_in ?? 60 * 24 * 60 * 60);
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    // 3. username
    const meUrl = new URL("https://graph.instagram.com/me");
    meUrl.searchParams.set("fields", "id,username");
    meUrl.searchParams.set("access_token", longToken);
    const meRes = await fetch(meUrl.toString());
    const meJson = await meRes.json();
    if (!meRes.ok || !meJson?.id) {
      console.error("me lookup failed:", meJson);
      return redirectToApp(redirect, { status: "error", reason: "me_lookup_failed" });
    }

    // 4. upsert (service role bypasses RLS)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        instagram_user_id: String(meJson.id),
        username: meJson.username ?? null,
        access_token: longToken,
        token_expires_at: expiresAt,
        scopes: grantedScopes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (upsertErr) {
      console.error("upsert failed:", upsertErr);
      return redirectToApp(redirect, { status: "error", reason: "db_upsert_failed" });
    }

    return redirectToApp(redirect, { status: "success", username: meJson.username ?? "" });
  } catch (e) {
    console.error("instagram-callback fatal:", e);
    return redirectToApp(redirect, { status: "error", reason: "internal_error" });
  }
});

function reqEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}
function redirectToApp(redirect: string, params: Record<string, string>): Response {
  let location: string;
  try {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    location = u.toString();
  } catch {
    const qs = new URLSearchParams(params).toString();
    location = `${redirect}${redirect.includes("?") ? "&" : "?"}${qs}`;
  }
  return new Response(null, { status: 302, headers: { Location: location } });
}
