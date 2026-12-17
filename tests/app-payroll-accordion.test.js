// Ujian Payroll ikut nama (kad tertutup, tekan nama untuk buka). PAPARAN SAHAJA: kiraan tak berubah (disahkan berasingan dengan banding lama vs baru).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-payroll-accordion.test.js
// Meliputi: (A) kad tertutup, kepala = nama + status + jumlah; (B) tekan nama buka, satu kad pada satu masa, tekan lagi tutup; (C) papan kekunci;
// (D) jumlah kepala selari dengan Total dalam kad bila elaun/potongan diubah; (E) kad kekal terbuka selepas Simpan draf; (F) kad ringkasan mingguan;
// (G) manager nampak senarai sama tanpa butang Pay; (H) BM; (I) 375px tiada skrol mendatar dan baris ringkas.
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
async function open(browser, { role = 'owner', lang = 'en', tab = 'harian', preset = 'bulan_ini' } = {}) {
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
  await page.goto(BASE + '/app/#/pekerja?t=gaji'); await page.click('[data-pyall]'); await loaded();   // paparan semua staf (kad tertutup)
  const tb = await page.$(`[data-paytab="${tab}"]`); if (tb) { await tb.click(); await loaded(); }
  await page.click(`[data-preset="${preset}"]`); await page.waitForTimeout(300); await loaded();
  return { ctx, page, errors, sent };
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
  await check('A-E: owner EN (harian): tertutup, buka, satu pada satu masa, papan kekunci, jumlah kepala, kekal terbuka', async () => {
    const { page, errors, sent, ctx } = await open(browser);
    const n = await page.locator('#pyList [data-row]').count(); assert.ok(n >= 2, 'ada >= 2 staff: ' + n);
    // A
    assert.deepEqual(await expanded(page), Array(n).fill(false), 'A: semua tertutup');
    assert.deepEqual(await bodyHidden(page), Array(n).fill(true), 'A: badan disorok');
    for (let i = 0; i < n; i++) assert.ok(await page.isHidden(`#pyList [data-row="${i}"] [data-pay]`), 'A: Pay tak nampak ketika tertutup');
    const head0 = (await page.textContent('#pyList [data-row="0"] .slip-head')).replace(/\s+/g, ' ');
    assert.match(head0, /Dina Harian/); assert.match(head0, /Not saved|Draft|Paid/); assert.match(head0, /RM [\d,]+\.\d\d/, 'A: kepala ada nama + status + jumlah: ' + head0);
    // B
    await page.click('#pyList [data-row="0"] .slip-head');
    assert.deepEqual((await expanded(page)).slice(0, 2), [true, false], 'B: kad 0 terbuka');
    assert.ok(await page.isVisible('#pyList [data-row="0"] [data-pay]'), 'B: Pay nampak bila dibuka');
    await page.click('#pyList [data-row="1"] .slip-head');
    assert.deepEqual((await expanded(page)).slice(0, 2), [false, true], 'B: satu kad pada satu masa');
    assert.ok(await page.isHidden('#pyList [data-row="0"] [data-pay]'), 'B: kad 0 ditutup');
    await page.click('#pyList [data-row="1"] .slip-head');
    assert.deepEqual(await expanded(page), Array(n).fill(false), 'B: tekan lagi = tutup');
    // C
    await page.focus('#pyList [data-row="0"] .slip-head'); await page.keyboard.press('Enter');
    assert.equal((await expanded(page))[0], true, 'C: Enter buka');
    await page.keyboard.press('Space'); assert.equal((await expanded(page))[0], false, 'C: Space tutup');
    // D: jumlah kepala = Total dalam kad, sebelum dan selepas ubah elaun/potongan
    await page.click('#pyList [data-row="0"] .slip-head');
    assert.equal(await headNet(page, 0), await bodyNet(page, 0), 'D: kepala = Total (awal)');
    const before = await bodyNet(page, 0);
    await addItem(page, 0, 'Bonus', 'add', '12.35'); await addItem(page, 0, 'Denda', 'ded', '3.1');
    assert.notEqual(await bodyNet(page, 0), before, 'D: jumlah berubah');
    assert.equal(await headNet(page, 0), await bodyNet(page, 0), 'D: kepala = Total (selepas ubah)');
    // E: Simpan draf, kad kekal terbuka selepas senarai dibina semula
    await page.fill('#pyList [data-row="0"] [data-note]', 'ujian'); await page.click('#pyList [data-row="0"] [data-draft]');
    await page.waitForFunction(() => document.querySelector('.toast') || true); await page.waitForTimeout(600);
    assert.deepEqual(sent, ['draft'], 'E: draf dihantar sekali');
    assert.equal((await expanded(page))[0], true, 'E: kad kekal terbuka selepas Simpan draf');
    // bayar: dialog tetap muncul dengan jumlah betul
    await page.click('#pyList [data-row="0"] [data-pay]'); await page.waitForSelector('#payDialog[open]');
    assert.match(await page.textContent('#payInfo'), /Dina Harian/, 'E: dialog bayar nama betul');
    await page.click('#payDialog [data-close="payDialog"], #payDialog button:has-text("Cancel")').catch(() => page.keyboard.press('Escape'));
    assert.deepEqual(errors, [], 'tiada ralat halaman');
    await ctx.close();
  });
  await check('F: kad ringkasan mingguan (bulan lepas) boleh dibuka, butang minggu hanya bila dibuka', async () => {
    const { page, errors, ctx } = await open(browser, { tab: 'mingguan', preset: 'bulan_lepas' });
    const n = await page.locator('#pyList [data-sum]').count(); assert.ok(n >= 1, 'ada kad ringkasan');
    assert.ok(await page.isHidden('#pyList [data-sum="0"] [data-sum-pdf]'), 'F: butang tersorok ketika tertutup');
    const head = (await page.textContent('#pyList [data-sum="0"] .slip-head')).replace(/\s+/g, ' '); assert.match(head, /Bala Mingguan.*RM/);
    await page.click('#pyList [data-sum="0"] .slip-head');
    assert.ok(await page.isVisible('#pyList [data-sum="0"] [data-sum-pdf]'), 'F: butang nampak bila dibuka');
    assert.ok(await page.isVisible('#pyList [data-sum="0"] [data-week]'), 'F: butang minggu nampak');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('G: manager nampak senarai sama, tiada butang Pay', async () => {
    const { page, errors, ctx } = await open(browser, { role: 'manager' });
    await page.click('#pyList [data-row="0"] .slip-head');
    assert.ok(await page.isVisible('#pyList [data-row="0"] [data-draft]'), 'G: Simpan draf ada');
    assert.equal(await page.locator('#pyList [data-pay]').count(), 0, 'G: tiada Pay untuk manager');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('H: BM', async () => {
    const { page, errors, ctx } = await open(browser, { lang: 'ms' });
    await page.click('#pyList [data-row="0"] .slip-head');
    assert.match(await page.textContent('#pyList [data-row="0"] [data-pay]'), /Bayar/, 'H: butang Bayar');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('I: 375px tiada skrol mendatar; baris tertutup ringkas', async () => {
    const { page, ctx } = await open(browser);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w[0] <= w[1], 'I: skrol mendatar ' + w);
    const h = await page.$eval('#pyList [data-row="0"]', e => e.getBoundingClientRect().height); assert.ok(h < 110, 'I: baris tertutup ringkas (' + Math.round(h) + 'px)');
    await page.click('#pyList [data-row="0"] .slip-head');
    const w2 = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w2[0] <= w2[1], 'I: skrol mendatar bila dibuka ' + w2);
    await ctx.close();
  });
  await browser.close();
})();
