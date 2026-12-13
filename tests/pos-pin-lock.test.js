// Ujian kunci PIN POS (pos/js/lock.js): Playwright + Supabase palsu. Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/pos-pin-lock.test.js
// Meliputi: tetapkan PIN (owner/admin sahaja, PIN tak disimpan sebagai teks biasa), kunci bila POS dibuka semula, PIN salah/betul,
// Esc tak boleh tutup kunci, 5 salah -> kata laluan akaun, kunci selepas idle N minit, serta-merta bila keluar app (0 minit),
// matikan PIN, log keluar buang PIN, tiada PIN = tiada kunci, teks BM.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const state = { authFail: false };

async function newCtx(browser, { lang = 'en' } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1024, height: 700 } });
  await ctx.addInitScript(([ref, s, lng]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng);
  }, [REF, SESSION, lang]);
  return ctx;
}
// Buka POS dalam konteks yang diberi (konteks sama = localStorage sama = "buka semula app").
async function openPage(ctx, { role = 'admin' } = {}) {
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) {
      if (p.endsWith('/token') && state.authFail) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }) });
      return json(p.endsWith('/user') ? USER : SESSION);
    }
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
  await page.waitForSelector('#app:not([hidden])', { state: 'attached', timeout: 10000 });
  return { page, errors };
}
const locked = page => page.evaluate(() => document.getElementById('lockDialog').open);
// Tekan digit satu-satu, kemudian tunggu pengesahan hash selesai (kunci tertutup, atau titik dikosongkan selepas PIN salah).
const type = async (page, pin) => {
  for (const d of pin) await page.click(`#lockKeys [data-k="${d}"]`);
  await page.waitForFunction(() => !document.getElementById('lockDialog').open || !document.querySelector('#lockDots i.on'));
};
const cfg = page => page.evaluate(() => localStorage.getItem('bp.pos.lock'));
// Tetapkan PIN lewat menu ☰ (jalan sebenar admin)
async function setPinViaMenu(page, pin = '123456') {
  await page.click('#moreBtn');
  await page.click('#lockSetBtn');
  await page.fill('#pinNew', pin); await page.fill('#pinNew2', pin);
  await page.click('#pinSetForm button.primary');
  await page.waitForFunction(() => !document.getElementById('pinSetDialog').open);
}
// Simulasi "tablet ditinggalkan 10 minit" sebelum app ditutup (lalai kunci = 5 minit).
const leave10 = page => page.evaluate(() => localStorage.setItem('bp.pos.lock.at', String(Date.now() - 600000)));
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message + (e.stack || '').split('\n').find(l => l.includes('pos-pin-lock'))); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A: admin tetapkan PIN di menu; PIN tak disimpan sebagai teks biasa; ralat bila tak sama / bukan 6 digit', async () => {
    const ctx = await newCtx(browser); const { page, errors } = await openPage(ctx);
    assert.equal(await locked(page), false, 'tiada PIN = tiada kunci');
    await page.click('#moreBtn');
    assert.equal(await page.isVisible('#lockSettings'), true);
    assert.match(await page.textContent('#lockState'), /off/);
    await page.click('#lockSetBtn');
    await page.fill('#pinNew', '123'); await page.fill('#pinNew2', '123'); await page.click('#pinSetForm button.primary');
    assert.match(await page.textContent('#pinMsg'), /6 digits/);
    await page.fill('#pinNew', '123456'); await page.fill('#pinNew2', '654321'); await page.click('#pinSetForm button.primary');
    assert.match(await page.textContent('#pinMsg'), /do not match/);
    await page.fill('#pinNew2', '123456'); await page.click('#pinSetForm button.primary');
    await page.waitForFunction(() => !document.getElementById('pinSetDialog').open);
    const c = await cfg(page); assert.ok(c && !c.includes('123456'), 'PIN tak boleh ada dalam storan: ' + c);
    assert.deepEqual(Object.keys(JSON.parse(c)).sort(), ['h', 's', 'm'].sort());
    assert.equal(await locked(page), false, 'tak terkunci sebaik PIN ditetapkan');
    await page.click('#moreBtn'); assert.match(await page.textContent('#lockState'), /is on/);
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('B: manager & staf TAK nampak tetapan PIN', async () => {
    for (const role of ['manager', 'staff']) {
      const ctx = await newCtx(browser); const { page } = await openPage(ctx, { role });
      await page.click('#moreBtn');
      assert.equal(await page.isVisible('#lockSettings'), false, role + ' tak patut nampak');
      await ctx.close();
    }
  });

  await check('C: buka POS semula -> terkunci; PIN salah ada kiraan baki; PIN betul buka', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page); await leave10(a.page);   // halaman lama dibiar terbuka: pagehide akan menulis semula sentuhan sebenar
    const { page, errors } = await openPage(ctx);
    assert.equal(await locked(page), true, 'patut terkunci selepas buka semula (kunci kekal walaupun app ditutup)');
    await type(page, '000000');
    assert.match(await page.textContent('#lockMsg'), /4 tries left/);
    assert.equal(await locked(page), true);
    await type(page, '123456');
    await page.waitForFunction(() => !document.getElementById('lockDialog').open);
    assert.equal(await page.isVisible('.mi'), true, 'app boleh digunakan');
    assert.deepEqual(errors, []); await ctx.close();
  });

  await check('D: Esc tak boleh tutup skrin kunci', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page); await leave10(a.page);   // halaman lama dibiar terbuka: pagehide akan menulis semula sentuhan sebenar
    const { page } = await openPage(ctx);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('lockDialog').open, null, { timeout: 1000 });   // dibuka semula serta-merta
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('app')).visibility), 'hidden', 'skrin POS tak boleh nampak di belakang kunci');
    await page.keyboard.type('123456');   // papan kekunci fizikal juga boleh
    await page.waitForFunction(() => !document.getElementById('lockDialog').open);
    await ctx.close();
  });

  await check('E: 5 PIN salah -> mesti guna kata laluan akaun; kata laluan salah ditolak, betul membuka', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page); await leave10(a.page);   // halaman lama dibiar terbuka: pagehide akan menulis semula sentuhan sebenar
    const { page } = await openPage(ctx);
    for (let i = 0; i < 5; i++) await type(page, '111111');
    assert.equal(await page.isVisible('#lockPwForm'), true);
    assert.equal(await page.isVisible('#lockKeys'), false, 'papan kekunci PIN disembunyikan');
    assert.equal(await page.isVisible('#lockPwBack'), false, 'tak boleh balik ke PIN selepas 5 salah');
    await page.keyboard.type('123456');   // papan kekunci fizikal tak boleh memintas
    assert.equal(await locked(page), true);
    state.authFail = true;
    await page.fill('#lockPw', 'salah'); await page.click('#lockPwBtn');
    await page.waitForFunction(() => /Wrong password/.test(document.getElementById('lockMsg').textContent));
    assert.equal(await locked(page), true);
    state.authFail = false;
    await page.fill('#lockPw', 'betul'); await page.click('#lockPwBtn');
    await page.waitForFunction(() => !document.getElementById('lockDialog').open);
    await ctx.close();
  });

  await check('F: "Lupa PIN?" -> kata laluan akaun (sebelum 5 salah) dan boleh balik ke PIN', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page); await leave10(a.page);   // halaman lama dibiar terbuka: pagehide akan menulis semula sentuhan sebenar
    const { page } = await openPage(ctx);
    await page.click('#lockForgot');
    assert.equal(await page.isVisible('#lockPwForm'), true);
    await page.click('#lockPwBack');
    assert.equal(await page.isVisible('#lockKeys'), true);
    await ctx.close();
  });

  await check('G: idle melebihi N minit -> terkunci sendiri; sentuhan terkini tak mengunci', async () => {
    const ctx = await newCtx(browser); const { page } = await openPage(ctx); await setPinViaMenu(page);
    await page.click('#moreBtn'); await page.selectOption('#lockMins', '1'); await page.click('#moreDialog [data-close]');
    await page.evaluate(() => localStorage.setItem('bp.pos.lock.at', String(Date.now() - 30000)));   // 30s lalu: belum 1 minit
    await page.waitForTimeout(5500);
    assert.equal(await locked(page), false, '30s belum cukup');
    await page.evaluate(() => localStorage.setItem('bp.pos.lock.at', String(Date.now() - 61000)));   // 61s lalu
    await page.waitForFunction(() => document.getElementById('lockDialog').open, null, { timeout: 8000 });
    await ctx.close();
  });

  await check('H: "Serta-merta" (0 minit): keluar app (tab disembunyikan) terus mengunci', async () => {
    const ctx = await newCtx(browser); const { page } = await openPage(ctx); await setPinViaMenu(page);
    await page.click('#moreBtn'); await page.selectOption('#lockMins', '0'); await page.click('#moreDialog [data-close]');
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await locked(page), true);
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await locked(page), true, 'kembali ke app: masih terkunci sehingga PIN dimasukkan');
    await type(page, '123456'); await page.waitForFunction(() => !document.getElementById('lockDialog').open);
    await ctx.close();
  });

  await check('L: buka semula dalam masa singkat (kurang N minit) TAK terkunci', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page); await a.page.close();
    const { page } = await openPage(ctx);
    assert.equal(await locked(page), false);
    await ctx.close();
  });

  await check('I: matikan PIN -> buka semula tanpa kunci', async () => {
    const ctx = await newCtx(browser); const a = await openPage(ctx); await setPinViaMenu(a.page);
    await a.page.click('#moreBtn'); await a.page.click('#lockOffBtn');
    assert.equal(await cfg(a.page), '');
    await a.page.close();
    const { page } = await openPage(ctx);
    assert.equal(await locked(page), false);
    await ctx.close();
  });

  await check('J: log keluar membuang PIN tablet', async () => {
    const ctx = await newCtx(browser); const { page } = await openPage(ctx); await setPinViaMenu(page);
    await leave10(page);
    await page.click('#moreBtn'); await page.click('#logout');
    await page.waitForTimeout(1500);   // halaman dimuat semula; skrip ujian memulihkan sesi palsu, jadi yang disemak ialah PIN sudah hilang
    await page.waitForSelector('#app:not([hidden])', { state: 'attached', timeout: 8000 });
    assert.ok(!(await cfg(page)), 'PIN patut hilang selepas log keluar');
    assert.equal(await locked(page), false, 'tiada PIN lama diwarisi');
    await ctx.close();
  });

  await check('K: teks BM pada skrin kunci dan tetapan', async () => {
    const ctx = await newCtx(browser, { lang: 'ms' }); const a = await openPage(ctx);
    await a.page.click('#moreBtn');
    assert.equal((await a.page.textContent('#lockSetBtn')).trim(), 'Tetapkan PIN');
    await a.page.click('#lockSetBtn'); await a.page.fill('#pinNew', '123456'); await a.page.fill('#pinNew2', '123456'); await a.page.click('#pinSetForm button.primary');
    await a.page.waitForFunction(() => !document.getElementById('pinSetDialog').open); await leave10(a.page);   // halaman lama dibiar terbuka: pagehide akan menulis semula sentuhan sebenar
    const { page } = await openPage(ctx);
    assert.match(await page.textContent('#lockPinBox'), /Masukkan PIN/);
    await type(page, '000000');
    assert.match(await page.textContent('#lockMsg'), /Tinggal 4 cubaan/);
    await ctx.close();
  });

  await browser.close();
})();
