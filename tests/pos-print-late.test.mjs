// Ujian "laci terbuka sendiri + resit keluar sendiri" (6 Dis): cetakan lewat dibatalkan, satu cetakan pada satu masa,
// laci tak dibuka dua kali bila chunk "gagal" tapi sebenarnya sampai, dan log cetakan.
//   node tests/pos-print-late.test.mjs $(pwd)
import assert from 'node:assert/strict';
const repo = process.argv[2];
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const DRAWER = [0x1B, 0x70, 0x00, 0x19, 0xFA, 0x1B, 0x70, 0x01, 0x19, 0xFA];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const count = (hay, needle) => { let n = 0; for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((b, k) => hay[i + k] === b)) n++; return n; };

// write(part, n) -> boleh tangguh / lontar ralat. Bait direkod dalam got (apa yang SAMPAI ke printer).
async function setup(write) {
  const got = []; let n = 0;
  const ch = { properties: { writeWithoutResponse: true, write: false }, async writeValueWithoutResponse(part) { n++; await write(part, n, got); } };
  const dev = { id: 'd1', name: 'Fake', gatt: { connected: true, async connect() { return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } }; } }, addEventListener() {} };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: { requestDevice: async () => dev } } });
  mem.clear();
  const printer = await import(repo + '/pos/js/printer.js?x=' + Math.random());
  await printer.choose();
  return { printer, got };
}
const receipt = (printer, txt, drawer) => { const p = printer.escpos().init(); if (drawer) p.drawer(); for (let i = 0; i < 8; i++) p.text(`${txt} line ${i} ............`); return p.feed(4).cut().bytes(); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

await check('A: cetakan automatik lewat (>45s dari tekanan) dibatalkan: tiada bait, tiada laci, ralat STALE, dilog', async () => {
  const { printer, got } = await setup(async (p, n, got) => { got.push(...p); });
  await assert.rejects(printer.print(receipt(printer, 'SALE', true), { label: 'Receipt #9', since: Date.now() - 46000 }), /STALE/);
  assert.equal(got.length, 0);
  const log = printer.printLog();
  assert.equal(log[0].label, 'Receipt #9'); assert.equal(log[0].ok, false); assert.equal(log[0].err, 'STALE');
});

await check('B: dalam had masa -> dicetak penuh, laci sekali, log ok + drawer', async () => {
  const { printer, got } = await setup(async (p, n, got) => { got.push(...p); });
  const b = receipt(printer, 'SALE', true);
  await printer.print(b, { label: 'Receipt #10', since: Date.now() - 5000 });
  assert.deepEqual(got, [...b]); assert.equal(count(got, DRAWER), 1);
  const e = printer.printLog()[0]; assert.equal(e.ok, true); assert.equal(e.drawer, true); assert.ok(e.at - e.since >= 5000);
});

await check('C: dua cetakan serentak TIDAK bercampur (satu demi satu, ikut turutan)', async () => {
  const { printer, got } = await setup(async (p, n, got) => { await sleep(15); got.push(...p); });
  const a = receipt(printer, 'AAAA', true), b = receipt(printer, 'BBBB', false);
  await Promise.all([printer.print(a, { label: 'A' }), printer.print(b, { label: 'B' })]);
  assert.deepEqual(got, [...a, ...b], 'bait bercampur antara dua cetakan');
});

await check('D: chunk pertama "gagal" (had masa) tapi SEBENARNYA sampai -> laci TIDAK dibuka dua kali', async () => {
  const { printer, got } = await setup(async (p, n, got) => { got.push(...p); if (n === 1) throw new Error('Write timeout.'); });
  const b = receipt(printer, 'SALE', true);
  await printer.print(b, { label: 'Receipt #11' });
  assert.equal(count(got, DRAWER), 1, 'arahan laci sampai ' + count(got, DRAWER) + ' kali');
  assert.equal(printer.printLog()[0].retry, 'Write timeout.');
});

await check('E: chunk gagal SEBENAR (tak sampai) -> baki resit tetap dihantar dari bait terakhir (tiada bait hilang selain laci)', async () => {
  const { printer, got } = await setup(async (p, n, got) => { if (n === 2) throw new Error('GATT busy'); got.push(...p); });
  const b = receipt(printer, 'SALE', false);
  await printer.print(b);
  assert.deepEqual(got, [...b]);
});

await check('F: cetakan pertama tergantung lama -> cetakan seterusnya yang terlalu lewat dibatalkan, bukan dicetak kemudian', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const { printer, got } = await setup(async (p, n, got) => { if (n === 1) await gate; got.push(...p); });
  const first = printer.print(receipt(printer, 'ONE', false), { label: 'one' });
  const second = printer.print(receipt(printer, 'TWO', true), { label: 'two', since: Date.now() - 44990 });
  await sleep(50); release();
  await first;
  await assert.rejects(second, /STALE/);
  assert.equal(count(got, DRAWER), 0, 'laci dibuka oleh cetakan lewat');
});

await check('G: log simpan 40 entri terakhir sahaja, terbaru dahulu', async () => {
  const { printer } = await setup(async (p, n, got) => { got.push(...p); });
  for (let i = 0; i < 45; i++) await printer.print(new Uint8Array([0x0A]), { label: 'x' + i });
  const log = printer.printLog();
  assert.equal(log.length, 40); assert.equal(log[0].label, 'x44'); assert.equal(log[39].label, 'x5');
});
