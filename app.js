// Web client — Instagram API with Facebook Login (Business Login for Instagram).
// The token arrives in the URL fragment (#...), so it is captured here in the
// browser and sent to the instagram-store Edge Function to be saved.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.APP_CONFIG;
const FUNCTIONS_URL = `${cfg.SUPABASE_URL}/functions/v1`;
const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const els = {
  toast: $("toast"), loading: $("loading"), auth: $("auth"), app: $("app"),
  email: $("email"), password: $("password"),
  signin: $("signin-btn"), signup: $("signup-btn"), signout: $("signout-btn"),
  who: $("who"),
  igDisconnected: $("ig-disconnected"), igConnected: $("ig-connected"),
  connect: $("connect-btn"), disconnect: $("disconnect-btn"),
  igUsername: $("ig-username"), igExpiry: $("ig-expiry"), igAvatar: $("ig-avatar"),
};
const show = (el) => el.classList.remove("hidden");
const hide = (el) => el.classList.add("hidden");
function toast(kind, msg) {
  els.toast.className = `toast ${kind === "ok" ? "ok" : "err"}`;
  els.toast.textContent = msg;
  show(els.toast);
}

// --- Capture the token returned in the URL fragment and store it ------------
async function handleReturnFragment() {
  const raw = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
  if (!raw) return;
  const p = new URLSearchParams(raw);

  const err = p.get("error_description") || p.get("error_reason") || p.get("error");
  const token = p.get("long_lived_token") || p.get("access_token");

  // Clean the fragment so a refresh doesn't reprocess it.
  const clean = () => history.replaceState({}, "", location.pathname);

  if (err) { toast("err", `Bağlantı iptal/hata: ${err}`); clean(); return; }
  if (!token) return;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    toast("err", "Önce giriş yapın, sonra tekrar bağlayın.");
    clean();
    return;
  }

  try {
    const res = await fetch(`${FUNCTIONS_URL}/instagram-store`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ token }),
    });
    const body = await res.json();
    clean();
    if (res.ok && body.status === "ok") {
      toast("ok", body.username ? `Instagram bağlandı: @${body.username}` : "Instagram bağlandı.");
    } else {
      toast("err", `Kaydedilemedi: ${body.error || res.status}`);
    }
  } catch (e) {
    clean();
    toast("err", "Ağ hatası (kaydetme).");
  }
}

// --- Render depending on auth + connection state ----------------------------
async function render() {
  hide(els.loading);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { show(els.auth); hide(els.app); return; }
  hide(els.auth); show(els.app);
  els.who.textContent = session.user.email ?? "Giriş yapıldı";

  const { data, error } = await supabase
    .from("instagram_connections")
    .select("username, token_expires_at")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (error) toast("err", "Bağlantı bilgisi okunamadı.");

  if (data) {
    hide(els.igDisconnected); show(els.igConnected);
    const uname = data.username || "instagram";
    els.igUsername.textContent = `@${uname}`;
    els.igAvatar.textContent = uname.slice(0, 2).toUpperCase();
    els.igExpiry.textContent = data.token_expires_at
      ? `Token geçerlilik: ${new Date(data.token_expires_at).toLocaleDateString("tr-TR")}`
      : "Token: süresiz (Sayfa tokenı)";
  } else {
    hide(els.igConnected); show(els.igDisconnected);
  }
}

// --- Auth actions -----------------------------------------------------------
async function signIn() {
  setBusy(els.signin, true);
  const { error } = await supabase.auth.signInWithPassword({
    email: els.email.value.trim(), password: els.password.value,
  });
  setBusy(els.signin, false);
  if (error) return toast("err", error.message);
  await render();
}
async function signUp() {
  setBusy(els.signup, true);
  const { error } = await supabase.auth.signUp({
    email: els.email.value.trim(), password: els.password.value,
  });
  setBusy(els.signup, false);
  if (error) return toast("err", error.message);
  toast("ok", "Hesap oluşturuldu. E-posta onayı gerekebilir, sonra giriş yapın.");
}
async function signOut() { await supabase.auth.signOut(); await render(); }

// --- Instagram connect (Facebook Login for Business) ------------------------
async function connectInstagram() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return toast("err", "Önce giriş yapın.");
  if (!cfg.FB_APP_ID || cfg.FB_APP_ID === "YOUR_META_APP_ID") {
    return toast("err", "config.js içinde FB_APP_ID ayarlanmamış.");
  }
  const V = cfg.FB_GRAPH_VERSION ? `/${cfg.FB_GRAPH_VERSION}` : "";
  const redirect = `${location.origin}${location.pathname}`;
  const url = new URL(`https://www.facebook.com${V}/dialog/oauth`);
  url.searchParams.set("client_id", cfg.FB_APP_ID);
  url.searchParams.set("display", "page");
  url.searchParams.set("extras", JSON.stringify({ setup: { channel: "IG_API_ONBOARDING" } }));
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("response_type", "token");
  url.searchParams.set("scope", cfg.SCOPES);
  location.href = url.toString();
}

async function disconnectInstagram() {
  if (!confirm("Instagram bağlantısını kesmek istediğinize emin misiniz?")) return;
  setBusy(els.disconnect, true);
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase
    .from("instagram_connections").delete().eq("user_id", session.user.id);
  setBusy(els.disconnect, false);
  if (error) return toast("err", "Bağlantı kesilemedi.");
  toast("ok", "Instagram bağlantısı kaldırıldı.");
  await render();
}

function setBusy(btn, busy) {
  btn.disabled = busy;
  if (busy) { btn.dataset.label = btn.textContent; btn.innerHTML = '<span class="spinner"></span>İşleniyor…'; }
  else if (btn.dataset.label) { btn.textContent = btn.dataset.label; }
}

els.signin.addEventListener("click", signIn);
els.signup.addEventListener("click", signUp);
els.signout.addEventListener("click", signOut);
els.connect.addEventListener("click", connectInstagram);
els.disconnect.addEventListener("click", disconnectInstagram);
supabase.auth.onAuthStateChange(() => render());

(async () => { await handleReturnFragment(); await render(); })();
