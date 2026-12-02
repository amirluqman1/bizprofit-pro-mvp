# CLAUDE.md: BizProfit Pro

Sistem pengurusan F&B berbilang outlet (kewangan, stok, pekerja, gaji). PWA vanilla
HTML/CSS/JS + Supabase. SaaS: setiap syarikat (`business_id`) terasing sepenuhnya.
Live: https://amirluqman1.github.io/bizprofit-pro-mvp/ (GitHub Pages dari `main`). **Jenama baharu: OutletCFO (diputuskan 2 Dis; nama paparan sudah di `main`; domain `outletcfo.app` AKTIF dengan HTTPS 2 Dis; APK POS natif + APK back office dibina 2 Dis, menunggu ujian di peranti), lihat "SAMBUNG DI SINI" A1.**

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
`free` / `pro` (RM15) / `business` (RM80, ≤10 outlet). Sumber sebenar: fungsi `current_plan()`
+ RLS. `app/js/plan.js` (`PLANS`, `FEATURES`) hanya paparan dan mesti selari dengan database.
Prinsip: bila turun ke Free, data lama TIDAK dipadam; cuma tak boleh tambah/ubah. Rekod gaji, menu dan
harga lama masih boleh dibaca. Pengecualian: transaksi untuk Free terhad kepada bulan lepas + bulan ini
(baca/tambah/ubah/padam), dikunci di database (Fasa 16, `history_floor()`) dan dipapar di app
(`freeHistoryStart()`, mesti sama). Data lama tidak dipadam dan kembali bila naik taraf.

## Struktur
- `app/index.html`: rangka; muat `../config.js`, supabase-js dari CDN (versi tetap), kemudian `js/main.js` (ES module).
- `app/js/router.js`: navigasi hash (`#/rekod`). Senarai `PAGES` = halaman + `roles` + `tab`.
- `app/js/pages/*.js`: satu fail satu halaman; eksport `{ render(view) }` yang pulangkan fungsi `cleanup` (pilihan).
- `app/js/ui.js` (`$`, `esc`, `icon`, `toast`, `store`), `format.js` (`todayKL`, `rm`, `sen`, `addDays`), `session.js` (`session.role`, `session.plan`, `session.isManagerUp`).
- `app/js/auth.js`: skrin log masuk, daftar, lupa/set semula kata laluan, sediakan syarikat, pautan jemputan (`?invite=TOKEN`).
- `app/js/members.js`: Menu → akaun pengguna & jemput staf (owner/admin). `app/js/receipt.js`: gambar resit (Pro).
- `app/js/i18n.js` (`t`, `getLang`, `setLang`, `locale`) + `app/js/i18n-ms.js` (kamus BM, ~760 entri).
- `app/js/plan.js`: `freeHistoryStart()` = had tarikh Percuma di app (mesti sama dengan `history_floor()` di DB).
- `app/css/app.css`: semua gaya. `app/sw.js`: service worker.
- `supabase/migrations/`: `YYYYMMDD_faseN_nama.sql`. `supabase/tests/`: `YYYYMMDD_faseN_ujian.sql`.
- `pos/`: app POS kaunter (tablet). Import modul dari `../../app/js/`; teks juga guna `t()` + `i18n-ms.js`.
  Resit ESC/POS ASCII sahaja, 32 aksara sebaris (`pos/js/printer.js`). `pos/uji-printer.html` = halaman ujian printer.
- `android/`: bina APK (TWA, `@bubblewrap/core`) untuk OutletCFO (`com.outletcfo.app`) dan POS (`com.outletcfo.pos`); config + `build.js` + README. Kunci `.jks` TIDAK dalam repo.
- `design/`: konsep reka bentuk sahaja, bukan sebahagian app. `docs/`: pelan kerja (cth. `POS_PELAN.md`).
- `index.html` & `inventory-emerald-v1.html` di root hanya melencong ke `app/`.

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
  tunggu bahagian app siap dulu. Nombor fasa seterusnya: 36 (12b, 15–35 sudah digunakan; Fasa 35 = butang diskaun tetap, aktif di production 1 Dis; Fasa 33 = bayar offline, aktif di production 1 Dis; Fasa 34 = satu baris Rekod setiap kaedah bayaran, aktif di production 1 Dis).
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
  kotak itu mungkin tak muncul dan tamat masa: minta pengguna buka sesi di komputer.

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
- Kerja di branch kerja (bukan terus ke `main`); `main` = production (GitHub Pages).
- **Pengecualian (pengguna, 28 Nov; disahkan semula 29 Nov): kerja POS terus commit & push ke `main`, tanpa PR dan tanpa
  tanya** (POS belum dilancarkan). Kalau terpaksa guna branch/PR, merge sendiri selepas uji.
  Tetap uji dulu; fail BizProfit yang dikongsi (`app/js/*`, `i18n-ms.js`) terus live. Migration tetap perlu izin
  dan dijalankan SEBELUM kod yang bergantung padanya ditolak (atau kod mesti tahan bila objek DB belum wujud).
- Commit message dalam English, ringkas, mula dengan kawasan: `Payroll: ...`, `Report: ...`, `Key In: ...`, `Stock: ...`.
- Satu commit satu perubahan yang logik.

## Status semasa (kemas kini atau buang bahagian ini bila selesai)
Dikemas kini 30 Nov 2026. Fasa 29, 30, 31 aktif di production; Fasa 32 (diskaun POS) aktif di production; kerja POS/kategori terus ke `main` (tanpa PR). Ujian SQL production Fasa 30 & 31 dijalankan 30 Nov: 0 gagal kedua-duanya (rollback disahkan bersih).

### Sudah siap & aktif di production
- **Gaji (PR #41, Fasa 18)**: gaji bulanan pro-rata ikut hari kalendar (sebulan penuh = gaji penuh; "Minggu ini"
  dulu bayar sebulan penuh: BUG sudah dibaiki). Pilihan "Jika tidak hadir" setiap pekerja mingguan/bulanan:
  `penuh` / `sehari` (gaji ÷ hari bekerja, default 26 sebulan / 6 seminggu) / `tetap` (RM sehari). Separuh hari =
  separuh potongan; cuti & hari tak ditanda TIDAK dipotong; upah harian tiada pilihan ini (pengguna sahkan semua).
  `payroll_days` kunci setiap hari dibayar (PK employee+date); `pay_payroll()` satu-satunya cara jadi 'dibayar';
  app hantar `open_days`, DB kira semula. Padam transaksi gaji = hari dilepaskan.
