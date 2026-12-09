// Ujian harga terbuka POS (Fasa 44): menu open_price buka kalkulator harga, harga masuk troli, custom_price dihantar ke pos_order_items
// (hanya untuk menu open_price), gabung baris hanya bila harga sama, tahan bila lajur open_price belum wujud, dan suis dalam Edit menu.
// Cara jalan sama seperti tests/pos-split-bill.test.js (http.server 8765, SB_JS, NODE_PATH).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const MENUS = [
  { id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1, open_price: false },
  { id: 'm3', name: 'Kuih Timbang', selling_price: 0, category: 'Makan', available: true, sort_order: 2, open_price: true },
  { id: 'm4', name: 'Kos Food Cost', selling_price: 0, category: 'Makan', available: true, sort_order: 3, open_price: false }   // RM0 biasa: kekal disorok
];
const tables = role => ({
  '/rest/v1/staff_profiles': [{ role, outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
  '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
  '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
  '/rest/v1/pos_shifts': [{ id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }]
});

async function run({ role = 'staff', lang = 'en', noColumn = false, width = 1024 } = {}) {
  const browser = await chromium.launch(); const errors = []; const posted = [];
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 800 } });
  await ctx.addInitScript(([ref, s, l]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', l); }, [REF, SESSION, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  const T = tables(role);
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/pos_pay_order')) return json({ total: 0, subtotal: 0, discount: 0, change: null, order_no: 7, already_paid: false });
    if (p === '/rest/v1/menu_items' && req.method() === 'GET') {
      const sel = url.searchParams.get('select') || '';
      if (sel.includes('open_price') && noColumn) return json({ message: 'column menu_items.open_price does not exist', code: '42703' }, 400);
      return json(MENUS.map(m => (sel.includes('open_price') ? m : (({ open_price, ...r }) => r)(m))));
    }
    if (req.method() !== 'GET') { posted.push({ p, m: req.method(), body: req.postData() }); return json(one ? { id: 'new1' } : [{ id: 'new1' }]); }
    const rows = T[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => { errors.push(e.message); if (process.env.DBG) console.log('PAGEERR', e.message); }); if (process.env.DBG) page.on('console', m => console.log('CONSOLE', m.text().slice(0, 200)));
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  return { browser, page, errors, posted };
}
const typeKeys = async (page, digits) => { for (const d of digits.match(/00|./g)) await page.click(`#opDialog [data-k="${d}"]`); };
const tile = (page, name) => page.locator('#menuGrid .mi', { hasText: name });
const display = page => page.textContent('#opAmount').then(x => x.trim());

(async () => {
  // 1. Aliran penuh (EN)
  {
    const { browser, page, errors, posted } = await run();
    const names = await page.$$eval('#menuGrid .mi b', e => e.map(x => x.textContent));
    assert.deepEqual(names, ['Nasi Lemak', 'Kuih Timbang'], 'menu RM0 biasa kekal disorok, open price dipapar');
    assert.match(await tile(page, 'Kuih Timbang').textContent(), /Open price/);
    await tile(page, 'Kuih Timbang').click(); await page.waitForSelector('#opDialog[open]');
    assert.equal(await page.textContent('#opName'), 'Kuih Timbang');
    assert.equal(await display(page), 'RM 0.00'); assert.equal(await page.isDisabled('#opOk'), true, 'harga 0: tak boleh tambah');
    await typeKeys(page, '1235'); assert.equal(await display(page), 'RM 12.35'); assert.equal(await page.isDisabled('#opOk'), false);
    await page.click('#opDialog [data-k="back"]'); assert.equal(await display(page), 'RM 1.23');
    await page.click('#opClear'); assert.equal(await display(page), 'RM 0.00');
    await typeKeys(page, '00'); assert.equal(await display(page), 'RM 0.00', 'hanya sifar: kekal 0');
    await typeKeys(page, '12345678'); assert.equal(await display(page), 'RM 12,345.67', 'digit yang melebihi had diabaikan');
    await page.click('#opClear'); await typeKeys(page, '99999999999'); assert.equal(await display(page), 'RM 99,999.99', 'had RM 99,999.99');
    await page.click('#opClear'); await typeKeys(page, '1235');
    await page.click('#opOk'); await page.waitForSelector('#opDialog', { state: 'hidden' });
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 12.35');
    // harga sama: gabung (qty 2); harga lain: baris baru
    await tile(page, 'Kuih Timbang').click(); await page.waitForSelector('#opDialog[open]'); await typeKeys(page, '1235'); await page.click('#opOk');
    await page.waitForSelector('#opDialog', { state: 'hidden' });
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 24.70');
    assert.equal(await page.locator('#cartLines .ln-name', { hasText: 'Kuih Timbang' }).count(), 1, 'harga sama digabung');
    await tile(page, 'Kuih Timbang').click(); await page.waitForSelector('#opDialog[open]'); await typeKeys(page, '500'); await page.click('#opOk');
    await page.waitForSelector('#opDialog', { state: 'hidden' });
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 29.70');
    assert.equal(await page.locator('#cartLines .ln-name', { hasText: 'Kuih Timbang' }).count(), 2, 'harga lain: baris baru');
    // batal: tiada perubahan
    await tile(page, 'Kuih Timbang').click(); await page.waitForSelector('#opDialog[open]'); await typeKeys(page, '999'); await page.click('#opCancel');
    await page.waitForSelector('#opDialog', { state: 'hidden' });
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 29.70', 'batal: jumlah tak berubah');
    // menu biasa tak buka kalkulator
    await tile(page, 'Nasi Lemak').click(); await page.waitForTimeout(200);
    assert.equal(await page.isHidden('#opDialog'), true);
    assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 34.70');
    // bayar: custom_price hanya untuk open price
    await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]');
    await page.click('[data-method="QR"]'); await page.click('#payConfirm'); await page.waitForSelector('#doneDialog[open]');
    const items = posted.filter(x => x.p === '/rest/v1/pos_order_items').flatMap(x => JSON.parse(x.body));
    const byMenu = m => items.filter(i => i.menu_item_id === m);
    assert.deepEqual(byMenu('m3').map(i => [i.qty, i.custom_price]).sort(), [[1, 5], [2, 12.35]]);
    assert.equal(byMenu('m1').length, 1); assert.equal('custom_price' in byMenu('m1')[0], false, 'menu biasa: tiada custom_price dihantar');
    assert.deepEqual(errors, []); await browser.close();
  }
  // 2. BM + skrin phone
  {
    const { browser, page, errors } = await run({ lang: 'ms', width: 390 });
    assert.match(await tile(page, 'Kuih Timbang').textContent(), /Harga terbuka/);
    await tile(page, 'Kuih Timbang').click(); await page.waitForSelector('#opDialog[open]');
    assert.match(await page.textContent('#opOk'), /Tambah ke pesanan/);
    const box = await page.locator('#opDialog').boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390, 'muat lebar phone');
    const okBox = await page.locator('#opOk').boundingBox(); assert.ok(okBox.y + okBox.height <= 800, 'butang Tambah nampak tanpa skrol');
    assert.deepEqual(errors, []); await browser.close();
  }
  // 3. Migration belum dijalankan (lajur open_price tiada): POS tetap buka, menu biasa jalan, tiada ralat
  {
    const { browser, page, errors } = await run({ noColumn: true });
    const names = await page.$$eval('#menuGrid .mi b', e => e.map(x => x.textContent));
    assert.deepEqual(names, ['Nasi Lemak'], 'tiada lajur: menu RM0 disorok seperti dahulu');
    await tile(page, 'Nasi Lemak').click(); assert.equal((await page.textContent('#cartTotal')).trim(), 'RM 5.00');
    assert.deepEqual(errors, []); await browser.close();
  }
  // 4. Edit menu (owner): suis Open price
  {
    const { browser, page, errors, posted } = await run({ role: 'owner' });
    await page.click('#editMenuBtn'); await page.waitForTimeout(200);
    await page.click('#menuGrid [data-menu="m3"]'); await page.waitForSelector('#menuEditDialog[open]');
    assert.equal(await page.isChecked('#meOpen'), true); assert.equal(await page.isHidden('#mePriceBox'), true, 'open price: tiada kotak harga');
    assert.equal(await page.isHidden('#meVarSec'), true, 'open price: tiada Pilih satu');
    await page.click('#meOpen'); assert.equal(await page.isVisible('#mePriceBox'), true);
    await page.click('#meSave'); await page.waitForTimeout(200);
    assert.equal(posted.filter(x => x.p === '/rest/v1/menu_items').length, 0, 'bukan open price dan tiada harga: ditolak, tiada hantar ke menu_items');
    await page.click('#meOpen'); await page.click('#meSave'); await page.waitForTimeout(400);
    const upd = posted.find(x => x.p === '/rest/v1/menu_items' && x.m === 'PATCH');
    assert.ok(upd, 'kemas kini dihantar'); const b = JSON.parse(upd.body); assert.equal(b.open_price, true); assert.equal(b.selling_price, 0);
    assert.deepEqual(errors, []); await browser.close();
  }
  console.log('OK pos-open-price');
})().catch(e => { console.log('GAGAL\n' + (e.stack || e)); process.exit(1); });
