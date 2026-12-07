// Ujian graf Home: pilihan julat Daily / Weekly / Monthly + tekan titik = kad untung (atas) dan kad Jualan/Perbelanjaan/Transaksi ikut tempoh itu (7 Dis).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-home-chart.test.js
// Meliputi: (A) Daily lalai = hari ini; tekan semalam = nombor semalam + "vs <hari sebelum>"; (B) Weekly 8 minggu, minggu ini ikut week_start,
// banding minggu lepas, tekan minggu pertama; (C) Monthly 6 bulan, data >1000 baris (berhalaman) dijumlah betul; (D) julat diingat selepas muat semula;
// (E) pakej Percuma: Monthly hanya bulan lepas + bulan ini (tiada sifar palsu); (F) BM; (G) 375px tiada skrol mendatar; (H) tetikus hover tak tukar nombor.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const OUTLETS = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
// 6 outlet × 230 hari = 1380 baris (lebih 1000: mesti berhalaman)
const ROWS = [];
for (let k = 0; k < 230; k++) {
  const d = addDays(TODAY, -k), n = Number(d.slice(8)) + Number(d.slice(5, 7));
  OUTLETS.forEach((o, j) => { const profit = (n % 13) * 10 + 20 + j, sales = profit * 2 + 10; ROWS.push({ transaction_date: d, outlet_id: o, profit, sales, money_out: sales - profit, bil_transaksi: 3 }); });
}
const sumOf = (from, to, k = 'profit') => ROWS.filter(r => r.transaction_date >= from && r.transaction_date <= to).reduce((a, r) => a + r[k], 0);
const big = v => fmt(v).replace('RM ', 'RM');   // kad besar: <small>RM</small><span>nombor</span>
const fmt = v => (v < 0 ? '−' : '') + 'RM ' + Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
const WS = 1, W0 = addDays(TODAY, -((dow(TODAY) - WS + 7) % 7));
const M0 = TODAY.slice(0, 8) + '01', PM0 = (() => { const [y, m] = TODAY.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); })();
async function open(browser, { lang = 'en', width = 1024, plan = 'business', ctx = null } = {}) {
  ctx = ctx || await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 1000 } });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); if (!localStorage.getItem('bp.lang')) localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], pages = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json(plan);
    if (p.endsWith('/rest/v1/daily_summary')) {
      let rows = ROWS.filter(r => q.getAll('transaction_date').every(v => v.startsWith('gte.') ? r.transaction_date >= v.slice(4) : v.startsWith('lte.') ? r.transaction_date <= v.slice(4) : true));
      if ((q.get('order') || '').startsWith('transaction_date')) rows = [...rows].sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
      const off = Number(q.get('offset') || 0), lim = Math.min(Number(q.get('limit') || 1000), 1000);   // PostgREST: maksimum 1000 baris
      pages.push(off);
      return json(rows.slice(off, off + lim));
    }
    const rows = { '/rest/v1/staff_profiles': { role: 'owner', outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
      '/rest/v1/outlets': OUTLETS.map(id => ({ id, name: 'Outlet ' + id, week_start: WS })) };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/utama');
  await page.waitForSelector('.h-svg .hit');
  await page.waitForTimeout(1100);   // biar animasi kira naik selesai
  return { page, errors, pages, ctx };
}
const txt = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim());
const range = async (page, k) => { await page.click(`[data-range="${k}"]`); await page.waitForFunction(k => document.querySelector(`[data-range="${k}"]`).classList.contains('on') && document.querySelector('#hPlot .h-svg'), k); };
const tap = async (page, i) => { await page.dispatchEvent(`.h-svg .hit[data-i="${i}"]`, 'click'); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();
  await check('A-D, H: Daily / Weekly / Monthly, tekan titik, ingat julat', async () => {
    const { page, errors, pages, ctx } = await open(browser);
    // A
    assert.ok(await page.$eval('[data-range="day"]', b => b.classList.contains('on')), 'A: Daily lalai');
    assert.equal(await txt(page, '#hLbl'), 'Net profit today');
    assert.equal(await txt(page, '#hBig'), big(sumOf(TODAY, TODAY)), 'A: hari ini');
    assert.equal(await page.locator('.h-svg .hit').count(), 7);
    const Y = addDays(TODAY, -1);
    await tap(page, 5);
    assert.match(await txt(page, '#hLbl'), /^Net profit · \w{3}, /, 'A: label semalam');
    assert.equal(await txt(page, '#hBig'), big(sumOf(Y, Y)), 'A: untung semalam');
    assert.ok((await txt(page, '#hMeta')).includes(`(${fmt(sumOf(addDays(Y, -1), addDays(Y, -1)))})`), 'A: banding hari sebelum');
    assert.equal(await txt(page, '#hSales'), big(sumOf(Y, Y, 'sales')), 'A: jualan ikut hari dipilih');
    assert.equal(await txt(page, '#hTx'), String(OUTLETS.length * 3), 'A: transaksi');
    assert.match(await txt(page, '.h-sales [data-per]'), /^· \w{3}$/, 'A: label tempoh pada kad');
    assert.ok(await page.$eval('.h-days span:nth-child(6)', e => e.classList.contains('on')), 'A: label bawah ditanda');
    assert.ok(await page.$eval('#hSalesFoot .h-mini i:nth-child(6)', e => e.classList.contains('on')), 'A: bar mini ditanda');
    // H: hover tetikus pratonton sahaja (nombor atas kekal semalam)
    await page.hover('.h-svg .hit[data-i="2"]');
    assert.equal(await txt(page, '#hBig'), big(sumOf(Y, Y)), 'H: hover tak tukar nombor');
    // B
    await range(page, 'week');
    assert.equal(await page.locator('.h-svg .hit').count(), 8, 'B: 8 minggu');
    assert.equal(await txt(page, '.h-days span:last-child'), 'This week');
    assert.equal(await txt(page, '#hLbl'), 'Net profit this week');
    assert.equal(await txt(page, '#hBig'), big(sumOf(W0, TODAY)), 'B: minggu ini setakat hari ini');
    assert.ok((await txt(page, '#hMeta')).includes(`vs last week (${fmt(sumOf(addDays(W0, -7), addDays(W0, -1)))})`), 'B: vs minggu lepas ' + await txt(page, '#hMeta'));
    assert.equal(await txt(page, '.h-sales [data-per]'), '· this week');
    await tap(page, 0);
    const w1 = addDays(W0, -49);
    assert.equal(await txt(page, '#hBig'), big(sumOf(w1, addDays(w1, 6))), 'B: minggu pertama');
    assert.ok((await txt(page, '#hMeta')).includes(fmt(sumOf(addDays(w1, -7), addDays(w1, -1)))), 'B: minggu pertama pun ada perbandingan');
    // C
    await range(page, 'month');
    assert.equal(await page.locator('.h-svg .hit').count(), 6, 'C: 6 bulan');
    assert.equal(await txt(page, '#hBig'), big(sumOf(M0, TODAY)), 'C: bulan ini');
    assert.ok((await txt(page, '#hMeta')).includes(`vs last month (${fmt(sumOf(PM0, addDays(M0, -1)))})`), 'C: vs bulan lepas');
    assert.ok(pages.filter(o => o === 1000).length >= 1, 'C: halaman kedua diminta (lebih 1000 baris) ' + pages.join(','));
    const total = await txt(page, '#hRoVal');
    const [y, m] = TODAY.split('-').map(Number), m5 = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
    assert.equal(total, `${fmt(sumOf(m5, TODAY))} total`, 'C: jumlah 6 bulan');
    // D
    await page.reload(); await page.waitForSelector('#hPlot .h-svg');
    assert.ok(await page.$eval('[data-range="month"]', b => b.classList.contains('on')), 'D: Monthly diingat');
    assert.equal(await txt(page, '#hLbl'), 'Net profit this month');
    await range(page, 'day');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('E: pakej Percuma: Monthly bulan lepas + bulan ini sahaja', async () => {
    const { page, errors, ctx } = await open(browser, { plan: 'free' });
    await range(page, 'month');
    assert.equal(await page.locator('.h-svg .hit').count(), 2);
    assert.equal(await txt(page, '#hBig'), big(sumOf(M0, TODAY)));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('F: BM', async () => {
    const { page, errors, ctx } = await open(browser, { lang: 'ms' });
    assert.equal(await txt(page, '[data-range="week"]'), 'Mingguan');
    await range(page, 'week');
    assert.equal(await txt(page, '#hLbl'), 'Untung bersih minggu ini');
    assert.match(await txt(page, '#hMeta'), /berbanding minggu lepas/);
    await tap(page, 3);
    assert.match(await txt(page, '#hLbl'), /^Untung bersih · /);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('G: 375px tiada skrol mendatar; label minggu tak bertindih', async () => {
    const { page, errors, ctx } = await open(browser, { width: 375 });
    await range(page, 'week'); await tap(page, 4); await page.waitForTimeout(1500);
    const m = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.h-days span')].filter(s => getComputedStyle(s).display !== 'none').map(s => s.getBoundingClientRect());
      let overlap = 0; for (let i = 1; i < r.length; i++) if (r[i].left < r[i - 1].right - 1) overlap++;
      return { over: document.documentElement.scrollWidth - innerWidth, overlap, shown: r.length };
    });
    assert.ok(m.over <= 1, 'G: skrol ' + JSON.stringify(m)); assert.equal(m.overlap, 0, 'G: label bertindih ' + JSON.stringify(m));
    await page.locator('.h-hero').screenshot({ path: '/tmp/claude-0/s/297697682838/scratchpad/home-week-375.png' });
    await range(page, 'day'); await tap(page, 5); await page.waitForTimeout(1500);
    assert.deepEqual(await page.$$eval('[data-range].on', e => e.map(x => x.dataset.range)), ['day'], 'G: hanya Daily menyala');
    await page.screenshot({ path: '/tmp/claude-0/s/297697682838/scratchpad/home-day-375.png', fullPage: false });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await browser.close();
})();
