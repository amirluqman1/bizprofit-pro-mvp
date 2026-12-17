# CLAUDE.md: BizProfit Pro

Sistem pengurusan F&B berbilang outlet (kewangan, stok, pekerja, gaji). PWA vanilla
HTML/CSS/JS + Supabase. SaaS: setiap syarikat (`business_id`) terasing sepenuhnya.
Live: **https://outletcfo.app/app/** (back office) dan **https://outletcfo.app/pos/** (POS), dihos di **Cloudflare** (Workers static assets) dari `main` sejak 17 Dis; lihat seksyen Hosting (alamat lama `amirluqman1.github.io/bizprofit-pro-mvp/` melencong ke domain baru selagi GitHub Pages belum dimatikan). Jenama: **OutletCFO** (nama dalaman `bizprofit-*`, repo `bizprofit-pro-mvp` sengaja kekal). Muat turun APK: **https://outletcfo.app/download/**. Baca "SAMBUNG DI SINI" dahulu.

## Peraturan wajib
- **Repo ini PUBLIC.** Jangan sesekali commit `service_role` key, kata laluan, token,
  atau data pelanggan sebenar. `config.js` hanya ada URL + publishable key (selamat, dilindungi RLS).
- **Keselamatan dikuatkuasa di database (RLS), bukan UI.** Sekatan di UI (router `roles`,
  kunci 🔒 dalam `plan.js`) hanya untuk paparan. Setiap ciri yang menyentuh data perlu
  policy RLS + ujian dalam `supabase/tests/`.
- **Database production: jangan ubah tanpa izin.** Jangan apply migration, run SQL yang
  mengubah data, atau padam apa-apa di Supabase tanpa pengguna setuju secara jelas dalam
  mesej itu. Baca (select, list tables, logs) boleh.
- **Gaji ialah duit orang.** Jangan teka peraturan gaji. Kalau tak pasti (kiraan OT, advance,
  slip mingguan vs bulanan), tanya. Prinsip yang dah tetap: satu hari kerja tak boleh dibayar dua kali.
- Log audit tidak boleh diubah atau dipadam. Setiap ubah/padam transaksi mesti direkod.

## Peranan
`owner` (semua outlet) > `admin` > `manager` > `staff` (outlet sendiri). Ringkasnya:
- Staff: tak nampak profit/laporan/pekerja; Key In sahaja, nampak transaksi sendiri hari ini.
- Manager: tak boleh ubah/padam transaksi; urus pekerja bukan peringkat pengurus.
- Admin: penuh untuk outlet sendiri, termasuk log audit.
Jadual penuh dalam `README.md`. Pastikan README dikemas kini bila peranan berubah.

## Pakej langganan (Fasa 12)
`free` / `pro` (RM25, naik dari RM15 pada 7 Dis) / `business` (RM80, ≤10 outlet). Sumber sebenar: fungsi `current_plan()`
+ RLS. `app/js/plan.js` (`PLANS`, `FEATURES`) hanya paparan dan mesti selari dengan database.
Prinsip: bila turun ke Free, data lama TIDAK dipadam; cuma tak boleh tambah/ubah. Rekod gaji, menu dan
harga lama masih boleh dibaca. Pengecualian: transaksi untuk Free terhad kepada bulan lepas + bulan ini
(baca/tambah/ubah/padam), dikunci di database (Fasa 16, `history_floor()`) dan dipapar di app
(`freeHistoryStart()`, mesti sama). Data lama tidak dipadam dan kembali bila naik taraf.
**Had akaun (Fasa 37/38/40), TERMASUK owner:** Free 2, Pro 5, Business tanpa had (`plan_limits()`). Tambah akaun disekat trigger `staff_plan_limit`.
Bila pakej turun, akaun lebihan DIGANTUNG (bukan dipadam) pada hari selepas pakej tamat (waktu KL): owner dahulu, kemudian yang owner tanda
"kekal aktif", kemudian paling lama (`account_active()`). Aktif semula automatik bila pakej dikemas kini. Penguatkuasaan melalui `device_gate`.

