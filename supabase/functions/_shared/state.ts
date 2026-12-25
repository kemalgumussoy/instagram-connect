// Signed "state" helpers for the Instagram OAuth flow (web).
//
// The OAuth `state` parameter travels through the user's browser, so it must
// not be trusted blindly: an attacker could otherwise forge another user's
// `user_id` and attach their own Instagram account to the victim's app account.
//
// We therefore pack the payload (user_id + the web redirect URL + a nonce + an
// issued-at timestamp) and append an HMAC-SHA256 signature produced with a
// server-only secret (STATE_SECRET). The callback verifies the signature
// before trusting any field. The browser client never sees STATE_SECRET.

const encoder = new TextEncoder();

export interface StatePayload {
  uid: string; // Supabase auth user id
  redirect: string; // full web URL to return the user to, e.g. https://user.github.io/app/
  nonce: string; // random, single-use-ish value
  iat: number; // issued-at (epoch seconds)
}

function base64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Build a signed, URL-safe state string. */
export async function signState(
  payload: StatePayload,
  secret: string,
): Promise<string> {
  const body = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importKey(secret);
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(body)),
  );
  return `${body}.${base64urlEncode(sig)}`;
}

/**
 * Verify a signed state string and return its payload, or throw.
 * `maxAgeSeconds` guards against replay of very old states (default 10 min).
 */
export async function verifyState(
  state: string,
  secret: string,
  maxAgeSeconds = 600,
): Promise<StatePayload> {
  const parts = state.split(".");
  if (parts.length !== 2) throw new Error("malformed_state");
  const [body, sigPart] = parts;

  const key = await importKey(secret);
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    base64urlDecode(sigPart),
    encoder.encode(body),
  );
  if (!ok) throw new Error("bad_signature");

  const payload = JSON.parse(
    new TextDecoder().decode(base64urlDecode(body)),
  ) as StatePayload;

  if (
    !payload?.uid ||
    !payload?.redirect ||
    typeof payload.iat !== "number"
  ) {
    throw new Error("incomplete_state");
  }

  const ageSeconds = Math.floor(Date.now() / 1000) - payload.iat;
  if (ageSeconds > maxAgeSeconds || ageSeconds < -60) {
    throw new Error("expired_state");
  }

  return payload;
}
