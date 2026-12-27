# Telefon doğrulama — Twilio Verify

Giriş yaptıktan sonra, telefonu doğrulanmamış kullanıcıdan numara istenir ve
**Twilio Verify** ile SMS kodu gönderilir. Doğrulanana kadar uygulama (Instagram/
YouTube bağlama) açılmaz. Twilio bilgileri yalnızca Edge Function'da.

## 1. Twilio kurulumu
1. https://www.twilio.com/console → **Account SID** ve **Auth Token**'ı al.
2. **Verify → Services → Create Verify Service** → bir servis oluştur →
   **Verify Service SID** (`VAxxxxxxxx...`) al. SMS kanalını açık bırak.
   (Deneme/trial hesabında yalnızca doğrulanmış numaralara SMS gider.)

## 2. Supabase SQL
Profil tablosu için [`04-profiles.sql`](./04-profiles.sql)'i çalıştır (SQL Editor → Run).

## 3. Supabase Secrets
| Key | Değer |
|-----|-------|
| `TWILIO_ACCOUNT_SID` | Twilio Account SID (`ACxxxx...`) |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token (gizli) |
| `TWILIO_VERIFY_SERVICE_SID` | Verify Service SID (`VAxxxx...`) |

## 4. Fonksiyonları deploy et
| Ad | Dosya | Verify JWT |
|----|------|------------|
| `phone-start` | [`phone-start.ts`](./phone-start.ts) | **ON** |
| `phone-verify` | [`phone-verify.ts`](./phone-verify.ts) | **ON** |

## 5. Test
Siteye gir → e-posta ile giriş → **telefon doğrulama ekranı** açılır →
numarayı `+90...` biçiminde gir → **SMS kodu gönder** → gelen kodu gir →
**Doğrula**. Doğrulanınca Instagram/YouTube paneli açılır.

Hata olursa:
- `invalid_phone` → numara `+` ve ülke koduyla (E.164) değil.
- `send_failed` → Twilio SID/Token/Service SID yanlış, ya da trial hesapta numara doğrulanmamış.
- `not_approved` → kod yanlış/süresi doldu.
