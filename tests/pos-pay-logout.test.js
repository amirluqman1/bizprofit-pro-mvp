// Ujian regresi POS (Playwright + Supabase palsu, tiada akaun sebenar). Tiada npm dalam repo; jalankan dari luar:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-pay-logout.test.js
// Meliputi: bayar berjaya tapi resit gagal (jangan papar "Payment not completed"), padam snapshot POS bila log keluar,
// butang Back di phone (tutup troli / tab, bukan keluar POS) dan troli menutup chip di bar atas.
// Ujian regresi: #2 (bayar berjaya tapi resit gagal), #7 (logout padam snapshot POS). Supabase palsu.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS;   // laluan supabase.js (UMD) versi sama dengan app, cth. dari `npm pack @supabase/supabase-js@2.81.1`
const BASE = process.env.BASE || 'http://localhost:8765';
const REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };

async function newPage(browser, mode) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: mode.viewport || { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', 'en'); }, [REF, SESSION]);
  const page = await ctx.newPage();
  const log = { pay: 0, errors: [] };
  page.on('pageerror', e => log.errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_pay_order')) { log.pay++; return mode.payFail ? json({ message: 'Shift not open' }, 400) : json({ total: 5, subtotal: 5, discount: 0, change: 5, order_no: 7 }); }
    const rows = {
      '/rest/v1/staff_profiles': { role: 'admin', outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }], '/rest/v1/pos_settings': { outlet_id: 'o1' },
      '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
      '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
      '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
      '/rest/v1/pos_shifts': { id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }
    };
    if (req.method() === 'GET' && p.endsWith('/rest/v1/pos_orders') && u.searchParams.get('select') === '*' && u.searchParams.get('id')) {
      if (mode.receiptFail) return json({ message: 'network' }, 500);
      return json({ id: 'ord', outlet_id: 'o1', order_no: 7, total: 5, subtotal: 5, payment_method: 'Cash', status: 'dibayar', created_at: new Date().toISOString(), paid_at: new Date().toISOString() });
    }
    if (req.method() === 'GET' && p.endsWith('/rest/v1/pos_order_items')) return json(u.searchParams.get('order_id') && !u.searchParams.get('order_id').startsWith('in.') ? [{ id: 'i1', name: 'Nasi Lemak', unit_price: 5, qty: 1, line_total: 5 }] : []);
    if (req.method() !== 'GET') return json([], 201);
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  return { ctx, page, log };
}
async function payFlow(page) {
  await page.goto(BASE + '/pos/');
  await page.waitForSelector('#app:not([hidden]) .mi', { timeout: 10000 });
  await page.click('.mi');
  await page.waitForFunction(() => document.getElementById('payBtn') && !document.getElementById('payBtn').disabled, null, { timeout: 5000 }).catch(() => {});
  if (!(await page.isVisible('#payBtn'))) await page.click('#cartBar');
  await page.click('#payBtn');
  await page.waitForSelector('#payDialog[open]');
  await page.fill('#cashIn', '10');
  await page.click('#payConfirm');
}
const toastText = page => page.evaluate(() => document.getElementById('toast')?.textContent || '');

