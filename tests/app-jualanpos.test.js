// Ujian halaman "Jualan POS" (back office, owner/admin): pemilih tarikh + jumlah + pecahan. Playwright + Supabase palsu yang MENAPIS
// seperti PostgREST (status, outlet, julat paid_at) supaya kueri sebenar diuji. Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/app-jualanpos.test.js
// Meliputi: jumlah/purata/diskaun/refund/bersih, sempadan tengah malam KL, outlet tunggal vs semua, pratetap, julat Custom + pengesahan,
// tab Hari/Kategori/Item/Bayaran/Staf/Outlet, peranan (manager disekat), BM, DB lama (tiada discount_amount / tiada refund), phone 375px.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'amir@x.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };

const kl = d => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D0 = kl(new Date()), D1 = addDays(D0, -1);
const at = (day, hm) => new Date(`${day}T${hm}:00+08:00`).toISOString();
const ms = iso => Date.parse(iso);

// Order: outlet, jumlah, bayaran, kasyer, masa bayar, diskaun
const ORDERS = [
  { id: 'o-1', outlet_id: 'o1', total: 10.00, payment_method: 'Cash', paid_by: 'u1', paid_at: at(D0, '09:00'), discount_amount: 1.00, status: 'dibayar' },
  { id: 'o-2', outlet_id: 'o1', total: 25.50, payment_method: 'DuitNow QR', paid_by: 'u2', paid_at: at(D0, '12:00'), discount_amount: 0, status: 'dibayar' },
  { id: 'o-5', outlet_id: 'o1', total: 5.00, payment_method: 'Cash', paid_by: 'u1', paid_at: at(D0, '00:30'), discount_amount: 0, status: 'dibayar' },   // selepas tengah malam KL = hari ini
  { id: 'o-3', outlet_id: 'o1', total: 8.00, payment_method: 'Cash', paid_by: 'u1', paid_at: at(D1, '20:00'), discount_amount: 0, status: 'dibayar' },
  { id: 'o-4', outlet_id: 'o2', total: 40.00, payment_method: 'Cash', paid_by: 'u1', paid_at: at(D1, '23:30'), discount_amount: 0, status: 'dibayar' },   // sebelum tengah malam KL = semalam
  { id: 'o-6', outlet_id: 'o1', total: 99.00, payment_method: 'Cash', paid_by: 'u1', paid_at: null, discount_amount: 0, status: 'terbuka' },              // bil terbuka: TAK dikira
  { id: 'o-7', outlet_id: 'o1', total: 77.00, payment_method: 'Cash', paid_by: 'u1', paid_at: at(D0, '10:00'), discount_amount: 0, status: 'batal' }      // dibatal: TAK dikira
];
const ITEMS = [
  { id: 'i1', order: 'o-1', name: 'Nasi Lemak', qty: 2, line_total: 10.00, cat: 'Makanan' },
  { id: 'i2', order: 'o-2', name: 'Nasi Lemak', qty: 1, line_total: 5.50, cat: 'Makanan' },
  { id: 'i3', order: 'o-2', name: 'Teh Tarik', qty: 4, line_total: 20.00, cat: 'Minuman' },
  { id: 'i4', order: 'o-5', name: 'Roti Canai', qty: 5, line_total: 5.00, cat: null },
  { id: 'i5', order: 'o-3', name: 'Teh Tarik', qty: 2, line_total: 8.00, cat: 'Minuman' },
  { id: 'i6', order: 'o-4', name: 'Ayam Goreng', qty: 8, line_total: 40.00, cat: 'Makanan' }
];
const REFUNDS = [{ id: 'r1', order: 'o-2', amount: 5.50 }];
const MEMBERS = [{ user_id: 'u1', email: 'amir@x.com' }, { user_id: 'u2', email: 'ali@x.com' }];

