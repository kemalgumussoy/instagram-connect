# instagram-connect

Web üzerinden **Instagram API with Facebook Login (Business Login for Instagram)**
ile hesap bağlama. Arayüz **GitHub Pages**'te statik bir web uygulamasıdır.

> **Akış tipi:** Facebook Login for Business, `response_type=token` (implicit).
> Token tarayıcıya **URL fragment'ı (`#`)** olarak döner; tarayıcı yakalar ve
> `instagram-store` Edge Function'ına gönderir. **Meta app secret hiç kullanılmaz.**
> Her kullanıcının Instagram'ı **Professional** olmalı ve bir **Facebook Sayfası**'na
> bağlı olmalı (onboarding akışı bunu tek pencerede yaptırır).

## Mimari / Akış

```
Tarayıcı (GitHub Pages)                              Supabase               Meta (FB Login for Business)
──────────────────────                              ────────               ────────────────────────────
1. Supabase ile giriş (email+parola)
2. "Instagram Bağla" → facebook.com/dialog/oauth ───────────────────────►  onboarding (Professional + Page)
   (client_id, scope, response_type=token,
    extras=IG_API_ONBOARDING, redirect_uri=web)
3. ◄─── redirect  web_sayfası#long_lived_token=...  (fragment, sunucuya gitmez)
4. app.js fragment'tan token'ı okur
5. POST /functions/v1/instagram-store  ───────────►  instagram-store (JWT ON)
   (Authorization: Bearer <supabase jwt>)             • JWT'den user_id
                                                       • GET /me/accounts → Page + instagram_business_account
                                                       • Page access token (süresiz) + ig id + username
                                                       • instagram_connections upsert (service role)
6. ◄─── {status:"ok", username}  → yeşil "bağlandı" + hesabı listele
```

## Dosya yapısı
```
index.html / app.js / styles.css / config.js   → GitHub Pages web uygulaması
privacy-policy.html / data-deletion.html        → Meta için
dashboard/                                       → CLI'siz kurulum: tek-dosya kod + SQL + rehber
supabase/
  functions/instagram-store/index.ts            # JWT ON – /me/accounts + upsert
  migrations/20261225120000_instagram_connections.sql
  config.toml
```

## Veritabanı
`instagram_connections` + RLS: SELECT/DELETE kullanıcıya özel, INSERT/UPDATE yalnızca
`service_role`. `token_expires_at` NULL = süresiz (Sayfa tokenı).

---

## Kurulum
Tamamı tarayıcıdan: **[`dashboard/README.md`](./dashboard/README.md)**. Özet:

1. **Meta:** App'e **Facebook Login for Business** + **Instagram → API setup with
   Facebook login** ürünlerini ekle. **Valid OAuth Redirect URIs**'e web sayfanı yaz:
   `https://kemalgumussoy.github.io/instagram-connect/`. App ID'yi al.
2. **config.js:** `FB_APP_ID`'yi doldur (secret yok).
3. **Supabase SQL Editor:** tabloyu oluştur (`dashboard/01-schema.sql`).
4. **Supabase Edge Functions:** `instagram-store`'u deploy et (Verify JWT **ON**).
5. **Test:** web sayfasında giriş → **Instagram Bağla** → onboarding → bağlandı.

## İstenen izinler (scope)
`instagram_basic, instagram_content_publish, instagram_manage_comments,
instagram_manage_messages, pages_show_list, pages_read_engagement`

## Herkese açmak
Geliştirme modunda yalnızca **tester/rol** verdiğin hesaplar bağlanabilir. Herkese
açmak için Meta **App Review** ile bu izinlere **Advanced Access** al.

## Meta sayfaları
- Privacy Policy: `https://kemalgumussoy.github.io/instagram-connect/privacy-policy.html`
- Data Deletion: `https://kemalgumussoy.github.io/instagram-connect/data-deletion.html`
