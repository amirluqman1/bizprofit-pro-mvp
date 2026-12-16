// Ujian Payroll: tab ikut jenis gaji (Monthly / Weekly / Daily) + kad ringkasan staff mingguan dalam paparan bulan (permintaan pelanggan 7 Dis).
// PAPARAN SAHAJA: kiraan gaji tidak berubah. Playwright + Supabase palsu yang menapis seperti PostgREST.
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-payroll-tabs.test.js
// Meliputi: (A) tab hanya bila >1 jenis, Monthly dahulu, hanya staff bulanan; (B) Weekly = This week + Last week (baru), 1 staff = 1 kad;
// (C) Last week = julat minggu lepas; (D) Last month = SATU kad ringkasan setiap staff mingguan (slip dibayar/draf + hari belum masuk slip
// + anggaran), tiada kad kiraan bertindih, jumlah atas = jumlah ringkasan; (E) butang minggu buka minggu itu; (F) Daily; (G) Copy gabungan;
// (H) syarikat satu jenis = tiada tab; (I) BM; (J) manager; (K) 375px tiada skrol mendatar.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
const monday = iso => addDays(iso, -((dow(iso) + 6) % 7));          // week_start = 1 (Isnin)
const THIS_WK = monday(TODAY), LAST_WK = addDays(THIS_WK, -7);
const LM_END = addDays(TODAY.slice(0, 7) + '-01', -1), LM = LM_END.slice(0, 7) + '-01';   // bulan lepas
const DAYS_LM = Number(LM_END.slice(-2));
const W1 = dow(LM) === 1 ? LM : monday(addDays(LM, 7));             // Isnin pertama bulan lepas
const slip = (id, emp, from, status, net) => ({ id, employee_id: emp, period_start: from, period_end: addDays(from, 6), status, pay_type: 'mingguan', rate: 500, ot_rate: 10,
  days_worked: 6, ot_hours: 0, base_amount: net, ot_amount: 0, allowance: 0, deduction: 0, absent_days: 0, absent_deduction: 0, advance_deduction: 0, net_amount: net,
  note: null, paid_at: status === 'dibayar' ? addDays(from, 7) + 'T10:00:00Z' : null });
