// instagram-callback
// -----------------------------------------------------------------------------
// OAuth redirect target for Instagram Business Login. Meta calls this URL with
// ?code & ?state (or ?error). We:
//   1. verify the signed state (-> trusted user_id + web redirect URL),
//   2. exchange the code for a short-lived token,
//   3. exchange that for a 60-day long-lived token,
//   4. fetch the Instagram username,
//   5. upsert into public.instagram_connections using the service role,
//   6. 302-redirect the user back to the web app (?status=success|error).
//
// This function MUST be deployed WITHOUT JWT verification, because Meta's
// browser redirect carries no Supabase auth header:
//   supabase functions deploy instagram-callback --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";
import { verifyState } from "../_shared/state.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error") ??
    url.searchParams.get("error_type");
  const oauthErrorReason = url.searchParams.get("error_reason") ??
    url.searchParams.get("error_description") ?? oauthError ?? "unknown";

  // Where we'll send the user back to. Discovered from the signed state; until
  // then we fall back to the first allow-listed redirect so errors still land
  // somewhere safe.
  const FALLBACK_REDIRECT =
    (Deno.env.get("ALLOWED_REDIRECTS") ?? "").split(",")[0]?.trim() || "/";
  let redirect = FALLBACK_REDIRECT;

  try {
    const STATE_SECRET = reqEnv("STATE_SECRET");

    // Meta returned an error (e.g. user denied) — bounce back to the web app.
    if (oauthError) {
      if (state) {
        try {
          redirect = (await verifyState(state, STATE_SECRET)).redirect;
        } catch { /* keep fallback */ }
      }
      return redirectToApp(redirect, { status: "error", reason: oauthErrorReason });
    }

    if (!code || !state) {
      return redirectToApp(redirect, {
        status: "error",
        reason: "missing_code_or_state",
      });
    }

    // 0. Verify state -> trusted user id + redirect URL.
    let payload;
    try {
      payload = await verifyState(state, STATE_SECRET);
    } catch (e) {
      return redirectToApp(redirect, {
        status: "error",
        reason: `invalid_state_${(e as Error).message}`,
      });
    }
    redirect = payload.redirect || FALLBACK_REDIRECT;
    const userId = payload.uid;

    const INSTAGRAM_APP_ID = reqEnv("INSTAGRAM_APP_ID");
    const INSTAGRAM_APP_SECRET = reqEnv("INSTAGRAM_APP_SECRET");
    const INSTAGRAM_REDIRECT_URI = reqEnv("INSTAGRAM_REDIRECT_URI");
    const SUPABASE_URL = reqEnv("SUPABASE_URL");
    const SERVICE_ROLE_KEY = reqEnv("SUPABASE_SERVICE_ROLE_KEY");

    // 1. Short-lived token (form-encoded POST).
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
      return redirectToApp(redirect, {
        status: "error",
        reason: "short_token_exchange_failed",
      });
    }
    const shortToken = shortJson.access_token as string;
    // The permission list Instagram actually granted.
    const grantedScopes: string[] = Array.isArray(shortJson.permissions)
      ? shortJson.permissions
      : typeof shortJson.permissions === "string"
      ? String(shortJson.permissions).split(",").filter(Boolean)
      : [];

    // 2. Long-lived (60 day) token exchange.
    const llUrl = new URL("https://graph.instagram.com/access_token");
    llUrl.searchParams.set("grant_type", "ig_exchange_token");
    llUrl.searchParams.set("client_secret", INSTAGRAM_APP_SECRET);
    llUrl.searchParams.set("access_token", shortToken);

    const llRes = await fetch(llUrl.toString());
    const llJson = await llRes.json();
    if (!llRes.ok || !llJson?.access_token) {
      console.error("long-token exchange failed:", llJson);
      return redirectToApp(redirect, {
        status: "error",
        reason: "long_token_exchange_failed",
      });
    }
    const longToken = llJson.access_token as string;
    const expiresIn = Number(llJson.expires_in ?? 60 * 24 * 60 * 60); // seconds
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    // 3. Fetch the Instagram user id + username.
    const meUrl = new URL("https://graph.instagram.com/me");
    meUrl.searchParams.set("fields", "id,username");
    meUrl.searchParams.set("access_token", longToken);
    const meRes = await fetch(meUrl.toString());
    const meJson = await meRes.json();
    if (!meRes.ok || !meJson?.id) {
      console.error("me lookup failed:", meJson);
      return redirectToApp(redirect, {
        status: "error",
        reason: "me_lookup_failed",
      });
    }

    // 4. Upsert with the service role (bypasses RLS).
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { error: upsertErr } = await admin
      .from("instagram_connections")
      .upsert(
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

    // 5. Success -> back to the web app.
    return redirectToApp(redirect, {
      status: "success",
      username: meJson.username ?? "",
    });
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

// Append status params to the (trusted) web redirect URL and 302 there.
function redirectToApp(
  redirect: string,
  params: Record<string, string>,
): Response {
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
