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
