// Ujian Report: tekan bar graf = SEMUA bahagian (sorotan, ringkasan untung, outlet, perbelanjaan ikut kategori, jualan ikut kaedah bayaran,
// teks Share) ikut tempoh bar itu; tekan sekali lagi / "Back to" = seluruh tempoh (7 Dis).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-report-focus.test.js
// Meliputi: (A) Last month: lalai seluruh bulan; bar 1–7 = jumlah 1–7 sahaja + banding 7 hari sebelum; tekan semula kembali; butang Back to;
// (B) Daily: bar hari dipilih ditanda; tekan semalam = semalam; (C) This year: bar bulan = banding bulan sebelum; (D) tekan dua bar laju = hanya yang
// terakhir dipapar; (E) Share ikut fokus; (F) BM; (G) 375px tiada skrol mendatar; (H) bar hari depan tak tukar laporan.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const TX = [], SUM = [];
let id = 1;
for (let k = 0; k < 420; k++) {
  const d = addDays(TODAY, -k), n = Number(d.slice(8));
  ['o1', 'o2'].forEach((o, j) => {
    const cash = 100 + n + j, qr = 50 + 2 * n, ing = 40 + n, ven = n % 2 ? 25 : 0;
    TX.push({ id: id++, transaction_date: d, outlet_id: o, type: 'In', category: 'Sales', amount: cash, payment_method: 'Cash', description: '' });
    TX.push({ id: id++, transaction_date: d, outlet_id: o, type: 'In', category: 'Sales', amount: qr, payment_method: 'DuitNow QR', description: '' });
    TX.push({ id: id++, transaction_date: d, outlet_id: o, type: 'Out', category: 'Ingredients', amount: ing, payment_method: 'Cash', description: '' });
    if (ven) TX.push({ id: id++, transaction_date: d, outlet_id: o, type: 'Out', category: 'Vendor', amount: ven, payment_method: 'Cash', description: '' });
    SUM.push({ transaction_date: d, outlet_id: o, money_in: cash + qr, sales: cash + qr, money_out: ing + ven, profit: cash + qr - ing - ven, bil_transaksi: ven ? 4 : 3 });
  });
}
const CATS = [{ name: 'Sales', type: 'In', counts_in_profit: true, is_sales: true }, { name: 'Ingredients', type: 'Out', counts_in_profit: true, is_sales: false }, { name: 'Vendor', type: 'Out', counts_in_profit: true, is_sales: false }];
const sumBy = (rows, from, to, k) => rows.filter(r => r.transaction_date >= from && r.transaction_date <= to).reduce((a, r) => a + r[k], 0);
const fmt = v => (v < 0 ? '−' : '') + 'RM ' + Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const endOfMonth = iso => { const [y, m] = iso.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const LM = (() => { const [y, m] = TODAY.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); })();

async function open(browser, { lang = 'en', width = 1024 } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); delete navigator.share; Object.defineProperty(navigator, 'share', { value: undefined }); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  const slow = { on: false };
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    const range = rows => rows.filter(r => q.getAll('transaction_date').every(v => v.startsWith('gte.') ? r.transaction_date >= v.slice(4) : v.startsWith('lte.') ? r.transaction_date <= v.slice(4) : true));
    const page2 = rows => { const off = Number(q.get('offset') || 0), lim = Math.min(Number(q.get('limit') || 1000), 1000); return rows.slice(off, off + lim); };
    if (p.endsWith('/rest/v1/daily_summary')) return json(page2(range(SUM)));
    if (p.endsWith('/rest/v1/transactions')) {
      const lo = (q.getAll('transaction_date').find(v => v.startsWith('gte.')) || '').slice(4);
      if (slow.on && lo === slow.from) await new Promise(r => setTimeout(r, 700));   // jawapan lambat untuk bar pertama (ujian D)
      return json(page2(range(TX)));
    }
    if (p.endsWith('/rest/v1/categories')) return json(CATS);
    const rows = { '/rest/v1/staff_profiles': { role: 'owner', outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }, { id: 'o2', name: 'Outlet B', week_start: 1 }] };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/laporan');
  await loaded(page);
  return { page, errors, ctx, slow };
}
const loaded = page => page.waitForFunction(() => document.querySelector('#repBrk .panel') && !document.querySelector('.rep-loading'), null, { timeout: 10000 });
const preset = async (page, k) => { await page.click('#repPick'); await page.click(`[data-preset="${k}"]`); await page.waitForTimeout(50); await loaded(page); };
const bar = async (page, i) => { await page.click(`#repChart .bar-group[data-i="${i}"]`); await page.waitForTimeout(30); await loaded(page); };
const txt = (page, sel) => page.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim());
const payTotal = page => txt(page, '#repBrk .panel:nth-child(2) .ph .sub');
const expTotal = page => txt(page, '#repBrk .panel:nth-child(1) .ph .sub');
const pressed = page => page.$$eval('#repChart .bar-group[aria-pressed="true"]', e => e.map(x => x.dataset.i));
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };
const sales = (f, t) => sumBy(SUM, f, t, 'sales'), outs = (f, t) => sumBy(SUM, f, t, 'money_out'), prof = (f, t) => sumBy(SUM, f, t, 'profit');

