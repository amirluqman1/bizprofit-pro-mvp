// Ujian PIN POS (Fasa 44, PIN setiap orang): PIN manager = PIN manager/admin/owner sebenar (bukan PIN staf), kunci skrin = PIN sendiri, cipta PIN kali pertama, semakan offline, had cubaan, Fasa 44 belum dijalankan.
// Cara jalan sama seperti tests/pos-discount-ui.test.js (http.server 8765, SB_JS, NODE_PATH).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const SB = process.env.SB_JS, BASE = process.env.BASE || 'http://localhost:8765', REF = 'seducczotbziwhmugkrw';
const USER = { id: 'u1', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const SESSION = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
const SALT = 'abcd1234', HASH = crypto.createHash('sha256').update(SALT + '5678').digest('hex');   // hash PIN sendiri staf
const tables = role => ({
  '/rest/v1/staff_profiles': [{ role, outlet_id: 'o1' }], '/rest/v1/businesses': [{ id: 'b1', name: 'Biz' }], '/rest/v1/outlets': [{ id: 'o1', name: 'Outlet A' }],
  '/rest/v1/pos_settings': [{ outlet_id: 'o1' }], '/rest/v1/payment_methods': [{ name: 'Cash' }, { name: 'QR' }],
  '/rest/v1/menu_items': [{ id: 'm1', name: 'Nasi Lemak', selling_price: 5, category: 'Makan', available: true, sort_order: 1 }],
  '/rest/v1/menu_categories': [{ name: 'Makan', color: null, sort_order: 1 }],
  '/rest/v1/pos_shifts': [{ id: 's1', opened_at: new Date().toISOString(), opening_float: 100, opened_by: 'u1' }]
});
const CFG = { has_my_pin: true, lock_enabled: false, manager_enabled: true, lock_minutes: 5, version: 3 };
const MGR_PIN = '1234';   // PIN manager sebenar; PIN sendiri staf = '5678' (tak diterima sebagai PIN manager)

async function open(browser, { role = 'staff', cfg = CFG, missing = false, noApprover = false, netFail = false, preset = {}, width = 1024, lang = 'en', bill = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 800 } });
  await ctx.addInitScript(([ref, s, pre, lg]) => { if (!localStorage.getItem('__init')) { localStorage.setItem('__init', '1'); localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(s)); localStorage.setItem('bp.lang', lg); for (const k in pre) localStorage.setItem(k, pre[k]); } }, [REF, SESSION, preset, lang]);
  await ctx.route('**/cdn.jsdelivr.net/**', r => r.fulfill({ path: SB, contentType: 'application/javascript' }));
  await ctx.route('**/fonts.*/**', r => r.abort());
  const st = { fails: 0, verifies: [], cfg: { ...cfg }, net: !netFail, writes: [], setPins: [], noApprover };
  const TABLES = tables(role);
  await ctx.route('**/*.supabase.co/**', async route => {
    const req = route.request(), p = new URL(req.url()).pathname, one = (req.headers()['accept'] || '').includes('pgrst.object');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (p.includes('/auth/v1/')) return json(p.endsWith('/user') ? USER : SESSION);
    if (p.endsWith('/rpc/current_plan')) return json('business');
    if (p.endsWith('/rpc/pos_offline_ready')) return json(true);
    if (p.endsWith('/rpc/get_pos_pin_config')) return missing ? json({ code: 'PGRST202', message: 'Could not find the function public.get_pos_pin_config' }, 404) : json(st.cfg);
    if (p.endsWith('/rpc/verify_pos_pin') || p.endsWith('/rpc/verify_manager_pin')) {
      if (!st.net) return route.abort();
      const mgr = p.endsWith('/verify_manager_pin'), pin = JSON.parse(req.postData() || '{}').p_pin; st.verifies.push((mgr ? 'M' : 'O') + pin);
      if (mgr && st.noApprover) return json({ ok: false, no_approver: true });
      if (st.fails >= 5) return json({ ok: false, locked_seconds: 290 });
      const good = mgr ? MGR_PIN : (role === 'staff' ? '5678' : MGR_PIN);
      if (pin === good) { st.fails = 0; return json(mgr ? { ok: true, approver: 'boss@x.y' } : { ok: true, offline_salt: SALT, offline_hash: HASH, version: st.cfg.version }); }
      st.fails++; return json(st.fails >= 5 ? { ok: false, locked_seconds: 300 } : { ok: false, left: 5 - st.fails });
    }
    if (p.endsWith('/rpc/set_my_pin')) { const b = JSON.parse(req.postData() || '{}'); st.setPins.push(b.p_pin); if (!st.net) return route.abort(); st.cfg = { ...st.cfg, has_my_pin: true }; return json(st.cfg); }
    if (bill && req.method() !== 'GET' && /pos_order_items/.test(p)) { st.writes.push({ m: req.method(), body: req.postData() }); return route.fulfill({ status: 204, headers: cors, body: '' }); }
    if (bill && p === '/rest/v1/pos_orders' && req.method() === 'GET') { const o = { id: 'ox', order_no: 5, order_type: 'makan_sini', table_no: null, label: 'Ali', status: 'terbuka', created_at: new Date().toISOString() }; return json(one ? o : [o]); }
    if (bill && p === '/rest/v1/pos_order_items' && req.method() === 'GET') { const now = new Date().toISOString(); return json([{ id: 'i1', order_id: 'ox', menu_item_id: 'm1', name: 'Nasi Lemak', unit_price: 5, qty: 2, line_total: 10, note: null, removed_at: null, created_at: now, modifiers: [] }]); }
    const rows = TABLES[p] ?? [];
    return json(one ? (rows[0] ?? {}) : rows);
  });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  return { ctx, page, st, errors };
}
const type = async (page, pin) => { for (const d of pin) await page.click(`#${await page.evaluate(() => document.querySelector('#pinLock[open]') ? 'pinLock' : 'pinAsk')} .pin-key[data-k="${d}"]`); };
const go = async page => { await page.goto(BASE + '/pos/'); await page.waitForSelector('#menuGrid .mi'); };
const toPay = async page => { await page.click('#menuGrid .mi >> nth=0'); await page.click('#payBtn'); await page.waitForSelector('#payDialog[open]'); };
const msg = async (page, id) => (await page.textContent(`#${id} .pin-msg`)).trim();

