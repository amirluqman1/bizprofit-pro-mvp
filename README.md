# OutletCFO

Sistem pengurusan F&B berbilang outlet: kewangan, stok, pekerja dan gaji.
Dibina sebagai PWA (HTML, CSS, JavaScript) dengan Supabase. Sedia untuk SaaS (setiap syarikat terasing).

**App:** https://outletcfo.app/app/  ·  **POS:** https://outletcfo.app/pos/
**Muat turun APK Android:** https://outletcfo.app/download/

## Ciri
- **Home** — sekilas hari ini: Profit Bersih (dengan trend 7 hari), Jualan, Perbelanjaan, Transaksi; *Needs attention* (stok habis/rendah, food cost outlet > 35%); transaksi terkini
- **Rekod** — Key In transaksi, tab Jualan (jualan satu sesi ikut kaedah bayaran, cash laci boleh negatif bila belanja dibayar dari laci) dan sejarah
- **Stok** — inventori dengan − / +, senarai beli untuk WhatsApp, sejarah perubahan
- **Report** — harian, mingguan, bulanan, tahunan; banding tempoh sebelum, purata & hari terbaik, prestasi outlet, perbelanjaan ikut kategori, jualan ikut kaedah bayaran, kongsi ringkasan ke WhatsApp
- **POS sales** (Menu → Tools, owner/admin) — jualan POS untuk mana-mana hari atau julat melalui kalendar: jumlah, purata setiap order, diskaun, refund, jualan bersih, dan pecahan ikut hari, kategori, item, kaedah bayar, staf (dan outlet); sumber sama dengan tab Summary di POS
- **Pekerja** — kehadiran harian, gaji harian/mingguan/bulanan, OT, elaun, potongan, advance, slip gaji
  - Gaji bulanan: sebulan penuh = gaji penuh; tempoh lebih pendek dikira pro-rata ikut hari kalendar (gaji ÷ hari dalam bulan itu)
  - Tidak hadir (mingguan/bulanan), tetapan setiap pekerja: bayar penuh, potong gaji sehari (gaji ÷ hari bekerja), atau potong RM tetap sehari. Separuh hari = separuh potongan; cuti tidak dipotong
  - Semasa bayar, database kira semula gaji asas, OT, potongan tidak hadir dan advance; kalau angka berubah sejak dipapar, bayaran ditolak (muat semula). Elaun/potongan manual wajib ada sebab
  - Kehadiran hari yang gajinya sudah dibayar dikunci: manager/staff tak boleh ubah; owner/admin boleh dengan sebab, direkod dalam log yang tidak boleh diubah. Slip dibayar tidak berubah (OT terlupa = elaun dalam slip seterusnya)
