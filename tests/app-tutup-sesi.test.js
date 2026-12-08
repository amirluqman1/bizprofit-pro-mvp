// Ujian Rekod → Tutup sesi (browser sebenar, Playwright + Supabase palsu). Jalankan dari luar repo:
//   python3 -m http.server 8765        (dari root repo)
//   SB_JS=/laluan/supabase.js NODE_PATH=/opt/node-tools/node_modules node tests/app-tutup-sesi.test.js
// Kes sebenar kedai (5/12 malam): QR 844.30, cash laci -30, ais 70 dibayar dari laci (sudah di-key in waktu beli).
// Jangka: simpan Jualan QR 844.30 + Jualan Cash 40 (tiada amaun negatif, ais TIDAK dicipta semula),
// dan ringkasan WhatsApp di Laporan tulis balik "CASH RM-30" + "AIS RM70", TOTAL SALE 884.30.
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
  page.on('pageerror', e => errors.push(e.message));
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
const ready = page => page.waitForSelector('#csSpend .cs-sp, #csSpend .hint:not(:text("Loading"))', { timeout: 8000 });
const typeAmt = async (page, sel, digits) => { await page.click(sel); await page.keyboard.type(digits); };
const check = async (name, fn) => { try { await fn(); console.log('OK  ' + name); } catch (e) { console.log('GAGAL ' + name + '\n   ' + e.message); process.exitCode = 1; } };

