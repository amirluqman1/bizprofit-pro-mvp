// Ujian kad "POS PIN" di OutletCFO → POS (Fasa 44, PIN setiap orang): owner tukar suis + PIN sendiri, admin hanya PIN sendiri, tukar PIN perlu PIN semasa, tahan Fasa 44 belum dijalankan, BM, 375px.
// Cara jalan: python3 -m http.server 8765 &; SB_JS=<supabase.js 2.81.1 UMD> NODE_PATH=/opt/node-tools/node_modules node tests/app-pos-pin.test.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };

async function open(browser, { role = 'owner', missing = false, cfg = { has_my_pin: false, lock_enabled: false, manager_enabled: false, lock_minutes: 5, version: 0 }, width = 1024, lang = 'en' }) {
  const calls = { sets: [], mine: [], errors: [] };
  const TABLES = {
    '/rest/v1/staff_profiles': [{ role, outlet_id: 'o1', business_id: 'b1', user_id: 'u1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz', plan: 'business' }],
    '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', business_id: 'b1' }], '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/menu_items': [], '/rest/v1/payment_methods': [{ name: 'Cash' }]
  };
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 } });
  await ctx.addInitScript(([ref, s, lg]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lg); }, [REF, SESSION, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), p = new URL(req.url()).pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/get_pos_pin_config')) return missing ? json({ code: 'PGRST202', message: 'not found' }, 404) : json(cfg);
    if (p.endsWith('/rpc/set_pos_pin_config')) { const a = JSON.parse(req.postData() || '{}'); calls.sets.push(a); cfg = { ...cfg, lock_enabled: a.p_lock, manager_enabled: a.p_manager, lock_minutes: a.p_minutes }; return json(cfg); }
    if (p.endsWith('/rpc/set_my_pin')) { const a = JSON.parse(req.postData() || '{}'); calls.mine.push(a); if (cfg.has_my_pin && a.p_current !== '1111') return json({ message: 'PIN semasa salah' }, 400); cfg = { ...cfg, has_my_pin: true, version: cfg.version + 1 }; return json(cfg); }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); page.on('pageerror', e => calls.errors.push(e.message));
  await page.goto(BASE + '/app/#/pos');
  return { page, ctx, calls };
}
const toastText = async page => { await page.waitForTimeout(300); return page.$$eval('.toast', ts => ts[ts.length - 1].textContent); };

(async () => {
  const browser = await chromium.launch();

  // A. Owner: suis + minit disimpan tanpa PIN; PIN sendiri dicipta (tiada PIN semasa kerana belum ada)
  { const { page, ctx, calls } = await open(browser, {}); await page.waitForSelector('#posPin:not([hidden]) #pnSave');
    assert.match(await page.textContent('#posPin'), /You have no PIN yet/); assert.equal(await page.$('#pnCur'), null, 'A: tiada medan PIN semasa bila belum ada PIN');
    await page.check('#pnLock'); await page.check('#pnMgr'); await page.selectOption('#pnMin', '10'); await page.click('#pnSave'); await page.waitForTimeout(300);
    assert.deepEqual(calls.sets, [{ p_lock: true, p_manager: true, p_minutes: 10 }], 'A: suis dihantar tanpa PIN');
    await page.fill('#pnNew', '12ab'); assert.equal(await page.inputValue('#pnNew'), '12', 'A: hanya digit');
    await page.fill('#pnNew', '123'); await page.fill('#pnRep', '123'); await page.click('#pnMine'); await page.waitForTimeout(300); assert.equal(calls.mine.length, 0, 'A: 3 digit ditolak');
    await page.fill('#pnNew', '1111'); await page.fill('#pnRep', '2222'); await page.click('#pnMine'); await page.waitForTimeout(300); assert.equal(calls.mine.length, 0, 'A: tak sama ditolak');
    await page.fill('#pnRep', '1111'); await page.click('#pnMine'); await page.waitForFunction(() => /You have a PIN/.test(document.querySelector('#posPin').textContent));
    assert.deepEqual(calls.mine, [{ p_pin: '1111', p_current: null }]);
    // tukar PIN: perlu PIN semasa
    await page.fill('#pnCur', '9999'); await page.fill('#pnNew', '4444'); await page.fill('#pnRep', '4444'); await page.click('#pnMine');
    assert.match(await toastText(page), /Current PIN is wrong/);
    await page.fill('#pnCur', '1111'); await page.click('#pnMine'); await page.waitForTimeout(400);
    assert.deepEqual(calls.errors, []); console.log('OK  A: owner suis + PIN sendiri + tukar PIN perlu PIN semasa'); await ctx.close(); }

  // B. Admin: tiada suis, hanya PIN sendiri
  { const { page, ctx, calls } = await open(browser, { role: 'admin' }); await page.waitForSelector('#posPin:not([hidden]) #pnMine');
    assert.equal(await page.$('#pnSave'), null, 'B: admin tiada suis'); assert.equal(await page.$('#pnLock'), null);
    await page.fill('#pnNew', '5555'); await page.fill('#pnRep', '5555'); await page.click('#pnMine'); await page.waitForFunction(() => /You have a PIN/.test(document.querySelector('#posPin').textContent));
    assert.deepEqual(calls.mine, [{ p_pin: '5555', p_current: null }]); assert.deepEqual(calls.errors, []); console.log('OK  B: admin hanya set PIN sendiri'); await ctx.close(); }

  // C. Fasa 44 belum dijalankan: kad tersembunyi, halaman lain okay
  { const { page, ctx, calls } = await open(browser, { missing: true }); await page.waitForSelector('#posSet #psSave'); await page.waitForTimeout(400);
    assert.equal(await page.isVisible('#posPin'), false); assert.deepEqual(calls.errors, []); console.log('OK  C: tahan Fasa 44 belum dijalankan'); await ctx.close(); }

  // D. BM + 375px
  { const { page, ctx, calls } = await open(browser, { lang: 'ms', width: 375 }); await page.waitForSelector('#posPin:not([hidden]) #pnSave');
    const txt = await page.textContent('#posPin'); for (const w of ['PIN POS', 'Anda belum ada PIN', 'Kunci skrin', 'PIN manager', 'Simpan tetapan PIN', 'Simpan PIN saya']) assert.ok(txt.includes(w), 'D: ' + w);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 375), true, 'D: tiada skrol mendatar');
    assert.deepEqual(calls.errors, []); console.log('OK  D: BM + 375px'); if (process.env.SHOT) { await page.check('#pnLock'); await page.check('#pnMgr'); await page.$eval('#posPin', e => e.scrollIntoView({ block: 'start' })); await page.screenshot({ path: process.env.SHOT }); } await ctx.close(); }

  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
