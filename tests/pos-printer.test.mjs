// Ujian cetak: chunk gagal separuh jalan tak boleh hantar semula bait yang dah sampai.
//   node tests/pos-printer.test.mjs $(pwd)

import assert from 'node:assert/strict';
const repo = process.argv[2];
const mk = failAt => {
  const got = []; let calls = 0;
  const ch = { properties: { writeWithoutResponse: true, write: false },
    async writeValueWithoutResponse(part) { calls++; if (calls === failAt) throw new Error('GATT busy'); got.push(...part); } };
  const dev = { name: 'Fake', gatt: { connected: true, async connect() { return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } }; } }, addEventListener() {} };
  return { got, dev };
};
const run = async failAt => {
  const { got, dev } = mk(failAt);
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: { requestDevice: async () => dev } } });
  const printer = await import(repo + '/pos/js/printer.js?x=' + failAt + Math.random());
  await printer.choose();
  const bytes = new Uint8Array(450).map((_, i) => i % 251);
  await printer.print(bytes);
  return { got, bytes };
};
for (const failAt of [0, 1, 3, 5]) {    // 0 = tak gagal
  const { got, bytes } = await run(failAt);
  assert.equal(got.length, bytes.length, `failAt=${failAt}: panjang ${got.length} != ${bytes.length}`);
  assert.deepEqual(got, [...bytes], `failAt=${failAt}: bait tak sama / bergandaan`);
  console.log('OK failAt', failAt);
}

// ---------- Sambung semula automatik (Chrome Android: printer tidur / POS ditutup & dibuka semula) ----------
const mkDev = ({ hang = false } = {}) => {
  const st = { connects: 0, disconnects: 0, got: [], handlers: [], hang, up: false };
  const ch = { properties: { writeWithoutResponse: true, write: false }, async writeValueWithoutResponse(p) { if (!st.up) throw new Error('GATT disconnected'); st.got.push(...p); } };
  const gatt = { get connected() { return st.up; },
    async connect() {
      st.connects++;
      if (st.hang) return new Promise(() => {});                 // tergantung: tak pernah selesai
      st.up = true;
      return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } };
    },
    disconnect() { st.disconnects++; st.up = false; } };
  const dev = { id: 'dev-1', name: 'Fake', gatt, addEventListener(ev, fn) { if (ev === 'gattserverdisconnected') st.handlers.push(fn); } };
  st.drop = () => { st.up = false; st.handlers.forEach(fn => fn()); };   // printer tidur / keluar jangkauan
  return { st, dev };
};
const load = async (bluetooth, store = {}) => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } } });
  return import(repo + '/pos/js/printer.js?y=' + Math.random());
};
const wait = ms => new Promise(r => setTimeout(r, ms));

{ // 1. Terputus -> sambung semula sendiri (jeda pertama 1s)
  const { st, dev } = mkDev();
  const printer = await load({ requestDevice: async () => dev });
  await printer.choose();
  assert.equal(printer.status().connected, true);
  st.drop();
  assert.equal(printer.status().connected, false, 'patut terputus');
  await wait(1400);
  assert.equal(printer.status().connected, true, 'patut sambung semula sendiri');
  assert.equal(st.handlers.length, 1, 'pendengar tak boleh bertambah setiap sambung semula');
  console.log('OK auto-reconnect selepas terputus');
}
{ // 2. POS ditutup & dibuka semula: modul baharu, getDevices() + id yang diingat -> sambung tanpa senarai pilih
  const store = {};
  const a = mkDev(), b = mkDev();
  b.dev.id = 'dev-2';
  const p1 = await load({ requestDevice: async () => a.dev }, store);
  await p1.choose();
  assert.equal(JSON.parse(store['bp.pos.printer']).id, 'dev-1');
  let asked = 0;
  const p2 = await load({ requestDevice: async () => { asked++; return a.dev; }, getDevices: async () => [b.dev, a.dev] }, store);
  a.st.up = false; a.st.connects = 0;
  assert.equal(p2.known(), true);
  assert.equal(await p2.start(), true);
  assert.equal(p2.status().connected, true);
  assert.equal(a.st.connects, 1, 'patut sambung printer yang diingat');
  assert.equal(b.st.connects, 0, 'jangan sentuh peranti lain');
  assert.equal(asked, 0, 'tak boleh buka senarai pilih');
  console.log('OK buka semula POS -> sambung sendiri');
}
{ // 3. Sambungan tergantung -> berhenti ikut had masa, tak tersangkut
  const { st, dev } = mkDev({ hang: true });
  const printer = await load({ requestDevice: async () => dev, getDevices: async () => [dev] }, { 'bp.pos.printer': JSON.stringify({ id: 'dev-1' }) });
  const t0 = Date.now();
  assert.equal(await printer.reconnect({ timeout: 300 }), false);
  assert.ok(Date.now() - t0 < 1500, 'patut tamat ikut had masa');
  assert.equal(st.disconnects, 1, 'patut batalkan percubaan yang tergantung');
  console.log('OK had masa sambung');
}
{ // 4. Panggilan serentak berkongsi satu percubaan
  const { st, dev } = mkDev();
  const printer = await load({ requestDevice: async () => dev });
  await printer.choose(); st.drop(); st.connects = 0;
  const r = await Promise.all([printer.reconnect(), printer.reconnect(), printer.reconnect()]);
  assert.deepEqual(r, [true, true, true]);
  assert.equal(st.connects, 1, 'hanya satu connect()');
  console.log('OK satu percubaan untuk panggilan serentak');
}
{ // 5. Cetak semasa terputus -> sambung semula dulu, resit penuh, tiada bait bergandaan
  const { st, dev } = mkDev();
  const printer = await load({ requestDevice: async () => dev });
  await printer.choose(); st.drop();
  const bytes = new Uint8Array(300).map((_, i) => i % 251);
  await printer.print(bytes);
  assert.deepEqual(st.got, [...bytes]);
  console.log('OK cetak ketika terputus');
}
{ // 6. Printer tiada langsung -> NOT_CONNECTED (bukan tersangkut)
  const { dev } = mkDev({ hang: true });
  const printer = await load({ requestDevice: async () => dev });
  await assert.rejects(() => printer.print(new Uint8Array([1])), /NOT_CONNECTED/);
  console.log('OK tiada printer -> NOT_CONNECTED');
}
