# Nota kerja sesi lepas, termasuk keputusan pengguna & perangkap sandbox (dipindah dari CLAUDE.md, 2 Dis)

### Nota kerja untuk sesi baru
**SAMBUNG DI SINI (dikemas kini 2 Dis, akhir sesi panjang; baca ini dahulu).**

**0. Mula sesi: buat ini dahulu**
- `git fetch origin`. Halaman Jualan POS sudah di `main` (2 Dis). Untuk push ke `main`: `git merge-base --is-ancestor origin/main HEAD && git push origin HEAD:main`.
- Sesi lain boleh push ke `main` serentak (cth. sesi lain membaiki sambung semula printer 2 Dis): sentiasa `git fetch` + `git merge --ff-only origin/main` sebelum kerja, dan `merge-base --is-ancestor` sebelum push.
- Container baru = `/var/tmp` kosong (SDK Android, Gradle, bubblewrap, kunci, hasil bina, `~/.gradle`) dan `localhost:8765` mati. Pasang semula ikut `android/README.md`. Kunci `.jks` + kata laluan: HANYA pengguna yang pegang (dihantar sebagai lampiran 2 Dis); minta semula bila nak bina APK baru. Jangan commit.
- Pengguna guna PHONE dan baru pada domain/APK: bimbing SATU langkah satu masa, minta screenshot, jangan beri banyak langkah serentak. Penerangan santai BM, ringkas tapi lengkap.

**1. Keputusan pengguna (jangan tanya semula)**
- Jenama **OutletCFO** (2 Dis). Ditolak: ProfitWise, MarginHQ, BizLedger, OutletIQ, nama BM (Hidang/Dulang). Risiko diketahui: "CFO" dipakai produk lain; "outlet" sering muncul sebagai kedai pakaian di media sosial. **Trademark MyIPO TIDAK disemak** (pengguna pilih teruskan). Handle `@outletcfo` sudah didaftar pengguna. Emel registrant domain = Gmail akaun Cloudflare (jangan guna emel di domain sama).
- Domain `outletcfo.app` (Cloudflare, USD 8.86, sah Dis 2027, auto-renew On, WHOIS privacy On), **akar domain**: `/app/` dan `/pos/`. DNS = 4 rekod A `@` ke `185.199.108-111.153` + CNAME `www` -> `amirluqman1.github.io`, SEMUA "DNS only" (awan KELABU; JANGAN Proxied, halang sijil HTTPS GitHub). GitHub Pages custom domain + Enforce HTTPS aktif (fail `CNAME`, `.nojekyll`). Supabase Auth: Site URL `https://outletcfo.app/app/`, Redirect URLs `https://outletcfo.app/**` + yang lama `github.io/...` (kekalkan sementara).
- **APK**: POS = **natif Capacitor** (Chrome Android tak boleh sambung semula printer senyap: `getDevices()` dimatikan; flag Experimental Web Platform features diuji pengguna: TIDAK jalan). Back office = **TWA** (muat turun PDF slip gaji/P&L = `blob:` tak dikendali WebView natif). Satu kunci BARU untuk kedua-dua (pilihan "C"): alias `outletcfo`, PKCS12, SHA-256 `75:E9:77:3D:...:0E:29:D2`, sah hingga 2054, `.well-known/assetlinks.json` ikut kunci ini. Pakej `com.outletcfo.pos` / `com.outletcfo.app`, versi 1.0.1 (versionCode 2). APK lama `com.bizprofitpro.*` (kunci `bizprofit`) = app berasingan, nyahpasang.
- Halaman muat turun **AWAM** `outletcfo.app/download/` (pengguna pilih "Cara 2" dan dimaklumkan APK boleh dimuat turun sesiapa dengan pautan; tiada rahsia; app tetap perlu log masuk). Kemas kini: `node android/publish-download.mjs <pos.apk> <backoffice.apk> <versi>` kemudian commit + push `main` (~4.6 MB masuk sejarah git setiap kali).
- Kata laluan kunci pernah dipaparkan dalam sembang (diketahui pengguna). Play Store kelak: guna Play App Signing.
- Jualan POS di back office: owner/admin SAHAJA (RLS manager = hari ini sahaja); tiada migration.
- Butang "Open cash drawer": manager ke atas sahaja, tiada rekod DB.
- **Rupa (7 Dis):** back office KEKAL GELAP (dipakai di tempat terpencil/pejabat), POS KEKAL CERAH (kedai makan memang terang). Dua warna berbeza itu SENGAJA; jangan samakan.
  Pengguna tak mahu app nampak "buatan AI": tiada cahaya/kaca/gradient hiasan, monospace untuk nombor sahaja, palet sendiri (bukan nilai lalai Tailwind; logo kekal warna asal ikon APK),
  ikon Lucide melalui `icon(name, cls)` (sprite dalam `app/index.html` dan `pos/index.html`), bukan emoji/simbol. Tanda ✓ dikekalkan (resit + baris POS disimpan).