## Struktur
- `app/index.html`: rangka; muat `../config.js`, supabase-js dari CDN (versi tetap), kemudian `js/main.js` (ES module).
- `app/js/router.js`: navigasi hash (`#/rekod`). Senarai `PAGES` = halaman + `roles` + `tab`.
- `app/js/pages/*.js`: satu fail satu halaman; eksport `{ render(view) }` yang pulangkan fungsi `cleanup` (pilihan).
- `app/js/ui.js` (`$`, `esc`, `icon`, `toast`, `store`), `format.js` (`todayKL`, `rm`, `sen`, `addDays`), `session.js` (`session.role`, `session.plan`, `session.isManagerUp`; juga ID peranti `x-device-id`, `registerDevice()`, skrin sekat `#deviceLock`).
- `app/js/auth.js`: skrin log masuk, daftar, lupa/set semula kata laluan, sediakan syarikat, pautan jemputan (`?invite=TOKEN`).
- `app/js/members.js`: Menu → akaun pengguna & jemput staf (owner/admin), peranti + Reset device, Keep active (owner). `app/js/receipt.js`: gambar resit (Pro). `app/js/tutupsesi.js`: Rekod → Tutup sesi (jualan sesi, cash laci boleh negatif; lihat `docs/SEJARAH_FASA.md`).
- `app/js/i18n.js` (`t`, `getLang`, `setLang`, `locale`) + `app/js/i18n-ms.js` (kamus BM, ~760 entri).
- `app/js/plan.js`: `freeHistoryStart()` = had tarikh Percuma di app (mesti sama dengan `history_floor()` di DB).
- `app/css/app.css`: semua gaya. `app/sw.js`: service worker.
- `supabase/migrations/`: `YYYYMMDD_faseN_nama.sql`. `supabase/tests/`: `YYYYMMDD_faseN_ujian.sql`.
- `pos/`: app POS kaunter (tablet). Import modul dari `../../app/js/`; teks juga guna `t()` + `i18n-ms.js`.
  Resit ESC/POS ASCII sahaja, 32 aksara sebaris (`pos/js/printer.js`). `pos/uji-printer.html` = halaman ujian printer.
- `android/`: APK Android. **POS = natif Capacitor** (`android/native/`: `build.mjs`, `make-assets.py`, `targets/pos.json`, plugin `@capacitor-community/bluetooth-le`) dan **back office = TWA** (`android/build.js` + `bizprofit.json`, Bubblewrap). `publish-download.mjs` menerbitkan APK ke `download/` (halaman muat turun awam). Kunci `.jks` TIDAK dalam repo. Panduan penuh `android/README.md`. `pos.json` (TWA lama untuk POS) tak lagi dipakai.
- `download/`: halaman muat turun APK (`index.html`, `apk.json`, `outletcfo-pos.apk`, `outletcfo-backoffice.apk`), AWAM. `app/js/pages/jualanpos.js`: halaman Jualan POS ikut tarikh (back office). `pos/js/printer-native.js`: penyesuai Bluetooth natif.
- `design/`: konsep reka bentuk sahaja, bukan sebahagian app. `docs/`: pelan kerja (cth. `POS_PELAN.md`).
- `index.html` & `inventory-emerald-v1.html` di root hanya melencong ke `app/`.

## Kunci peranti & penggantungan akaun (Fasa 39-42)
- Satu akaun = satu peranti. Jadual `account_devices` + `device_lock_config` (`mode` observe/enforce, `max_devices`, `allow_takeover`) tertutup (RLS tanpa polisi); akses hanya melalui fungsi
  (`register_device`, `list_devices`, `reset_devices`). Pintu `public.device_gate()` dipasang sebagai `pgrst.db_pre_request` pada role `authenticator` (production, 3 Dis):
  dijalankan pada SETIAP permintaan Data API; 403 kod `device_locked` / `account_suspended`; fail-open bila ralat dalaman; Realtime/Storage tak lalu pintu ini.
- Production: mod `enforce` HIDUP (4 Dis), `allow_takeover` = false (peranti terkunci; hanya owner/admin Reset device di Menu; log masuk di fon lain TIDAK mengambil alih).
  Batalkan sekatan segera: `update public.device_lock_config set mode='observe';`. Buang pintu: `alter role authenticator reset pgrst.db_pre_request; notify pgrst,'reload config';`.
- Peranti tak berdaftar ditolak sebelum `register_device` sempat bila enforce (sebab itu takeover dimatikan; jangan "betulkan" tanpa tanya pengguna, lihat Fasa 42 dalam `docs/SEJARAH_FASA.md`).
- Ujian app: `tests/app-device-lock.test.js`. Ujian DB 39-42 (+ mutasi) dalam `supabase/tests/`. Header `x-device-id` + sandaran CORS dalam `session.js`.

