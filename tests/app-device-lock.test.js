// Ujian kunci peranti (Fasa 39) di sisi app: header x-device-id, register_device, skrin sekat, sandaran CORS, butang reset di Menu.
// Playwright + Supabase palsu. Jalankan: python3 -m http.server 8765 (root repo); SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/app-device-lock.test.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'amir@x.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });

async function run(browser, { registerResult = 'ok', gate403 = false, gateCode = 'device_locked', blockHeader = false, devices = [], status = [] } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const seen = { headers: [], register: [], reset: [], keep: [], errors: [] };
  page.on('pageerror', e => seen.errors.push(e.message));
  await page.addInitScript(([k, s]) => { localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem('bp.lang', 'en'); }, [`sb-${REF}-auth-token`, SESSION]);
  await page.route('**/cdn.jsdelivr.net/**supabase**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), h = req.headers();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    if (blockHeader && h['x-device-id']) return route.abort('failed');   // meniru CORS menolak header
    if (url.pathname.includes('/auth/v1/')) return json(route, { ...USER });
    seen.headers.push(h['x-device-id'] || null);
    const obj = (h.accept || '').includes('vnd.pgrst.object');
    if (url.pathname.endsWith('/rpc/register_device')) { seen.register.push(JSON.parse(req.postData() || '{}')); return json(route, registerResult); }
    if (url.pathname.endsWith('/rpc/current_plan')) return json(route, 'business');
    if (url.pathname.endsWith('/rpc/list_devices')) return json(route, devices);
    if (url.pathname.endsWith('/rpc/account_status')) return json(route, status);
    if (url.pathname.endsWith('/rpc/set_account_kept')) { seen.keep.push(JSON.parse(req.postData() || '{}')); return json(route, null, 204); }
    if (url.pathname.endsWith('/rpc/reset_user_pin')) { (seen.pin = seen.pin || []).push(JSON.parse(req.postData() || '{}')); return json(route, null, 204); }
    if (url.pathname.endsWith('/rpc/reset_devices')) { seen.reset.push(JSON.parse(req.postData() || '{}')); return json(route, 1); }
    if (url.pathname.endsWith('/rpc/list_members')) return json(route, [{ user_id: 'u1', email: 'amir@x.com', role: 'owner', outlet_id: 'o1' }, { user_id: 'u2', email: 'ali@x.com', role: 'staff', outlet_id: 'o1' }]);
    if (gate403) return json(route, { code: gateCode, message: 'Akaun ini dikunci pada peranti lain', details: '', hint: '' }, 403);
    if (url.pathname.endsWith('/staff_profiles')) return json(route, { role: 'owner', outlet_id: 'o1' });
    if (url.pathname.endsWith('/businesses')) return json(route, { id: 'b1', name: 'Uji', plan: 'business' });
    if (url.pathname.endsWith('/outlets')) return json(route, [{ id: 'o1', name: 'Outlet 1' }]);
    return json(route, obj ? null : []);
  });
  return { ctx, page, seen };
}

