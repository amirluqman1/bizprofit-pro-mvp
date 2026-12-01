# APK Android (TWA)

Dua APK membuka laman web BizProfit dalam Chrome sebagai app (Trusted Web Activity, dibina dengan `@bubblewrap/core`, pembina TWA rasmi Google):

| Fail config | Pakej | Ikon | Buka |
|---|---|---|---|
| `bizprofit.json` | `com.bizprofitpro.app` | BizProfit | `/app/` (back office owner/admin) |
| `pos.json` | `com.bizprofitpro.pos` | BizProfit POS | `/pos/` (tablet kaunter) |

Keputusan pengguna 1 Dis 2026: domain sendiri, dua APK, pasang terus APK dulu (Play Store kemudian).

## Kenapa TWA (bukan Capacitor / WebView)
- Printer Bluetooth guna **Web Bluetooth**, yang hanya ada dalam Chrome. WebView tiada Web Bluetooth.
- Service worker, offline POS (IndexedDB) dan log masuk sama dengan dalam Chrome.
- Kemas kini app = push ke `main`. APK **tak perlu dibina semula** kecuali tukar nama, ikon, warna, domain atau perlu versi Android baru.

## Bina
Keperluan di LUAR repo: Android SDK (`platforms;android-36`, `build-tools;35.0.0`), JDK 17+, `npm i @bubblewrap/core` dalam folder lain,
kunci `.jks` + fail kata laluan. Di sandbox Claude perlukan host `dl.google.com` (dibenarkan dalam persekitaran "AdminFlow & BizProfit", 1 Dis).

```bash
export ANDROID_HOME=/var/tmp/android/sdk BUBBLEWRAP=/var/tmp/twa/node_modules/@bubblewrap/core \
  KEYSTORE=/var/tmp/twa/keys/bizprofit-release.jks KEY_ALIAS=bizprofit KEY_PASS_FILE=/var/tmp/twa/keys/pass.txt
node android/build.js android/bizprofit.json /var/tmp/twa/out
node android/build.js android/pos.json /var/tmp/twa/out
```
Hasil: `<keluar>/<pakej>-<versi>.apk` (bertandatangan, `apksigner verify`) dan `<keluar>/assetlinks.json`.

## Kunci tandatangan (PENTING)
- Satu kunci untuk kedua-dua APK, alias `bizprofit`. Cap jari SHA-256 (bukan rahsia):
  `B4:1D:C9:0C:DD:9D:AB:C6:95:4C:C9:20:F8:BA:4C:F9:36:CB:84:F3:39:D0:03:38:A1:A9:C0:FD:EC:4C:84:04`
- Fail `.jks` + kata laluan dipegang pengguna (dihantar dalam sesi 1 Dis). **Jangan commit** (`.gitignore`).
- Setiap kemas kini APK mesti guna kunci yang SAMA. Kunci hilang = APK baru tak boleh dipasang atas yang lama (nyahpasang dulu); untuk Play Store, guna Play App Signing.
- Setiap bina semula: naikkan `versionCode` (+1) dan `versionName` dalam config.

## Domain sendiri (belum, menunggu pengguna beli)
Selagi APK menunjuk `amirluqman1.github.io`, domain tak boleh disahkan (fail pengesahan mesti di akar domain), jadi APK papar **bar URL kecil**. Bila domain dibeli:
1. GitHub repo → Settings → Pages → Custom domain (cth. `app.namadomain.my`), DNS: `CNAME app → amirluqman1.github.io` (subdomain) atau rekod A GitHub Pages (domain akar); tick "Enforce HTTPS".
2. Repo: tambah `.nojekyll` (GitHub Pages abaikan folder bermula titik tanpa fail ini) dan `.well-known/assetlinks.json` (salin dari hasil bina).
3. `bizprofit.json` + `pos.json`: `host` = domain baru, `basePath` = `""`, naikkan versi; bina semula; pasang atas APK lama.
4. Supabase → Authentication → URL Configuration: Site URL + Redirect URLs = domain baru (daftar, set semula kata laluan, pautan jemputan guna `location.origin`).
5. **Sebelum tukar**: tablet POS mesti tiada "belum dihantar" (storan pelayar ikut domain; jualan offline dalam domain lama tak berpindah). Semua pengguna log masuk semula sekali.
6. Semak: `https://<domain>/.well-known/assetlinks.json` dan app dibuka tanpa bar URL.

## Ujian di peranti
Pasang APK (benarkan "Install unknown apps"; Play Protect mungkin beri amaran pembangun tak dikenali → Install anyway). Semak: log masuk, POS bayar,
**sambung printer Bluetooth dan cetak**, offline (tutup wifi, jual, hidupkan semula), butang Back.
