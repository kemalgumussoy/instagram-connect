// =============================================================================
// instagram-callback  (Unified Login — DASHBOARD single-file version)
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
async function verifyState(state: string, secret: string, maxAgeSeconds = 600): Promise<StatePayload> {
  const parts = state.split(".");
  if (parts.length !== 2) throw new Error("malformed_state");
  const [body, sigPart] = parts;
  const key = await importKey(secret);
  const ok = await crypto.subtle.verify("HMAC", key, b64urlDecode(sigPart), encoder.encode(body));
  if (!ok) throw new Error("bad_signature");
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as StatePayload;
  if (!payload?.uid || !payload?.redirect || typeof payload.iat !== "number") throw new Error("incomplete_state");
  const age = Math.floor(Date.now() / 1000) - payload.iat;
  if (age > maxAgeSeconds || age < -60) throw new Error("expired_state");
  return payload;
}

function graphBase(): string {
  const v = Deno.env.get("META_GRAPH_VERSION");
  return v ? `https://graph.facebook.com/${v}` : "https://graph.facebook.com";
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error") ?? url.searchParams.get("error_type");
  const oauthErrorReason = url.searchParams.get("error_reason") ??
    url.searchParams.get("error_description") ?? oauthError ?? "unknown";

  const FALLBACK_REDIRECT = (Deno.env.get("ALLOWED_REDIRECTS") ?? "").split(",")[0]?.trim() || "/";
  let redirect = FALLBACK_REDIRECT;

  try {
    const STATE_SECRET = reqEnv("STATE_SECRET");

    if (oauthError) {
      if (state) { try { redirect = (await verifyState(state, STATE_SECRET)).redirect; } catch { /**/ } }
      return redirectToApp(redirect, { status: "error", reason: oauthErrorReason });
    }
    if (!code || !state) {
      return redirectToApp(redirect, { status: "error", reason: "missing_code_or_state" });
    }

    let payload;
    try { payload = await verifyState(state, STATE_SECRET); }
    catch (e) { return redirectToApp(redirect, { status: "error", reason: `invalid_state_${(e as Error).message}` }); }
    redirect = payload.redirect || FALLBACK_REDIRECT;
    const userId = payload.uid;

    const META_APP_ID = reqEnv("META_APP_ID");
    const META_APP_SECRET = reqEnv("META_APP_SECRET");
    const INSTAGRAM_REDIRECT_URI = reqEnv("INSTAGRAM_REDIRECT_URI");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");
    const graph = graphBase();

    // 1. code -> access token (non-expiring System-User Access Token)
    const tokenUrl = new URL(`${graph}/oauth/access_token`);
    tokenUrl.searchParams.set("client_id", META_APP_ID);
    tokenUrl.searchParams.set("client_secret", META_APP_SECRET);
    tokenUrl.searchParams.set("grant_type", "authorization_code");
    tokenUrl.searchParams.set("redirect_uri", INSTAGRAM_REDIRECT_URI);
    tokenUrl.searchParams.set("code", code);
    const tokenRes = await fetch(tokenUrl.toString());
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson?.access_token) {
      console.error("token exchange failed:", tokenJson);
      return redirectToApp(redirect, { status: "error", reason: "token_exchange_failed" });
    }
    const accessToken = tokenJson.access_token as string;
    const expiresIn = Number(tokenJson.expires_in ?? 0);
    const expiresAt = expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    // 2. connected Instagram account id + username
    const igUrl = new URL(`${graph}/me/assigned_instagram_accounts`);
    igUrl.searchParams.set("fields", "id,username");
    igUrl.searchParams.set("access_token", accessToken);
    const igRes = await fetch(igUrl.toString());
    const igJson = await igRes.json();
    const first = Array.isArray(igJson?.data) ? igJson.data[0] : undefined;
    if (!igRes.ok || !first?.id) {
      console.error("assigned_instagram_accounts failed:", igJson);
      return redirectToApp(redirect, { status: "error", reason: "no_instagram_account" });
    }
    const instagramUserId = String(first.id);
    const username = first.username ?? null;

    // 3. (best effort) granted permissions
    let grantedScopes: string[] = [];
    try {
      const permUrl = new URL(`${graph}/me/permissions`);
      permUrl.searchParams.set("access_token", accessToken);
      const permRes = await fetch(permUrl.toString());
      const permJson = await permRes.json();
      if (Array.isArray(permJson?.data)) {
        grantedScopes = permJson.data
          .filter((p: { status?: string }) => p.status === "granted")
          .map((p: { permission?: string }) => p.permission ?? "").filter(Boolean);
      }
    } catch { /* non-fatal */ }

    // 4. upsert (service role bypasses RLS)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { error: upsertErr } = await admin.from("instagram_connections").upsert(
      {
        user_id: userId,
        instagram_user_id: instagramUserId,
        username,
        access_token: accessToken,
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

    return redirectToApp(redirect, { status: "success", username: username ?? "" });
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
