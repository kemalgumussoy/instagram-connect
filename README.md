# instagram-connect

Web üzerinden Instagram bağlama — **Unipile** (3. parti, Meta onaylı sağlayıcı)
üzerinden. Arayüz **GitHub Pages**'te statik; gizli işlemler **Supabase Edge
Functions**'ta.

> **Neden Unipile?** Instagram'ın iş API'leri (yorum/DM/yayın), bir uygulamanın
> kendi dışındaki kullanıcıları bağlaması için **Meta App Review** ister. Unipile
> bu onaya **kendi uygulamasıyla** sahiptir; kullanıcılar Unipile'ın **Hosted
> Auth**'u üzerinden bağlanır, böylece **senin App Review yapmana gerek kalmaz**.
> Token Unipile'da kalır; biz sadece `account_id` saklarız. `UNIPILE_API_KEY`
> yalnızca Edge Function ortamındadır, istemciye gitmez.

## Mimari / Akış (Unipile API **v2**)
```
Tarayıcı (GitHub Pages)                 Supabase Edge Functions              Unipile
──────────────────────                  ───────────────────────              ───────
1. Supabase ile giriş
2. "Instagram Bağla" ──────────────►    unipile-connect (JWT ON)
                                         • POST api.unipile.com/v2/auth/link
                                           (X-API-KEY, providers=instagram,
                                            state=imzalı(user_id,web))  ─────►  { link }
3. location.href = link ───────────────────────────────────────────────────►  Hosted Auth (Instagram bağla)
4. ◄── redirect ?account_id&state ──►   unipile-callback (JWT OFF, GET)
                                         • state doğrula → user_id
                                         • GET /v2/accounts/{id} → username
                                         • upsert (service role)
5. ◄── 302 → web ?status=success  → "Instagram bağlandı: @kullanıcı"
```
Kullanıcı eşleştirme imzalı `state` ile yapılır (v2'de notify_url yerine callback
redirect). Sonraki adımlar (yorum/DM/yayın) Unipile API'si ile `account_id`
üzerinden yapılır.

## Dosya yapısı
```
index.html / app.js / styles.css / config.js   → GitHub Pages web uygulaması
privacy-policy.html / data-deletion.html        → bilgilendirme
dashboard/                                       → CLI'siz kurulum: tek-dosya kod + SQL + rehber
supabase/
  functions/unipile-connect/index.ts            # JWT ON  – v2 hosted auth link üretir
  functions/unipile-callback/index.ts           # JWT OFF – redirect'i karşılar, account_id'yi kaydeder
  migrations/20261225120000_instagram_connections.sql
  config.toml
```

## Kurulum (tarayıcıdan)
Ayrıntı: **[`dashboard/README.md`](./dashboard/README.md)**. Özet:
1. **Unipile (v2):** kaydol → **API key** oluştur.
2. **Supabase SQL:** tabloyu kur (yeni: `01-schema.sql`; eski tablo varsa `02-unipile-alter.sql`).
3. **Supabase Secrets:** `UNIPILE_API_KEY`, `UNIPILE_STATE_SECRET`.
4. **Deploy:** `unipile-connect` (JWT ON), `unipile-callback` (JWT OFF).
5. **Test:** giriş → **Instagram Bağla** → Unipile hosted auth → bağlandı.

## Veritabanı
`instagram_connections` + RLS: SELECT/DELETE kullanıcıya özel; INSERT/UPDATE yalnızca
`service_role`. `instagram_user_id` = Unipile `account_id`; `access_token` boş (token Unipile'da).