- **POS** (`pos/`, untuk tablet kaunter, Chrome Android) — ambil order makan sini/bungkus, bil terbuka (bayar lepas makan), semua kaedah bayaran + baki tunai, resit & slip dapur ke printer thermal 58mm melalui Bluetooth (BLE); laci duit (dicucuk ke port DK printer) terbuka sendiri bila bayar tunai. Jualan masuk ke Rekod sebagai "Jualan POS" (Fasa 30 + 34: BILA SHIFT DITUTUP, satu baris setiap kaedah bayaran (tunai, QR...) bagi setiap hari, jumlah bersih lepas diskaun dan refund; butiran setiap order kekal di tab Today POS; semasa shift terbuka tiada apa dalam Rekod; lupa tutup = owner/admin tutup paksa dengan sebab). Jumlah dikira oleh database. Owner/admin boleh tambah/ubah/padam menu dan kategori terus dalam POS (✎ Edit menu), seret untuk susun menu & kategori, warna ikut kategori. Pilihan & add-on (cara utama): dalam Edit menu taip "Pilih satu" dengan harga penuh (cth. Telur RM3, Ayam RM8 → resit "Nasi Lemak Telur") dan "Add-on" dengan harga tambahan (resit "+ Paru"); di kaunter tekan menu → skrin penuh dengan kad besar. Add-on dari menu lain (Fasa 27): dalam Edit menu, tick menu lain (cth. Nasi Lemak → Ayam Goreng, Telur Mata); di kaunter pelanggan tick banyak, setiap add-on jadi baris menu sendiri dengan harga menu itu. Modifier: kumpulan dikongsi (pilih satu / pilih banyak, wajib atau tidak) dengan extra berbayar, dilekat pada banyak menu (✎ Edit menu → Modifiers); harga dikira database. Diskaun bil (Fasa 32): semasa bayar, semua staf boleh beri diskaun dalam RM atau %, SEBAB WAJIB dan siapa yang beri direkod; jumlah selepas diskaun dikira database, resit papar subjumlah + diskaun, Rekod terima jumlah bersih dengan nota "Diskaun RM x". Butang diskaun tetap (Fasa 35): owner/admin tetapkan sendiri senarai butang setiap outlet di Menu → POS (kaunter) → Discount buttons (nama, RM atau %, nilai; maks 10, cth. "Student -RM2"); di skrin bayar sekali tekan terus isi diskaun dan sebabnya (nama butang), tekan semula untuk buang, kasir masih boleh ubah. Pengesahan diskaun tetap di database (sebab wajib, kurang daripada bil) walaupun guna butang. Refund bil berdiskaun dipulangkan ikut kadar yang dibayar (bukan harga penuh item). Refund sebahagian: owner/admin pilih item + kuantiti dan tulis sebab; masuk Rekod sebagai Out "Refund POS" ikut kaedah bayar asal, refund tunai ditolak dari jangkaan laci (shift mesti dibuka); order yang ada refund tak boleh dibatal penuh. Shift: wajib buka shift (modal laci) sebelum jual; cash out jadi belanja di Rekod bila shift ditutup (sebelum Fasa 30: terus), cash in tidak; tutup shift dengan kiraan buta (staf kira dulu, baru nampak beza); ringkasan & laporan shift dipapar dan dicetak di POS. Tetapan POS: Menu → POS (kaunter)
- **PWA** — pasang di skrin utama; boleh dibuka tanpa internet (data perlukan internet)
- **Had akaun ikut pakej (termasuk owner)** — Free 2, Pro 5, Business tanpa had; dikuatkuasa di database (trigger), turun pakej tak memadam akaun lama cuma tak boleh tambah
- **Akaun digantung bila pakej turun (Fasa 40)** — akaun melebihi had pakej dikunci pada hari selepas pakej tamat (owner dahulu, kemudian paling lama; owner boleh tukar siapa kekal aktif); aktif semula bila bayar. Data tak dipadam
- **PIN POS (Fasa 44, perlu migration)** — setiap orang ada PIN 4 digit SENDIRI (staf cipta di tablet POS kali pertama; owner/admin set di OutletCFO → POS → My PIN). Owner hidupkan suis di POS PIN: **Screen lock** (POS dikunci bila tablet idle 1–30 minit atau Lock screen di menu ☰; dibuka dengan PIN sendiri) dan **Manager PIN** (juruwang perlu PIN seorang manager/admin/owner untuk beri diskaun atau kurang/buang item yang sudah dihantar; PIN staf tak diterima; perlu internet; setiap kelulusan direkod). Lupa PIN: owner/admin tekan Reset PIN di Menu → Akaun pengguna. PIN disimpan sebagai hash, 5 salah = dikunci 5 minit. Ini kawalan di kaunter, bukan pengganti peranan/RLS.
- **Satu akaun satu peranti (Fasa 39, 41, 42)** — akaun terkunci pada satu peranti; peranti lain tak boleh masuk walau tahu kata laluan. Staf tukar fon: owner (semua akaun) atau admin (manager/staf outletnya) tekan Reset device di Menu. Dikuatkuasa di database (mod enforce di production)
- **Akaun** — daftar sendiri (syarikat + outlet pertama, trial Pro 30 hari), lupa kata laluan, jemput staf melalui pautan WhatsApp (sekali guna, 7 hari), owner tambah outlet
- **Bahasa** — English (asal) atau Bahasa Melayu; tukar di Menu, disimpan dalam peranti
- **Pakej** — Free / Pro / Business. Free: laporan, Key In dan sejarah transaksi terhad kepada bulan lepas + bulan ini (dikunci di database; data lama tidak dipadam dan kembali bila naik taraf)

