// Ujian UI pecah bil POS (Fasa 43): butang Split bill, pilih item, hujah pos_split_order, bil baru dibuka di troli,
// cuba semula guna ID bil baru yang SAMA, dan butang disembunyi bila Fasa 43 belum dijalankan.
// Cara jalan sama seperti tests/pos-today-time.test.js (http.server 8765, SB_JS, NODE_PATH).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const TABLES = {
  '/rest/v1/staff_profiles': [{ role: 'staff', outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
  '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
  '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }, { id: 'm2', name: 'Teh', selling_price: 2.5, category: 'Makan', available: true, sort_order: 2 }],
  '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
  '/rest/v1/pos_shifts': [{ id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }]
};

async function run({ splitTable = true, lang = 'en', width = 1024 } = {}) {
  const browser = await chromium.launch(); const errors = []; const splits = []; const posted = [];
  let failNext = false, newId = null;
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 760 } });
  await ctx.addInitScript(([ref, s, l]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', l); }, [REF, SESSION, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/pos_split_order')) {
      const a = JSON.parse(req.postData() || '{}'); splits.push(a); newId = a.p_new_order;
      if (failNext) { failNext = false; return json({ message: 'Ralat ujian', code: 'P0001' }, 400); }
      return json({ order_id: a.p_new_order, order_no: 7, already: false });
    }
    if (p === '/rest/v1/pos_order_splits') return splitTable ? json([]) : json({ message: 'relation does not exist', code: '42P01' }, 404);
    if (req.method() !== 'GET') { posted.push({ p, m: req.method(), body: req.postData() }); return json(one ? {} : []); }
    if (p === '/rest/v1/pos_orders' && newId && url.search.includes(newId)) {
      const o = { id: newId, order_no: 7, order_type: 'makan_sini', table_no: null, label: 'Ali', status: 'terbuka', created_at: new Date().toISOString() };
      return json(one ? o : [o]);
    }
    if (p === '/rest/v1/pos_order_items' && newId && url.search.includes(newId)) {
      return json([{ id: 'n1', order_id: newId, menu_item_id: 'm1', name: 'Nasi Lemak', unit_price: 5, qty: 1, line_total: 5, note: null, removed_at: null, created_at: new Date().toISOString(), modifiers: [] }]);
    }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  return { browser, page, errors, splits, posted, fail: () => { failNext = true; } };
}

(async () => {
  // 1. Aliran penuh (EN, tablet)
  {
    const { browser, page, errors, splits, posted, fail } = await run();
    await page.click('#menuGrid .mi >> nth=0');
    assert.equal(await page.isHidden('#splitBill'), true, 'satu item: tiada butang pecah');
    await page.click('#menuGrid .mi >> nth=0'); await page.click('#menuGrid .mi >> nth=1');   // Nasi x2, Teh x1
    assert.equal(await page.isVisible('#splitBill'), true, '3 item: butang pecah nampak');
    await page.click('#splitBill'); await page.waitForSelector('#splitDialog[open]');
    assert.ok(posted.some(x => x.p === '/rest/v1/pos_orders'), 'bil disimpan dulu sebelum pecah');
    assert.ok(posted.some(x => x.p === '/rest/v1/pos_order_items'), 'item disimpan dulu sebelum pecah');
    assert.equal(await page.locator('#spItems .rf-row').count(), 2);
    assert.equal(await page.isDisabled('#spConfirm'), true, 'belum pilih: tak boleh sahkan');
    // pilih semua -> amaran, tak boleh sahkan
    for (const k of [0, 0, 1]) await page.click(`#spItems [data-k="${k}"] [data-act="plus"]`);
    await page.click('#spItems [data-k="0"] [data-act="plus"]');   // melebihi 2: kekal 2
    assert.equal((await page.textContent('#spItems [data-k="0"] .qty')).trim(), '2');
    assert.equal(await page.isVisible('#spWarn'), true, 'semua item dipilih: amaran');
    assert.equal(await page.isDisabled('#spConfirm'), true);
    await page.click('#spItems [data-k="0"] [data-act="minus"]'); await page.click('#spItems [data-k="1"] [data-act="minus"]');   // Nasi 1
    assert.equal(await page.isHidden('#spWarn'), true);
    assert.equal((await page.textContent('#spNew')).trim(), 'RM 5.00');
    assert.equal((await page.textContent('#spLeft')).trim(), 'RM 7.50');
    await page.fill('#spLabel', 'Ali');
    // cubaan pertama gagal -> dialog kekal; cubaan kedua guna ID bil baru yang sama
    fail(); await page.click('#spConfirm'); await page.waitForTimeout(400);
    assert.equal(await page.isVisible('#splitDialog'), true, 'gagal: dialog kekal terbuka');
    await page.click('#spConfirm'); await page.waitForSelector('#splitDialog', { state: 'hidden' });
    assert.equal(splits.length, 2);
    assert.equal(splits[0].p_new_order, splits[1].p_new_order, 'cuba semula guna ID bil baru yang sama');
    assert.notEqual(splits[1].p_new_order, splits[1].p_order);
    assert.equal(splits[1].p_items.length, 1); assert.equal(splits[1].p_items[0].qty, 1); assert.equal(splits[1].p_label, 'Ali');
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#cartInfo'), /#7/, 'bil baru #7 dibuka di troli');
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 5.00');
    assert.deepEqual(errors, []);
    await browser.close();
  }
  // 2. Fasa 43 belum dijalankan: butang disembunyi
  {
    const { browser, page, errors } = await run({ splitTable: false });
    await page.click('#menuGrid .mi >> nth=0'); await page.click('#menuGrid .mi >> nth=1');
    assert.equal(await page.isHidden('#splitBill'), true, 'tiada Fasa 43: butang tersembunyi');
    assert.deepEqual(errors, []);
    await browser.close();
  }
  // 3. BM, phone 375px: teks diterjemah + tangkap layar
  {
    const { browser, page, errors } = await run({ lang: 'ms', width: 375 });
    await page.click('#menuGrid .mi >> nth=0'); await page.click('#menuGrid .mi >> nth=1');
    await page.click('#cartBar');
    assert.equal((await page.textContent('#splitBill')).trim(), 'Pecah bil');
    await page.click('#splitBill'); await page.waitForSelector('#splitDialog[open]');
    await page.click('#spItems [data-k="1"] [data-act="plus"]');
    assert.match(await page.textContent('#splitDialog'), /Pindah ke bil baru/);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    await browser.close();
  }
  console.log('OK: pecah bil (simpan dulu, pilih item, amaran semua item, cuba semula ID sama, bil baru dibuka), tersembunyi tanpa Fasa 43, BM 375px');
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
