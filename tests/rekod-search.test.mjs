// Ujian carian Sejarah (app/js/search.js): penapis PostgREST selamat + padanan jumlah dalam sen.
//   node tests/rekod-search.test.mjs $(pwd)
import assert from 'node:assert/strict';
const { searchFilters, cleanTerm, parseAmount } = await import(process.argv[2] + '/app/js/search.js');

// kosong / hanya simbol = tiada carian
assert.deepEqual(searchFilters(''), []); assert.deepEqual(searchFilters('  '), []); assert.deepEqual(searchFilters('%_,()"'), []);
// satu perkataan teks: 4 lajur teks sahaja
const [a] = searchFilters('rotinas');
assert.equal(a, 'description.ilike.*rotinas*,category.ilike.*rotinas*,reference_no.ilike.*rotinas*,payment_method.ilike.*rotinas*');
// perkataan berbeza = penapis berasingan (DAN)
assert.equal(searchFilters('rotinas ayam').length, 2);
// had 5 perkataan
assert.equal(searchFilters('a b c d e f g').length, 5);
// aksara berbahaya dibuang: tiada koma/kurungan/petikan/kad liar tersisa dalam nilai
for (const bad of ['a,b', 'x)or(id.gt.0', 'a"b', 'a\\b', '100%', 'a_b', '*']) {
  for (const f of searchFilters(bad)) for (const v of f.match(/\*[^*]*\*/g) || []) assert.ok(!/[%_"\\,()]/.test(v.slice(1, -1)), 'bocor: ' + f);
}
// suntikan: "x),id.gt.0" mesti kekal satu lajur-ilike, bukan syarat baru
const inj = searchFilters('x),id.gt.0');
assert.ok(inj.every(f => f.split(',').every(p => /^(description|category|reference_no|payment_method|amount|and\(amount)\./.test(p) || /^amount\.lt/.test(p))), 'suntikan: ' + inj);
// jumlah: bulat → julat N.00–N.99 ; satu perpuluhan → julat 0.1 ; dua = tepat
assert.deepEqual(parseAmount('219'), { sen: 21900, step: 100 });
assert.deepEqual(parseAmount('219.5'), { sen: 21950, step: 10 });
assert.deepEqual(parseAmount('219.05'), { sen: 21905, step: 1 });
assert.deepEqual(parseAmount('1,516.59'), { sen: 151659, step: 1 });
assert.deepEqual(parseAmount('RM8'), { sen: 800, step: 100 });
assert.equal(parseAmount('ayam'), null); assert.equal(parseAmount('1.234'), null); assert.equal(parseAmount('12a'), null);
assert.ok(searchFilters('219')[0].endsWith(',and(amount.gte.219.00,amount.lt.220.00)'));
assert.ok(searchFilters('219.5')[0].endsWith(',and(amount.gte.219.50,amount.lt.219.60)'));
assert.ok(searchFilters('8.55')[0].endsWith(',amount.eq.8.55'));
assert.ok(searchFilters('0.99')[0].endsWith(',amount.eq.0.99'));
assert.ok(searchFilters('9.9')[0].endsWith(',and(amount.gte.9.90,amount.lt.10.00)'));   // lintas sempadan ringgit
// pemisah ribu dibuang: "1,516.59" = satu perkataan = RM 1516.59 tepat
assert.equal(cleanTerm('1,516.59'), '1516.59'); assert.equal(searchFilters('1,516.59').length, 1);
assert.ok(searchFilters('1,516.59')[0].endsWith(',amount.eq.1516.59'));
assert.equal(cleanTerm('ayam,telur'), 'ayam telur');
// awalan RM sebelum nombor dibuang, tetapi perkataan lain yang mengandungi "rm" tidak disentuh
assert.equal(cleanTerm('RM 219'), '219'); assert.equal(cleanTerm('rm219'), '219'); assert.equal(cleanTerm('RM 1,516.59'), '1516.59');
assert.equal(cleanTerm('farm 2'), 'farm 2'); assert.equal(cleanTerm('rm'), 'rm');
assert.equal(cleanTerm('a'.repeat(100)).length, 60);
console.log('OK rekod-search');