## Peranan
| | Owner | Admin | Manager | Staff |
|---|---|---|---|---|
| Outlet | Semua | Sendiri | Sendiri | Sendiri |
| Profit & laporan | ✓ | Outlet sendiri | Outlet sendiri | ✗ |
| Key In | ✓ | ✓ | ✓ | ✓ (nampak transaksi sendiri hari ini sahaja) |
| Ubah & padam transaksi | ✓ | Outlet sendiri | ✗ | ✗ |
| Log audit | ✓ | Outlet sendiri | ✗ | ✗ |
| Stok | ✓ | Penuh (outlet sendiri) | Tambah & ubah kuantiti | Tambah & ubah kuantiti |
| Pekerja & kehadiran | ✓ | Semua pekerja outlet sendiri | Pekerja outlet sendiri (bukan peringkat pengurus) | ✗ |
| Ubah kehadiran hari yang gaji dah dibayar | ✓ (wajib sebab, direkod) | Outlet sendiri (wajib sebab, direkod) | ✗ | ✗ |
| Gaji: sediakan draf | ✓ | Semua pekerja outlet sendiri | Pekerja outlet sendiri (bukan peringkat pengurus) | ✗ |
| Gaji: bayar & beri advance | ✓ | Semua pekerja outlet sendiri | ✗ | ✗ |
| Akaun pengguna & jemputan | Semua outlet; jemput admin/manager/staff | Outlet sendiri; jemput manager/staff | ✗ | ✗ |
| Tambah outlet | ✓ (ikut had pakej) | ✗ | ✗ | ✗ |
| POS: order, bil terbuka, bayar | ✓ | Outlet sendiri | Outlet sendiri | Outlet sendiri |
| POS: batal order dibayar / bil berisi | ✓ (wajib sebab) | Outlet sendiri (wajib sebab) | ✗ | ✗ |
| POS: refund sebahagian (item + kuantiti) | ✓ (wajib sebab) | Outlet sendiri (wajib sebab) | ✗ | ✗ |
| POS: beri diskaun bil (wajib sebab, direkod) | ✓ | Outlet sendiri | Outlet sendiri | Outlet sendiri |
| POS: tetapkan butang diskaun tetap (Fasa 35) | ✓ | Outlet sendiri | ✗ (boleh guna di skrin bayar) | ✗ (boleh guna di skrin bayar) |
| POS: lihat order di tab Today (Fasa 29) | ✓ semua | Outlet sendiri, semua | Outlet sendiri, hari ini | Order sendiri hari ini + bil terbuka |
| POS: tab Summary (jualan ikut kategori/item/kaedah/staf) | ✓ | ✓ | ✓ | ✗ |
| Kategori Rekod: tambah, tukar nama/jenis, sembunyi, padam (Fasa 31, belum dijalankan) | ✓ | ✓ (semua kategori syarikat) | ✗ | ✗ |
| POS: tetapan, menu & modifier | ✓ | Outlet sendiri | ✗ (boleh tanda Habis di POS) | ✗ (boleh tanda Habis di POS) |

Padam rekod gaji di Rekod akan membuka semula slip gaji (draf). Setiap ubah/padam transaksi direkod dalam log audit yang tidak boleh diubah.

Semua sekatan dikuatkuasa di database (Row Level Security), bukan sekadar di UI.

## Struktur
- `app/` — aplikasi (rangka, halaman dalam `js/pages/`, service worker `sw.js`)
- `config.js` — URL Supabase dan publishable key (selamat untuk awam; dilindungi RLS)
- `supabase/migrations/` — perubahan database ikut urutan; `supabase/tests/` — ujian keselamatan (rollback)
- `index.html`, `inventory-emerald-v1.html` — hanya melencong ke `app/`
- `design/` — konsep reka bentuk (`concept-2-emerald.html`) dan salinan design lama (`legacy-v1/`)

## Aliran kerja
Setiap perubahan dibuat di branch kerja sendiri, diuji, kemudian digabung ke `main` melalui pull request (`main` disiarkan oleh GitHub Pages). Jangan push terus ke `main`.
Jangan sekali-kali letak `service_role` key atau kata laluan dalam repo ini — repo ini awam.