## Hosting (Cloudflare, 17 Dis 2026)
- `outletcfo.app` dihos di Cloudflare (projek Workers `bizprofit-pro-mvp`, bina dari `main`, tiada build step, deploy `npx wrangler deploy`). Dashboard: Workers & Pages.
- `wrangler.jsonc` (hidang root repo sebagai fail statik), `.assetsignore` (apa TIDAK dihidang), `_headers` (`sw.js` dan `index.html` app/pos: `no-cache`).
- **Folder dalaman disorok dari web** melalui `.assetsignore`: `supabase/`, `docs/`, `tests/`, `android/`, `design/`, `.claude/`, `CLAUDE.md`, `README.md`. Folder/fail baru yang tak patut awam mesti ditambah ke `.assetsignore`. Yang dihidang: `app/`, `pos/`, `download/`, `.well-known/` (assetlinks TWA), fail root.
- Rekod DNS Brevo (`brevo1/2._domainkey`, `_dmarc`, TXT) di zon `outletcfo.app`: JANGAN padam.
- Belum selesai (ikut urutan, tunggu stabil dahulu): rekod `www` masih ke `amirluqman1.github.io` (betulkan), matikan GitHub Pages, kemudian private-kan repo (sebab: elak kod disalin). Jangan private-kan sebelum GitHub Pages dimatikan dan `www` dibetulkan. Kalau perlu undur: tambah semula 4 rekod A `@` -> `185.199.108-111.153` (DNS only) dan GitHub Pages hidup semula.
- Alamat `workers.dev` dimatikan (tiada salinan site kedua).

## Konvensyen kod
- **Tiada build step, tiada npm.** JS biasa dengan `import`/`export`. Jangan tambah framework/bundler tanpa tanya.
- **Teks UI dalam English** (Home, Records, Stock, Save), dibungkus `t('...')` dari `i18n.js`.
  English ialah bahasa asal; BM pilihan di Menu. Setiap teks baru: tambah terjemahan dalam
  `app/js/i18n-ms.js` (kalau tiada, teks dipapar dalam English). Jangan namakan pembolehubah `t`
  (ia fungsi terjemahan). **Komen kod dalam Bahasa Melayu.**
- Sentiasa `esc()` data pengguna sebelum masuk `innerHTML`.
- Masa ikut Malaysia: guna `todayKL()`, jangan `new Date().toISOString().slice(0,10)` (UTC, salah tarikh selepas 8 pagi).
- Wang: papar dengan `rm()` dari `format.js`. Untuk jumlahkan, kira dalam **sen (integer)** guna `sen()`, jangan tambah float terus (elak ralat 0.1 + 0.2).
- PDF (slip gaji, P&L): `loadJsPdf()` + `pdfText()` dari `ui.js` (jsPDF tak boleh papar `−` dan `—`).
- `localStorage` melalui `store` (boleh gagal dalam mod peribadi).
- Mobile-first: semak pada lebar phone (~375px); landscape juga disokong di Key In.

## ⚠️ Service worker: senang terlupa
Setiap kali ubah fail dalam `app/`:
1. Naikkan `CACHE` dalam `app/sw.js` (cth. `bizprofit-app-v38` → `v39`), kalau tak, pengguna dapat versi lama.
2. Fail JS/CSS **baru** mesti ditambah ke senarai `SHELL` dalam `sw.js`.
3. Tukar versi supabase-js? Kemas kini di `app/index.html` DAN `CDN` dalam `sw.js`.

## Service worker POS (`pos/sw.js`)
Berasingan dari `app/sw.js`. Rangkaian dahulu, jatuh balik ke simpanan; tak menyentuh Supabase. Fail JS/CSS baharu dalam `pos/` atau `app/js` yang
diimport POS: tambah ke `SHELL` dalam `pos/sw.js` dan naikkan `CACHE` (kalau tak, tak ada dalam simpanan bila tiada talian dan POS tak boleh dibuka).
Ujian Playwright: dalam sandbox, `serviceWorkers: 'block'` untuk ujian biasa (SW tak boleh capai jsdelivr); guna `'allow'` + `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1` + `context.route` untuk ujian offline.

## Migration & ujian database
- Satu fasa = satu migration, dibungkus `begin; ... commit;` (gagal satu langkah, tiada apa berubah).
- Mulakan dengan blok komen header (BM): apa berubah, siapa boleh buat apa, kes tepi.
- Tulis ujian padanan: blok `do $$ ... $$` yang menyamar setiap peranan
  (`set_config('request.jwt.claims', ...)` + `set local role authenticated`), cuba benda yang
  dibenarkan DAN yang disekat (termasuk syarikat lain), kumpul hasil `(jangka OK/GAGAL)`, dan
  keluarkan sebagai ralat "HASIL UJIAN" supaya semuanya rollback.
