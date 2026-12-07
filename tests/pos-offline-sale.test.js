// Ujian Offline POS Bahagian B: simpan bil, buka semula, bayar tanpa talian, hantar bila talian kembali (Playwright + Supabase palsu).
// Tiada npm dalam repo; jalankan dari luar:
//   python3 -m http.server 8765        (dari root repo)
//   PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-offline-sale.test.js
// (SW perlu 'allow' kerana muat semula tanpa talian dilayan oleh service worker; context.route untuk permintaan SW.)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS;
const BASE = process.env.BASE || 'http://localhost:8765';
const REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const TABLES = {
  '/rest/v1/staff_profiles': [{ role: 'admin', outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
  '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
  '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }, { id: 'm2', name: 'Teh', selling_price: 2.5, category: 'Makan', available: true, sort_order: 2 }],
  '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
  '/rest/v1/pos_shifts': [{ id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }]
};

(async () => {
  const browser = await chromium.launch(); const errors = []; const writes = []; const mode = { payFail: false };
  const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', 'en'); }, [REF, SESSION]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    const body = req.postData() || '';
    if (req.method() !== 'GET') writes.push(`${req.method()} ${p.split('/').pop()} ${body}`);
    if (p.endsWith('/rpc/pos_pay_order_offline')) {
      if (mode.payFail) return json({ message: 'Jumlah tidak sama: resit tablet RM 9.00, pangkalan data RM 8.00.' }, 400);
      const a = JSON.parse(body); return json({ total: a.p_expected_total, subtotal: a.p_expected_total, discount: 0, change: 0, order_no: null, already_paid: false });
    }
    if (p.endsWith('/rpc/pos_pay_order')) return json({ total: 5, subtotal: 5, discount: 0, change: 0, order_no: null, already_paid: false });
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  const outbox = () => page.evaluate(() => new Promise(res => { const q = indexedDB.open('bp-pos-outbox', 1); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('bills')) return res([]); const g = db.transaction('bills').objectStore('bills').getAll(); g.onsuccess = () => res(g.result); }; q.onerror = () => res([]); }));
  const chip = () => page.evaluate(() => ({ sync: document.getElementById('syncChip').hidden ? null : document.getElementById('syncChip').textContent + (document.querySelector('#syncChip use[href="#i-alert"]') ? '⚠' : ''), offline: !document.getElementById('netChip').hidden }));
  const goOffline = async () => { await ctx.setOffline(true); await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(400); };
  const online = async cond => { await ctx.setOffline(false); await page.waitForFunction(cond, null, { timeout: 30000 }); await page.waitForTimeout(700); };

  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  await page.reload(); await page.waitForSelector('#menuGrid .mi');           // SW mengawal halaman
  await goOffline();
  assert.equal((await chip()).offline, true, 'chip Offline patut nampak');

  // 1) simpan bil offline
  await page.click('#menuGrid .mi >> nth=0'); await page.fill('#billLabel', 'Meja 5'); await page.click('#saveBill'); await page.waitForTimeout(400);
  let box = await outbox(); assert.equal(box.length, 1); assert.equal(box[0].pay, null, 'bil terbuka belum dibayar'); assert.equal(box[0].cart.label, 'Meja 5');
  assert.match((await chip()).sync, /^1 unsent/);
  console.log('OK 1: bil disimpan offline, chip "1 unsent"');

  // 2) senarai bil offline -> buka -> tambah item -> bayar tunai
  await page.click('[data-view="bills"]'); await page.waitForTimeout(300);
  assert.equal(await page.locator('#viewBills .row').count(), 1); assert.match(await page.textContent('#viewBills .row'), /Meja 5/);
  await page.click('#viewBills [data-open]'); await page.click('#menuGrid .mi >> nth=1');
  assert.equal((await page.textContent('#cart .total b')).trim(), 'RM 7.50', 'RM5 + RM2.50');
  await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]'); await page.fill('#cashIn', '10'); await page.click('#payConfirm'); await page.waitForTimeout(500);
  assert.equal((await page.textContent('#doneTotal')).trim(), 'RM 7.50'); assert.match(await page.textContent('#doneChange'), /RM 2\.50/);
  assert.equal(await page.evaluate(() => !document.getElementById('syncChip').hidden), true, 'chip "belum dihantar" patut nampak');
  box = await outbox(); assert.equal(box.length, 1, 'satu rekod sahaja (bil yang sama dibayar)'); assert.equal(box[0].pay.expectedSen, 750); assert.equal(box[0].pay.method, 'Cash');
  assert.ok(Math.abs(Date.now() - new Date(box[0].pay.paidAt).getTime()) < 60000, 'masa bayar = masa jualan sebenar');
  await page.click('#doneNext');
  console.log('OK 2: buka bil offline, tambah item, bayar RM7.50 tunai RM10 (baki RM2.50)');

  // 3) talian kembali: dihantar (order, item, bayar dengan masa + jumlah), peti keluar kosong
  writes.length = 0;
  await online(() => document.getElementById('syncChip').hidden && document.getElementById('netChip').hidden);
  assert.deepEqual(await outbox(), [], 'peti keluar kosong selepas dihantar');
  const pay = writes.find(w => w.startsWith('POST pos_pay_order_offline')); assert.ok(pay, 'pos_pay_order_offline dipanggil');
  const a = JSON.parse(pay.slice(pay.indexOf('{'))); assert.equal(a.p_expected_total, 7.5); assert.equal(a.p_payment_method, 'Cash'); assert.equal(a.p_cash_received, 10); assert.ok(a.p_paid_at);
  assert.ok(writes.findIndex(w => w.startsWith('POST pos_orders')) < writes.indexOf(pay), 'order dihantar sebelum bayar');
  assert.ok(writes.some(w => w.startsWith('POST pos_order_items')), 'item dihantar');
  console.log('OK 3: dihantar bila talian kembali (order, item, bayar dengan p_paid_at + p_expected_total)');

  // 4) ditolak pelayan: kekal dalam peti keluar dengan sebab; "Send anyway" (admin) guna pos_pay_order biasa
  await goOffline();
  await page.click('#menuGrid .mi >> nth=0'); await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]'); await page.fill('#cashIn', '5'); await page.click('#payConfirm'); await page.waitForTimeout(400); await page.click('#doneNext');
  mode.payFail = true;
  await online(() => !document.getElementById('syncChip').hidden && document.getElementById('netChip').hidden);
  await page.waitForTimeout(1200);
  box = await outbox(); assert.equal(box.length, 1); assert.match(box[0].error, /Jumlah tidak sama/); assert.match((await chip()).sync, /⚠/);
  await page.click('#syncChip'); await page.waitForTimeout(200);
  assert.ok(await page.locator('[data-retry]').count(), 'butang Retry'); assert.ok(await page.locator('[data-force]').count(), 'butang Send anyway untuk admin');
  writes.length = 0; await page.click('[data-force]'); await page.waitForTimeout(600);
  assert.ok(writes.some(w => w.startsWith('POST pos_pay_order ')), 'pos_pay_order biasa dipanggil'); assert.deepEqual(await outbox(), []);
  console.log('OK 4: ditolak pelayan kekal dengan sebab; "Send anyway" menghantar dan mengosongkan peti keluar');
  await page.keyboard.press('Escape'); mode.payFail = false;

  // 5) had 24 jam
  await page.evaluate(() => new Promise(res => { const q = indexedDB.open('bp-pos-outbox', 1); q.onsuccess = () => { const tx = q.result.transaction('bills', 'readwrite'); tx.objectStore('bills').put({ id: 'old-1', outletId: 'o1', createdAt: Date.now() - 25 * 3600e3, updatedAt: Date.now(), cart: { id: 'old-1', existing: false, type: 'makan_sini', table: '', label: '', lines: [] }, pay: null, error: 'x' }); tx.oncomplete = res; }; }));
  await goOffline();
  await page.click('#menuGrid .mi >> nth=0'); await page.click('#saveBill'); await page.waitForTimeout(300);
  assert.match(await page.textContent('#toast'), /over 24 hours/); assert.equal((await outbox()).length, 1, 'tiada rekod baru selepas dikunci');
  console.log('OK 5: jualan offline dikunci bila ada yang belum dihantar lebih 24 jam');

  assert.deepEqual(errors, [], 'tiada ralat halaman: ' + errors.join(' | '));
  await browser.close(); console.log('SEMUA OK');
})().catch(e => { console.error(e); process.exit(1); });
