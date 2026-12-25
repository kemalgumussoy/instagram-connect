# Dashboard ile kurulum (CLI yok)

Her şey tarayıcıdan, Supabase Dashboard üzerinden. Sıra önemli.

## 1. Tabloyu oluştur (SQL Editor)
Supabase Dashboard → **SQL Editor** → **New query** →
[`01-schema.sql`](./01-schema.sql) içeriğinin tamamını yapıştır → **Run**.
Sonuç: `instagram_connections` tablosu + RLS kuralları.

## 2. Edge Function secret'larını gir
Dashboard → **Project Settings → Edge Functions → Secrets** (veya Edge Functions →
Manage secrets) → şu anahtarları ekle:

| Key | Değer |
|-----|-------|
| `INSTAGRAM_APP_ID` | Meta Instagram App ID |
| `INSTAGRAM_APP_SECRET` | Meta Instagram App Secret |
| `INSTAGRAM_REDIRECT_URI` | `https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback` |
| `STATE_SECRET` | rastgele 32+ bayt hex (gizli) |
| `ALLOWED_REDIRECTS` | `https://kemalgumussoy.github.io/instagram-connect/` |
| `CRON_SECRET` | rastgele 32+ bayt hex (gizli) |

> `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` otomatik gelir — eklemeyin.

## 3. Üç fonksiyonu deploy et (Edge Functions editörü)
Dashboard → **Edge Functions → Deploy a new function** (veya "Via editor").
Her biri için fonksiyon adını birebir gir, ilgili dosyanın tamamını yapıştır, deploy et:

| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `instagram-authorize` | [`instagram-authorize.ts`](./instagram-authorize.ts) | **ON** (açık bırak) |
| `instagram-callback` | [`instagram-callback.ts`](./instagram-callback.ts) | **OFF** (kapat!) |
| `instagram-refresh-token` | [`instagram-refresh-token.ts`](./instagram-refresh-token.ts) | ON |

> **Önemli:** `instagram-callback` için "Verify JWT" / "Enforce JWT" ayarını
> **kapat**. Meta'nın tarayıcı yönlendirmesi Supabase JWT taşımaz; açık kalırsa
> callback 401 döner. Fonksiyon ayarlarından (⚙) kapatabilirsin.

## 4. (Opsiyonel) Token yenilemeyi zamanla
Dashboard → **Edge Functions → instagram-refresh-token → Schedules / Cron** →
`0 3 * * *` (günlük), header: `Authorization: Bearer <CRON_SECRET>`.

## 5. Meta paneli
**App → Instagram → Business login settings → Valid OAuth Redirect URIs:**
```
https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback
```
- Privacy Policy URL: `https://kemalgumussoy.github.io/instagram-connect/privacy-policy.html`
- Data Deletion URL: `https://kemalgumussoy.github.io/instagram-connect/data-deletion.html`

## Test
`https://kemalgumussoy.github.io/instagram-connect/` → hesap oluştur / giriş →
**Instagram Bağla** → Meta onayı → geri dönüşte "başarıyla bağlandı" + kullanıcı adı.
