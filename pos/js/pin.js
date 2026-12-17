// PIN POS (Fasa 44): setiap orang ada PIN 4 digit sendiri. Kunci skrin (idle) = PIN akaun sendiri. PIN manager = PIN seorang owner/admin/manager
// yang layak (bukan PIN staf), dan setiap kelulusan direkod di database (siapa luluskan). Owner hidupkan/matikan suis di back office.
// Pengesahan di DATABASE (verify_pos_pin / verify_manager_pin, had 5 salah = kunci 5 minit). Selepas PIN sendiri sah, peranti menyimpan salt + hash
// SHA-256 supaya KUNCI SKRIN boleh dibuka tanpa talian (kemudahan sahaja). PIN manager sentiasa perlu talian (PIN orang lain tak disimpan di tablet).
// PIN bukan sempadan keselamatan database: peranan + RLS kekal penguatkuasa. Kod tahan sebelum Fasa 44 dijalankan: rpc gagal = semua suis mati.
import { $, esc, store } from '../../app/js/ui.js';
import { t } from '../../app/js/i18n.js';
import { POS_SNAP_PREFIX } from '../../app/js/session.js';

const K_CFG = POS_SNAP_PREFIX + 'pincfg', K_HASH = POS_SNAP_PREFIX + 'pinhash', K_LOCK = POS_SNAP_PREFIX + 'pinlocked', K_LAST = POS_SNAP_PREFIX + 'pinlast';
const jget = k => { try { return JSON.parse(store.get(k) || 'null'); } catch { return null; } };

let ctx = null;                 // { sb, session, isOffline, logout }
const OFF = { lock_enabled: false, manager_enabled: false, lock_minutes: 5, has_my_pin: false, version: 0 };
let cfg = { ...OFF };
let lastActive = Date.now(), lastSaved = 0, locked = false, ticker = null;
let activePad = null;           // pad yang sedang menerima papan kekunci fizikal
let localFails = 0, localUntil = 0;   // had cubaan offline (UI sahaja)

