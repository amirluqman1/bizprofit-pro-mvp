# Sejarah fasa & ciri siap (dipindah dari CLAUDE.md, 2 Dis)

Baca bila perlu sahaja (cth. sebelum ubah ciri lama). Tiada apa dibuang daripada teks asal.

## Status semasa (kemas kini atau buang bahagian ini bila selesai)
Dikemas kini 30 Nov 2026 (kerja 2 Dis: jenama OutletCFO, domain, APK natif, halaman muat turun, Jualan POS; lihat "Nota kerja untuk sesi baru"). Fasa 29, 30, 31 aktif di production; Fasa 32 (diskaun POS) aktif di production; kerja POS/kategori terus ke `main` (tanpa PR). Ujian SQL production Fasa 30 & 31 dijalankan 30 Nov: 0 gagal kedua-duanya (rollback disahkan bersih).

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
- **[Merge ke `main` 2 Dis atas arahan pengguna]** **Jualan POS ikut tarikh di back office (2 Dis, permintaan pengguna: "summary POS hanya 1 hari, buat dalam app siap kalendar untuk pilih")**: halaman `#/jualanpos` (`app/js/pages/jualanpos.js`, Menu → Tools → "POS sales", owner/admin sahaja, `tab: false`).
  Pemilih tarikh = kawalan `datenav` + dialog julat Laporan (pratetap Hari ini/Semalam/Minggu/Bulan/7 & 30 hari + kalendar `<input type=date>` From/To, maks 120 hari, tak boleh masa depan). Sumber SAMA dengan tab Summary POS (`pos_orders` dibayar + `pos_order_items` + `pos_refunds`, ikut `paid_at` waktu KL),
  mengikut outlet global app (All outlets = jumlah semua + tab Outlet). Tab: Day (julat >1 hari), Category, Item, Payment, Staff. **Hanya owner/admin kerana RLS `baca order pos` memberi manager order HARI INI sahaja** (data tarikh lama separuh = memperdaya); tiada migration. Tahan DB lama (lajur `discount_amount` dicuba dulu, `pos_refunds` gagal = tile refund disembunyi).
  Ujian `tests/app-jualanpos.test.js` (14 kes, pangkalan data palsu yang menapis seperti PostgREST; 6 mutasi tertangkap). Cache `app/sw.js` v73. Belum dilihat pengguna dengan data sebenar. Pilihan lanjutan jika diminta: eksport CSV, buka manager (perlu migration RLS), senarai order bagi satu hari.
- **APK Android**: DIGANTIKAN 2 Dis. v1.0.0 (TWA untuk kedua-dua, kunci `bizprofit`, host `github.io`) sudah tak dipakai. Kini: POS natif Capacitor + back office TWA, kunci baru, domain `outletcfo.app`, halaman muat turun `outletcfo.app/download/`. Butiran, keputusan dan perangkap: "Nota kerja untuk sesi baru" (bawah) dan `android/README.md`.
- **Menu dikemas (28 Nov)**: kad akaun satu baris, Outlet & Akaun pengguna boleh dilipat, tajuk kumpulan Business/Tools/Settings.


- **Rekod → History: carian (1 Dis, permintaan pengguna)**: kotak carian di atas penapis (`#fSearch`), tapis di pelayan kerana senarai berhalaman. Padan keterangan, kategori, no. rujukan,
  kaedah bayar, dan jumlah (`app/js/search.js`: "219" = RM 219.00–219.99, "219.5" = julat 0.1, "219.50" tepat; "RM"/pemisah ribu dibuang). Setiap perkataan mesti padan satu lajur (DAN); gabung dengan Masuk/Keluar,
  kategori & susun. Tunggu 350ms selepas menaip. Aksara khas PostgREST (`, ( ) " \ * % _`) dibuang, bukan dilepaskan. Tiada migration. Ujian: `tests/rekod-search.test.mjs` (unit).
  Dibina 1 Dis tapi tertinggal di branch `ccr-262c44a3-k3ayob` (tak pernah merge); dimasukkan 2 Dis, cache app v75.