(async () => {
  const browser = await chromium.launch();
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(['OK', name]); } catch (e) { results.push(['GAGAL', name + ' :: ' + e.message.split('\n')[0]]); } };

  await check('A: bayar biasa, resit OK -> dialog siap, tiada toast gagal', async () => {
    const { ctx, page, log } = await newPage(browser, {});
    await payFlow(page); await page.waitForSelector('#doneDialog[open]');
    assert.ok(!(await toastText(page)).includes('Payment not completed'));
    assert.equal(log.pay, 1); assert.deepEqual(log.errors, []); await ctx.close();
  });
  await check('B: bayar berjaya, ambil resit gagal -> TIDAK "Payment not completed", troli kosong, bayar 1 kali', async () => {
    const { ctx, page, log } = await newPage(browser, { receiptFail: true });
    await payFlow(page); await page.waitForSelector('#doneDialog[open]', { timeout: 5000 });
    assert.ok(!(await toastText(page)).includes('Payment not completed'), 'toast salah: ' + await toastText(page));
    assert.match(await page.textContent('#donePrint'), /Receipt could not be loaded/);
    assert.equal(await page.textContent('#doneTotal'), 'RM 5.00');
    assert.equal(log.pay, 1);
    await page.click('#doneNext');
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 0.00', 'troli patut kosong');
    assert.deepEqual(log.errors, []); await ctx.close();
  });
  await check('C: RPC bayar gagal -> toast "Payment not completed", troli kekal, dialog bayar kekal', async () => {
    const { ctx, page, log } = await newPage(browser, { payFail: true });
    await payFlow(page); await page.waitForFunction(() => /Payment not completed/.test(document.getElementById('toast')?.textContent || ''), null, { timeout: 5000 });
    assert.ok(await page.isVisible('#payDialog[open]')); assert.notEqual((await page.textContent('#cartTotal')).trim(), 'RM 0.00');
    assert.equal(await page.locator('#doneDialog[open]').count(), 0); assert.deepEqual(log.errors, []); await ctx.close();
  });
  await check('D: logout dari BizProfit (bp:logout) padam bp.pos.snap.*', async () => {
    const { ctx, page, log } = await newPage(browser, {});
    await page.goto(BASE + '/app/'); await page.waitForTimeout(1500);
    await page.evaluate(() => { localStorage.setItem('bp.pos.snap.account', '{"x":1}'); localStorage.setItem('bp.pos.snap.data.o1', '{"y":2}'); localStorage.setItem('bp.keep', '1'); window.dispatchEvent(new Event('bp:logout')); });
    await page.waitForTimeout(500);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    assert.ok(!keys.some(k => k.startsWith('bp.pos.snap.')), 'snapshot masih ada: ' + keys); assert.ok(keys.includes('bp.keep')); await ctx.close();
  });
  await check('E: logout dari POS masih padam snapshot (tak rosak oleh refactor)', async () => {
    const { ctx, page } = await newPage(browser, {});
    await page.goto(BASE + '/pos/'); await page.waitForSelector('#app:not([hidden]) .mi');
    await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('bp.pos.snap.')), null, { timeout: 5000 }).catch(async () => { throw new Error('snapshot tak wujud selepas boot; kunci=' + (await page.evaluate(() => Object.keys(localStorage)))); });
    page.on('dialog', d => d.accept());
    await page.click('#moreBtn'); await page.click('#logout'); await page.waitForLoadState('load'); await page.waitForTimeout(800);
    assert.ok(!(await page.evaluate(() => Object.keys(localStorage))).some(k => k.startsWith('bp.pos.snap.'))); await ctx.close();
  });

  const PHONE = { viewport: { width: 375, height: 700 } };
  const openPhonePos = async mode => {
    const r = await newPage(browser, mode);
    await r.page.goto(BASE + '/pos/uji-printer.html');       // entri sejarah sebelum POS: Back yang tersasar akan keluar ke sini
    await r.page.goto(BASE + '/pos/'); await r.page.waitForSelector('#app:not([hidden]) .mi');
    return r;
  };
  const inPos = page => page.url().includes('/pos/') && !page.url().includes('uji-printer');
  await check('F: phone, troli terbuka, Back -> troli tutup, KEKAL dalam POS', async () => {
    const { ctx, page } = await openPhonePos(PHONE);
    await page.click('.mi'); await page.click('#cartBar');
    assert.ok(await page.evaluate(() => document.getElementById('viewOrder').classList.contains('cart-open')));
    await page.goBack(); await page.waitForTimeout(300);
    assert.ok(inPos(page), 'terkeluar dari POS: ' + page.url());
    assert.ok(!(await page.evaluate(() => document.getElementById('viewOrder').classList.contains('cart-open'))), 'troli masih terbuka');
    await ctx.close();
  });
  await check('G: tutup troli dengan butang, buka semula, Back masih betul (entri sejarah tak bergandaan)', async () => {
    const { ctx, page } = await openPhonePos(PHONE);
    await page.click('.mi'); await page.click('#cartBar'); await page.click('#cartClose'); await page.waitForTimeout(300);
    assert.ok(inPos(page), 'butang tutup mengeluarkan POS');
    await page.click('#cartBar'); await page.goBack(); await page.waitForTimeout(300);
    assert.ok(inPos(page), 'Back kali kedua keluar POS: ' + page.url());
    assert.ok(!(await page.evaluate(() => document.getElementById('viewOrder').classList.contains('cart-open'))));
    await ctx.close();
  });
  await check('H: phone, tab Today dibuka, Back -> balik ke Order, kekal dalam POS', async () => {
    const { ctx, page } = await openPhonePos(PHONE);
    await page.click('[data-view="today"]'); await page.waitForTimeout(300);
    assert.ok(!(await page.evaluate(() => document.getElementById('viewToday').hidden)));
    await page.goBack(); await page.waitForTimeout(300);
    assert.ok(inPos(page), 'terkeluar dari POS: ' + page.url());
    assert.ok(!(await page.evaluate(() => document.getElementById('viewOrder').hidden)), 'patut balik ke Order');
    await ctx.close();
  });
  await check('I: phone, troli terbuka -> tab/chip di bar atas TIDAK boleh ditekan (troli di hadapan)', async () => {
    const { ctx, page } = await openPhonePos(PHONE);
    await page.click('.mi'); await page.click('#cartBar'); await page.waitForTimeout(400);
    const covered = await page.evaluate(() => ['[data-view="today"]', '#editMenuBtn', '#shiftBtn', '#printerBtn'].map(sel => {
      const el = document.querySelector(sel); if (!el || el.hidden) return sel + ': tersembunyi';
      const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && el.contains(hit) ? sel + ': BOLEH DITEKAN' : sel + ': tertutup';
    }));
    assert.ok(!covered.some(c => c.includes('BOLEH')), covered.join(' | '));
    await ctx.close();
  });
  await browser.close();
  results.forEach(r => console.log(r.join('  ')));
  process.exit(results.some(r => r[0] === 'GAGAL') ? 1 : 0);
})();