- Peraturan Git: back office / fail dikongsi (`app/js/*`) = cabang kerja + tanya "merge?" (pengguna selalu jawab "ya"/"merge terus"); POS terus ke `main` selepas uji. Migration TIDAK pernah dijalankan tanpa pengguna.

**2. Keadaan sekarang (disahkan pengguna di peranti, 2 Dis)**
- `https://outletcfo.app/app/` dan `/pos/` hidup (HTTPS), log masuk di domain baru berjaya, data keluar betul.
- APK back office: TIADA bar URL (selepas `assetlinks.json` baru live; kadang perlu nyahpasang + pasang semula kerana Android/Google simpan keputusan pengesahan lama).
- APK POS natif berjalan (jambatan Capacitor berfungsi untuk halaman jauh `server.url`), **printer auto-sambung selepas app ditutup dan dibuka semula**, bar atas POS dulu tertimpa bar status (punca `viewport-fit=cover`, dibuang `205b940`; BELUM disahkan pengguna).
- Halaman muat turun dibuka pengguna: OK. Hasil bina ada dalam `download/` (SHA-256 dalam `apk.json`).
- Log masuk app natif BERASINGAN daripada Chrome (storan WebView): log masuk semula, bil POS offline belum dihantar di Chrome tak berpindah. Tablet lain: akaun admin/staf outlet itu (bukan owner supaya outlet terkunci), sambung printer sekali.

**3. Cara kerja dan perangkap sandbox (jangan ulang kesilapan)**
- DNS sandbox hanya host dibenarkan: TAK boleh capai `outletcfo.app` atau semak DNS; API Pages GitHub = 403. Tetapan Pages/Supabase/Cloudflare hanya pengguna di dashboard. Untuk bina TWA guna `ASSET_BASE=http://localhost:8765` (`python3 -m http.server 8765` dari root repo); `build.js` gantikan alamat tempatan dengan domain sebenar dan GAGAL kalau ada yang tertinggal.
- Bina POS natif: JDK 21 (ada), SDK `platforms;android-36` + `build-tools;36.0.0` (dari `dl.google.com`), Gradle dari `services.gradle.org` -> GitHub Releases, pakej dari Maven Central yang sering beri **429 Too Many Requests** (bukan ralat kod): jalankan semula `./gradlew assembleRelease` dalam `android/native/build/pos/android` (Gradle menyambung dari simpanan), letak `org.gradle.parallel=false` dalam `~/.gradle/gradle.properties`, boleh guna gelung cuba semula 10x jeda 20s. `node build.mjs pos <keluar>` (env `ANDROID_HOME`, `KEYSTORE`, `KEY_ALIAS`, `KS_PASS`). Capacitor dipin `~8.3.7`, bluetooth-le `~8.4.0` (`package-lock.json` dalam repo).
- `sleep` di latar depan disekat: guna Bash `run_in_background` + gelung `until`, atau alat Monitor (perlu dimuat melalui ToolSearch). Tool hasil bina besar: lampir fail melalui SendUserFile.
- Ujian (`tests/`): `python3 -m http.server 8765` dari root repo; `SB_JS=<supabase.js 2.81.1 UMD dari npm pack dalam scratchpad>` `NODE_PATH=/opt/node-tools/node_modules` `node tests/<nama>.test.js`. Ujian baharu: `pos-native-printer` (7, jambatan Capacitor palsu), `pos-open-drawer` (5), `app-jualanpos` (14, DB palsu menapis seperti PostgREST), `pos-printer-reconnect` (4) dan `pos-printer.test.mjs` (sesi lain). Amalan: ujian MUTASI (rosakkan kod, ujian mesti gagal), kemudian pulihkan.
- Cache service worker: `app/sw.js` v73, `pos/sw.js` v14 (naikkan setiap ubah fail `app/` / `pos/`; fail JS baru ke `SHELL`). POS dimuat dari web, jadi pembetulan web sampai tanpa APK baru; APK baru hanya untuk plugin/kebenaran/ikon/nama/domain/bingkai natif.
- Kod web MESTI tahan APK lama (periksa `window.Capacitor` / plugin ada sebelum guna).

