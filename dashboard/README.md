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
- Daha önce kurduysan tablo zaten uygun (access_token nullable). Kurmadıysan [`01-schema.sql`](./01-schema.sql)'i çalıştır.
- Eğer `access_token` hâlâ NOT NULL ise şunu çalıştır:
  ```sql
  alter table public.instagram_connections alter column access_token drop not null;
  ```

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

> `redirect_uri` kod tarafından otomatik `.../functions/v1/social-callback`
> ayarlanır; SocialAPI panelinde ayrıca girmene gerek yok.

## 6. Test
`https://kemalgumussoy.github.io/instagram-connect/` → Ctrl+Shift+R → giriş →
**Instagram Bağla** → Instagram "İzin ver" ekranı → geri dönüşte
"Instagram bağlandı".

Hata olursa sitede **"Bağlantı hatası: <sebep>"** yazar; o sebebi paylaş.
Sık görülenler:
- `access_denied` → izin ekranında reddedildi.
- `...insufficient_scope` → bazı izinler işaretlenmedi; tekrar bağlanıp hepsini onayla.
- Hesap Professional değilse izin ekranı hesabı kabul etmez.