- Ujian mesti uji pengasingan antara syarikat (`business_id` lain) setiap kali ada table/policy baru.
- Fasa 14 (off day, elaun/potongan tetap, advance ansuran) ada draf tapi **belum** di repo/database;
  tunggu bahagian app siap dulu. Nombor fasa seterusnya: 46 (Fasa 44 = payroll A1 item berbaris, AKTIF di production 17 Dis; Fasa 45 = payroll A3 advance ansuran, ditulis 17 Dis, migration BELUM dijalankan) (12b, 15–43 sudah digunakan; 43 = pecah bil POS, aktif di production 9 Dis; ringkasan 36–42 dalam seksyen Status semasa dan `docs/SEJARAH_FASA.md`; Fasa 35 diskaun tetap, 33 bayar offline, 34 satu baris Rekod setiap kaedah bayaran: aktif di production 1 Dis).
- Tarikh fail tak ikut susunan nombor fasa (cth. `20261123_fasa15` sebelum `20261124_fasa13`). Fasa 12b,
  15, 16, 17 asalnya dari PR #25 dan dinamakan semula supaya tak bertembung dengan draf Fasa 14.
- Sejarah migration dalam Supabase tak lengkap (ada yang dijalankan terus di SQL Editor). Untuk tahu
  sama ada sesuatu fasa dah aktif, semak objeknya (table/policy/fungsi) dengan `select`, bukan senarai migration.
- Projek Supabase: production `seducczotbziwhmugkrw`; staging `wphdvtmrsveoyksmewuk` (masih kosong, tiada skema).
- **Uji migration secara tempatan dulu** (terbukti berjaya, tangkap ralat sebelum pengguna run): Postgres 16 ada
  dalam container. Tarik STRUKTUR sahaja dari production (baca: `pg_get_functiondef`, `pg_get_constraintdef`,
  `pg_policies`, `pg_get_triggerdef`, kolum + grant), stub `auth.uid()`/`auth.users`/peranan `anon`,`authenticated`,
  isi data palsu, kemudian jalankan migration + ujian. Jangan simpan dump dalam repo.
- **Harness siap pakai: `supabase/tests/harness/` (`base.sql` + `run.sh`, 1 Dis)**: `bash supabase/tests/harness/run.sh` bina DB `t` (port 54334) dari stub + SEMUA migration, berhenti pada ralat pertama; terbukti: semua 33 migration berjaya, ujian Fasa 30/31/32 0 gagal. Guna ini dahulu, jangan bina semula dari sifar.
- **Bina DB ujian tempatan dari repo (terbukti 30 Nov, tanpa dump production)**: Postgres 16 (`/usr/lib/postgresql/16/bin`, jalankan sebagai user `postgres`,
  data di luar scratchpad cth. `/var/tmp`). Ulang SEMUA `supabase/migrations/*.sql` ikut nama fail, di atas stub `auth` (users, `uid()`, `role()`, `jwt()`), stub `storage`
  (`buckets`, `objects`, `foldername`), skema `extensions` (`gen_random_bytes`), peranan `anon`/`authenticated`, dan jadual asas MVP yang TIADA dalam repo
  (`outlets`, `staff_profiles`, `categories`, `payment_methods`, `transactions`, `inventory_items`, `inventory_stock_logs` ikut struktur sebelum Fasa 0 + polisi
  `baca transaksi outlet sendiri`, `inventory_read_access`, `inventory_logs_read_access`, fungsi `is_owner()`, trigger inventori palsu). Fasa 0 perlukan nama constraint
  asal (`categories_name_key`, dll). Sahkan harness dulu dengan menjalankan ujian Fasa 30/31 (mesti 0 gagal), kemudian migration baharu + ujian + ujian mutasi.
  Nama constraint auto: `add column x ... check (...)` bernama `<table>_<kolum>_check`, jangan namakan constraint lain sama.
- Jalankan ujian melalui `execute_sql`: hasil keluar sebagai "error" `HASIL UJIAN (n gagal)`, itu normal.
  Data ujian tak boleh guna syarikat B tanpa kategori & kaedah bayaran (FK), dan `created_by` wajib.
