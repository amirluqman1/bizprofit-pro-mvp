// Ujian slip gaji: paparan slip dalam app (View) + Download/Share PDF + sejarah slip setiap staff (permintaan pelanggan 7 Dis).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> JSPDF_JS=<jspdf 2.5.1 umd.min.js> NODE_PATH=/opt/node-tools/node_modules node tests/app-payslip-view.test.js
// Meliputi: (A) 1 combined slip dari kad ringkasan = slip gabungan dalam app + Download PDF; (B) View satu slip dibayar; (C) History pada kad:
// kumpul ikut bulan, slip gabungan bulan, draf; (D) History dari dialog Staff; (E) BM; (F) 375px tiada skrol mendatar; (G) PDF gagal dimuat = toast, dialog kekal.
// (Asal harness: tests/app-payroll-tabs.test.js) Ujian Payroll: tab ikut jenis gaji (Monthly / Weekly / Daily) + kad ringkasan staff mingguan dalam paparan bulan (permintaan pelanggan 7 Dis).
// PAPARAN SAHAJA: kiraan gaji tidak berubah. Playwright + Supabase palsu yang menapis seperti PostgREST.
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-payroll-tabs.test.js
// Meliputi: (A) tab hanya bila >1 jenis, Monthly dahulu, hanya staff bulanan; (B) Weekly = This week + Last week (baru), 1 staff = 1 kad;
// (C) Last week = julat minggu lepas; (D) Last month = SATU kad ringkasan setiap staff mingguan (slip dibayar/draf + hari belum masuk slip
// + anggaran), tiada kad kiraan bertindih, jumlah atas = jumlah ringkasan; (E) butang minggu buka minggu itu; (F) Daily; (G) Copy gabungan;
// (H) syarikat satu jenis = tiada tab; (I) BM; (J) manager; (K) 375px tiada skrol mendatar.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, JSPDF = process.env.JSPDF_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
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
async function open(browser, { role = 'owner', lang = 'en', width = 1024, emps = EMPS_ALL, noPdf = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.request().url().includes('jspdf')
    ? (noPdf ? r.abort() : r.fulfill({ path: JSPDF, contentType: 'application/javascript' }))
    : r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    const inIds = () => (q.get('employee_id') || '').replace(/^in\.\(|\)$/g, '').split(',').map(x => x.replace(/"/g, ''));
    const flt = (rows, col) => rows.filter(r => q.getAll(col).every(v => v.startsWith('gte.') ? r[col] >= v.slice(4) : v.startsWith('lte.') ? r[col] <= v.slice(4) : v.startsWith('eq.') ? r[col] === v.slice(3) : true));
    if (p.endsWith('/rest/v1/employees')) return json(emps);
    if (p.endsWith('/rest/v1/payroll')) {
      const base = (q.get('employee_id') || '').startsWith('eq.') ? flt(SLIPS, 'employee_id') : SLIPS.filter(s => inIds().includes(s.employee_id));
      return json(flt(flt(flt(base, 'period_start'), 'period_end'), 'status').sort((a, b) => (q.get('order') || '').includes('desc') ? b.period_start.localeCompare(a.period_start) : a.period_start.localeCompare(b.period_start)));
    }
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

const slipText = page => page.$$eval('#slipView .slip-doc', e => e.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
const setRange = async (page, from, to) => {
  await page.fill('#pyTo', to); await page.fill('#pyFrom', from); await page.dispatchEvent('#pyFrom', 'change'); await page.waitForTimeout(80); await loaded(page);
};
(async () => {
  const browser = await chromium.launch();
  await check('A-C: owner EN, slip gabungan, View, History', async () => {
    const { page, errors, ctx } = await open(browser);
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    // A
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-pdf]');
    await page.waitForSelector('#slipDialog[open] .slip-doc');
    const [combo] = await slipText(page);
    assert.match(combo, /PAYSLIP/); assert.match(combo, /3 payslips combined/, 'A: 3 slip'); assert.match(combo, /NET PAY RM 1,500\.00/, 'A: jumlah ' + combo);
    assert.match(combo, /\(unpaid\)/, 'A: draf ditanda unpaid'); assert.match(combo, /2 of 3 paid/, 'A: status');
    assert.equal(await page.locator('#pdfDialog[open]').count(), 0, 'A: tiada dialog PDF lama');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#slipDownload')]);
    assert.match(dl.suggestedFilename(), /^Payslip_Bala_Mingguan_.*_combined\.pdf$/, 'A: nama fail');
    await page.click('#slipDialog [data-close="slipDialog"]');
    // B: buka minggu W1 (slip dibayar) dan View
    await setRange(page, W1, addDays(W1, 6));
    const card = page.locator('[data-row]', { hasText: 'Bala Mingguan' });
    await card.locator('.slip-head').click();   // buka kad (tekan nama)
    await card.locator('[data-pdf]').click();
    await page.waitForSelector('#slipDialog[open] .slip-doc');
    const [one] = await slipText(page);
    assert.match(one, /Weekly wage \(\d(\.\d+)? weeks × RM 500\.00\)/, 'B: baris gaji ' + one); assert.match(one, /Status: Paid/, 'B: dibayar');
    await page.click('#slipDialog [data-close="slipDialog"]');
    // C: History
    await card.locator('[data-history]').click();
    await page.waitForSelector('#histDialog[open] .hist-row');
    assert.match(await page.textContent('#histTitle'), /Payslip history · Bala Mingguan/);
    const rows = await page.$$eval('#histList .hist-row', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    const lastMonthName = new Date(LM + 'T00:00:00').toLocaleDateString('en-MY', { month: 'short' });
    assert.match(rows[0], new RegExp(`Combined payslip ${lastMonthName} \\(3 slips\\) RM 1,500\\.00`), 'C: gabungan bulan ' + rows[0]);
    assert.equal(rows.length, 4, 'C: 1 gabungan + 3 slip');
    assert.match(rows[1], /Weekly payslip .* Draft RM 500\.00/, 'C: terbaru dahulu (draf) ' + rows[1]);
    assert.match(rows[3], /Weekly payslip .* Paid RM 500\.00/);
    await page.click('#histList [data-hist="0"]');
    await page.waitForFunction(() => document.querySelector('#slipView .slip-doc')?.textContent.includes('Draft (unpaid)'));
    await page.click('#slipDialog [data-close="slipDialog"]');
    await page.click('#histList [data-hist-combo="0"]');
    await page.waitForFunction(() => document.querySelector('#slipView .slip-doc')?.textContent.includes('combined'));
    const [hc] = await slipText(page);
    const first = new Date(W1 + 'T00:00:00').getDate();
    assert.match(hc, new RegExp(`PAYSLIP ${first} `), 'C: tempoh gabungan mula slip pertama ' + hc.slice(0, 120));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('D: History dari dialog Staff (termasuk staff tanpa slip)', async () => {
    const { page, errors, ctx } = await open(browser);
    await page.click('a[href="#/pekerja?t=pekerja"]'); await page.waitForSelector('#empList [data-edit]');
    await page.click('[data-edit="bala"]');
    assert.ok(await page.isVisible('#empHistory'), 'D: butang kelihatan');
    await page.click('#empHistory'); await page.waitForSelector('#histDialog[open] .hist-row');
    assert.equal(await page.locator('#histList [data-hist]').count(), 3);
    await page.click('#histDialog [data-close="histDialog"]'); await page.click('#empDialog [data-close="empDialog"]');
    await page.click('[data-edit="dina"]'); await page.click('#empHistory');
    await page.waitForFunction(() => /No payslips saved yet/.test(document.querySelector('#histList').textContent));
    await page.click('#histDialog [data-close="histDialog"]'); await page.click('#empDialog [data-close="empDialog"]');
    await page.click('#empAdd'); assert.ok(await page.isHidden('#empHistory'), 'D: tiada untuk staff baru');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('E: BM', async () => {
    const { page, errors, ctx } = await open(browser, { lang: 'ms' });
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-history]'); await page.waitForSelector('#histDialog[open] .hist-row');
    const txt = (await page.textContent('#histList')).replace(/\s+/g, ' ');
    assert.match(txt, /Slip gabungan .* \(3 slip\)/, txt); assert.match(txt, /Slip mingguan/); assert.match(txt, /Dibayar/);
    assert.match(await page.textContent('#histTitle'), /Sejarah slip gaji/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('F: 375px slip dan sejarah muat skrin', async () => {
    const { page, errors, ctx } = await open(browser, { width: 375 });
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-pdf]'); await page.waitForSelector('#slipDialog[open] .slip-doc');
    const m = await page.evaluate(() => { const v = document.querySelector('#slipView'), d = document.querySelector('#slipDialog').getBoundingClientRect(); return { over: v.scrollWidth - v.clientWidth, right: d.right, vw: innerWidth }; });
    assert.ok(m.over <= 1 && m.right <= m.vw, 'F: ' + JSON.stringify(m));
    await page.screenshot({ path: '/tmp/claude-0/s/297697682838/scratchpad/slip-375.png' });
    await page.click('#slipDialog [data-close="slipDialog"]');
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-history]'); await page.waitForSelector('#histDialog[open] .hist-row');
    const o2 = await page.evaluate(() => { const v = document.querySelector('#histDialog'); return v.scrollWidth - v.clientWidth; });
    assert.ok(o2 <= 1, 'F: sejarah ' + o2);
    await page.screenshot({ path: '/tmp/claude-0/s/297697682838/scratchpad/hist-375.png' });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await check('G: jsPDF gagal dimuat = toast, slip dalam app tetap dipapar', async () => {
    const { page, errors, ctx } = await open(browser, { noPdf: true });
    await click(page, '[data-paytab="mingguan"]'); await click(page, '[data-preset="bulan_lepas"]');
    await exp(page, '[data-sum="0"]'); await page.click('[data-sum="0"] [data-sum-pdf]'); await page.waitForSelector('#slipDialog[open] .slip-doc');
    await page.waitForSelector('#toast:not([hidden])');
    assert.match(await page.textContent('#toast'), /Could not create the PDF/);
    assert.equal(await page.locator('#slipDialog[open]').count(), 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await browser.close();
})();
