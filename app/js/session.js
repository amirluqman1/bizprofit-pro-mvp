// Sambungan Supabase, akaun yang login, syarikat dan outlet.
import { store } from './ui.js';
import { t } from './i18n.js';

export const ROLE_NAME = { owner: 'Owner', admin: 'Admin', manager: 'Manager', staff: 'Staff' };   // tukar dengan t() semasa papar
export const ALL_OUTLETS = 'all';
// loadAccount(): akaun log masuk tanpa profil (baru daftar / baru dijemput) -> lihat auth.js
export const NO_PROFILE = 'NO_PROFILE';

/* global SUPABASE_URL, SUPABASE_KEY, supabase */
export const sb = (typeof SUPABASE_URL === 'string' && typeof SUPABASE_KEY === 'string')
  ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      // Kunci pelayar (navigator.locks) boleh tersekat selepas log keluar/muat semula
      // pada sesetengah Chrome Android. App ini satu tab, jadi jalankan terus.
      auth: { lock: (_name, _timeout, fn) => fn() }
    })
  : null;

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
  return { name: o?.company_name?.trim() || session.business?.name || 'BizProfit Pro', regNo: o?.company_reg_no?.trim() || '' };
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
// dari BizProfit mahupun POS, supaya peranti kongsi tak menyimpan data akaun lama. (Dipakai juga oleh pos/js/offline.js.)
export const POS_SNAP_PREFIX = 'bp.pos.snap.';
export function clearPosSnapshots() {
  try { Object.keys(localStorage).filter(k => k.startsWith(POS_SNAP_PREFIX)).forEach(k => localStorage.removeItem(k)); } catch { /* mod peribadi: abaikan */ }
}

export function clearSession() {
  clearPosSnapshots();
  Object.assign(session, { user: null, profile: null, business: null, outlets: [], outletId: null, plan: null });
}
