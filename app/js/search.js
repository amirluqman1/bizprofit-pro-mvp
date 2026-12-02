// Carian transaksi (Rekod → History). Fungsi tulen, tiada import, supaya boleh diuji dalam Node.
// Setiap perkataan mesti padan SALAH SATU lajur (perkataan berbeza = DAN), contoh "rotinas ayam".
// Perkataan nombor juga dipadankan dengan jumlah: "219" = RM 219.00–219.99, "219.5" = RM 219.50–219.59, "219.50" tepat.

const TEXT_COLS = ['description', 'category', 'reference_no', 'payment_method'];
const MAX_WORDS = 5;       // lebih daripada ini diabaikan (elak query terlalu panjang)
const MAX_LEN = 60;        // panjang carian maksimum

// "RM 219" / "rm219" → "219" (awalan RM sebelum nombor dibuang). Pemisah ribu "1,516.59" → "1516.59".
// Buang aksara yang bermakna khas dalam penapis PostgREST (, ( ) " \ *) dan kad liar LIKE (% _).
// Lebih selamat daripada cuba melepaskannya satu-satu.
export const cleanTerm = s => String(s || '').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '').replace(/\brm\s*(?=\d)/gi, '').replace(/[,()"\\*%_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);

// "1,516.59" / "rm219" / "219" → { sen, step } dalam SEN (integer); null kalau bukan nombor.
// step = lebar julat: 100 (tiada perpuluhan), 10 (satu), 1 (dua digit = tepat).
export function parseAmount(word) {
  const w = word.toLowerCase().replace(/^rm/, '').replace(/,/g, '');
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(w);
  if (!m) return null;
  const dec = m[2] || '';
  const sen = Number(m[1]) * 100 + Number((dec + '00').slice(0, 2));
  return { sen, step: dec.length === 0 ? 100 : dec.length === 1 ? 10 : 1 };
}
const money = sen => `${Math.floor(sen / 100)}.${String(sen % 100).padStart(2, '0')}`;

// Pulangkan senarai ungkapan untuk `query.or(...)`, satu setiap perkataan. Kosong = tiada carian.
export function searchFilters(term) {
  const words = cleanTerm(term).split(' ').filter(Boolean).slice(0, MAX_WORDS);
  return words.map(w => {
    const parts = TEXT_COLS.map(c => `${c}.ilike.*${w}*`);
    const a = parseAmount(w);
    if (a) parts.push(a.step === 1 ? `amount.eq.${money(a.sen)}` : `and(amount.gte.${money(a.sen)},amount.lt.${money(a.sen + a.step)})`);
    return parts.join(',');
  });
}