- **Fasa 36: Asingkan outlet jadi syarikat sendiri (3 Dis, permintaan pengguna: "asingkan 3 syarikat keluarga aku")**: `20261203_fasa36_asingkan_syarikat.sql` + ujian `20261203_fasa36_ujian.sql` (0 gagal; 6 mutasi tertangkap).
  **Keadaan sebelum**: 3 outlet (Amir Food Industry Services, Lubok Sarapan, Restoran 3 Intan) bawah SATU `business_id` (pakej Business). Lubok & 3 Intan masing-masing sudah ada satu akaun admin dengan emel sendiri.
  **Keputusan pengguna**: emel berasingan setiap syarikat (tiada ubah kod app: satu akaun hanya boleh terikat SATU syarikat, `staff_profiles` PK `user_id`); Amir Food kekal `business_id` asal; Lubok & 3 Intan dipindah ke syarikat baru;
  pakej disalin daripada syarikat asal (Business). Akaun admin outlet itu dinaikkan **owner** syarikat baru. Akibat: akaun owner lama hanya nampak syarikat Amir Food; untuk tengok syarikat lain, log masuk dengan emel syarikat itu.
  **Reka bentuk**: migration hanya cipta `public.asingkan_outlet(p_outlet, p_nama, p_pemilik)` + jadual `business_split_log` (tiada ubah data). Pemisahan sebenar = panggil fungsi itu (satu transaksi). Fungsi dicabut daripada public/anon/authenticated (hanya `postgres`/SQL Editor).
  Ia cipta syarikat baru, salin SEMUA `categories` + `payment_methods` (FK komposit transaksi merujuknya), pindah outlet + semua datanya (30 jadual ikut outlet/pekerja/menu/order), pindah log audit outlet itu (`transaction_audit`, `attendance_audit`;
  hanya `business_id` berubah, kandungan tak disentuh; kalau tak, admin syarikat lama nampak audit syarikat baru), naikkan pemilik, catat bilangan baris dalam `business_split_log`. `category_audit` sengaja kekal pada syarikat asal.
  `session_replication_role = replica` (tempatan transaksi, diuji dibenarkan untuk `postgres` di production) mematikan FK + trigger sementara (kalau tak, pengawal transaksi mencatat "ubah" palsu dan FK komposit menghalang); integriti disahkan sendiri di hujung
  (tiada FK yatim, tiada rujukan antara dua syarikat, pekerja berpaut akaun syarikat sama) dan kalau gagal seluruhnya rollback. Pengawal jadual: kalau ada jadual baharu berlajur `business_id` yang fungsi belum urus, fungsi berhenti (kemas kini senarai `spec`).
  Ditolak sebelum ubah apa-apa: outlet tak wujud / satu-satunya outlet syarikat, pemilik bukan akaun outlet itu, ada owner LAIN di outlet itu, nama kosong. Data production disemak 3 Dis: tiada rujukan silang antara outlet (menu/pekerja/gaji/order semua selari).
  Ujian harness: polisi baca permissive `outlets`/`categories`/`payment_methods` production tak ada dalam harness, jadi fixture meniru (dibatalkan bersama rollback). **Status**: migration (fungsi + jadual log) **aktif di production 3 Dis** atas arahan pengguna; disahkan: fungsi ada, authenticated/anon tak boleh exec, log kosong, masih 1 syarikat + 3 outlet. Pemisahan sebenar (panggil fungsi) BELUM dibuat. Selepas dijalankan: owner/admin yang sedang log masuk perlu muat semula app; POS tablet akaun itu terus jalan (akaun sama, syarikat baru); baki jemputan staf untuk outlet itu ikut pindah.
  **Pembetulan 3 Dis (percubaan pertama di production gagal sebelum ubah apa-apa)**: `set_config('session_replication_role')` DARI DALAM fungsi ditolak di Supabase ("permission denied to set parameter"); hanya pernyataan `SET LOCAL` oleh `postgres` dibenarkan (supautils). Harness tak tangkap sebab superuser. Kini PEMANGGIL menetapkan `begin; set local session_replication_role = replica; select public.asingkan_outlet(...); commit;` dan fungsi menolak (sebelum ubah apa-apa) kalau tetapan itu tiada. Ujian tambah kes tanpa replica.
  **Dijalankan di production 3 Dis (atas arahan pengguna)**: fungsi dibetulkan (`fasa36b`), kemudian Lubok Sarapan dipisahkan ke syarikat **RA World Resources** (pakej Business disalin, akaun admin outlet jadi owner). Semua kiraan padan dengan sebelum pindah (143 transaksi, jumlah net sama, 12 pekerja, 17 gaji, 210 kehadiran, 273 order POS, 112 stok, 23 audit, 50 menu); Amir Food + 3 Intan tak berubah. Selesai: Lubok. Tinggal: Restoran 3 Intan (nama syarikat: tanya pengguna, `company_name` outlet = "Kedai Tiga Intan") dan naikkan admin Amir Food jadi owner.
  **Restoran 3 Intan dipisahkan 3 Dis** ke syarikat **Kedai Tiga Intan** (pilihan pengguna; pakej Business disalin, akaun admin outlet jadi owner, invite belum guna ikut pindah). Kiraan padan: 98 transaksi (net sama), 6 pekerja, 5 gaji, 96 kehadiran, 21 audit, 1 invite. Kini 3 syarikat berasingan di production, masing-masing 1 outlet. Tinggal: naikkan admin Amir Food jadi owner (belum dibuat, tunggu pengguna) dan pengguna sahkan login `luboksarapan@`/`bodobodoahh@`. Branch kerja belum di-merge ke `main` (hanya migration + ujian + dokumen; tiada fail `app/`).
  **Admin Amir Food dinaikkan owner 3 Dis (arahan pengguna)**: satu `UPDATE staff_profiles set role='owner'`; Amir Food kini ada dua owner (tiada constraint satu-owner; ingat `remove_member` menolak buang owner, jadi turun semula perlu SQL). **Semua kerja pemisahan SIAP**; baki hanya pengguna sahkan login sebenar (lihat `docs/PERLU_DISAHKAN.md` kalau nak catat).
- **Fasa 37: Had akaun pakej kira owner sekali (3 Dis, permintaan pengguna: "had pakej tu patutnya termasuk owner", sebab satu akaun boleh dikongsi banyak fon jadi had akaun mudah dielak)**: `20261203_fasa37_had_akaun_termasuk_owner.sql` + ujian `20261203_fasa37_ujian.sql` (0 gagal; 4 mutasi tertangkap).
  Dulu (Fasa 12) had hanya kira akaun SELAIN owner, jadi Free sebenarnya 3 akaun dan Pro 11. **Keputusan pengguna**: nombor kekal 2 (Free) dan 10 (Pro), kini TERMASUK owner (Free = owner + 1, Pro = owner + 9); Business tanpa had (`max_staff` null). Dua owner (Amir Food kini ada dua) kedua-duanya dikira.
  Hanya fungsi trigger `staff_plan_limit()` berubah (trigger sedia ada pada `staff_profiles`; `plan_limits()` tak diubah, nama lajur `max_staff` kekal tapi kini bermaksud jumlah akaun termasuk owner). INSERT akaun baharu: kira SEMUA akaun lain dalam syarikat, tolak kalau >= had. UPDATE peranan dalam syarikat sama: sentiasa dibenarkan (tak tambah akaun, jadi turun pakej tak sekat urus peranan).
  Pindah akaun ke syarikat lain: dikira di destinasi. Turun pakej tak memadam akaun lama, cuma tak boleh tambah (prinsip lama). Syarikat baharu dapat percubaan 30 hari yang bertindak sebagai Pro (`plan_of()`), jadi had 10 semasa percubaan.
  App: `pakej.js` papar "{n} accounts incl. owner" / "unlimited accounts" (BM dikemas kini), komen di `plan.js`, README, cache `app/sw.js` v76. **Belum ditangani (soalan pengguna yang sama)**: satu akaun masih boleh dikongsi banyak peranti. Pilihan yang dibincang: tetapan Supabase "Single session per user" (perlukan plan Pro Supabase; satu sesi sahaja, peranti terakhir menang) atau had peranti buatan sendiri (peranti didaftar, ditegakkan di database, owner boleh reset); belum diputuskan.
  Nota: ujian lama Fasa 12 (2 gagal) dan Fasa 17 (3 gagal) SUDAH gagal sebelum Fasa 37 (sama dengan fungsi lama): data ujian mereka tak sah lagi sebab `outlet_id` kemudian jadi NOT NULL pada `inventory_items`/`staff_invites`. Tak disentuh.
  **Aktif di production 3 Dis (arahan pengguna)**: migration `fasa37` dijalankan; disahkan fungsi baru aktif, trigger masih melekat, 6 akaun / 3 syarikat (semua Business) tak berubah. App (teks Pakej + jadual banding "Accounts (including owner)", cache `app/sw.js` v76) di-merge ke `main` selepas itu.


## Fasa 38: had Pro 5 akaun (termasuk owner) — AKTIF di production (3 Dis)
Permintaan pengguna: Pro hanya 5 akaun termasuk owner ("10 banyak sangat"). Migration `20261203_fasa38_had_pro_5.sql` tukar `plan_limits()` sahaja (Pro 10 -> 5); trigger Fasa 37 baca nombor dari situ. Free 2, Business tanpa had. Percubaan 30 hari (bertindak Pro) turut had 5. Akaun sedia ada tak dipadam. Semakan production (baca sahaja) 3 Dis: tiada syarikat lebih 5 akaun (paling banyak 4). Ujian Fasa 37 dikemas kini ke 5 (0 gagal). App: `plan.js` (`PLANS.pro.staff` 5, baris FEATURES), README.

