# Kurulum — Unipile (CLI yok)

Instagram erişimi **Unipile'ın onaylı uygulaması** üzerinden; senin Meta App
Review yapmana gerek yok. Token Unipile'da kalır, biz sadece **account_id**
saklarız. API anahtarı **gizli** → yalnızca Edge Function'da.

## 1. Unipile hesabı
1. https://www.unipile.com → kaydol, panele gir.
2. **API anahtarını** (`X-API-KEY`) ve **DSN**'ini al. DSN, portlu bir adrestir:
   `https://apiXX.unipile.com:XXXXX` (Dashboard → Access/API bölümünde).

## 2. Supabase: tablo
- Tabloyu daha önce kurduysan [`02-unipile-alter.sql`](./02-unipile-alter.sql)'i çalıştır (access_token'ı nullable yapar).
- Hiç kurmadıysan [`01-schema.sql`](./01-schema.sql)'i çalıştır.
(SQL Editor → New query → yapıştır → Run.)

## 3. Supabase: Secrets
**Project Settings → Edge Functions → Secrets**:

| Key | Değer |
|-----|-------|
| `UNIPILE_DSN` | `https://apiXX.unipile.com:XXXXX` (senin DSN'in) |
| `UNIPILE_API_KEY` | Unipile API anahtarın (gizli) |
| `UNIPILE_WEBHOOK_SECRET` | rastgele uzun bir dize (gizli; webhook'u korur) |

> `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` otomatik gelir.

## 4. Supabase: fonksiyonları deploy et
**Edge Functions → Deploy a new function** (editör):

| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `unipile-connect` | [`unipile-connect.ts`](./unipile-connect.ts) | **ON** |
| `unipile-webhook` | [`unipile-webhook.ts`](./unipile-webhook.ts) | **OFF** ⚠️ |

> `unipile-webhook` için Verify JWT **kapalı** (Unipile sunucu-sunucu çağırır;
> `?secret=` ile korunur). Eski `instagram-*` fonksiyonları kaldıysa silebilirsin.

## 5. Test
`https://kemalgumussoy.github.io/instagram-connect/` → Ctrl+Shift+R → giriş →
**Instagram Bağla** → Unipile hosted-auth ekranında Instagram'ını bağla →
geri dönüşte yeşil "Instagram bağlandı: @kullanıcı".

Hata olursa:
- `Bağlantı başlatılamadı: unipile_link_failed` → DSN/API key yanlış.
- Bağlandı ama kullanıcı adı gelmedi → webhook secret'ı veya notify erişimi; birkaç saniye sonra sayfayı yenile.
