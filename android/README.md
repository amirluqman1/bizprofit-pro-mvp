# APK Android (OutletCFO)

Dua APK, dua cara bina (keputusan 2 Dis 2026, selepas ujian di tablet sebenar):

| App | Pakej | Cara | Sebab | Buka |
|---|---|---|---|---|
| **OutletCFO** (back office) | `com.outletcfo.app` | **TWA** (`android/build.js` + `bizprofit.json`, Bubblewrap) | Guna enjin Chrome: muat turun PDF (slip gaji, P&L), kongsi, log masuk sama seperti Chrome | `/app/` |
| **OutletCFO POS** (kaunter) | `com.outletcfo.pos` | **Natif Capacitor** (`android/native/`) | Printer Bluetooth: Chrome Android tak boleh sambung semula printer tanpa sentuhan pengguna (`getDevices()` dimatikan). App natif memegang sambungan BLE sendiri | `/pos/` |

Kedua-duanya memuat web dari `https://outletcfo.app/...`: **kemas kini app web = push ke `main`, APK tak perlu dibina semula.** APK hanya dibina semula bila bahagian
natif berubah (plugin Bluetooth, kebenaran Android, ikon, nama, domain).
`android/pos.json` (config TWA lama untuk POS) tak lagi dipakai; POS dibina melalui `android/native/targets/pos.json`.

## Kunci tandatangan (PENTING)
- **Satu kunci untuk kedua-dua APK** (dijana 2 Dis 2026, sah hingga 2054), alias `outletcfo`, jenis PKCS12 (kata laluan simpanan = kata laluan kunci). Cap jari SHA-256 (bukan rahsia):
  `75:E9:77:3D:23:A8:0D:31:D3:F0:E8:6F:32:C7:85:DE:BB:72:1A:FA:C2:6F:66:07:3E:6D:46:C2:32:0E:29:D2`
- Kunci lama (alias `bizprofit`, `B4:1D:C9:...`) TIDAK lagi dipakai: ID pakej `com.outletcfo.*` baru, jadi tiada app lama yang perlu dikemas kini.
- Fail `.jks` + kata laluan dipegang pengguna (dihantar dalam sesi 2 Dis). **Jangan commit** (`.gitignore`: `*.jks`, `*.keystore`), jangan tampal dalam chat. Salinan sandbox `/var/tmp/outletcfo-keys/` hilang bila container ditutup.
- Setiap kemas kini APK mesti guna kunci yang SAMA (pasang atas yang lama, data kekal). Kunci hilang = pengguna kena nyahpasang dulu. Untuk Play Store, guna Play App Signing.
- Setiap bina semula: naikkan `versionCode` (+1) dan `versionName` dalam config.
- `.well-known/assetlinks.json` (cap jari di atas) hanya perlu untuk TWA (`com.outletcfo.app`); entri POS tak mengapa dikekalkan.

## Bina: POS natif (Capacitor)
Keperluan di luar repo: Android SDK (`platforms;android-36`, `build-tools;36.0.0`, `platform-tools`), **JDK 21**, Node, kunci `.jks`. Sandbox Claude perlukan host `dl.google.com`;
Gradle dimuat turun melalui `services.gradle.org` -> GitHub Releases, pakej dari `repo.maven.apache.org` (kadang-kadang **429 Too Many Requests**: jalankan semula, Gradle menyambung dari simpanan).
```bash
cd android/native && npm ci
export ANDROID_HOME=/var/tmp/android/sdk KEYSTORE=/laluan/outletcfo-release.jks KEY_ALIAS=outletcfo KS_PASS='kata-laluan'
node build.mjs pos /var/tmp/outletcfo-out      # -> com.outletcfo.pos-<versi>.apk (bertandatangan, apksigner verify)
```
`build.mjs` menjana projek Android baru dalam `android/native/build/pos/` (diabaikan git) dengan Capacitor 8 + `@capacitor-community/bluetooth-le`, memuat `server.url` `https://outletcfo.app/pos/`,
halaman ganti `error.html` bila tiada internet kali pertama, kebenaran Bluetooth Android 12+ tanpa lokasi (`neverForLocation`), ikon + skrin pembuka (`make-assets.py`, dari `app/icons/`).
Hanya skrip + config + `package-lock.json` dalam repo; projek janaan, `node_modules` dan kunci TIDAK.

