// Ujian carian di Rekod → History (browser sebenar). Playwright + Supabase palsu yang MENILAI penapis `or=(...)` seperti PostgREST,
// supaya kueri sebenar dari rekod.js diuji (bukan hanya fungsi search.js). Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=$(npm root -g) node tests/app-rekod-search.test.js
// Meliputi: kotak wujud, carian teks, carian jumlah, DAN antara perkataan, gabung dengan In/Out, butang kosongkan, debounce (satu query),
// tiada keputusan, aksara berbahaya, staff, BM, phone 375px, tiada ralat JS.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'amir@x.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const D = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });

const TX = [
  { id: 1, type: 'Out', category: 'Bahan Mentah', amount: 219.00, description: 'Ayam 20kg', payment_method: 'Cash', reference_no: 'INV-001' },
  { id: 2, type: 'Out', category: 'Bahan Mentah', amount: 219.99, description: 'Telur', payment_method: 'Bank', reference_no: null },
  { id: 3, type: 'Out', category: 'Utiliti', amount: 220.00, description: 'Bil air', payment_method: 'Bank', reference_no: 'TNB-77' },
  { id: 4, type: 'In', category: 'Jualan', amount: 1516.59, description: 'Jualan hari ini', payment_method: 'Cash', reference_no: null },
  { id: 5, type: 'Out', category: 'Bahan Mentah', amount: 50.00, description: 'Rotinas ayam', payment_method: 'Cash', reference_no: null }
].map(r => ({ ...r, transaction_date: D, outlet_id: 'o1', created_at: D + 'T01:00:00Z' }));

