// Ujian laluan Bluetooth NATIF (app Android Capacitor) di POS: jambatan Capacitor + plugin BluetoothLe ditiru (tiada Web Bluetooth).
// Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-native-printer.test.js
// Meliputi: (A) pilih printer kali pertama, (B) selepas muat semula printer bersambung SENDIRI tanpa senarai pilih dan tanpa sentuhan
// (inti sebab app natif), (C) terputus -> cuba lagi sendiri, (D) di luar jangkauan: tiada senarai pilih tak diminta, (E) cetak dalam
// ketulan 100 bait sebagai heks, (F) butang Open cash drawer menghantar arahan laci, (G) Chrome biasa (tanpa Capacitor) tak terjejas.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const MAC = 'AA:BB:CC:DD:EE:FF';

async function open(ctx, { native = true, reach = true } = {}) {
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
      '/rest/v1/staff_profiles': { role: 'admin', outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Biz' },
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
  await page.addInitScript(([ref, s, native, reach, mac]) => {
    if (!localStorage.getItem(`sb-${ref}-auth-token`)) localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s));
    window.__calls = []; window.__written = []; window.__listeners = {}; window.__reach = reach;
    if (!native) { Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => { window.__webAsked = true; throw new Error('x'); } } }); return; }
    // Jambatan Capacitor palsu (cuma yang digunakan oleh printer-native.js)
    window.Capacitor = {
      isNativePlatform: () => true,
      nativePromise: async (plugin, method, o) => {
        window.__calls.push({ plugin, method, o });
        if (plugin !== 'BluetoothLe') throw new Error('plugin tak dikenali: ' + plugin);
        if (method === 'requestDevice') return { deviceId: mac, name: 'Z58-III' };
        if (method === 'connect') { if (!window.__reach) throw new Error('out of range'); return; }
        if (method === 'getServices') return { services: [{ uuid: '000018f0-0000-1000-8000-00805f9b34fb', characteristics: [{ uuid: '00002af1-0000-1000-8000-00805f9b34fb', properties: { writeWithoutResponse: true, write: false } }] }] };
        if (method === 'writeWithoutResponse') { window.__written.push(o.value); return; }
      },
      addListener: (plugin, ev, cb) => { window.__listeners[ev] = cb; return { remove() {} }; }
    };
  }, [REF, SESSION, native, reach, MAC]);
  await page.goto(BASE + '/pos/');
  await page.waitForSelector('#app:not([hidden]) .mi', { timeout: 10000 });
  return { page, errors };
}
const calls = (page, m) => page.evaluate(m => window.__calls.filter(c => c.method === m), m);
const isOk = page => page.evaluate(() => document.getElementById('printerBtn').classList.contains('ok'));
const waitOk = (page, ms = 5000) => page.waitForFunction(() => document.getElementById('printerBtn').classList.contains('ok'), null, { timeout: ms });
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  let page, errors;

  await check('A: kali pertama: tekan butang Printer -> senarai pilih natif -> bersambung, id (MAC) diingat', async () => {
    ({ page, errors } = await open(ctx));
    assert.equal(await isOk(page), false, 'belum ada printer diingat');
    await page.click('#printerBtn');
    await waitOk(page);
    assert.equal((await calls(page, 'requestDevice')).length, 1);
    const conn = await calls(page, 'connect');
    assert.equal(conn.length, 1); assert.equal(conn[0].o.deviceId, MAC);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('bp.pos.printer'))).id, MAC);
    assert.deepEqual(errors, []);
  });

  await check('B: selepas muat semula, printer bersambung SENDIRI (tiada sentuhan, tiada senarai pilih)', async () => {
    await page.close();
    ({ page, errors } = await open(ctx));        // localStorage kekal dalam konteks yang sama = "POS ditutup dan dibuka semula"
    await waitOk(page);
    assert.equal((await calls(page, 'requestDevice')).length, 0, 'senarai pilih TAK patut dibuka');
    assert.equal((await calls(page, 'connect')).length >= 1, true);
    assert.deepEqual(errors, []);
  });

  await check('C: terputus -> cuba sambung lagi sendiri', async () => {
    const before = (await calls(page, 'connect')).length;
    await page.evaluate(mac => { window.__listeners[`disconnected|${mac}`]?.(); }, MAC);
    await page.waitForFunction(n => window.__calls.filter(c => c.method === 'connect').length > n, before, { timeout: 6000 });
    await waitOk(page);
  });

  await check('E: cetak 250 bait -> ketulan 100/100/50 dalam bentuk heks', async () => {
    await page.evaluate(() => { window.__written.length = 0; });
    await page.evaluate(async () => { const m = await import('/pos/js/printer.js'); await m.print(new Uint8Array(250).fill(0x41)); });
    const w = await page.evaluate(() => window.__written.slice());
    assert.deepEqual(w.map(x => x.length), [200, 200, 100]);
    assert.equal(w.join(''), '41'.repeat(250));
  });

  await check('F: butang Open cash drawer menghantar arahan laci (pin 2 + pin 5)', async () => {
    await page.evaluate(() => { window.__written.length = 0; });
    await page.click('#moreBtn'); await page.click('#openDrawer');
    await page.waitForFunction(() => window.__written.length > 0, null, { timeout: 4000 });
    assert.ok((await page.evaluate(() => window.__written.join(''))).includes('1b7000' + '19fa' + '1b7001' + '19fa'));
  });

  await check('D: di luar jangkauan semasa dibuka: tiada ranap, tiada senarai pilih tak diminta (juga selepas sentuhan)', async () => {
    await page.close();
    ({ page, errors } = await open(ctx, { reach: false }));
    await page.waitForTimeout(600);
    assert.equal(await isOk(page), false);
    await page.mouse.click(500, 350);                       // sentuhan pertama: dengan Chrome ini membuka senarai pilih
    await page.waitForTimeout(400);
    assert.equal((await calls(page, 'requestDevice')).length, 0, 'natif tak perlu senarai pilih');
    assert.deepEqual(errors, []);
    await page.evaluate(() => { window.__reach = true; });  // printer dihidupkan: sambung semula sendiri (cuba lagi)
    await waitOk(page, 9000);
  });

  await check('G: Chrome biasa (tanpa Capacitor) kekal guna Web Bluetooth', async () => {
    const ctx2 = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
    const o = await open(ctx2, { native: false });
    await o.page.click('#printerBtn'); await o.page.waitForTimeout(400);
    assert.equal(await o.page.evaluate(() => window.__webAsked === true), true, 'patut cuba Web Bluetooth');
    assert.equal((await calls(o.page, 'requestDevice')).length, 0);
    await ctx2.close();
  });

  await browser.close();
})();
