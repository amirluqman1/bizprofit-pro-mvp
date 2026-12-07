// Sambungan Supabase, akaun yang login, syarikat dan outlet.
import { store, esc } from './ui.js';
import { t } from './i18n.js';

export const ROLE_NAME = { owner: 'Owner', admin: 'Admin', manager: 'Manager', staff: 'Staff' };   // tukar dengan t() semasa papar
export const ALL_OUTLETS = 'all';
// loadAccount(): akaun log masuk tanpa profil (baru daftar / baru dijemput) -> lihat auth.js
export const NO_PROFILE = 'NO_PROFILE';

/* global SUPABASE_URL, SUPABASE_KEY, supabase */

// ===== Kunci peranti (Fasa 39): satu akaun satu fon =====
// Setiap pelayar/fon/APK ada ID rawak sendiri, dihantar dalam header `x-device-id` pada setiap permintaan.
// Database (device_gate) menolak peranti yang tak dibenarkan dengan HTTP 403 kod `device_locked`.
let memDevice = null;   // jika localStorage gagal (mod peribadi): ID hanya untuk sesi ini
export function deviceId() {
  let id = store.get('bp.device');
  if (typeof id !== 'string' || id.length < 16) {
    id = memDevice || (globalThis.crypto?.randomUUID ? crypto.randomUUID()
      : Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 10).padEnd(8, '0')).join(''));
    store.set('bp.device', id);
  }
  memDevice = id;
  return id;
}
function deviceLabel() {
  const ua = navigator.userAgent || '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [window.Capacitor ? 'APK' : 'Web', os, br].filter(Boolean).join(' · ');
}

// Skrin sekat (satu sahaja). Gaya sebaris supaya berfungsi di app dan POS.
let lockShown = false;
export function showDeviceLocked(kind = 'device') {
  if (lockShown || typeof document === 'undefined') return;
  lockShown = true;
  const d = document.createElement('div');
  d.id = 'deviceLock';
  d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:#0D1420;color:#fff;text-align:center;font-family:system-ui,sans-serif';
  d.innerHTML = `<div style="max-width:360px"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3"/></svg>
    <h2 style="margin:12px 0 8px">${esc(kind === 'suspended' ? t('This account is suspended') : t('This account is locked to another device'))}</h2>
    <p style="opacity:.85;line-height:1.5">${esc(kind === 'suspended'
      ? t('Your plan no longer covers this many accounts. Ask the owner to renew or upgrade the plan; the account opens again once it is paid. Your records are kept.')
      : t('Each account works on one device only. Ask your owner or admin to reset this account\'s device in Menu, then open the app again.'))}</p>
    <button id="dlOut" style="margin-top:16px;padding:12px 20px;border:0;border-radius:10px;font-size:16px;font-weight:600;cursor:pointer">${esc(t('Log out'))}</button></div>`;
  document.body.appendChild(d);
  d.querySelector('#dlOut').onclick = async () => {
    try { await sb?.auth.signOut(); } catch { /* abaikan */ }
    location.reload();
  };
}

// fetch dengan header peranti. Jika pelayar menolak header (CORS) pada permintaan PERTAMA, cuba sekali tanpa header
// supaya app tak mati (kunci peranti tak berfungsi, tapi semuanya lain jalan). 'unknown' -> 'ok' | 'off'.
let headerState = 'unknown';
async function deviceFetch(input, init) {
  const send = async withHeader => {
    if (!withHeader) return fetch(input, init);
    const h = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    h.set('x-device-id', deviceId());
    return input instanceof Request ? fetch(new Request(input, { headers: h }), init) : fetch(input, { ...init, headers: h });
  };
  let res;
  if (headerState === 'unknown') {
    try { res = await send(true); headerState = 'ok'; }
    catch (e) {
      if (!(e instanceof TypeError)) throw e;
      res = await send(false);      // kalau ini juga gagal: memang tiada talian (lontar ralat)
      headerState = 'off';
    }
  } else res = await send(headerState === 'ok');
  if (res.status === 403 && String(res.url).includes('/rest/v1/')) {
    res.clone().json().then(j => { if (j?.code === 'device_locked') showDeviceLocked(); else if (j?.code === 'account_suspended') showDeviceLocked('suspended'); }).catch(() => {});
  }
  return res;
}

export const sb = (typeof SUPABASE_URL === 'string' && typeof SUPABASE_KEY === 'string')
  ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      // Kunci pelayar (navigator.locks) boleh tersekat selepas log keluar/muat semula
      // pada sesetengah Chrome Android. App ini satu tab, jadi jalankan terus.
      auth: { lock: (_name, _timeout, fn) => fn() },
      global: { fetch: deviceFetch }
    })
  : null;

// Daftar peranti ini untuk akaun yang log masuk. Pulangkan 'ok' atau 'blocked'.
// Fungsi belum wujud / tiada talian / ralat lain: anggap 'ok' (jangan kunci sesiapa kerana ralat).
// Tandakan log masuk SEBENAR (kata laluan): peranti ini mengambil alih sebagai peranti aktif akaun (Fasa 41).
// Buka semula app dengan sesi sedia ada TIDAK mengambil alih (supaya peranti lama tak mencuri semula).
export function markLogin() { store.set('bp.takeover', '1'); }
async function registerDevice() {
  const takeover = store.get('bp.takeover') === '1';
  try {
    let r = await sb.rpc('register_device', { p_device: deviceId(), p_label: deviceLabel(), p_takeover: takeover });
    if (r.error && takeover) r = await sb.rpc('register_device', { p_device: deviceId(), p_label: deviceLabel() });   // DB lama (Fasa 39 sahaja)
    if (!r.error && takeover) store.set('bp.takeover', '');
    return !r.error && r.data === 'blocked' ? 'blocked' : 'ok';
  } catch { return 'ok'; }
}