const SLIPS = [slip('p1', 'bala', W1, 'dibayar', 500), slip('p2', 'bala', addDays(W1, 7), 'dibayar', 500), slip('p3', 'bala', addDays(W1, 14), 'draf', 500)];
const FREE_DAY = addDays(W1, 21) <= LM_END ? addDays(W1, 21) : addDays(W1, -1);   // hari bulan lepas yang tiada slip
const ATT = [{ employee_id: 'bala', work_date: FREE_DAY, status: 'hadir', ot_hours: 2 }];
const EMPS_ALL = [
  { id: 'ali', outlet_id: 'o1', name: 'Ali Bulanan', pay_type: 'bulanan', rate: 2000, ot_rate: 0, is_manager: false, active: true, absent_rule: 'penuh' },
  { id: 'bala', outlet_id: 'o1', name: 'Bala Mingguan', pay_type: 'mingguan', rate: 500, ot_rate: 10, is_manager: false, active: true, absent_rule: 'penuh' },
  { id: 'chong', outlet_id: 'o1', name: 'Chong Mingguan', pay_type: 'mingguan', rate: 400, ot_rate: 0, is_manager: false, active: true, absent_rule: 'penuh' },
  { id: 'dina', outlet_id: 'o1', name: 'Dina Harian', pay_type: 'harian', rate: 80, ot_rate: 0, is_manager: false, active: true, absent_rule: 'penuh' }
];
const rdiv = (a, b) => Number((2n * BigInt(a) + BigInt(b)) / (2n * BigInt(b)));
const weekly = (days, rateC) => rdiv(BigInt(rdiv(days * 100, 7)) * BigInt(rateC), 100);   // sen
async function open(browser, { role = 'owner', lang = 'en', width = 1024, emps = EMPS_ALL } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    const inIds = () => (q.get('employee_id') || '').replace(/^in\.\(|\)$/g, '').split(',').map(x => x.replace(/"/g, ''));
    const flt = (rows, col) => rows.filter(r => q.getAll(col).every(v => v.startsWith('gte.') ? r[col] >= v.slice(4) : v.startsWith('lte.') ? r[col] <= v.slice(4) : v.startsWith('eq.') ? r[col] === v.slice(3) : true));
    if (p.endsWith('/rest/v1/employees')) return json(emps);
    if (p.endsWith('/rest/v1/payroll')) return json(flt(flt(flt(SLIPS.filter(s => inIds().includes(s.employee_id)), 'period_start'), 'period_end'), 'status'));
    if (p.endsWith('/rest/v1/attendance')) return json(flt(ATT.filter(a => inIds().includes(a.employee_id)), 'work_date'));
    const rows = {
      '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }]
    };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/pekerja?t=gaji');
  await page.click('[data-pyall]');   // Payroll kini mula dengan senarai nama; ujian ini periksa paparan semua staf
  await loaded(page);
  return { ctx, page, errors };
}
const loaded = page => page.waitForFunction(() => document.querySelector('#pyList') && !document.querySelector('#pyList .skel'), null, { timeout: 10000 });
const names = page => page.$$eval('#pyList .card .emp-head b:first-child', e => e.map(x => x.textContent.trim()));
const presets = page => page.$$eval('[data-preset]', e => e.map(x => x.textContent.trim()));
const exp = async (page, sel) => { const h = page.locator(sel + ' .slip-head'); if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click(); };   // kad Payroll kini tertutup: tekan nama untuk buka
const click = async (page, sel) => { await page.click(sel); await page.waitForTimeout(50); await loaded(page); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();
  await check('A-G: owner EN, tab, Weekly minggu, Last month ringkasan, butang minggu, Daily, Copy', async () => {
    const { page, errors, ctx } = await open(browser);
    // A
    assert.deepEqual(await page.$$eval('[data-paytab]', e => e.map(x => x.dataset.paytab)), ['bulanan', 'mingguan', 'harian'], 'A: 3 tab');
    assert.equal(await page.getAttribute('[data-paytab="bulanan"]', 'aria-selected'), 'true', 'A: Monthly dahulu');
    assert.deepEqual(await names(page), ['Ali Bulanan'], 'A: staff bulanan sahaja');
    assert.deepEqual(await presets(page), ['This month', 'Last month', 'This week'], 'A: pratetap Monthly kekal');
    // B
    await click(page, '[data-paytab="mingguan"]');
    assert.deepEqual(await presets(page), ['This week', 'Last week', 'This month', 'Last month'], 'B: pratetap Weekly');
    assert.ok(await page.$eval('[data-preset="minggu_ini"]', b => b.classList.contains('on')), 'B: This week dipilih');
    assert.equal(await page.inputValue('#pyFrom'), THIS_WK); assert.equal(await page.inputValue('#pyTo'), addDays(THIS_WK, 6));
    assert.deepEqual(await names(page), ['Bala Mingguan', 'Chong Mingguan'], 'B: 1 staff = 1 kad');
    assert.equal(await page.locator('[data-sum]').count(), 0, 'B: tiada ringkasan dalam paparan minggu');
    // C
    await click(page, '[data-preset="minggu_lepas"]');
    assert.equal(await page.inputValue('#pyFrom'), LAST_WK, 'C: Last week dari'); assert.equal(await page.inputValue('#pyTo'), addDays(LAST_WK, 6), 'C: Last week hingga');
    // D
    await click(page, '[data-preset="bulan_lepas"]');
    assert.equal(await page.locator('[data-row]').count(), 0, 'D: tiada kad kiraan bertindih');
    assert.equal(await page.locator('.combo-bar').count(), 0, 'D: tiada bar gabungan lama');
    assert.deepEqual(await names(page), ['Bala Mingguan', 'Chong Mingguan'], 'D: satu kad ringkasan setiap staff');
    const bala = (await page.textContent('[data-sum="0"]')).replace(/\s+/g, ' ');
    const freeB = DAYS_LM - 21;
    assert.match(bala, new RegExp(`3 weekly payslips · 2 paid · 1 draft · ${freeB} days? not paid yet`), 'D: baris ringkasan ' + bala);
    assert.equal((bala.match(/Paid/g) || []).length, 2, 'D: 2 pil Paid');
    const estB = weekly(freeB, 50000) + 2000;           // OT 2 jam × RM10
    const fmt = c => 'RM ' + (c / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    assert.ok(bala.includes('≈ ' + fmt(estB)), `D: anggaran Bala ${fmt(estB)} :: ${bala}`);
    assert.ok(bala.includes(fmt(150000 + estB)), 'D: jumlah kad = 3 slip + anggaran');
    const estC = weekly(DAYS_LM, 40000);
    const chong = (await page.textContent('[data-sum="1"]')).replace(/\s+/g, ' ');
    assert.match(chong, new RegExp(`: ${DAYS_LM} days not paid yet`), 'D: Chong ' + chong);
    assert.equal(await page.locator('[data-sum="1"] [data-sum-pdf]').count(), 0, 'D: tiada slip = tiada butang gabungan');
    assert.ok((await page.textContent('#pyTotal')).includes(fmt(150000 + estB + estC)), 'D: jumlah atas');
    assert.ok((await page.textContent('#pyPaid')).includes('Paid ' + fmt(100000)), 'D: dibayar');
    // G: Copy gabungan (slip sahaja)
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-copy]'); await page.waitForTimeout(200);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clip, /3 payslips combined/, 'G: 3 slip digabung'); assert.match(clip, /TOTAL: RM 1,500\.00/, 'G: jumlah slip');
    // E: butang minggu
    const wk = await page.getAttribute('[data-sum="0"] [data-week]', 'data-week');
    await exp(page, '[data-sum="0"]'); await click(page, '[data-sum="0"] [data-week]');
    assert.equal(await page.inputValue('#pyFrom'), wk, 'E: buka minggu'); assert.equal(await page.inputValue('#pyTo'), addDays(wk, 6));
    assert.ok(await page.locator('[data-row]').count() >= 1, 'E: kad kiraan minggu');
    // F
    await click(page, '[data-paytab="harian"]');
    assert.deepEqual(await names(page), ['Dina Harian'], 'F: Daily');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('H: syarikat satu jenis (mingguan sahaja) = tiada tab, pratetap Weekly', async () => {
    const { page, errors, ctx } = await open(browser, { emps: EMPS_ALL.filter(e => e.pay_type === 'mingguan') });
    assert.equal(await page.locator('[data-paytab]').count(), 0);
    assert.deepEqual(await presets(page), ['This week', 'Last week', 'This month', 'Last month']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('I: BM', async () => {
    const { page, errors, ctx } = await open(browser, { lang: 'ms' });
    assert.equal((await page.textContent('[data-paytab="bulanan"]')).replace(/\d+/, '').trim(), 'Bulanan');
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    const txt = (await page.textContent('[data-sum="0"]')).replace(/\s+/g, ' ');
    assert.match(txt, /3 slip mingguan · 2 dibayar · 1 draf · \d+ hari belum dibayar/, txt);
    assert.match(txt, /Bayar staff mingguan dari paparan minggu/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('J: manager nampak tab sama (draf sahaja, tiada Pay)', async () => {
    const { page, errors, ctx } = await open(browser, { role: 'manager' });
    await click(page, '[data-paytab="mingguan"]');
    assert.equal(await page.locator('[data-pay]').count(), 0);
    assert.ok(await page.locator('[data-draft]').count() >= 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('K: 375px tiada skrol mendatar (tab + ringkasan)', async () => {
    const { page, errors, ctx } = await open(browser, { width: 375 });
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 1, 'K: skrol ' + over);
    await page.screenshot({ path: process.env.SHOT || '/tmp/claude-0/s/297697682838/scratchpad/payroll-375.png', fullPage: true });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await browser.close();
})();