C. **(Lama) Selesai 1 Dis**: Fasa 33 & 34 aktif dan disahkan di production; Fasa 34 terbukti di Rekod pengguna (shift 17:35-17:36: baris Cash RM15 + DuitNow QR RM8 = betul, satu
   baris setiap kaedah; pengguna sangka patut satu baris, sudah dijelaskan; kalau mahu SATU baris sahaja = migration baru, tunggu pengguna minta). POS: buang nota oren "Disimpan dalam tablet"
   dari dialog Dibayar; tajuk "Bill HH:MM" di Today guna `paid_at`; kiraan jumlah tablet dipindah ke `pos/js/calc.js` + ujian rawak 1500 bil vs DB (0 beza) + ujian UI diskaun.
   Harness DB tempatan: kalau container baru, server Postgres mati → `su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/pgharness -o '-p 54334 -k /var/tmp -c listen_addresses=' -l /var/tmp/pgharness.log -w start"`
   (atau padam `/var/tmp/pgharness` dan `run.sh` bina semula).
D. **Ditangguh (pengguna)**: tutorial dalam app dengan MASKOT (Mimi kucing bertanya + Blizy ikon menerangkan; aset dalam repo private `amirluqman1/Tiktok-video-factory`
   `motion/mascots.js` (SVG, 30 pose) + `motion/brands/bizprofit/`; suara ElevenLabs Aisyah `qAJVXEQ6QgjOQ25KuoU8` / Ashraf `NHFTLozDZneDWyQjRGAO`; cadangan: tour hidup dalam app,
   bukan video MP4). Buat SELEPAS jenama baru + APK siap (maskot Blizy = ikon BizProfit, mungkin perlu ikut jenama baru). Ujian offline di kedai dengan printer masih belum.
Nota lama sebelum ini:
1. (SELESAI, Fasa 33 aktif) ~~Tindakan pengguna menunggu: jalankan migration Fasa 33~~ (`supabase/migrations/20261201_fasa33_bayar_offline_pos.sql`) di Supabase SQL Editor. Semak dengan
   `select proname from pg_proc where pronamespace='public'::regnamespace and proname in ('pos_offline_ready','pos_pay_order_offline');` (patut 2 baris). **Jangan apply sendiri.**
   Sebelum pengguna bagitahu "dah", semak dulu dengan select di atas: mungkin sudah dijalankan.
2. Selepas itu: (a) dengan KEBENARAN pengguna jalankan `supabase/tests/20261201_fasa33_ujian.sql` di production melalui `execute_sql` (rollback, hasil keluar sebagai ralat "HASIL UJIAN ... GAGAL: 0");
   (b) pengguna uji di kedai (langkah: buka POS dengan wifi, muat semula, tutup wifi, buka semula, simpan bil "Meja 5", buka semula, tambah item, bayar tunai, hidupkan wifi, tunggu ~10 saat,
   tutup shift, semak Rekod pada tarikh betul). Offline sale BELUM diuji di tablet/printer sebenar; sekatan tutup shift melalui UI belum ada ujian automatik.
3. Kemudian: maklum balas ujian kedai (Bahagian C app sudah siap 1 Dis: kiraan rawak tablet vs DB 0 beza). Atau kerja POS lain ikut "Seterusnya".
4. Pengguna dah putuskan (jangan tanya semula): offline = jual/bayar + bil terbuka; had 24 jam; masa bayar sebenar; resit offline tanpa nombor order; tutup shift & log keluar disekat selagi ada belum dihantar.
5. Cara kerja sepanjang sesi ini (kekal): kerja POS terus ke `main` selepas uji (kebenaran tetap pengguna, 1 Dis: "merge terus"); migration TIDAK pernah dijalankan tanpa pengguna; sesi lain boleh push ke `main`
   serentak (selalu `git fetch` + `merge-base --is-ancestor` sebelum push, gabung jika perlu); semua ujian regresi: `tests/*` (lihat kepala fail), Playwright dalam sandbox perlukan `npm pack @supabase/supabase-js@2.81.1` dalam scratchpad.
- Pengguna guna PHONE. Kotak pengesahan tool Supabase tak muncul di phone: beri SQL dalam blok kod (```sql) untuk
  pengguna salin ke SQL Editor. Uji migration dalam Postgres tempatan DULU (lihat seksyen Migration); ralat nama
  constraint auto (`<table>_<kolum>_check`) pernah menggagalkan Fasa 18 kali pertama.
- Pengguna merge PR sendiri dengan cepat: selepas merge, mulakan semula branch kerja dari `origin/main` sebelum
  commit baru, kalau tak commit tertinggal dan perlu PR baru.
- Pengguna suka penerangan santai dalam BM, ringkas tapi lengkap; beri URL/SQL dalam kotak supaya mudah disalin.

