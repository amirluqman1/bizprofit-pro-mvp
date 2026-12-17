// Ujian Payroll: senarai nama dahulu, tekan nama = skrin staff itu sahaja. PAPARAN SAHAJA: kiraan tak berubah (disahkan berasingan: banding kod lama vs baru).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-payroll-names.test.js
// Meliputi: (A) mula dengan senarai nama sahaja (tiada tab/tarikh/jumlah/PDF), staf tak aktif disorok; (B) tekan nama = kad staf itu sahaja, terbuka terus, tempoh ikut jenis gaji,
// tarikh di bawah "Custom dates"; (C) tukar tempoh kekal pada staf itu; (D) mingguan: ringkasan bulan lepas; (E) Advance pra-pilih staf itu; (F) bayar kekal dalam skrin staf;
// (G) Back + "All staff overview"; (H) keluar Payroll dan masuk semula = senarai nama; (I) manager; (J) BM; (K) 375px.
const { chromium } = require('playwright');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const ROLE = process.env.ROLE || 'owner';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const dow = i => new Date(i + 'T00:00:00Z').getUTCDay(), monday = i => addDays(i, -((dow(i) + 6) % 7));
const M1 = TODAY.slice(0, 7) + '-01', LMEND = addDays(M1, -1), LM1 = LMEND.slice(0, 7) + '-01';
const mk = (id, name, pay_type, rate, ot_rate, extra = {}) => ({ id, outlet_id: 'o1', name, pay_type, rate, ot_rate, is_manager: false, active: true, absent_rule: 'penuh', absent_workdays: null, absent_amount: null, position: null, phone: null, ...extra });
const EMPS = [
  mk('ali', 'Ali Bulanan', 'bulanan', 2000, 10), mk('zul', 'Zul Bulanan Pro-rata', 'bulanan', 1850.5, 8.25, { absent_rule: 'ikut_hari', absent_workdays: 26 }),
  mk('bala', 'Bala Mingguan', 'mingguan', 500, 10), mk('chong', 'Chong Mingguan', 'mingguan', 433.33, 0, { absent_rule: 'ikut_hari', absent_workdays: 6 }),
  mk('dina', 'Dina Harian', 'harian', 80, 12.5), mk('emy', 'Emy Harian', 'harian', 65.75, 0), mk('farid', 'Farid Tak Aktif', 'harian', 70, 0, { active: false })
];
const ATT = [];
const ST = ['hadir', 'hadir', 'hadir', 'separuh', 'cuti', 'tidak_hadir', 'hadir'];
for (const e of EMPS) for (let d = LM1, i = 0; d <= addDays(TODAY, 0); d = addDays(d, 1), i++) { const st = ST[(i + e.id.length) % ST.length]; ATT.push({ employee_id: e.id, work_date: d, status: st, ot_hours: st === 'hadir' && i % 5 === 0 ? 1.5 : 0 }); }
const W1 = monday(addDays(LM1, 7));
const slip = (id, emp, from, to, status, net, type = 'mingguan', extra = {}) => ({ id, employee_id: emp, period_start: from, period_end: to, status, pay_type: type, rate: 500, ot_rate: 10, days_worked: 6, ot_hours: 0, base_amount: net, ot_amount: 0, allowance: 0, deduction: 0, absent_days: 0, absent_deduction: 0, advance_deduction: 0, net_amount: net, note: null, paid_at: status === 'dibayar' ? to + 'T10:00:00Z' : null, ...extra });
const SLIPS = [slip('p1', 'bala', W1, addDays(W1, 6), 'dibayar', 500), slip('p2', 'bala', addDays(W1, 7), addDays(W1, 13), 'dibayar', 500, 'mingguan', { advance_deduction: 50, net_amount: 450 }), slip('p3', 'bala', addDays(W1, 14), addDays(W1, 20), 'draf', 500),
  slip('p4', 'ali', LM1, LMEND, 'dibayar', 2000, 'bulanan', { allowance: 100, deduction: 20, note: 'bonus', net_amount: 2080 }), slip('p5', 'dina', monday(addDays(TODAY, -7)), addDays(monday(addDays(TODAY, -7)), 6), 'draf', 400, 'harian')];