(async () => {
  const browser = await chromium.launch();
  let r;

  // 1. Biasa: header dihantar, peranti didaftar, ID kekal selepas muat semula
  r = await run(browser);
  await r.page.goto(BASE + '/app/#/rekod'); await r.page.waitForTimeout(1200);
  const id1 = await r.page.evaluate(() => localStorage.getItem('bp.device'));
  assert.ok(id1 && id1.length >= 16, 'ID peranti dijana');
  assert.ok(r.seen.headers.length > 0 && r.seen.headers.every(h => h === id1), 'semua permintaan membawa x-device-id');
  assert.equal(r.seen.register.length, 1, 'register_device dipanggil sekali');
  assert.equal(r.seen.register[0].p_device, id1);
  assert.equal(r.seen.register[0].p_takeover, false, 'buka app dengan sesi sedia ada: tiada takeover');
  assert.match(r.seen.register[0].p_label, /Web/);
  assert.equal(await r.page.locator('#deviceLock').count(), 0, 'tiada skrin sekat');
  await r.page.reload(); await r.page.waitForTimeout(800);
  assert.equal(await r.page.evaluate(() => localStorage.getItem('bp.device')), id1, 'ID kekal selepas muat semula');
  assert.deepEqual(r.seen.errors, []); await r.ctx.close(); console.log('OK 1 header + daftar + ID kekal');

  // 2. register_device = blocked -> skrin sekat (EN)
  r = await run(browser, { registerResult: 'blocked' });
  await r.page.goto(BASE + '/app/'); await r.page.waitForSelector('#deviceLock', { timeout: 5000 });
  assert.match(await r.page.locator('#deviceLock').innerText(), /locked to another device/);
  assert.deepEqual(r.seen.errors, []); await r.ctx.close(); console.log('OK 2 blocked -> skrin sekat');

  // 3. HTTP 403 device_locked dari mana-mana permintaan -> skrin sekat (BM)
  r = await run(browser, { gate403: true });
  await r.page.addInitScript(() => localStorage.setItem('bp.lang', 'ms'));
  await r.page.goto(BASE + '/app/'); await r.page.waitForSelector('#deviceLock', { timeout: 5000 });
  assert.match(await r.page.locator('#deviceLock').innerText(), /dikunci pada peranti lain/);
  assert.equal(await r.page.locator('#deviceLock').count(), 1, 'satu skrin sahaja'); await r.ctx.close(); console.log('OK 3 403 device_locked -> skrin sekat BM');

  // 4. Header ditolak pelayar (CORS): app masih boleh dibuka, tiada skrin sekat
  r = await run(browser, { blockHeader: true });
  await r.page.goto(BASE + '/app/#/rekod'); await r.page.waitForTimeout(1500);
  assert.equal(await r.page.locator('#deviceLock').count(), 0);
  assert.ok(r.seen.headers.length > 0, 'permintaan tanpa header sampai');
  assert.ok(r.seen.headers.every(h => h === null), 'selepas gagal, header tak dihantar lagi');
  assert.ok(await r.page.locator('nav, .tabbar, #view').first().isVisible(), 'app dipaparkan'); await r.ctx.close(); console.log('OK 4 sandaran CORS');

  // 5. Menu: senarai peranti + butang Reset memanggil reset_devices
  r = await run(browser, { devices: [
    { user_id: 'u2', email: 'ali@x.com', role: 'staff', outlet_id: 'o1', device_id: 'd'.repeat(20), label: 'Web · Android · Chrome', first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-03T00:00:00Z', allowed: true },
    { user_id: 'u2', email: 'ali@x.com', role: 'staff', outlet_id: 'o1', device_id: 'e'.repeat(20), label: 'Web · iOS · Safari', first_seen: '2026-12-02T00:00:00Z', last_seen: '2026-12-03T00:00:00Z', allowed: false }] });
  r.page.on('dialog', d => d.accept());
  await r.page.goto(BASE + '/app/#/menu'); await r.page.waitForSelector('#mbFold'); await r.page.click('#mbFold summary'); await r.page.waitForTimeout(500);
  const txt = await r.page.locator('#mbList').innerText();
  assert.match(txt, /Android · Chrome/); assert.match(txt, /Inactive/);
  assert.equal(await r.page.locator('[data-reset]').count(), 1, 'butang reset hanya untuk akaun ada peranti');
  await r.page.click('[data-reset="u2"]'); await r.page.waitForTimeout(500);
  assert.deepEqual(r.seen.reset, [{ p_user: 'u2' }]);
  await r.page.click('[data-resetpin="u2"]'); await r.page.waitForTimeout(500);
  assert.deepEqual(r.seen.pin, [{ p_user: 'u2' }], 'Reset PIN memanggil reset_user_pin');
  assert.deepEqual(r.seen.errors, []); await r.ctx.close(); console.log('OK 5 Menu reset peranti');

  // 5b. Selepas log masuk sebenar (bendera bp.takeover): takeover=true sekali sahaja, bendera dibersihkan
  r = await run(browser);
  await r.page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('bp.takeover', '1'); sessionStorage.setItem('seeded', '1'); } });
  await r.page.goto(BASE + '/app/'); await r.page.waitForTimeout(1200);
  assert.equal(r.seen.register[0].p_takeover, true, 'selepas log masuk: takeover');
  assert.ok(!(await r.page.evaluate(() => localStorage.getItem('bp.takeover'))), 'bendera dibersihkan');
  await r.page.reload(); await r.page.waitForTimeout(800);
  assert.equal(r.seen.register[r.seen.register.length - 1].p_takeover, false, 'muat semula: tiada takeover'); await r.ctx.close(); console.log('OK 5b takeover selepas log masuk sahaja');

  // 6. 403 account_suspended -> skrin "digantung"
  r = await run(browser, { gate403: true, gateCode: 'account_suspended' });
  await r.page.goto(BASE + '/app/'); await r.page.waitForSelector('#deviceLock', { timeout: 5000 });
  assert.match(await r.page.locator('#deviceLock').innerText(), /account is suspended/);
  assert.match(await r.page.locator('#deviceLock').innerText(), /once it is paid/); await r.ctx.close(); console.log('OK 6 akaun digantung');

  // 7. Menu (owner): tag Suspended + butang Keep active memanggil set_account_kept; owner tiada butang
  r = await run(browser, { status: [{ user_id: 'u1', kept: false, active: true, limited: true }, { user_id: 'u2', kept: false, active: false, limited: true }] });
  await r.page.goto(BASE + '/app/#/menu'); await r.page.waitForSelector('#mbFold'); await r.page.click('#mbFold summary'); await r.page.waitForTimeout(500);
  assert.match(await r.page.locator('#mbList').innerText(), /Suspended/);
  assert.equal(await r.page.locator('[data-keep]').count(), 1, 'tiada butang untuk owner');
  await r.page.click('[data-keep="u2"]'); await r.page.waitForTimeout(500);
  assert.deepEqual(r.seen.keep, [{ p_user: 'u2', p_kept: true }]);
  assert.deepEqual(r.seen.errors, []); await r.ctx.close(); console.log('OK 7 Menu kekal aktif');

  await browser.close(); console.log('SEMUA LULUS');
})().catch(e => { console.error('GAGAL', e); process.exit(1); });
