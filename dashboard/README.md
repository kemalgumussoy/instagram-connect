# Dashboard ile kurulum — Unified Login (CLI yok)

Her şey tarayıcıdan. Senin Meta uygulaman **Unified Login** kullanıyor:
Meta App ID + Secret + bir **config_id**, token **süresiz** (System-User Access
Token), bu yüzden token yenileme yok.

Senin değerlerin:
- **Meta App ID:** `1505035255099860`
- **Supabase proje ref:** `baravttvrhjqynznffxk`
- **Callback (redirect):** `https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback`

---

## 1. Meta: konfigürasyon + redirect
**App → Instagram → API setup with Unified login** sayfasında:
1. **Create new configuration** → Instagram hesabını business asset olarak seç,
   izinleri onayla: `instagram_basic`, `instagram_manage_messages`,
   `instagram_manage_comments`, `instagram_content_publish`. Oluşunca bir
   **Configuration ID (config_id)** verir → bunu not et.
2. **Redirect URL → Register a new redirect URL** alanına şunu yaz → **Save**:
   ```
   https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback
   ```
3. **App settings → Basic** → **App Secret**'ı (Show) al. Meta App ID zaten `1505035255099860`.
4. **2. Generate access tokens** bölümünde Instagram hesabını ekle; **App roles →
   Roles** sekmesinde kendi hesabını **Instagram Tester** olarak ekle (geliştirme
   modunda test için gerekli).

## 2. Supabase: tabloyu oluştur (SQL Editor)
Supabase → **SQL Editor → New query** → [`01-schema.sql`](./01-schema.sql)
içeriğini yapıştır → **Run**.

## 3. Supabase: Edge Function secret'ları
**Project Settings → Edge Functions → Secrets**:

| Key | Değer |
|-----|-------|
| `META_APP_ID` | `1505035255099860` |
| `META_APP_SECRET` | *(App settings → Basic → App Secret)* |
| `META_CONFIG_ID` | *(1. adımda oluşan config_id)* |
| `INSTAGRAM_REDIRECT_URI` | `https://baravttvrhjqynznffxk.supabase.co/functions/v1/instagram-callback` |
| `STATE_SECRET` | rastgele 32+ bayt hex (gizli) |
| `ALLOWED_REDIRECTS` | `https://kemalgumussoy.github.io/instagram-connect/` |
| `CRON_SECRET` | rastgele 32+ bayt hex (gizli, opsiyonel) |

> İsteğe bağlı: `META_GRAPH_VERSION` (ör. `v23.0`). Boş bırakırsan en güncel sürüm kullanılır.
> `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` otomatik gelir — ekleme.

## 4. Supabase: fonksiyonları deploy et
Supabase → **Edge Functions → Deploy a new function** (editör). Adı birebir gir,
dosyanın tamamını yapıştır:

| Fonksiyon adı | Kod | Verify JWT |
|---------------|-----|------------|
| `instagram-authorize` | [`instagram-authorize.ts`](./instagram-authorize.ts) | **ON** |
| `instagram-callback` | [`instagram-callback.ts`](./instagram-callback.ts) | **OFF** ⚠️ |
| `instagram-refresh-token` | [`instagram-refresh-token.ts`](./instagram-refresh-token.ts) | ON (opsiyonel) |

> ⚠️ `instagram-callback` için **Verify JWT'yi KAPAT**. Meta yönlendirmesi JWT taşımaz.
> `instagram-refresh-token` Unified'da **gerekli değil** (token süresiz); yalnızca
> token geçerliliğini kontrol eden opsiyonel bir sağlık kontrolü. İstersen deploy etme.

## 5. Test
`https://kemalgumussoy.github.io/instagram-connect/` → hesap oluştur / giriş →
**Instagram Bağla** → Meta ile Instagram girişi → geri dönüşte "başarıyla bağlandı".

Hata olursa adres çubuğunda `?status=error&reason=...` görürsün:
- `no_instagram_account` → config'de Instagram hesabı asset olarak seçili değil / tester eklenmemiş.
- `token_exchange_failed` → redirect URI eşleşmiyor veya App Secret yanlış.
- `invalid_state_*` → STATE_SECRET authorize ve callback'te aynı değil.