const ADV = [{ employee_id: 'ali', amount: 300, advance_date: addDays(M1, 3), note: 'raya', created_at: M1 + 'T01:00:00Z' }, { employee_id: 'dina', amount: 50.5, advance_date: addDays(M1, 5), note: null, created_at: M1 + 'T02:00:00Z' }, { employee_id: 'bala', amount: 200, advance_date: addDays(LM1, 4), note: null, created_at: LM1 + 'T02:00:00Z' }];
const match = (row, k, v) => { if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')).includes(String(row[k])); if (v.startsWith('eq.')) return String(row[k]) === v.slice(3); if (v.startsWith('gte.')) return row[k] >= v.slice(4); if (v.startsWith('lte.')) return row[k] <= v.slice(4); return true; };
const norm = s => s.replace(/\s+/g, ' ').trim();
const assert = require('node:assert/strict');
async function open(browser, { role = 'owner', lang = 'en' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 375, height: 800 } });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], sent = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' })); await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (b, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pay_payroll')) { sent.push('pay'); return json(null); }
    if (req.method() !== 'GET' && p.endsWith('/rest/v1/payroll')) { sent.push('draft'); return json(one ? { id: 'newid' } : [{ id: 'newid' }]); }
    const table = rows => { let r = rows; for (const [k, v] of q.entries()) if (!['select', 'order', 'limit'].includes(k)) r = r.filter(x => match(x, k, v)); return json(one ? r[0] ?? null : r); };
    if (p.endsWith('/rest/v1/employees')) return table(EMPS); if (p.endsWith('/rest/v1/payroll')) return table(SLIPS); if (p.endsWith('/rest/v1/attendance')) return table(ATT);
    if (p.endsWith('/rest/v1/salary_advances')) return table(ADV); if (p.endsWith('/rest/v1/payment_methods')) return json([{ name: 'Cash' }]);
    const rows = { '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food', reg_no: 'X' }, '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }] };
    const hit = rows[p]; if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  const loaded = () => page.waitForFunction(() => document.querySelector('#pyList') && !document.querySelector('#pyList .skel'), null, { timeout: 15000 });
  await page.goto(BASE + '/app/#/pekerja?t=gaji'); await page.waitForSelector('[data-pyall]');
  return { ctx, page, errors, sent, loaded };
}
// Tambah satu item elaun/potongan dalam kad payroll (editor item Fasa 44).
const addItem = async (page, row, label, kind, amt) => {
  await page.click(`#pyList [data-row="${row}"] [data-iadd]`);
  const r = page.locator(`#pyList [data-row="${row}"] [data-item]`).last();
  await r.locator('[data-ilabel]').fill(label); await r.locator('[data-ikind]').selectOption(kind); await r.locator('[data-iamt]').fill(amt);
};
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };
const expanded = page => page.$$eval('#pyList .slip-head', hs => hs.map(h => h.getAttribute('aria-expanded') === 'true'));
const bodyHidden = page => page.$$eval('#pyList .slip-body', bs => bs.map(b => b.hidden));
const headNet = (page, i) => page.textContent(`#pyList [data-row="${i}"] [data-net-head]`);
const bodyNet = (page, i) => page.textContent(`#pyList [data-row="${i}"] [data-net]`);

