# Seterusnya, ikut keutamaan (dipindah dari CLAUDE.md, 2 Dis)

Tanya pengguna dahulu sebelum mula.

### Seterusnya (ikut keutamaan; tanya pengguna dahulu sebelum mula)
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

