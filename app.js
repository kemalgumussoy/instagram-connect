// Web client for the Instagram Business Login flow.
// Everything here is browser-side and public. The Instagram app secret and
// token exchange stay on the Supabase Edge Functions.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.APP_CONFIG;
const FUNCTIONS_URL = `${cfg.SUPABASE_URL}/functions/v1`;
const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

// Elements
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

function show(el) { el.classList.remove("hidden"); }
function hide(el) { el.classList.add("hidden"); }

function toast(kind, msg) {
  els.toast.className = `toast ${kind === "ok" ? "ok" : "err"}`;
  els.toast.textContent = msg;
  show(els.toast);
}

// --- Handle return from the OAuth callback (?status=success|error) ----------
function handleReturnParams() {
  const p = new URLSearchParams(location.search);
  const status = p.get("status");
  if (!status) return;
  if (status === "success") {
    const u = p.get("username");
    toast("ok", u ? `Instagram bağlandı: @${u}` : "Instagram başarıyla bağlandı.");
  } else {
    toast("err", `Bağlantı başarısız: ${p.get("reason") || "bilinmeyen hata"}`);
  }
  // Clean the query string so a refresh doesn't re-show the toast.
  history.replaceState({}, "", location.pathname);
}

// --- Render depending on auth + connection state ----------------------------
async function render() {
  hide(els.loading);
  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    show(els.auth); hide(els.app);
    return;
  }
  hide(els.auth); show(els.app);
  els.who.textContent = session.user.email ?? "Giriş yapıldı";

  // Read this user's own connection (RLS restricts to their row).
  const { data, error } = await supabase
    .from("instagram_connections")
    .select("username, token_expires_at")
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (error) {
    toast("err", "Bağlantı bilgisi okunamadı.");
  }

  if (data) {
    hide(els.igDisconnected); show(els.igConnected);
    const uname = data.username || "instagram";
    els.igUsername.textContent = `@${uname}`;
    els.igAvatar.textContent = uname.slice(0, 2).toUpperCase();
    if (data.token_expires_at) {
      const d = new Date(data.token_expires_at);
      els.igExpiry.textContent = `Token geçerlilik: ${d.toLocaleDateString("tr-TR")}`;
    } else {
      els.igExpiry.textContent = "Token: süresiz (sistem kullanıcı tokenı)";
    }
  } else {
    hide(els.igConnected); show(els.igDisconnected);
  }
}

// --- Auth actions -----------------------------------------------------------
async function signIn() {
  setBusy(els.signin, true);
  const { error } = await supabase.auth.signInWithPassword({
    email: els.email.value.trim(),
    password: els.password.value,
  });
  setBusy(els.signin, false);
  if (error) return toast("err", error.message);
  await render();
}

async function signUp() {
  setBusy(els.signup, true);
  const { error } = await supabase.auth.signUp({
    email: els.email.value.trim(),
    password: els.password.value,
  });
  setBusy(els.signup, false);
  if (error) return toast("err", error.message);
  toast("ok", "Hesap oluşturuldu. E-posta onayı gerekebilir, sonra giriş yapın.");
}

async function signOut() {
  await supabase.auth.signOut();
  await render();
}

// --- Instagram connect / disconnect -----------------------------------------
async function connectInstagram() {
  setBusy(els.connect, true);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { setBusy(els.connect, false); return toast("err", "Önce giriş yapın."); }

  // Return the user to this exact page after the flow.
  const redirect = `${location.origin}${location.pathname}`;

  try {
    const res = await fetch(`${FUNCTIONS_URL}/instagram-authorize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ redirect }),
    });
    const body = await res.json();
    if (!res.ok || !body.authorize_url) {
      setBusy(els.connect, false);
      return toast("err", `Yetkilendirme başlatılamadı: ${body.error || res.status}`);
    }
    // Full-page redirect to Instagram.
    location.href = body.authorize_url;
  } catch (e) {
    setBusy(els.connect, false);
    toast("err", "Ağ hatası. Lütfen tekrar deneyin.");
  }
}

async function disconnectInstagram() {
  if (!confirm("Instagram bağlantısını kesmek istediğinize emin misiniz?")) return;
  setBusy(els.disconnect, true);
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase
    .from("instagram_connections")
    .delete()
    .eq("user_id", session.user.id);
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

// --- Wire up ----------------------------------------------------------------
els.signin.addEventListener("click", signIn);
els.signup.addEventListener("click", signUp);
els.signout.addEventListener("click", signOut);
els.connect.addEventListener("click", connectInstagram);
els.disconnect.addEventListener("click", disconnectInstagram);
supabase.auth.onAuthStateChange(() => render());

handleReturnParams();
render();