(async () => {
  const browser = await chromium.launch();

  await check('A: tab Tutup sesi wujud; borang dipapar, ais cash disenarai (bil QR tidak); tiada skrol mendatar 375px; tiada ralat JS', async () => {
    const { ctx, page, errors } = await open(browser, { db: baseTx() });
    await ready(page);
    // tab pertama & lalai = Tutup sesi; Key In di tab kedua
    const tabs = await page.$$eval('.seg.tabs a', els => els.map(e => [e.textContent.trim(), e.getAttribute('href'), e.classList.contains('on')]));
    assert.deepEqual(tabs.slice(0, 2), [['Close session', '#/rekod', true], ['Key In', '#/rekod?t=keyin', false]]);
    assert.equal(await page.$('#csOther'), null, 'kotak "orang lain" hanya untuk staff');
    const spends = await page.$$eval('#csSpend .cs-sp-name', els => els.map(e => e.textContent.trim()));
    assert.equal(spends.length, 1); assert.match(spends[0], /^Ais/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'skrol mendatar');
    await page.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/tutup-sesi-kosong.png' : '/dev/null', fullPage: true }).catch(() => {});
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('B: kes 5/12 malam: QR 844.30, cash -30, tanda ais 70 → simpan Cash 40 + QR 844.30, rujukan SESI-MALAM|10|0, tiada negatif', async () => {
    const db = baseTx();
    const { ctx, page, errors, posts } = await open(browser, { db });
    await ready(page);
    await page.click('label.seg-opt:has(input[value="MALAM"])');
    await typeAmt(page, '#csAmt0', '3000');          // Cash
    await page.click('[data-sign="0"]');               // jadikan negatif
    await typeAmt(page, '#csAmt1', '84430');         // QR
    // sebelum tanda ais: jualan cash -30 → ralat laci tak cukup
    assert.match(await page.textContent('#csSum'), /drawer is short/);
    await page.check('#csSp10');
    const sum = await page.textContent('#csSum');
    assert.match(sum, /Total sales\s*RM 884\.30/); assert.doesNotMatch(sum, /short/);
    assert.match(sum, /Cash\s*drawer −RM 30\.00 \+ spending RM 70\.00\s*RM 40\.00/);
    assert.equal(await page.textContent('#csDrawerSum'), 'RM 70.00');
    await page.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/tutup-sesi-isi.png' : '/dev/null', fullPage: true }).catch(() => {});
    await page.click('#csSave');
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('Saved'), null, { timeout: 5000 });
    assert.equal(posts.length, 1, 'satu permintaan sahaja (atomik)');
    const rows = posts[0];
    assert.equal(rows.length, 2);
    const cash = rows.find(r => r.payment_method === 'Cash'), qr = rows.find(r => r.payment_method === 'DuitNow QR');
    assert.equal(cash.amount, 40); assert.equal(qr.amount, 844.3);
    rows.forEach(r => { assert.equal(r.type, 'In'); assert.equal(r.category, 'Jualan'); assert.equal(r.reference_no, 'SESI-MALAM|10|0'); assert.ok(r.amount > 0); assert.equal(r.transaction_date, D); });
    assert.match(cash.description, /^Night sales · drawer −RM 30\.00 \+ spending RM 70\.00$/);
    assert.equal(qr.description, 'Night sales');
    // selepas simpan: borang kosong; ais kekal boleh ditanda untuk Malam, tetapi Siang nampak "Counted · Night"
    await page.waitForTimeout(300);
    assert.equal(await page.inputValue('#csAmt0'), '');
    await page.click('label.seg-opt:has(input[value="SIANG"])');
    assert.equal(await page.isDisabled('#csSp10'), true);
    assert.match(await page.textContent('#csSpend'), /Counted · Night/);
    assert.deepEqual(errors, []);
    await ctx.close();

    // Laporan: ringkasan WhatsApp ikut format kedai
    const r = await open(browser, { db, hash: '#/laporan' });
    await r.page.waitForSelector('#repShare');
    await r.page.waitForTimeout(1500);
    await r.page.click('#repShare');
    await r.page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
    const text = await r.page.evaluate(() => window.__shared);
    assert.match(text, /SALE SIANG RM1340\n• QR RM1241\n• CASH RM99\n/);
    assert.match(text, /SALE MALAM RM884\.30\n• QR RM844\.30\n• CASH RM-30\n• AIS RM70\n/);
    assert.match(text, /TOTAL SALE RM2224\.30/);
    assert.deepEqual(r.errors, []);
    await r.ctx.close();
  });

  await check('C: ralat: tiada amaun; cash negatif tanpa belanja disekat (tiada POST); kaedah bukan cash tiada butang negatif', async () => {
    const { ctx, page, posts } = await open(browser, { db: baseTx() });
    await ready(page);
    await page.click('#csSave'); await page.waitForTimeout(200);
    assert.match(await page.textContent('#toast'), /at least one sales amount/);
    await typeAmt(page, '#csAmt0', '1000'); await page.click('[data-sign="0"]');
    await page.click('#csSave'); await page.waitForTimeout(200);
    assert.match(await page.textContent('#toast'), /drawer is short/);
    assert.equal(posts.length, 0);
    assert.equal(await page.$('[data-sign="1"]'), null);
    await ctx.close();
  });

  await check('D: STAFF: belanja laci orang lain 15 + cash -15 → Cash 0 tidak disimpan, hanya QR; rujukan simpan 1500 sen', async () => {
    const { ctx, page, posts } = await open(browser, { role: 'staff', db: baseTx() });
    await ready(page);
    await page.click('label.seg-opt:has(input[value="MALAM"])');
    await typeAmt(page, '#csAmt0', '1500'); await page.click('[data-sign="0"]');
    await typeAmt(page, '#csAmt1', '10000');
    await typeAmt(page, '#csOther', '1500');
    await page.click('#csSave');
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('Saved'), null, { timeout: 5000 });
    assert.equal(posts[0].length, 1);
    assert.equal(posts[0][0].payment_method, 'DuitNow QR'); assert.equal(posts[0][0].reference_no, 'SESI-MALAM||1500');
    await ctx.close();
  });

  await check('E: sesi sama disimpan dua kali → minta pengesahan', async () => {
    const db = baseTx(); db.push({ id: 50, type: 'In', category: 'Jualan', amount: 10, description: 'Night sales', payment_method: 'Cash', reference_no: 'SESI-MALAM', transaction_date: D, outlet_id: 'o1' });
    const { ctx, page, posts } = await open(browser, { db });
    await ready(page);
    await page.click('label.seg-opt:has(input[value="MALAM"])');
    await typeAmt(page, '#csAmt1', '500');
    await page.click('#csSave');
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('Saved'), null, { timeout: 5000 });
    assert.equal(page.__dialogs, 1); assert.equal(posts.length, 1);
    await ctx.close();
  });

  await check('F: BM: tab "Tutup sesi", sesi Siang/Malam/Sehari, description "Jualan malam"; staff boleh buka', async () => {
    const { ctx, page, errors, posts } = await open(browser, { lang: 'ms', db: baseTx() });
    await ready(page);
    assert.match(await page.textContent('.seg.tabs'), /Tutup sesi/);
    const sess = await page.$$eval('input[name="csSess"]', els => els.map(e => e.parentElement.textContent.trim()));
    assert.deepEqual(sess, ['Siang', 'Malam', 'Sehari']);
    await page.click('label.seg-opt:has(input[value="MALAM"])');
    await typeAmt(page, '#csAmt1', '500');
    await page.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/tutup-sesi-bm.png' : '/dev/null', fullPage: true }).catch(() => {});
    await page.click('#csSave');
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('disimpan'), null, { timeout: 5000 });
    assert.equal(posts[0][0].description, 'Jualan malam');
    assert.deepEqual(errors, []);
    await ctx.close();
    const s = await open(browser, { role: 'staff', db: baseTx() });
    await ready(s.page);
    assert.ok(await s.page.isVisible('#csSave')); assert.deepEqual(s.errors, []);
    await s.ctx.close();
  });

  await check('G: terlupa key in ais: tambah terus dalam borang (Ais 70) + cash -30 + QR → satu insert: Out Ais Cash SESI-MALAM + Cash 40 + QR; ringkasan AIS RM70', async () => {
    const db = baseTx().filter(r => r.id !== 10);   // ais belum di-key in
    const { ctx, page, errors, posts } = await open(browser, { db });
    await ready(page);
    await page.click('label.seg-opt:has(input[value="MALAM"])');
    await typeAmt(page, '#csAmt0', '3000'); await page.click('[data-sign="0"]');
    await typeAmt(page, '#csAmt1', '84430');
    await page.click('#csAddSp');
    await page.selectOption('#csNc1', 'Bahan Mentah');
    await typeAmt(page, '#csNa1', '7000');
    // tiada keterangan → disekat
    await page.click('#csSave'); await page.waitForTimeout(200);
    assert.match(await page.textContent('#toast'), /description for the new spending/); assert.equal(posts.length, 0);
    await page.fill('#csNd1', 'Ais');
    assert.match(await page.textContent('#csSum'), /Total sales\s*RM 884\.30/);
    await page.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/tutup-sesi-tambah.png' : '/dev/null', fullPage: true }).catch(() => {});
    await page.click('#csSave');
    await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('Saved'), null, { timeout: 5000 });
    assert.equal(posts.length, 1);
    const [out, ...sales] = posts[0];
    assert.deepEqual([out.type, out.category, out.description, out.amount, out.payment_method, out.reference_no], ['Out', 'Bahan Mentah', 'Ais', 70, 'Cash', 'SESI-MALAM']);
    assert.deepEqual(sales.map(r => [r.payment_method, r.amount, r.reference_no]), [['Cash', 40, 'SESI-MALAM'], ['DuitNow QR', 844.3, 'SESI-MALAM']]);
    await page.waitForTimeout(300);
    assert.equal(await page.$$eval('.cs-nrow', e => e.length), 0, 'baris baharu dikosongkan');
    // ais baharu kini dalam senarai tetapi dikunci (sudah dikira dalam sesi Malam)
    assert.deepEqual(await page.$$eval('#csSpend .cs-sp', els => els.map(e => [e.querySelector('.cs-sp-name').textContent.split('·')[0].trim(), e.querySelector('input').disabled])), [['Ais', true]]);
    assert.deepEqual(errors, []);
    await ctx.close();
    const r = await open(browser, { db, hash: '#/laporan' });
    await r.page.waitForSelector('#repShare'); await r.page.waitForTimeout(1500);
    await r.page.click('#repShare');
    await r.page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
    assert.match(await r.page.evaluate(() => window.__shared), /SALE MALAM RM884\.30\n• QR RM844\.30\n• CASH RM-30\n• AIS RM70\n/);
    await r.ctx.close();
  });

  await check('I: selepas tengah malam (00:30 KL): lalai sesi Malam + tarikh semalam; 13:00 = Siang + hari ini; 17:00 = Malam', async () => {
    const prev = new Date(new Date(D + 'T00:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
    for (const [at, sess, date] of [['00:30', 'MALAM', prev], ['13:00', 'SIANG', D], ['17:00', 'MALAM', D]]) {
      const { ctx, page } = await open(browser, { db: baseTx(), clockAt: `${D}T${at}:00+08:00` });
      await ready(page);
      assert.equal(await page.$eval('input[name="csSess"]:checked', e => e.value), sess, at);
      assert.equal(await page.inputValue('#csDate'), date, at);
      await ctx.close();
    }
  });

  await check('J: sesi Sehari (HARI) + belanja ais dalam borang → ringkasan "SALE RM…" sahaja (tiada SIANG/MALAM/LAIN), CASH bersih + AIS', async () => {
    const mk = (id, type, category, pm, amount, description, ref) => ({ id, type, category, payment_method: pm, amount, description, reference_no: ref, transaction_date: D, outlet_id: 'o1', created_at: D + 'T01:00:00Z' });
    const db = [mk(1, 'Out', 'Bahan Mentah', 'Cash', 70, 'Ais', 'SESI-HARI'),
      mk(2, 'In', 'Jualan', 'Cash', 40, 'Full day sales', 'SESI-HARI'), mk(3, 'In', 'Jualan', 'DuitNow QR', 844.3, 'Full day sales', 'SESI-HARI')];
    const r = await open(browser, { db, hash: '#/laporan' });
    await r.page.waitForSelector('#repShare'); await r.page.waitForTimeout(1500);
    await r.page.click('#repShare');
    await r.page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
    const text = await r.page.evaluate(() => window.__shared);
    assert.match(text, /\nSALE RM884\.30\n• QR RM844\.30\n• CASH RM-30\n• AIS RM70\nTOTAL SALE RM884\.30/);
    assert.doesNotMatch(text, /SALE (SIANG|MALAM|LAIN)/);
    await r.ctx.close();
  });

  await check('H: Key In di ?t=keyin; butang Home "Key in transaction" ke Key In', async () => {
    const { ctx, page, errors } = await open(browser, { db: baseTx(), hash: '#/rekod?t=keyin' });
    await page.waitForSelector('#kiForm');
    assert.ok(await page.isVisible('a.seg-opt.on[href="#/rekod?t=keyin"]'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await browser.close();
})();
