# YouTube — kendi Google OAuth'unla (SocialAPI'siz)

YouTube'u SocialAPI yerine **kendi Google Cloud uygulamanla** bağlarız.
YouTube Data API **ücretsiz** (günlük ~10.000 birim kota). Token'ları biz
saklarız; `client_secret` yalnızca Edge Function'da.

## 1. Google Cloud kurulumu
1. https://console.cloud.google.com → yeni proje oluştur.
2. **APIs & Services → Library → "YouTube Data API v3"** → **Enable**.
3. **APIs & Services → OAuth consent screen**:
   - User type: **External** → oluştur.
   - Uygulama adı, destek e-postası vb. doldur.
   - **Scopes**: `.../auth/youtube.force-ssl` ve `.../auth/youtube.readonly` ekle.
   - **Test users**: kendi Google (YouTube) hesabını ekle.
   - Yayımlamadan (Testing modunda) **100 test kullanıcısına** kadar ücretsiz, doğrulama (verification) gerekmez. Herkese açmak istersen Google doğrulaması gerekir.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized redirect URIs** → tam olarak şunu ekle:
     ```
     https://baravttvrhjqynznffxk.supabase.co/functions/v1/youtube-callback
     ```
   - Oluştur → **Client ID** ve **Client secret**'i al.

## 2. Supabase SQL
Refresh token sütunu için [`03-add-refresh-token.sql`](./03-add-refresh-token.sql):
```sql
alter table public.instagram_connections add column if not exists refresh_token text;
```
(Daha önce platform sütununu eklemediysen önce [`02-add-platform.sql`](./02-add-platform.sql).)

## 3. Supabase Secrets
| Key | Değer |
|-----|-------|
| `GOOGLE_CLIENT_ID` | Google OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Client secret (gizli) |
| `STATE_SECRET` | (zaten var) |

## 4. Fonksiyonları deploy et
| Ad | Dosya | Verify JWT |
|----|------|------------|
| `youtube-connect` | [`youtube-connect.ts`](./youtube-connect.ts) | **ON** |
| `youtube-callback` | [`youtube-callback.ts`](./youtube-callback.ts) | **OFF** ⚠️ |
| `youtube-comment` | [`youtube-comment.ts`](./youtube-comment.ts) | **ON** |

## 5. Test
Siteye gir → **YouTube Bağla** → Google "İzin ver" (test kullanıcısı olarak) →
dönüşte "Hesap bağlandı". Sonra **Yorum Gönder** → platform YouTube, Video ID +
metin → Gönder. (Yanıt için yorum ID ekle.)

Hata olursa panelde sebep yazar (örn. `redirect_uri_mismatch` → redirect URI'yi
birebir ekle; `access_denied` → test kullanıcısı değilsin; `needs_reconnect` →
refresh token yok, tekrar bağlan).
