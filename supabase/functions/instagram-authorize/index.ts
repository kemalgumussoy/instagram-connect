// instagram-authorize
// -----------------------------------------------------------------------------
// Returns a ready-to-open Instagram "Business Login" authorize URL for the
// CURRENTLY AUTHENTICATED Supabase user. This function runs WITH JWT
// verification (the default), so the caller must send a valid Supabase user
// access token. We read the user id from that verified token — never from the
// client body — and embed it in an HMAC-signed `state` so the callback can
// trust it.
//
// The browser then navigates to the returned `authorize_url`. After Instagram,
// the user is sent to instagram-callback, which 302-redirects them back to the
// `redirect` web URL supplied here (validated against ALLOWED_REDIRECTS).
//
// Deploy:  supabase functions deploy instagram-authorize
// (JWT verification stays ON — do NOT pass --no-verify-jwt here.)

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { signState } from "../_shared/state.ts";

const DEFAULT_SCOPES =
  "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_messages,instagram_business_manage_comments";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const INSTAGRAM_APP_ID = Deno.env.get("INSTAGRAM_APP_ID");
    const INSTAGRAM_REDIRECT_URI = Deno.env.get("INSTAGRAM_REDIRECT_URI");
    const STATE_SECRET = Deno.env.get("STATE_SECRET");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    // Comma-separated list of allowed redirect prefixes (open-redirect guard).
    const ALLOWED_REDIRECTS = (Deno.env.get("ALLOWED_REDIRECTS") ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean);

    if (
      !INSTAGRAM_APP_ID || !INSTAGRAM_REDIRECT_URI || !STATE_SECRET ||
      !SUPABASE_URL || !SUPABASE_ANON_KEY || ALLOWED_REDIRECTS.length === 0
    ) {
      return json({ error: "server_misconfigured" }, 500);
    }

    // Identify the user from the verified JWT.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) {
      return json({ error: "unauthorized" }, 401);
    }

    // Where to send the user back to after the whole flow. Must be allow-listed.
    let redirect = ALLOWED_REDIRECTS[0];
    let scopes = DEFAULT_SCOPES;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (typeof body?.redirect === "string" && body.redirect) {
          redirect = body.redirect;
        }
        if (typeof body?.scopes === "string" && body.scopes) scopes = body.scopes;
      } catch {
        // no/invalid body — use defaults
      }
    }

    if (!ALLOWED_REDIRECTS.some((p) => redirect.startsWith(p))) {
      return json({ error: "redirect_not_allowed" }, 400);
    }

    const state = await signState(
      {
        uid: user.id,
        redirect,
        nonce: crypto.randomUUID(),
        iat: Math.floor(Date.now() / 1000),
      },
      STATE_SECRET,
    );

    const authorizeUrl = new URL("https://www.instagram.com/oauth/authorize");
    authorizeUrl.searchParams.set("client_id", INSTAGRAM_APP_ID);
    authorizeUrl.searchParams.set("redirect_uri", INSTAGRAM_REDIRECT_URI);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("scope", scopes);
    authorizeUrl.searchParams.set("state", state);

    return json({ authorize_url: authorizeUrl.toString() }, 200);
  } catch (e) {
    console.error("instagram-authorize error:", e);
    return json({ error: "internal_error" }, 500);
  }
});

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