- **Kehadiran (PR #44)**: pengesahan sebelum "Tanda semua … Hadir" + butang "↶ Batal tanda pukal terakhir"
  (kumpulan baris dengan `updated_at` sama tepat). Insiden 27 Nov (168 hari tertanda) sudah dipulihkan pengguna.
- **POS (PR #42, #43, Fasa 19)**: `pos/` app tablet + halaman BizProfit `#/pos` (Menu → POS (kaunter)).
  Printer ZyWell Z58-III terbukti cetak melalui Web Bluetooth (BLE) terus dari Chrome Android, tanpa RawBT
  (servis `000018f0-...`, tulis `00002af1-...`, potongan 100 bait). `pos/uji-printer.html` = halaman ujian printer.
  Keputusan pengguna: nombor order & meja On/Off (default Off); bayar dulu DAN bil terbuka; kaedah bayar = semua
  `payment_methods` (nama mengandungi tunai/cash = skrin baki); kategori "Jualan POS" (key `INPOS`, dicipta auto);
  1 order = 1 transaksi; slip dapur pada printer sama (On/Off); staff boleh buang item bil terbuka (direkod
  removed_at/by); batal order dibayar/bil berisi = owner/admin + wajib sebab; bil kosong staff boleh batal.
  Harga disalin dari menu oleh DB; jumlah & baki dikira oleh `pos_pay_order()` (selamat dipanggil 2 kali).
  ID order/item dijana di tablet (asas offline). Jualan POS tak boleh dipadam/ubah jumlah di Rekod.
  Laci duit: `ESC p` pin 2 + pin 5 dihantar di awal resit bila bayar TUNAI sahaja (cetak semula tidak buka laci);
  `pos/uji-printer.html` ada butang "Uji laci duit". Ditambah 28 Nov selepas pengguna lapor laci tak terbuka.
  Edit menu dalam POS (Fasa 22, `pos/js/menu-edit.js`): owner/admin ✎ Edit menu → tambah/ubah/padam menu & kategori,
  seret ⠿ untuk susun (dalam satu kategori; RPC `reorder_menu`), seret kategori (`reorder_menu_categories`), warna
  kategori (`menu_categories.color`, palet 8). Kategori kekal teks dalam `menu_items.category`; trigger cipta baris
  `menu_categories` automatik. POS tahan jika Fasa 22 belum dijalankan (tiada warna/susun kategori).
  Fasa 22 aktif di production 28 Nov (disahkan: RLS + 6 policy + 3 trigger + 3 fungsi; kategori sedia ada diisi).
  Shift (Fasa 23, `pos/js/shift.js`; keputusan pengguna 28 Nov): satu shift dibuka setiap outlet (`pos_shifts`); order
  tak boleh DIBAYAR tanpa shift (trigger `pos_orders_shift_guard` isi `shift_id`; batal order dibayar isi `void_shift_id`).
  Jangkaan laci = modal + tunai dibayar dalam shift − pulangan tunai order dibatal dalam shift + cash in − cash out.
  Cash out (`pos_cash_move` 'keluar') = transaksi Out di Rekod (kategori dipilih, kaedah tunai); cash in bukan transaksi.
  Tutup = kiraan buta: `pos_shift_summary` sembunyi jangkaan untuk bukan owner/admin semasa shift dibuka; `pos_close_shift`
  simpan gambaran akhir (tak berubah). Semua staf POS boleh buka/tutup/cash in-out. POS tahan jika Fasa 23 belum dijalankan.
  Fasa 23 aktif di production 28 Nov (disahkan: RLS + 4 policy + trigger + 7 fungsi; ujian SQL production tidak dijalankan).

- **Gaji Fasa 20 (PR #46, aktif di production 28 Nov; ujian di production 0 gagal)**: `payroll_calc()` kira
  gaji asas/OT/potongan tidak hadir dalam sen integer; `pay_payroll(slip, kaedah, p_expected_net)` tolak bayaran jika
  angka slip atau jumlah bersih tak sama dengan kiraan DB. Bayar gaji & advance = owner/admin sahaja (manager draf).
  Elaun/potongan > RM0 wajib nota (`payroll.note`). `pekerja.js` guna kiraan integer yang SAMA (`rdiv`, `MONTH_LCM`);
  diuji 600 kes rawak app vs DB = 0 beza. Ubah satu, ubah dua-dua. Keputusan pengguna 27 Nov.

- **Kehadiran Fasa 21 (PR #47, aktif di production 28 Nov; ujian production dilangkau atas keputusan pengguna)**: hari dalam
  `payroll_days` dikunci oleh trigger `attendance_paid_guard`: manager/staff ditolak; owner/admin hanya melalui
  `change_paid_attendance(emp, tarikh, status|null, ot, sebab)` → log kekal `attendance_audit` (baca: owner/admin).
  Slip dibayar tak berubah; OT terlupa = elaun + sebab dalam slip seterusnya. Tanda/batal pukal langkau hari dibayar.
  Semasa ditulis: 56 daripada 128 hari dibayar sudah diubah selepas bayar (insiden 27 Nov); data lama tidak disentuh.

- **Hari mula minggu (Fasa 24, aktif di production 28 Nov; migration dijalankan pengguna, ujian tempatan 0 gagal)**:
  `outlets.week_start` (0 = Ahad ... 6 = Sabtu, lalai 1 = Isnin), owner/admin ubah di Menu → Outlet. Grid kehadiran Week dan
  butang "This week" di Payroll ikut tetapan (`weekStartDay()` dalam `session.js`, `weekStartOf()` dalam `format.js`).
  Semua outlet = guna nilai sama jika seragam, kalau tidak Isnin. Tiada kesan pada kiraan DB (ikut `open_days`).
  Laporan: pengguna kata sudah fleksibel; Food Cost belum disetting. Kod tahan jika kolum belum wujud.
- **POS Modifier (Fasa 25) + Refund (Fasa 26)**, 29 Nov; **aktif di production 29 Nov** (migration dijalankan pengguna; disahkan:
  RLS + 6/6/6/2/2 policy, 5 trigger, 5 fungsi baru, lajur `line_total` baru; ujian tempatan 0 gagal, ujian production tidak dijalankan). Keputusan pengguna: P1–P8 ditangguh. Modifier: kumpulan dikongsi (`menu_modifier_groups/options/links`),
  pilih satu/banyak, wajib, extra berbayar; tablet hantar `modifier_ids` sahaja, trigger simpan snapshot `pos_order_items.modifiers` +
  `mod_price`; `line_total = (unit_price + mod_price) * qty`. Refund: `pos_refund_order(id, order, items, sebab)` owner/admin, pilih item +
  kuantiti (tiada RM bebas), transaksi Out "Refund POS" (kaedah = bayaran asal), refund tunai wajib shift dibuka dan tolak jangkaan laci,
  order ada refund tak boleh dibatal penuh, log `pos_refunds` kekal. POS tahan jika migration belum dijalankan (`st.hasMods`, `refundTotals` null).
  Dialog Edit menu ada senarai kumpulan modifier (tick, ✎ ubah kumpulan, + kumpulan baru auto-ditick) (PR #50).
- **POS Add-on dari menu (Fasa 27, 29 Nov)**: keputusan pengguna: lauk diambil dari MENU sedia ada, pelanggan tick banyak.
  `menu_addons` (menu -> menu add-on, outlet sama); add-on = baris `pos_order_items` sendiri dengan `parent_item_id` (harga menu itu,
  disalin DB); trigger `pos_items_addon_check` (order sama, satu peringkat, mesti dilekat) + buang induk = add-on ikut dibuang.
  App: add-on qty ikut induk; induk dihantar dulu, add-on kemudian. Tahan sebelum migration (`st.hasAddons`). Ujian tempatan 0 gagal.
  Aktif di production 29 Nov (migration dijalankan pengguna; disahkan: RLS + 6 policy, lajur + grant `parent_item_id`, 3 trigger, 3 fungsi, anon tiada akses).
- **POS Pilihan harga penuh + add-on milik menu (Fasa 28, 29 Nov)**: pengguna kata dialog tick terlalu kecil. Reka bentuk baru:
  tekan menu → skrin penuh (`#itemSheet`, kad besar): "Pilih satu" (`menu_variants`, harga PENUH, wajib jika ada; resit
  "Nasi Lemak Telur"), "Add-on" (kumpulan modifier milik menu `menu_modifier_groups.menu_item_id`, harga tambahan, resit "+ Paru"),
  kuantiti + butang "Tambah · RM x". Setup dalam Edit menu: senarai baris besar (nama, harga, Ada/Habis, ✕); harga menu = pilihan
  termurah. Kumpulan kongsi (Ais) dilipat di "Pilihan lain". UI add-on menu Fasa 27 dibuang dari Edit menu (0 baris di production);
  pemilih masih sokong. `pos_items_before_write` tetapkan nama + harga dari pilihan. Ujian tempatan 0 gagal.
  Aktif di production 29 Nov (migration dijalankan pengguna; disahkan: RLS + 6 policy, anon tiada akses, lajur `variant_id` + grant,
  `menu_item_id` pada kumpulan, indeks nama baru, constraint lama dibuang, trigger + fungsi baru).
- **POS Summary & Today ikut masa bayar (30 Nov, terus ke `main`)**: tab Summary (4 pecahan jualan hari ini + jumlah) dan tab Today
  tapis `paid_at`/`voided_at` waktu KL (bukan `order_date` = tarikh bil dibuka, yang tak sama dengan Rekod/shift). Tab Summary
  hanya untuk manager ke atas (paparan sahaja); penapis Category/Item/Payment/Staff (satu senarai sekali); owner/admin nampak kotak Refunds + Net sales (sumber `refundTotals`, sama dengan Today; pecahan di bawah kekal "sebelum refund"). **Fasa 29 (`20261130_fasa29_staff_baca_order_sendiri.sql`) aktif di production 30 Nov** (migration dijalankan pengguna; disahkan: polisi `baca order pos` baru + fungsi `pos_sees_all_orders`, anon tiada akses):
  polisi `baca order pos` supaya staff nampak bil terbuka + order hari ini yang dia cipta/bayar/batal sahaja; manager semua hari ini.
  Ujian tempatan DAN production 30 Nov: 0 gagal (16 semakan; `line_total` ialah lajur generated, jangan isi dalam data ujian).
- **Fasa 30: Rekod selepas tutup shift (30 Nov, keputusan pengguna)**: selagi shift belum ditutup, jualan POS dan cash out TIDAK masuk Rekod; bila
  `pos_close_shift` / `pos_force_close_shift` dipanggil, `pos_post_shift` (dalaman) cipta satu transaksi setiap order (jumlah bersih lepas refund,
  order batal / penuh refund tiada; tarikh = tarikh bayar KL; created_by = juruwang) dan transaksi Out untuk cash out. Refund sebelum tutup = hanya
  `pos_refunds`; selepas tutup = Out serta-merta macam dulu. Batal sebelum tutup = tiada transaksi untuk dipadam. Lupa tutup: owner/admin tutup paksa
  (`pos_shifts.force_closed`, `counted_cash` kosong, sebab dalam `close_note`); POS tanda ⚠ bila shift terbuka >24 jam. Kiraan laci TAK terjejas
  (dikira dari pos_orders/pos_refunds/pos_shift_moves). Laporan/Home/P&L tak nampak jualan POS hari ini sehingga tutup (sengaja). Ujian Fasa 23 &
  26 mengandaikan transaksi serta-merta, jangan jalankan semula. App tahan DB lama (`pos_shift_summary.deferred`). Ujian tempatan 36 semakan 0 gagal
  (+ ujian mutasi menangkap 6 kegagalan). **Aktif di production 30 Nov** (`20261130_fasa30_rekod_selepas_tutup_shift.sql`, dijalankan pengguna; disahkan: lajur `force_closed`, constraint baru, `pos_post_shift` + `pos_force_close_shift`, pay/cash_move tanpa transaksi, close panggil post, summary `deferred`; ujian production 30 Nov: 0 gagal). Semasa dijalankan ada 2 shift terbuka: order yang sudah dibayar sebelum itu kekal dalam Rekod.
- **Fasa 31: urus kategori (30 Nov, keputusan pengguna: tambah baru + padam lama, owner dan admin)**: Menu → Categories (`#/kategori`, `app/js/pages/kategori.js`).
  Semua tulis melalui `category_add/update/set_active/delete` (security definer, owner/admin mana-mana outlet); grant tulis terus pada `categories` dicabut;
  log kekal `category_audit`. Jenis = gabungan penanda: sales / income / non_profit_in (Masuk), expense / non_profit_out (Keluar). Tukar nama: FK
  `transactions_category_type_fk` jadi `ON UPDATE CASCADE` (setiap transaksi direkod `transaction_audit`) + `pos_shift_moves.category` dikemas kini
  (kalau tidak tutup shift gagal). Padam hanya kalau tiada transaksi & tiada cash out menunggu; kalau dipakai = sembunyi (`categories.active`, hilang dari
  Key In/borang ubah/cash out POS, kekal dalam Rekod & laporan). DIKUNCI: `Jualan POS`, `Refund POS`, `Staff Wages` (kod POS/gaji tulis nama itu; juga
  dalam `category_locked()` DAN `LOCKED_*` di kategori.js, ubah kedua-dua). Masuk/Keluar tak boleh ditukar. Cache senarai kategori Rekod/Laporan
  dikosongkan melalui event `bp:categories`. App tahan DB lama (lajur `active` dicuba dulu, jatuh balik). Ujian tempatan 0 gagal (+ mutasi 4 gagal).
  **Aktif di production 30 Nov** (`20261130_fasa31_urus_kategori.sql`, dijalankan pengguna; disahkan: lajur `active`, FK `ON UPDATE CASCADE`, 6 fungsi `category_*`/`can_manage_categories` (anon tiada akses), `category_audit`, grant tulis `categories` = tiada; ujian production 30 Nov: 0 gagal; 27 kategori sedia ada, semua aktif).
- **Fasa 32: Diskaun POS ikut bil (30 Nov, keputusan pengguna)**: satu diskaun setiap bil, RM atau %, semua staf boleh beri tetapi SEBAB WAJIB (maks 100 aksara) dan
  siapa yang beri direkod; tiada had peratus untuk staf; Rekod kekal satu transaksi jumlah bersih (keterangan tambah " · Diskaun RM x"). `pos_orders` tambah
  `subtotal`, `discount_type` ('rm'/'peratus'), `discount_value`, `discount_amount`, `discount_reason`, `discount_by` (tiada grant tulis; hanya `pos_pay_order` mengisi).
  `pos_pay_order(order, kaedah, tunai, jenis, nilai, sebab)` (3 parameter lama masih jalan): DB kira `total = subtotal - diskaun`; diskaun mesti > 0 dan < subtotal
  (bil percuma = batalkan bil). Peratus dibundar ke sen (separuh ke atas), `floor((2*sub*v+10000)/20000)` dalam sen di tablet = `round()` di DB. **Refund bil berdiskaun
  ikut KADAR** (jumlah dibayar / subtotal, bukan harga penuh item) dan refund yang menghabiskan semua item menutup baki tepat (jumlah refund = jumlah dibayar, 0 sen
  tertinggal); anggaran di `refund.js` mesti sama dengan `pos_refund_order`. Jangkaan laci / `pos_void_order` tak berubah (guna `total` yang sudah bersih).
  App: butang "+ Discount" di skrin bayar (`#discBox`), resit tambah Subtotal + Discount, Today papar diskaun + sebab, Today/Summary ada kotak "Discounts given".
  App tahan DB lama (`st.hasDiscount`; butang disembunyi dan tiada parameter diskaun dihantar sebelum migration). Kaedah ujian migration baharu (lihat bawah):
  `supabase/tests/20261130_fasa32_ujian.sql` 0 gagal tempatan (+ ujian mutasi: 5 daripada 7 mutasi ditangkap terus; 2 lagi (sebab wajib, diskaun >= bil) dilindungi dua lapis, kekangan DB menolak walaupun fungsi dilumpuhkan, dan ujian menangkap bila kedua-dua lapis dibuang), UI Playwright 47/47.
  **Aktif di production 30 Nov** (`20261130_fasa32_diskaun_pos.sql`, dijalankan pengguna; disahkan: 6 lajur baru, 2 kekangan, satu `pos_pay_order` (6 parameter) dengan `anon` tiada akses, `pos_post_shift` kekal dalaman; ujian production 30 Nov: 0 gagal, rollback bersih). Belum ada: laporan shift tak papar jumlah diskaun, caj servis / SST.
- **Fasa 35: butang diskaun tetap (1 Dis, permintaan pengguna: "diskaun kena taip + sebab wajib setiap kali lecehkan peniaga; buat butang kekal macam add-on, contoh Diskaun student -RM2"; lanjutan: "boleh diset, bukan tetap di semua UI")**:
  `20261201_fasa35_butang_diskaun_pos.sql` (**aktif di production 1 Dis**: dijalankan pengguna; disahkan: lajur + kekangan + fungsi `pos_discount_presets_ok` (`anon` tiada akses), 1 baris `pos_settings` sedia ada kekal `[]`; ujian production 1 Dis: 0 gagal, rollback bersih, tiada data palsu tinggal). `pos_settings.discount_presets` jsonb (senarai `{name, type 'rm'|'peratus', value}`, maks 10 setiap outlet,
  dikawal `pos_discount_presets_ok()` melalui kekangan). Tiada polisi baru: polisi `pos_settings` sedia ada (baca = staf POS outlet, tulis = owner/admin). Database TIDAK percaya butang: `pos_pay_order` masih
  sahkan diskaun (> 0, < subtotal, sebab wajib) dan rekod siapa yang beri; butang hanya mengisi borang diskaun di tablet (jenis + nilai + sebab = nama butang). Editor: BizProfit Menu → POS (kaunter) →
  tetapan → Discount buttons (`app/js/pages/pos.js`; baris kosong dibuang, separuh siap ditolak). POS skrin bayar: baris butang di atas "+ Discount" (`discountPresets()`, `paintPresets()`, `clearDiscount()` dalam `pos/js/app.js`);
  tekan = isi + aktif, tekan semula = buang, ubah tangan = butang tak lagi aktif, tekan butang lain = tukar terus. Senarai ikut `st.settings` jadi masuk snapshot offline tanpa kerja tambahan. App tahan DB lama:
  lajur dicuba dulu (`select discount_presets`), tiada lajur = editor disembunyi dan simpan tetapan tak bawa lajur itu; POS tanpa butang = rupa lama. Ujian: `supabase/tests/20261201_fasa35_ujian.sql` 0 gagal tempatan
  (+ 2 mutasi tertangkap: 11 gagal), `tests/pos-discount-presets.test.js` (POS + editor, 5 mutasi tertangkap), `tests/pos-discount-ui.test.js` kekal lulus. Cache: `app/sw.js` v70, `pos/sw.js` v8.
- **POS rupa baharu + 5 tema (30 Nov, keputusan pengguna; terus kod, belum diuji di tablet sebenar)**: susun atur konsep "B": rel kategori gelap di kiri (jalur warna
  kategori), grid menu padat (`--cols-min`), troli kanan, butang bayar besar; phone (<=820px) kembali ke pil kategori melintang. Lalai = **Cream & Green**
  (krim, tile putih + jalur warna atas, tepi kekunci 3D, Poppins, padat). 4 gabungan lain pilihan di POS menu ☰ → Look: Warm Kopitiam, Clean & Modern,
  Colour Keys, Night Counter (gelap = rupa lama). Butang ☾/☀ di bar atas togol cepat cerah/gelap. Tema disimpan **pada peranti** (`localStorage bp.pos.theme`),
  bukan database. Semua gaya melalui pembolehubah CSS + blok `html[data-theme]` di hujung `pos/pos.css`; `pos/js/theme.js` (`THEMES`) pilih tema dan
  skrip kecil di `<head>` `pos/index.html` (regex id) elak kelipan: tambah/buang tema = ubah ketiga-tiga. Font Poppins/Nunito/Inter/Manrope dari Google
  Fonts (jatuh balik ke font sistem); **perlu masuk cache bila Offline POS dibuat**. Jangan guna warna terus (#hex) dalam CSS/JS POS, guna pembolehubah.
- **POS pilih outlet (30 Nov, laporan pengguna: buka POS dari amirfood, keluar Lubok Sarapan)**: BUKAN bocor antara syarikat (disahkan di production: satu `business_id`
  dengan 3 outlet; menyamar setiap akaun: owner nampak 3 outlet, admin/manager/staff nampak outlet sendiri sahaja, menu/order Lubok tak nampak pada outlet lain). Puncanya: POS
  "mengingat" outlet terakhir dalam `localStorage` dan tak ikut outlet BizProfit. Kini: akaun satu outlet = terkunci; pautan Menu → POS bawa `?outlet=` (dibuang dari URL selepas guna);
  tanpa itu akaun berbilang outlet (owner) WAJIB pilih, pilihan hanya untuk sesi pelayar itu (`sessionStorage`). Nama outlet di bar atas lebih jelas. Cadangan kepada pengguna:
  tablet kaunter guna akaun admin/staff outlet itu, bukan owner.
- **POS bahasa dalam dialog (30 Nov)**: dialog Edit menu / pilih item / refund dibina melalui JS sekali dengan teks `t()` waktu itu, jadi tukar bahasa selepas POS dibuka
  tinggalkan teks tetap dalam bahasa lama. Kini dibina melalui `inject(owner, html)` (`pos/js/inject.js`) dan `setupDialogs()` dalam `app.js` dipanggil semula bila bahasa bertukar.
  Dialog baharu yang dibina melalui JS: guna `inject()` dan daftar dalam `setupDialogs()`. Tukar bahasa di tab/app lain TIDAK terus sampai ke POS yang sedang terbuka (muat semula POS).
- **POS Edit menu: kategori tak boleh ditambah di phone (30 Nov, laporan pengguna)**: dalam mod edit pil kategori `touch-action: none` (boleh diseret) jadi baris tak boleh digeser dan "+ Category" di hujung tersorok.
  Kini "+ Category" di DEPAN senarai, baris kategori di phone dilipat ke baris baru dalam mod edit, pil lebih kecil di tablet; chip bar atas `nowrap` + boleh lipat (☰ tak terpotong).
- **POS Add-on "pilih satu sahaja" (30 Nov, laporan pengguna)**: "Pilih satu (harga penuh)" (`menu_variants`) WAJIB dipilih, dikuatkuasa di app DAN trigger `pos_items_before_write`
  (menolak order jika menu ada pilihan tersedia tapi `variant_id` kosong). Pengguna mahu pilihan bebas tapi satu sahaja: Edit menu → bahagian Add-on ada suis "Customers can pick only one"
  (`menu_modifier_groups.multi=false`, `required=false`; DB sedia tolak >1 pilihan untuk kumpulan `multi=false`), tanpa migration. Item sheet papar "Pilih satu (tak wajib)"; tekan pilihan lain
  menggantikan, tekan semula membatalkan. Pilihan harga penuh kekal WAJIB (pengguna sahkan 30 Nov: Teh O panas / ais memang harga berbeza). Draf migration "tak wajib" (suis `menu_items.variant_required`, diuji tempatan 11/11) TIDAK dipakai dan tak dalam repo.
- **POS menu tanpa harga asas, harga dari add-on (30 Nov, laporan pengguna)**: Edit menu dulu menolak simpan kalau ruang Harga kosong dan tiada "Pilih satu". Kini menu BOLEH disimpan dengan harga RM0
  selagi ada sekurang-kurangnya satu add-on tersedia (DB sudah benarkan `selling_price >= 0` dan `unit_price >= 0`: tiada migration). POS muat menu `selling_price >= 0` dan menapis di app: RM0 hanya dipapar
  kalau ada add-on tersedia (`hasAddonPrice`); menu RM0 tanpa add-on (cth. dari Food Cost) kekal tersorok. Grid papar "dari RM x" (add-on termurah). Item sheet: add-on jadi WAJIB (sekurang-kurangnya satu) bila
  harga asas RM0, butang Tambah dikunci "Pilih add-on dulu". Kekangan ini di app sahaja; trigger DB tak menolak item RM0 tanpa add-on (jumlah RM0 tak berbahaya, tapi jangan andaikan DB menjamin).
- **Ralat dalam dialog tak nampak + harga add-on wajib (30 Nov, laporan pengguna: "tak boleh simpan, pepijat")**: `toast()` ialah elemen biasa, manakala `<dialog>.showModal()` duduk di "top layer", jadi SEMUA mesej
  ralat/berjaya yang dicetuskan semasa dialog modal terbuka tersembunyi di belakangnya (pengguna nampak "Simpan tak buat apa-apa"). `toast()` dalam `app/js/ui.js` kini naik ke top layer (Popover API, `popover="manual"`,
  jatuh balik ke toast biasa); CSS `.toast[popover]` + `pointer-events: none` (toast tak halang butang). Juga: harga add-on kosong = RM0 (tak wajib), hanya harga negatif ditolak; ralat "Pilih satu" sebut nama baris
  dan fokus ke ruang harga. Dialog baharu: tak perlu apa-apa, toast sudah di atasnya.
- **Offline POS Bahagian A (1 Dis, keputusan pengguna dalam `docs/POS_OFFLINE.md`)**: POS boleh dibuka dan dimuat tanpa internet (service worker `pos/sw.js` + gambaran akaun/data outlet dalam `localStorage`
  `bp.pos.snap.*` melalui `pos/js/offline.js`). Tanpa talian: menu + troli jalan, chip "Offline", sambung semula automatik; Bayar, simpan/batal bil, bil terbuka, Today, Summary, edit menu, shift disekat
  (`needOnline()`). **Bahagian B (1 Dis, app siap)**: bil terbuka + bayar tanpa talian disimpan dalam IndexedDB (`pos/js/outbox.js`), dihantar bila talian kembali (`syncOutbox`), resit offline tanpa nombor order, had 24 jam,
  tutup shift/log keluar disekat selagi ada yang belum dihantar, ditolak pelayan = kekal dengan sebab (dialog "Unsent sales": Retry / Send anyway untuk owner/admin). Bayar offline perlukan **migration Fasa 33**
  (`20261201_fasa33_bayar_offline_pos.sql`: `pos_pay_order_offline` = pembalut `pos_pay_order` + masa bayar sebenar + semakan jumlah; `pos_offline_ready`), diuji tempatan 0 gagal + 8 mutasi; **aktif di production 1 Dis** (disahkan, bayar offline terbukti di phone pengguna). Tanpa migration: simpan bil offline jalan, bayar offline dimatikan (`st.hasOfflinePay`). Ujian: `tests/pos-offline-sale.test.js`. Bahagian C: skrin semak sudah ada, **ujian kiraan rawak SIAP** (`pos/js/calc.js` = kiraan jumlah tablet, diuji lawan `pos_pay_order` melalui `tests/pos-calc-random.test.js`: 1500 bil, 0 beza, 7/8 mutasi ditangkap; ubah kiraan di calc.js atau DB = ubah dua-dua, jalankan ujian); tinggal ujian di kedai dengan printer. Nombor fasa seterusnya: 35.
- **Fasa 34: Rekod = satu baris setiap kaedah bayaran (1 Dis, keputusan pengguna: "1 transaction je, bukan banyak-banyak")**: `20261201_fasa34_satu_rekod_setiap_kaedah.sql`. Bila shift ditutup `pos_post_shift` gabung order dibayar
  jadi SATU transaksi "Jualan POS" bagi setiap (tarikh bayar KL + kaedah bayar) dalam shift (contoh tunai + QR = 2 baris; shift lepas tengah malam = satu baris setiap hari). Keterangan "Jualan POS · Shift 08:34-16:20", rujukan `POS-<8 aksara id shift>`,
  created_by = orang tutup shift; tiada nota per order (diskaun/refund kekal pada `pos_orders`/`pos_refunds`). `pos_orders.transaction_id` kini ramai-ke-satu. `pos_void_order` selepas tutup: kalau transaksi dikongsi, TOLAK jumlah order itu (audit Fasa 9 rekod 'ubah'); order terakhir = padam baris;
  `pos_transactions_guard` benarkan kurangkan jumlah HANYA melalui bendera `bizprofit.pos_batal`. Refund selepas tutup kekal baris Out berasingan. Baris lama (satu order satu transaksi, Fasa 30-33) tak disentuh. Ujian tempatan `supabase/tests/20261201_fasa34_ujian.sql` 0 gagal + 6 mutasi ditangkap;
  semakan baris Rekod per-order dalam ujian Fasa 30/32/33 dikemas kini (kini 0 gagal). **Aktif di production 1 Dis** (dijalankan pengguna; disahkan: `pos_post_shift` ada `group by d, payment_method`, `pos_void_order` ada `v_others`, guard ada pengecualian kurang jumlah, `anon` tiada akses; ujian production DILANGKAU atas keputusan pengguna: "aku percaya"; 3 baris lama kekal). Tiada perubahan app (teks "ditambah ke Rekod bila shift ditutup" masih betul).
- **Audit POS 1 Dis (keputusan pengguna: terus ke `main`)**: `app/sw.js` dulu padam SEMUA cache selain miliknya, termasuk `bizprofit-pos-*` (cache dikongsi satu origin), jadi
  setiap kali versi app dinaikkan, POS offline rosak senyap. Kini hanya padam `bizprofit-app-*` lama. Bayar: selepas `pos_pay_order` berjaya, kegagalan ambil resit/cetak TIDAK
  lagi dipapar "Payment not completed" (troli dikosongkan dulu; "Print again" ambil resit semula). Cetak: chunk gagal menyambung dari bait terakhir (bukan hantar semula dari awal).
  Log keluar BizProfit juga padam `bp.pos.snap.*` (`clearPosSnapshots` dalam `session.js`). Ujian: `tests/` (cara jalan dalam kepala setiap fail); ujian mutasi: semua gagal pada kod lama.
  Baki audit yang SENGAJA tak disentuh: Offline POS B/C, pilihan characteristic BLE (`printer.js`), lebar 32 aksara, bundle supabase-js tempatan (buat bersama APK).
- **POS butang Back + troli phone (1 Dis, laporan pengguna dengan video)**: POS tak pernah guna `history`, jadi Back di phone terus keluar dari POS. Kini `pos/js/backstack.js`
  (`pushLayer`/`dropLayer`): troli phone (<=820px) dan tab selain Order masing-masing satu lapisan; Back menutupnya dulu. `<dialog>` TIDAK dimasukkan (Chrome Android 120+ tutup sendiri;
  belum disahkan di tablet pengguna). Troli phone dulu `top: 64px` sedangkan bar atas lebih tinggi (chip dilipat), jadi chip Shift/Edit menu masih boleh ditekan di belakang troli; kini `inset: 0`.
  Ujian F–I dalam `tests/pos-pay-logout.test.js` (gagal pada kod lama). Lapisan baharu (cth. panel skrin penuh): guna `pushLayer`/`dropLayer`, jangan tolak sejarah sendiri.
- **POS butang "Open cash drawer" (2 Dis, laporan pengguna: "takde butang open cash drawer")**: menu ☰ -> Open cash drawer (`#openDrawer`, `pos/js/app.js`), hantar `ESC p` pin 2 + pin 5 melalui printer (`printer.escpos().drawer()`), TIADA rekod di pangkalan data (tanpa migration).
  **Manager ke atas sahaja** (`session.isManagerUp`; staf biasa tak nampak) kerana "no sale" tak meninggalkan jejak; kalau pengguna mahu staf boleh juga, ubah satu baris `hidden` (dan pertimbang log audit = migration, perlu izin). Laci tak buka kalau printer belum bersambung (toast ralat). Ujian `tests/pos-open-drawer.test.js` (5 kes, 3 mutasi tertangkap).
  Cache: `app/sw.js` v72, `pos/sw.js` v10. Belum diuji di Z58-III sebenar (laci DK masih belum disahkan, lihat bahagian "Perlu disahkan").
- **Jualan POS ikut tarikh di back office (2 Dis, permintaan pengguna: "summary POS hanya 1 hari, buat dalam app siap kalendar untuk pilih")**: halaman `#/jualanpos` (`app/js/pages/jualanpos.js`, Menu → Tools → "POS sales", owner/admin sahaja, `tab: false`).
  Pemilih tarikh = kawalan `datenav` + dialog julat Laporan (pratetap Hari ini/Semalam/Minggu/Bulan/7 & 30 hari + kalendar `<input type=date>` From/To, maks 120 hari, tak boleh masa depan). Sumber SAMA dengan tab Summary POS (`pos_orders` dibayar + `pos_order_items` + `pos_refunds`, ikut `paid_at` waktu KL),
  mengikut outlet global app (All outlets = jumlah semua + tab Outlet). Tab: Day (julat >1 hari), Category, Item, Payment, Staff. **Hanya owner/admin kerana RLS `baca order pos` memberi manager order HARI INI sahaja** (data tarikh lama separuh = memperdaya); tiada migration. Tahan DB lama (lajur `discount_amount` dicuba dulu, `pos_refunds` gagal = tile refund disembunyi).
  Ujian `tests/app-jualanpos.test.js` (14 kes, pangkalan data palsu yang menapis seperti PostgREST; 6 mutasi tertangkap). Cache `app/sw.js` v73. Belum dilihat pengguna dengan data sebenar. Pilihan lanjutan jika diminta: eksport CSV, buka manager (perlu migration RLS), senarai order bagi satu hari.
- **APK Android (1 Dis, keputusan pengguna: domain sendiri, DUA APK, pasang terus dulu, Play Store kemudian)**: TWA (bukan Capacitor: Web Bluetooth printer hanya dalam Chrome). `android/build.js` + `bizprofit.json`/`pos.json`,
  panduan penuh `android/README.md`. APK v1.0.0 (versionCode 1) dibina 1 Dis menunjuk `amirluqman1.github.io/bizprofit-pro-mvp/` (bar URL kecil sebab domain belum disahkan), minSdk 24, target 36. Satu kunci untuk kedua-dua,
  alias `bizprofit`, SHA-256 `B4:1D:C9:...:84:04`; fail kunci + kata laluan dihantar kepada pengguna, juga di `/var/tmp/twa/keys/` sandbox (hilang bila container ditutup). Sandbox perlukan host `dl.google.com` (sudah dibenarkan).
  Seterusnya: pengguna beli domain → `.nojekyll` + `.well-known/assetlinks.json`, Pages custom domain, Supabase URL, bina semula v1.0.1 (lihat README). Belum diuji di peranti sebenar (printer BLE dalam TWA perlu disahkan).
- **Menu dikemas (28 Nov)**: kad akaun satu baris, Outlet & Akaun pengguna boleh dilipat, tajuk kumpulan Business/Tools/Settings.

### Perlu disahkan pengguna (belum diuji dengan login sebenar)
- Fasa 31 (selepas dijalankan): Menu → Categories: tambah 'Kopi', tukar nama satu kategori yang dah dipakai (semak Rekod lama ikut nama baru), sembunyi (hilang dari Key In), padam yang tak dipakai; kategori POS/Gaji dikunci.
- POS Fasa 30 (selepas dijalankan): bayar order, Rekod TIADA jualan; tutup shift, Rekod ada satu transaksi setiap order + cash out; refund sebelum tutup (jumlah bersih), tutup paksa oleh owner/admin.
- POS Fasa 35 (migration sudah aktif; tinggal uji di app sebenar): Menu → POS (kaunter) → Discount buttons, tambah "Student" RM 2 + simpan; di POS bayar bil, tekan butang itu (jumlah turun RM2, sebab terisi), bayar, semak resit + Today papar sebab "Student"; staf biasa nampak butang tapi tak boleh ubah senarai.
- POS Fasa 32: bayar bil dengan diskaun RM dan % (sebab wajib), semak resit tercetak (Subtotal, Discount, TOTAL), Today papar diskaun, tutup shift lalu semak Rekod (jumlah bersih + nota "Diskaun RM x"), refund satu item bil berdiskaun (jumlah ikut kadar), laci tunai betul.
- POS rupa baharu: buka di tablet sebenar (landscape), cuba 5 tema + togol ☾/☀, semak dialog bayar, Edit menu, Today, shift & resit di tema cerah, dan tulisan tak terlalu kecil di kaunter.
- POS Fasa 29: dua akaun staff (S1 bayar, S2 tak nampak order S1 di Today), manager nampak semua + tab Summary, bil dibuka semalam & dibayar hari ini muncul.
- POS Fasa 28: setup Nasi Lemak (pilihan + add-on) di Edit menu, order melalui skrin penuh, semak resit & slip dapur.
- POS modifier & refund: buat kumpulan wajib + extra, order & semak resit/slip dapur; refund tunai (laci terbuka, "Refund POS" di Rekod,
  jangkaan laci betul semasa tutup shift) dan refund QR.
- POS: setup menu di #/pos, buat order sebenar, cetak resit, semak "Jualan POS" di Rekod, bil terbuka, batal.
  Semak juga sama ada printer bersambung sendiri bila POS dibuka semula (`navigator.bluetooth.getDevices`).
  **Printer sambung semula automatik (2 Dis, aduan pengguna: printer kena sambung semula setiap kali POS ditutup, kelam-kabut waktu ramai; terus ke `main`)**:
  `printer.js` ingat id printer terakhir (`bp.pos.printer`), `start()` sambung semula bila POS dibuka, cuba lagi sendiri bila terputus
  (jeda 1s→15s, maks 12 kali; sambung lagi bila skrin kelihatan atau masa cetak), setiap percubaan ada had masa 8s (cetak 6s), panggilan serentak
  kongsi satu percubaan, cetak terputus di tengah disambung semula dari bait terakhir. Butang Printer: tekan 1 sambung semula tanpa senarai pilih,
  tekan 2 buka senarai pilih. Ujian: `tests/pos-printer.test.mjs` (unit), `tests/pos-printer-reconnect.test.js` (UI). Cache POS v11.
  **DISAHKAN GAGAL di tablet sebenar (pengguna, 2 Dis)**: selepas POS ditutup & dibuka semula printer tetap putus, sebab `navigator.bluetooth.getDevices()` DIMATIKAN lalai di Chrome Android
  (caniuse: "disabled by default"; perlu `chrome://flags` → Experimental Web Platform features). Jadi sambung senyap selepas POS dibuka TIDAK mungkin tanpa flag; sambung semula/auto-retry hanya berjaya
  selagi POS TIDAK ditutup. Penyelesaian tanpa flag: sentuhan PERTAMA pada skrin (sekali setiap POS dibuka, hanya bila printer pernah disambung & `getDevices` tiada) buka senarai pilih ditapis nama printer
  terakhir (`choose({ remembered: true })`, `canReconnect()`), peniaga tekan satu baris. Penyelesaian bebas sentuhan = APK natif pegang sambungan BLE: SUDAH dibina 2 Dis untuk POS (lihat A1 item 2), belum diuji di peranti. Ujian UI D.
  Semasa ditulis: 0 order POS, 0 menu berkategori di production.
- Gaji: "Jika tidak hadir" di Staf, dan angka Gaji untuk "Minggu ini" (pekerja bulanan).
- Gaji Fasa 20: bayar satu slip sebenar (owner), manager nampak "Simpan draf" sahaja, sebab elaun tercetak dalam PDF.
- POS edit menu: uji seret ⠿ dengan jari di tablet sebenar (Playwright hanya uji dengan tetikus).
- POS shift: buka shift, jual tunai/QR, cash out (semak masuk Rekod), cash in, tutup shift (kiraan buta), laporan dicetak.
- POS laci duit: uji di `pos/uji-printer.html` (butang 4) dan bayar tunai sebenar. Belum disahkan Z58-III ada port DK.
- Supabase → Authentication: benarkan sign-up + Redirect URL `https://amirluqman1.github.io/bizprofit-pro-mvp/`.

### Seterusnya (ikut keutamaan; tanya pengguna dahulu sebelum mula)
**POS: ikut `docs/POS_PELAN.md`** (P1–P8, susunan ikut kebergantungan; satu fasa satu PR; pengguna uji di kedai
antara fasa; tanya soalan "Perlu ditanya" di awal setiap fasa). Item POS di bawah sudah dimasukkan ke pelan itu.
1. **Maklum balas ujian POS sebenar** → baiki apa yang pengguna jumpa.
2. **Rekod: paparan ringkasan harian jualan POS** (On/Off, paparan sahaja; data kekal 1 order = 1 transaksi).
   Pengguna kata "jawab nanti".
3. **Peranan selepas POS jalan** (keputusan pengguna): BizProfit = back office owner + admin (manager tak
   disarankan); Key In di BizProfit untuk manager ke atas sahaja (buang Key In staff HANYA selepas POS dipakai);
   Pro = maksimum 2 admin seoutlet, lebih perlu pakej lain. Perlu migration (sekarang `plan_limits` Pro = 10 akaun
   staf, kira semua peranan) + kemas kini `plan.js` + README jadual peranan.
4. **Offline POS** (WAJIB sebelum jual; pelan + keputusan dalam `docs/POS_OFFLINE.md`): A siap; B app siap, Fasa 33 aktif; bayar offline terbukti di phone; Bahagian C app siap (ujian kiraan rawak 0 beza); tinggal ujian di kedai dengan printer.
5. **Had pakej POS**: pengguna kata tunggu SaaS lengkap. Nota: `menu_items` tambah/ubah dikunci Pro ke atas (Fasa 12).
6. POS kemudian: caj servis / SST (diskaun siap Fasa 32), skrin dapur (tablet kedua, ganti slip dapur), PIN tukar staf,
   tolak stok automatik ikut `menu_ingredients`, e-Invois (bawah RM3 juta setahun dikecualikan mulai
   1 Sep 2026 menurut sumber sekunder; sahkan di laman LHDN).
7. **Baki kritik app (dari audit 26 Nov)**:
   - (Pengguna 28 Nov: "takde masalah, biar dulu" untuk dua ini; simpan, jangan mula tanpa tanya.)
     Stok: `stok.js` simpan nilai mutlak `current_qty` → dua phone serentak boleh hilang satu kiraan.
     Cadangan: RPC `adjust_stock(id, delta)`.
     Key In tiada simpanan offline / boleh rekod berganda bila line lemah (guna ID dijana klien macam POS).
   - Ujian Fasa 15 belum dijalankan; staging kosong; tiada CI untuk ujian DB.
   - Kod wang bercampur (`cents()` dalam pekerja.js, `sen()` dalam format.js, `Math.round(x*100)` di rekod.js).
   - `pekerja.js` besar (~900 baris): pertimbang pecahkan bahagian gaji.
- Fasa 14 (off day, elaun/potongan tetap, advance ansuran): draf lama, belum di repo; nombor fasa seterusnya 36.

### Nota kerja untuk sesi baru
**SAMBUNG DI SINI (dikemas kini 2 Dis lewat malam; baca A1 dahulu):**
A0. **JENAMA DIPUTUSKAN: "OutletCFO" (pengguna, 2 Dis; jangan tanya nama semula).** Dipilih selepas semakan: domain `outletcfo.app` kosong (RDAP), carian web tiada produk sama nama,
   `@outletcfo` di Instagram kosong (pengguna sahkan). Ditolak: ProfitWise (ada app iOS konsep sama), MarginHQ (bayang MarginEdge), BizLedger (ada app sama konsep + iBizLedger), OutletIQ (bersih tapi tak sebut kewangan).
   Risiko diketahui: "CFO" dipakai produk lain (CFO Cash, YourCFO, CFOly); "outlet" sering muncul sebagai kedai pakaian di media sosial (cari susah). TRADEMARK MyIPO (kelas 9 & 42) BELUM disemak, pengguna kena buat sendiri.
   **Sudah dibuat (2 Dis, branch kerja, belum merge ke `main`)**: semua teks paparan "BizProfit (Pro)" jadi "OutletCFO" / "OutletCFO POS" (tajuk, manifest, `i18n-ms.js` EN+BM, resit POS, PDF slip & P&L, mesej jemputan,
   README, komen), `packageId` APK jadi `com.outletcfo.app` / `com.outletcfo.pos` (APK lama v1.0.0 `com.bizprofitpro.*` ialah app berasingan di peranti), cache `bizprofit-app-v71` + `bizprofit-pos-v9`.
   **Sengaja kekal**: nama dalaman `bizprofit-*` (cache), kunci `bp.*`, sesi `sb-...`, alias kunci APK `bizprofit`, nama fail `android/bizprofit.json`, nama repo/URL Pages. Ujian POS lulus; log masuk app + POS diperiksa visual pada 375px.
   **Tinggal**: lihat A1 (domain sudah dibeli). Nama "BizProfit" dalam `design/` dan `docs/` tak ditukar (konsep lama).
A1. **DOMAIN `outletcfo.app` (2 Dis, dibuat bersama pengguna di phone; PENGGUNA BARU PADA DOMAIN: bimbing SATU langkah satu masa, minta screenshot, jangan beri 3 langkah serentak)**:
   - **Dibeli** di Cloudflare Registrar (USD 8.86, sah hingga Dis 2027, auto-renew On, WHOIS privacy/redaction On, akaun Individual). Pemilik = pengguna; sahkan emel pendaftar kalau diminta (15 hari).
   - **Keputusan: akar domain** (`https://outletcfo.app/app/` dan `/pos/`), bukan subdomain. Satu domain untuk dua APK.
   - **DNS di Cloudflare (disemak: 5 rekod, semua "DNS only" awan KELABU)**: 4 rekod `A` nama `@` ke `185.199.108.153`, `.109.153`, `.110.153`, `.111.153` (nombor rasmi GitHub Pages) + `CNAME` `www` -> `amirluqman1.github.io`.
     **JANGAN tukar ke "Proxied" (oren)**: halang GitHub keluarkan sijil HTTPS. Amaran oren Cloudflare "Proxying is required..." sengaja diabaikan.
   - **GitHub Pages**: Custom domain `outletcfo.app` disimpan, DNS check successful, **"Enforce HTTPS" sudah ditick (2 Dis)**. GitHub tambah commit `Create CNAME` (fail `CNAME`, jangan padam).
   - **STATUS 2 Dis lewat malam: SIAP & DISAHKAN pengguna**: `https://outletcfo.app/app/` dan `/pos/` terbuka dengan HTTPS; log masuk di domain baru berjaya dan data (Home, Rekod) keluar betul.
     **Supabase Auth sudah ditukar oleh pengguna**: Site URL = `https://outletcfo.app/app/`; Redirect URLs = `https://outletcfo.app/**` + yang lama `https://amirluqman1.github.io/bizprofit-pro-mvp/**` (dikekalkan sementara). App jana pautan emel guna `location.origin + location.pathname` (tiada URL mutlak dalam kod).
     **Repo di `main`**: README ke domain baru, `android/bizprofit.json` + `pos.json` (`host` `outletcfo.app`, `basePath` "", versionCode 2 / 1.0.1), `.nojekyll`, `.well-known/assetlinks.json` (cap jari awam dalam `android/README.md`, untuk `com.outletcfo.app` dan `.pos`).
   - **Had sandbox**: tak boleh semak DNS/laman `outletcfo.app` (DNS sandbox hanya host dibenarkan) dan tak boleh baca/ubah API Pages (proksi 403). Pengguna sahaja buat tetapan Pages / Supabase / Cloudflare di dashboard (phone, satu langkah satu masa).
   - **TINGGAL**:
     1. Sahkan `https://outletcfo.app/.well-known/assetlinks.json` boleh dibuka (minta pengguna buka; patut keluar JSON dengan dua pakej).
     2. **APK DIBINA 2 Dis (keputusan pengguna: kunci C + app natif untuk POS)**: `com.outletcfo.pos` = **Capacitor natif** (`android/native/`, `build.mjs`, plugin `@capacitor-community/bluetooth-le`) kerana Chrome Android tak boleh sambung semula printer tanpa sentuhan
        (pengguna uji flag Experimental Web Platform features: TIDAK jalan); `com.outletcfo.app` = **TWA** (muat turun PDF slip/P&L perlukan enjin Chrome, WebView natif tak kendali muat turun `blob:`). Kedua-dua v1.0.1 (versionCode 2), bertandatangan kunci BARU
        (alias `outletcfo`, SHA-256 `75:E9:77:3D:...:0E:29:D2`, sah hingga 2054; `.jks` + kata laluan DIHANTAR kepada pengguna 2 Dis, salinan `/var/tmp/outletcfo-keys/` hilang bila container ditutup; `.well-known/assetlinks.json` sudah dikemas kini untuk kunci ini).
        Cara bina dan perangkap (429 Maven Central, `ASSET_BASE`, JDK 21, SDK 36) dalam `android/README.md`. Bahagian web: `pos/js/printer-native.js` (penyesuai bentuk Web Bluetooth di atas jambatan Capacitor), `tests/pos-native-printer.test.js` (7 kes, mutasi tertangkap).
        **DISAHKAN pengguna di peranti (2 Dis)**: TWA back office tiada bar URL (selepas `assetlinks.json` baru live + nyahpasang/pasang semula); POS natif berjalan (jambatan Capacitor berfungsi untuk `server.url`); **printer auto-sambung selepas app ditutup dan dibuka semula**.
        POS dulu dilukis di bawah bar status (kepala bertindih jam): punca `viewport-fit=cover` dalam `pos/index.html` (Capacitor serah urusan inset kepada halaman); dibuang (`205b940`, cache POS v14), BELUM disahkan pengguna.
        **BELUM diuji di peranti**: (c) offline POS / service worker dalam WebView (buka app tanpa internet selepas pernah dibuka), (d) butang Open cash drawer + laci tunai, Back, kebenaran Bluetooth kali pertama, (e) kepala POS tak lagi bertindih bar status dan jalur belakang bar status (warna tetingkap putih/hitam, kosmetik; baiki dengan `android:windowBackground` dalam `build.mjs` + APK baru).
        Kalau (a) atau (c) gagal: pilihan cadangan = bundel fail POS dalam APK (kemas kini POS perlukan APK baru). APK lama v1.0.0 `com.bizprofitpro.*` ialah app berasingan; nyahpasang. Storan WebView berasingan daripada Chrome: log masuk semula, bil offline belum dihantar di Chrome tak berpindah.
     2b. **Halaman muat turun APK (2 Dis, pilihan pengguna "Cara 2")**: `https://outletcfo.app/download/` (`download/index.html` + `outletcfo-pos.apk` + `outletcfo-backoffice.apk` + `apk.json`). AWAM (pengguna dimaklumkan). Kemas kini: `node android/publish-download.mjs <pos.apk> <backoffice.apk> <versi>` kemudian commit + push `main` (lihat `android/README.md`). Pasang di tablet lain: log masuk akaun admin/staf outlet itu (bukan owner), sambung printer sekali.
     3. Bila semua pengguna dah pindah ke domain baru: buang Redirect URL lama `github.io` di Supabase (pilihan).
     4. Kemas kini maskot/tutorial (nota D) ikut jenama baru, kemudian.
   - **Handle `@outletcfo` sudah didaftar pengguna (2 Dis)**. **Belum dibuat**: trademark MyIPO TIDAK disemak (pengguna pilih teruskan, 2 Dis: "dah guna url outletcfo takde orang pakai"); emel jenama (cth. `hello@outletcfo.app`) tak perlu sekarang (registrant guna Gmail akaun Cloudflare, jangan guna emel di domain sama untuk registrant).
A. **TUKAR JENAMA (keputusan pengguna: nama "BizProfit Pro" mesti DITUKAR, mahu bunyi PROFESIONAL + domain `.app`)**. Sebab: `bizprofitpro.com` milik syarikat lain
   yang aktif (perunding "exit strategy" bisnes kecil, luar negara, logo "biz profit PRO"). Pengguna TOLAK nama santai (Untungla/Larisla). Senarai pendek (semakan RDAP 1 Dis,
   `.app` KOSONG + carian web tiada produk sama): **Hidang** (`hidang.app`, cadangan Claude; `hidangpro.app` juga kosong), **OutletDesk** (`outletdesk.app`), **Dulang** (`dulang.app`),
   TillDesk (`tilldesk.app`). ELAK nama "Kedai..." (KedaiPOS, Kedai.ai wujud) dan "Kira..." (Kira, MesinKira wujud). Banyak nama pendek `.app` sudah diambil (neraca, marjin, kaunter, mizan, margo...).
   **Menunggu pengguna pilih nama + beli domain `.app` di Cloudflare** (akaun Cloudflare; ±USD14/tahun; sahkan email pendaftar dalam 15 hari) + semak MyIPO. Satu domain cukup untuk dua APK.
   Selepas beli: (1) tukar jenama yang NAMPAK pengguna sahaja: tajuk/`<title>`, i18n EN+BM, manifest (`name`/`short_name`), resit POS, PDF slip gaji/P&L, README, `android/*.json`
   (`launcherName`, `name`, `packageId` cth. `app.hidang.app`/`app.hidang.pos` boleh ditukar SEKARANG kerana APK belum diterbitkan); KEKALKAN nama dalaman (repo, kunci `bp.*`
   localStorage, cache `bizprofit-*`, `sb-...` sesi) supaya log masuk/data offline tak hilang; naikkan cache `app/sw.js` + `pos/sw.js`. (2) domain: app di **akar domain .app** (cth.
   `https://hidang.app/app/` dan `/pos/`) ATAU subdomain `app.` (tanya pengguna); GitHub Pages custom domain + DNS di Cloudflare (CNAME ke `amirluqman1.github.io`, **DNS only/awan kelabu**;
   untuk akar domain guna rekod A/AAAA GitHub Pages), "Enforce HTTPS"; tambah `.nojekyll` + `.well-known/assetlinks.json` (kandungan dari `node android/build.js`); Supabase Auth Site URL +
   Redirect URLs = domain baru; sebelum tukar: tablet POS tiada "belum dihantar"; semua log masuk semula. (3) bina APK v1.0.1 (versionCode 2) host baru, `basePath` "" (lihat `android/README.md`).
B. **APK**: v1.0.0 dua APK dibina & dihantar 1 Dis (`com.bizprofitpro.app` / `.pos`, host lama, bar URL kecil). Kunci `.jks` + kata laluan DIHANTAR kepada pengguna (fail RAHSIA); salinan
   `/var/tmp/twa/keys/` hilang bila container ditutup → minta pengguna beri semula fail kunci bila perlu bina (jangan commit). SDK di `/var/tmp/android/sdk`, bubblewrap di `/var/tmp/twa`
   (hilang juga: pasang semula ikut `android/README.md`; host `dl.google.com`, `rdap.verisign.com`, `pubapi.registry.google` sudah dibenarkan dalam persekitaran "AdminFlow & BizProfit").
   Belum diuji di peranti: printer Bluetooth dalam APK (TWA), offline dalam APK.
C. **Selesai hari ini (1 Dis)**: Fasa 33 & 34 aktif dan disahkan di production; Fasa 34 terbukti di Rekod pengguna (shift 17:35-17:36: baris Cash RM15 + DuitNow QR RM8 = betul, satu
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

## Sebelum kata "siap"
- Buka app dalam Playwright (Chromium dah ada) pada lebar phone dan semak halaman yang berubah, jika boleh login.
- Semak peranan yang terlibat (terutama staff tak nampak data yang disekat).
- `sw.js` CACHE dah dinaikkan? README perlu dikemas kini (ciri/peranan baru)?