(async () => {
  const browser = await chromium.launch();
  const names = page => page.$$eval('[data-pyemp]', b => b.map(x => x.querySelector('span').childNodes[0].textContent.trim()));
  const pick = async (page, loaded, id) => { await page.evaluate(() => document.querySelector('.py-inactive')?.setAttribute('open', '')); await page.click(`[data-pyemp="${id}"]`); await loaded(); };
  await check('A: senarai nama sahaja, tiada tab / tarikh / jumlah / PDF; staf tak aktif disorok', async () => {
    const { page, errors, ctx } = await open(browser);
    assert.deepEqual(await names(page), ['Ali Bulanan', 'Bala Mingguan', 'Chong Mingguan', 'Dina Harian', 'Emy Harian', 'Zul Bulanan Pro-rata', 'Farid Tak Aktif'].sort((a, b) => a.localeCompare(b, 'ms-MY')).filter(n => n !== 'Farid Tak Aktif').concat(['Farid Tak Aktif']), 'A: nama ikut abjad, tak aktif akhir');
    for (const sel of ['#pyFrom', '[data-preset]', '[data-paytab]', '#pyTotal', '#pyPdfBtns', '#pyAdvanceBtn']) assert.equal(await page.locator(sel).count(), 0, 'A: tiada ' + sel);
    assert.equal(await page.locator('.py-inactive[open]').count(), 0, 'A: tak aktif tertutup');
    assert.match(await page.textContent('.py-inactive summary'), /Inactive staff \(1\)/);
    const first = await page.$eval('[data-pyemp="ali"]', e => e.textContent.replace(/\s+/g, ' ')); assert.match(first, /Ali Bulanan.*Monthly RM 2,000\.00\/month/, 'A: baris = nama + jenis gaji: ' + first);
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('B-C: tekan nama = kad staf itu sahaja, terbuka terus; tempoh ikut jenis gaji; tukar tempoh kekal pada staf itu', async () => {
    const { page, errors, ctx, loaded } = await open(browser);
    await pick(page, loaded, 'ali');
    assert.equal(await page.locator('#pyList .card.slip[data-row]').count(), 1, 'B: satu kad');
    assert.match(await page.textContent('.py-back'), /Back.*Ali Bulanan.*Monthly RM 2,000\.00\/month/s, 'B: kepala');
    assert.deepEqual(await page.$$eval('[data-preset]', e => e.map(x => x.textContent.trim())), ['This month', 'Last month', 'This week'], 'B: pratetap bulanan');
    assert.ok(await page.$eval('[data-preset="bulan_ini"]', b => b.classList.contains('on')), 'B: bulan ini dipilih');
    assert.equal(await page.locator('[data-paytab]').count(), 0, 'B: tiada tab jenis gaji');
    assert.ok(await page.isVisible('#pyList [data-row="0"] [data-pay]'), 'B: kad terbuka terus (Pay nampak)');
    assert.ok(await page.isHidden('#pyFrom'), 'B: tarikh disorok di bawah Custom dates'); assert.ok(await page.isHidden('#pyPdfBtns'), 'B: tiada PDF semua staf');
    assert.ok(await page.isVisible('#pyAdvanceBtn'), 'B: butang Advance');
    assert.deepEqual(await page.$$eval('#pyList .card.slip .emp-head b:first-child', e => e.map(x => x.textContent.trim())), ['Ali Bulanan'], 'B: nama staf lain tiada');
    await page.click('[data-preset="bulan_lepas"]'); await loaded();
    assert.deepEqual(await page.$$eval('#pyList .card.slip .emp-head b:first-child', e => e.map(x => x.textContent.trim())).then(a => [...new Set(a)]), ['Ali Bulanan'], 'C: tukar tempoh, masih Ali sahaja');
    await page.click('.py-custom summary'); assert.ok(await page.isVisible('#pyFrom'), 'C: Custom dates dibuka');
    await page.fill('#pyFrom', TODAY.slice(0, 7) + '-02'); await page.fill('#pyTo', TODAY.slice(0, 7) + '-09'); await loaded();
    assert.equal(await page.locator('[data-preset].on').count(), 0, 'C: tiada pratetap menyala bila tarikh khas');
    assert.equal(await page.locator('#pyList .card.slip').count(), 1, 'C: masih satu kad');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('D: mingguan: tempoh awal This week; bulan lepas = ringkasan, butang terbuka terus', async () => {
    const { page, errors, ctx, loaded } = await open(browser);
    await pick(page, loaded, 'bala');
    assert.deepEqual(await page.$$eval('[data-preset]', e => e.map(x => x.textContent.trim())), ['This week', 'Last week', 'This month', 'Last month']);
    assert.ok(await page.$eval('[data-preset="minggu_ini"]', b => b.classList.contains('on')), 'D: This week dipilih');
    await page.click('[data-preset="bulan_lepas"]'); await loaded();
    assert.equal(await page.locator('#pyList [data-sum]').count(), 1, 'D: satu ringkasan');
    assert.ok(await page.isVisible('#pyList [data-sum="0"] [data-sum-pdf]'), 'D: butang slip gabungan nampak terus');
    assert.ok(await page.isVisible('#pyList [data-sum="0"] [data-week]'), 'D: butang minggu nampak terus');
    const wk = await page.getAttribute('#pyList [data-sum="0"] [data-week]', 'data-week'); await page.click('#pyList [data-sum="0"] [data-week]'); await loaded();
    assert.equal(await page.inputValue('#pyFrom'), wk, 'D: buka minggu itu'); assert.ok(await page.isVisible('.py-back [data-pyback]'), 'D: kekal dalam skrin staf');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('E-F: Advance pra-pilih staf itu; bayar kekal dalam skrin staf', async () => {
    const { page, errors, sent, ctx, loaded } = await open(browser);
    await pick(page, loaded, 'dina');
    await page.click('#pyAdvanceBtn'); await page.waitForSelector('#advDialog[open]');
    assert.equal(await page.inputValue('#advEmp'), 'dina', 'E: Advance pra-pilih Dina'); await page.click('#advDialog [data-close="advDialog"], #advDialog button:has-text("Cancel")').catch(() => page.keyboard.press('Escape'));
    await page.waitForSelector('#advDialog', { state: 'hidden' });
    await addItem(page, 0, 'Bonus', 'add', '5'); await page.fill('#pyList [data-row="0"] [data-note]', 'ujian');
    await page.click('#pyList [data-row="0"] [data-pay]'); await page.waitForSelector('#payDialog[open]');
    assert.match(await page.textContent('#payInfo'), /Dina Harian/); await page.click('#payConfirm'); await page.waitForTimeout(600);
    assert.deepEqual(sent, ['draft', 'pay'], 'F: draf + bayar dihantar');
    assert.ok(await page.isVisible('.py-back [data-pyback]'), 'F: kekal dalam skrin Dina selepas bayar');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('G-H: Back = senarai nama; All staff overview; keluar tab dan masuk semula = senarai nama', async () => {
    const { page, errors, ctx, loaded } = await open(browser);
    await pick(page, loaded, 'chong'); await page.click('[data-pyback]');
    assert.ok(await page.isVisible('[data-pyemp="ali"]'), 'G: balik ke senarai nama'); assert.equal(await page.locator('#pyFrom').count(), 0);
    await page.click('[data-pyall]'); await loaded();
    assert.deepEqual(await page.$$eval('[data-paytab]', e => e.map(x => x.dataset.paytab)), ['bulanan', 'mingguan', 'harian'], 'G: paparan semua staf = tab lama');
    assert.ok(await page.isVisible('#pyAdvanceBtn') && await page.isVisible('#pyTotal'), 'G: jumlah + advance semua staf');
    await page.click('[data-pyback]'); assert.ok(await page.isVisible('[data-pyemp="ali"]'));
    await pick(page, loaded, 'ali'); await page.click('a[href="#/pekerja?t=pekerja"]'); await page.waitForSelector('#empList');
    await page.click('a[href="#/pekerja?t=gaji"]'); await page.waitForSelector('[data-pyall]');
    assert.ok(await page.isVisible('[data-pyemp="ali"]'), 'H: masuk semula = senarai nama');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('I: manager nampak senarai + skrin staf, tiada Pay', async () => {
    const { page, errors, ctx, loaded } = await open(browser, { role: 'manager' });
    await pick(page, loaded, 'dina');
    assert.ok(await page.isVisible('#pyList [data-row="0"] [data-draft]'), 'I: Simpan draf'); assert.equal(await page.locator('[data-pay]').count(), 0, 'I: tiada Pay');
    assert.equal(await page.locator('#pyAdvanceBtn').count(), 0, 'I: tiada Advance untuk manager');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('J: BM', async () => {
    const { page, errors, ctx, loaded } = await open(browser, { lang: 'ms' });
    assert.match(await page.textContent('.py-inactive summary'), /Staf tidak aktif \(1\)/, 'J: tidak aktif');
    assert.match(await page.textContent('[data-pyall]'), /Paparan semua staf/, 'J: semua staf');
    await pick(page, loaded, 'ali');
    assert.match(await page.textContent('[data-pyback]'), /Kembali/, 'J: Kembali'); assert.match(await page.textContent('.py-custom summary'), /Tarikh khas/, 'J: Tarikh khas');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('K: 375px tiada skrol mendatar; semua nama muat dalam satu skrin', async () => {
    const { page, ctx, loaded } = await open(browser);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w[0] <= w[1], 'K: skrol mendatar ' + w);
    const lastY = await page.$eval('[data-pyemp="zul"]', e => e.getBoundingClientRect().bottom); assert.ok(lastY < 730, 'K: 6 staf muat dalam satu skrin (bawah=' + Math.round(lastY) + ')');
    await pick(page, loaded, 'ali');
    const w2 = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w2[0] <= w2[1], 'K: skrol mendatar skrin staf ' + w2);
    await ctx.close();
  });
  await browser.close();
})();