- Tool Supabase (apply migration / SQL yang ubah data) minta pengesahan pengguna dalam app. Di app phone
  kotak itu mungkin tak muncul dan tamat masa: minta pengguna buka sesi di komputer (terbukti 3-4 Dis: di laptop kotak muncul; di phone tamat masa 230s, kemudian SEMAK keadaan dengan select sebelum cuba semula, panggilan yang terhenti mungkin sudah separuh jalan).

## Cara uji app tanpa login sebenar (terbukti berjaya)
- Tiada akaun ujian. Uji dengan Playwright + Supabase palsu: `python3 -m http.server 8765` dari root repo,
  buka `http://localhost:8765/app/`, `page.route('**/*.supabase.co/**', ...)` pulangkan data palsu
  (header `Accept: application/vnd.pgrst.object+json` = satu objek; `rpc/current_plan` = pakej).
- Sesi palsu: `localStorage['sb-seducczotbziwhmugkrw-auth-token']` = JSON sesi dengan `expires_at` masa depan.
  Bahasa: `localStorage['bp.lang'] = 'ms'`.
- `cdn.jsdelivr.net` disekat proxy dalam sandbox: ambil supabase-js versi sama dengan
  `npm pack @supabase/supabase-js@2.81.1` (dalam scratchpad, bukan repo) dan `route.fulfill({ path })`.
- Tangkap `pageerror`; lawati setiap halaman untuk owner (Business & Free), staff, EN & BM, lebar 375px.
- `node --check` TIDAK tangkap import berganda / nama import yang tiada. Semak import secara statik
  (setiap nama yang di-import mesti dieksport fail sumber), kalau tak app terus tak boleh dibuka.

## Skills (`.claude/skills/`)
- 3 skill dari obra/superpowers (MIT): `systematic-debugging`, `verification-before-completion`,
  `receiving-code-review`. Butiran & perubahan dalam `.claude/skills/README.md`.
- **Kalau skill bercanggah dengan CLAUDE.md, ikut CLAUDE.md.**
- Jangan tambah skill/plugin pihak ketiga tanpa semak isinya dan tanya pengguna.

## Git
- Kerja di branch kerja (bukan terus ke `main`); `main` = production (Cloudflare auto-deploy ~1 minit selepas push).
- **Pengecualian (pengguna, 28 Nov; disahkan semula 29 Nov): kerja POS terus commit & push ke `main`, tanpa PR dan tanpa
  tanya** (POS belum dilancarkan). Kalau terpaksa guna branch/PR, merge sendiri selepas uji.
  Tetap uji dulu; fail BizProfit yang dikongsi (`app/js/*`, `i18n-ms.js`) terus live. Migration tetap perlu izin
  dan dijalankan SEBELUM kod yang bergantung padanya ditolak (atau kod mesti tahan bila objek DB belum wujud).
- Commit message dalam English, ringkas, mula dengan kawasan: `Payroll: ...`, `Report: ...`, `Key In: ...`, `Stock: ...`.
- Satu commit satu perubahan yang logik.

## Status semasa (ringkas; butiran penuh dalam `docs/`)
Dikemas kini 4 Dis 2026. Fasa 12–42 SEMUA aktif di production (Fasa 14 = draf lama, belum di repo; nombor fasa seterusnya **46**; Fasa 43 pecah bil POS AKTIF di production 9 Dis (disahkan dengan select), lihat `docs/SEJARAH_FASA.md`; pecah kaedah bayaran belum dibuat).
- Fasa 36: `asingkan_outlet` (3 syarikat keluarga sudah diasingkan 3 Dis: Amir Food, RA World Resources, Kedai Tiga Intan; semua Business). Fasa 37/38: had akaun kira owner, Pro 5.
- Fasa 39-41: kunci peranti, gantung akaun lebihan, satu peranti aktif; `device_gate` dipasang dan mod enforce HIDUP (lihat seksyen Kunci peranti).
- **Fasa 42 (takeover dimatikan, `allow_takeover` = false) AKTIF di production 4 Dis (disahkan dengan select) dan app (mesej skrin sekat) sudah di `main`.** Peraturan disengajakan, bukan kebetulan susunan permintaan.
- **Fasa 44 (payroll A1: elaun & potongan berbaris, `payroll.items` + `employees.pay_items`) AKTIF di production 17 Dis (pengguna jalankan di SQL Editor; disahkan dengan select: 68 slip dan 38 pekerja lama tak berubah; pengguna uji di app: okey).** Pelan payroll setanding PayrollPanda (A2/A3, Maybank, KWSP/PERKESO/EIS, PCB terakhir): `docs/SETERUSNYA.md`.
- **Fasa 45 (payroll A3: advance ansuran, `salary_advances.installments/per_slip/plan_log`, `advance_dues`, `change_advance_plan`) DITULIS dan diuji tempatan 17 Dis; migration BELUM dijalankan di production (tunggu pengguna).** Sebelum ini seluruh baki advance ditolak sekali gus; lalai baharu 1 slip = sama seperti dahulu. App tahan sebelum migration. Butiran: `docs/SEJARAH_FASA.md`.
- Belum dibuat: Brevo (akaun SUDAH dibuat; masalah semasa: emel masuk folder spam, semak SPF/DKIM/DMARC via Gmail 'Show original'; bimbing satu langkah satu masa); halaman utama + dasar privasi `outletcfo.app`; app iOS (ditangguh pengguna, iOS guna Safari PWA, cetak Bluetooth tak jalan).
Ciri utama yang sudah jalan: gaji (Fasa 18–21), POS lengkap (menu/modifier/add-on/refund/shift/diskaun/offline/butang diskaun), urus kategori (31),
jenama OutletCFO + domain `outletcfo.app`, APK (POS natif Capacitor + back office TWA), halaman Jualan POS (`#/jualanpos`, owner/admin).

