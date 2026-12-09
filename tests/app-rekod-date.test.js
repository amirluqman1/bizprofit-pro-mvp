// Ujian tarikh dikongsi: Rekod (Sales & Key In), Report (Harian) dan Staff → Attendance (browser sebenar, Playwright + Supabase palsu).
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=/opt/node-tools/node_modules node tests/app-rekod-date.test.js
// Jangka: pilih tarikh di satu tab, tab lain ikut; hanya dalam memori (muat semula / hari bertukar = lalai).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'amir@x.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const D = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });

function baseTx() {
  return [
    { id: 10, type: 'Out', category: 'Bahan Mentah', amount: 70, description: 'Ais', payment_method: 'Cash', reference_no: null },
    { id: 11, type: 'Out', category: 'Utiliti', amount: 200, description: 'Bil TNB', payment_method: 'DuitNow QR', reference_no: null },
    { id: 12, type: 'In', category: 'Jualan', amount: 1241, description: 'Jualan siang', payment_method: 'DuitNow QR', reference_no: null },
    { id: 13, type: 'In', category: 'Jualan', amount: 99, description: 'Jualan siang', payment_method: 'Cash', reference_no: null }
  ].map(r => ({ ...r, transaction_date: D, outlet_id: 'o1', created_at: D + 'T01:00:00Z' }));
}

async function open(browser, { role = 'owner', lang = 'en', hash = '#/rekod', db, plan = 'business', clockAt = `${D}T12:00:00+08:00` } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 375, height: 800 } });
  await ctx.addInitScript(([ref, s, lng]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
    window.__shared = null; navigator.share = async d => { window.__shared = d.text; };
  }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], posts = [];
  await page.clock.setFixedTime(new Date(clockAt));   // jam tetap (waktu KL) supaya sesi/tarikh lalai boleh dijangka
  page.on('pageerror', e => errors.push(e.message + (process.env.STK ? e.stack : '')));
  page.on('dialog', d => { page.__dialogs = (page.__dialogs || 0) + 1; d.accept(); });
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json(plan);
    if (p.endsWith('/rest/v1/transactions')) {
      if (req.method() === 'POST') {
        const body = JSON.parse(req.postData()); posts.push(body);
        (Array.isArray(body) ? body : [body]).forEach((r, i) => db.push({ ...r, id: 100 + db.length + i, created_at: D + 'T12:00:00Z' }));
        return route.fulfill({ status: 201, body: '' });
      }
      let rows = db.slice();
      const type = u.searchParams.get('type'); if (type) rows = rows.filter(r => 'eq.' + r.type === type);
      return json(rows);
    }
    const rows = {
      '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }],
      '/rest/v1/employees': [{ id: 'e1', outlet_id: 'o1', name: 'Ali', position: 'Cook', phone: null, pay_type: 'harian', rate: 50, ot_rate: 0, is_manager: false, active: true }],
      '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'DuitNow QR' }],
      '/rest/v1/categories': [{ key: 'a', name: 'Bahan Mentah', type: 'Out', active: true, counts_in_profit: true, is_sales: false },
        { key: 'b', name: 'Utiliti', type: 'Out', active: true, counts_in_profit: true, is_sales: false },
        { key: 'c', name: 'Jualan', type: 'In', active: true, counts_in_profit: true, is_sales: true },
        { key: 'd', name: 'Modal', type: 'In', active: true, counts_in_profit: false, is_sales: false }]
    };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/' + hash);
  return { ctx, page, errors, posts };
}

