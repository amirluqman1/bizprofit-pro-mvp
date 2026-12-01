// Kiraan jumlah bil POS di tablet (sen, integer). Tablet hanya ANGGAR untuk paparan dan jualan offline;
// DATABASE mengira muktamad (pos_pay_order). Offline, bayar ditolak kalau dua kiraan ini tak sama (Fasa 33),
// jadi fail ini mesti sama dengan database. Dibahagi dari app.js supaya ujian rawak (tests/pos-calc-random.test.js)
// boleh guna kod SEBENAR yang sama. Fail ini tiada kebergantungan (jangan import apa-apa).
export const sen = n => Math.round(Number(n || 0) * 100);
// mods = [{ price }] (add-on / extra berbayar); harga seunit = harga asas (atau pilihan harga penuh) + jumlah modifier.
export const modPriceSen = mods => (mods || []).reduce((a, m) => a + sen(m.price), 0);
export const unitSen = l => sen(l.price) + modPriceSen(l.mods);
export const subtotalSen = lines => lines.reduce((a, l) => a + unitSen(l) * l.qty, 0);

// Nilai diskaun yang ditaip -> 1/100 (sen untuk RM, 1/100 % untuk peratus), dan nilai (2 titik perpuluhan) yang dihantar ke database.
export const discountUnits = input => Math.round(Number(input) * 100);
export const discountArg = input => discountUnits(input) / 100;

// type 'rm' | 'peratus'; v = discountUnits(...); subSen = jumlah bil dalam sen.
// Peratus dibundar ke sen, separuh ke atas: floor((2*sub*v + 10000) / 20000) = round() di database.
// err: '' sah | 'none' belum diisi | 'over100' | 'small' (jadi 0 sen) | 'big' (sama atau lebih dari bil)
export function discountSen(type, v, subSen) {
  if (!(v > 0)) return { sen: 0, err: 'none' };
  if (type === 'peratus' && v > 10000) return { sen: 0, err: 'over100' };
  const d = type === 'rm' ? v : Math.floor((2 * subSen * v + 10000) / 20000);
  if (d <= 0) return { sen: 0, err: 'small' };
  if (d >= subSen) return { sen: 0, err: 'big' };
  return { sen: d, err: '' };
}