**Bahagian web**: `pos/js/printer-native.js` meniru bentuk Web Bluetooth di atas plugin natif (dipanggil melalui jambatan Capacitor yang disuntik, tanpa `@capacitor/core` dibundel), jadi logik `printer.js`
(sambung semula, had masa, cetak sambung dari bait terakhir) dikongsi dengan Chrome. Aktif hanya bila `window.Capacitor.isNativePlatform()`. Ujian: `tests/pos-native-printer.test.js`.
Printer yang diingat disimpan sebagai alamat MAC dalam `localStorage['bp.pos.printer']`; `getDevices()` natif pulangkan printer itu terus supaya sambung semula berlaku tanpa sentuhan.

## Terbitkan APK (halaman muat turun)
`https://outletcfo.app/download/` (folder `download/` dalam repo, dihidangkan GitHub Pages): butang muat turun untuk kedua-dua APK, arahan pasang EN/BM, versi + SHA-256. APK di situ AWAM (sesiapa dengan pautan boleh muat turun;
bertandatangan, tiada rahsia, app tetap perlu log masuk). Selepas membina APK baru:
```bash
node android/publish-download.mjs <pos.apk> <backoffice.apk> <versionName>   # salin sebagai outletcfo-pos.apk + outletcfo-backoffice.apk, tulis download/apk.json (SHA-256, saiz)
git add download && git commit -m "Android: publish APK <versi>" && git push   # ke main
```
Setiap penerbitan menambah ~4.6 MB pada sejarah git (APK binari). Kalau repo jadi terlalu besar, pindah ke GitHub Releases atau Play Store (Play App Signing).

## Bina: back office (TWA)
Keperluan: SDK, JDK, `npm i @bubblewrap/core` dalam folder lain (cth. `/var/tmp/twa`), kunci `.jks` + fail kata laluan.
```bash
export ANDROID_HOME=/var/tmp/android/sdk BUBBLEWRAP=/var/tmp/twa/node_modules/@bubblewrap/core \
  KEYSTORE=/laluan/outletcfo-release.jks KEY_ALIAS=outletcfo KEY_PASS_FILE=/laluan/pass.txt
node android/build.js android/bizprofit.json /var/tmp/twa/out
```
Kalau sandbox tak boleh capai `outletcfo.app` (DNS disekat), hidangkan repo secara tempatan dan tambah `ASSET_BASE=http://localhost:8765` (`python3 -m http.server 8765` dari root repo):
manifest + ikon diambil dari situ, dan `build.js` menggantikan alamat tempatan dengan domain sebenar dalam projek yang dijana (dan gagal kalau ada yang tertinggal).
Hasil: `<keluar>/<pakej>-<versi>.apk` dan `<keluar>/assetlinks.json`.

## Domain: `outletcfo.app` (2 Dis, aktif)
Cloudflare DNS ke GitHub Pages (4 rekod A + CNAME `www`, semua "DNS only"), HTTPS dikuatkuasakan, Supabase Auth (Site URL + Redirect URLs) sudah ke domain baru.
Storan pelayar/WebView ikut domain DAN ikut app: **app natif (WebView) tak berkongsi storan dengan Chrome**, jadi log masuk sekali lagi, dan jualan POS offline yang belum dihantar di Chrome tak berpindah.
Pastikan tiada "belum dihantar" di Chrome sebelum pindah ke APK.

## Ujian di peranti (BELUM dibuat pada 2 Dis: tiada peranti di sandbox)
Pasang APK (benarkan "Install unknown apps"; Play Protect mungkin beri amaran → Install anyway). Semak:
1. POS: log masuk; **butang Printer: pilih printer (kali pertama minta kebenaran Bluetooth/Nearby devices); cetak ujian.**
2. **Tutup app sepenuhnya, buka semula: printer patut bersambung SENDIRI tanpa sentuhan.** (Ini sebab app natif dibina.)
3. Mod offline: tutup wifi, jual, hidupkan semula; buka app tanpa internet selepas pernah dibuka (service worker dalam WebView).
4. Butang Back, butang "Open cash drawer" (menu ☰), laci tunai bila bayar tunai.
5. Back office (TWA): log masuk, muat turun PDF gaji, tiada bar URL (cap jari `assetlinks.json` sepadan).
Risiko diketahui: halaman jauh + jambatan Capacitor (`server.url`) dan service worker dalam WebView belum disahkan di peranti; kalau offline/jambatan bermasalah, ubah ke fail POS dibundel dalam APK (kemas kini POS perlukan APK baru).