## Fasa 39: kunci peranti, satu akaun satu fon — AKTIF di production (3 Dis, mod observe; enforce 4 Dis)
Tujuan: akaun tak boleh dikongsi banyak fon (kalau tak, had akaun pakej tiada makna). Migration `20261203_fasa39_kunci_peranti.sql`, ujian `20261203_fasa39_ujian.sql` (0 gagal, ujian mutasi: `device_allowed` selalu true -> 10 gagal; `can_manage_devices` selalu true -> 11 gagal; `device_gate` kosong -> 3 gagal), ujian app `tests/app-device-lock.test.js`.
- Jadual `device_lock_config` (satu baris: `mode` observe/enforce, `max_devices` asal 1) dan `account_devices` (user_id, device_id, label, first_seen, last_seen). RLS hidup, TIADA polisi, hak dicabut: akses hanya melalui fungsi.
- `register_device(p_device, p_label)` (akaun sendiri; 'ok'/'blocked'), `device_gate()` (pra-permintaan PostgREST; 403 kod `device_locked`; fail-open pada ralat dalaman; anon/service_role lepas), `device_allowed()` (dibenarkan = `max_devices` peranti PERTAMA ikut `first_seen`; peranti baru hanya jika ada ruang), `list_devices()`/`reset_devices()` (owner = semua akaun syarikat; admin = manager/staf outletnya; admin tak boleh reset diri sendiri).
- App: `session.js` (`deviceId()` dalam `bp.device`, `deviceFetch` hantar `x-device-id`, sandaran sekali tanpa header jika pelayar menolak (CORS), `registerDevice()` dalam `loadAccount`, skrin sekat `#deviceLock`, 403 `device_locked` dari mana-mana permintaan), `members.js` (peranti + butang Reset device di Menu). `app/sw.js` v77, `pos/sw.js` v17. POS offline tak terjejas (ralat rangkaian dianggap ok).
- Pelancaran 2 peringkat, MIGRATION TIDAK mengaktifkan sekatan: (1) apply migration + deploy app (mod observe: hanya merekod); (2) selepas semua peranti nampak di senarai dan pengguna setuju: `update public.device_lock_config set mode='enforce'; alter role authenticator set pgrst.db_pre_request='public.device_gate'; notify pgrst,'reload config';`. Batal: `alter role authenticator reset pgrst.db_pre_request; notify pgrst,'reload config';` (atau mod kembali observe).
- Had: ID peranti boleh disalin oleh orang teknikal; Realtime/Storage tak lalu Data API. Pelayar biasa, PWA dan TWA di fon yang sama berkongsi `localStorage` (= satu peranti); APK POS natif ada ID sendiri. Pengesahan CORS header `x-device-id` di production belum diuji (sandbox tak boleh capai Supabase); ada sandaran di app.

## Fasa 40: gantung akaun lebihan bila pakej turun — AKTIF di production (3 Dis, `device_gate` dipasang)
Masalah (pengguna): beli Pro sekali, tambah 5 akaun, biar tamat jadi Free = 5 akaun guna selama-lamanya (Fasa 37 hanya sekat tambah). Keputusan pengguna: akaun lebihan dikunci terus pada HARI SELEPAS pakej tamat (hari tamat masih penuh, waktu Malaysia); dibuka semula bila dah bayar; owner boleh tukar siapa yang kekal aktif. Migration `20261203_fasa40_gantung_akaun_lebihan.sql`, ujian `20261203_fasa40_ujian.sql` (0 gagal; mutasi: `account_active` selalu true 11 gagal, tiada tempoh tangguh 2 gagal, `set_account_kept` tanpa semak syarikat 2 gagal, gate kosong 1 gagal, ranking tanpa owner-dahulu terputus ralat).
- `plan_of_grace()` (tamat selepas habis hari tamat KL; percubaan 30 hari sama), `account_rank()` (owner dahulu, kemudian ditanda kekal aktif, kemudian `created_at`), `account_active()` (rank <= `plan_limits().max_staff`, null = semua aktif), jadual tertutup `account_keep`, RPC `account_status()` dan `set_account_kept()` (owner sahaja, syarikat sendiri).
- `device_gate()` disusun semula: akaun digantung ditolak SENTIASA (403 kod `account_suspended`), semakan peranti hanya mod enforce. Buka semula automatik: status dikira dari pakej semasa (bayar/naik taraf = semua aktif serta-merta). Data akaun tak dipadam.
- KUAT KUASA hanya bila `device_gate` dipasang: `alter role authenticator set pgrst.db_pre_request='public.device_gate'; notify pgrst,'reload config';`. Maka pelancaran dicadang: apply Fasa 38+39+40, pasang hook dengan mod peranti kekal 'observe' (hanya penggantungan aktif); kemudian 'enforce' peranti kemudian.
- App: `session.js` (skrin "This account is suspended" untuk 403 `account_suspended`), `members.js` (tag Suspended, butang Keep active / Stop keeping untuk owner bila pakej berhad), BM dikemas kini, `app/sw.js` v78. Ujian app `tests/app-device-lock.test.js` (7 kes).
- Semakan production 3 Dis: semua syarikat Business/percubaan dengan <=4 akaun, jadi tiada siapa digantung. Belum ditangani: amaran awal kepada owner sebelum penggantungan (cadangan masa depan); satu orang boleh daftar banyak syarikat untuk dapat percubaan 30 hari berulang (cadangan masa depan).

## Fasa 41: satu peranti AKTIF pada satu masa (log masuk baru ambil alih) — AKTIF di production (takeover kemudian dimatikan oleh Fasa 42)
Keputusan pengguna: "1 device 1 akaun sahaja pada 1 masa" (menolak: dua akaun, had 2 peranti, owner reset setiap kali). Fasa 39 mengunci pada peranti PERTAMA selama-lamanya; Fasa 41 menukar kepada peranti yang BARU log masuk jadi aktif dan peranti lama tersekat tanpa owner. Migration `20261203_fasa41_satu_peranti_aktif.sql`, ujian `20261203_fasa41_ujian.sql` (0 gagal; mutasi: takeover diabaikan, "paling lama menang", app buka semula mencuri = 8 gagal), ujian Fasa 39/40 masih 0 gagal (ujian 39 dilaraskan: peranti disekat kini direkod sebagai tak aktif).
- `account_devices.activated_at`; aktif = `max_devices` (asal 1) peranti dengan `activated_at` terbaru (`clock_timestamp()`). Data sedia ada: peranti `last_seen` terakhir jadi aktif.
- `register_device(p_device, p_label, p_takeover default false)`: takeover=true HANYA selepas log masuk kata laluan (app: `markLogin()` -> bendera `bp.takeover`, dibersihkan selepas didaftar; `auth.js` dan POS). Buka semula app dengan sesi sedia ada tak mencuri semula. Akaun tanpa peranti aktif: peranti pertama yang buka app jadi aktif. Simpan paling banyak 10 peranti tak aktif setiap akaun.
- Skrin sekat: "This account is in use on another device" (log keluar dan log masuk semula untuk ambil alih). Menu: tag Inactive; owner/admin masih boleh reset.
- App tahan DB lama (retry tanpa `p_takeover`); app lama tahan DB baru (parameter ada nilai asal). `app/sw.js` v79, `pos/sw.js` v18.
- Had: dua orang yang berkongsi akaun boleh saling menendang (ping-pong) tapi tak boleh serentak, itu memang maksudnya. Mod peranti masih 'observe' di production sampai pengguna setuju 'enforce'.

