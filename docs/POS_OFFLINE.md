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

## Bahagian B: simpan bil, bayar dan hantar offline (SIAP; Fasa 33 aktif di production 1 Dis, bayar offline terbukti di phone pengguna)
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

Status B: `pos/js/outbox.js` (IndexedDB `bp-pos-outbox`), `app.js` (`saveBillOffline`, `finishOfflinePay`, `syncOutbox`, `sendBill`, dialog "Unsent sales"),
`supabase/migrations/20261201_fasa33_bayar_offline_pos.sql` (`pos_pay_order_offline`, `pos_offline_ready`) + `supabase/tests/20261201_fasa33_ujian.sql`.
- Migration: diuji tempatan pada DB yang dibina dari repo (ujian Fasa 30/31/32 0 gagal dahulu), ujian Fasa 33 0 gagal, 8 mutasi semuanya ditangkap.
- App: `tests/pos-offline-sale.test.js` (simpan bil, buka semula, bayar, hantar, ditolak + "Send anyway", kunci 24 jam).
- Tanpa migration: `st.hasOfflinePay = false` (probe `pos_offline_ready`): simpan bil offline BOLEH, bayar offline dimatikan dengan mesej.
- Peti keluar: rekod ditolak pelayan (bukan ralat rangkaian) KEKAL dengan sebab, tak dibuang; dialog "Unsent sales" ada Retry dan "Send anyway" (owner/admin: `pos_pay_order` biasa, masa bayar = sekarang).
- Tutup shift dan log keluar disekat selagi ada jualan belum dihantar. `kQty` = kuantiti yang sudah dicetak ke dapur (elak slip berganda bila dihantar).
- Belum diuji: tablet sebenar, cetak resit offline pada printer sebenar, sekatan tutup shift melalui UI (kod `pendingBlock` dalam shift.js).

## Bahagian C: kemas (APP SIAP 1 Dis; tinggal ujian di kedai)
- Skrin "Jualan belum dihantar" (senarai + cuba semula + sebab gagal + "Send anyway" owner/admin): SIAP sejak Bahagian B (chip "N belum dihantar" -> dialog).
- Ujian kiraan rawak tablet vs database (macam Gaji Fasa 20): SIAP. Kiraan jumlah tablet dipindahkan ke `pos/js/calc.js` (tiada import; masuk SHELL `pos/sw.js`) supaya ujian
  guna kod SEBENAR. `tests/pos-calc-random.test.js` jana 1500 bil rawak (harga, pilihan harga penuh, add-on, kuantiti, diskaun RM dan %, separuh sen tepat, harga perangkap float,
  bil RM0, diskaun terlalu besar/kecil/lebih 100%, duit diterima dan tak cukup), kira di tablet (pelayar) dan di database tempatan (`pos_pay_order` sebenar) dan banding sen demi sen.
  Keputusan 1 Dis: 0 beza pada beberapa seed (20261201, 7). Ujian mutasi: 7 daripada 8 kerosakan sengaja pada calc.js ditangkap (yang lagi satu, "lebih 100% dibenarkan",
  setara: tetap ditolak oleh semakan "diskaun sama/lebih dari bil"). `tests/pos-discount-ui.test.js` uji skrin bayar diskaun. Ubah kiraan di calc.js ATAU database = ubah dua-dua dan jalankan ujian ini.
- Ujian di kedai (putuskan wifi, jual 5 order, sambung semula, tutup shift, semak Rekod: kini dua baris sahaja ikut kaedah bayaran, Fasa 34), dengan printer: BELUM (pengguna).
- Bayar offline terbukti di phone pengguna 1 Dis (1 order QR). Resit offline pada printer sebenar belum diuji.