const Y = (() => { const d = new Date(D + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const Y2 = (() => { const d = new Date(D + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 2); return d.toISOString().slice(0, 10); })();
const setDate = (page, sel, v) => page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const tab = async (page, href) => { await page.click(`.seg.tabs a[href="${href}"]`); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();
  for (const lang of ['en', 'ms']) for (const role of ['owner', 'staff']) {
    await check(`A ${lang}/${role}: pilih tarikh di Sales → Key In ikut; tukar di Key In → Sales ikut; tanda bukan hari ini; tiada ralat`, async () => {
      const { ctx, page, errors } = await open(browser, { db: [], role, lang });
      await page.waitForSelector('#csDate');
      assert.equal(await page.inputValue('#csDate'), D);
      assert.equal(await page.$eval('#csDate', e => e.classList.contains('not-today')), false);
      await setDate(page, '#csDate', Y);
      assert.equal(await page.$eval('#csDate', e => e.classList.contains('not-today')), true);
      await tab(page, '#/rekod?t=keyin'); await page.waitForSelector('#kiDate');
      assert.equal(await page.inputValue('#kiDate'), Y, 'Key In ikut tarikh Sales');
      assert.equal(await page.$eval('#kiDate', e => e.classList.contains('not-today')), true);
      await page.waitForFunction(() => !/today|hari ini/i.test(document.querySelector('#dayTitle').textContent));
      await setDate(page, '#kiDate', Y2);
      await tab(page, '#/rekod'); await page.waitForSelector('#csDate');
      assert.equal(await page.inputValue('#csDate'), Y2, 'Sales ikut tarikh Key In');
      await setDate(page, '#csDate', D);
      assert.equal(await page.$eval('#csDate', e => e.classList.contains('not-today')), false);
      await tab(page, '#/rekod?t=keyin'); await page.waitForSelector('#kiDate');
      assert.equal(await page.inputValue('#kiDate'), D);
      // pergi halaman lain dan balik: masih ikut
      await setDate(page, '#kiDate', Y);
      await page.goto(BASE + '/app/#/'); await page.waitForTimeout(300);
      await page.evaluate(() => { location.hash = '#/rekod'; }); await page.waitForSelector('#csDate');
      assert.equal(await page.inputValue('#csDate'), Y, 'selepas ke Home dan balik');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  await check('B: muat semula app → kembali ke hari ini (tak diingat kekal)', async () => {
    const { ctx, page, errors } = await open(browser, { db: [] });
    await page.waitForSelector('#csDate');
    await setDate(page, '#csDate', Y);
    await page.reload(); await page.waitForSelector('#csDate');
    assert.equal(await page.inputValue('#csDate'), D);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('C: app dibiar terbuka sampai esok → tarikh dipilih semalam tak terbawa, kembali ke lalai', async () => {
    const { ctx, page, errors } = await open(browser, { db: [], clockAt: `${Y}T12:00:00+08:00` });
    await page.waitForSelector('#csDate');
    assert.equal(await page.inputValue('#csDate'), Y);
    await setDate(page, '#csDate', Y2);
    await page.clock.setFixedTime(new Date(`${D}T12:00:00+08:00`));
    await tab(page, '#/rekod?t=keyin'); await page.waitForSelector('#kiDate');
    assert.equal(await page.inputValue('#kiDate'), D);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('D: lewat malam (2 pagi) Sales lalai semalam; tak tukar apa-apa → Key In kekal hari ini', async () => {
    const { ctx, page, errors } = await open(browser, { db: [], clockAt: `${D}T02:00:00+08:00` });
    await page.waitForSelector('#csDate');
    assert.equal(await page.inputValue('#csDate'), Y);
    await tab(page, '#/rekod?t=keyin'); await page.waitForSelector('#kiDate');
    assert.equal(await page.inputValue('#kiDate'), D);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('E: Key In simpan guna tarikh dikongsi', async () => {
    const db = []; const { ctx, page, errors, posts } = await open(browser, { db });
    await page.waitForSelector('#csDate');
    await setDate(page, '#csDate', Y);
    await tab(page, '#/rekod?t=keyin'); await page.waitForSelector('#kiAmount');
    await page.click('#kiAmount'); await page.keyboard.type('1250');
    await page.fill('#kiDesc', 'Ais');
    await page.click('#kiSave');
    await page.waitForFunction(() => true); await page.waitForTimeout(800);
    const all = posts.flat();
    assert.ok(all.length >= 1, 'tiada POST');
    assert.equal(all[0].transaction_date, Y);
    assert.deepEqual(errors, []); await ctx.close();
  });


  const goHash = async (page, h, sel) => { await page.evaluate(h => { location.hash = h; }, h); await page.waitForSelector(sel); await page.waitForTimeout(300); };
  for (const lang of ['en', 'ms']) {
    await check(`F ${lang}: Rekod → Report (Harian ikut tarikh) → Attendance ikut; tukar di Attendance → Rekod & Report ikut`, async () => {
      const { ctx, page, errors } = await open(browser, { db: [], lang });
      await page.waitForSelector('#csDate');
      await setDate(page, '#csDate', Y);
      await goHash(page, '#/laporan', '#repLabel');
      const lblY = await page.textContent('#repLabel');
      await goHash(page, '#/pekerja?t=kehadiran', '#atDate');
      assert.equal(await page.inputValue('#atDate'), Y, 'Attendance ikut Rekod');
      assert.equal(await page.$eval('#atDate', e => e.classList.contains('not-today')), true);
      await setDate(page, '#atDate', Y2); await page.waitForTimeout(300);
      await goHash(page, '#/rekod?t=keyin', '#kiDate');
      assert.equal(await page.inputValue('#kiDate'), Y2, 'Key In ikut Attendance');
      await goHash(page, '#/laporan', '#repLabel');
      const lblY2 = await page.textContent('#repLabel');
      assert.notEqual(lblY, lblY2, 'label Report berubah ikut tarikh');
      // Report: tekan › (hari seterusnya = Y) → Rekod ikut
      await page.click('#repNext'); await page.waitForTimeout(300);
      assert.equal(await page.textContent('#repLabel'), lblY);
      await goHash(page, '#/rekod', '#csDate');
      assert.equal(await page.inputValue('#csDate'), Y, 'Sales ikut Report');
      // Report preset Today → semua kembali hari ini
      await goHash(page, '#/laporan', '#repLabel');
      await page.click('#repPick'); await page.click('[data-preset="today"]'); await page.waitForTimeout(300);
      await goHash(page, '#/pekerja?t=kehadiran', '#atDate');
      assert.equal(await page.inputValue('#atDate'), D);
      assert.equal(await page.$eval('#atDate', e => e.classList.contains('not-today')), false);
      assert.deepEqual(errors, []); await ctx.close();
    });
  }

  await check('G: Report Mingguan kekal Mingguan bila tarikh dikongsi berubah; anjak minggu TIDAK ubah tarikh Rekod', async () => {
    const { ctx, page, errors } = await open(browser, { db: [] });
    await goHash(page, '#/laporan', '#repLabel');
    await page.click('#repPick'); await page.click('[data-preset="thisweek"]'); await page.waitForTimeout(300);
    await page.click('#repPrev'); await page.waitForTimeout(300);
    await goHash(page, '#/rekod', '#csDate');
    assert.equal(await page.inputValue('#csDate'), D, 'minggu bukan satu hari: Rekod tak berubah');
    await setDate(page, '#csDate', Y);
    await goHash(page, '#/laporan', '#repLabel');
    assert.match(await page.textContent('#repLabel'), /This week|–|-/);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('H: hari bertukar semasa app terbuka → Attendance & Report kembali ke hari ini', async () => {
    const { ctx, page, errors } = await open(browser, { db: [], clockAt: `${Y}T12:00:00+08:00` });
    await page.waitForSelector('#csDate');
    await setDate(page, '#csDate', Y2);
    await goHash(page, '#/pekerja?t=kehadiran', '#atDate');
    assert.equal(await page.inputValue('#atDate'), Y2);
    await page.clock.setFixedTime(new Date(`${D}T12:00:00+08:00`));
    await goHash(page, '#/laporan', '#repLabel');
    await goHash(page, '#/pekerja?t=kehadiran', '#atDate');
    assert.equal(await page.inputValue('#atDate'), D);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await browser.close();
})();