## Fasa 42: takeover log masuk DIMATIKAN, peranti dikunci (hanya owner/admin reset) — AKTIF di production (4 Dis; app di `main`)
Selepas Fasa 41 hidup dengan mod enforce, pengguna dapati log masuk di fon lain tak mengambil alih (terpaksa reset dari peranti aktif). Punca: `device_gate` menolak peranti tak aktif pada permintaan data pertama (baca profil) sebelum `register_device` sempat dipanggil. Pengguna memutuskan KEKALKAN begitu ("supaya orang tak salah guna had user kita"): takeover membolehkan dua orang berkongsi satu akaun bergilir, jadi tidak diingini. Migration `20261203_fasa42_takeover_dimatikan.sql` menjadikan ini tetap dan disengajakan: `device_lock_config.allow_takeover` (asal false), `register_device` hanya ikut `p_takeover` bila true. Boleh dihidupkan semula: `update public.device_lock_config set allow_takeover = true;` (pembetulan gate yang dicuba dan dibuang: benarkan `/rpc/register_device` dalam gate + daftar sebelum baca data; tak dimasukkan).
- Peranti terkunci: peranti pertama (ada ruang) jadi aktif; peranti lain ditolak walau log masuk. Staf tukar fon: owner (semua) / admin (manager+staf outlet sendiri) tekan Reset device di Menu; peranti pertama yang buka app selepas itu jadi aktif. Tukar emel (bukan fon): Remove + jemput semula.
- Ujian `20261203_fasa42_ujian.sql` (0 gagal; mutasi `allow_takeover` diabaikan = tertangkap); ujian Fasa 41 dilaraskan (set `allow_takeover = true`).
- App: `session.js` daftar peranti SEBELUM baca profil; teks skrin sekat kembali "locked to another device ... ask owner/admin to reset" (BM dikemas kini); `app/sw.js` v80, `pos/sw.js` v19. Tag Menu "Inactive". Ujian app `tests/app-device-lock.test.js`.

