// Ujian butang diskaun tetap (Fasa 35): (1) skrin bayar POS: butang isi diskaun + sebab, tekan semula = buang, ubah tangan = tak lagi aktif,
// tiada butang bila senarai kosong / lajur belum wujud; (2) OutletCFO → POS (kaunter): tambah/ubah/buang butang, semakan, simpan (hujah upsert).
// Cara jalan: dari root repo `python3 -m http.server 8765 &`, kemudian
//   SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/pos-discount-presets.test.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const PRESETS = [{ name: 'Student', type: 'rm', value: 2 }, { name: 'Staff', type: 'peratus', value: 10 }, { name: '', type: 'rm', value: 1 }, { name: 'Rosak', type: 'usd', value: 1 }];

async function open(browser, { settings, columnMissing = false, viewport = { width: 1024, height: 700 } }) {
  const calls = { pays: [], upserts: [], errors: [] };
  const TABLES = {
    '/rest/v1/staff_profiles': [{ role: 'admin', outlet_id: 'o1', business_id: 'b1', user_id: 'u1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz', plan: 'business' }],
    '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', business_id: 'b1' }],
    '/rest/v1/pos_settings': [settings], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
    '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }, { id: 'm2', name: 'Teh', selling_price: 2.5, category: 'Makan', available: true, sort_order: 2 }],
    '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
    '/rest/v1/pos_shifts': [{ id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }]
  };
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  await ctx.addInitScript(([ref, s]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', 'en'); }, [REF, SESSION]);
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
    if (p.endsWith('/rpc/pos_pay_order')) { calls.pays.push(JSON.parse(req.postData() || '{}')); return json({ total: 5.5, subtotal: 7.5, discount: 2, change: 4.5, order_no: null, already_paid: false }); }
    if (p.endsWith('/pos_settings')) {
      // Lajur belum wujud (sebelum Fasa 35): pertanyaan yang menyebut discount_presets ditolak seperti PostgREST; tulis yang membawa lajur itu pun ditolak.
      if (columnMissing && (url.searchParams.get('select') === 'discount_presets' || (req.postData() || '').includes('discount_presets')))
        return json({ code: '42703', message: 'column pos_settings.discount_presets does not exist' }, 400);
      if (req.method() === 'POST' || req.method() === 'PATCH') { calls.upserts.push(JSON.parse(req.postData() || '{}')); return route.fulfill({ status: 201, headers: cors, body: '' }); }
      if (url.searchParams.get('select') === 'discount_presets') return json([{ discount_presets: settings.discount_presets ?? [] }]);
    }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => calls.errors.push(e.message));
  return { page, ctx, calls };
}

