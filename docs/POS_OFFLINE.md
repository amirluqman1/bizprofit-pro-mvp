# POS Offline (P8): keputusan dan pelan

Keputusan pengguna 1 Dis 2026 (selepas soalan di awal fasa):

| Perkara | Keputusan |
|---|---|
| Boleh buat tanpa internet | **Jual & bayar terus** DAN **bil terbuka** (pindaan pengguna 1 Dis: pelanggan makan dulu, bayar kemudian). Simpan bil, buka semula, tambah item, slip dapur, bayar: boleh offline. Batal bil berisi (owner/admin + sebab), refund, edit menu, Today/Summary, buka/tutup shift, cash in/out: PERLU internet. Bil baharu offline yang belum dihantar boleh dibuang di tablet. |
| Log masuk, buka shift | Perlu internet. Tablet mesti pernah dibuka dengan internet (menu & akaun disimpan di tablet). |
| Had masa offline | **24 jam** tanpa hantar jualan, selepas itu POS dikunci sehingga disambung. |
| Tutup shift | Hanya boleh bila SEMUA jualan offline sudah dihantar. |
| Masa jualan di laporan | **Masa bayar sebenar** (bukan masa dihantar). Perlu migration (lihat Bahagian B). |
| Nombor order pada resit offline | **Tiada nombor** (resit sama macam biasa tanpa `#nombor`). Pelanggan tak nampak "OFF-001". Nombor order memang hanya muncul bila tetapan nombor order dihidupkan (lalai Off). |

## Bahagian A: buka POS tanpa internet (SIAP, app sahaja, tiada migration)
- `pos/sw.js` (service worker, skop `pos/`): rangkaian dahulu, jatuh balik ke simpanan. Tidak menyentuh panggilan Supabase.
  **Fail baharu dalam `pos/` atau `app/js` yang diimport POS: tambah ke `SHELL` dalam `pos/sw.js` dan naikkan `CACHE`.**
- `pos/js/offline.js`: `ping()` (ada talian ke pelayan?), gambaran (snapshot) akaun + data outlet (menu, kategori, modifier, pilihan,
  add-on, kaedah bayar, tetapan, shift) dalam `localStorage` (`bp.pos.snap.*`), dipadam bila log keluar.
- `app.js`: `st.offline`; `boot()` ping dahulu; tiada talian = guna sesi + gambaran tersimpan; chip "Offline"; semak talian setiap 10 saat
  dan sambung semula automatik; `needOnline()` sekat tindakan yang perlu database. Bahagian B menggantikan sekatan pada butang Bayar.
- Diuji (Playwright): 22 fail disimpan, buka tanpa talian dari simpanan, menu + troli jalan, Bayar/Bil disekat, sambung semula automatik.

## Bahagian B: jual & bayar offline (BELUM)
App:
0. Bil terbuka offline: simpan setiap bil (troli penuh, termasuk penanda `saved`) dalam IndexedDB; senarai "Open bills" offline = bil tersimpan di tablet + gambaran bil terbuka dari pelayan (dikemas kini bila ada talian). Hantar = ulang `syncCart` (idempotent: ID dijana di tablet, upsert abaikan salinan, kuantiti hantar nilai mutlak). Bil yang diubah di tablet lain semasa offline: gabung ikut ID item; nilai kuantiti terakhir menang. Risiko: bil offline hanya wujud di tablet itu sehingga dihantar (tablet rosak = hilang), kerana itu had 24 jam + amaran.
1. Bayar offline: bina jumlah di tablet (sen integer, kiraan diskaun sama dengan `discountCalc`), cetak resit dari data tablet
   (tanpa nombor order), simpan jualan dalam IndexedDB: `{ orderId, lines (id, menuId, qty, note, mods, variantId, parentId), meta, method, cash,
   discount, paidAt, expectedTotal }`. ID order/item dijana di tablet (sudah begitu), jadi hantar semula tak mencipta salinan.
2. Penghantaran: upsert order + item (kod `syncCart` sedia ada), kemudian bayar dengan masa bayar sebenar + jumlah dijangka.
   Gagal kerana ralat sebenar (bukan rangkaian) = tandakan "perlu semakan", JANGAN buang.
3. Amaran "N jualan belum dihantar" di bar atas; kunci POS selepas 24 jam; sekat Tutup shift selagi ada yang belum dihantar.
Database (PERLU IZIN pengguna sebelum dijalankan; uji tempatan dulu):
- `pos_pay_order` (Fasa 32) tetapkan `paid_at = now()`. Perlu cara hantar masa bayar sebenar dan jumlah dijangka. Cadangan: fungsi pembalut
  `pos_pay_order_offline(order, kaedah, tunai, jenis, nilai, sebab, p_paid_at, p_expected_total)` yang memanggil `pos_pay_order` (kiraan jumlah tak diubah),
  menolak jika jumlah tak sama dengan `p_expected_total`, jika `p_paid_at` di masa depan, lebih 48 jam lalu atau sebelum shift dibuka, kemudian tetapkan `paid_at`.
- `pos_offline_ready()` supaya app tahu migration sudah dijalankan (app tahan DB lama: offline jual dimatikan sehingga ada).
- Semak trigger `pos_orders_shift_guard` (shift diisi masa bayar) dan `pos_post_shift` (tarikh transaksi = tarikh bayar KL) berfungsi dengan `paid_at` lampau.
- Ujian: peranan, syarikat lain, jumlah tak sama, masa lampau/masa depan, dihantar dua kali (selamat), ujian mutasi.

## Bahagian C: kemas (BELUM)
Skrin "Jualan belum dihantar" (senarai + cuba semula + sebab gagal), ujian ratusan kes kiraan rawak tablet vs database (macam Gaji Fasa 20),
ujian di kedai (putuskan wifi, jual 5 order, sambung semula, tutup shift, semak Rekod).
