// Ujian butang "Open cash drawer" di menu ☰ POS (Playwright + Supabase palsu + Bluetooth palsu). Jalankan dari luar repo:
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

async function open(browser, { role = 'admin', lang = 'en' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s, lng]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
    // Bluetooth palsu: rekod semua bait yang ditulis ke printer dalam window.__bt
    window.__bt = [];
    const ch = { properties: { writeWithoutResponse: true, write: false }, async writeValueWithoutResponse(p) { window.__bt.push(...p); } };
    const dev = { name: 'Fake Printer', gatt: { connected: true, async connect() { return { async getPrimaryServices() { return [{ async getCharacteristics() { return [ch]; } }]; } }; } }, addEventListener() {} };
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => dev } });
  }, [REF, SESSION, lang]);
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

(async () => {
  const browser = await chromium.launch();

  await check('A: printer bersambung -> arahan laci (pin 2 + pin 5) sampai ke printer, menu tertutup', async () => {
    const { ctx, page, errors } = await open(browser);
    await page.click('#printerBtn');                       // sambung printer palsu
    await page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'));
    await page.evaluate(() => { window.__bt.length = 0; });
    await page.click('#moreBtn');
    assert.equal(await page.isVisible('#openDrawer'), true, 'butang patut nampak untuk admin');
    await page.click('#openDrawer');
    await page.waitForFunction(() => window.__bt.length > 0, null, { timeout: 4000 });
    const got = await page.evaluate(() => window.__bt.slice());
    const hay = got.join(','), needle = DRAWER.join(',');
    assert.ok(hay.includes(needle), 'bait laci tiada: ' + hay);
    await page.waitForFunction(() => !document.getElementById('moreDialog').open, null, { timeout: 4000 });   // tutup selepas cetak selesai
    assert.equal(await page.isVisible('#moreDialog[open]'), false, 'menu patut tertutup');
    assert.match(await toastText(page), /Cash drawer opened/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('B: printer belum bersambung -> mesej ralat, tiada bait dihantar', async () => {
    const { ctx, page } = await open(browser);
    await page.click('#moreBtn');
    await page.click('#openDrawer');
    await page.waitForTimeout(400);
    assert.match(await toastText(page), /Connect the printer first/);
    assert.deepEqual(await page.evaluate(() => window.__bt), []);
    await ctx.close();
  });

  await check('C: staf biasa TAK nampak butang', async () => {
    const { ctx, page } = await open(browser, { role: 'staff' });
    await page.click('#moreBtn');
    assert.equal(await page.isVisible('#openDrawer'), false);
    await ctx.close();
  });

  await check('D: manager nampak butang', async () => {
    const { ctx, page } = await open(browser, { role: 'manager' });
    await page.click('#moreBtn');
    assert.equal(await page.isVisible('#openDrawer'), true);
    await ctx.close();
  });

  await check('E: teks BM', async () => {
    const { ctx, page } = await open(browser, { lang: 'ms' });
    await page.click('#moreBtn');
    assert.equal((await page.textContent('#openDrawer')).trim(), 'Buka laci duit');
    await page.click('#openDrawer'); await page.waitForTimeout(300);
    assert.match(await toastText(page), /Sambung printer dahulu/);
    await ctx.close();
  });

  await browser.close();
})();
