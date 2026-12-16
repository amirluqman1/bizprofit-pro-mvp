// Ujian Kehadiran (paparan Hari): bar tarikh ‹ ›, butang Today, ringkasan pil, jalur warna status, baris padat. PAPARAN SAHAJA: data ke database tak berubah
// (disahkan berasingan: urutan tindakan penuh dijalankan pada kod lama vs baru, permintaan tulis ke DB sama persis).
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-attendance-day.test.js
// Meliputi: (A) bar tarikh hari ini (Next dimatikan, Today tersorok); (B) ‹ ke semalam: senarai dimuat semula, Next hidup, Today muncul; (C) › dan Today; (D) kalendar + tarikh masa depan ditolak;
// (E) ringkasan pil dikemas kini; (F) jalur warna kad ikut status; (G) hari dibayar: owner boleh (dengan sebab), manager dikunci; (H) BM; (I) 375px padat; (J) paparan Minggu masih berfungsi.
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
const YEST = addDays(TODAY, -1);
async function open(browser, { role = 'owner', lang = 'en' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 375, height: 800 } });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); page.setDefaultTimeout(6000); const errors = [], reads = [], att = new Map(); let n = 0;
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'ujian' : undefined));
  const PAID = [{ employee_id: 'ali', work_date: YEST }];
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' })); await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object'), m = req.method();
    const json = (b, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION); if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/change_paid_attendance')) return json(null);
    const filt = rows => { let r = rows; for (const [k, v] of q.entries()) if (!['select', 'order', 'limit', 'on_conflict'].includes(k)) r = r.filter(x => match(x, k, v)); return r; };
    if (p.endsWith('/rest/v1/attendance')) {
      if (m === 'POST') { const b = JSON.parse(req.postData()); (Array.isArray(b) ? b : [b]).forEach(x => att.set(x.employee_id + '|' + x.work_date, { id: 'a' + (++n), ...x, updated_at: '2026-12-16T01:00:00Z' })); return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' }); }
      if (m === 'DELETE') { filt([...att.values()]).forEach(d => att.delete(d.employee_id + '|' + d.work_date)); return route.fulfill({ status: 204, body: '' }); }
      reads.push(q.get('work_date')); const r = filt([...att.values()]); return json(one ? r[0] ?? null : r);
    }
    if (p.endsWith('/rest/v1/payroll_days')) return json(filt(PAID)); if (p.endsWith('/rest/v1/attendance_audit')) return json([]);
    if (p.endsWith('/rest/v1/employees')) return json(filt(EMPS));
    const rows = { '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food', reg_no: 'X' }, '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }] };
    const hit = rows[p]; if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/pekerja?t=kehadiran'); await page.waitForSelector('#atList [data-emp]');
  return { ctx, page, errors, reads };
}
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };
const label = page => page.textContent('#atDateLabel');
const pills = page => page.$$eval('#atSummary .at-pill', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
const settle = (page, ms = 400) => page.waitForTimeout(ms);

(async () => {
  const browser = await chromium.launch();
  await check('A: hari ini: tarikh di bar, Next dimatikan, Today tersorok', async () => {
    const { page, errors, ctx } = await open(browser);
    assert.match(await label(page), /16|Dec/, 'A: label tarikh: ' + await label(page)); assert.equal(await page.inputValue('#atDate'), TODAY);
    assert.ok(await page.isDisabled('#atNext'), 'A: Next dimatikan pada hari ini'); assert.ok(await page.isEnabled('#atPrev')); assert.ok(await page.isHidden('#atToday'), 'A: Today tersorok');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('B-C: ‹ ke semalam memuat semula; › dan Today kembali', async () => {
    const { page, reads, ctx, errors } = await open(browser);
    const before = reads.length; await page.click('#atPrev'); await settle(page);
    assert.equal(await page.inputValue('#atDate'), YEST, 'B: tarikh semalam'); assert.ok(reads.slice(before).includes('eq.' + YEST), 'B: senarai dimuat semula untuk semalam: ' + reads.slice(before));
    assert.ok(await page.isEnabled('#atNext'), 'B: Next hidup'); assert.ok(await page.isVisible('#atToday'), 'B: Today muncul');
    await page.click('#atNext'); await settle(page); assert.equal(await page.inputValue('#atDate'), TODAY, 'C: › kembali ke hari ini'); assert.ok(await page.isDisabled('#atNext'));
    await page.click('#atPrev'); await page.click('#atPrev'); await page.click('#atPrev'); await settle(page); assert.equal(await page.inputValue('#atDate'), addDays(TODAY, -3), 'C: tiga kali ‹');
    await page.click('#atToday'); await settle(page); assert.equal(await page.inputValue('#atDate'), TODAY, 'C: Today lompat ke hari ini'); assert.ok(await page.isHidden('#atToday'));
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('D: kalendar menukar tarikh; tarikh masa depan ditolak', async () => {
    const { page, ctx } = await open(browser);
    await page.fill('#atDate', addDays(TODAY, -5)); await settle(page); assert.equal(await page.inputValue('#atDate'), addDays(TODAY, -5));
    await page.fill('#atDate', addDays(TODAY, 3)); await settle(page); assert.equal(await page.inputValue('#atDate'), addDays(TODAY, -5), 'D: tarikh depan ditolak, kekal');
    await ctx.close();
  });
  await check('E-F: ringkasan pil dan jalur warna ikut status', async () => {
    const { page, ctx } = await open(browser);
    assert.deepEqual(await pills(page), ['Present 0', 'Half day 0', 'Leave 0', 'Absent 0', 'Unmarked 6'], 'E: awal');
    await page.click('[data-status="hadir"][data-id="ali"]'); await page.click('[data-status="separuh"][data-id="bala"]'); await page.click('[data-status="tidak_hadir"][data-id="dina"]'); await settle(page);
    assert.deepEqual(await pills(page), ['Present 1', 'Half day 1', 'Leave 0', 'Absent 1', 'Unmarked 3'], 'E: selepas tanda');
    assert.equal(await page.getAttribute('[data-emp="ali"]', 'data-st'), 'hadir', 'F: ali hadir'); assert.equal(await page.getAttribute('[data-emp="bala"]', 'data-st'), 'separuh');
    assert.equal(await page.getAttribute('[data-emp="chong"]', 'data-st'), '', 'F: belum ditanda = tiada jalur');
    const bc = await page.$eval('[data-emp="ali"]', e => getComputedStyle(e).borderLeftColor), bn = await page.$eval('[data-emp="chong"]', e => getComputedStyle(e).borderLeftColor); assert.notEqual(bc, bn, 'F: jalur warna berbeza');
    await page.click('[data-status="hadir"][data-id="ali"]'); await settle(page); assert.equal(await page.getAttribute('[data-emp="ali"]', 'data-st'), '', 'F: buang tanda = jalur hilang');
    await ctx.close();
  });
  await check('G: hari dibayar: owner boleh ubah (dengan sebab), manager dikunci', async () => {
    const o = await open(browser); await o.page.click('#atPrev'); await settle(o.page);
    assert.ok(await o.page.isEnabled('[data-status="hadir"][data-id="ali"]'), 'G: owner boleh'); assert.ok(await o.page.$eval('[data-emp="ali"]', e => e.classList.contains('locked')), 'G: kad ditanda locked'); await o.ctx.close();
    const m = await open(browser, { role: 'manager' }); await m.page.click('#atPrev'); await settle(m.page);
    assert.ok(await m.page.isDisabled('[data-status="hadir"][data-id="ali"]'), 'G: manager dikunci'); assert.ok(await m.page.isDisabled('[data-ot="ali"]')); await m.ctx.close();
  });
  await check('H: BM', async () => {
    const { page, ctx, errors } = await open(browser, { lang: 'ms' });
    assert.deepEqual(await pills(page), ['Hadir 0', 'Separuh hari 0', 'Cuti 0', 'Tidak hadir 0', 'Belum ditanda 0'.replace('0', '6')], 'H: pil BM: ' + await pills(page));
    await page.click('#atPrev'); await settle(page); assert.match(await page.textContent('#atToday'), /Hari ini/, 'H: Hari ini'); assert.equal(await page.getAttribute('#atPrev', 'aria-label'), 'Sebelum');
    assert.deepEqual(errors, []); await ctx.close();
  });
  await check('I: 375px tiada skrol mendatar; staf pertama nampak tanpa skrol; baris padat', async () => {
    const { page, ctx } = await open(browser);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w[0] <= w[1], 'I: skrol mendatar ' + w);
    const y = await page.$eval('[data-emp="ali"]', e => e.getBoundingClientRect().bottom); assert.ok(y < 735, 'I: kad staf pertama habis nampak (bawah=' + Math.round(y) + ')');
    const h = await page.$eval('[data-emp="ali"]', e => e.getBoundingClientRect().height); assert.ok(h <= 112, 'I: baris padat (' + Math.round(h) + 'px)');
    const chipH = await page.$eval('[data-emp="ali"] .chip', e => e.getBoundingClientRect().height); assert.ok(chipH >= 40, 'I: butang status cukup besar untuk jari (' + Math.round(chipH) + 'px)');
    await ctx.close();
  });
  await check('J: paparan Minggu masih berfungsi; butang Undo bergaya sama', async () => {
    const { page, ctx, errors } = await open(browser);
    await page.click('[data-atview="week"]'); await page.waitForSelector('#agUndo'); assert.ok(await page.$eval('#agUndo', e => e.classList.contains('at-undo')), 'J: Undo bergaya at-undo');
    await page.click('#agPrev'); await page.waitForSelector('.at-grid'); assert.deepEqual(errors, []); await ctx.close();
  });
  await browser.close();
})();
