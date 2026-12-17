# Seterusnya, ikut keutamaan (dipindah dari CLAUDE.md, 2 Dis)

Tanya pengguna dahulu sebelum mula.

### Seterusnya (ikut keutamaan; tanya pengguna dahulu sebelum mula)
**(17 Dis) Payroll setanding PayrollPanda: pelan dipersetujui pengguna (tanya sebelum mula setiap fasa; migration tak pernah dijalankan tanpa pengguna).**
- A1 elaun & potongan berbaris: SIAP dan AKTIF 17 Dis (migration dijalankan, app di `main`, pengguna uji okey). Lihat `docs/SEJARAH_FASA.md` (Fasa 44). A3 advance ansuran: DITULIS dan diuji 17 Dis (Fasa 45), menunggu migration `20261217_fasa45_advance_ansuran.sql` dijalankan pengguna + merge. Seterusnya A2.
- A2 kadar OT boleh ditetapkan setiap syarikat + kalendar cuti umum -> B fail bayaran Maybank (PERLU template rasmi M2U Biz/Maybank2E daripada pengguna; tanya: bank lain? status slip lepas export, cadangan: tandakan sendiri)
  -> C KWSP/PERKESO/EIS (jadual rasmi terkini, pengguna/akauntan sahkan; tanya: warganegara/asing, siapa buat caruman) -> D borang EA/fail agensi. PCB paling belakang (mula dengan medan input nilai PCB sahaja; pengguna: "jauh dulu pun takpe").
- Maklumat bank pekerja (nama bank, no akaun, no IC) belum ada dalam `employees`; perlu untuk B. Jangan commit data sebenar (repo PUBLIC).

**(7 Dis) 3 permintaan pelanggan, DIPERSETUJUI pengguna; buat ikut susunan ini, tanpa migration:**
- ~~**A. POS: resit boleh dibuka tanpa cetak**~~ **SIAP 7 Dis** (di `main`): butang View / tekan baris di Today → dialog resit (bait `receiptBytes()` dinyahkod oleh `printer.toLines()`, jadi sama persis dengan kertas), butang Print di dalam; ujian `tests/pos-receipt-view.test.js`. Perlu disahkan pengguna di tablet. Tab Today sekarang cuma ada butang Print (`renderToday()` dalam `pos/js/app.js`).
  Tambah butang "View" / tekan baris order, dan papar resit atas skrin sama macam cetakan (32 aksara; data dari `fetchReceipt()`, susunan sama dengan `receiptBytes()`), dengan butang Print di dalamnya.
- **B. SIAP 7 Dis (cabang `ccr-af7a8b4e-6ax9h2`, tunggu "merge?"): lihat `docs/SEJARAH_FASA.md`.** ~~Payroll: asingkan Weekly / Monthly / Daily~~ (`app/js/pages/pekerja.js`, `renderPayroll()`; cabang kerja + tanya "merge?").
  Punca keliru: default "This month" mencampur semua staff; staff mingguan dalam paparan bulan keluar sampai 3 kad
  (slip minggu dibayar yang bertindih + baki hari belum dibayar dengan "x.xx weeks") + kepala "3 payslips / 1 combined slip".
  Reka bentuk dipersetujui: tab ikut jenis gaji (hanya muncul bila syarikat ada >1 jenis); tab Weekly guna preset This week / **Last week (baru)**, 1 staff = 1 kad;
  paparan bulan untuk staff mingguan = SATU ringkasan ("Dis: 3 slip mingguan, 2 dibayar, 1 belum · RM") + butang 1 combined slip; tab Monthly kekal macam sekarang.
  Kiraan gaji, tak hadir, OT, advance, slip dibayar (terkunci), elak bayar dua kali: TIDAK berubah (paparan sahaja).
- **C. SIAP 7 Dis (cabang sama, tunggu "merge?").** ~~Slip gaji: preview + sejarah slip~~ (cabang kerja + tanya "merge?"). Sekarang setiap butang slip terus buat PDF (`makePdf()` → dialog Share/Download).
  Pilihan dipersetujui: (1) butang "View" papar slip dalam app (HTML dari `slipData()` / `comboData`, Share & Download di dalamnya);
  (3) senarai "Payslip history" setiap staff dengan label jelas ("Slip mingguan 1–7 Dis", "Slip gabungan Dis (4 slip)"), tekan untuk lihat.
  JANGAN guna iframe PDF (tak jalan di Chrome Android / TWA).
- Ingat: naikkan `CACHE` `app/sw.js` / `pos/sw.js`, teks baru dalam `t()` + `i18n-ms.js`, uji Playwright 375px (owner, admin, staff; EN & BM).

0. **(2 Dis) Jualan POS sudah di `main`** (dimerge atas arahan pengguna). Tinggal: minta pengguna uji dengan data sebenar. Lanjutan kalau diminta: eksport CSV, buka kepada manager (perlu migration RLS), senarai order bagi satu hari.
0b. **(2 Dis) Maklum balas ujian tablet POS natif** (senarai "Perlu disahkan" di atas). Kalau offline dalam WebView gagal: bundel fail POS dalam APK. Kosmetik: jalur belakang bar status putih/hitam ikut tetingkap (baiki dengan `android:windowBackground` dalam `build.mjs` + APK baru, versionCode 3).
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