// Pisah ikut koma peringkat atas sahaja (abaikan koma dalam and(...)).
const splitTop = s => { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
function cond(r, c) {
  if (c.startsWith('and(')) return splitTop(c.slice(4, -1)).every(x => cond(r, x));
  const [col, op, ...rest] = c.split('.'); const v = rest.join('.');
  if (op === 'ilike') return String(r[col] ?? '').toLowerCase().includes(v.replace(/\*/g, '').toLowerCase());
  if (op === 'eq') return Number(r[col]) === Number(v);
  if (op === 'gte') return Number(r[col]) >= Number(v);
  if (op === 'lt') return Number(r[col]) < Number(v);
  throw new Error('operator tak dikenali: ' + c);
}
const matchOr = (r, v) => splitTop(v.replace(/^\(|\)$/g, '')).some(c => cond(r, c));

async function open(browser, { role = 'owner', lang = 'en', viewport = { width: 375, height: 800 } } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport });
  await ctx.addInitScript(([ref, s, lng]) => { localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lng); }, [REF, SESSION, lang]);
  const page = await ctx.newPage(); const errors = [], reqs = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await page.route('**/fonts.*/**', r => r.abort());
  await page.route('**/*.supabase.co/**', async route => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const q = u.searchParams; const one = (req.headers()['accept'] || '').includes('pgrst.object');
    const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rest/v1/transactions')) {
      reqs.push(decodeURIComponent(u.search));
      let rows = TX.filter(r => q.getAll('or').every(v => matchOr(r, v)));
      for (const t of q.getAll('type')) rows = rows.filter(r => t === 'eq.' + r.type);
      return json(rows.slice(0, 30), 200, { 'access-control-expose-headers': 'content-range', 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` });
    }
    const rows = {
      '/rest/v1/staff_profiles': { role, outlet_id: 'o1' }, '/rest/v1/businesses': { id: 'b1', name: 'Amir Food' },
      '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A', week_start: 1 }],
      '/rest/v1/categories': [{ name: 'Bahan Mentah', type: 'Out', active: true }, { name: 'Jualan', type: 'In', active: true }]
    };
    const hit = rows[p];
    if (hit !== undefined) return json(Array.isArray(hit) ? (one ? hit[0] ?? null : hit) : (one ? hit : [hit]));
    return json(one ? null : []);
  });
  await page.goto(BASE + '/app/#/rekod?t=sejarah');
  await page.waitForSelector('#fSearch');
  await page.waitForFunction(() => document.querySelector('#txList li, #txStatus:not([hidden])')?.textContent !== 'Loading…', null, { timeout: 8000 });
  return { ctx, page, errors, reqs };
}
const titles = page => page.evaluate(() => [...document.querySelectorAll('#txList .tx-title')].map(e => e.textContent.trim()));
const search = async (page, text) => { await page.fill('#fSearch', text); await page.waitForTimeout(700); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A: kotak carian wujud, senarai penuh (5) tanpa carian, tiada ralat JS, tiada skrol mendatar pada 375px', async () => {
    const { ctx, page, errors } = await open(browser);
    assert.equal((await titles(page)).length, 5);
    assert.equal(await page.isHidden('#fSearchClear'), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'skrol mendatar');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('B: teks: "ayam" padan keterangan (2 baris, termasuk "Rotinas ayam")', async () => {
    const { ctx, page } = await open(browser);
    await search(page, 'ayam');
    assert.deepEqual((await titles(page)).sort(), ['Ayam 20kg', 'Rotinas ayam']);
    assert.match(await page.textContent('#fCount'), /2 transactions found/);
    await ctx.close();
  });

  await check('C: jumlah: "219" = RM 219.00–219.99 (bukan 220.00); "219.99" tepat; "RM 1,516.59" dengan pemisah ribu', async () => {
    const { ctx, page } = await open(browser);
    await search(page, '219'); assert.deepEqual((await titles(page)).sort(), ['Ayam 20kg', 'Telur']);
    await search(page, '219.99'); assert.deepEqual(await titles(page), ['Telur']);
    await search(page, 'RM 1,516.59'); assert.deepEqual(await titles(page), ['Jualan hari ini']);
    await ctx.close();
  });

  await check('D: kategori, kaedah bayar, no. rujukan dipadan', async () => {
    const { ctx, page } = await open(browser);
    await search(page, 'utiliti'); assert.deepEqual(await titles(page), ['Bil air']);
    await search(page, 'bank'); assert.equal((await titles(page)).length, 2);
    await search(page, 'TNB-77'); assert.deepEqual(await titles(page), ['Bil air']);
    await ctx.close();
  });

  await check('E: dua perkataan = DAN ("ayam cash" tidak padan "Rotinas ayam"? ia Cash juga → 2; "ayam bank" → tiada)', async () => {
    const { ctx, page } = await open(browser);
    await search(page, 'ayam cash'); assert.equal((await titles(page)).length, 2);
    await search(page, 'ayam bank'); assert.equal((await titles(page)).length, 0);
    assert.match(await page.textContent('#txStatus'), /No transactions match your search/);
    await ctx.close();
  });

  await check('F: gabung dengan penapis Out: "jualan" + Out = tiada; + In = 1', async () => {
    const { ctx, page } = await open(browser);
    await page.click('label.seg-opt.out'); await page.waitForTimeout(300);
    await search(page, 'jualan'); assert.equal((await titles(page)).length, 0);
    await page.click('label.seg-opt.in'); await page.waitForTimeout(300);
    assert.deepEqual(await titles(page), ['Jualan hari ini']);
    await ctx.close();
  });

  await check('G: butang ✕ kosongkan carian dan pulihkan senarai penuh; fokus balik ke kotak', async () => {
    const { ctx, page } = await open(browser);
    await search(page, 'ayam'); assert.equal(await page.isVisible('#fSearchClear'), true);
    await page.click('#fSearchClear'); await page.waitForTimeout(400);
    assert.equal((await titles(page)).length, 5);
    assert.equal(await page.inputValue('#fSearch'), ''); assert.equal(await page.isHidden('#fSearchClear'), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'fSearch');
    await ctx.close();
  });

  await check('H: debounce: taip "rotinas" huruf demi huruf = SATU kueri carian sahaja', async () => {
    const { ctx, page, reqs } = await open(browser);
    const before = reqs.length;
    await page.click('#fSearch'); await page.keyboard.type('rotinas', { delay: 40 }); await page.waitForTimeout(800);
    assert.equal(reqs.length - before, 1, 'kueri: ' + (reqs.length - before));
    assert.deepEqual(await titles(page), ['Rotinas ayam']);
    await ctx.close();
  });

  await check('I: aksara berbahaya "x),id.gt.0" tidak bocor jadi syarat baru; tiada ralat', async () => {
    const { ctx, page, reqs, errors } = await open(browser);
    await search(page, 'x),id.gt.0 "\\%_');
    const last = reqs[reqs.length - 1];
    assert.ok(!/[)](,|%2C)id\.gt/.test(last) && !last.includes('id.gt.0)'), 'bocor: ' + last);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('J: staff juga nampak kotak carian (kueri tetap melalui RLS); BM: teks placeholder diterjemah', async () => {
    const s = await open(browser, { role: 'staff' }); assert.ok(await s.page.isVisible('#fSearch')); await s.ctx.close();
    const m = await open(browser, { lang: 'ms' });
    const ph = await m.page.getAttribute('#fSearch', 'placeholder');
    assert.ok(ph && !/^Search /.test(ph), 'belum diterjemah: ' + ph);
    await search(m.page, 'zzz'); assert.doesNotMatch(await m.page.textContent('#txStatus'), /No transactions match/);
    await m.ctx.close();
  });

  await browser.close();
})();
