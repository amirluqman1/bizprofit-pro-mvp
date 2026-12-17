// Ujian Payroll A1 (Fasa 44): elaun & potongan berbaris + item tetap pekerja.
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-payroll-items.test.js
// Meliputi: (A) jumlah dikira dalam sen dan kepala = Total; (B) payload draf: items + allowance/deduction sepadan; (C) item tetap dari profil untuk
// slip BARU sahaja (draf tersimpan tidak ditimpa); (D) draf lama (hanya jumlah) boleh disunting, jumlah kekal; (E) slip dibayar papar item (−);
// (F) pengesahan nama/jumlah; (G) bayar tanpa nota bila ada item; (H) paparan slip + teks Salin; (I) dialog pekerja: item tetap dihantar,
// Percuma = tersorok; (J) tahan sebelum migration (lajur pay_items belum ada); (K) BM + 375px; (L) manager draf sahaja.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const M1 = TODAY.slice(0, 7) + '-01';
const LMEND = addDays(M1, -1), LM1 = LMEND.slice(0, 7) + '-01';
const mk = (id, name, pay_type, rate, ot_rate, extra = {}) => ({ id, outlet_id: 'o1', name, position: null, phone: null, pay_type, rate, ot_rate, is_manager: false, active: true, absent_rule: 'penuh', absent_workdays: null, absent_amount: null, pay_items: [], ...extra });
const mkEmps = () => [
  mk('dina', 'Dina Harian', 'harian', 80, 12.5),
  mk('ali', 'Ali Bulanan', 'bulanan', 2000, 10, { pay_items: [{ label: 'Meal allowance', kind: 'add', amount: 120 }, { label: 'Uniform', kind: 'ded', amount: 15.5 }] }),
  mk('bob', 'Bob Draf Lama', 'bulanan', 1500, 0, { pay_items: [{ label: 'Meal allowance', kind: 'add', amount: 99 }] })
];
const ATT = []; for (let d = M1; d <= TODAY; d = addDays(d, 1)) ATT.push({ employee_id: 'dina', work_date: d, status: 'hadir', ot_hours: 0 });
const slip = (id, emp, from, to, status, extra = {}) => ({ id, employee_id: emp, period_start: from, period_end: to, status, pay_type: 'bulanan', rate: 1500, ot_rate: 0,
  days_worked: 0, ot_hours: 0, base_amount: 1500, ot_amount: 0, allowance: 0, deduction: 0, advance_deduction: 0, absent_days: 0, absent_deduction: 0,
  net_amount: 1500, note: null, open_days: 30, paid_at: status === 'dibayar' ? LMEND + 'T04:00:00Z' : null, items: [], ...extra });
