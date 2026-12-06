// Ujian "laci terbuka sendiri + resit keluar sendiri" (6 Dis) di POS sebenar (Playwright + Supabase palsu + Bluetooth palsu).
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-pay-late-receipt.test.js
// Punca: selepas bayar tunai, POS ambil resit dari pelayan TANPA had masa. Internet perlahan -> resit + arahan laci
// dicetak bila jawapan akhirnya sampai (beberapa minit kemudian). Sekarang: tunggu paling lama 10s; lepas itu laci dibuka
// segera (perlu beri baki) tanpa resit, dan jawapan yang lewat diabaikan (tiada cetakan, tiada laci).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const DRAWER = [0x1B, 0x70, 0x00, 0x19, 0xFA, 0x1B, 0x70, 0x01, 0x19, 0xFA];
const count = (hay, needle) => { let n = 0; for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((b, k) => hay[i + k] === b)) n++; return n; };
const text = arr => String.fromCharCode(...arr.filter(b => b >= 0x20 && b < 0x7F || b === 0x0A));

async function open(browser, { receiptDelay = 0, orderDelay = 0, lang = 'en', viewport = { width: 1024, height: 700 } } = {}) {
  const calls = { pay: 0, payOffline: 0, orderPosts: 0 };
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  await ctx.addInitScript(([ref, s, lng]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
    window.__bt = [];
    const ch = { properties: { writeWithoutResponse: true, write: false }, async writeValueWithoutResponse(p) { window.__bt.push(...p); } };
    const dev = { name: 'Fake Printer', gatt: { connected: true, async connect() { return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } }; } }, addEventListener() {} };
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => dev } });
  }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/pos_pay_order')) { calls.pay++; return json({ total: 5, subtotal: 5, discount: 0, change: 5, order_no: 7 }); }
    if (p.endsWith('/rpc/pos_pay_order_offline')) { calls.payOffline++; return json({ total: 5, subtotal: 5, discount: 0, change: 5, order_no: 8, already_paid: false }); }
    if (req.method() === 'POST' && p.endsWith('/rest/v1/pos_orders')) {
      calls.orderPosts++;
      if (orderDelay && calls.orderPosts === 1) await new Promise(r => setTimeout(r, orderDelay));   // wifi tersangkut: simpan bil tergantung
      return json([], 201);
    }
    if (req.method() === 'GET' && p.endsWith('/rest/v1/pos_orders') && u.searchParams.get('select') === '*' && u.searchParams.get('id')) {
      if (receiptDelay) await new Promise(r => setTimeout(r, receiptDelay));   // internet perlahan: jawapan sampai lewat
      return json({ id: 'ord', outlet_id: 'o1', order_no: 7, total: 5, subtotal: 5, payment_method: 'Cash', cash_received: 10, change_amount: 5, status: 'dibayar', created_at: new Date().toISOString(), paid_at: new Date().toISOString() });
    }
    if (req.method() === 'GET' && p.endsWith('/rest/v1/pos_order_items')) return json(u.searchParams.get('order_id') && !u.searchParams.get('order_id').startsWith('in.') ? [{ id: 'i1', name: 'Nasi Lemak', unit_price: 5, qty: 1, line_total: 5 }] : []);
    if (req.method() !== 'GET') return json([], 201);
    const rows = {
      '/rest/v1/staff_profiles': { role: 'admin', outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }], '/rest/v1/pos_settings': { outlet_id: 'o1' },
      '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
      '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
      '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
      '/rest/v1/pos_shifts': { id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }
    };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/pos/');
  await page.waitForSelector('#app:not([hidden]) .mi', { timeout: 10000 });
  await page.click('#printerBtn');
  await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'));
  await page.evaluate(() => { window.__bt.length = 0; });
  return { ctx, page, errors, calls };
}
async function payCash(page) {
  await page.click('.mi');
  if (await page.isVisible('#cartBar')) await page.click('#cartBar');   // phone: troli dibuka dari bar bawah
  await page.click('#payBtn');
  await page.waitForSelector('#payDialog[open]');
  await page.fill('#cashIn', '10');
  await page.click('#payConfirm');
}
const bt = page => page.evaluate(() => window.__bt.slice());
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A: tunai biasa -> resit + laci SEKALI, dialog siap, log "Receipt #7 · Cash"', async () => {
    const { ctx, page, errors } = await open(browser);
    await payCash(page);
    await page.waitForSelector('#doneDialog[open]');
    await page.waitForFunction(() => /Receipt printed/.test(document.getElementById('donePrint').textContent), null, { timeout: 8000 });
    const got = await bt(page);
    assert.equal(count(got, DRAWER), 1); assert.match(text(got), /Nasi Lemak/);
    const log = await page.evaluate(() => JSON.parse(localStorage.getItem('bp.pos.printlog')));
    assert.match(log[0].label, /^Receipt #7 · Cash RM 5\.00$/); assert.equal(log[0].ok, true); assert.equal(log[0].drawer, true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('B: resit tergantung 16s -> dialog siap SERTA-MERTA, laci dibuka tanpa resit selepas ~10s, jawapan lewat TIDAK dicetak', async () => {
    const { ctx, page, errors } = await open(browser, { receiptDelay: 16000 });
    const t0 = Date.now();
    await payCash(page);
    await page.waitForSelector('#doneDialog[open]', { timeout: 3000 });     // tak tunggu resit
    assert.equal(await page.textContent('#doneTotal'), 'RM 5.00');
    assert.equal(count(await bt(page), DRAWER), 0, 'laci terbuka sebelum masanya');
    await page.waitForFunction(() => window.__bt.length > 0, null, { timeout: 14000 });
    const waited = Date.now() - t0;
    assert.ok(waited >= 9000 && waited < 14000, 'laci dibuka selepas ' + waited + 'ms');
    let got = await bt(page);
    assert.equal(count(got, DRAWER), 1); assert.doesNotMatch(text(got), /Nasi Lemak/, 'resit tak patut dicetak');
    assert.match(await page.textContent('#donePrint'), /Receipt could not be loaded/);
    await page.click('#doneNext');
    await page.waitForTimeout(9000);                                       // jawapan lewat sampai (~16s)
    got = await bt(page);
    assert.equal(count(got, DRAWER), 1, 'laci dibuka LAGI oleh jawapan lewat');
    assert.doesNotMatch(text(got), /Nasi Lemak/, 'resit lewat dicetak sendiri');
    // Cetak semula manual masih boleh
    await page.evaluate(() => { window.__bt.length = 0; });
    await page.evaluate(() => document.getElementById('doneDialog').showModal());
    await page.click('#reprint');
    await page.waitForFunction(() => window.__bt.length > 0, null, { timeout: 25000 });
    await page.waitForTimeout(500);
    got = await bt(page);
    assert.match(text(got), /Nasi Lemak/); assert.equal(count(got, DRAWER), 0, 'cetak semula tak buka laci');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('C: log cetakan di menu ☰ (BM, phone 375px): masa, label, "laci dibuka"', async () => {
    const { ctx, page, errors } = await open(browser, { lang: 'ms', viewport: { width: 375, height: 740 } });
    await payCash(page);
    await page.waitForFunction(() => /dicetak/i.test(document.getElementById('donePrint').textContent), null, { timeout: 8000 });
    await page.click('#doneNext');
    await page.evaluate(() => {   // satu entri lewat yang dibatalkan, untuk paparan
      const l = JSON.parse(localStorage.getItem('bp.pos.printlog')); const n = Date.now();
      l.push({ at: n - 600000, since: n - 660000, label: 'Resit #3 · Cash RM 7.00', drawer: false, ok: false, err: 'STALE', end: n - 600000 });
      localStorage.setItem('bp.pos.printlog', JSON.stringify(l));
    });
    await page.click('#moreBtn');
    assert.equal((await page.textContent('#printLogBtn')).trim(), 'Log cetakan');
    await page.click('#printLogBtn');
    await page.waitForSelector('#printLogDialog[open]');
    const body = await page.textContent('#printLogList');
    assert.match(body, /Resit #7 · Cash RM 5\.00/); assert.match(body, /Dicetak · laci dibuka/);
    assert.match(body, /Dibatalkan \(terlalu lewat\) · 60s selepas ditekan/);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 375, 'melimpah ke tepi: ' + sw);
    await page.screenshot({ path: process.env.SHOT || '/tmp/printlog.png' });
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('D: bayar tersangkut 25s -> lepas ~15s jual offline: resit + laci SEKALI terus; jawapan lewat tak bayar/cetak lagi', async () => {
    const { ctx, page, errors, calls } = await open(browser, { orderDelay: 25000 });
    const t0 = Date.now();
    await payCash(page);
    await page.waitForFunction(() => window.__bt.length > 0, null, { timeout: 20000 });
    const waited = Date.now() - t0;
    assert.ok(waited >= 14000 && waited < 19000, 'jual offline selepas ' + waited + 'ms');
    await page.waitForTimeout(1500);
    let got = await bt(page);
    assert.equal(count(got, DRAWER), 1); assert.match(text(got), /Nasi Lemak/);
    await page.waitForTimeout(14000);                                      // permintaan lama selesai (~25s), outbox hantar
    got = await bt(page);
    assert.equal(count(got, DRAWER), 1, 'laci dibuka lagi'); assert.equal(text(got).split('Nasi Lemak').length - 1, 1, 'resit dicetak dua kali');
    assert.equal(calls.pay, 0, 'pos_pay_order dipanggil walaupun dah jual offline');
    const log = await page.evaluate(() => JSON.parse(localStorage.getItem('bp.pos.printlog')));
    assert.equal(log.length, 1); assert.equal(log[0].ok, true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await browser.close();
})();
