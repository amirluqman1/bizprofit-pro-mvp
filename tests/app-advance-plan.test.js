// Ujian Payroll A3 (Fasa 45): advance ansuran.
//   python3 -m http.server 8765 (root repo); SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-advance-plan.test.js
// Meliputi: (A) dialog beri advance: petunjuk bahagi sama rata, 1 slip = panggilan lama, N tak sah ditolak; (B) kad payroll tolak ansuran (due), bukan seluruh baki,
// dan jumlah dijangka yang dihantar ke pay_payroll sama dengan yang dipapar; (C) had gaji kasar; (D) sebelum migration (RPC tiada) jatuh balik ke baki penuh;
// (E) senarai "Being repaid" + butang Change (owner sahaja); (F) dialog ubah ansuran; (G) manager; (H) BM + 375px.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' }), M1 = TODAY.slice(0, 7) + '-01';
const EMPS = [{ id: 'dina', outlet_id: 'o1', name: 'Dina Harian', position: null, phone: null, pay_type: 'harian', rate: 80, ot_rate: 0, is_manager: false, active: true, absent_rule: 'penuh', absent_workdays: null, absent_amount: null, pay_items: [] }];
const ATT = [{ employee_id: 'dina', work_date: M1, status: 'hadir', ot_hours: 0 }];   // satu hari = gaji kasar RM 80
const match = (row, k, v) => { if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')).includes(String(row[k])); if (v.startsWith('eq.')) return String(row[k]) === v.slice(3); if (v.startsWith('lte.')) return String(row[k]) <= v.slice(4); if (v.startsWith('gte.')) return String(row[k]) >= v.slice(4); return true; };
const norm = s => s.replace(/\s+/g, ' ').trim();
const num = s => Number(norm(s).replace(/[^0-9.\-−]/g, '').replace('−', '-'));
const STATUS = [
  { advance_id: 'adv1', employee_id: 'dina', amount: 100, per_slip: 33.34, left_amt: 100, installments: 3, advance_date: M1, note: 'sewa rumah' },
  { advance_id: 'adv2', employee_id: 'dina', amount: 50, per_slip: null, left_amt: 0, installments: 1, advance_date: M1, note: 'selesai' }
];

async function open(browser, { role = 'owner', lang = 'en', dues = [{ employee_id: 'dina', balance: 100, due: 33.34 }], status = STATUS, noRpc = false, advances = [], viewport = { width: 375, height: 900 } } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], rpcs = [], bodies = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());   // confirm() beri advance
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' })); await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = u.searchParams, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (b, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1];
      if (['advance_dues', 'advance_status'].includes(name)) {
        if (noRpc) return json({ code: 'PGRST202', message: 'Could not find the function public.' + name }, 404);
        return json(name === 'advance_dues' ? dues : status);
      }
      if (name === 'register_device') return json({ ok: true });   // kunci peranti semasa app mula: bukan sebahagian ujian ini
      rpcs.push({ name, args: req.postDataJSON() });
      return json(name === 'pay_payroll' ? null : 'ok');
    }
    if (req.method() !== 'GET' && p.endsWith('/rest/v1/payroll')) { bodies.push(req.postDataJSON()); return json(one ? { id: 'newid' } : [{ id: 'newid' }]); }
    const table = rows => { let r = rows; for (const [k, v] of q.entries()) if (!['select', 'order', 'limit'].includes(k)) r = r.filter(x => match(x, k, v)); return json(one ? r[0] ?? null : r); };
    if (p.endsWith('/rest/v1/employees')) return table(EMPS);
    if (p.endsWith('/rest/v1/payroll')) return table([]); if (p.endsWith('/rest/v1/attendance')) return table(ATT);
    if (p.endsWith('/rest/v1/salary_advances')) return table(advances); if (p.endsWith('/rest/v1/payment_methods')) return json([{ name: 'Cash' }]);
    const rows = { '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food', reg_no: 'X' }, '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1, business_id: 'b1' }] };
    const hit = rows[p]; if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/pekerja?t=gaji');
  await page.waitForSelector('[data-pyall]'); await page.click('[data-pyall]');
  await page.waitForFunction(() => document.querySelector('#pyList') && !document.querySelector('#pyList .skel'), null, { timeout: 15000 });
  const tb = await page.$('[data-paytab="harian"]'); if (tb) { await tb.click(); await page.waitForTimeout(300); }
  await page.click('[data-preset="bulan_ini"]'); await page.waitForTimeout(400);
  return { ctx, page, errors, rpcs, bodies };
}
const row = page => page.locator('#pyList [data-row]').first();
const openCard = async page => { const r = row(page); if ((await r.locator('.slip-head').getAttribute('aria-expanded')) !== 'true') await r.locator('.slip-head').click(); return r; };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A: dialog beri advance: petunjuk bahagi sama rata; N=1 = panggilan lama; N=3 hantar p_installments', async () => {
    const { ctx, page, errors, rpcs } = await open(browser);
    await page.click('#pyAdvanceBtn'); await page.waitForSelector('#advDialog[open]');
    await page.fill('#advAmount', '100'); assert.match(norm(await page.textContent('#advSlipsHint')), /next payslip/i, 'N=1: tolak slip seterusnya');
    await page.fill('#advSlips', '3');
    const h = norm(await page.textContent('#advSlipsHint'));
    assert.match(h, /3 payslips: RM\s*33\.34 each/); assert.match(h, /last one RM\s*33\.32/, 'slip terakhir 33.32 (RM100 / 3 dibundar ke atas)');
    await page.fill('#advSlips', '4'); assert.match(norm(await page.textContent('#advSlipsHint')), /4 payslips: RM\s*25\.00 each/); assert.doesNotMatch(await page.textContent('#advSlipsHint'), /last one/);
    await page.fill('#advAmount', '1'); await page.fill('#advSlips', '3'); assert.match(norm(await page.textContent('#advSlipsHint')), /3 payslips: RM\s*0\.34 each.*last one RM\s*0\.32/);
    await page.fill('#advAmount', '100'); await page.fill('#advSlips', '3');
    await page.click('#advSave'); await page.waitForTimeout(500);
    assert.equal(rpcs.length, 1); assert.equal(rpcs[0].name, 'give_advance');
    assert.deepEqual(rpcs[0].args, { p_employee: 'dina', p_amount: 100, p_payment_method: 'Cash', p_note: null, p_installments: 3 });
    // N=1: tiada p_installments (tahan sebelum migration)
    await page.click('#pyAdvanceBtn'); await page.waitForSelector('#advDialog[open]');
    await page.fill('#advAmount', '50'); await page.click('#advSave'); await page.waitForTimeout(500);
    assert.equal(rpcs.length, 2); assert.equal('p_installments' in rpcs[1].args, false, 'N=1 = panggilan 4 argumen lama');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('A2: bilangan slip tak sah (0, 61, 2.5) ditolak tanpa permintaan', async () => {
    const { ctx, page, errors, rpcs } = await open(browser);
    await page.click('#pyAdvanceBtn'); await page.waitForSelector('#advDialog[open]');
    await page.fill('#advAmount', '100');
    for (const bad of ['0', '61', '2.5', '']) {
      await page.fill('#advSlips', bad); await page.click('#advSave'); await page.waitForTimeout(250);
      assert.match(await page.textContent('body'), /Repay over 1 to 60 payslips/, 'ditolak: ' + bad);
    }
    assert.deepEqual(rpcs, []); assert.deepEqual(errors, []); await ctx.close();
  });

  await check('B: kad payroll tolak ANSURAN (33.34) bukan seluruh baki (100); jumlah dijangka ke pay_payroll = jumlah dipapar', async () => {
    const { ctx, page, errors, rpcs } = await open(browser);
    const r = await openCard(page);
    assert.equal(num(await r.locator('[data-adv]').textContent()), -33.34, 'tolak 33.34');
    assert.match(norm(await r.textContent()), /balance RM\s*100\.00.*instalment RM\s*33\.34/i);
    assert.equal(await r.locator('[data-net]').textContent().then(num), 80 - 33.34, 'jumlah = 80 − 33.34');
    await r.locator('[data-pay]').click(); await page.waitForSelector('#payDialog[open]'); await page.click('#payConfirm'); await page.waitForTimeout(600);
    const pay = rpcs.find(x => x.name === 'pay_payroll');
    assert.ok(pay, 'pay_payroll dipanggil'); assert.equal(pay.args.p_expected_net, 46.66, 'jumlah dijangka sama dengan yang dipapar');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('C: had gaji kasar: ansuran RM200 (sekali gus), gaji RM80 -> tolak 80, jumlah 0', async () => {
    const { ctx, page, errors } = await open(browser, { dues: [{ employee_id: 'dina', balance: 200, due: 200 }], status: [] });
    const r = await openCard(page);
    assert.equal(num(await r.locator('[data-adv]').textContent()), -80); assert.equal(num(await r.locator('[data-net]').textContent()), 0);
    assert.doesNotMatch(norm(await r.textContent()), /instalment/i, 'tiada petunjuk ansuran bila due = baki');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('D: sebelum migration (RPC tiada): jatuh balik ke baki penuh macam dahulu, tiada ralat, tiada "Being repaid"', async () => {
    const { ctx, page, errors } = await open(browser, { noRpc: true, advances: [{ employee_id: 'dina', amount: 100, advance_date: M1, note: 'lama', created_at: M1 + 'T01:00:00Z' }] });
    const r = await openCard(page);
    assert.equal(num(await r.locator('[data-adv]').textContent()), -80, 'baki penuh 100 dihadkan oleh gaji 80');
    await page.locator('#pyAdvances summary').click();
    assert.doesNotMatch(await page.locator('#pyAdvances').textContent(), /Being repaid/);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('E: senarai "Being repaid": hanya advance berbaki; butang Change untuk owner; tiada untuk manager', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.locator('#pyAdvances summary').click();
    const box = norm(await page.locator('#pyAdvances').textContent());
    assert.match(box, /Being repaid/); assert.match(box, /sewa rumah/); assert.match(box, /RM\s*100\.00 · RM\s*33\.34 per payslip/); assert.match(box, /balance RM\s*100\.00/);
    assert.doesNotMatch(box, /selesai/, 'advance selesai (baki 0) tak disenaraikan');
    assert.equal(await page.locator('#pyAdvances [data-advplan]').count(), 1);
    assert.deepEqual(errors, []); await ctx.close();
    const m = await open(browser, { role: 'manager' });
    await m.page.locator('#pyAdvances summary').click();
    assert.match(norm(await m.page.locator('#pyAdvances').textContent()), /Being repaid/, 'manager nampak senarai');
    assert.equal(await m.page.locator('#pyAdvances [data-advplan]').count(), 0, 'tiada butang Change untuk manager');
    assert.equal(await m.page.locator('#pyAdvanceBtn').count(), 0, 'tiada butang beri advance untuk manager');
    assert.deepEqual(m.errors, []); await m.ctx.close();
  });

  await check('F: dialog ubah ansuran: nilai semasa, simpan 50, kosong = sekali gus, 0 / 12.345 ditolak', async () => {
    const { ctx, page, errors, rpcs } = await open(browser);
    await page.locator('#pyAdvances summary').click(); await page.click('#pyAdvances [data-advplan]'); await page.waitForSelector('#advPlanDialog[open]');
    assert.equal(await page.inputValue('#advPlanAmt'), '33.34', 'nilai semasa'); assert.match(norm(await page.textContent('#advPlanInfo')), /Dina Harian · RM\s*100\.00 · balance RM\s*100\.00/);
    await page.fill('#advPlanAmt', '0'); await page.click('#advPlanSave'); await page.waitForTimeout(200);
    await page.fill('#advPlanAmt', '12.345'); await page.click('#advPlanSave'); await page.waitForTimeout(200);
    assert.deepEqual(rpcs, [], 'tak sah: tiada permintaan');
    await page.fill('#advPlanAmt', '50'); await page.click('#advPlanSave'); await page.waitForTimeout(500);
    assert.deepEqual(rpcs.at(-1), { name: 'change_advance_plan', args: { p_advance: 'adv1', p_per_slip: 50 } });
    await page.locator('#pyAdvances summary').click().catch(() => {});
    if (!(await page.isVisible('#pyAdvances [data-advplan]'))) await page.locator('#pyAdvances summary').click();
    await page.click('#pyAdvances [data-advplan]'); await page.waitForSelector('#advPlanDialog[open]');
    await page.fill('#advPlanAmt', ''); await page.click('#advPlanSave'); await page.waitForTimeout(500);
    assert.deepEqual(rpcs.at(-1), { name: 'change_advance_plan', args: { p_advance: 'adv1', p_per_slip: null } }, 'kosong = null (sekali gus)');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('H: BM dan 375px tiada skrol mendatar (dialog advance + senarai)', async () => {
    const { ctx, page, errors } = await open(browser, { lang: 'ms' });
    await page.locator('#pyAdvances summary').click();
    const box = norm(await page.locator('#pyAdvances').textContent());
    assert.match(box, /Sedang dibayar balik/); assert.match(box, /RM\s*33\.34 setiap slip/); assert.match(await page.locator('#pyAdvances [data-advplan]').textContent(), /Ubah ansuran/);
    const r = await openCard(page); assert.match(norm(await r.textContent()), /baki RM\s*100\.00.*ansuran RM\s*33\.34/i);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false, 'tiada skrol mendatar');
    await page.click('#pyAdvanceBtn'); await page.waitForSelector('#advDialog[open]'); await page.fill('#advAmount', '100'); await page.fill('#advSlips', '3');
    assert.match(norm(await page.textContent('#advSlipsHint')), /3 slip: RM\s*33\.34 setiap satu · slip terakhir RM\s*33\.32/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await browser.close();
})();