export function setupPin(c) {
  ctx = c;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="pinLock" class="pin-dialog" aria-label="Screen locked"><div class="stack pin-box"></div></dialog>
    <dialog id="pinAsk" class="pin-dialog"><div class="stack pin-box"></div></dialog>`);
  const lock = $('pinLock');
  lock.addEventListener('cancel', e => e.preventDefault());
  lock.addEventListener('close', () => { if (locked) setTimeout(() => { if (locked && !lock.open) showLock(); }, 0); });   // Back/Esc tak boleh buka kunci
  const bump = () => { lastActive = Date.now(); if (lastActive - lastSaved > 10000) { lastSaved = lastActive; store.set(K_LAST, String(lastActive)); } };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, () => { if (!locked) bump(); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) idleCheck(); });
  ticker = setInterval(idleCheck, 5000);
  addEventListener('keydown', e => {
    if (!activePad) return;
    if (/^[0-9]$/.test(e.key)) { activePad.press(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { activePad.press('back'); e.preventDefault(); }
  });
}

// Panggil selepas log masuk dengan kata laluan: elak terus terkunci kerana aktiviti lama.
export function markActive() { lastActive = Date.now(); lastSaved = lastActive; store.set(K_LAST, String(lastActive)); store.set(K_LOCK, ''); locked = false; }

// Muat tetapan PIN syarikat (selepas masuk outlet). Talian putus: guna salinan terakhir.
export async function loadPinConfig() {
  let fresh = null, missing = false;
  if (!ctx.isOffline()) {
    const { data, error } = await ctx.sb.rpc('get_pos_pin_config');
    if (!error && data) fresh = data;
    else if (error && /get_pos_pin_config|PGRST202|42883/.test((error.code || '') + ' ' + (error.message || ''))) missing = true;   // Fasa 44 belum dijalankan
  }
  if (fresh) { cfg = fresh; store.set(K_CFG, JSON.stringify(fresh)); }
  else if (missing) { cfg = { ...OFF }; store.set(K_CFG, ''); }
  else { const c = jget(K_CFG); if (c) cfg = c; }
  // PIN ditukar: salinan offline lama tak sah lagi
  const h = jget(K_HASH);
  if (h && (h.version !== cfg.version || h.uid !== ctx.session.user?.id)) store.set(K_HASH, '');
  if (!ctx.isOffline() && !cfg.has_my_pin && (cfg.lock_enabled || (cfg.manager_enabled && ctx.session.isManagerUp))) askNewPin();   // belum ada PIN sendiri
  if (lockOn()) {
    const last = Number(store.get(K_LAST) || 0);   // tiada rekod (kali pertama) = bukan basi, jangan terus kunci
    const stale = last > 0 && Date.now() - last >= cfg.lock_minutes * 60000;
    if (store.get(K_LOCK) === '1' || stale) lockNow();
  } else if (locked) { locked = false; $('pinLock').close(); store.set(K_LOCK, ''); }
}

const lockOn = () => cfg.lock_enabled && cfg.has_my_pin;
export const lockAvailable = () => lockOn();
// Boleh mengunci? Tanpa talian + tiada salinan hash di peranti = tak boleh dibuka semula, jadi jangan kunci.
function canLock() {
  if (!lockOn()) return false;
  if (!ctx.isOffline()) return true;
  const h = jget(K_HASH);
  return !!(h && h.version === cfg.version && h.uid === ctx.session.user?.id);
}
function idleCheck() {
  if (locked || !lockOn()) return;
  if (Date.now() - lastActive >= cfg.lock_minutes * 60000) lockNow();
}
export function lockNow() {
  if (locked || !canLock()) return;
  locked = true; store.set(K_LOCK, '1');
  showLock();
}

// ---------- Semakan PIN ----------
async function sha256Hex(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// Kunci skrin: semak PIN SENDIRI. Pulangkan { ok } | { ok:false, locked, left, needOnline }
async function check(pin) {
  if (!ctx.isOffline()) {
    const { data, error } = await ctx.sb.rpc('verify_pos_pin', { p_pin: pin });
    if (!error && data) {
      if (data.ok) { store.set(K_HASH, JSON.stringify({ uid: ctx.session.user?.id, version: data.version, salt: data.offline_salt, hash: data.offline_hash })); localFails = 0; return { ok: true }; }
      return { ok: false, locked: data.locked_seconds, left: data.left, noPin: data.no_pin };
    }
  }
  if (Date.now() < localUntil) return { ok: false, locked: Math.ceil((localUntil - Date.now()) / 1000) };
  const h = jget(K_HASH);
  if (!h || h.version !== cfg.version || h.uid !== ctx.session.user?.id) return { ok: false, needOnline: true };
  if (await sha256Hex(h.salt + pin) === h.hash) { localFails = 0; return { ok: true }; }
  if (++localFails >= 5) { localFails = 0; localUntil = Date.now() + 60000; return { ok: false, locked: 60 }; }
  return { ok: false, left: 5 - localFails };
}
const failText = r => r.needOnline ? t('Connect to the internet once to check the PIN.')
  : r.noApprover ? t('No manager has set a PIN yet. Ask a manager to set their PIN first.')
  : r.managerOffline ? t('Manager PIN needs an internet connection.')
  : r.locked ? t('Too many wrong tries. Try again in {n}s.', { n: r.locked }) : t('Wrong PIN. {n} tries left.', { n: r.left ?? 0 });

// PIN manager: PIN seorang owner/admin/manager (BUKAN PIN sendiri). Perlu talian; pelayan merekod siapa yang meluluskan.
async function checkManager(pin, what) {
  if (ctx.isOffline()) return { ok: false, managerOffline: true };
  const { data, error } = await ctx.sb.rpc('verify_manager_pin', { p_pin: pin, p_action: what || null });
  if (error || !data) return { ok: false, managerOffline: true };
  if (data.ok) return { ok: true, approver: data.approver };
  return { ok: false, locked: data.locked_seconds, left: data.left, noApprover: data.no_approver };
}

// ---------- Papan nombor ----------
// host: elemen kosong. Pulangkan { press, reset, say }. onDone(pin) dipanggil bila 4 digit dimasukkan.
function makePad(host, onDone) {
  let v = '', busy = false;
  host.innerHTML = `<div class="pin-dots" aria-live="polite">${'<i></i>'.repeat(4)}</div><p class="pin-msg" role="status"></p>
    <div class="pin-keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'].map(k => k === '' ? '<span></span>'
      : `<button type="button" class="pin-key" data-k="${k}" aria-label="${k === 'back' ? esc(t('Delete')) : k}">${k === 'back' ? '⌫' : k}</button>`).join('')}</div>`;
  const dots = [...host.querySelectorAll('.pin-dots i')], msg = host.querySelector('.pin-msg');
  const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < v.length));
  const pad = {
    say(text, bad) { msg.textContent = text || ''; msg.classList.toggle('bad', !!bad); },
    reset() { v = ''; paint(); },
    async press(k) {
      if (busy) return;
      if (k === 'back') { v = v.slice(0, -1); paint(); return; }
      if (v.length >= 4) return;
      v += k; paint();
      if (v.length === 4) { busy = true; const pin = v; await onDone(pin); busy = false; }
    }
  };
  // pointerdown: serta-merta (tekan laju tak tercicir); klik sebenar dibuang supaya tak dikira dua kali
  host.addEventListener('pointerdown', e => { const b = e.target.closest('.pin-key'); if (b) { e.preventDefault(); pad.press(b.dataset.k); } });
  host.addEventListener('click', e => { if (e.target.closest('.pin-key')) e.preventDefault(); });
  return pad;
}

// ---------- Kunci skrin ----------
function showLock() {
  const d = $('pinLock');
  d.querySelector('.pin-box').innerHTML = `<div class="pin-head"><b>${esc(t('POS locked'))}</b><small>${esc(ctx.session.user?.email || '')}</small></div>
    <div class="pin-pad"></div><button type="button" class="btn link" id="pinLogout">${esc(t('Forgot PIN? Log out'))}</button>`;
  const pad = makePad(d.querySelector('.pin-pad'), async pin => {
    pad.say(t('Checking…'));
    const r = await check(pin);
    if (r.ok) { locked = false; store.set(K_LOCK, ''); activePad = null; lastActive = Date.now(); d.close(); return; }
    pad.say(failText(r), true); pad.reset();
  });
  activePad = pad;
  d.querySelector('#pinLogout').onclick = () => { activePad = null; ctx.logout(); };
  if (!d.open) d.showModal();
}

// ---------- PIN manager ----------
// Staf biasa perlu PIN bila suis hidup; manager/admin/owner tidak ditanya (mereka sendiri yang berkuasa).
export const managerPinNeeded = () => cfg.manager_enabled && !ctx.session.isManagerUp;
// Pulangkan Promise<boolean>. Tak perlu PIN = true terus.
export function askManagerPin(what) {
  if (!managerPinNeeded()) return Promise.resolve(true);
  const d = $('pinAsk');
  return new Promise(resolve => {
    let done = false;
    const finish = ok => { if (done) return; done = true; activePad = null; if (d.open) d.close(); resolve(ok); };
    d.querySelector('.pin-box').innerHTML = `<div class="pin-head"><b>${esc(t('Manager PIN'))}</b><small>${esc(what || '')}</small></div>
      <div class="pin-pad"></div><button type="button" class="btn link" id="pinCancel">${esc(t('Cancel'))}</button>`;
    const pad = makePad(d.querySelector('.pin-pad'), async pin => {
      pad.say(t('Checking…'));
      const r = await checkManager(pin, what);
      if (r.ok) { finish(true); return; }
      pad.say(failText(r), true); pad.reset();
    });
    activePad = pad;
    d.querySelector('#pinCancel').onclick = () => finish(false);
    d.addEventListener('close', () => finish(false), { once: true });
    d.showModal();
  });
}

// ---------- Buat PIN sendiri (kali pertama) ----------
// Dipapar bila suis hidup tetapi akaun ini belum ada PIN. Taip dua kali; "Later" boleh (dipapar lagi bila POS dibuka semula).
let makingPin = false;
function askNewPin() {
  if (makingPin) return;
  makingPin = true;
  const d = $('pinAsk');
  let first = null;
  const done = () => { makingPin = false; activePad = null; if (d.open) d.close(); };
  d.querySelector('.pin-box').innerHTML = `<div class="pin-head"><b id="pnTitle"></b><small>${esc(t('4 digits. Only you should know it.'))}</small></div>
    <div class="pin-pad"></div><button type="button" class="btn link" id="pinCancel">${esc(t('Later'))}</button>`;
  const title = d.querySelector('#pnTitle'); title.textContent = t('Create your PIN');
  const pad = makePad(d.querySelector('.pin-pad'), async pin => {
    if (!first) { first = pin; title.textContent = t('Repeat your PIN'); pad.say(''); pad.reset(); return; }
    if (pin !== first) { first = null; title.textContent = t('Create your PIN'); pad.say(t('The two PINs do not match. Try again.'), true); pad.reset(); return; }
    pad.say(t('Saving…'));
    const { data, error } = await ctx.sb.rpc('set_my_pin', { p_pin: pin });
    if (error || !data) { first = null; title.textContent = t('Create your PIN'); pad.say(t('Could not save the PIN. Check your internet and try again.'), true); pad.reset(); return; }
    cfg = data; store.set(K_CFG, JSON.stringify(data));
    markActive(); done();
  });
  activePad = pad;
  d.querySelector('#pinCancel').onclick = done;
  d.addEventListener('close', () => { makingPin = false; }, { once: true });
  d.showModal();
}
