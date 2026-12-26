# instagram-connect

Web üzerinden **Instagram + YouTube** bağlama ve **yorum gönderme**. Arayüz
**GitHub Pages**'te statik; gizli işlemler **Supabase Edge Functions**'ta.

- **Instagram:** **SocialAPI.ai** üzerinden (Meta onaylı; App Review gerekmez). Bkz. [`dashboard/README.md`](./dashboard/README.md).
- **YouTube:** **kendi Google OAuth'un** ile doğrudan (YouTube Data API, ücretsiz kota). Bkz. [`dashboard/README-youtube.md`](./dashboard/README-youtube.md).

> **Yorum sınırları:** YouTube'da kendi günlük kotan/anti-spam kuralları
> geçerli; Instagram'da yalnızca **kendi** gönderilerinde yorum/yanıt.
> Başkalarının gönderisine toplu yorum atmak resmi API'lerde mümkün değildir.

> **Neden SocialAPI.ai?** Instagram'ın iş API'leri (yorum/DM/yayın), bir
> uygulamanın kendi dışındaki kullanıcıları bağlaması için **Meta App Review**
> ister. SocialAPI bu onaya **kendi uygulamasıyla** sahiptir; kullanıcılar
> **resmi Instagram OAuth** ile ("İzin ver", şifre yok) bağlanır — senin App
> Review yapmana gerek kalmaz. Token SocialAPI'de kalır; biz sadece `account_id`
> saklarız. `SOCIALAPI_KEY` yalnızca Edge Function ortamındadır.
>
> **Ölçek/ücret notu:** Ücretsiz katman küçüktür (ör. 2 profil, 50 etkileşim/ay).
> Çok kullanıcı/çok etkileşim için SocialAPI'nin ücretli planına geçilir. Tümüyle
> ücretsiz + sınırsız istiyorsan alternatif, kendi Meta uygulamanla bir kerelik
> App Review'dir (ManyChat modeli).

## Gereksinim
Bağlanacak Instagram hesabı **Professional (Business veya Creator)** olmalı.
Varsayılan Instagram Login akışında **Facebook Sayfası gerekmez**. Kişisel hesap
bağlanamaz.

## Mimari / Akış
```
Tarayıcı (GitHub Pages)              Supabase Edge Functions           SocialAPI.ai
──────────────────────              ───────────────────────           ────────────
1. Supabase ile giriş
2. "Instagram Bağla" ──────────►    social-connect (JWT ON)
                                     • POST /v1/accounts/connect
                                       (Bearer KEY, platform=instagram,
                                        state=imzalı(user_id,web))  ───►  { auth_url }
3. location.href = auth_url ────────────────────────────────────────►  Instagram "İzin ver"
4. ◄── redirect ?account_id&state ──►  social-callback (JWT OFF, GET)
                                        • state doğrula → user_id
                                        • account_id'yi sakla (service role)
5. ◄── 302 → web ?status=success  → "Instagram bağlandı"
```
Sonraki adımlar (yorum oku/yanıtla, yorum→DM özel yanıt, DM gönder) SocialAPI
API'si ile `account_id` üzerinden yapılır.

## Dosya yapısı
```
index.html / app.js / styles.css / config.js   → GitHub Pages web uygulaması
privacy-policy.html / data-deletion.html        → bilgilendirme
dashboard/                                       → CLI'siz kurulum: tek-dosya kod + SQL + rehber
supabase/
  functions/social-connect/index.ts             # JWT ON  – bağlantı başlatır (auth_url)
  functions/social-callback/index.ts            # JWT OFF – redirect'i karşılar, account_id'yi kaydeder
  migrations/20261225120000_instagram_connections.sql
  config.toml
```

## Kurulum (tarayıcıdan)
Ayrıntı: **[`dashboard/README.md`](./dashboard/README.md)**. Özet:
1. **Instagram'ı Professional yap** (kemalgumussoy1).
2. **SocialAPI.ai:** kaydol → **API key** oluştur.
3. **Supabase SQL:** tabloyu kur (yeni: `01-schema.sql`; `access_token` NOT NULL ise nullable yap).
4. **Supabase Secrets:** `SOCIALAPI_KEY`, `STATE_SECRET`.
5. **Deploy:** `social-connect` (JWT ON), `social-callback` (JWT OFF).
6. **Test:** giriş → **Instagram Bağla** → "İzin ver" → bağlandı.

## Veritabanı
`instagram_connections` + RLS: SELECT/DELETE kullanıcıya özel; INSERT/UPDATE yalnızca
`service_role`. `instagram_user_id` = SocialAPI `account_id`; `access_token` boş
(token SocialAPI'de).
