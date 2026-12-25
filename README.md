# instagram-connect

Web üzerinden **Instagram (Unified Login)** ile hesap bağlama sistemi. Arayüz
**GitHub Pages**'te statik bir web uygulamasıdır; tüm gizli işlemler (token
değişimi, `META_APP_SECRET`) **Supabase Edge Functions** üzerinde çalışır.

> **Not:** Bu uygulama Meta'nın **Unified Login**'ini kullanır (yeni Meta
> uygulamalarında "API setup with Instagram login" yerine bu gelir). Kimlik:
> **Meta App ID + Secret + config_id**, API host `graph.facebook.com`, token ise
> **süresiz System-User Access Token** olduğundan token yenileme gerekmez.

> **Güvenlik:** `META_APP_SECRET` istemciye asla gitmez; yalnızca Edge Function
> ortam değişkenidir. `config.js`'teki değerler (Supabase URL + anon key) herkese
> açıktır; verileri RLS korur.

## Mimari / Akış

```
Tarayıcı (GitHub Pages)                 Supabase Edge Functions            Meta (Unified Login)
──────────────────────                  ───────────────────────            ────────────────────
1. Supabase ile giriş (email+parola)
2. "Instagram Bağla"  ──────────────►   instagram-authorize (JWT ON)
                                         • JWT'den user_id doğrular
                                         • HMAC imzalı state üretir
                                         • config_id ile authorize_url döner
3. location.href = authorize_url  ───────────────────────────────────►  facebook.com/dialog/oauth
                                                                         (kullanıcı Instagram ile onaylar)
4.                                      instagram-callback (JWT OFF) ◄──  ?code & ?state
                                         • state imzasını doğrular
                                         • code → access token (graph.facebook.com)
                                         • /me/assigned_instagram_accounts → id, username
                                         • instagram_connections upsert (service role)
5. 302 ◄──────────────────────────────  redirect?status=success&username=...
```

## Dosya yapısı

```
index.html / app.js / styles.css / config.js   → GitHub Pages web uygulaması
privacy-policy.html / data-deletion.html        → Meta için
dashboard/                                       → CLI'siz (Dashboard) kurulum: tek-dosya kod + SQL + rehber
supabase/
  migrations/20261225120000_instagram_connections.sql
  functions/
    _shared/cors.ts, _shared/state.ts
    instagram-authorize/index.ts   # JWT ON  – config_id ile authorize URL
    instagram-callback/index.ts    # JWT OFF – token değişimi + upsert + redirect
    instagram-refresh-token/index.ts  # opsiyonel sağlık kontrolü (token süresiz)
  config.toml
```

## Veritabanı
`instagram_connections` + RLS:
- **SELECT / DELETE:** kullanıcı yalnızca kendi satırı.
- **INSERT / UPDATE:** yalnızca `service_role` (Edge Function).
- `token_expires_at` **NULL** = süresiz token (Unified Login SUAT).

---

## Kurulum iki yoldan yapılabilir

- **CLI istemiyorsan (önerilen):** tamamen tarayıcıdan →
  **[`dashboard/README.md`](./dashboard/README.md)** adımlarını izle.
- **CLI ile:** aşağıdaki adımlar.

### CLI: 1) config.js
`SUPABASE_URL` + `SUPABASE_ANON_KEY` zaten dolu (bu repo'da).

### CLI: 2) Veritabanı
```bash
supabase link --project-ref baravttvrhjqynznffxk
supabase db push
```

### CLI: 3) Secret'lar
```bash
supabase secrets set \
  META_APP_ID="1505035255099860" \
  META_APP_SECRET="<META_APP_SECRET>" \
  META_CONFIG_ID="<CONFIG_ID>" \
  INSTAGRAM_REDIRECT_URI="https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback" \
  STATE_SECRET="$(openssl rand -hex 32)" \
  ALLOWED_REDIRECTS="https://kemalgumussoy.github.io/instagram-connect/" \
  CRON_SECRET="$(openssl rand -hex 32)"
# İsteğe bağlı: META_GRAPH_VERSION="v23.0"
```

### CLI: 4) Deploy
```bash
supabase functions deploy instagram-authorize
supabase functions deploy instagram-callback --no-verify-jwt
supabase functions deploy instagram-refresh-token   # opsiyonel
```

### CLI: 5) GitHub Pages
Settings → Pages → Branch `main` / root. Adres:
**https://kemalgumussoy.github.io/instagram-connect/**

---

## Meta for Developers (Unified Login)
**App → Instagram → API setup with Unified login:**
1. **Create new configuration** → Instagram hesabını asset seç, izinler:
   `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`,
   `instagram_content_publish` → oluşan **config_id**'yi `META_CONFIG_ID`'ye koy.
2. **Register a new redirect URL** → `https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback`
3. **App settings → Basic → App Secret** → `META_APP_SECRET`.
4. Test için: **Generate access tokens**'ta Instagram hesabını ekle + **Roles**
   sekmesinde kendi hesabını **Instagram Tester** yap (geliştirme modu).
5. Privacy Policy / Data Deletion URL'leri:
   - `https://kemalgumussoy.github.io/instagram-connect/privacy-policy.html`
   - `https://kemalgumussoy.github.io/instagram-connect/data-deletion.html`

> Canlı (Development dışı) veri için Meta **App Review** gerekir. Geliştirme
> modunda tester olarak eklediğin hesaplar çalışır.