(async () => {
  const browser = await chromium.launch();
  const pay = async (page) => { await page.click('#menuGrid .mi >> nth=0'); await page.click('#menuGrid .mi >> nth=1'); await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]'); };

  // ===== 1. POS: butang dalam skrin bayar =====
  {
    const { page, ctx, calls } = await open(browser, { settings: { outlet_id: 'o1', discount_presets: PRESETS } });
    const total = async () => (await page.textContent('#payTotal')).trim();
    await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi'); await pay(page);
    assert.equal(await total(), 'RM 7.50');
    const chips = await page.$$eval('#discPresets button', bs => bs.map(b => b.textContent.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(chips, ['Student · −RM 2.00', 'Staff · −10%'], 'hanya butang sah dipapar (nama kosong dan jenis rosak dibuang)');
    assert.equal(await page.isVisible('#discForm'), false, 'borang tertutup sebelum tekan');
    await page.click('[data-preset="0"]');
    assert.equal(await total(), 'RM 5.50', '7.50 - RM2');
    assert.equal(await page.inputValue('#discReason'), 'Student', 'nama butang jadi sebab');
    assert.equal(await page.inputValue('#discValue'), '2');
    assert.equal(await page.isDisabled('#payConfirm') , true, 'tunai: perlu isi duit diterima dulu');
    assert.match(await page.getAttribute('[data-preset="0"]', 'class'), /\bon\b/);
    await page.click('[data-preset="0"]');   // tekan semula = buang
    assert.equal(await total(), 'RM 7.50'); assert.equal(await page.inputValue('#discReason'), ''); assert.equal(await page.isVisible('#discForm'), false);
    await page.click('[data-preset="1"]');
    assert.equal(await total(), 'RM 6.75', '10% daripada 7.50');
    assert.equal(await page.inputValue('#discReason'), 'Staff');
    await page.click('[data-preset="0"]');   // tukar ke butang lain terus (tanpa buang dulu)
    assert.equal(await total(), 'RM 5.50');
    assert.doesNotMatch(await page.getAttribute('[data-preset="1"]', 'class') || '', /\bon\b/);
    await page.fill('#discValue', '1');      // ubah tangan: bukan lagi butang itu
    assert.equal(await total(), 'RM 6.50');
    assert.doesNotMatch(await page.getAttribute('[data-preset="0"]', 'class') || '', /\bon\b/, 'ubah tangan = butang tak aktif');
    assert.equal(await page.inputValue('#discReason'), 'Student', 'sebab kekal, boleh disunting');
    await page.click('[data-preset="0"]');   // pilih semula butang: nilai dikembalikan
    assert.equal(await total(), 'RM 5.50');
    await page.click('[data-method="QR"]');
    assert.equal(await page.isDisabled('#payConfirm'), false);
    await page.click('#payConfirm'); await page.waitForTimeout(600);
    assert.equal(calls.pays.length, 1);
    assert.equal(calls.pays[0].p_discount_type, 'rm'); assert.equal(calls.pays[0].p_discount_value, 2); assert.equal(calls.pays[0].p_discount_reason, 'Student');
    assert.deepEqual(calls.errors, []);
    await ctx.close();
  }
  // Buang diskaun (butang "Remove discount") selepas pilih butang, dan butang % dengan jenis tukar
  {
    const { page, ctx, calls } = await open(browser, { settings: { outlet_id: 'o1', discount_presets: PRESETS } });
    await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi'); await pay(page);
    await page.click('[data-preset="1"]'); await page.click('#discRemove');
    assert.equal((await page.textContent('#payTotal')).trim(), 'RM 7.50');
    assert.doesNotMatch(await page.getAttribute('[data-preset="1"]', 'class') || '', /\bon\b/);
    await page.click('[data-preset="0"]'); await page.click('[data-dtype="peratus"]');
    assert.equal(await page.inputValue('#discValue'), '', 'tukar jenis mengosongkan nilai (kelakuan lama kekal)');
    assert.doesNotMatch(await page.getAttribute('[data-preset="0"]', 'class') || '', /\bon\b/);
    // diskaun RM lebih besar daripada bil: mesej ralat sedia ada, tak boleh bayar
    await page.click('[data-preset="0"]'); await page.click('[data-preset="0"]'); await page.click('[data-preset="0"]');
    assert.deepEqual(calls.errors, []); await ctx.close();
  }
  // Butang RM lebih besar daripada bil
  {
    const { page, ctx, calls } = await open(browser, { settings: { outlet_id: 'o1', discount_presets: [{ name: 'Besar', type: 'rm', value: 50 }] } });
    await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi'); await pay(page);
    await page.click('[data-preset="0"]');
    assert.match((await page.textContent('#discSum')).replace(/\s+/g, ' '), /less than the bill/);
    await page.click('[data-method="QR"]');
    assert.equal(await page.isDisabled('#payConfirm'), true, 'butang melebihi bil tak boleh dibayar');
    assert.deepEqual(calls.errors, []); await ctx.close();
  }
  // Tiada butang: senarai kosong, tiada lajur, dan lajur ada tetapi bukan senarai
  for (const settings of [{ outlet_id: 'o1', discount_presets: [] }, { outlet_id: 'o1' }, { outlet_id: 'o1', discount_presets: 'rosak' }]) {
    const { page, ctx, calls } = await open(browser, { settings });
    await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi'); await pay(page);
    assert.equal(await page.isVisible('#discPresets'), false, 'tiada butang dipapar');
    assert.equal(await page.isVisible('#discToggle'), true, '+ Discount biasa masih ada');
    assert.deepEqual(calls.errors, []); await ctx.close();
  }

  // ===== 2. OutletCFO → POS (kaunter): editor butang =====
  {
    const { page, ctx, calls } = await open(browser, { settings: { outlet_id: 'o1', order_numbers: false, discount_presets: [{ name: 'Student', type: 'rm', value: 2 }] }, viewport: { width: 375, height: 800 } });
    await page.goto(BASE + '/app/#/pos'); await page.waitForSelector('#psSave');
    assert.equal(await page.inputValue('.dp-name'), 'Student'); assert.equal(await page.inputValue('.dp-val'), '2');
    await page.click('#psPresetAdd');
    await page.fill('.dp-row:nth-child(2) .dp-name', 'Staff'); await page.selectOption('.dp-row:nth-child(2) .dp-type', 'peratus'); await page.fill('.dp-row:nth-child(2) .dp-val', '10');
    await page.click('#psPresetAdd');   // baris kosong: dibuang bila simpan
    await page.click('#psSave'); await page.waitForTimeout(500);
    assert.equal(calls.upserts.length, 1);
    assert.deepEqual(calls.upserts[0].discount_presets, [{ name: 'Student', type: 'rm', value: 2 }, { name: 'Staff', type: 'peratus', value: 10 }]);
    assert.equal(await page.$$eval('.dp-row', r => r.length), 2, 'baris kosong dibuang selepas simpan');
    // separuh siap = ditolak, tiada tulis
    await page.click('#psPresetAdd'); await page.fill('.dp-row:nth-child(3) .dp-name', 'Tanpa nilai');
    await page.click('#psSave'); await page.waitForTimeout(300);
    assert.equal(calls.upserts.length, 1, 'tak disimpan');
    assert.match(await page.textContent('.toast'), /needs a name and an amount/);
    await page.selectOption('.dp-row:nth-child(3) .dp-type', 'peratus'); await page.fill('.dp-row:nth-child(3) .dp-val', '101'); await page.click('#psSave'); await page.waitForTimeout(300);
    assert.equal(calls.upserts.length, 1, '101% ditolak');
    await page.click('.dp-row:nth-child(3) .dp-del'); await page.click('.dp-row:nth-child(1) .dp-del');
    assert.equal(await page.$$eval('.dp-row', r => r.length), 1);
    await page.click('#psSave'); await page.waitForTimeout(500);
    assert.deepEqual(calls.upserts[1].discount_presets, [{ name: 'Staff', type: 'peratus', value: 10 }]);
    // had 10
    for (let i = 0; i < 9; i++) await page.click('#psPresetAdd');
    assert.equal(await page.$$eval('.dp-row', r => r.length), 10); assert.equal(await page.isVisible('#psPresetAdd'), false, 'butang tambah hilang pada 10');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'tiada skrol melintang di 375px');
    assert.deepEqual(calls.errors, []); await ctx.close();
  }
  // Lajur belum wujud: editor disembunyi dan simpan tetapan tak bawa lajur itu
  {
    const { page, ctx, calls } = await open(browser, { settings: { outlet_id: 'o1' }, columnMissing: true });
    await page.goto(BASE + '/app/#/pos'); await page.waitForSelector('#psSave');
    assert.equal(await page.$('#psPresets'), null, 'editor disembunyi sebelum migration');
    await page.click('#psSave'); await page.waitForTimeout(400);
    assert.equal(calls.upserts.length, 1); assert.equal('discount_presets' in calls.upserts[0], false);
    assert.deepEqual(calls.errors, []); await ctx.close();
  }
  console.log('OK: butang diskaun tetap (POS skrin bayar + editor OutletCFO), tahan DB lama');
  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
