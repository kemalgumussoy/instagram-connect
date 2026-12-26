// Web client — Instagram via SocialAPI.ai.
// "Instagram Bağla" asks our Edge Function to start a SocialAPI connection and
// redirects the user to the Instagram consent screen. SocialAPI connects the
// account (through its own Meta-approved app) and redirects to our callback,
// which stores the account id.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.APP_CONFIG;
const FUNCTIONS_URL = `${cfg.SUPABASE_URL}/functions/v1`;
const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const els = {
  toast: $("toast"), loading: $("loading"), auth: $("auth"), app: $("app"),
  email: $("email"),
  sendCode: $("send-code-btn"), otpStep: $("otp-step"), otp: $("otp"),
  verify: $("verify-btn"), resend: $("resend-btn"), signout: $("signout-btn"),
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

// Handle return from Unipile hosted auth (?status=success|error).
let justConnected = false;
function handleReturnParams() {
  const p = new URLSearchParams(location.search);
  const status = p.get("status");
  if (!status) return;
  if (status === "success") { justConnected = true; toast("ok", "Instagram bağlanıyor…"); }
  else {
    const reason = p.get("reason");
    toast("err", reason ? `Bağlantı hatası: ${reason}` : "Bağlantı tamamlanmadı.");
  }
  history.replaceState({}, "", location.pathname);
}

async function render(retries = 0) {
  hide(els.loading);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { show(els.auth); hide(els.app); return; }
  hide(els.auth); show(els.app);
  els.who.textContent = session.user.email ?? "Giriş yapıldı";

  const { data, error } = await supabase
    .from("instagram_connections")
    .select("username, instagram_user_id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (error) toast("err", "Bağlantı bilgisi okunamadı.");

  if (data) {
    hide(els.igDisconnected); show(els.igConnected);
    const uname = data.username || "instagram";
    els.igUsername.textContent = `@${uname}`;
    els.igAvatar.textContent = uname.slice(0, 2).toUpperCase();
    els.igExpiry.textContent = "Unipile üzerinden bağlı";
    if (justConnected) { justConnected = false; toast("ok", `Instagram bağlandı: @${uname}`); }
  } else {
    hide(els.igConnected); show(els.igDisconnected);
    // The webhook may store the row a moment after the redirect — retry briefly.
    if (justConnected && retries < 5) {
      setTimeout(() => render(retries + 1), 1500);
    }
  }
}

async function sendCode() {
  const email = els.email.value.trim();
  if (!email) return toast("err", "E-posta girin.");
  setBusy(els.sendCode, true);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  setBusy(els.sendCode, false);
  if (error) return toast("err", error.message);
  els.otpStep.classList.remove("hidden");
  els.otp.focus();
  toast("ok", "6 haneli kod e-postana gönderildi.");
}

async function verifyCode() {
  const email = els.email.value.trim();
  const token = els.otp.value.trim();
  if (!email || token.length < 6) return toast("err", "E-posta ve 6 haneli kodu girin.");
  setBusy(els.verify, true);
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  setBusy(els.verify, false);
  if (error) return toast("err", error.message);
  await render();
}

async function signOut() { await supabase.auth.signOut(); await render(); }

async function connectInstagram() {
  setBusy(els.connect, true);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { setBusy(els.connect, false); return toast("err", "Önce giriş yapın."); }
  const redirect = `${location.origin}${location.pathname}`;
  try {
    const res = await fetch(`${FUNCTIONS_URL}/social-connect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ redirect }),
    });
    const body = await res.json();
    if (!res.ok || !body.url) {
      setBusy(els.connect, false);
      return toast("err", `Bağlantı başlatılamadı: ${body.error || res.status}`);
    }
    location.href = body.url; // Unipile hosted auth
  } catch (e) {
    setBusy(els.connect, false);
    toast("err", "Ağ hatası.");
  }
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

els.sendCode.addEventListener("click", sendCode);
els.verify.addEventListener("click", verifyCode);
els.resend.addEventListener("click", sendCode);
els.otp.addEventListener("keydown", (e) => { if (e.key === "Enter") verifyCode(); });
els.email.addEventListener("keydown", (e) => { if (e.key === "Enter") sendCode(); });
els.signout.addEventListener("click", signOut);
els.connect.addEventListener("click", connectInstagram);
els.disconnect.addEventListener("click", disconnectInstagram);
supabase.auth.onAuthStateChange(() => render());

handleReturnParams();
render();
