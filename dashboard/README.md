# Kurulum — SocialAPI.ai (CLI yok)

Instagram erişimi **SocialAPI.ai'nin Meta-onaylı uygulaması** üzerinden; senin
Meta App Review yapmana gerek yok. Giriş **resmi Instagram OAuth** ile (şifre
istemez, "İzin ver" der) — Unipile'daki checkpoint sorunu olmaz. Token
SocialAPI'de kalır, biz sadece **account_id** saklarız. API anahtarı **gizli**.

> **Tek şart:** Bağlanacak Instagram hesabı **Professional (Business veya
> Creator)** olmalı. Facebook Sayfası **gerekmez** (varsayılan Instagram Login).
> Kişisel hesap bağlanamaz.

## 1. Instagram'ı Professional yap (kemalgumussoy1)
Instagram app → Ayarlar → Hesap türü ve araçlar → **Profesyonel hesaba geç** →
Business veya Creator seç. (Facebook sayfası isterse "Atla"/"Şimdi değil".)

## 2. SocialAPI.ai hesabı
1. https://social-api.ai → kaydol, panele gir.
2. **API Key** oluştur (Bearer token). Dashboard'da gizli tut.

## 3. Supabase: tablo
- Hiç kurmadıysan [`01-schema.sql`](./01-schema.sql)'i çalıştır.
- Daha önce kurduysan, çok platformlu (Instagram + YouTube) için [`02-add-platform.sql`](./02-add-platform.sql)'i çalıştır (platform sütunu + unique(user_id, platform)).
- `access_token` hâlâ NOT NULL ise: `alter table public.instagram_connections alter column access_token drop not null;`

## 4. Supabase: Secrets
**Project Settings → Edge Functions → Secrets**:

| Key | Değer |
|-----|-------|
| `SOCIALAPI_KEY` | SocialAPI.ai API anahtarın (gizli) |
| `STATE_SECRET` | rastgele uzun bir dize (gizli; callback state'ini imzalar) |

> `SOCIALAPI_URL` opsiyoneldir (varsayılan `https://api.social-api.ai/v1`).
> `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` otomatik gelir.

## 5. Supabase: fonksiyonları deploy et
| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `social-connect` | [`social-connect.ts`](./social-connect.ts) | **ON** |
| `social-callback` | [`social-callback.ts`](./social-callback.ts) | **OFF** ⚠️ |
| `social-comment` | [`social-comment.ts`](./social-comment.ts) | **ON** |

> `redirect_uri` kod tarafından otomatik `.../functions/v1/social-callback`
> ayarlanır; SocialAPI panelinde ayrıca girmene gerek yok.
>
> Ücretsiz planda "brand" kotası sınırlı. Kod, yeni brand oluşturmak yerine
> mevcut ilk brand'e bağlar (brands_limit hatasını önler). Belirli bir brand'e
> bağlamak istersen `SOCIALAPI_BRAND_ID` secret'ı ekle.

> **YouTube ayrı kurulur:** YouTube SocialAPI değil, **kendi Google OAuth'un**
> ile bağlanır. Bkz. [`README-youtube.md`](./README-youtube.md) (Google Cloud
> OAuth client + `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` + 3 youtube-*
> fonksiyonu + `03-add-refresh-token.sql`).

## 6. Test
`https://kemalgumussoy.github.io/instagram-connect/` → Ctrl+Shift+R → giriş →
**Instagram Bağla** → "İzin ver" → dönüşte "Hesap bağlandı".

**Yorum gönderme:** bağlı bir hesap olunca "Yorum Gönder" paneli açılır.
Gönderi/Video ID + metin gir (yanıt için yorum ID ekle) → Gönder.

**Önemli sınırlar:**
- **YouTube:** kanal başına **günde 5** yorum/yanıt (YouTube anti-spam). Her yorum 1 "interaction" kredisi (ücretsiz plan 50/ay).
- **Instagram:** yalnızca **kendi** gönderilerinde yorum/yanıt. Başkalarının gönderisine yorum **resmi API'de yok**.

Hata olursa panelde sebep yazar:
- `access_denied` → izin reddedildi.
- `...insufficient_scope` → bazı izinler işaretlenmedi; tekrar bağla, hepsini onayla.
- `validation.youtube_daily_reply_limit` → YouTube günlük 5 limiti doldu.