const ENDM = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1, 0); return x.toISOString().slice(0, 10); };
const match = (row, k, v) => { if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')).includes(String(row[k])); if (v.startsWith('eq.')) return String(row[k]) === v.slice(3); if (v.startsWith('lte.')) return String(row[k]) <= v.slice(4); if (v.startsWith('gte.')) return String(row[k]) >= v.slice(4); return true; };
const norm = s => s.replace(/\s+/g, ' ').trim();
const num = s => Number(norm(s).replace(/[^0-9.\-−]/g, '').replace('−', '-'));

async function open(browser, { role = 'owner', lang = 'en', plan = 'business', url = '/app/#/pekerja?t=gaji', slips = [], noItemsColumn = false, emps = mkEmps(), viewport = { width: 375, height: 900 } } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], sent = [], bodies = [], empBodies = [], toasts = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' })); await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (b, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json(plan);
    if (p.endsWith('/rpc/pay_payroll')) { sent.push('pay'); return json(null); }
    if (req.method() !== 'GET' && p.endsWith('/rest/v1/payroll')) { sent.push('draft'); bodies.push(req.postDataJSON()); return json(one ? { id: 'newid' } : [{ id: 'newid' }]); }
    if (req.method() !== 'GET' && p.endsWith('/rest/v1/employees')) { empBodies.push(req.postDataJSON()); return json(one ? { id: 'x' } : [{ id: 'x' }]); }
    const table = rows => { let r = rows; for (const [k, v] of q.entries()) if (!['select', 'order', 'limit'].includes(k)) r = r.filter(x => match(x, k, v)); return json(one ? r[0] ?? null : r); };
    if (p.endsWith('/rest/v1/employees')) {
      if (noItemsColumn && (q.get('select') || '').includes('pay_items')) return json({ code: '42703', message: 'column employees.pay_items does not exist' }, 400);
      return table(noItemsColumn ? emps.map(({ pay_items, ...e }) => e) : emps);
    }
    if (p.endsWith('/rest/v1/payroll')) return table(slips); if (p.endsWith('/rest/v1/attendance')) return table(ATT);
    if (p.endsWith('/rest/v1/salary_advances')) return table([]); if (p.endsWith('/rest/v1/payment_methods')) return json([{ name: 'Cash' }]);
    const rows = { '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food', reg_no: 'X' }, '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1, business_id: 'b1' }] };
    const hit = rows[p]; if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + url);
  return { ctx, page, errors, sent, bodies, empBodies, toasts };
}
const loaded = page => page.waitForFunction(() => document.querySelector('#pyList') && !document.querySelector('#pyList .skel'), null, { timeout: 15000 });
// Paparan semua staf, tab ikut jenis gaji, bulan ini.
async function allStaff(page, tab) {
  await page.waitForSelector('[data-pyall]'); await page.click('[data-pyall]'); await loaded(page);
  const tb = await page.$(`[data-paytab="${tab}"]`); if (tb) { await tb.click(); await loaded(page); }
  await page.click('[data-preset="bulan_ini"]'); await page.waitForTimeout(300); await loaded(page);
}
const rowOf = (page, name) => page.locator('#pyList [data-row]', { hasText: name }).first();
const openRow = async (page, name) => { const r = rowOf(page, name); if ((await r.locator('.slip-head').getAttribute('aria-expanded')) !== 'true') await r.locator('.slip-head').click(); return r; };
const total = async row => num(await row.locator('[data-net]').textContent());
const head = async row => num(await row.locator('[data-net-head]').textContent());
async function addItem(row, label, kind, amt) {
  await row.locator('[data-iadd]').click();
  const r = row.locator('[data-item]').last();
  await r.locator('[data-ilabel]').fill(label); await r.locator('[data-ikind]').selectOption(kind); await r.locator('[data-iamt]').fill(amt);
}
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A-B: tambah item, jumlah tepat (sen), kepala = Total, payload draf sepadan', async () => {
    const { ctx, page, errors, sent, bodies } = await open(browser);
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    const before = await total(row);
    assert.equal(await row.locator('[data-item]').count(), 0, 'tiada item awal untuk Dina');
    await addItem(row, 'Bonus Raya', 'add', '12.35'); await addItem(row, 'Denda lewat', 'ded', '3.1');
    await addItem(row, 'Komisen', 'add', '0.1'); await addItem(row, 'Komisen 2', 'add', '0.2');   // 0.1 + 0.2 mesti tepat 0.30
    assert.equal(Math.round((await total(row) - before) * 100), 1235 - 310 + 10 + 20, 'beza jumlah = +12.35 −3.10 +0.10 +0.20 (sen)');
    assert.equal(await head(row), await total(row), 'kepala = Total');
    await row.locator('[data-draft]').click(); await page.waitForTimeout(600);
    assert.deepEqual(sent, ['draft']);
    const b = bodies[0];
    assert.deepEqual(b.items, [{ label: 'Bonus Raya', kind: 'add', amount: 12.35 }, { label: 'Denda lewat', kind: 'ded', amount: 3.1 }, { label: 'Komisen', kind: 'add', amount: 0.1 }, { label: 'Komisen 2', kind: 'add', amount: 0.2 }]);
    assert.equal(Math.round(b.allowance * 100), 1235 + 10 + 20, 'allowance = jumlah item tambah'); assert.equal(Math.round(b.deduction * 100), 310, 'deduction = jumlah item tolak');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('A: buang item = jumlah balik; baris kosong / RM 0 diabaikan; bila semua dibuang slip tanpa items tidak hantar kunci items', async () => {
    const { ctx, page, errors, bodies } = await open(browser);
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina'); const before = await total(row);
    await addItem(row, 'Bonus', 'add', '50'); assert.equal(Math.round((await total(row) - before) * 100), 5000);
    await row.locator('[data-idel]').first().click();
    assert.equal(await total(row), before, 'selepas buang = jumlah asal');
    await row.locator('[data-iadd]').click();                                 // baris kosong
    await addItem(row, 'Sifar', 'add', '0');                                  // RM 0
    await row.locator('[data-draft]').click(); await page.waitForTimeout(600);
    assert.equal('items' in bodies[0], false, 'slip baharu tanpa item: kunci items tidak dihantar (tahan sebelum migration)');
    assert.equal(bodies[0].allowance, 0); assert.equal(bodies[0].deduction, 0);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('C: item tetap dari profil dimasukkan ke slip BARU sahaja; nota penerangan; draf tersimpan tidak ditimpa', async () => {
    const draft = slip('d1', 'bob', M1, ENDM(M1), 'draf', { allowance: 5, items: [{ label: 'Bonus khas', kind: 'add', amount: 5 }] });
    const { ctx, page, errors, bodies } = await open(browser, { slips: [draft] });
    await allStaff(page, 'bulanan');
    const ali = await openRow(page, 'Ali');
    assert.equal(await ali.locator('[data-item]').count(), 2, 'Ali: 2 item tetap');
    assert.equal(await ali.locator('[data-ilabel]').nth(0).inputValue(), 'Meal allowance');
    assert.equal(await ali.locator('[data-ikind]').nth(1).inputValue(), 'ded');
    assert.match(await ali.textContent(), /fixed items from the staff profile/i);
    assert.equal(await total(ali), 2000 + 120 - 15.5, 'jumlah Ali = gaji + 120 − 15.50');
    const bob = await openRow(page, 'Bob');
    assert.equal(await bob.locator('[data-item]').count(), 1, 'Bob: hanya item draf');
    assert.equal(await bob.locator('[data-ilabel]').first().inputValue(), 'Bonus khas', 'draf tidak ditimpa item profil');
    assert.doesNotMatch(await bob.textContent(), /fixed items from the staff profile/i);
    await (await openRow(page, 'Ali')).locator('[data-draft]').click(); await page.waitForTimeout(600);   // buka Bob menutup Ali (satu kad pada satu masa)
    assert.equal(bodies[0].allowance, 120); assert.equal(bodies[0].deduction, 15.5); assert.equal(bodies[0].items.length, 2);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('D: draf lama (hanya jumlah) dijadikan item boleh disunting; jumlah kekal; hantar items bila disimpan', async () => {
    const legacy = slip('d2', 'bob', M1, ENDM(M1), 'draf', { allowance: 50, deduction: 10, note: 'sebab lama', net_amount: 1540 });
    const { ctx, page, errors, bodies } = await open(browser, { slips: [legacy] });
    await allStaff(page, 'bulanan');
    const bob = await openRow(page, 'Bob');
    assert.equal(await bob.locator('[data-item]').count(), 2, 'allowance + deduction jadi 2 baris');
    assert.equal(await total(bob), 1540);
    await bob.locator('[data-iamt]').first().fill('60');
    assert.equal(await total(bob), 1550);
    await bob.locator('[data-draft]').click(); await page.waitForTimeout(600);
    assert.equal(bodies[0].allowance, 60); assert.equal(bodies[0].deduction, 10); assert.equal(bodies[0].items.length, 2); assert.equal(bodies[0].note, 'sebab lama');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('E: slip dibayar papar item (potongan bertanda −), tiada editor; slip dibayar lama kekal dua baris', async () => {
    const paid = slip('p1', 'bob', LM1, LMEND, 'dibayar', { allowance: 100, deduction: 20, items: [{ label: 'Bonus', kind: 'add', amount: 100 }, { label: 'Denda', kind: 'ded', amount: 20 }], net_amount: 1580 });
    const old = slip('p2', 'ali', LM1, LMEND, 'dibayar', { rate: 2000, base_amount: 2000, allowance: 30, deduction: 5, note: 'lama', net_amount: 2025 });
    const { ctx, page, errors } = await open(browser, { slips: [paid, old] });
    await allStaff(page, 'bulanan'); await page.click('[data-preset="bulan_lepas"]'); await page.waitForTimeout(300); await loaded(page);
    const bob = await openRow(page, 'Bob');
    assert.equal(await bob.locator('[data-iadd]').count(), 0, 'dibayar: tiada editor');
    const t = norm(await bob.textContent());
    assert.match(t, /Bonus\s*RM\s*100\.00/); assert.match(t, /Denda\s*−RM\s*20\.00/);
    const ali = await openRow(page, 'Ali'); const ta = norm(await ali.textContent());
    assert.match(ta, /Allowance\s*RM\s*30\.00/); assert.match(ta, /Deduction\s*−RM\s*5\.00/);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('F: pengesahan: jumlah tanpa nama / nama tanpa jumlah ditolak, tiada permintaan dihantar', async () => {
    const { ctx, page, errors, sent } = await open(browser);
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    await row.locator('[data-iadd]').click(); await row.locator('[data-iamt]').last().fill('10');
    await row.locator('[data-draft]').click(); await page.waitForTimeout(300);
    assert.match(await page.textContent('body'), /Enter a name for each item/);
    await row.locator('[data-ilabel]').last().fill('Bonus'); await row.locator('[data-iamt]').last().fill('');
    await row.locator('[data-draft]').click(); await page.waitForTimeout(300);
    assert.match(await page.textContent('body'), /Enter a valid amount for each item/);
    assert.deepEqual(sent, [], 'tiada draf dihantar');
    assert.equal(await row.locator('[data-iamt]').last().getAttribute('min'), '0');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('G: bayar tanpa nota bila ada item (nama item = sebab); had 10 item', async () => {
    const { ctx, page, errors, sent } = await open(browser);
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    await addItem(row, 'Bonus', 'add', '25');
    assert.equal(await row.locator('[data-note]').inputValue(), '', 'tiada nota');
    await row.locator('[data-pay]').click(); await page.waitForSelector('#payDialog[open]');
    await page.click('#payConfirm'); await page.waitForTimeout(600);
    assert.deepEqual(sent, ['draft', 'pay'], 'draf + bayar dihantar tanpa nota');
    const r2 = await openRow(page, 'Dina');
    for (let i = 0; i < 12; i++) await r2.locator('[data-iadd]').click().catch(() => {});
    assert.ok((await r2.locator('[data-item]').count()) <= 10, 'maksimum 10 item');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('H: teks Salin dan paparan slip (View) menyenaraikan item', async () => {
    const { ctx, page, errors } = await open(browser);
    await allStaff(page, 'bulanan');
    const ali = await openRow(page, 'Ali');
    await ali.locator('[data-copy]').click(); await page.waitForTimeout(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clip, /Meal allowance: RM 120\.00/); assert.match(clip, /Uniform: -RM 15\.50/);
    assert.doesNotMatch(clip, /Allowance: RM 0\.00/);
    await ali.locator('[data-pdf]').click(); await page.waitForSelector('#slipView .slip-doc');
    const view = norm(await page.textContent('#slipView'));
    assert.match(view, /Meal allowance/); assert.match(view, /Uniform\s*-RM\s*15\.50/);
    assert.doesNotMatch(view, /Allowance\s*RM\s*0\.00/);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('I: dialog pekerja: item tetap dimuat dan dihantar (pay_items); Percuma = tersorok', async () => {
    const { ctx, page, errors, empBodies } = await open(browser, { url: '/app/#/pekerja?t=pekerja' });
    await page.waitForSelector('[data-edit="ali"]'); await page.click('[data-edit="ali"]'); await page.waitForSelector('#empDialog[open]');
    assert.equal(await page.isVisible('#empItemsBox'), true);
    assert.equal(await page.locator('#empItemsHost [data-item]').count(), 2);
    await page.locator('#empItemsHost [data-iadd]').click();
    const r = page.locator('#empItemsHost [data-item]').last();
    await r.locator('[data-ilabel]').fill('Phone allowance'); await r.locator('[data-iamt]').fill('30');
    await page.click('#empSave'); await page.waitForTimeout(500);
    assert.equal(empBodies.length, 1);
    assert.deepEqual(empBodies[0].pay_items, [{ label: 'Meal allowance', kind: 'add', amount: 120 }, { label: 'Uniform', kind: 'ded', amount: 15.5 }, { label: 'Phone allowance', kind: 'add', amount: 30 }]);
    assert.deepEqual(errors, []); await ctx.close();
    const f = await open(browser, { url: '/app/#/pekerja?t=pekerja', plan: 'free' });
    await f.page.waitForSelector('[data-edit="ali"]'); await f.page.click('[data-edit="ali"]'); await f.page.waitForSelector('#empDialog[open]');
    assert.equal(await f.page.isVisible('#empItemsBox'), false, 'Percuma: item tetap tersorok');
    await f.page.click('#empSave'); await f.page.waitForTimeout(400);
    assert.equal('pay_items' in (f.empBodies[0] || {}), false, 'Percuma: pay_items tidak dihantar');
    assert.deepEqual(f.errors, []); await f.ctx.close();
  });

  await check('I2: pekerja tanpa item, simpan tanpa sentuh item = pay_items tidak dihantar (tahan sebelum migration)', async () => {
    const { ctx, page, errors, empBodies } = await open(browser, { url: '/app/#/pekerja?t=pekerja' });
    await page.waitForSelector('[data-edit="dina"]'); await page.click('[data-edit="dina"]'); await page.waitForSelector('#empDialog[open]');
    await page.click('#empSave'); await page.waitForTimeout(400);
    assert.equal('pay_items' in empBodies[0], false);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('J: lajur pay_items belum wujud (migration belum dijalankan): senarai staf + payroll tetap jalan, tiada ralat', async () => {
    const { ctx, page, errors, bodies } = await open(browser, { noItemsColumn: true });
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    assert.ok(await total(row) > 0);
    await row.locator('[data-draft]').click(); await page.waitForTimeout(500);
    assert.equal('items' in bodies[0], false, 'tiada kunci items');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('K: BM: label dan kamus; 375px tiada skrol mendatar walaupun 6 item', async () => {
    const { ctx, page, errors } = await open(browser, { lang: 'ms' });
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    for (const [i, l] of ['Bonus', 'Komisen', 'Elaun makan', 'Denda lewat', 'Uniform', 'Elaun pengangkutan yang sangat panjang sekali nama dia'].entries()) await addItem(row, l, i === 3 || i === 4 ? 'ded' : 'add', '1234.56');
    const t = await row.textContent();
    assert.match(t, /Elaun & potongan/); assert.match(t, /Tambah item/); assert.match(await row.locator('[data-ikind]').first().textContent(), /Tambah/);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(over, false, 'tiada skrol mendatar');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('L: manager: boleh simpan draf dengan item, tiada butang Pay', async () => {
    const { ctx, page, errors, bodies } = await open(browser, { role: 'manager' });
    await allStaff(page, 'harian');
    const row = await openRow(page, 'Dina');
    await addItem(row, 'Bonus', 'add', '20');
    assert.equal(await row.locator('[data-pay]').count(), 0);
    await row.locator('[data-draft]').click(); await page.waitForTimeout(500);
    assert.equal(bodies[0].items.length, 1);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await browser.close();
})();
