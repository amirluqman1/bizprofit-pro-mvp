// Ujian: tab Today POS, butang View / tekan baris = papar resit atas skrin tanpa cetak (permintaan pelanggan 7 Dis).
// Jalankan: python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/pos-receipt-view.test.js
// Meliputi: (A) View buka dialog resit, kandungan = receiptBytes() dinyahkod (32 aksara, nama syarikat, item, modifier, diskaun, JUMLAH, Ref);
// (B) tiada cetakan/laci semasa View; (C) tekan baris order juga buka; order batal tiada View; (D) gagal ambil = mesej, butang Print dimatikan;
// (E) Print dalam dialog cuba cetak (printer tak bersambung = toast); (F) BM; (G) 375px tiada skrol mendatar halaman.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const at = hm => new Date(`${TODAY}T${hm}:00+08:00`).toISOString();
const ORDERS = [
  { id: 'abcdef12-0000-0000-0000-000000000001', order_no: 12, outlet_id: 'o1', status: 'dibayar', subtotal: 14, total: 12.6, discount_amount: 1.4, discount_type: 'peratus', discount_value: 10,
    payment_method: 'Cash', cash_received: 20, change_amount: 7.4, paid_at: at('00:05'), created_at: at('00:01'), order_type: 'makan_sini', table_no: '5', label: 'MEJA LIMA' },
  { id: 'abcdef12-0000-0000-0000-000000000002', order_no: 13, outlet_id: 'o1', status: 'batal', total: 5, discount_amount: 0, payment_method: 'Cash', voided_at: at('00:06'), paid_at: at('00:03'), created_at: at('00:02'), order_type: 'bungkus', label: 'BATAL' },
  { id: 'abcdef12-0000-0000-0000-000000000003', order_no: 14, outlet_id: 'o1', status: 'dibayar', total: 5, discount_amount: 0, payment_method: 'E-wallet', paid_at: at('00:04'), created_at: at('00:04'), order_type: 'bungkus', label: 'ROSAK' }
];
const ITEMS = [
  { id: 'i1', name: 'Nasi Lemak Ayam Goreng Berempah', unit_price: 6, qty: 2, line_total: 12, note: 'Kurang pedas', modifiers: [{ name: 'Telur', price: 1 }], parent_item_id: null },
  { id: 'i2', name: 'Teh Ais', unit_price: 2, qty: 1, line_total: 2, note: null, modifiers: [], parent_item_id: null }
];
async function open(browser, { lang = 'en', width = 1024 } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 760 } });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  const TABLES = {
    '/rest/v1/staff_profiles': [{ role: 'admin', outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }],
    '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', company_name: 'Kedai Ujian Sdn Bhd' }],
    '/rest/v1/pos_settings': [{ outlet_id: 'o1', receipt_footer: 'Jumpa lagi' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'E-wallet' }],
    '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
    '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
    '/rest/v1/pos_shifts': [{ id: 's1', opened_at: at('00:00'), opening_float: 100, opened_by: 'u1' }]
  };
  const calls = { items: 0 };
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rest/v1/pos_orders')) {
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      if (id) { const o = ORDERS.find(x => x.id === id); return o?.label === 'ROSAK' ? json({ message: 'boom' }, 500) : json(o); }
      return json(ORDERS);
    }
    if (p.endsWith('/rest/v1/pos_order_items')) { calls.items++; return json(ITEMS); }
    if (p.endsWith('/rest/v1/pos_refunds')) return json([]);
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  await page.click('[data-view="today"]'); await page.waitForSelector('#viewToday .row');
  return { page, errors, calls };
}
const paper = page => page.$$eval('#receiptPaper div', d => d.map(x => x.textContent));
(async () => {
  const browser = await chromium.launch();
  { // A, B, C, D, E
    const { page, errors, calls } = await open(browser);
    await page.evaluate(() => { window.__prints = 0; });
    assert.equal(await page.locator('.row', { hasText: 'BATAL' }).locator('button[data-view]').count(), 0, 'C: order batal tiada View');
    await page.locator('.row', { hasText: 'MEJA LIMA' }).locator('button[data-view]').click();
    await page.waitForFunction(() => document.querySelector('#receiptPaper div')?.textContent.includes('Kedai'));
    const lines = await paper(page);
    assert.ok(await page.locator('#receiptDialog').evaluate(d => d.open), 'A: dialog terbuka');
    assert.ok(lines.every(l => l.length <= 32), 'A: semua baris ≤ 32 aksara ' + JSON.stringify(lines));
    const txt = lines.join('\n');
    for (const s of ['Kedai Ujian Sdn Bhd', '#12', 'Table 5', '2x Nasi Lemak Ayam', '+ Telur', '* Kurang pedas', '1x Teh Ais', 'Subtotal', 'Discount 10%', '-RM1.40', 'TOTAL', 'RM12.60', 'Change', 'RM7.40', 'Jumpa lagi', 'Ref ABCDEF12'])
      assert.ok(txt.includes(s), `A: resit ada "${s}"\n${txt}`);
    assert.ok(await page.locator('#receiptPaper div.b.t', { hasText: 'TOTAL' }).count() === 1, 'A: JUMLAH tebal + tinggi seperti cetakan');
    assert.ok(await page.locator('#receiptPaper div.c', { hasText: 'Jumpa lagi' }).count() === 1, 'A: pengaki di tengah');
    assert.ok(!(await page.isDisabled('#receiptPrint')), 'A: Print aktif');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bp.pos.printlog') || '[]').length), 0, 'B: tiada log cetakan / laci');
    await page.click('#receiptDialog [data-close="receiptDialog"]');
    // C: tekan baris
    const before = calls.items;
    await page.locator('.row', { hasText: 'MEJA LIMA' }).locator('.main').click();
    await page.waitForFunction(() => document.querySelector('#receiptDialog').open && document.querySelector('#receiptPaper div')?.textContent.includes('Kedai'));
    assert.equal(calls.items, before + 1, 'C: resit diambil semula bila baris ditekan');
    // E: Print dalam dialog (printer tak bersambung = toast ralat, bukan senyap)
    await page.click('#receiptPrint');
    await page.waitForSelector('#toast:not([hidden])');
    assert.match(await page.textContent('#toast'), /Printer not connected|Print failed/, 'E: cuba cetak');
    await page.click('#receiptDialog [data-close="receiptDialog"]');
    // D: gagal ambil
    await page.locator('.row', { hasText: 'ROSAK' }).locator('button[data-view]').click();
    await page.waitForSelector('#receiptMsg:not([hidden])');
    assert.match(await page.textContent('#receiptMsg'), /Receipt could not be loaded/, 'D: mesej ralat');
    assert.ok(await page.isDisabled('#receiptPrint'), 'D: Print dimatikan');
    assert.deepEqual(errors, []);
  }
  { // F: BM
    const { page, errors } = await open(browser, { lang: 'ms' });
    assert.equal((await page.locator('.row', { hasText: 'MEJA LIMA' }).locator('button[data-view]').textContent()).trim(), 'Lihat', 'F: BM Lihat');
    await page.locator('.row', { hasText: 'MEJA LIMA' }).locator('button[data-view]').click();
    await page.waitForFunction(() => document.querySelector('#receiptPaper div')?.textContent.includes('Kedai'));
    assert.equal((await page.textContent('#receiptPrint')).trim(), 'Cetak', 'F: BM Cetak');
    assert.deepEqual(errors, []);
  }
  { // G: 375px
    const { page, errors } = await open(browser, { width: 375 });
    await page.locator('.row', { hasText: 'MEJA LIMA' }).locator('button[data-view]').click();
    await page.waitForFunction(() => document.querySelector('#receiptPaper div')?.textContent.includes('Kedai'));
    const m = await page.evaluate(() => { const p = document.querySelector('#receiptPaper'); return { docOver: document.documentElement.scrollWidth - innerWidth, paperOver: p.scrollWidth - p.clientWidth, right: p.getBoundingClientRect().right, vw: innerWidth }; });
    assert.ok(m.docOver <= 1 && m.paperOver <= 1 && m.right <= m.vw, 'G: muat 375px ' + JSON.stringify(m));
    await page.screenshot({ path: process.env.SHOT || '/tmp/claude-0/s/297697682838/scratchpad/receipt-375.png' });
    assert.deepEqual(errors, []);
  }
  console.log('OK: pos-receipt-view (A-G)');
  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
