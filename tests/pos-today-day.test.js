// Ujian: tab Today POS, owner/admin boleh pilih hari lepas (untuk batal order semalam selepas shift ditutup). Manager tidak.
// Jalankan: python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/pos-today-day.test.js
// Meliputi: (A) admin nampak pemilih hari, hari ini dahulu, › dimatikan; (B) tekan ‹ = tapis hari semalam (julat masa KL dihantar ke pelayan)
// dan order semalam muncul dengan butang Cancel; (C) batal order TUNAI hari lepas minta amaran, E-wallet tidak; (D) pilih tarikh melalui input;
// (E) "Today" kembali; (F) manager tak nampak pemilih; (G) BM.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const kl = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const NOW = new Date(), TODAY = kl(NOW), YDAY = kl(NOW.getTime() - 86400000);
const at = (day, hm) => new Date(`${day}T${hm}:00+08:00`).toISOString();
const ORDERS = [
  { id: 'o-today', outlet_id: 'o1', status: 'dibayar', total: 5, discount_amount: 0, payment_method: 'Cash', paid_at: at(TODAY, '00:01'), created_at: at(TODAY, '00:01'), order_type: 'makan_sini', label: 'HARI INI' },
  { id: 'o-y-cash', outlet_id: 'o1', status: 'dibayar', total: 10, discount_amount: 0, payment_method: 'Cash', paid_at: at(YDAY, '12:00'), created_at: at(YDAY, '12:00'), order_type: 'makan_sini', label: 'SEMALAM TUNAI' },
  { id: 'o-y-ew', outlet_id: 'o1', status: 'dibayar', total: 24, discount_amount: 0, payment_method: 'E-wallet', paid_at: at(YDAY, '19:14'), created_at: at(YDAY, '19:14'), order_type: 'makan_sini', label: 'SEMALAM EWALLET' }
];
async function open(browser, { role = 'admin', lang = 'en' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  const calls = { orders: [], rpc: [] };
  const TABLES = {
    '/rest/v1/staff_profiles': [{ role, outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
    '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'E-wallet' }],
    '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
    '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
    '/rest/v1/pos_shifts': [{ id: 's1', opened_at: at(TODAY, '00:00'), opening_float: 100, opened_by: 'u1' }]
  };
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/pos_void_order')) { calls.rpc.push(JSON.parse(req.postData() || '{}')); return json(null); }
    if (p.endsWith('/rest/v1/pos_orders') && req.method() === 'GET') {
      // tiru PostgREST: tapis ikut julat paid_at dalam parameter `or`
      const or = u.searchParams.get('or') || ''; calls.orders.push(or);
      const m = [...or.matchAll(/paid_at\.gte\.([^,]+),paid_at\.lt\.([^)]+)/g)][0];
      const rows = m ? ORDERS.filter(o => o.paid_at >= m[1] && o.paid_at < m[2]) : [];
      return json(rows);
    }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi');
  await page.click('[data-view="today"]'); await page.waitForSelector('#viewToday .row');
  return { page, errors, calls, ctx };
}
const labels = page => page.$$eval('#viewToday .row .main b', e => e.map(x => x.textContent.trim()));
(async () => {
  const browser = await chromium.launch();
  { // A, B, C, D, E
    const { page, errors, calls } = await open(browser);
    assert.deepEqual(await labels(page), ['HARI INI'], 'A: hari ini sahaja');
    assert.equal(await page.inputValue('#todayDate'), TODAY, 'A: input = hari ini');
    assert.ok(await page.isDisabled('[data-day="1"]'), 'A: › dimatikan pada hari ini');
    assert.equal(await page.locator('[data-day="0"]').count(), 0, 'A: tiada butang Today pada hari ini');
    await page.click('[data-day="-1"]'); await page.waitForFunction(y => document.querySelector('#todayDate')?.value === y, YDAY);
    assert.deepEqual((await labels(page)).sort(), ['SEMALAM EWALLET', 'SEMALAM TUNAI'], 'B: order semalam muncul');
    assert.ok(calls.orders.at(-1).includes(at(YDAY, '00:00')) && calls.orders.at(-1).includes(at(TODAY, '00:00')), 'B: julat dihantar ke pelayan ikut waktu KL');
    assert.equal(await page.locator('#todayShift').count(), 0, 'B: kad shift tak dipapar untuk hari lepas');
    assert.equal(await page.locator('[data-void]').count(), 2, 'B: butang Cancel ada untuk order semalam');
    // C: E-wallet = tiada amaran, terus tanya sebab; Tunai = amaran dahulu
    const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
    await page.locator('.row', { hasText: 'SEMALAM EWALLET' }).locator('[data-void]').click();
    await page.waitForTimeout(150);
    assert.equal(dialogs.length, 1); assert.match(dialogs[0], /Reason for cancelling/, 'C: E-wallet terus tanya sebab');
    await page.locator('.row', { hasText: 'SEMALAM TUNAI' }).locator('[data-void]').click();
    await page.waitForTimeout(150);
    assert.equal(dialogs.length, 2); assert.match(dialogs[1], /cash order from an earlier day/, 'C: tunai hari lepas = amaran laci');
    assert.equal(calls.rpc.length, 0, 'C: dismiss = tiada panggilan pos_void_order');
    // C2: sahkan amaran + isi sebab => pos_void_order dipanggil dengan order betul
    page.removeAllListeners('dialog');
    page.on('dialog', d => d.accept('ujian'));
    await page.locator('.row', { hasText: 'SEMALAM EWALLET' }).locator('[data-void]').click();
    await page.waitForTimeout(250);
    assert.equal(calls.rpc.length, 1, 'C2: pos_void_order dipanggil sekali');
    assert.deepEqual(calls.rpc[0], { p_order: 'o-y-ew', p_reason: 'ujian' }, 'C2: order dan sebab tepat');
    // D: pilih tarikh melalui input (hari ini = kembali ke hari ini)
    await page.fill('#todayDate', TODAY); await page.dispatchEvent('#todayDate', 'change');
    await page.waitForSelector('#viewToday .row'); await page.waitForFunction(() => !document.querySelector('[data-day="0"]'));
    assert.deepEqual(await labels(page), ['HARI INI'], 'D: pilih hari ini melalui input');
    // E: ‹ kemudian Today
    await page.click('[data-day="-1"]'); await page.waitForSelector('[data-day="0"]'); await page.click('[data-day="0"]');
    await page.waitForSelector('#viewToday .row'); await page.waitForFunction(() => !document.querySelector('[data-day="0"]'));
    assert.deepEqual(await labels(page), ['HARI INI'], 'E: butang Today kembali');
    assert.deepEqual(errors, []);
  }
  { // F: manager
    const { page, errors } = await open(browser, { role: 'manager' });
    assert.equal(await page.locator('#todayDate').count(), 0, 'F: manager tak nampak pemilih hari');
    assert.deepEqual(await labels(page), ['HARI INI']);
    assert.deepEqual(errors, []);
  }
  { // G: BM
    const { page } = await open(browser, { lang: 'ms' });
    assert.equal(await page.getAttribute('[data-day="-1"]', 'aria-label'), 'Hari sebelum', 'G: BM');
    await page.click('[data-day="-1"]'); await page.waitForSelector('[data-day="0"]');
    assert.equal((await page.textContent('[data-day="0"]')).trim(), 'Hari ini');
  }
  { // H: phone 375px, baris Today tak melimpah dan semua butang (Print/Refund/Cancel) nampak dalam skrin
    const { page, errors } = await open(browser);
    await page.setViewportSize({ width: 375, height: 700 });
    await page.click('[data-day="-1"]'); await page.waitForSelector('#viewToday .row');
    const m = await page.evaluate(() => {
      const v = document.querySelector('#viewToday'), vw = innerWidth;
      const btns = [...v.querySelectorAll('.row button')].map(b => b.getBoundingClientRect());
      const row = v.querySelector('.row').getBoundingClientRect();
      return { over: v.scrollWidth - v.clientWidth, docOver: document.documentElement.scrollWidth - vw, maxRight: Math.max(...btns.map(b => b.right)), vw, rowRight: row.right, titleH: v.querySelector('.row .main b').getBoundingClientRect().height };
    });
    assert.ok(m.over <= 1 && m.docOver <= 1, 'H: tiada skrol mendatar ' + JSON.stringify(m));
    assert.ok(m.maxRight <= m.vw, 'H: butang dalam skrin ' + JSON.stringify(m));
    assert.ok(m.rowRight <= m.vw, 'H: baris dalam skrin ' + JSON.stringify(m));
    assert.ok(m.titleH < 50, 'H: tajuk tak berpecah perkataan demi perkataan ' + JSON.stringify(m));
    await page.screenshot({ path: process.env.SHOT || '/tmp/today-375.png' });
    assert.deepEqual(errors, []);
  }
  console.log('OK: pos-today-day (A-H)');
  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
