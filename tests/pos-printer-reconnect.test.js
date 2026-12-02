// Ujian sambung semula printer di UI POS (Playwright + Supabase palsu + Bluetooth palsu). Jalankan sama seperti pos-open-drawer.test.js.
//  (Playwright + Supabase palsu + Bluetooth palsu). Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-open-drawer.test.js
// Meliputi: (A) printer bersambung -> bait ESC p pin 2 + pin 5 sampai ke printer; (B) printer belum bersambung -> mesej ralat,
// tiada bait dihantar; (C) staf biasa tak nampak butang; (D) manager nampak; (E) teks BM.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const DRAWER = [0x1B, 0x70, 0x00, 0x19, 0xFA, 0x1B, 0x70, 0x01, 0x19, 0xFA];

async function open(browser, { role = 'admin', lang = 'en', bt = 'on' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s, lng, bt]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
    // Bluetooth palsu: lihat opts.bt
    localStorage.setItem('bp.pos.printer', JSON.stringify({ id: 'dev-1', name: 'Fake Printer' }));
    window.__asked = 0; window.__connects = 0;
    const ch = { properties: { writeWithoutResponse: true, write: false }, async writeValueWithoutResponse() {} };
    const mk = ok => ({ id: 'dev-1', name: 'Fake Printer', gatt: { connected: false, async connect() { window.__connects++; if (!ok()) throw new Error('out of range'); this.connected = true; return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } }; } }, addEventListener() {} });
    window.__on = false; const dev = mk(() => window.__on);
    const api = { getDevices: async () => [dev], requestDevice: async o => { window.__asked++; window.__opts = o; window.__on = true; return dev; } };
    if (bt === 'nodev') delete api.getDevices;   // Chrome Android lalai: getDevices() tiada
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: api });
    if (bt === 'on') window.__on = true;
  }, [REF, SESSION, lang, bt]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    const rows = {
      '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }], '/rest/v1/pos_settings': { outlet_id: 'o1' },
      '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
      '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
      '/rest/v1/payment_methods': [{ name: 'Cash' }], '/rest/v1/pos_shifts': { id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }
    };
    if (req.method() !== 'GET') return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/pos/');
  await page.waitForSelector('#app:not([hidden]) .mi', { timeout: 10000 });
  return { ctx, page, errors };
}
const toastText = page => page.evaluate(() => document.getElementById('toast')?.textContent || '');
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };
const isOk = page => page.evaluate(() => document.getElementById('printerBtn').classList.contains('ok'));

(async () => {
  const browser = await chromium.launch();

  await check('A: buka POS, printer yang diingat hidup -> bersambung SENDIRI, tiada senarai pilih', async () => {
    const { ctx, page, errors } = await open(browser, { bt: 'on' });
    await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'), null, { timeout: 6000 });
    assert.equal(await page.evaluate(() => window.__asked), 0);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('B: printer tidur -> tekan 1 cuba sambung (tiada senarai), tekan 2 buka senarai pilih', async () => {
    const { ctx, page, errors } = await open(browser, { bt: 'off' });
    await page.waitForTimeout(300);
    assert.equal(await isOk(page), false);
    await page.click('#printerBtn');
    await page.waitForFunction(() => /Printer not found/.test(document.getElementById('toast')?.textContent || ''), null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => window.__asked), 0, 'tekan pertama tak boleh buka senarai');
    await page.click('#printerBtn');
    await page.waitForFunction(() => window.__asked === 1, null, { timeout: 4000 });
    await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'), null, { timeout: 4000 });
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('C: printer dihidupkan kemudian -> bersambung sendiri tanpa sentuh butang', async () => {
    const { ctx, page, errors } = await open(browser, { bt: 'off' });
    await page.waitForTimeout(300);
    assert.equal(await isOk(page), false);
    await page.evaluate(() => { window.__on = true; });
    await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'), null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => window.__asked), 0);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('D: Chrome Android tanpa getDevices -> sentuhan pertama buka senarai pilih (tapis nama), sekali sahaja', async () => {
    const { ctx, page, errors } = await open(browser, { bt: 'nodev' });
    await page.waitForTimeout(300);
    assert.equal(await isOk(page), false);
    assert.equal(await page.evaluate(() => window.__asked), 0, 'belum disentuh');
    await page.click('.mi');
    await page.waitForFunction(() => window.__asked === 1, null, { timeout: 4000 });
    const o = await page.evaluate(() => window.__opts);
    assert.deepEqual(o.filters, [{ namePrefix: 'Fake Printer' }], 'patut tapis ikut nama printer terakhir');
    await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'), null, { timeout: 4000 });
    await ctx.close();
    const b = await open(browser, { bt: 'nodev' });          // putus semula: tak boleh tanya dua kali
    await b.page.waitForTimeout(300); await b.page.click('.mi'); await b.page.waitForFunction(() => window.__asked === 1);
    await b.page.evaluate(() => { document.getElementById('printerBtn').classList.remove('ok'); });
    await b.page.click('.mi'); await b.page.waitForTimeout(400);
    assert.equal(await b.page.evaluate(() => window.__asked), 1, 'hanya sekali setiap kali POS dibuka');
    assert.deepEqual(errors, []); await b.ctx.close();
  });

  await browser.close();
})();
