# Perlu disahkan pengguna (dipindah dari CLAUDE.md, 2 Dis)

Senarai ujian di peranti/login sebenar yang belum disahkan.

### Perlu disahkan pengguna (belum diuji dengan login sebenar)
- **POS Fasa 43 pecah bil (SQL aktif 9 Dis; tinggal uji di app sebenar)**: bil 3 item (satu dengan add-on), Split bill, pindah 1 item ke bil baru "Ali", bayar bil baru, semak bil asal di Open bills (item & jumlah betul), tutup shift dan semak Rekod.
- POS 6 Dis (laci/resit keluar sendiri): bayar tunai biasa di APK -> resit + laci sekali; ☰ > Print log tunjuk masa setiap cetakan; matikan data seketika selepas tekan bayar -> laci terbuka dalam ~10s tanpa resit, "Print again" berfungsi bila talian kembali, tiada resit keluar sendiri kemudian.
- **(2 Dis) Di tablet POS (APK natif) dengan printer Z58-III**: kepala POS tak lagi bertindih bar status (`viewport-fit=cover` dibuang); mod OFFLINE (tutup wifi, tutup app, buka semula tanpa internet); butang Open cash drawer (menu ☰) + laci terbuka bila bayar tunai; cetak resit tunai penuh; Back; kebenaran Bluetooth kali pertama; pasang di tablet KEDUA melalui `outletcfo.app/download/`.
- **(2 Dis) Jualan POS (`#/jualanpos`) dengan data sebenar**: pilih Semalam / 7 hari / julat Custom dan banding dengan jualan sebenar + tutup shift; semak diskaun, refund dan pecahan staf. Hanya owner/admin nampak.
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


## 3 permintaan pelanggan (7 Dis, di `main`; app v88, POS v23)
- POS tablet: Today → View (atau tekan baris) → resit sama dengan kertas; Print di dalam; laci TIDAK terbuka bila View.
- Payroll (phone): tab Monthly/Weekly/Daily (hanya bila >1 jenis); Weekly → Last week; Last month → 1 kad ringkasan setiap staff mingguan, butang minggu buka minggu itu, bayar dari situ.
- Slip: View → slip dalam app → Download / Share (WhatsApp) di APK back office (TWA); History (kad Payroll + Edit staff) → slip gabungan bulan.
- Belum dibuat (tunggu pengguna): ringkasan sama untuk staff HARIAN yang dibayar mingguan dalam paparan bulan.

## Tutup sesi (7 Dis, di `main`; app v92)
- Rekod → Tutup sesi: isi QR + cash −30 (butang +/−), tanda Ais 70 → Save → Records ada Jualan Cash 40 + QR (tiada ais berganda).
- Report → Share summary: SALE MALAM tunjuk "CASH RM-30" + "AIS RM70", TOTAL SALE sama dengan WhatsApp staf.
- Staff: borang hanya nampak belanja yang dia key in sendiri hari ini; guna "Other drawer spending" untuk yang lain.
- (Kemas kini, app v93) Rekod dibuka terus ke Tutup sesi; Key In tab kedua. Cuba "Add drawer spending not keyed in yet" (Ais 70 + gambar resit) → Rekod ada Ais (Money out, Cash, resit) + jualan.

## Harga terbuka POS (9 Dis, Fasa 44; SELEPAS migration dijalankan di production)
- Edit menu → tambah "Kuih Timbang", tick "Open price", Save. Di kaunter: tekan menu → papan kekunci harga → taip 1235 → RM 12.35 → Add to order.
- Bayar → Today/Rekod: jumlah ikut harga yang ditaip; resit nama menu + harga betul. Cuba pecah bil dan bil terbuka (simpan, buka semula).
- Cuba jualan offline dengan menu open price (harga sampai betul bila talian pulang).
- Di tablet sebenar: saiz butang kalkulator selesa? Papan kekunci fizikal (kalau ada) berfungsi.