export const session = {
  user: null,       // { id, email }
  profile: null,    // { role, outlet_id }
  business: null,   // { id, name }
  outlets: [],      // [{ id, name, company_name, company_reg_no }] yang boleh diakses
  outletId: null,   // outlet dipilih, atau ALL_OUTLETS (owner sahaja)
  plan: null,       // pakej berkuat kuasa: 'free' | 'pro' | 'business' (dari current_plan())
  get role() { return this.profile?.role; },
  get isOwner() { return this.role === 'owner'; },
  // Admin = kuasa owner, tetapi untuk outlet sendiri sahaja (dikunci di database).
  get isAdminUp() { return this.role === 'owner' || this.role === 'admin'; },
  get isManagerUp() { return this.isAdminUp || this.role === 'manager'; }
};

const listeners = new Set();
export function onOutletChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function setOutlet(id) {
  session.outletId = id;
  store.set('bp.outlet', id);
  listeners.forEach(fn => fn(id));
}

export function outletName(id = session.outletId) {
  if (id === ALL_OUTLETS) return t('All outlets');
  return session.outlets.find(o => o.id === id)?.name || '';
}

// Syarikat berdaftar bagi outlet (setiap outlet boleh ada syarikat sendiri).
export function outletCompany(id) {
  const o = session.outlets.find(x => x.id === id);
  return { name: o?.company_name?.trim() || session.business?.name || 'OutletCFO', regNo: o?.company_reg_no?.trim() || '' };
}

// Senarai outlet + hari mula minggu (Fasa 24). Jika kolum belum wujud, muat tanpa dan anggap Isnin.
async function loadOutlets() {
  const r = await sb.from('outlets').select('id,name,company_name,company_reg_no,week_start').order('name');
  if (!r.error) return r;
  return sb.from('outlets').select('id,name,company_name,company_reg_no').order('name');
}

// Hari mula minggu untuk outlet dipilih (0 = Ahad ... 6 = Sabtu). Semua outlet: guna nilai yang sama
// jika semua outlet seragam, kalau tidak Isnin.
export function weekStartDay() {
  const list = session.outletId === ALL_OUTLETS ? session.outlets : session.outlets.filter(o => o.id === session.outletId);
  const set = new Set(list.map(o => o.week_start ?? 1));
  return set.size === 1 ? [...set][0] : 1;
}

// Muat profil, syarikat dan outlet. Pulangkan mesej ralat, atau null jika berjaya.
export async function loadAccount(user) {
  session.user = user;
  // Daftar peranti DAHULU (sebelum baca data lain): dalam mod enforce peranti tak aktif ditolak pada permintaan lain,
  // jadi log masuk baru mesti sempat mengambil alih melalui register_device (Fasa 42).
  if (await registerDevice() === 'blocked') { showDeviceLocked(); return t('This account is locked to another device'); }
  const { data: p, error: pe } = await sb.from('staff_profiles')
    .select('role,outlet_id').eq('user_id', user.id).maybeSingle();
  if (pe) return t('Could not load profile. Check your internet and try again.');
  if (!p) return NO_PROFILE;
  session.profile = p;

  const [{ data: biz }, { data: outlets, error: oe }] = await Promise.all([
    sb.from('businesses').select('*').maybeSingle(),   // '*' supaya tak gagal sebelum kolum pakej wujud
    loadOutlets()
  ]);
  if (oe) return t('Could not load the outlet list.');
  session.business = biz || null;
  // Pakej berkuat kuasa. Jika fungsi belum wujud (migration Fasa 12 belum dijalankan), jangan kunci apa-apa.
  const { data: plan, error: planErr } = await sb.rpc('current_plan');
  session.plan = !planErr && ['free', 'pro', 'business'].includes(plan) ? plan : 'business';
  session.outlets = session.isOwner ? (outlets || []) : (outlets || []).filter(o => o.id === p.outlet_id);
  if (!session.outlets.length) return t('No outlets available for this account.');

  const saved = store.get('bp.outlet');
  const valid = id => id && (session.outlets.some(o => o.id === id) || (session.isOwner && id === ALL_OUTLETS));
  session.outletId = valid(saved) ? saved
    : session.isOwner && session.outlets.length > 1 ? ALL_OUTLETS
    : (session.outlets.find(o => o.id === p.outlet_id) || session.outlets[0]).id;
  return null;
}

// Gambaran offline POS (bp.pos.snap.*) mengandungi menu, harga dan senarai outlet. Dipadam setiap kali log keluar,
// dari OutletCFO mahupun POS, supaya peranti kongsi tak menyimpan data akaun lama. (Dipakai juga oleh pos/js/offline.js.)
export const POS_SNAP_PREFIX = 'bp.pos.snap.';
export function clearPosSnapshots() {
  try { Object.keys(localStorage).filter(k => k.startsWith(POS_SNAP_PREFIX)).forEach(k => localStorage.removeItem(k)); } catch { /* mod peribadi: abaikan */ }
}

export function clearSession() {
  clearPosSnapshots();
  Object.assign(session, { user: null, profile: null, business: null, outlets: [], outletId: null, plan: null });
}
