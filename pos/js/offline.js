// Offline POS, Bahagian A: buka dan guna POS tanpa internet.
// Idea: setiap kali POS berjaya memuat data dari database, simpan gambaran (snapshot) dalam tablet. Bila tiada talian,
// muat gambaran itu. Hanya paparan menu + troli; apa-apa yang menulis ke database perlu talian (lihat needOnline di app.js).
// Jangan simpan kata laluan atau token di sini: sesi log masuk diurus oleh supabase-js sendiri.
import { store } from '../../app/js/ui.js';
import { POS_SNAP_PREFIX, clearPosSnapshots } from '../../app/js/session.js';

const PREFIX = POS_SNAP_PREFIX;
const save = (key, obj) => store.set(PREFIX + key, JSON.stringify(obj));
const load = key => { try { const s = store.get(PREFIX + key); return s ? JSON.parse(s) : null; } catch { return null; } };

/* global SUPABASE_URL, SUPABASE_KEY */
// Ada talian ke pelayan? navigator.onLine = false itu pasti putus; true tidak menjamin, jadi tanya pelayan sendiri.
export async function ping(ms = 4000) {
  if (!navigator.onLine) return false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: { apikey: SUPABASE_KEY }, cache: 'no-store', signal: ctl.signal });
    return true;   // sebarang jawapan (walaupun 401) = pelayan boleh dicapai
  } catch { return false; } finally { clearTimeout(timer); }
}

// ----- Akaun: siapa yang log masuk, peranan, outlet. Disimpan supaya POS boleh dibuka tanpa talian. -----
export function saveAccount(session) {
  save('account', { user: { id: session.user.id, email: session.user.email }, profile: session.profile, business: session.business, outlets: session.outlets, plan: session.plan });
}
// Pulangkan data akaun HANYA jika pengguna sama dengan yang pernah log masuk di tablet ini.
export function loadAccount(userId) {
  const a = load('account');
  return a && a.user?.id === userId ? a : null;
}
// Pengguna yang sesinya disimpan supabase-js (kunci "sb-<projek>-auth-token"); dipakai bila tiada talian.
export function cachedUser() {
  try {
    const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
    const u = JSON.parse(store.get(`sb-${ref}-auth-token`) || 'null')?.user;
    return u?.id && loadAccount(u.id) ? { id: u.id, email: u.email } : null;
  } catch { return null; }
}

// ----- Data outlet: menu, kategori, modifier, pilihan, add-on, kaedah bayar, tetapan, shift -----
const entries = m => (m ? [...m.entries()] : []);
export function saveData(st) {
  if (!st.outletId || !st.menus?.length) return;   // jangan timpa gambaran baik dengan data kosong
  save('data.' + st.outletId, {
    savedAt: Date.now(),
    settings: st.settings, menus: st.menus, categories: st.categories, methods: st.methods,
    shift: st.shift, shiftReady: st.shiftReady, hasDiscount: st.hasDiscount, hasOfflinePay: st.hasOfflinePay,
    hasMods: st.hasMods, hasAddons: st.hasAddons, hasVariants: st.hasVariants,
    allGroups: st.allGroups, modGroups: st.modGroups,
    menuAddonGroup: entries(st.menuAddonGroup), modLinks: entries(st.modLinks), variants: entries(st.variants), addonLinks: entries(st.addonLinks)
  });
}
// Pulihkan ke `st`. Pulangkan false jika tiada gambaran untuk outlet ini.
export function restoreData(st) {
  const d = load('data.' + st.outletId);
  if (!d) return false;
  Object.assign(st, {
    settings: d.settings || {}, menus: d.menus || [], categories: d.categories || [], methods: d.methods || [],
    shift: d.shift || null, shiftReady: !!d.shiftReady, hasDiscount: !!d.hasDiscount, hasOfflinePay: !!d.hasOfflinePay,
    hasMods: !!d.hasMods, hasAddons: !!d.hasAddons, hasVariants: !!d.hasVariants,
    allGroups: d.allGroups || [], modGroups: d.modGroups || [],
    menuAddonGroup: new Map(d.menuAddonGroup), modLinks: new Map(d.modLinks), variants: new Map(d.variants), addonLinks: new Map(d.addonLinks)
  });
  return true;
}
// ----- Bil terbuka di pelayan (order + item): untuk senarai "Open bills" semasa tiada talian -----
export const saveBills = (outletId, orders, items) => save('bills.' + outletId, { savedAt: Date.now(), orders, items });
export const loadBills = outletId => load('bills.' + outletId) || { orders: [], items: [] };
// Padam semua gambaran (bila log keluar) supaya tablet kongsi tak simpan data akaun lama.
export const clearSnapshots = clearPosSnapshots;