**Peta dokumen (baca HANYA bila kerja berkaitan, jangan baca semua setiap sesi):**
- `docs/SEJARAH_FASA.md`: butiran setiap fasa/ciri siap (reka bentuk, keputusan pengguna, kes tepi, ujian). Baca sebelum ubah ciri lama (cth. gaji, POS, diskaun, kategori).
- `docs/PERLU_DISAHKAN.md`: senarai ujian di peranti/login sebenar yang belum disahkan pengguna.
- `docs/SETERUSNYA.md`: kerja seterusnya ikut keutamaan (tanya pengguna dahulu).
- `docs/NOTA_SESI.md`: keputusan pengguna (jenama, domain, APK, kunci), keadaan semasa, cara bina APK + perangkap sandbox, cara jalan ujian `tests/`.
- `docs/POS_PELAN.md`, `docs/POS_OFFLINE.md`: pelan POS dan offline.

### SAMBUNG DI SINI (baca ini dahulu)
- Mula sesi: `git fetch origin` dan `git merge --ff-only origin/main`. Sesi lain boleh push ke `main` serentak: sebelum push `git merge-base --is-ancestor origin/main HEAD && git push origin HEAD:main`.
- Container baru = `/var/tmp` kosong (SDK Android, Gradle, kunci, hasil bina, DB ujian tempatan) dan `localhost:8765` mati. Harness DB: lihat seksyen Migration. Bina APK: `android/README.md` + `docs/NOTA_SESI.md`.
- Kunci `.jks` + kata laluan: HANYA pengguna yang pegang; minta bila nak bina APK baru. Jangan commit.
- Pengguna guna PHONE: bimbing SATU langkah satu masa, minta screenshot. Penerangan santai BM, ringkas tapi lengkap; beri URL/SQL dalam kotak kod (kotak pengesahan tool Supabase tak muncul di phone, jadi beri SQL untuk disalin ke SQL Editor).
- Peraturan Git (pengguna): kerja POS terus ke `main` selepas uji. Fail dikongsi (`app/js/*`) = cabang kerja + tanya "merge?" (biasanya "ya"). Pengguna 2 Dis juga arahkan kerja dokumentasi (trim CLAUDE.md) terus ke `main`. **Migration TIDAK pernah dijalankan tanpa pengguna.**
- Selepas pengguna merge PR, mulakan semula branch kerja dari `origin/main` sebelum commit baru.
- Kod web MESTI tahan APK lama (periksa `window.Capacitor` / plugin sebelum guna). Cache: `app/sw.js` v105, `pos/sw.js` v32 (naikkan setiap ubah fail `app/` / `pos/`; kemas kini nombor ini di sini juga).
- Kalau menambah ciri/fasa baru: tulis butirannya dalam `docs/SEJARAH_FASA.md`, BUKAN di sini. CLAUDE.md kekal ringkas (peraturan + peta), supaya kos token mula sesi rendah.

## Sebelum kata "siap"
- Buka app dalam Playwright (Chromium dah ada) pada lebar phone dan semak halaman yang berubah, jika boleh login.
- Semak peranan yang terlibat (terutama staff tak nampak data yang disekat).
- `sw.js` CACHE dah dinaikkan? README perlu dikemas kini (ciri/peranan baru)?

