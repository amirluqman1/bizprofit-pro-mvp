// Ujian service worker app: activate hanya padam cache bizprofit-app-* lama (bukan cache POS / projek lain).
//   node tests/app-sw.test.mjs $(pwd)

import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src = fs.readFileSync(process.argv[2] + '/app/sw.js', 'utf8');
const current = /const CACHE = '([^']+)'/.exec(src)[1];   // versi semasa dibaca dari sw.js supaya ujian tak patah bila versi dinaikkan
const store = new Set(['bizprofit-app-v1', current, 'bizprofit-pos-v2', 'cache-projek-lain']);
let onActivate; const self = { addEventListener: (n, f) => { if (n === 'activate') onActivate = f; }, clients: { claim: async () => {} }, location: { origin: 'x' } };
const caches = { keys: async () => [...store], delete: async k => store.delete(k) };
vm.runInNewContext(src, { self, caches, URL, Request, fetch: async () => {} });
let p; onActivate({ waitUntil: x => { p = x; } }); await p;
assert.ok(store.has('bizprofit-pos-v2'), 'cache POS terpadam!'); assert.ok(store.has('cache-projek-lain'), 'cache projek lain terpadam!');
assert.ok(store.has(current), 'cache semasa terpadam'); assert.ok(!store.has('bizprofit-app-v1'), 'cache app lama patut dipadam');
console.log('OK sw activate:', [...store].join(', '));
