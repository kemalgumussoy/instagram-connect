# instagram-connect

Web üzerinden **Instagram Business Login (Instagram Graph API)** ile hesap
bağlama sistemi. Arayüz **GitHub Pages**'te statik bir web uygulamasıdır; tüm
gizli işlemler (token değişimi, `INSTAGRAM_APP_SECRET`) **Supabase Edge
Functions** üzerinde çalışır.

> **Güvenlik ilkesi:** `INSTAGRAM_APP_SECRET` istemciye hiçbir zaman gönderilmez.
> Yalnızca Supabase Edge Function ortam değişkeni olarak bulunur. `config.js`'teki
> değerler (Supabase URL + anon key) herkese açıktır ve güvenlidir; verileri RLS korur.

## Mimari / Akış

```
Tarayıcı (GitHub Pages)                 Supabase Edge Functions            Meta / Instagram
──────────────────────                  ───────────────────────            ────────────────
1. Supabase ile giriş (email+parola)
2. "Instagram Bağla"  ──────────────►   instagram-authorize (JWT ON)
                                         • JWT'den user_id doğrular
                                         • HMAC imzalı state üretir
                                         • authorize_url döner
3. location.href = authorize_url  ───────────────────────────────────►  oauth/authorize
                                                                         (kullanıcı onaylar)
4.                                      instagram-callback (JWT OFF) ◄──  ?code & ?state
                                         • state imzasını doğrular
                                         • code → kısa ömürlü token
                                         • → 60 günlük uzun ömürlü token
                                         • /me → username
                                         • instagram_connections upsert (service role)
5. 302 ◄──────────────────────────────  redirect?status=success&username=...
   (web app toast + bağlı hesabı listeler)
```

## Dosya yapısı

```
index.html / app.js / styles.css / config.js   → GitHub Pages web uygulaması
privacy-policy.html / data-deletion.html        → Meta uygulama incelemesi için
supabase/
  migrations/20261225120000_instagram_connections.sql
  functions/
    _shared/cors.ts
    _shared/state.ts              # HMAC imzalı state (user_id'yi güvene alır)
    instagram-authorize/index.ts  # JWT ON  – imzalı authorize URL üretir
    instagram-callback/index.ts   # JWT OFF – token değişimi + upsert + redirect
    instagram-refresh-token/index.ts  # süresi dolmaya yakın token'ları yeniler
  config.toml
```

## Veritabanı

`instagram_connections` tablosu + RLS:
- **SELECT / DELETE:** kullanıcı yalnızca kendi `user_id` satırı.
- **INSERT / UPDATE:** sadece `service_role` (Edge Function) — kullanıcılar için
  politika tanımlanmadığından RLS bunları engeller; service_role RLS'i baypas eder.

---

## Kurulum

### 1) config.js'i doldur
`config.js` içindeki `SUPABASE_URL` ve `SUPABASE_ANON_KEY` değerlerini
(Supabase → Project Settings → API) kendi değerlerinle değiştir.

### 2) Veritabanı migration
```bash
supabase link --project-ref baravttvrhjqynznffxk
supabase db push
```

### 3) Edge Function secret'ları (ortam değişkenleri)
`<...>` alanlarını kendi değerlerinle doldur. `STATE_SECRET` rastgele uzun bir
dizedir (`openssl rand -hex 32`). `ALLOWED_REDIRECTS` web uygulamanın Pages adresidir.

```bash
supabase secrets set \
  INSTAGRAM_APP_ID="<META_APP_ID>" \
  INSTAGRAM_APP_SECRET="<META_APP_SECRET>" \
  INSTAGRAM_REDIRECT_URI="https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback" \
  STATE_SECRET="$(openssl rand -hex 32)" \
  ALLOWED_REDIRECTS="https://kemalgumussoy.github.io/instagram-connect/" \
  CRON_SECRET="$(openssl rand -hex 32)"
```
> Not: `SUPABASE_URL`, `SUPABASE_ANON_KEY` ve `SUPABASE_SERVICE_ROLE_KEY`
> platform tarafından otomatik sağlanır; ayrıca set etmene gerek yoktur.

### 4) Edge Function'ları deploy et
```bash
supabase functions deploy instagram-authorize
supabase functions deploy instagram-callback --no-verify-jwt
supabase functions deploy instagram-refresh-token
```

### 5) Token yenilemeyi zamanla (opsiyonel ama önerilir)
Supabase Dashboard → Edge Functions → **Schedules** ile `instagram-refresh-token`
fonksiyonunu günde bir kez çalışacak şekilde ayarla (ör. `0 3 * * *`) ve
`Authorization: Bearer <CRON_SECRET>` başlığını ekle.

### 6) GitHub Pages'i aç
GitHub repo → **Settings → Pages** → Source: `Deploy from a branch` →
Branch: `main` / `/ (root)` → Save.
Yayın adresi: **https://kemalgumussoy.github.io/instagram-connect/**

---

## Meta for Developers paneli

**App → Instagram → API setup with Instagram login → Business login settings**

- **Valid OAuth Redirect URIs** alanına yapıştır:
  ```
  https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback
  ```
  (Senin proje referansın: `baravttvrhjqynznffxk`.)

- Ayrıca şu URL'leri ilgili alanlara gir:
  - **Privacy Policy URL:** `https://kemalgumussoy.github.io/instagram-connect/privacy-policy.html`
  - **Data Deletion / User Data Deletion URL:** `https://kemalgumussoy.github.io/instagram-connect/data-deletion.html`

- İstenen scope'lar: `instagram_business_basic`,
  `instagram_business_content_publish`, `instagram_business_manage_messages`,
  `instagram_business_manage_comments`.

> İzinler yayına geçmeden önce Meta App Review gerektirir. Geliştirme
> aşamasında uygulamaya eklediğin test kullanıcıları/rolleri çalışır.
