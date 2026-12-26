# Kurulum — Instagram API with Facebook Login (CLI yok)

Bu akış **Facebook Login for Business / Business Login for Instagram**'dır.
Token tarayıcıya **fragment (`#`)** olarak döner; bu yüzden tarayıcı token'ı
yakalar ve `instagram-store` fonksiyonuna gönderir. **Meta app secret kullanılmaz.**

> Her bağlanan kullanıcının Instagram'ı **Professional** olmalı ve bir **Facebook
> Sayfası**'na bağlı olmalı. Giriş akışı (IG_API_ONBOARDING) bu adımları tek
> pencerede kullanıcıya yaptırır.

## 1. Meta uygulaması
App Dashboard → **Add products**:
- **Facebook Login for Business**
- **Instagram → API setup with Facebook login**

Sonra **Facebook Login for Business → Settings → Client OAuth Settings →
Valid OAuth Redirect URIs** alanına **web sayfanı** ekle (callback değil!):
```
https://kemalgumussoy.github.io/instagram-connect/
```
**App settings → Basic**'teki **App ID**'yi not et (secret'a gerek yok).

## 2. config.js
Repo'daki `config.js` içinde **sadece** şunu doldur:
```js
FB_APP_ID: "<META_APP_ID>",
```
(`SUPABASE_URL` ve anon key zaten dolu.)

## 3. Supabase: tablo
Zaten kurduysan atla. Kurmadıysan [`01-schema.sql`](./01-schema.sql)'i SQL Editor'de çalıştır.

## 4. Supabase: fonksiyonu deploy et
**Edge Functions → Deploy a new function** (editör):

| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `instagram-store` | [`instagram-store.ts`](./instagram-store.ts) | **ON** |

> Secret gerekmez (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
> otomatik gelir). İstersen `META_GRAPH_VERSION` (ör. `v23.0`) ekleyebilirsin.
>
> Eski `instagram-authorize` / `instagram-callback` fonksiyonlarını kurduysan
> **silebilirsin**; bu akışta kullanılmıyorlar.

## 5. Test
`https://kemalgumussoy.github.io/instagram-connect/` → Ctrl+Shift+R → giriş →
**Instagram Bağla** → Facebook/Instagram onboarding (Professional + Sayfa bağlama)
→ geri dönüşte yeşil "Instagram bağlandı: @kullanıcı".

Hata olursa toast'ta görürsün:
- `no_instagram_business_account` → Instagram bir Facebook Sayfasına bağlı değil / Professional değil.
- `me_accounts_failed` → token/izin sorunu (scope eksik olabilir).
- `Önce giriş yapın...` → dönüşte Supabase oturumu yoktu; giriş yapıp tekrar bağla.