## POS: laci duit terbuka sendiri + resit keluar sendiri (6 Dis, tanpa migration)
Laporan pengguna (Lubok Sarapan, waktu sibuk pagi 6 Dis): laci duit terbuka dan resit tercetak "sendiri", masa tak diketahui (resit dah dibuang).
Semakan DB (baca sahaja): satu akaun owner, satu APK aktif, tiada refund/cash move; talian putus seketika ~09:49 (order #96, #97 dibayar offline).
Satu-satunya aliran yang cetak resit DAN buka laci ialah jualan tunai (dan refund tunai). Punca yang dijumpai dalam kod:
1. Selepas bayar, `fetchReceipt` (supabase-js, `fetch` TANPA had masa) ambil resit dari pelayan, baru cetak. Internet perlahan -> jawapan boleh sampai
   beberapa minit kemudian -> resit + arahan laci dicetak masa itu, ketika juruwang layan pelanggan lain. Dialog "siap" pun hanya keluar selepas resit sampai.
2. Plugin BLE natif: had masa tulis 5s; chunk yang "gagal" boleh sebenarnya sampai, lalu dihantar semula -> arahan laci (dalam chunk pertama) berganda.
3. Dua cetakan serentak bercampur bait; plugin natif simpan SATU callback tulis bagi setiap pencirian (yang pertama tergantung).
Pembaikan (`pos/js/printer.js`, `pos/js/app.js`, `pos/js/shift.js`):
- Barisan gilir: satu cetakan pada satu masa.
- Cetakan dibatalkan (ralat `STALE`) kalau mula lebih 45s (`MAX_DELAY_MS`) selepas butang ditekan (`since`); bayar guna masa tekan "Confirm".
- Hantar semula selepas ralat: arahan laci dibuang dari baki (`stripDrawer`), laci tak dibuka dua kali; berhenti kalau dah lewat.
- Bayar: dialog siap terus dipapar; resit ditunggu paling lama 10s (`RECEIPT_WAIT_MS`). Gagal/lewat: laci tunai dibuka segera TANPA resit, mesej "Print again";
  jawapan lewat diabaikan (tiada cetakan).
- Log cetakan (☰ Menu > Print log, tablet itu sahaja, 40 terakhir, `localStorage['bp.pos.printlog']`): masa, label (cth. "Receipt #12 · Cash RM 5.00"),
  laci dibuka, dicetak / dibatalkan (terlalu lewat) / gagal, berapa saat selepas ditekan, dihantar semula.
Ujian: `tests/pos-print-late.test.mjs` (7; mutasi: tanpa gilir/strip/STALE = 4 gagal), `tests/pos-pay-late-receipt.test.js` (3; mutasi tanpa had masa resit = gagal).
`pos/sw.js` v20, `app/sw.js` v81. Belum: rekod "buka laci tanpa jualan" di DB untuk audit (perlu migration, tanya pengguna dahulu).
Susulan 6 Dis (log edge Supabase 09:44-09:52 KL + pengguna: resit RM16 ~9:50): ambil resit SEMUA cepat (bukan punca kali ini). Yang berlaku:
tiada sebarang POST dari 09:45:22 hingga 09:49:56 walaupun waktu sibuk, kemudian #96 (RM17, 09:49:27) dan #97 (RM16, 09:49:49) dibayar OFFLINE.
Maksudnya permintaan simpan bil/bayar tergantung (wifi lemah; poll biasa masih lepas), akhirnya gagal, lalu POS jual offline dan cetak resit + laci
pada saat itu, lama selepas butang ditekan. Pembaikan tambahan: simpan bil + `pos_pay_order` ada had masa 15s (`PAY_WAIT_MS`); lepas itu terus
jual offline (resit + laci serta-merta), panggilan lama tak teruskan `pos_pay_order` (`gaveUp`), troli disalin (`clone`) supaya jawapan lewat
tak menanda item "sudah dihantar". Selamat: `pos_pay_order_offline` pulangkan `already_paid` jika bayaran asal sampai juga.
Ujian D dalam `tests/pos-pay-late-receipt.test.js` (mutasi tanpa had masa = gagal). `pos/sw.js` v21.

## Log masuk / daftar dengan Google (6 Dis 2026, app sahaja, tiada migration)
- Butang "Continue with Google" di skrin Log in, Sign up dan pautan jemputan (`app/js/auth.js`, `signInWithOAuth`, redirect ke `APP_URL`).
- Butang HANYA muncul bila `/auth/v1/settings` lapor `external.google = true` (elak halaman ralat "provider is not enabled").
- Akaun baru tanpa syarikat -> skrin "Set up your business" (nama bisnes/outlet yang ditaip sebelum ke Google disimpan dalam `bp.preBiz`). Jemputan: token kekal dalam sessionStorage, `accept_invite` berjalan dalam `afterAuth()`.
- Tiada di POS natif (Google sekat OAuth dalam WebView). Pelayar dalam app (Instagram/FB/TikTok) juga disekat Google: buka dalam Chrome.
- AKTIF 6 Dis: Google dihidupkan di Supabase, app Google di-publish (status production), disahkan pengguna dengan Gmail orang lain.
- Persediaan (sudah dibuat): Google Cloud OAuth client (redirect `https://seducczotbziwhmugkrw.supabase.co/auth/v1/callback`) + hidupkan Google di Supabase Auth Providers + Redirect URLs `https://outletcfo.app/app/`.

- **3 permintaan pelanggan (7 Dis, tanpa migration)**:
  - **A. POS resit tanpa cetak** (di `main`): tab Today, butang View / tekan baris order → dialog resit. Kandungan = `receiptBytes()` dinyahkod oleh
    `printer.toLines()` (32 aksara, tebal/tinggi ganda macam printer), jadi tak boleh lari dari cetakan. Print di dalam dialog; laci TIDAK dibuka. Ujian `tests/pos-receipt-view.test.js`.
  - **B. Payroll ikut jenis gaji** (`pekerja.js`, PAPARAN sahaja): tab Monthly / Weekly / Daily muncul hanya bila syarikat ada >1 jenis (`PAY_TABS`, `state.payTab`).
    Pratetap ikut tab (`PRESETS`): Weekly = This week / Last week (baru, `minggu_lepas`) / This month / Last month; Monthly kekal asal. Paparan SATU kitaran bulan
    (`isMonthCycle`) untuk staff mingguan = satu kad ringkasan: slip tersimpan yang bertindih (dibayar/draf), hari belum masuk mana-mana slip SEHINGGA HARI INI
    (anggaran, formula sama, tanpa advance), butang setiap minggu untuk buka minggu itu dan bayar di sana. Staff mingguan TIDAK boleh dibayar dari paparan bulan lagi
    (tempoh lain, cth. 14 hari, masih kira macam dulu). Kiraan, `pay_payroll`, hari dikunci: tidak berubah. Ujian `tests/app-payroll-tabs.test.js`.
  - **C. Slip gaji dalam app + sejarah**: butang View (ganti butang PDF di kad) / 1 combined slip → dialog `slipDialog` (HTML dari `slipData()` / `comboData()`,
    sama dengan PDF; PDF dibina di latar belakang, butang Download & Share; tiada iframe PDF). History (kad Payroll, kad ringkasan, dialog Edit staff) → `histDialog`:
    semua slip tersimpan staff itu, terbaru dahulu, dikumpul ikut bulan TAMAT tempoh; bulan dengan >1 slip ada "Combined payslip {bulan} ({n} slips)". `slipRow()` =
    baris dari rekod `payroll` (angka slip, tiada kiraan semula). Ujian `tests/app-payslip-view.test.js` (perlu `JSPDF_JS` = jspdf 2.5.1 dari `npm pack`).

- **Graf Home fleksibel (7 Dis, `utama.js`, paparan sahaja)**: pilihan Daily (7 hari) / Weekly (8 minggu, ikut `weekStartDay()`) / Monthly (6 bulan), diingat dalam
  `bp.home.range`. Tekan titik (klik) = kad untung atas (label, %, banding tempoh sebelum, margin) + kad Jualan / Perbelanjaan / Transaksi tukar ikut tempoh itu
  (label pendek "· Sun" pada kad); hover tetikus pratonton sahaja. Setiap siri ambil satu tempoh tambahan di depan supaya titik pertama pun ada perbandingan.
  Weekly/Monthly ambil `daily_summary` berhalaman (1000 baris), cache ikut outlet + hari. Percuma: Monthly/Weekly hanya tempoh dari `freeHistoryStart()` (tiada sifar palsu).
  Minggu/bulan semasa = setakat hari ini. Ujian `tests/app-home-chart.test.js`.
- **Report: tekan bar = seluruh laporan ikut bar (7 Dis, `laporan.js`, paparan sahaja)**: `show()` muat data graf sekali; `focusOn(i|null)` kira semula sorotan,
  Profit summary, Outlet performance, Expenses by category, Sales by payment method dan teks Share untuk tempoh bar itu (ambil tx + tempoh banding + food cost
  ikut tempoh, `focusVersion` buang jawapan lama bila tekan laju). Banding: seluruh tempoh = cara asal; bar bulan penuh = bulan sebelum; bar lain = sama panjang
  tepat sebelum (bar berjalan: bilangan hari sama). Jalur "Showing … / Back to …"; tekan bar sama lagi = kembali. Harian: bar hari dipilih = seluruh tempoh.
  Bar hari depan: hanya teks "No data yet". Ujian `tests/app-report-focus.test.js`.
- **Rekod → Tutup sesi (7 Dis, `app/js/tutupsesi.js`, tiada perubahan database)**: masalah kedai: belanja (cth. ais) dibayar dari laci, laporan WhatsApp staf tulis
  "CASH RM-30 + AIS RM70" (cash = baki bersih laci, boleh negatif), tetapi `transactions.amount > 0` (constraint `transactions_amount_positive`). Keputusan pengguna:
  JANGAN benarkan amaun negatif; buat borang. Aliran: ais di-key in WAKTU BELI (Key In · Money out · Cash + resit). Tutup sesi: tarikh, sesi Siang/Malam/Sehari,
  amaun setiap kaedah bayaran (kaedah cash ada butang +/− sahaja), tanda belanja cash Money out tarikh itu (+ "belanja laci lain" untuk yang staff tak nampak).
  Jualan cash = cash bersih + belanja laci (ke kaedah cash pertama); jualan < 0 disekat ("laci tak cukup"); amaun 0 dilangkau. Simpan semua baris jualan dalam SATU
  insert (atomik), `type In`, kategori jualan (`is_sales`), description "Night sales"/"Jualan malam" (+ "· drawer … + spending …" pada baris cash),
  `reference_no` = `SESI-MALAM|<id belanja>|<lain dalam sen>` (`parseSessionRef`). Belanja yang sudah dikira sesi lain dikunci; sesi sama dua kali minta pengesahan.
  Laporan: `shiftOf(r)` baca rujukan dahulu (EN juga dapat SIANG/MALAM), ringkasan WhatsApp tolak belanja laci dari CASH dan tulis baris belanja (cth. "• AIS RM70").
  Semua peranan (staff juga), semua pakej. Ujian `tests/app-tutup-sesi.test.js` (6, + mutasi).
  - **Kemas kini 7 Dis (pengguna)**: tab **Tutup sesi jadi PERTAMA dan lalai** (`#/rekod`), Key In di `#/rekod?t=keyin` (butang Home ikut). Belanja laci yang terlupa
    di-key in boleh **ditambah terus dalam borang** (kategori Out, keterangan wajib, amaun, resit Pro); disimpan dalam insert yang SAMA dengan jualan sebagai
    `Out` + kaedah cash pertama + `reference_no` `SESI-<sesi>` (tanda milik sesi; ringkasan WhatsApp kira ia sebagai baris belanja, borang kunci ia daripada sesi lain).
    Kotak "belanja laci orang lain" kini hanya untuk staff. Belanja yang sudah dikira mana-mana sesi (termasuk sesi sama) dikunci. Ujian 8 kes.
  - **Kaedah bayaran "Cash" DIKUNCI (keputusan pengguna 7 Dis)**: Tutup sesi + POS kenal cash ikut nama (`/tunai|cash/i`). Sekarang `payment_methods` hanya ada polisi
    SELECT (tiada insert/update/delete untuk authenticated) dan tiada UI; `setup_business` cipta Cash, DuitNow QR, Card, E-wallet, Bank Transfer, Other (4 syarikat
    disemak 7 Dis, semua ada "Cash"). Kalau satu hari ada ciri urus kaedah bayaran: "Cash" TIDAK boleh ditukar nama / dipadam (sekat di DB juga, bukan UI sahaja).
  - **Lalai selepas tengah malam (8 Dis)**: 00:00–04:59 KL borang pilih sesi Malam + tarikh semalam (pengguna tutup sesi malam 7/12 pada 00:16 dan lalai lama = Siang + 8/12).
    16:00 ke atas = Malam; selain itu Siang. Ujian kes I (jam tetap `page.clock`).
  - **Ringkasan WhatsApp sesi Sehari (8 Dis, pengguna)**: sesi `HARI` kini tajuk "SALE RM…" sahaja (dulu "SALE LAIN"); jualan tanpa sesi kekal "SALE LAIN".
    Format ringkasan sengaja BM huruf besar untuk semua bahasa (keputusan pengguna: biar dulu). Ujian kes J.

## Fasa 43: Pecah bil POS ikut item (9 Dis, AKTIF di production 9 Dis: dijalankan pengguna, disahkan dengan select)
- **Permintaan pengguna 9 Dis**: "POS tak boleh bayar split bill". Ciri ini memang belum pernah wujud. Pengguna mahu DUA jenis: (1) pecah item ikut orang
  (Fasa 43, siap dahulu), (2) satu bil dibayar dengan beberapa kaedah (cth. RM20 cash + RM30 QR): **belum dibuat**, fasa seterusnya. Keputusan pengguna untuk (2):
  refund bil berbilang kaedah = **kasir pilih kaedah** (tak lebih daripada jumlah dibayar guna kaedah itu; laci hanya terkesan kalau cash); **paling banyak SATU
  bahagian cash** setiap bil. Yang perlu diubah untuk (2): `pos_pay_order` + `pos_pay_order_offline`, `pos_post_shift` (Rekod satu baris setiap kaedah, Fasa 34),
  jangkaan laci shift, refund, `pos_void_order`, tab Today/Summary, `#/jualanpos`, resit.
- **Migration `20261209_fasa43_pecah_bil_pos.sql`**: fungsi `pos_split_order(p_order, p_new_order, p_items [{id,qty}], p_label)` + jadual log `pos_order_splits`
  (baca sahaja; tiada grant tulis). Item dipindah dengan nama/harga/modifier/pilihan/nota/pencipta ASAL (tak dikira semula dari menu: menu habis/harga berubah
  tak menjejaskan). Kuantiti penuh = baris sama dipindah; sebahagian = baris asal dikurangkan + salinan dalam bil baru. Add-on ikut induk. Item yang dipindah
  BUKAN "dibuang" (tiada `removed_at`). Trigger `trg_pos_items_before_write` / `trg_pos_items_zaddon` dicipta semula dengan `WHEN` bendera `bizprofit.pos_pecah`
  (hanya fungsi ini menghidupkannya, sama corak `bizprofit.pos_batal`). Akses: `can_keyin_outlet` (staff outlet sendiri ke atas). Panggil semula dengan ID bil baru
  sama = hasil sama (tiada pindah dua kali). Mesti tinggal >= 1 item dalam bil asal. Ujian `20261209_fasa43_ujian.sql` (0 gagal + mutasi) di harness tempatan.
- **POS (`pos/js/split.js`)**: butang "Split bill" di troli (bila Fasa 43 ada + >= 2 pinggan). Tekan = simpan bil dulu (slip dapur macam Save bill), pilih item + kuantiti
  (amaran kalau semua dipilih), nama bil baru (pilihan), kemudian bil BARU dibuka di troli untuk dibayar; baki kekal di Open bills. Perlu talian. ID bil baru tetap
  untuk satu dialog (cuba semula selamat). Ujian `tests/pos-split-bill.test.js` (+ mutasi).
- **Bayar baki terus (9 Dis, maklum balas pengguna: susah cari bil asal di Open bills)**: troli bil baru ingat baki (`cart.rest` = bil asal). Selepas bil baru
  dibayar, skrin Paid papar **"Pay the rest #N · RM x"** (terus buka skrin bayar baki) dan **"Keep the rest in Open bills"** (troli kosong, baki kekal di Open bills).
  Dalam talian baki diambil semula dari pelayan (sudah dibayar/dibatalkan di tablet lain = tiada tawaran); tiada talian = salinan diingat. Boleh berulang
  (pecah baki lagi). Ujian ditambah dalam `tests/pos-split-bill.test.js` (+ mutasi).

## Payroll ikut nama (16 Dis, cabang `claude/vibrant-shannon-b9sed9`, app v101; tunggu "merge?")
- Permintaan pengguna: Payroll di Staff → Payroll terlalu padat (setiap staff satu kad penuh dengan borang elaun/potongan dan 6 butang). Sekarang setiap staff = SATU baris ringkas
  (nama, status Paid/Draft/Not saved, jumlah, anak panah). Tekan nama = buka kad payroll dia (kandungan kad TIDAK berubah); tekan lagi = tutup. Satu kad terbuka pada satu masa.
- PAPARAN SAHAJA. `renderPayroll()` tak diubah dari segi kiraan: hanya `.slip-head` (boleh ditekan) + `.slip-body` (disorok) ditambah dalam kad biasa dan kad ringkasan mingguan.
  Jumlah di kepala (`data-net-head`) dikemas kini bersama `data-net` bila elaun/potongan diubah. `state.openCard` mengingati kad terbuka supaya kekal terbuka selepas Simpan draf / bina semula senarai.
- Pengesahan gaji (3 larian, tiada beza): kod lama (`main`) dan baru dijalankan dengan data palsu sama (8 senario tab × tempoh, owner dan manager); dibanding setiap baris kiraan,
  nilai borang, butang, jumlah atas, dan SEMUA permintaan ke database (draf POST + `pay_payroll` RPC): 255 semakan, 0 beza. Ujian mutasi (÷7 → ÷8) ditangkap, jadi semakan ini bukan kosong.
- Ujian: `tests/app-payroll-accordion.test.js` (baru). `app-payroll-tabs` dan `app-payslip-view` dikemas kini: butang dalam kad perlu dibuka dahulu (`exp()`).
- Belum dibuat (cadangan): sorok From/To di bawah "Custom"; Attendance ‹ › tarikh dan baris padat.

### Payroll: senarai nama, tekan nama = skrin staf itu (16 Dis, app v102; menggantikan baris-boleh-buka di atas sebagai paparan utama)
- Aduan pengguna: Payroll masih "banyak dan pening" (3 baris pilihan, tarikh, jumlah semua staf, PDF, advance, semua staf bercampur). Reka bentuk baru: Staff → Payroll mula dengan SENARAI NAMA sahaja
  (satu nama satu baris: nama, outlet, jenis gaji; staf tak aktif disorok di bawah "Inactive staff (n)"). Tekan nama = skrin staf itu: "‹ Back", pratetap tempoh ikut jenis gaji (bulanan: bulan ini; mingguan: minggu ini; harian: kekal),
  tarikh From/To disorok di bawah "Custom dates", kad payroll staf itu terbuka terus, butang Advance (pra-pilih staf itu), History. Jumlah/PDF semua staf tidak dipapar di skrin staf (kad sudah ada jumlah).
- "All staff overview" (butang bawah senarai) = paparan lama (tab Monthly/Weekly/Daily, jumlah semua staf, PDF semua, Give advance) TANPA ubahan, supaya tiada ciri hilang.
- Keadaan: `state.payEmp` = `null` (senarai nama) | id staf | `'ALL'` (paparan lama); ditetapkan semula bila keluar dari tab Payroll. `renderPayNames()` (baru) hanya membina senarai; `renderPayroll()` hanya menapis `emps` kepada satu staf. KIRAAN TAK DISENTUH.
- Pengesahan gaji (4 larian: owner x3 termasuk ulang, manager x1): kod lama (2c229bd) vs baru, setiap staf x setiap tempoh yang sah (26 kombinasi, 39 kad): baris kiraan, borang, butang, nota, dan SEMUA permintaan ke database
  (draf POST + `pay_payroll` RPC, 51 permintaan): 300 semakan, 0 beza; paparan semua staf 8 senario: 255 semakan, 0 beza. Ujian mutasi (pembundaran gaji harian dirosakkan) ditangkap (24 beza). Manager: 0 bayaran.
- Ujian: `tests/app-payroll-names.test.js` (baru), `app-payroll-accordion`, `app-payroll-tabs`, `app-payslip-view` dikemas kini (mulakan dengan klik "All staff overview").
- Belum dibuat: Attendance ‹ › tarikh + baris padat; "Give advance" global (sekarang di skrin staf; atau All staff overview).

## Attendance (paparan Hari): anak panah tarikh, pil ringkasan, jalur warna (app v103)
Paparan sahaja; logik simpan/padam/OT/ubah hari dibayar TIDAK disentuh.
- Bar tarikh: ‹ › (› mati pada hari ini; tarikh akan datang ditolak), pilih kalendar, butang "Today".
- Ringkasan jadi pil (Present/Half day/Leave/Absent/Unmarked); baris staf lebih padat dengan jalur warna kiri ikut status (`data-st`).
- Pengesahan: banding kod lama vs baru dengan data palsu yang sama, 3 larian (owner + manager), 13 langkah (tanda 4 status, buang, OT sah/tak sah, tanda semua, semalam, ubah hari dibayar via RPC, undo pukal): 90 semakan, 28 langkah, 30 permintaan tulis DB, 0 beza. Ujian mutasi (tanda semua → separuh) ditangkap 18 beza.
- Ujian: `tests/app-attendance-day.test.js`.

## Fasa 44: Payroll A1, elaun & potongan berbaris (17 Dis; AKTIF di production 17 Dis, disahkan dengan select + diuji pengguna di app)
- Permintaan pengguna: payroll "terlalu ringkas", mahu setanding PayrollPanda. Dipecah A (A1 item berbaris, A2 kadar OT berbeza, A3 advance ansuran), B (fail bank Maybank), C (KWSP/PERKESO/EIS), D (borang). PCB ditangguh paling belakang (mula dengan medan input sahaja).
  Keputusan pengguna untuk A1: bonus & komisen ditetapkan setiap bulan (item biasa pada slip); item tetap setiap staf berbeza + senarai nama biasa disediakan.
- Reka bentuk (keselamatan gaji dahulu): `payroll.items` (jsonb) dan `employees.pay_items` (jsonb), TIADA jadual baharu, jadi slip dibayar terkunci, polisi Pro, tenant_isolation dan `asingkan_outlet` (Fasa 36 henti jika jadual `business_id` baharu tak diurus) semuanya terpakai tanpa ubahan.
  `allowance` dan `deduction` KEKAL sebagai jumlah: formula `net_amount` tak disentuh. Item = `{label, kind: 'add'|'ded', amount}`; 'add' dijumlah jadi `allowance`, 'ded' jadi `deduction`.
- Database (`20261217_fasa44_gaji_item_berbaris.sql`): `pay_items_valid()` (CHECK; <= 20 item, label 1-60 aksara, amaun > 0, <= RM 1,000,000, <= 2 titik perpuluhan, kunci lain ditolak); pencetus `payroll_items_sync` (jumlah item mesti sama dengan allowance/deduction dalam sen,
  jika tidak ditolak; berjalan SEBELUM CHECK jadi item tak sah dibiarkan kepada CHECK); `pay_payroll()` disalin tepat dari Fasa 20 dengan SATU syarat ditukar: "Tulis sebab elaun atau potongan sebelum bayar" dipenuhi oleh nama item (slip tanpa item masih perlu nota).
  Slip lama (tanpa item) berfungsi seperti biasa. App lama yang mengubah jumlah pada slip beritem ditolak oleh pencetus.
- App (`pekerja.js`): editor item pada kad payroll (nama + Add/Deduct + jumlah, maks 10 item; telefon: nama satu baris, baris kedua jenis/jumlah/buang), cadangan nama (`<datalist id="itemLabels">`: item siap sedia + nama dalam profil staf), pengesahan nama/jumlah sebelum simpan/bayar,
  item tetap dalam dialog Edit staff ("Fixed items on every payslip", Pro sahaja) dimasukkan ke slip BARU sahaja (draf tersimpan tak ditimpa), draf lama (hanya jumlah) dijadikan 1-2 baris item. Slip/PDF/salin/slip gabungan menyenaraikan item; slip dibayar lama kekal dua baris.
  PDF: tinggi baris menyusut bila item banyak (slip biasa tak berubah; diperiksa dengan PDF sebenar 0/3/10 item).
  TAHAN sebelum migration: `loadEmployees()` cuba `pay_items` dahulu lalu jatuh balik; `items`/`pay_items` hanya dihantar bila ada (atau baru dikosongkan). Jadi app boleh ditolak sebelum migration dijalankan, tapi item hanya boleh disimpan selepas migration.
- Pengesahan: ujian DB `supabase/tests/20261217_fasa44_ujian.sql` (owner/manager/staff/syarikat B/Percuma, 46 baris hasil, 0 gagal; harness tempatan) + 3 ujian mutasi (buang pencetus: 10 gagal; pengesah sentiasa benar: 4 gagal; `pay_payroll` Fasa 20: 7 gagal) semua dikesan.
  Had harness: polisi `employees` bergantung pada baca `staff_profiles` sendiri yang tiada dalam stub, jadi "manager ubah pay_items" tak boleh diuji dalam harness (polisi tak diubah). Ujian app `tests/app-payroll-items.test.js` (13) + 3 mutasi app dikesan;
  `app-payroll-accordion/names/tabs` dikemas kini (guna editor item) dan lulus; `app-payslip-view` A-C gagal pada kod ASAL juga (muat turun PDF dalam sandbox), bukan regresi.
- Pelan A2/A3: A3 advance ansuran (lalai: bahagi sama rata N slip, boleh ubah di tengah jalan, baki tak pernah negatif); A2 pengganda OT hari biasa/rehat/cuti umum MESTI boleh ditetapkan setiap syarikat (SaaS: peraturan tak sama), kalendar cuti umum ikut negeri/outlet; jangan teka nilai.

## Fasa 45: Payroll A3, advance ANSURAN (17 Dis; migration DITULIS + diuji tempatan, BELUM dijalankan di production)
- Keadaan SEBELUM ini (disahkan dengan membaca kod): `pay_payroll` menolak SELURUH baki advance sekali gus pada gaji dibayar seterusnya (dihadkan oleh gaji kasar; lebihan dibawa ke slip seterusnya). Bukan taip tangan.
- Keputusan pengguna: potong sama rata sebagai lalai, ubah di tengah jalan pilihan. Lalai bilangan slip = 1 (sama seperti dahulu, jadi advance lama dan app lama tak berubah); pengguna pilih N semasa beri advance. Unit = SLIP (bukan bulan), sebab ada gaji harian/mingguan/bulanan.
- Bahagi sama rata: `per_slip = ceil(amaun x 100 / N) / 100` (bundar KE ATAS ke sen), slip terakhir menampung baki (RM100 / 3 = 33.34 + 33.34 + 33.32). Gaji kasar < ansuran: tolak setakat gaji kasar, lebihan kekal baki (slip lebih daripada N mungkin diperlukan).
- Database (`20261217_fasa45_advance_ansuran.sql`): `salary_advances.installments / per_slip / plan_log` (jadual tak berubah dari segi polisi: hanya select; ubah melalui fungsi). `advance_status(uuid[])` (setiap advance + baki, FIFO: baki ditolak dikira ke advance paling lama dahulu ikut `advance_date, created_at, id`),
  `advance_dues(uuid[])` (baki + jumlah KENA BAYAR = jumlah min(baki, per_slip) setiap advance). `pay_payroll` salinan Fasa 44 dengan SATU baris ditukar (tolak `due`, bukan seluruh baki). `give_advance` 5 argumen (+ `p_installments`); versi 4 argumen kekal (= 1 slip) untuk app lama.
  `change_advance_plan(advance, per_slip)`: owner/admin outlet pekerja itu sahaja, Pro/Business, advance mesti masih berbaki; `per_slip` NULL = seluruh baki sekali gus; direkod dalam `plan_log` (hanya ditambah). Tiada jadual baharu (asingkan_outlet tak terkesan).
- App (`pekerja.js`): dialog Give advance ada "Repay over (payslips)" + petunjuk ("3 payslips: RM 33.34 each · the last one RM 33.32"); N=1 hantar panggilan 4 argumen lama (tahan sebelum migration); kad payroll menolak ansuran dari `advance_dues` (satu sumber dengan `pay_payroll`, jadi jumlah dijangka sama) dan tunjuk "(balance X · instalment Y)";
  bahagian Advances ada "Being repaid" (advance berbaki + "{a} per payslip"/"all at once") dengan butang "Change plan" (owner/admin) -> dialog "Change repayment" (kosong = sekali gus). RPC tiada (sebelum migration) = jatuh balik ke baki penuh seperti dahulu.
- Pengesahan: ujian DB `supabase/tests/20261217_fasa45_ujian.sql` (42 baris hasil, 0 gagal, diulang 5 kali kerana uuid rawak; owner/admin/manager/staff/syarikat B/Percuma, advance lama 4 argumen, 100/3 dalam 4 slip = 33.34, 33.34, 33.32, 0, had gaji kasar 80+80+40, FIFO dua advance, ubah ansuran + plan_log, batal advance) + 4 mutasi DB dikesan
  (per_slip diabaikan: 7 gagal; pay_payroll lama: ujian berhenti dengan ralat jumlah tak sepadan; ubah ansuran tanpa semak peranan: 6 gagal; FIFO rosak: 2 gagal). Ujian app `tests/app-advance-plan.test.js` (8) + 4 mutasi app dikesan; ujian payroll sedia ada (items 13, accordion 5, names 8, tabs 5) dan `app-attendance-day` (8) lulus.
  Pelajaran ujian: dua advance dalam SATU transaksi ada `created_at` sama (susunan FIFO jatuh kepada `id` rawak); di production setiap advance transaksi berasingan. Kunci `Change` dalam kamus BM bermaksud "Baki" (POS), guna `Change plan` untuk butang ansuran.
- Belum dibuat (cadangan): lompat/tahan satu slip (cth. staf kekurangan bulan ini) tanpa menukar ansuran; paparan jadual ansuran penuh; A2 (kadar OT ikut syarikat + kalendar cuti umum).
