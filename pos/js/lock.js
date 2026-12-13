// Kunci PIN POS (6 digit): kunci skrin pada tablet ini sahaja, SELEPAS log masuk biasa.
// Ini bukan keselamatan data (data dilindungi RLS + sesi log masuk); ia hanya halang orang yang memegang tablet.
// Disimpan di peranti (localStorage) sebagai hash PBKDF2 + salt; PIN asal tak disimpan dan tak masuk database.
// Hanya owner/admin boleh hidup/tukar/matikan (Settings dalam menu ☰). PIN pilihan: tiada PIN = tiada kunci.
// Kunci keluar bila: (1) tiada sentuhan selama N minit (N boleh ditetapkan; 0 = serta-merta bila keluar app / buka semula),
// (2) POS dibuka semula selepas ditutup. PIN salah 5 kali: papan kekunci dikunci, mesti guna kata laluan akaun.
import { $, store, toast } from '../../app/js/ui.js';
import { t } from '../../app/js/i18n.js';
import { sb, session } from '../../app/js/session.js';

const CFG = 'bp.pos.lock';            // JSON { h, s, m } (hash, salt, minit)
const AT = 'bp.pos.lock.at';          // sentuhan terakhir (ms)
const ON = 'bp.pos.lock.on';          // '1' selagi terkunci (supaya tutup/buka app tak melepaskan kunci)
export const LEN = 6;
export const MAX_TRIES = 5;
export const MINS = [0, 1, 5, 15, 30];   // 0 = serta-merta
const ITER = 100000;

const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const canHash = () => !!(globalThis.crypto?.subtle && globalThis.crypto.getRandomValues);
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256));
}
function readCfg() {
  try { const c = JSON.parse(store.get(CFG) || 'null'); return c && c.h && c.s ? { h: c.h, s: c.s, m: MINS.includes(c.m) ? c.m : 5 } : null; } catch { return null; }
}
export const lockOn = () => !!readCfg();
export const lockMins = () => readCfg()?.m ?? 5;
export const isLocked = () => store.get(ON) === '1';
export const validPin = p => new RegExp(`^\\d{${LEN}}$`).test(p || '');

export async function setPin(pin, mins) {
  if (!validPin(pin) || !canHash()) return false;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  store.set(CFG, JSON.stringify({ h: b64(await hashPin(pin, salt)), s: b64(salt), m: MINS.includes(mins) ? mins : lockMins() }));
  touch(true);
  return true;
}
export function setMins(m) { const c = readCfg(); if (c && MINS.includes(m)) store.set(CFG, JSON.stringify({ ...c, m })); }
export function clearLock() { store.set(CFG, ''); store.set(ON, ''); store.set(AT, ''); hide(); }
async function pinOk(pin) {
  const c = readCfg(); if (!c || !canHash()) return false;
  const h = await hashPin(pin, unb64(c.s));
  const want = unb64(c.h);
  let diff = h.length ^ want.length;
  for (let i = 0; i < h.length; i++) diff |= h[i] ^ (want[i] ?? 0);
  return diff === 0;
}

// ----- Sentuhan terakhir -----
let last = Date.now(), lastSaved = 0;
function touch(force) {
  if (isLocked()) return;   // sentuhan pada skrin kunci tak dikira
  last = Date.now();
  if (force || last - lastSaved > 5000) { lastSaved = last; store.set(AT, String(last)); }
}
const away = () => Date.now() - (Number(store.get(AT)) || last);
const due = () => { const c = readCfg(); return !!c && (c.m === 0 || away() >= c.m * 60000); };

// ----- Skrin kunci -----
let entry = '', tries = 0, busy = false, started = false, mode = 'pin';
const dlg = () => $('lockDialog');
function paint() {
  const dots = $('lockDots'); if (!dots) return;
  dots.innerHTML = Array.from({ length: LEN }, (_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('');
  $('lockPinBox').hidden = mode !== 'pin';
  $('lockPwForm').hidden = mode !== 'pw';
  $('lockPwBack').hidden = tries >= MAX_TRIES;
}
function show(msg) {
  if (!started) return;
  store.set(ON, '1');
  entry = ''; tries = 0; mode = 'pin';
  $('lockMsg').hidden = true; $('lockMsg').textContent = '';
  if (msg) { $('lockMsg').textContent = msg; $('lockMsg').hidden = false; }
  $('lockWho').textContent = session.user?.email || '';
  paint();
  document.body.classList.add('is-locked');   // sembunyikan skrin POS di belakang (jeda singkat bila dialog ditutup paksa)
  if (!dlg().open) dlg().showModal();
}
function hide() { document.body.classList.remove('is-locked'); if (dlg()?.open) dlg().close(); }
function unlock() { store.set(ON, ''); touch(true); hide(); }
export function lockNow(msg) { if (readCfg()) show(msg); }

async function press(d) {
  if (busy || mode !== 'pin' || entry.length >= LEN) return;
  entry += d; paint();
  if (entry.length < LEN) return;
  busy = true;
  const ok = await pinOk(entry);
  busy = false;
  if (ok) { entry = ''; unlock(); return; }
  tries++; entry = '';
  if (tries >= MAX_TRIES) { mode = 'pw'; $('lockMsg').textContent = t('Too many wrong PINs. Enter your account password to unlock.'); $('lockMsg').hidden = false; paint(); $('lockPw').focus(); return; }
  $('lockMsg').textContent = t('Wrong PIN. {n} tries left.', { n: MAX_TRIES - tries }); $('lockMsg').hidden = false;
  dlg().classList.remove('shake'); void dlg().offsetWidth; dlg().classList.add('shake');
  paint();
}
function back() { if (busy || mode !== 'pin') return; entry = entry.slice(0, -1); paint(); }

// Lupa PIN / terlalu banyak salah: sahkan dengan kata laluan akaun yang sedang log masuk (tak perlu log keluar, jualan belum dihantar kekal).
async function unlockWithPassword() {
  const pw = $('lockPw').value;
  if (!pw) return;
  $('lockPwBtn').disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email: session.user.email, password: pw });
  $('lockPwBtn').disabled = false;
  if (error) {
    $('lockMsg').textContent = /fetch|network/i.test(error.message || '') ? t('Connect to the internet to unlock with your password.') : t('Wrong password.');
    $('lockMsg').hidden = false; return;
  }
  $('lockPw').value = '';
  unlock();
  toast(t('Unlocked. You can set a new PIN in the menu.'));
}