async function open(browser, { role = 'owner', outlet = null, lang = 'en', noDiscount = false, noRefunds = false, viewport = { width: 375, height: 800 }, hash = '#/jualanpos' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  await ctx.addInitScript(([ref, s, lng, out]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
    if (out) localStorage.setItem('bp.outlet', out);
  }, [REF, SESSION, lang, outlet]);
  const page = await ctx.newPage(); const errors = [], reqs = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const q = u.searchParams; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/list_members')) return json(MEMBERS);
    // penapis gaya PostgREST untuk order (dan order tertanam pada item / refund)
    const match = (o, pre) => {
      const get = k => q.getAll(pre + k);
      if (get('status').some(v => v !== 'eq.' + o.status)) return false;
      for (const v of get('outlet_id')) if (v !== 'eq.' + o.outlet_id) return false;
      for (const v of get('paid_at')) {
        if (!o.paid_at) return false;
        if (v.startsWith('gte.') && !(ms(o.paid_at) >= ms(v.slice(4)))) return false;
        if (v.startsWith('lt.') && !(ms(o.paid_at) < ms(v.slice(3)))) return false;
      }
      return true;
    };
    if (p.endsWith('/rest/v1/pos_orders')) {
      reqs.push({ table: 'pos_orders', search: u.search });
      if (noDiscount && (q.get('select') || '').includes('discount_amount')) return json({ code: '42703', message: 'column pos_orders.discount_amount does not exist' }, 400);
      const rows = ORDERS.filter(o => match(o, '')).map(o => { const r = { ...o }; if (noDiscount) delete r.discount_amount; return r; });
      return json(rows);
    }
    if (p.endsWith('/rest/v1/pos_order_items')) {
      reqs.push({ table: 'pos_order_items', search: u.search });
      return json(ITEMS.filter(i => match(ORDERS.find(o => o.id === i.order), 'pos_orders.')).map(i => ({ id: i.id, name: i.name, qty: i.qty, line_total: i.line_total, menu_items: i.cat ? { category: i.cat } : null, pos_orders: { id: i.order } })));
    }
    if (p.endsWith('/rest/v1/pos_refunds')) {
      reqs.push({ table: 'pos_refunds', search: u.search });
      if (noRefunds) return json({ code: '42P01', message: 'relation pos_refunds does not exist' }, 404);
      return json(REFUNDS.filter(r => match(ORDERS.find(o => o.id === r.order), 'pos_orders.')).map(r => ({ id: r.id, amount: r.amount, pos_orders: { id: r.order } })));
    }
    const rows = {
      '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }, { id: 'o2', name: 'Outlet B', week_start: 1 }]
    };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/' + hash);
  return { ctx, page, errors, reqs };
}
const body = page => page.textContent('#psBody');
const waitLoaded = page => page.waitForFunction(() => document.querySelector('#psBody .pos-sum, #psBody .placeholder'), null, { timeout: 8000 });
const tile = (page, i) => page.evaluate(i => document.querySelectorAll('#psBody .pos-sum > div')[i]?.textContent.replace(/\s+/g, ' ').trim(), i);
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };
const rows = page => page.evaluate(() => [...document.querySelectorAll('#psBody .rows li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()));
const tab = async (page, k) => { await page.click(`[data-ps="${k}"]`); };

(async () => {
  const browser = await chromium.launch();

  await check('A: hari ini, semua outlet: jumlah, purata, diskaun, refund, bersih; bil terbuka dan batal TAK dikira; 00:30 KL = hari ini', async () => {
    const { ctx, page, errors } = await open(browser);
    await waitLoaded(page);
    assert.match(await tile(page, 0), /RM 40\.50.*3 paid orders/);       // 10 + 25.50 + 5 (o-5 jam 00:30 KL)
    assert.match(await tile(page, 1), /RM 13\.50.*Average per order/);
    assert.match(await tile(page, 2), /RM 1\.00.*Discounts given/);
    assert.match(await tile(page, 3), /−RM 5\.50.*Refunds/);
    assert.match(await tile(page, 4), /RM 35\.00.*Net sales/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('B: pratetap Semalam: 23:30 KL kekal semalam; tab Hari tiada untuk satu hari', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="yesterday"]'); await page.waitForTimeout(300); await waitLoaded(page);
    assert.match(await tile(page, 0), /RM 48\.00.*2 paid orders/);        // 8 + 40
    assert.equal(await page.isVisible('[data-ps="day"]'), false);
    await ctx.close();
  });

  await check('C: 7 hari lepas: tab Hari (terkini dahulu), pecahan Bayaran dan Staf (nama dari ahli), jumlah betul', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="7d"]'); await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 88\.50.*5 paid orders/);
    await tab(page, 'day'); const d = await rows(page);
    assert.equal(d.length, 2); assert.match(d[0], /RM 40\.50/); assert.match(d[1], /RM 48\.00/);   // hari ini dahulu
    await tab(page, 'payment'); const p = await rows(page);
    assert.match(p[0], /Cash.*RM 63\.00/); assert.match(p[1], /DuitNow QR.*RM 25\.50/);
    await tab(page, 'staff'); const s = await rows(page);
    assert.match(s[0], /amir@x\.com.*RM 63\.00/); assert.match(s[1], /ali@x\.com.*RM 25\.50/);
    await ctx.close();
  });

  await check('D: tab Kategori (null = Uncategorised) dan Item (kuantiti dijumlah)', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="7d"]'); await waitLoaded(page); await page.waitForTimeout(200);
    await tab(page, 'category'); const c = await rows(page);
    assert.match(c[0], /Makanan.*RM 55\.50/); assert.match(c[1], /Minuman.*RM 28\.00/); assert.match(c[2], /Uncategorised.*RM 5\.00/);
    await tab(page, 'item'); const i = await rows(page);
    assert.match(i[0], /Ayam Goreng.*8 ×.*RM 40\.00/); assert.match(i[1], /Teh Tarik.*6 ×.*RM 28\.00/); assert.match(i.find(r => /Nasi Lemak/.test(r)), /3 ×.*RM 15\.50/);
    await ctx.close();
  });

  await check('E: satu outlet (Outlet B): kueri ada penapis outlet dan hanya order outlet itu; tab Outlet tiada', async () => {
    const { ctx, page, reqs } = await open(browser, { outlet: 'o2' });
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="yesterday"]'); await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 40\.00.*1 paid orders/);
    assert.ok(reqs.filter(r => r.table === 'pos_orders').every(r => r.search.includes('outlet_id=eq.o2')), 'penapis outlet tiada pada pos_orders');
    assert.ok(reqs.filter(r => r.table === 'pos_order_items').every(r => r.search.includes('pos_orders.outlet_id=eq.o2')));
    assert.equal(await page.isVisible('[data-ps="outlet"]'), false);
    await ctx.close();
  });

  await check('F: semua outlet: tab Outlet memecah ikut outlet', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="yesterday"]'); await waitLoaded(page); await page.waitForTimeout(200);
    await tab(page, 'outlet'); const o = await rows(page);
    assert.match(o[0], /Outlet B.*RM 40\.00/); assert.match(o[1], /Outlet A.*RM 8\.00/);
    await ctx.close();
  });

  await check('G: kalendar Custom: isi From/To, Apply; julat dan sempadan UTC KL betul dalam kueri', async () => {
    const { ctx, page, reqs } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.fill('#psFrom', D1); await page.fill('#psTo', D0); await page.click('#psApply');
    await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 88\.50/);
    const last = reqs.filter(r => r.table === 'pos_orders').pop().search;
    const dec = decodeURIComponent(last);
    assert.ok(dec.includes('paid_at=gte.' + at(D1, '00:00')), 'gte salah: ' + dec);
    assert.ok(dec.includes('paid_at=lt.' + at(addDays(D0, 1), '00:00')), 'lt salah: ' + dec);
    assert.equal(await page.getAttribute('#psTo', 'max'), D0, 'tarikh masa depan patut disekat oleh kalendar');
    await ctx.close();
  });

  await check('H: pengesahan Custom: kosong, terbalik, masa depan, terlalu panjang', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    const toast = () => page.evaluate(() => document.getElementById('toast')?.textContent || '');
    await page.click('#psPick'); await page.fill('#psFrom', ''); await page.click('#psApply');
    assert.match(await toast(), /Pick both dates/);
    await page.fill('#psFrom', D0); await page.fill('#psTo', D1); await page.click('#psApply');
    assert.match(await toast(), /start date must be before/);
    await page.fill('#psFrom', D0); await page.fill('#psTo', addDays(D0, 5)); await page.click('#psApply');
    assert.match(await toast(), /cannot be in the future/);
    await page.fill('#psFrom', addDays(D0, -200)); await page.fill('#psTo', D0); await page.click('#psApply');
    assert.match(await toast(), /up to 120 days/);
    assert.equal(await page.evaluate(() => document.getElementById('psDlg').open), true, 'dialog patut kekal terbuka bila tak sah');
    await ctx.close();
  });

  await check('I: butang ‹ › : pindah ikut panjang julat; › dimatikan pada hari ini', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    assert.equal(await page.isDisabled('#psNext'), true);
    await page.click('#psPrev'); await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 48\.00/);                        // semalam
    assert.equal(await page.isDisabled('#psNext'), false);
    await page.click('#psNext'); await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 40\.50/);
    await ctx.close();
  });

  await check('J: manager disekat (halaman owner/admin sahaja; RLS beri manager hanya hari ini)', async () => {
    const { ctx, page } = await open(browser, { role: 'manager' });
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('#psBody').count(), 0, 'manager tak patut nampak halaman ini');
    await ctx.close();
  });

  await check('K: BM: tajuk, tile dan nota', async () => {
    const { ctx, page } = await open(browser, { lang: 'ms' });
    await waitLoaded(page);
    assert.match(await tile(page, 1), /Purata setiap order/);
    assert.match(await tile(page, 2), /Diskaun/);
    assert.match(await body(page), /Dikira ikut masa bil dibayar/);
    await ctx.close();
  });

  await check('L: DB lama: tiada lajur discount_amount -> cuba semula tanpa; tiada jadual refund -> tile refund disembunyi; jumlah kekal betul', async () => {
    const { ctx, page, errors } = await open(browser, { noDiscount: true, noRefunds: true });
    await waitLoaded(page);
    assert.match(await tile(page, 0), /RM 40\.50.*3 paid orders/);
    const all = await page.evaluate(() => document.getElementById('psBody').textContent);
    assert.ok(!/Refunds|Net sales|Discounts given/.test(all), 'tile diskaun/refund patut tiada');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('M: julat tanpa jualan: mesej kosong, tiada ranap', async () => {
    const { ctx, page, errors } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.fill('#psFrom', addDays(D0, -60)); await page.fill('#psTo', addDays(D0, -50)); await page.click('#psApply');
    await waitLoaded(page); await page.waitForTimeout(200);
    assert.match(await tile(page, 0), /RM 0\.00.*0 paid orders/);
    assert.match(await body(page), /No paid POS orders in this period/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('N: tiada skrol melintang pada 375px dan pautan dalam Menu wujud', async () => {
    const { ctx, page } = await open(browser);
    await waitLoaded(page);
    await page.click('#psPick'); await page.click('[data-preset="30d"]'); await waitLoaded(page); await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: (process.env.SP || '.') + '/jualanpos.png', fullPage: true });
    await page.goto(BASE + '/app/#/menu'); await page.waitForSelector('a[href="#/jualanpos"]', { timeout: 6000 });
    await ctx.close();
  });

  await browser.close();
})();
