// Web client — Instagram & YouTube via SocialAPI.ai (passwordless OTP login).
// Connect accounts through SocialAPI's Meta/Google-approved apps, then post
// comments/replies. SocialAPI keeps the tokens; we store only the account id.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.APP_CONFIG;
const FUNCTIONS_URL = `${cfg.SUPABASE_URL}/functions/v1`;
const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const PLATFORMS = [
  { key: "instagram", label: "Instagram" },
  { key: "youtube", label: "YouTube" },
];

const $ = (id) => document.getElementById(id);
const els = {
  toast: $("toast"), loading: $("loading"), auth: $("auth"), app: $("app"),
  email: $("email"),
  sendCode: $("send-code-btn"), otpStep: $("otp-step"), otp: $("otp"),
  verify: $("verify-btn"), resend: $("resend-btn"), signout: $("signout-btn"),
  who: $("who"),
  connections: $("connections"),
  commentPanel: $("comment-panel"),
  cPlatform: $("c-platform"), cPost: $("c-post"), cComment: $("c-comment"),
  cText: $("c-text"), cSend: $("c-send"),
};
const show = (el) => el.classList.remove("hidden");
const hide = (el) => el.classList.add("hidden");
function toast(kind, msg) {
  els.toast.className = `toast ${kind === "ok" ? "ok" : "err"}`;
  els.toast.textContent = msg;
  show(els.toast);
}

// Return from a connect flow (?status=success|error[&reason=]).
let justConnected = false;
function handleReturnParams() {
  const p = new URLSearchParams(location.search);
  const status = p.get("status");
  if (!status) return;
  if (status === "success") { justConnected = true; toast("ok", "Bağlanıyor…"); }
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
    .select("platform, username, instagram_user_id")
    .eq("user_id", session.user.id);
  if (error) toast("err", "Bağlantı bilgisi okunamadı.");

  const byPlatform = {};
  (data || []).forEach((r) => { byPlatform[r.platform] = r; });

  els.connections.innerHTML = "";
  let anyConnected = false;
  for (const pf of PLATFORMS) {
    const conn = byPlatform[pf.key];
    const row = document.createElement("div");
    row.className = "conn-row";
    if (conn) {
      anyConnected = true;
      const uname = conn.username || pf.label.toLowerCase();
      const info = document.createElement("div");
      info.className = "ig";
      info.innerHTML =
        `<div class="avatar">${pf.label.slice(0, 2).toUpperCase()}</div>` +
        `<div class="meta"><div class="uname">@${escapeHtml(uname)}</div>` +
        `<div class="exp">${pf.label} · bağlı</div></div>`;
      row.appendChild(info);
      const btn = document.createElement("button");
      btn.className = "danger";
      btn.textContent = `${pf.label} bağlantısını kes`;
      btn.addEventListener("click", () => disconnect(pf.key, btn));
      row.appendChild(btn);
    } else {
      const btn = document.createElement("button");
      btn.textContent = `${pf.label} Bağla`;
      btn.addEventListener("click", () => connect(pf.key, btn));
      row.appendChild(btn);
    }
    els.connections.appendChild(row);
  }

  // Comment panel: visible when at least one platform is connected.
  if (anyConnected) {
    show(els.commentPanel);
    els.cPlatform.innerHTML = "";
    for (const pf of PLATFORMS) {
      if (!byPlatform[pf.key]) continue;
      const o = document.createElement("option");
      o.value = pf.key; o.textContent = pf.label;
      els.cPlatform.appendChild(o);
    }
  } else {
    hide(els.commentPanel);
  }

  if (justConnected) {
    if (anyConnected) { justConnected = false; toast("ok", "Hesap bağlandı."); }
    else if (retries < 5) { setTimeout(() => render(retries + 1), 1500); }
    else { justConnected = false; }
  }
}

// --- auth (passwordless OTP) -------------------------------------------------
async function sendCode() {
  const email = els.email.value.trim();
  if (!email) return toast("err", "E-posta girin.");
  setBusy(els.sendCode, true);
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  setBusy(els.sendCode, false);
  if (error) return toast("err", error.message);
  show(els.otpStep); els.otp.focus();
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

// --- connect / disconnect ----------------------------------------------------
async function connect(platform, btn) {
  setBusy(btn, true);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { setBusy(btn, false); return toast("err", "Önce giriş yapın."); }
  const redirect = `${location.origin}${location.pathname}`;
  // YouTube uses your own Google OAuth; Instagram goes through SocialAPI.
  const endpoint = platform === "youtube" ? "youtube-connect" : "social-connect";
  try {
    const res = await fetch(`${FUNCTIONS_URL}/${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ redirect, platform }),
    });
    const body = await res.json();
    if (!res.ok || !body.url) {
      setBusy(btn, false);
      return toast("err", `Bağlantı başlatılamadı: ${body.detail || body.error || res.status}`);
    }
    location.href = body.url;
  } catch {
    setBusy(btn, false);
    toast("err", "Ağ hatası.");
  }
}
async function disconnect(platform, btn) {
  if (!confirm(`${platform} bağlantısını kesmek istediğine emin misin?`)) return;
  setBusy(btn, true);
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase.from("instagram_connections")
    .delete().eq("user_id", session.user.id).eq("platform", platform);
  setBusy(btn, false);
  if (error) return toast("err", "Bağlantı kesilemedi.");
  toast("ok", "Bağlantı kaldırıldı.");
  await render();
}

// --- post a comment ----------------------------------------------------------
async function sendComment() {
  const platform = els.cPlatform.value;
  const post_id = els.cPost.value.trim();
  const text = els.cText.value.trim();
  const comment_id = els.cComment.value.trim();
  if (!post_id || !text) return toast("err", "Gönderi ID ve metin gerekli.");
  setBusy(els.cSend, true);
  const { data: { session } } = await supabase.auth.getSession();
  const endpoint = platform === "youtube" ? "youtube-comment" : "social-comment";
  try {
    const res = await fetch(`${FUNCTIONS_URL}/${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": cfg.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ platform, post_id, video_id: post_id, text, comment_id: comment_id || undefined }),
    });
    const body = await res.json();
    setBusy(els.cSend, false);
    if (!res.ok || !body.ok) {
      return toast("err", `Gönderilemedi: ${body.message || body.error || res.status}`);
    }
    els.cText.value = "";
    toast("ok", "Yorum gönderildi.");
  } catch {
    setBusy(els.cSend, false);
    toast("err", "Ağ hatası.");
  }
}

function setBusy(btn, busy) {
  btn.disabled = busy;
  if (busy) { btn.dataset.label = btn.textContent; btn.innerHTML = '<span class="spinner"></span>İşleniyor…'; }
  else if (btn.dataset.label) { btn.textContent = btn.dataset.label; }
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

els.sendCode.addEventListener("click", sendCode);
els.verify.addEventListener("click", verifyCode);
els.resend.addEventListener("click", sendCode);
els.otp.addEventListener("keydown", (e) => { if (e.key === "Enter") verifyCode(); });
els.email.addEventListener("keydown", (e) => { if (e.key === "Enter") sendCode(); });
els.signout.addEventListener("click", signOut);
els.cSend.addEventListener("click", sendComment);
supabase.auth.onAuthStateChange(() => render());

handleReturnParams();
render();