function onVisibility() {
  if (!readCfg()) return;
  if (document.visibilityState === 'hidden') { store.set(AT, String(last)); if (readCfg().m === 0) show(); return; }
  if (due()) show();
}

// Panggil sekali selepas HTML sedia. Selepas log masuk, panggil checkOnOpen().
export function setupLock() {
  if (started) return;
  started = true;
  dlg().addEventListener('cancel', e => e.preventDefault());   // Esc / Back tak boleh tutup kunci
  // Chrome tak membenarkan 'cancel' dihalang kali kedua (Esc dua kali / Back Android): kalau tertutup padahal masih terkunci, buka semula.
  dlg().addEventListener('close', () => { if (isLocked() && readCfg()) queueMicrotask(() => { if (!dlg().open) dlg().showModal(); }); });
  $('lockKeys').addEventListener('click', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    b.dataset.k === 'x' ? back() : press(b.dataset.k);
  });
  document.addEventListener('keydown', e => {
    if (!dlg().open || mode !== 'pin') return;
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') back();
  });
  $('lockForgot').onclick = () => { if (mode !== 'pw') { mode = 'pw'; paint(); $('lockPw').focus(); } };
  $('lockPwBack').onclick = () => { if (tries < MAX_TRIES) { mode = 'pin'; paint(); } };
  $('lockPwForm').addEventListener('submit', e => { e.preventDefault(); unlockWithPassword(); });
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => touch(false), true));
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', () => { if (readCfg() && !isLocked()) { store.set(AT, String(last)); if (readCfg().m === 0) store.set(ON, '1'); } });
  setInterval(() => { if (readCfg() && !isLocked() && !document.hidden && due()) show(); }, 5000);
}

// Dipanggil bila POS dibuka / selepas log masuk: kunci kalau masih terkunci atau dah lama ditinggalkan.
export function checkOnOpen() {
  if (!readCfg()) { store.set(ON, ''); return; }
  if (isLocked() || due()) show(); else touch(true);
}

// ----- Settings (menu ☰): owner/admin sahaja -----
export function paintSettings() {
  const box = $('lockSettings'); if (!box) return;
  box.hidden = !session.isAdminUp;
  if (box.hidden) return;
  const on = lockOn();
  $('lockState').textContent = on ? t('PIN lock is on.') : t('PIN lock is off.');
  $('lockSetBtn').textContent = on ? t('Change PIN') : t('Set PIN');
  $('lockOffBtn').hidden = !on;
  $('lockMinsRow').hidden = !on;
  $('lockMins').innerHTML = MINS.map(m => `<option value="${m}"${m === lockMins() ? ' selected' : ''}>${m === 0 ? t('Right away') : t('{n} min', { n: m })}</option>`).join('');
}
export function setupLockSettings(closeMenu) {
  $('lockSetBtn').onclick = () => { closeMenu(); $('pinNew').value = ''; $('pinNew2').value = ''; $('pinMsg').hidden = true; $('pinSetDialog').showModal(); $('pinNew').focus(); };
  $('pinCancel').onclick = () => $('pinSetDialog').close();
  $('pinSetForm').addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('pinNew').value, b = $('pinNew2').value;
    const err = !canHash() ? t('This browser cannot protect a PIN. Use https.') : !validPin(a) ? t('PIN must be {n} digits.', { n: LEN }) : a !== b ? t('The two PINs do not match.') : '';
    if (err) { $('pinMsg').textContent = err; $('pinMsg').hidden = false; return; }
    await setPin(a, lockOn() ? lockMins() : 5);
    $('pinSetDialog').close();
    toast(t('PIN saved.')); paintSettings();
  });
  $('lockMins').onchange = () => { setMins(Number($('lockMins').value)); toast(t('Saved.')); };
  $('lockOffBtn').onclick = () => { if (!confirm(t('Turn off the PIN lock on this tablet?'))) return; clearLock(); paintSettings(); toast(t('PIN lock is off.')); };
}