(async () => {
  const browser = await chromium.launch(); const T = [];
  const ok = (n, f) => T.push([n, f]);

  // A. Fasa 44 belum dijalankan: tiada PIN, diskaun terus, tiada butang Lock
  { const { page, errors } = await open(browser, { missing: true }); await go(page); await toPay(page);
    await page.click('#discToggle'); assert.equal(await page.isVisible('#discForm'), true, 'A: diskaun terus bila rpc tiada');
    assert.equal(await page.isVisible('#pinAsk[open]'), false);
    await page.click('[data-close="payDialog"]').catch(() => {}); assert.deepEqual(errors, []); console.log('OK  A: Fasa 44 belum dijalankan = POS jalan macam biasa'); await page.context().close(); }

  // B. PIN manager: staf biasa ditanya
  { const { page, st, errors } = await open(browser); await go(page); await toPay(page);
    await page.click('#discToggle'); await page.waitForSelector('#pinAsk[open]');
    assert.equal(await page.isVisible('#discForm'), false, 'B: borang diskaun belum dibuka');
    await type(page, '0000'); await page.waitForFunction(() => /Wrong PIN/.test(document.querySelector('#pinAsk .pin-msg').textContent));
    assert.match(await msg(page, 'pinAsk'), /4 tries left/);
    assert.equal(await page.isVisible('#discForm'), false);
    await type(page, '1234'); await page.waitForSelector('#pinAsk[open]', { state: 'detached' }).catch(() => {}); await page.waitForFunction(() => !document.querySelector('#pinAsk').open);
    assert.equal(await page.isVisible('#discForm'), true, 'B: PIN betul = borang diskaun dibuka');
    assert.deepEqual(st.verifies, ['M0000', 'M1234']); assert.deepEqual(errors, []); console.log('OK  B: staf biasa: PIN salah ditolak, PIN betul buka diskaun'); await page.context().close(); }

  // B2. Batal
  { const { page } = await open(browser); await go(page); await toPay(page);
    await page.click('#discToggle'); await page.waitForSelector('#pinAsk[open]'); await page.click('#pinCancel');
    await page.waitForFunction(() => !document.querySelector('#pinAsk').open); assert.equal(await page.isVisible('#discForm'), false, 'B2: batal = tiada diskaun'); console.log('OK  B2: Cancel tidak buka diskaun'); await page.context().close(); }

  // C. Admin tak ditanya
  for (const role of ['admin', 'manager', 'owner']) { const { page, st } = await open(browser, { role }); await go(page); await toPay(page);
    await page.click('#discToggle'); assert.equal(await page.isVisible('#discForm'), true, `C: ${role} terus`); assert.equal(await page.isVisible('#pinAsk[open]'), false); assert.equal(st.verifies.length, 0); await page.context().close(); }
  console.log('OK  C: owner/admin/manager tak ditanya PIN');

  // C2. Suis manager mati = staf pun tak ditanya
  { const { page } = await open(browser, { cfg: { ...CFG, manager_enabled: false } }); await go(page); await toPay(page);
    await page.click('#discToggle'); assert.equal(await page.isVisible('#discForm'), true); console.log('OK  C2: suis PIN manager mati = tiada PIN'); await page.context().close(); }

  // D. Troli biasa (item belum dihantar) tak ditanya PIN: tambah, +, -
  { const { page, st, errors } = await open(browser); await go(page);
    await page.click('#menuGrid .mi >> nth=0'); await page.click('#cartLines [data-act="plus"]'); await page.click('#cartLines [data-act="minus"]'); await page.click('#cartLines [data-act="minus"]');
    assert.equal(await page.isVisible('#pinAsk[open]'), false); assert.equal(st.verifies.length, 0); assert.deepEqual(errors, []); console.log('OK  D: item belum dihantar: tambah/kurang tanpa PIN'); await page.context().close(); }

  // E. Kunci skrin: manual
  { const { page, st, errors } = await open(browser, { cfg: { ...CFG, lock_enabled: true } }); await go(page);
    assert.equal(await page.isVisible('#pinLock[open]'), false, 'E: tak terkunci selepas buka biasa (aktiviti baharu)');
    await page.click('[data-view="more"], #moreBtn').catch(() => {});
    const btn = await page.$('#lockNow'); assert.ok(btn, 'E: butang Lock screen wujud');
    await page.evaluate(() => { document.querySelector('#moreDialog').showModal(); });
    assert.equal(await page.isVisible('#lockNow'), true); await page.click('#lockNow');
    await page.waitForSelector('#pinLock[open]'); assert.equal(await page.isVisible('#pinLock .pin-key[data-k="5"]'), true);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); assert.equal(await page.isVisible('#pinLock[open]'), true, 'E: Esc tak buka kunci');
    await page.reload(); await page.waitForSelector('#pinLock[open]'); // kekal terkunci selepas muat semula
    await type(page, '9999'); await page.waitForFunction(() => /Wrong PIN/.test(document.querySelector('#pinLock .pin-msg').textContent)); assert.equal(await page.isVisible('#pinLock[open]'), true);
    await page.keyboard.type('5678'); await page.waitForFunction(() => !document.querySelector('#pinLock').open);
    assert.equal(await page.evaluate(() => localStorage.getItem('bp.pos.snap.pinlocked')), '', 'E: bendera kunci dibuang');
    assert.deepEqual(errors, []); console.log('OK  E: kunci manual, Esc, muat semula kekal terkunci, papan kekunci fizikal'); await page.context().close(); }

  // F. Kunci bila idle lama (aktiviti terakhir lama) dan bukan bila baru
  { const { page } = await open(browser, { cfg: { ...CFG, lock_enabled: true }, preset: { 'bp.pos.snap.pinlast': String(Date.now() - 10 * 60000) } }); await page.goto(BASE + '/pos/');
    await page.waitForSelector('#pinLock[open]'); console.log('OK  F: aktiviti terakhir > masa idle = terkunci semasa buka'); await page.context().close(); }
  { const { page } = await open(browser, { cfg: { ...CFG, lock_enabled: true, lock_minutes: 1 } }); await page.clock.install(); await go(page);
    await page.clock.fastForward(30000); assert.equal(await page.isVisible('#pinLock[open]'), false, 'F2: 30s belum kunci');
    await page.clock.fastForward(40000); await page.waitForSelector('#pinLock[open]'); console.log('OK  F2: idle 1 minit = terkunci (jam dipantas)'); await page.context().close(); }

  // G. Had cubaan: 5 salah = kunci
  { const { page } = await open(browser, { cfg: { ...CFG, lock_enabled: true }, preset: { 'bp.pos.snap.pinlocked': '1' } }); await page.goto(BASE + '/pos/'); await page.waitForSelector('#pinLock[open]');
    for (let i = 0; i < 5; i++) { await type(page, '0000'); await page.waitForTimeout(250); }
    await page.waitForFunction(() => /Too many wrong tries/.test(document.querySelector('#pinLock .pin-msg').textContent));
    await type(page, '5678'); await page.waitForTimeout(300); assert.equal(await page.isVisible('#pinLock[open]'), true, 'G: semasa dikunci, PIN betul pun ditolak');
    console.log('OK  G: 5 salah = dikunci; PIN betul pun ditolak semasa dikunci'); await page.context().close(); }

  // H. Offline: selepas sekali sah (salinan hash), talian putus masih boleh buka
  { const { page, st } = await open(browser, { cfg: { ...CFG, lock_enabled: true }, preset: { 'bp.pos.snap.pinlocked': '1' } }); await page.goto(BASE + '/pos/'); await page.waitForSelector('#pinLock[open]');
    await type(page, '5678'); await page.waitForFunction(() => !document.querySelector('#pinLock').open);
    assert.ok(await page.evaluate(() => localStorage.getItem('bp.pos.snap.pinhash')), 'H: hash offline disimpan');
    st.net = false;   // rpc gagal (talian putus)
    await page.evaluate(() => { document.querySelector('#moreDialog').showModal(); }); await page.click('#lockNow'); await page.waitForSelector('#pinLock[open]');
    await type(page, '0000'); await page.waitForFunction(() => /Wrong PIN/.test(document.querySelector('#pinLock .pin-msg').textContent)); assert.equal(await page.isVisible('#pinLock[open]'), true);
    await type(page, '5678'); await page.waitForFunction(() => !document.querySelector('#pinLock').open);
    console.log('OK  H: semakan offline guna hash setempat (salah ditolak, betul diterima)'); await page.context().close(); }

  // I. Offline tanpa salinan: tak boleh buka, mesej jelas
  { const { page } = await open(browser, { cfg: { ...CFG, lock_enabled: true }, netFail: true, preset: { 'bp.pos.snap.pinlocked': '1' } }); await page.goto(BASE + '/pos/'); await page.waitForSelector('#pinLock[open]');
    await type(page, '5678'); await page.waitForFunction(() => /internet/.test(document.querySelector('#pinLock .pin-msg').textContent)); console.log('OK  I: tiada salinan + tiada talian = mesej sambung internet'); await page.context().close(); }

  // J. BM + 375px
  { const { page, errors } = await open(browser, { lang: 'ms', width: 375, cfg: { ...CFG, lock_enabled: true }, preset: { 'bp.pos.snap.pinlocked': '1' } }); await page.goto(BASE + '/pos/'); await page.waitForSelector('#pinLock[open]');
    assert.match(await page.textContent('#pinLock .pin-head b'), /POS dikunci/); assert.match(await page.textContent('#pinLogout'), /Lupa PIN/);
    const box = await page.$eval('#pinLock .pin-keys', e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.bottom]; });
    assert.ok(box[0] >= 0 && box[1] <= 375 && box[2] <= 800, 'J: papan nombor muat 375px ' + box);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 375), true);
    await type(page, '0000'); await page.waitForFunction(() => /PIN salah/.test(document.querySelector('#pinLock .pin-msg').textContent)); assert.deepEqual(errors, []);
    console.log('OK  J: BM + papan nombor muat 375px'); await page.context().close(); }

  // K. Item yang sudah dihantar: kurang/buang perlu PIN (staf), manager terus. Item baru tak perlu.
  for (const role of ['staff', 'admin']) {
    const { page, st, errors } = await open(browser, { role, bill: true }); await go(page);
    await page.click('[data-view="bills"]'); await page.waitForSelector('[data-open="ox"]'); await page.click('[data-open="ox"]');
    await page.waitForSelector('#cartLines [data-act="minus"]');
    const qty = async () => (await page.$$eval('#cartLines [data-key]', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ')))).join('|');
    page.on('dialog', d => d.accept());   // confirm "Remove ..." sedia ada
    await page.click('#cartLines [data-act="minus"]');   // 2 -> 1 (item sudah disimpan: kurang)
    if (role === 'staff') {
      await page.waitForSelector('#pinAsk[open]'); assert.match(await page.textContent('#pinAsk .pin-head'), /already sent/);
      assert.match(await qty(), /\b2\b/, 'K: belum kurang sebelum PIN');
      await page.click('#pinCancel'); await page.waitForFunction(() => !document.querySelector('#pinAsk').open); assert.match(await qty(), /\b2\b/, 'K: batal = kuantiti kekal');
      await page.click('#cartLines [data-act="minus"]'); await page.waitForSelector('#pinAsk[open]'); await type(page, '1234'); await page.waitForFunction(() => !document.querySelector('#pinAsk').open);
      await page.waitForFunction(() => !/\b2\b/.test(document.querySelector('#cartLines [data-key]').textContent)); assert.equal(st.verifies.length, 1);
    } else {
      assert.equal(await page.isVisible('#pinAsk[open]'), false, 'K: admin terus'); assert.equal(st.verifies.length, 0);
      await page.waitForFunction(() => !/\b2\b/.test(document.querySelector('#cartLines [data-key]').textContent));
    }
    assert.deepEqual(errors, []); await page.context().close();
  }
  console.log('OK  K: kurang item yang sudah dihantar: staf perlu PIN (batal/betul), admin terus');

  // L. PIN sendiri staf TIDAK diterima sebagai PIN manager
  { const { page, st } = await open(browser); await go(page); await toPay(page);
    await page.click('#discToggle'); await page.waitForSelector('#pinAsk[open]'); await type(page, '5678');
    await page.waitForFunction(() => /Wrong PIN/.test(document.querySelector('#pinAsk .pin-msg').textContent)); assert.equal(await page.isVisible('#discForm'), false, 'L: PIN staf bukan PIN manager');
    assert.deepEqual(st.verifies, ['M5678']); console.log('OK  L: PIN sendiri staf tak boleh lulus diskaun'); await page.context().close(); }

  // M. Belum ada manager yang ada PIN: mesej jelas
  { const { page } = await open(browser, { noApprover: true }); await go(page); await toPay(page);
    await page.click('#discToggle'); await page.waitForSelector('#pinAsk[open]'); await type(page, '1234');
    await page.waitForFunction(() => /No manager has set a PIN/.test(document.querySelector('#pinAsk .pin-msg').textContent)); console.log('OK  M: tiada manager ada PIN = mesej jelas'); await page.context().close(); }

  // N. PIN manager perlu talian
  { const { page } = await open(browser, { netFail: true }); await go(page).catch(() => {}); 
    await page.waitForSelector('#menuGrid .mi'); await toPay(page); await page.click('#discToggle'); await page.waitForSelector('#pinAsk[open]'); await type(page, '1234');
    await page.waitForFunction(() => /needs an internet/.test(document.querySelector('#pinAsk .pin-msg').textContent)); assert.equal(await page.isVisible('#discForm'), false); console.log('OK  N: PIN manager tanpa talian = ditolak dengan mesej'); await page.context().close(); }

  // O. Kunci skrin hidup tapi belum ada PIN: dialog cipta PIN (dua kali, tak sama, Later) lalu simpan
  { const { page, st, errors } = await open(browser, { cfg: { ...CFG, has_my_pin: false, lock_enabled: true } }); await go(page);
    await page.waitForSelector('#pinAsk[open]'); assert.match(await page.textContent('#pinAsk .pin-head'), /Create your PIN/);
    assert.equal(await page.isVisible('#pinLock[open]'), false, 'O: tak terkunci tanpa PIN');
    await type(page, '1111'); await page.waitForFunction(() => /Repeat your PIN/.test(document.querySelector('#pinAsk .pin-head').textContent));
    await type(page, '2222'); await page.waitForFunction(() => /do not match/.test(document.querySelector('#pinAsk .pin-msg').textContent)); assert.deepEqual(st.setPins, []);
    await type(page, '3333'); await page.waitForFunction(() => /Repeat/.test(document.querySelector('#pinAsk .pin-head').textContent)); await type(page, '3333');
    await page.waitForFunction(() => !document.querySelector('#pinAsk').open); assert.deepEqual(st.setPins, ['3333']); assert.deepEqual(errors, []);
    console.log('OK  O: cipta PIN kali pertama (ulang, tak sama, simpan)'); await page.context().close(); }
  { const { page, st } = await open(browser, { cfg: { ...CFG, has_my_pin: false, lock_enabled: true } }); await go(page);
    await page.waitForSelector('#pinAsk[open]'); await page.click('#pinCancel'); await page.waitForFunction(() => !document.querySelector('#pinAsk').open); assert.deepEqual(st.setPins, []); console.log('OK  O2: Later = tiada PIN disimpan'); await page.context().close(); }

  // P. Manager (peranan) tak ditanya PIN manager walau suis hidup, dan staf tanpa suis kunci tak dipaksa cipta PIN
  { const { page } = await open(browser, { cfg: { ...CFG, has_my_pin: false, lock_enabled: false } }); await go(page);
    assert.equal(await page.isVisible('#pinAsk[open]'), false, 'P: staf tak dipaksa cipta PIN bila kunci mati'); console.log('OK  P: staf tak diminta cipta PIN bila kunci skrin mati'); await page.context().close(); }

  await browser.close();
})().catch(e => { console.error('GAGAL:', e.message); process.exit(1); });
