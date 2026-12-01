// Ujian: tab Today papar MASA BAYAR pada tajuk bil tanpa meja/nama ("Bill HH:MM"), bukan created_at (masa dihantar bila dibayar offline).
// Cara jalan sama seperti tests/pos-offline-sale.test.js (http.server 8765, SB_JS, NODE_PATH, PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
// dibayar 15:03 (KL) tetapi bil direkod di pelayan 15:12 (KL) kerana dihantar lewat
const PAID = '2026-12-01T07:03:00Z', SENT = '2026-12-01T07:12:00Z';
const TABLES = {
  '/rest/v1/staff_profiles': [{ role: 'admin', outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
  '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }],
  '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
  '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
  '/rest/v1/pos_shifts': [{ id: 's1', opened_at: '2026-12-01T00:34:00Z', opening_float: 100, opened_by: 'u1' }],
  '/rest/v1/pos_orders': [{ id: 'x1', outlet_id: 'o1', status: 'dibayar', total: 12.5, discount_amount: 0, payment_method: 'DuitNow QR', paid_at: PAID, created_at: SENT, order_type: 'makan_sini', table_no: null, label: null, order_no: null }]
};
(async () => {
  const browser = await chromium.launch(); const errors = [];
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
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  await page.click('[data-view="today"]'); await page.waitForSelector('#viewToday .row');
  const title = (await page.textContent('#viewToday .row .main b')).trim(), sub = (await page.textContent('#viewToday .row .main small')).trim();
  const time = sub.split(' · ')[0];                                   // masa bayar pada baris kecil
  assert.ok(title.includes(time), `tajuk "${title}" patut guna masa bayar "${time}"`);
  assert.ok(!/0?3:12/.test(title), `tajuk "${title}" tak patut guna masa dihantar`);
  assert.deepEqual(errors, []);
  console.log('OK: tajuk bil di Today guna masa bayar:', title, '|', sub);
  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
