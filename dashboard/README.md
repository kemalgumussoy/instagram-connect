# Kurulum — Unipile API v2 (CLI yok)

Instagram erişimi **Unipile'ın onaylı uygulaması** üzerinden; senin Meta App
Review yapmana gerek yok. Token Unipile'da kalır, biz sadece **account_id**
saklarız. API anahtarı **gizli** → yalnızca Edge Function'da.

> Not: Base URL **`https://api.unipile.com/v2`** (v2). v1 kullanıyorsan
> panelden v2'ye geç (Dashboard → Transfer to V2).

## 1. Unipile hesabı
1. https://www.unipile.com → kaydol, panele gir (v2).
2. **API anahtarını** (`X-API-KEY`) oluştur (Dashboard → API Keys).
3. Instagram sağlayıcısını etkinleştir; Hosted Auth'ta görünür.

## 2. Supabase: tablo
- Tabloyu daha önce kurduysan [`02-unipile-alter.sql`](./02-unipile-alter.sql)'i çalıştır.
- Hiç kurmadıysan [`01-schema.sql`](./01-schema.sql)'i çalıştır.
(SQL Editor → New query → yapıştır → Run.)

## 3. Supabase: Secrets
**Project Settings → Edge Functions → Secrets**:

| Key | Değer |
|-----|-------|
| `UNIPILE_API_KEY` | Unipile API anahtarın (gizli) |
| `UNIPILE_STATE_SECRET` | rastgele uzun bir dize (gizli; callback state'ini imzalar) |

> `UNIPILE_API_URL` opsiyoneldir (varsayılan `https://api.unipile.com/v2`).
> `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` otomatik gelir.

## 4. Supabase: fonksiyonları deploy et
**Edge Functions → Deploy a new function** (editör):

| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `unipile-connect` | [`unipile-connect.ts`](./unipile-connect.ts) | **ON** |
| `unipile-callback` | [`unipile-callback.ts`](./unipile-callback.ts) | **OFF** ⚠️ |

> `unipile-callback`'in `redirect_uri`'si `unipile-connect` tarafından otomatik
> `.../functions/v1/unipile-callback` olarak ayarlanır — Unipile panelinde ayrı
> bir şey girmene gerek yok.

## 5. Test
`https://kemalgumussoy.github.io/instagram-connect/` → Ctrl+Shift+R → giriş →
**Instagram Bağla** → Unipile ekranında Instagram'ını bağla → geri dönüşte
yeşil "Instagram bağlandı: @kullanıcı".

Hata olursa:
- `Bağlantı başlatılamadı: unipile_link_failed` → API key yanlış veya Instagram sağlayıcısı kapalı.
- Dönüşte `?status=error` → state doğrulanamadı (STATE_SECRET iki fonksiyonda da aynı mı?) ya da hesap çekilemedi.