(async () => {
  const browser = await chromium.launch();
  await check('A, D, E, H: Last month, bar minggu, kembali, laju, Share', async () => {
    const { page, errors, ctx, slow } = await open(browser);
    await preset(page, 'lastmonth');
    const LE = endOfMonth(LM);
    assert.ok(await page.isHidden('#repFocus'), 'A: tiada jalur fokus');
    assert.deepEqual(await pressed(page), [], 'A: tiada bar ditanda');
    assert.equal(await payTotal(page), fmt(sales(LM, LE)), 'A: bayaran seluruh bulan');
    // bar 0 = 1–7
    const W1 = addDays(LM, 6);
    await bar(page, 0);
    assert.deepEqual(await pressed(page), ['0']);
    assert.ok(await page.isVisible('#repFocus'), 'A: jalur fokus');
    assert.match(await txt(page, '#repFocus'), /Showing .*Back to/);
    assert.equal(await payTotal(page), fmt(sales(LM, W1)), 'A: jualan ikut kaedah bayaran = 1–7');
    assert.equal(await expTotal(page), fmt(outs(LM, W1)), 'A: perbelanjaan = 1–7');
    const sum = await txt(page, '#repSum');
    assert.ok(sum.includes(fmt(prof(LM, W1))), 'A: ringkasan untung = 1–7 ' + sum);
    assert.match(await txt(page, '#repIns'), /vs previous 7 days/, 'A: banding 7 hari sebelum');
    assert.ok((await txt(page, '#repIns')).includes(fmt(prof(addDays(LM, -7), addDays(LM, -1)))), 'A: untung 7 hari sebelum');
    assert.match(await txt(page, '#repOutlets'), /Outlet A.*Outlet B/, 'A: jadual outlet ada');
    assert.ok((await txt(page, '#repOutlets tfoot')).includes(fmt(sales(LM, W1)).replace('RM ', '')), 'A: jadual outlet ikut fokus');
    // E: Share ikut fokus
    await page.click('#repShare'); await page.waitForTimeout(150);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(clip.includes(`Profit: ${fmt(prof(LM, W1))}`), 'E: share ikut bar ' + clip);
    // tekan semula = kembali
    await bar(page, 0);
    assert.ok(await page.isHidden('#repFocus')); assert.deepEqual(await pressed(page), []);
    assert.equal(await payTotal(page), fmt(sales(LM, LE)), 'A: kembali seluruh bulan');
    // butang Back to
    await bar(page, 2); await page.click('#repWhole'); await loaded(page);
    assert.equal(await payTotal(page), fmt(sales(LM, LE)), 'A: Back to');
    // D: bar 1 lambat, bar 3 terus: hasil akhir = bar 3
    slow.on = true; slow.from = addDays(LM, 7);
    await page.click('#repChart .bar-group[data-i="1"]'); await page.click('#repChart .bar-group[data-i="3"]');
    await page.waitForTimeout(1000); await loaded(page);
    const b3 = await page.$eval('#repChart .bar-group[data-i="3"]', b => b.dataset.text);
    assert.deepEqual(await pressed(page), ['3']);
    const f3 = addDays(LM, 21), t3 = addDays(LM, 27) < LE ? addDays(LM, 27) : LE;
    assert.equal(await payTotal(page), fmt(sales(f3, t3)), 'D: hanya bar terakhir ' + b3);
    slow.on = false;
    assert.deepEqual(errors, []);
    // H: bar hari depan (This week, hari selepas hari ini) tak tukar laporan
    await preset(page, 'thisweek');
    const fut = await page.$$eval('#repChart .bar-group', (bs, td) => bs.findIndex(b => !/In RM/.test(b.dataset.text)), TODAY);
    if (fut >= 0) {
      const before = await payTotal(page);
      await page.click(`#repChart .bar-group[data-i="${fut}"]`); await page.waitForTimeout(100);
      assert.ok(await page.isHidden('#repFocus'), 'H: hari depan tiada fokus'); assert.equal(await payTotal(page), before);
      assert.match(await txt(page, '#repDetail'), /No data yet/);
    }
    await ctx.close();
  });
  await check('B: Daily: bar hari ini ditanda; tekan semalam', async () => {
    const { page, errors, ctx } = await open(browser);
    assert.deepEqual(await pressed(page), ['6'], 'B: hari ini ditanda');
    assert.ok(await page.isHidden('#repFocus'));
    const Y = addDays(TODAY, -1);
    await bar(page, 5);
    assert.equal(await payTotal(page), fmt(sales(Y, Y)), 'B: semalam');
    assert.match(await txt(page, '#repIns'), /vs previous day/);
    await bar(page, 6);
    assert.ok(await page.isHidden('#repFocus'), 'B: hari ini = seluruh tempoh');
    assert.equal(await payTotal(page), fmt(sales(TODAY, TODAY)));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('C: This year: bar bulan = banding bulan sebelum', async () => {
    const { page, errors, ctx } = await open(browser);
    await preset(page, 'thisyear');
    const m = Number(TODAY.slice(5, 7));
    if (m >= 2) {
      const i = m - 2, f = `${TODAY.slice(0, 4)}-${String(m - 1).padStart(2, '0')}-01`, e = endOfMonth(f);
      await bar(page, i);
      assert.equal(await payTotal(page), fmt(sales(f, e)), 'C: bulan lepas');
      assert.match(await txt(page, '#repIns'), /vs previous month/);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('I: bar Masuk dipecah ikut kaedah bayaran, bar Keluar ikut kategori (angka sama dengan data)', async () => {
    const { page, errors, ctx } = await open(browser);
    await preset(page, 'lastmonth');
    await page.waitForFunction(() => document.querySelector('#repSegLeg')?.textContent.trim(), null, { timeout: 8000 });
    const leg = await txt(page, '#repSegLeg');
    assert.match(leg, /In .*Cash.*DuitNow QR/, 'I: legenda Masuk ikut kaedah bayaran ' + leg);
    assert.match(leg, /Out .*Ingredients.*Vendor/, 'I: legenda Keluar ikut kategori ' + leg);
    const bg = await page.$eval('#repChart .bar-group[data-i="0"] .bar.in', e => e.style.background);
    assert.match(bg, /linear-gradient\(to top.* 0%.*100%\)/, 'I: gradien berhenti 0%..100%: ' + bg);
    const bgOut = await page.$eval('#repChart .bar-group[data-i="0"] .bar.out', e => e.style.background);
    assert.match(bgOut, /linear-gradient\(to top/, 'I: bar Keluar bergradien');
    // peratus dalam butiran bar 0 (1–7 bulan lepas) = dikira terus daripada TX
    const W1 = addDays(LM, 6), inW = TX.filter(r => r.transaction_date >= LM && r.transaction_date <= W1);
    const share = (type, key) => { const m = new Map(); inW.filter(r => r.type === type).forEach(r => m.set(r[key], (m.get(r[key]) || 0) + Math.round(r.amount * 100))); const tot = [...m.values()].reduce((a, b) => a + b, 0); return [...m].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${(c / tot * 100).toFixed(0)}%`).join(', '); };
    await page.click('#repChart .bar-group[data-i="0"]'); await page.waitForTimeout(100); await loaded(page);
    const detail = await txt(page, '#repDetail');
    assert.ok(detail.includes('In: ' + share('In', 'payment_method')), 'I: peratus kaedah bayaran: ' + detail + ' != ' + share('In', 'payment_method'));
    assert.ok(detail.includes('Out: ' + share('Out', 'category')), 'I: peratus kategori: ' + detail + ' != ' + share('Out', 'category'));
    if (process.env.SHOT) { await page.setViewportSize({ width: 375, height: 900 }); await page.waitForTimeout(300); await page.$eval('#repChart', e => e.scrollIntoView({ block: 'center' })); await page.screenshot({ path: process.env.SHOT }); }
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('F, G: BM + 375px', async () => {
    const { page, errors, ctx } = await open(browser, { lang: 'ms', width: 375 });
    await preset(page, 'lastmonth'); await bar(page, 1);
    assert.match(await txt(page, '#repFocus'), /Paparan .*Kembali ke/);
    // Nama kategori ialah data pengguna: papar seperti di Rekod, jangan bercampur (dulu hanya Ingredients jadi "Bahan")
    const names = await page.$$eval('#repBrk .panel:nth-child(1) .brk .t', es => es.map(e => e.textContent.trim()));
    assert.ok(names.includes('Ingredients') && !names.includes('Bahan'), 'H: nama kategori tak diterjemah separuh: ' + names);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 1, 'G: skrol ' + over);
    await page.$eval('#repFocus', e => e.scrollIntoView());
    await page.screenshot({ path: '/tmp/claude-0/s/297697682838/scratchpad/report-375.png', fullPage: true });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await browser.close();
})();
