// Ujian UI diskaun POS (skrin bayar): jumlah dikemas kini ikut calc.js, mesej ralat, dan hujah yang dihantar ke pos_pay_order.
// Cara jalan sama seperti tests/pos-today-time.test.js (http.server 8765, SB_JS, NODE_PATH).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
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
  const browser = await chromium.launch(); const errors = []; const pays = [];
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', 'en'); }, [REF, SESSION]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), p = new URL(req.url()).pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/pos_pay_order')) { pays.push(JSON.parse(req.postData() || '{}')); return json({ total: 6, subtotal: 7.5, discount: 1.5, change: 4, order_no: null, already_paid: false }); }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  const total = async () => (await page.textContent('#payTotal')).trim(), sum = async () => (await page.textContent('#discSum')).replace(/\s+/g, ' ').trim();
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  await page.click('#menuGrid .mi >> nth=0'); await page.click('#menuGrid .mi >> nth=1');
  await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]');
  assert.equal(await total(), 'RM 7.50');
  await page.click('#discToggle');
  await page.click('[data-dtype="peratus"]'); await page.fill('#discValue', '10'); await page.fill('#discReason', 'Kawan');
  assert.equal(await total(), 'RM 6.75', '10% daripada 7.50 = 0.75');
  await page.fill('#discValue', '33.33');
  assert.equal(await total(), 'RM 5.00', '33.33% daripada 7.50 = 2.49975 -> 2.50 (bundar separuh ke atas)');
  await page.fill('#discValue', '100.01');
  assert.match(await sum(), /more than 100%/, 'lebih 100% ditolak');
  await page.fill('#discValue', '0.01');   // 0.01% daripada 7.50 = 0.00075 -> 0 sen
  assert.match(await sum(), /too small/, 'jadi 0 sen ditolak');
  await page.click('[data-dtype="rm"]');
  await page.fill('#discValue', '7.5');
  assert.match(await sum(), /less than the bill/, 'sama dengan bil ditolak');
  assert.equal(await page.isDisabled('#payConfirm'), true, 'tak boleh bayar bila diskaun tak sah');
  await page.fill('#discValue', '1.5');
  assert.equal(await total(), 'RM 6.00');
  await page.fill('#discReason', '');
  assert.equal(await page.isDisabled('#payConfirm'), true, 'sebab diskaun wajib');
  await page.fill('#discReason', 'Kawan'); await page.fill('#cashIn', '10');
  assert.equal(await page.isDisabled('#payConfirm'), false);
  await page.click('#payConfirm'); await page.waitForTimeout(600);
  assert.equal(pays.length, 1, 'satu panggilan bayar');
  assert.equal(pays[0].p_discount_type, 'rm'); assert.equal(pays[0].p_discount_value, 1.5); assert.equal(pays[0].p_discount_reason, 'Kawan');
  assert.equal(pays[0].p_payment_method, 'Cash'); assert.equal(pays[0].p_cash_received, 10);
  assert.deepEqual(errors, []);
  console.log('OK: skrin bayar diskaun (RM dan %), mesej ralat, sebab wajib, dan hujah pos_pay_order betul');
  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
