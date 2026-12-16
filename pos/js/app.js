// OutletCFO POS: ambil order, bil terbuka, bayar, resit.
// Semua harga, jumlah dan baki muktamad dikira oleh DATABASE (pos_pay_order, Fasa 19).
// App ini hanya papar anggaran dan menghantar menu + kuantiti.
import { $, esc, icon, toast } from '../../app/js/ui.js';
import { sb, session, loadAccount, NO_PROFILE, markLogin } from '../../app/js/session.js';
import { rm, todayKL, addDays } from '../../app/js/format.js';
import { t, getLang, setLang, applyStatic, locale } from '../../app/js/i18n.js';
import * as printer from './printer.js';
import { setupShift, loadShift, restoreShift, needsShift, renderShiftToday } from './shift.js';
import { loadModifiers, needsSheet, pickItem, priceLabel, hasAddonPrice, modSig, setupModifiers } from './modifiers.js';
import { sen, unitSen, subtotalSen, discountSen, discountUnits } from './calc.js';
import { setupRefund, openRefund, refundTotals } from './refund.js';
import { setupSplit, openSplit, splitReady } from './split.js';
import { setupTheme, renderThemeList } from './theme.js';
import { ping, saveAccount, loadAccount as loadAccountSnapshot, cachedUser, saveData, restoreData, clearSnapshots, saveBills, loadBills } from './offline.js';
import { outbox } from './outbox.js';
import { setupPin, loadPinConfig, markActive, lockNow, lockAvailable, managerPinNeeded, askManagerPin } from './pin.js';
import { pushLayer, dropLayer } from './backstack.js';
import { setupMenuEdit, canEdit, categoryList, sortedMenus, catKey, colorOf, openMenuDialog, openCategoryDialog, OTHER } from './menu-edit.js';

const OUTLET_KEY = 'bp.pos.outlet';
// Outlet dipilih disimpan untuk sesi pelayar ini sahaja (sessionStorage): muat semula tak tanya semula, tapi buka POS
// semula (tab/app ditutup) atau dari tablet lain TIDAK terus masuk outlet lama. Hanya akaun berbilang outlet (owner) terkesan.
const pickedOutlet = {
  get() { try { return sessionStorage.getItem(OUTLET_KEY); } catch { return null; } },
  set(v) { try { sessionStorage.setItem(OUTLET_KEY, v || ''); } catch { /* abaikan */ } }
};
const isCash = name => /tunai|cash/i.test(name || '');
const uuid = () => crypto.randomUUID();
const errText = e => e?.message || t('Unknown error.');

const st = {
  outletId: null, settings: {}, menus: [], categories: [], cat: null, methods: [],
  offline: false,      // tiada talian ke pelayan: guna gambaran tersimpan (offline.js)
  pending: 0, pendingErr: 0,   // jualan/bil dalam peti keluar (outbox.js) yang belum dihantar / ditolak pelayan
  editing: false,      // mod Edit menu (owner/admin)
  view: 'order', openCount: 0,
  cart: null,          // lihat newCart()
  lastReceipt: null,   // { order, items } untuk cetak semula
  lastOrderId: null    // order yang baru dibayar (untuk ambil resit semula kalau pertama kali gagal)
};

const newCart = () => ({ id: uuid(), existing: false, orderNo: null, type: 'makan_sini', table: '', label: '', lines: [] });
// Baris troli: { key, id, menuId, name, price (harga asas), mods: [{id?, group, name, price}], qty, origQty, note, origNote, saved, removed }
// Harga seunit = harga asas + jumlah modifier (anggaran sahaja; DB kira muktamad).
const modCol = () => (st.hasMods ? ',modifiers' : '') + (st.hasAddons ? ',parent_item_id' : '');   // lajur Fasa 25 / 27
// Add-on (Fasa 27): baris sendiri dengan parentId = id baris induk. Susun: induk, kemudian add-on di bawahnya.
const childrenOf = (lines, id) => lines.filter(x => x.parentId === id);
function nested(lines, pid = 'parentId') {
  const ids = new Set(lines.map(x => x.id));
  const tops = lines.filter(x => !x[pid] || !ids.has(x[pid]));
  return tops.flatMap(p => [p, ...lines.filter(x => x[pid] === p.id)]);
}

// ================= Mula =================
applyStatic();
setupTheme();
boot();

async function boot() {
  if (!sb) { $('boot').textContent = t('App configuration is missing.'); return; }
  st.offline = !(await ping());
  let user = null;
  // Tiada talian: jangan panggil sb.auth (ia cuba segarkan token dan boleh tergantung); guna sesi tersimpan.
  if (st.offline) user = cachedUser();
  else { const { data } = await sb.auth.getSession(); user = data.session?.user || null; }
  if (user) await afterLogin(user);
  else showLogin(st.offline ? t('Connect to the internet to log in.') : undefined);
}

function showLogin(msg) {
  $('boot').hidden = true; $('app').hidden = true; $('pickOutlet').hidden = true;
  $('login').hidden = false;
  $('loginMsg').hidden = !msg; $('loginMsg').textContent = msg || '';
}

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('loginBtn').disabled = true;
  const { data, error } = await sb.auth.signInWithPassword({ email: $('loginEmail').value.trim(), password: $('loginPw').value });
  $('loginBtn').disabled = false;
  if (error) { showLogin(/fetch|network/i.test(error.message || '') ? t('No internet connection.') : t('Wrong email or password.')); return; }
  markLogin(); markActive();
  await afterLogin(data.user);
});

async function afterLogin(user) {
  if (st.offline) {
    const acc = loadAccountSnapshot(user.id);
    if (!acc) { showLogin(t('Connect to the internet to log in.')); return; }
    Object.assign(session, acc);
  } else {
    const err = await loadAccount(user);
    if (err === NO_PROFILE) { showLogin(t('This account has no business yet. Open OutletCFO to set it up first.')); return; }
    if (err) { showLogin(err); return; }
    saveAccount(session);
  }
  // Keutamaan: akaun satu outlet (terkunci) > pautan dari OutletCFO (?outlet=) > pilihan sesi ini > tanya.
  const fromLink = new URLSearchParams(location.search).get('outlet');
  const has = id => !!id && session.outlets.some(o => o.id === id);
  if (session.outlets.length === 1) st.outletId = session.outlets[0].id;
  else if (has(fromLink)) { st.outletId = fromLink; pickedOutlet.set(fromLink); }
  else if (has(pickedOutlet.get())) st.outletId = pickedOutlet.get();
  else { pickOutlet(); return; }
  if (fromLink) history.replaceState(null, '', location.pathname);   // buang ?outlet= supaya "Change outlet" tak melantun balik
  await enter();
}

function pickOutlet() {
  $('boot').hidden = true; $('login').hidden = true; $('app').hidden = true;
  $('pickOutlet').hidden = false;
  $('outletList').innerHTML = session.outlets.map(o => `<button type="button" class="btn ghost big outlet-btn" data-outlet="${esc(o.id)}">${esc(o.name)}</button>`).join('');
}
$('outletList').addEventListener('click', async e => {
  const b = e.target.closest('[data-outlet]');
  if (!b) return;
  st.outletId = b.dataset.outlet;
  pickedOutlet.set(st.outletId);
  await enter();
});

let pinReady = false;
async function enter() {
  $('boot').hidden = true; $('login').hidden = true; $('pickOutlet').hidden = true;
  $('app').hidden = false;
  if (!pinReady) { setupPin({ sb, session, isOffline: () => st.offline, logout: () => { if (st.pending > 0) { alert(t('Send unsent sales before logging out.')); return; } $('logout').onclick(); } }); pinReady = true; }
  await loadPinConfig().catch(() => {});
  $('lockNow').hidden = !lockAvailable();
  $('topOutlet').textContent = session.outlets.find(o => o.id === st.outletId)?.name || '';
  $('whoami').textContent = `${session.user.email} · ${session.outlets.find(o => o.id === st.outletId)?.name || ''}`;
  $('openDrawer').hidden = !session.isManagerUp;   // buka laci tanpa jualan: manager ke atas sahaja
  st.cart = newCart();
  if (!menuEditReady) { setupDialogs(); setupShift({ st, onChange: () => saveData(st), syncNow: syncOutbox }); menuEditReady = true; }
  document.querySelector('[data-view="summary"]').hidden = !session.isManagerUp;   // tab Summary: manager ke atas
  $('editMenuBtn').hidden = !canEdit();
  if (st.offline) {
    if (!restoreData(st)) { toast(t('No offline data for this outlet yet. Open it once with internet.'), 'error'); pickOutlet(); return; }
    restoreShift(st.shift, st.shiftReady);
  } else {
    await loadOutletData();
  }
  paintNet();
  await paintSync();
  outbox.persist();   // minta Chrome kekalkan simpanan (bil belum dihantar tak boleh hilang)
  renderOrder();
  refreshOpenCount();
  if (!st.offline) syncOutbox();
  printer.start().then(paintPrinter);   // sambung semula printer terakhir; cuba lagi sendiri kalau belum hidup
}

// Fasa 33 dijalankan? (pos_offline_ready). Kalau belum, jual/bayar offline dimatikan (simpan bil masih boleh).
async function loadOfflineSupport() {
  const { data, error } = await sb.rpc('pos_offline_ready');
  st.hasOfflinePay = !error && data === true;
}

async function loadOutletData() {
  await Promise.all([loadSettings(), loadMenus(), loadMethods(), loadShift(), loadDiscountSupport(), loadOfflineSupport(),
    splitReady().then(ok => { st.hasSplit = ok; })]);   // Fasa 43: pecah bil
  saveData(st);   // gambaran untuk bila tiada talian
}

// ================= Talian: sambung semula automatik =================
const needOnline = () => {
  if (!st.offline) return false;
  toast(t('You are offline. Connect to the internet to do this.'), 'error');
  return true;
};
function paintNet() { $('netChip').hidden = !st.offline; }
async function checkNet() {
  const ok = await ping();
  if (ok && st.offline) {
    if ($('app').hidden) { location.reload(); return; }   // belum masuk (cth. belum log masuk): mula semula dengan talian
    const before = { menus: st.menus };
    st.offline = false; paintNet();
    await loadOutletData();
    if (!st.menus.length && before.menus.length) { st.menus = before.menus; toast(t('Could not load the menu.'), 'error'); }   // jangan kosongkan menu kalau muat semula gagal
    renderOrder(); refreshOpenCount(); syncOutbox();
    toast(t('Back online.'));
  } else if (!ok && !st.offline && !$('app').hidden) { st.offline = true; paintNet(); toast(t('You are offline. Connect to the internet to do this.'), 'error'); }
}
addEventListener('offline', () => { if (!st.offline && !$('app').hidden) { st.offline = true; paintNet(); } });
addEventListener('online', checkNet);
setInterval(() => { if (st.offline) checkNet(); }, 10000);

async function loadSettings() {
  const { data, error } = await sb.from('pos_settings').select('*').eq('outlet_id', st.outletId).maybeSingle();
  if (error) toast(t('Could not load POS settings. Has the POS database update (Fasa 19) been applied?'), 'error');
  st.settings = data || {};
}
let menuEditReady = false;
// Dialog yang dibina melalui JS (Edit menu, pilih item, refund) membawa teks bahasa waktu dibina: bina semula bila bahasa bertukar.
function setupDialogs() {
  setupMenuEdit({ st, reload: loadMenus, render: renderOrder });
  setupModifiers({ st, reload: loadMenus, render: renderOrder }, canEdit());
  setupRefund();
  setupSplit();
}
async function loadMenus() {
  const [{ data, error }, cats] = await Promise.all([
    sb.from('menu_items').select('id,name,selling_price,category,available,sort_order')
      .eq('outlet_id', st.outletId).gte('selling_price', 0).order('sort_order').order('name'),
    sb.from('menu_categories').select('name,color,sort_order').eq('outlet_id', st.outletId)]);
  if (error) { toast(t('Could not load the menu.'), 'error'); st.menus = []; return; }
  st.menus = data || [];
  st.categories = cats.error ? [] : (cats.data || []);   // sebelum Fasa 22: tiada warna/susunan kategori
  await loadModifiers(st);                                // sebelum Fasa 25: tiada modifier
  // Menu berharga RM0 (cth. Food Cost tanpa harga) disorok, kecuali ada add-on tersedia: harga datang dari add-on.
  st.menus = st.menus.filter(m => Number(m.selling_price) > 0 || hasAddonPrice(st, m.id));
  if (menuEditReady) saveData(st);   // selepas edit menu: kemas kini gambaran offline
}
// Fasa 32 (diskaun): lajur pos_orders.discount_amount wujud? Kalau belum, butang diskaun disembunyi.
async function loadDiscountSupport() {
  const { error } = await sb.from('pos_orders').select('discount_amount').limit(1);
  st.hasDiscount = !error;
}
async function loadMethods() {
  const { data } = await sb.from('payment_methods').select('name').order('name');
  st.methods = (data || []).map(p => p.name);
  st.methods.sort((a, b) => Number(isCash(b)) - Number(isCash(a)));   // tunai dahulu
}

// ================= Navigasi =================
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
function showView(v) {
  if (v !== 'order' && v !== 'bills' && needOnline()) return;   // Today / Summary dibaca dari database (bil terbuka ada versi offline)
  // Summary: manager ke atas sahaja (staff tak patut nampak jualan keseluruhan). Hanya paparan; data dilindungi RLS.
  const canSummary = session.isManagerUp;
  document.querySelector('[data-view="summary"]').hidden = !canSummary;
  if (v === 'summary' && !canSummary) v = 'order';
  st.view = v;
  if (v === 'order') dropLayer('view'); else pushLayer('view', () => showView('order'));   // Back dari tab lain = balik ke Order
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $('viewOrder').hidden = v !== 'order';
  $('viewBills').hidden = v !== 'bills';
  $('viewToday').hidden = v !== 'today';
  $('viewSummary').hidden = v !== 'summary';
  $('shiftGate').hidden = v !== 'order' || !needsShift();
  if (v === 'bills') renderBills();
  if (v === 'today') renderToday();
  if (v === 'summary') renderSummary();
}

// ================= Menu & troli =================
function renderOrder() {
  const cats = categoryList(st), ed = st.editing;
  if (st.cat && !cats.some(c => c.key === st.cat)) st.cat = null;
  $('cats').classList.toggle('editing', ed);
  $('menuGrid').classList.toggle('editing', ed);
  $('editBar').hidden = !ed;
  $('editMenuBtn').classList.toggle('on', ed);
  // Kategori: warna + (mod edit) seret untuk susun, tekan kategori terpilih untuk ubah, "+" untuk tambah.
  $('cats').innerHTML = (cats.length > 1 || ed)
    ? [...(ed ? [`<button type="button" class="cat add" data-addcat>${t('+ Category')}</button>`] : []),   // mod edit: "+" di DEPAN supaya sentiasa nampak (pil boleh diseret, tak boleh digeser)
       `<button type="button" class="cat ${st.cat ? '' : 'on'}" data-cat="">${t('All')}</button>`,
       ...cats.map(c => `<button type="button" class="cat ${st.cat === c.key ? 'on' : ''}" data-cat="${esc(c.key)}"
          ${ed && c.key !== OTHER ? `data-id="${esc(c.key)}"` : ''} ${c.color ? `style="--c:${c.color}"` : ''}>${c.color ? '<i class="sw"></i>' : ''}${esc(c.name)}${ed && st.cat === c.key && c.key !== OTHER ? ' <span class="pen">' + icon('pencil') + '</span>' : ''}</button>`)].join('')
    : '';
  renderMenuGrid();
  renderCart();
}

function renderMenuGrid() {
  const list = sortedMenus(st).filter(m => !st.cat || catKey(m) === st.cat);
  const inCart = id => st.cart.lines.filter(l => l.menuId === id && !l.removed).reduce((a, l) => a + l.qty, 0);
  const ed = st.editing, canDrag = ed && (st.cat || categoryList(st).length <= 1);   // susun dalam satu kategori
  $('editHint').textContent = !ed ? '' : canDrag ? t('Drag ⠿ to move a menu. Tap a menu to edit it.') : t('Choose a category above to arrange its menus. Tap a menu to edit it.');
  const tiles = list.map(m => {
    const q = inCart(m.id), c = colorOf(st, m);
    return `<button type="button" class="mi ${m.available ? '' : 'off'}" data-menu="${esc(m.id)}" ${canDrag ? `data-id="${esc(m.id)}"` : ''}
      ${!ed && !m.available ? 'disabled' : ''} ${c ? `style="--c:${c}"` : ''}>${canDrag ? '<i class="grip" aria-hidden="true">⠿</i>' : ''}${!ed && q ? `<i class="q">${q}</i>` : ''}<b>${esc(m.name)}</b><span>${m.available ? priceLabel(st, m) : t('Sold out')}</span></button>`;
  });
  if (ed) tiles.push(`<button type="button" class="mi add" data-addmenu>${t('+ Add menu')}</button>`);
  $('menuGrid').innerHTML = tiles.length ? tiles.join('')
    : `<div class="empty">${st.menus.length ? t('No menu in this category.') : canEdit() ? t('No menu yet. Tap "Edit menu" at the top to add menu items.') : t('No menu yet. Ask the owner or admin to add menu items.')}</div>`;
}

// Ketukan laju: jari "menari" sikit => pelayar anggap gelek dan BUANG `click` (ketukan hilang). Jadi untuk sentuhan,
// bertindak bila jari diangkat (toleransi 20px) dan telan `click` asli selepasnya supaya tak jadi dua kali.
// Tak aktif dalam mod edit menu (seret untuk susun guna pointer sendiri).
function fastTap(root, sel) {
  let d = null, swallowUntil = 0;
  root.addEventListener('pointerdown', e => { d = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId }; });
  root.addEventListener('pointerup', e => {
    if (!d || d.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y), age = Date.now() - d.t;
    d = null;
    if (st.editing || moved > 20 || age > 600) return;
    const b = e.target.closest?.(sel);
    if (!b || b.disabled) return;
    swallowUntil = Date.now() + 500;
    b.click();
  });
  root.addEventListener('click', e => { if (e.isTrusted && Date.now() < swallowUntil) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
fastTap($('menuGrid'), '.mi');
fastTap($('cartLines'), 'button');

$('cats').addEventListener('click', e => {
  if (e.target.closest('[data-addcat]')) { openCategoryDialog(null); return; }
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  const key = b.dataset.cat || null;
  if (st.editing && key && key !== OTHER && st.cat === key) { openCategoryDialog(key); return; }   // tekan sekali lagi = ubah
  st.cat = key;
  renderOrder();
});
$('editMenuBtn').onclick = () => { if (needOnline()) return; st.editing = !st.editing; renderOrder(); };
$('editDone').onclick = () => { st.editing = false; renderOrder(); };

$('menuGrid').addEventListener('click', async e => {
  if (st.editing) {
    if (e.target.closest('[data-addmenu]')) { openMenuDialog(null); return; }
    const em = e.target.closest('[data-menu]');
    if (em) openMenuDialog(st.menus.find(x => x.id === em.dataset.menu));
    return;
  }
  const b = e.target.closest('[data-menu]');
  if (!b || b.disabled) return;
  const m = st.menus.find(x => x.id === b.dataset.menu);
  let mods = [], addons = [], variant = null, qty = 1;
  if (needsSheet(st, m)) {
    const res = await pickItem(st, m);
    if (!res) return;   // dibatalkan
    ({ mods, addons, variant, qty } = res);
  }
  const newLine = (menu, extra) => ({ key: uuid(), id: uuid(), menuId: menu.id, name: menu.name, price: Number(menu.selling_price), mods: [], qty, origQty: 0, note: '', origNote: '', saved: false, removed: false, ...extra });
  const sig = modSig(mods) + '#' + (variant?.id || '');
  // Gabung hanya baris yang sama tepat (pilihan + add-on), tanpa nota dan tanpa add-on menu.
  const line = !addons.length && st.cart.lines.find(l => l.menuId === m.id && !l.parentId && !l.saved && !l.note && !l.removed
    && modSig(l.mods) + '#' + (l.variantId || '') === sig && !childrenOf(st.cart.lines, l.id).length);
  if (line) line.qty += qty;
  else {
    // Pilihan harga penuh: nama "Nasi Lemak Telur", harga pilihan (DB tetapkan yang sama).
    const parent = newLine(m, { mods, ...(variant ? { variantId: variant.id, name: `${m.name} ${variant.name}`, price: variant.price } : {}) });
    st.cart.lines.push(parent, ...addons.map(a => newLine(a, { parentId: parent.id })));
  }
  renderMenuGrid(); renderCart();
});

const activeLines = () => st.cart.lines.filter(l => !l.removed);
const cartTotalSen = () => subtotalSen(activeLines());

function renderCart() {
  const c = st.cart, s = st.settings;
  document.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === c.type));
  $('tableNo').hidden = !(s.table_numbers && c.type === 'makan_sini');
  $('tableNo').placeholder = t('Table no.');
  $('tableNo').value = c.table;
  $('billLabel').placeholder = t('Bill name (optional)');
  $('billLabel').value = c.label;
  $('cartInfo').textContent = c.existing
    ? `${t('Open bill')}${c.orderNo ? ' #' + c.orderNo : ''} · ${t('items with ✓ are saved')}`
    : '';
  const lines = activeLines();
  $('cartLines').innerHTML = lines.length
    ? nested(lines).map(l => l.parentId ? `<div class="ln addon ${l.saved && l.qty === l.origQty ? 'saved' : ''}" data-key="${l.key}">
        <div class="ln-name">+ ${esc(l.name)}<small>${rm(l.price)}${l.qty > 1 ? ' × ' + l.qty : ''}</small></div>
        <div class="ln-amt">${rm((unitSen(l) * l.qty) / 100)}</div>
        <div class="ln-ctl"><button type="button" class="note-btn" data-act="rmaddon">${t('Remove')}</button></div>
      </div>` : `<div class="ln ${l.saved && l.qty === l.origQty && l.note === l.origNote ? 'saved' : ''}" data-key="${l.key}">
        <div class="ln-name">${esc(l.name)}${Number(l.price) > 0 ? `<small>${rm(l.price)}</small>` : ''}${(l.mods || []).map(md => `<div class="ln-mods">+ ${esc(md.name)}${Number(md.price) > 0 ? ' ' + rm(md.price) : ''}</div>`).join('')}${l.note ? `<div class="ln-note">${esc(l.note)}</div>` : ''}</div>
        <div class="ln-amt">${rm((unitSen(l) * l.qty) / 100)}</div>
        <div class="ln-ctl"><button type="button" data-act="minus" aria-label="${t('Less')}">−</button><span class="qty">${l.qty}</span><button type="button" data-act="plus" aria-label="${t('More')}">+</button>
          <button type="button" class="note-btn" data-act="note">${l.note ? t('Edit note') : t('+ Note')}</button></div>
      </div>`).join('')
    : `<div class="empty">${t('Tap a menu item to add it.')}</div>`;
  const total = cartTotalSen() / 100;
  $('cartTotal').textContent = rm(total);
  $('payBtn').textContent = `${t('Pay')} ${rm(total)}`;
  $('payBtn').disabled = !lines.length;
  $('saveBill').disabled = !lines.length;
  $('saveBill').textContent = c.existing ? t('Update bill') : t('Save bill');
  $('voidBill').hidden = !c.existing;
  // Pecah bil: perlu Fasa 43 dan sekurang-kurangnya 2 pinggan/item (add-on tak dikira, ia ikut induk).
  $('splitBill').hidden = !st.hasSplit || lines.filter(l => !l.parentId).reduce((a, l) => a + l.qty, 0) < 2;
  const n = lines.reduce((a, l) => a + l.qty, 0);
  $('cartBarText').textContent = n ? t(n === 1 ? '{n} item' : '{n} items', { n }) : t('Cart is empty');
  $('cartBarTotal').textContent = rm(total);
}

document.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => { st.cart.type = b.dataset.type; renderCart(); }));
$('tableNo').addEventListener('input', e => { st.cart.table = e.target.value; });
$('billLabel').addEventListener('input', e => { st.cart.label = e.target.value; });

let noteLine = null;
$('cartLines').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const l = st.cart.lines.find(x => x.key === b.closest('[data-key]').dataset.key);
  // PIN manager: kurang/buang item yang sudah dihantar (staf biasa sahaja, bila suis hidup)
  if (l.saved && ((b.dataset.act === 'minus' && l.qty <= l.origQty) || b.dataset.act === 'rmaddon') && managerPinNeeded()
    && !(await askManagerPin(t('Remove or reduce an item already sent')))) return;
  const kids = childrenOf(st.cart.lines, l.id).filter(x => !x.removed);
  const drop = x => {   // buang satu baris (belum disimpan: terus hilang; disimpan: direkod)
    if (!x.saved) st.cart.lines = st.cart.lines.filter(y => y !== x); else x.removed = true;
  };
  if (b.dataset.act === 'plus') { l.qty++; kids.forEach(k => { k.qty = l.qty; }); }   // add-on ikut bilangan pinggan
  if (b.dataset.act === 'minus') {
    if (l.qty > 1) { l.qty--; kids.forEach(k => { k.qty = l.qty; }); }
    else if (!l.saved || confirm(t('Remove "{x}" from this bill? This is recorded.', { x: l.name }))) { kids.forEach(drop); drop(l); }
  }
  if (b.dataset.act === 'rmaddon' && (!l.saved || confirm(t('Remove "{x}" from this bill? This is recorded.', { x: l.name })))) drop(l);
  if (b.dataset.act === 'note') {
    noteLine = l;
    $('noteTitle').textContent = t('Note for {x}', { x: l.name });
    $('noteIn').value = l.note;
    $('noteQuick').innerHTML = [t('Less spicy'), t('No ice'), t('Less sugar'), t('Extra')].map(q => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('');
    $('noteDialog').showModal();
    return;
  }
  renderMenuGrid(); renderCart();
});
$('noteQuick').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  if (b) $('noteIn').value = [$('noteIn').value.trim(), b.dataset.q].filter(Boolean).join(', ').slice(0, 100);
});
$('noteForm').addEventListener('submit', () => {
  if (!noteLine) return;
  noteLine.note = $('noteIn').value.trim().slice(0, 100);
  renderCart();
});

$('newOrder').onclick = () => {
  const dirty = st.cart.lines.some(l => !l.saved || l.removed || l.qty !== l.origQty || l.note !== l.origNote);
  if (dirty && !confirm(t('Clear this order? Unsaved items will be lost.'))) return;
  st.cart = newCart(); renderOrder(); closeCart();
};
// Troli ialah lapisan skrin penuh hanya di phone (<=820px); di tablet ia lajur tetap, jadi tak perlu entri sejarah.
const openCart = () => {
  $('viewOrder').classList.add('cart-open');
  if (matchMedia('(max-width: 820px)').matches) pushLayer('cart', () => $('viewOrder').classList.remove('cart-open'));
};
const closeCart = () => { $('viewOrder').classList.remove('cart-open'); dropLayer('cart'); };
$('cartBar').onclick = openCart;
$('cartClose').onclick = closeCart;

// ================= Simpan ke database (selamat diulang) =================
// Order & item guna ID yang dijana di tablet: hantar semula tidak mencipta salinan.
// Garis dasar slip dapur: kuantiti yang sudah dicetak (kQty, bila dicetak semasa offline) atau yang sudah ada di pelayan.
const kBase = l => l.kQty ?? (l.saved ? l.origQty : 0);
const kitchenLines = c => nested(c.lines).filter(l => !l.removed && l.qty > kBase(l))
  .map(l => ({ name: l.name, qty: l.qty - kBase(l), note: l.note, mods: l.mods, addon: !!l.parentId }));

async function syncCart(c = st.cart) {
  const meta = { order_type: c.type, table_no: (st.settings.table_numbers && c.type === 'makan_sini' && c.table.trim()) || null, label: c.label.trim() || null };
  if (!c.existing) {
    const { error } = await sb.from('pos_orders').upsert({ id: c.id, outlet_id: st.outletId, ...meta }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  } else {
    const { error } = await sb.from('pos_orders').update(meta).eq('id', c.id);
    if (error) throw error;
  }
  const fresh = c.lines.filter(l => !l.saved && !l.removed);
  const row = l => ({ id: l.id, order_id: c.id, menu_item_id: l.menuId, qty: l.qty, note: l.note || null,
    ...(l.mods?.length ? { modifier_ids: l.mods.map(m => m.id) } : {}), ...(l.parentId ? { parent_item_id: l.parentId } : {}),
    ...(l.variantId ? { variant_id: l.variantId } : {}) });
  for (const batch of [fresh.filter(l => !l.parentId), fresh.filter(l => l.parentId)]) {   // induk mesti wujud dulu
    if (!batch.length) continue;
    const { error } = await sb.from('pos_order_items').upsert(batch.map(row), { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }
  for (const l of c.lines.filter(x => x.saved && !x.removed && (x.qty !== x.origQty || x.note !== x.origNote))) {
    const { error } = await sb.from('pos_order_items').update({ qty: l.qty, note: l.note || null }).eq('id', l.id);
    if (error) throw error;
  }
  const parentGone = l => l.parentId && c.lines.some(p => p.id === l.parentId && p.removed);
  for (const l of c.lines.filter(x => x.saved && x.removed && !parentGone(x))) {
    const { error } = await sb.from('pos_order_items').update({ removed_at: new Date().toISOString() }).eq('id', l.id);
    if (error) throw error;
  }
  // Untuk slip dapur: item baru + tambahan kuantiti.
  const kitchen = kitchenLines(c);
  c.lines = c.lines.filter(l => !l.removed).map(({ kQty, ...l }) => ({ ...l, saved: true, origQty: l.qty, origNote: l.note }));
  c.existing = true;
  return kitchen;
}

// ================= Offline Bahagian B: simpan bil & bayar tanpa talian =================
// Bil / jualan disimpan dalam IndexedDB (outbox.js) dan dihantar bila talian kembali (syncOutbox). Lihat docs/POS_OFFLINE.md.
const DAY_MS = 24 * 3600 * 1000;
const isNetErr = e => /failed to fetch|network|load failed|timed? ?out|abort/i.test(e?.message || String(e || ''));
const clone = o => JSON.parse(JSON.stringify(o));

// true = tak boleh jual offline (mesej dipapar): tiada simpanan, atau ada jualan belum dihantar lebih 24 jam.
async function offlineBlocked() {
  if (!(await outbox.ready())) { toast(t('Offline storage is not available on this device. Connect to the internet to sell.'), 'error'); return true; }
  const oldest = (await outbox.all(st.outletId))[0];
  if (oldest && Date.now() - oldest.createdAt > DAY_MS) { toast(t('Unsent sales are over 24 hours old. Connect to the internet and let them send first.'), 'error'); return true; }
  return false;
}
// Simpan troli ke peti keluar. pay = null untuk bil terbuka.
async function stashCart(c, pay) {
  const prev = await outbox.get(c.id);
  await outbox.put({ id: c.id, outletId: st.outletId, createdAt: prev?.createdAt || Date.now(), cart: clone(c), pay, error: null });
}

async function saveBillOffline() {
  if (await offlineBlocked()) return;
  const c = st.cart;
  c.lines = c.lines.filter(l => !(l.removed && !l.saved));        // garis baru yang dibuang tak perlu dihantar
  const kitchen = kitchenLines(c);
  c.lines.forEach(l => { if (!l.removed) l.kQty = l.qty; });       // ingat apa yang sudah dicetak ke dapur
  await stashCart(c, null);
  toast(t('Bill saved on this tablet. It will be sent when the internet is back.'));
  if (st.settings.kitchen_slip && kitchen.length) await tryPrint(kitchenSlip(c, kitchen), false, { label: t('Kitchen slip') });
  st.cart = newCart(); renderOrder(); closeCart(); await paintSync();
}

// Bayar tanpa talian: jumlah dikira di tablet (sen integer), resit dicetak dari data tablet (tanpa nombor order).
// Pangkalan data menyemak semula jumlah bila dihantar (pos_pay_order_offline, Fasa 33).
async function finishOfflinePay(method, cash, since = Date.now()) {
  if (!st.hasOfflinePay) { toast(t('Selling offline needs the latest database update. Connect to the internet.'), 'error'); return false; }
  if (await offlineBlocked()) return false;
  const c = st.cart;
  const lines = c.lines.filter(l => !l.removed);
  const subSen = subtotalSen(lines);
  const dc = discountCalc(subSen);
  if (!dc.ok || subSen <= 0) return false;
  const totalSen = subSen - dc.sen;
  const cashSen = cash == null ? null : Math.round(cash * 100);
  if (cashSen != null && cashSen < totalSen) return false;
  const paidAt = new Date().toISOString();
  const discount = dc.sen > 0 ? { type: disc.type, value: discountUnits($('discValue').value) / 100, reason: $('discReason').value.trim() } : null;
  const kitchen = kitchenLines(c);
  c.lines = c.lines.filter(l => !(l.removed && !l.saved)).map(l => (l.removed ? l : { ...l, kQty: l.qty }));
  await stashCart(c, { method, cash, discount, paidAt, expectedSen: totalSen });
  const receipt = {
    order: { id: c.id, outlet_id: st.outletId, order_no: null, order_type: c.type, label: c.label.trim() || null,
      table_no: (st.settings.table_numbers && c.type === 'makan_sini' && c.table.trim()) || null, paid_at: paidAt, created_at: paidAt,
      subtotal: subSen / 100, discount_amount: dc.sen / 100, discount_type: discount?.type || null, discount_value: discount?.value ?? null,
      total: totalSen / 100, payment_method: method, cash_received: cash, change_amount: cashSen == null ? null : (cashSen - totalSen) / 100 },
    items: nested(lines).map(l => ({ id: l.id, name: l.name, unit_price: l.price, qty: l.qty, line_total: (unitSen(l) * l.qty) / 100,
      note: l.note || null, modifiers: l.mods || [], parent_item_id: l.parentId || null }))
  };
  $('payDialog').close();
  st.cart = newCart(); renderOrder(); closeCart();
  st.lastReceipt = receipt; st.lastOrderId = c.id;
  showDone({ total: totalSen / 100, subtotal: subSen / 100, discount: dc.sen / 100, change: receipt.order.change_amount }, receipt, method);
  offerRest(c.rest);
  await paintSync();
  let bytes = receiptBytes(receipt, { drawer: cash != null });
  if (st.settings.kitchen_slip && kitchen.length) bytes = concat(bytes, kitchenSlip({ ...c, orderNo: null }, kitchen));
  await tryPrint(bytes, true, { label: receiptLabel(receipt.order, t('Offline receipt')), since });
  return true;
}

// ----- Hantar peti keluar bila ada talian -----
let syncing = false;
async function sendBill(b, force = false) {
  await syncCart(b.cart);                                           // order + item (selamat diulang: ID dijana di tablet)
  if (!b.pay) return;                                               // bil terbuka sahaja: selesai
  const p = b.pay, d = p.discount;
  const args = { p_order: b.id, p_payment_method: p.method, p_cash_received: p.cash,
    p_discount_type: d?.type ?? null, p_discount_value: d?.value ?? null, p_discount_reason: d?.reason ?? null };
  // force (owner/admin): bayar tanpa semakan masa & jumlah resit; masa bayar = sekarang.
  const r = force ? await sb.rpc('pos_pay_order', args) : await sb.rpc('pos_pay_order_offline', { ...args, p_paid_at: p.paidAt, p_expected_total: p.expectedSen / 100 });
  if (r.error) throw r.error;
}
async function syncOutbox() {
  if (syncing || st.offline || !st.outletId || !(await outbox.ready())) return;
  syncing = true;
  try {
    for (const b of await outbox.all(st.outletId)) {
      if (b.error) continue;                                        // ditolak pelayan: tunggu semakan (dialog "Unsent sales")
      if (!b.pay && st.cart?.id === b.id && !$('app').hidden) continue;   // bil sedang dibuka di skrin: jangan ganggu
      try { await sendBill(b); await outbox.del(b.id); }
      catch (e) {
        if (isNetErr(e)) { st.offline = true; paintNet(); break; }
        await outbox.put({ ...b, error: errText(e) });              // simpan troli yang sudah ditanda dihantar + sebab ditolak
      }
    }
  } finally { syncing = false; await paintSync(); refreshOpenCount(); }
}
async function paintSync() {
  let rows = [];
  try { rows = await outbox.all(st.outletId); } catch { /* tiada IndexedDB */ }
  st.pending = rows.length; st.pendingErr = rows.filter(r => r.error).length;
  $('syncChip').hidden = !rows.length;
  $('syncChip').innerHTML = esc(t('{n} unsent', { n: rows.length })) + (st.pendingErr ? ' ' + icon('alert') : '');
  $('syncChip').classList.toggle('warn', !!st.pendingErr);
}
async function renderSyncList() {
  const rows = await outbox.all(st.outletId);
  $('syncList').innerHTML = rows.length ? rows.map(b => {
    const lines = b.cart.lines.filter(l => !l.removed);
    const total = b.pay ? b.pay.expectedSen / 100 : lines.reduce((a, l) => a + unitSen(l) * l.qty, 0) / 100;
    const when = timeOf(new Date(b.pay?.paidAt || b.createdAt).toISOString());
    return `<div class="sync-row"><b>${esc(b.pay ? t('Sale') : t('Open bill'))} · ${rm(total)}</b><small class="muted">${when}${b.cart.label ? ' · ' + esc(b.cart.label) : ''}</small>
      ${b.error ? `<span class="err neg">${esc(b.error)}</span>` : `<span class="muted small">${t('Waiting to send')}</span>`}
      ${b.error ? `<div class="btns"><button type="button" class="btn" data-retry="${esc(b.id)}">${t('Retry')}</button>${b.pay && session.isAdminUp ? `<button type="button" class="btn danger" data-force="${esc(b.id)}">${t('Send anyway')}</button>` : ''}</div>` : ''}</div>`;
  }).join('') : `<div class="empty">${t('Nothing waiting to be sent.')}</div>`;
}
$('syncChip').onclick = async () => { await renderSyncList(); $('syncDialog').showModal(); };
$('syncList').addEventListener('click', async e => {
  const btn = e.target.closest('[data-retry],[data-force]');
  if (!btn) return;
  const force = 'force' in btn.dataset, id = btn.dataset.retry || btn.dataset.force;
  const b = await outbox.get(id);
  if (!b) return;
  if (force && !confirm(t('Send this sale with the database total? The cash received may then differ from the drawer count.'))) return;
  if (needOnline()) return;
  try { await sendBill(b, force); await outbox.del(id); toast(t('Sent.')); }
  catch (err) { if (isNetErr(err)) { st.offline = true; paintNet(); } else await outbox.put({ ...b, error: errText(err) }); toast(errText(err), 'error'); }
  await paintSync(); await renderSyncList(); refreshOpenCount();
});
setInterval(() => { if (!st.offline && st.pending > 0 && !$('app').hidden) syncOutbox(); }, 20000);

$('saveBill').onclick = async () => {
  if (st.offline) { $('saveBill').disabled = true; try { await saveBillOffline(); } finally { renderCart(); } return; }
  $('saveBill').disabled = true;
  try {
    const kitchen = await syncCart();
    const { data } = await sb.from('pos_orders').select('order_no').eq('id', st.cart.id).maybeSingle();
    st.cart.orderNo = data?.order_no || null;
    toast(t('Bill saved.') + (st.cart.orderNo ? ` #${st.cart.orderNo}` : ''));
    if (st.settings.kitchen_slip && kitchen.length) await tryPrint(kitchenSlip(st.cart, kitchen), false, { label: t('Kitchen slip') });
    outbox.del(st.cart.id).catch(() => {});   // salinan offline (kalau ada) sudah di pelayan
    st.cart = newCart(); renderOrder(); closeCart(); refreshOpenCount(); paintSync();
  } catch (e) {
    if (isNetErr(e)) { st.offline = true; paintNet(); try { await saveBillOffline(); } finally { renderCart(); } return; }   // talian putus semasa simpan
    toast(t('Could not save: ') + errText(e), 'error'); renderCart();
  }
};

// Pecah bil (Fasa 43): simpan bil dulu (item baru masuk pelayan + slip dapur macam "Save bill"), kemudian pilih item untuk bil baru.
// Selepas berjaya, bil BARU dibuka di troli untuk dibayar; baki kekal dalam Open bills.
$('splitBill').onclick = async () => {
  if (needOnline()) return;
  const btn = $('splitBill');
  btn.disabled = true;
  try {
    const kitchen = await syncCart();
    const { data } = await sb.from('pos_orders').select('order_no').eq('id', st.cart.id).maybeSingle();
    st.cart.orderNo = data?.order_no || st.cart.orderNo;
    outbox.del(st.cart.id).catch(() => {});   // salinan offline (kalau ada) sudah di pelayan
    renderCart(); refreshOpenCount();
    if (st.settings.kitchen_slip && kitchen.length) await tryPrint(kitchenSlip(st.cart, kitchen), false, { label: t('Kitchen slip') });
  } catch (e) {
    if (isNetErr(e)) { st.offline = true; paintNet(); }
    toast(t('Could not save: ') + errText(e), 'error'); renderCart(); return;
  } finally { btn.disabled = false; }
  const fromId = st.cart.id;
  openSplit(st.cart, { onDone: async newId => {
    const { data: os } = await sb.from('pos_orders').select('*').in('id', [newId, fromId]);
    const items = os?.length ? await itemsOf(os.map(x => x.id)) : [];
    const o = os?.find(x => x.id === newId), from = os?.find(x => x.id === fromId);
    st.cart = o ? cartFromServer(o, items) : newCart();
    // Ingat baki (bil asal) pada troli bil baru: selepas bil baru dibayar, skrin "Paid" tawar bayar baki terus (tak perlu cari di Open bills).
    if (o && from) st.cart.rest = cartFromServer(from, items);
    renderOrder(); refreshOpenCount();
    if (o) openCart(); else closeCart();
  } });
};

$('voidBill').onclick = async () => {
  if (st.offline) {
    if (st.cart.existing) { needOnline(); return; }   // bil sudah ada di pelayan: batal perlukan talian (owner/admin + sebab)
    if (!confirm(t('Cancel this empty bill?'))) return;
    await outbox.del(st.cart.id).catch(() => {});
    toast(t('Bill cancelled.')); st.cart = newCart(); renderOrder(); closeCart(); await paintSync(); return;
  }
  const hasItems = st.cart.lines.some(l => l.saved);
  const reason = hasItems ? prompt(t('Reason for cancelling this bill (owner/admin only):')) : '';
  if (hasItems && reason === null) return;
  if (!hasItems && !confirm(t('Cancel this empty bill?'))) return;
  const { error } = await sb.rpc('pos_void_order', { p_order: st.cart.id, p_reason: reason || null });
  if (error) { toast(errText(error), 'error'); return; }
  toast(t('Bill cancelled.'));
  st.cart = newCart(); renderOrder(); closeCart(); refreshOpenCount();
};

// ================= Bayar =================
let payMethod = null;
// Diskaun bil (Fasa 32). Tablet hanya anggar untuk paparan; DATABASE mengira jumlah muktamad (pos_pay_order).
const disc = { on: false, type: 'rm', preset: null };   // preset = nombor butang diskaun tetap yang sedang dipakai (Fasa 35)

// Butang diskaun tetap (Fasa 35): senarai ditetapkan owner/admin di OutletCFO → POS (kaunter) → Discount buttons.
// Bentuk disahkan semula di sini (database pun menyemak); yang tak sah dibuang senyap. Dalam snapshot offline (st.settings).
function discountPresets() {
  const list = st.settings?.discount_presets;
  if (!Array.isArray(list)) return [];
  return list.filter(p => p && typeof p.name === 'string' && p.name.trim() && (p.type === 'rm' || p.type === 'peratus')
    && Number(p.value) > 0 && (p.type === 'rm' || Number(p.value) <= 100)).slice(0, 10);
}
const presetAmount = p => p.type === 'rm' ? rm(Number(p.value)) : `${Number(p.value)}%`;
function paintPresets() {
  const list = st.hasDiscount ? discountPresets() : [];
  $('discPresets').hidden = !list.length;
  $('discPresets').innerHTML = list.map((p, i) => `<button type="button" data-preset="${i}">${esc(p.name.trim())} · −${esc(presetAmount(p))}</button>`).join('');
}
// Buang diskaun (butang "Remove discount" atau tekan semula butang tetap yang sedang aktif).
function clearDiscount() {
  Object.assign(disc, { on: false, type: 'rm', preset: null });
  $('discValue').value = ''; $('discReason').value = '';
  $('discForm').hidden = true;
  // Duit diterima yang dah ditaip untuk jumlah lama tak lagi sesuai: kosongkan supaya kasir taip semula.
  $('cashIn').value = '';
  paintPay();
}

$('payBtn').onclick = () => {
  if (!activeLines().length) return;
  if (st.offline && !st.hasOfflinePay) { toast(t('Selling offline needs the latest database update. Connect to the internet.'), 'error'); return; }
  payMethod = st.methods[0] || null;
  Object.assign(disc, { on: false, type: 'rm', preset: null });
  $('discValue').value = ''; $('discReason').value = '';
  $('discBox').hidden = !st.hasDiscount;
  $('discForm').hidden = true; $('discToggle').hidden = false;
  paintPresets();
  $('payMethods').innerHTML = st.methods.map(m => `<button type="button" data-method="${esc(m)}">${esc(m)}</button>`).join('');
  $('cashIn').value = '';
  paintPay();
  $('payDialog').showModal();
};

// Anggaran diskaun dalam sen (integer, bundar separuh ke atas, sama dengan round() database).
// { sen, ok, msg }: ok = sah untuk dihantar; msg = sebab tak sah (kosong kalau belum diisi).
function discountCalc(subSen) {
  if (!disc.on) return { sen: 0, ok: true, msg: '' };
  const r = discountSen(disc.type, discountUnits($('discValue').value), subSen);   // kiraan sebenar di calc.js (diuji lawan database)
  if (r.err === 'none') return { sen: 0, ok: false, msg: '' };
  if (r.err === 'over100') return { sen: 0, ok: false, msg: t('Discount cannot be more than 100%') };
  if (r.err === 'small') return { sen: 0, ok: false, msg: t('Discount is too small') };
  if (r.err === 'big') return { sen: 0, ok: false, msg: t('Discount must be less than the bill') };
  if (!$('discReason').value.trim()) return { sen: r.sen, ok: false, msg: '' };
  return { sen: r.sen, ok: true, msg: '' };
}

function paintPay() {
  const sub = cartTotalSen();
  const dc = discountCalc(sub);
  const total = sub - dc.sen;
  $('payTotal').textContent = rm(total / 100);
  $('discToggle').hidden = disc.on;
  $('discValueLabel').textContent = disc.type === 'rm' ? t('Discount (RM)') : t('Discount (%)');
  document.querySelectorAll('[data-dtype]').forEach(b => { b.classList.toggle('on', b.dataset.dtype === disc.type); b.setAttribute('aria-selected', b.dataset.dtype === disc.type); });
  document.querySelectorAll('[data-preset]').forEach(b => { const on = disc.on && disc.preset === Number(b.dataset.preset); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('discSum').innerHTML = disc.on
    ? `<div><span>${t('Subtotal')}</span><b>${rm(sub / 100)}</b></div><div><span>${t('Discount')}</span><b class="neg">−${rm(dc.sen / 100)}</b></div>${dc.msg ? `<div class="bad">${esc(dc.msg)}</div>` : ''}`
    : '';
  document.querySelectorAll('[data-method]').forEach(b => b.classList.toggle('on', b.dataset.method === payMethod));
  const cash = isCash(payMethod);
  $('cashBox').hidden = !cash;
  if (cash) {
    const notes = [500, 1000, 2000, 5000, 10000].map(n => Math.ceil(total / n) * n).filter((v, i, a) => v > total && a.indexOf(v) === i).slice(0, 4);
    $('quickCash').innerHTML = [`<button type="button" data-cash="${total}">${t('Exact')}</button>`, ...notes.map(v => `<button type="button" data-cash="${v}">${rm(v / 100)}</button>`)].join('');
    const got = sen($('cashIn').value);
    $('changeOut').textContent = $('cashIn').value === '' ? '—' : got >= total ? rm((got - total) / 100) : t('Not enough');
    $('payConfirm').disabled = !dc.ok || !($('cashIn').value !== '' && got >= total);
  } else $('payConfirm').disabled = !dc.ok || !payMethod;
}
$('payMethods').addEventListener('click', e => { const b = e.target.closest('[data-method]'); if (b) { payMethod = b.dataset.method; paintPay(); } });
$('quickCash').addEventListener('click', e => { const b = e.target.closest('[data-cash]'); if (b) { $('cashIn').value = (Number(b.dataset.cash) / 100).toFixed(2); paintPay(); } });
$('cashIn').addEventListener('input', paintPay);
$('discToggle').onclick = async () => { if (!(await askManagerPin(t('Give a discount')))) return; disc.on = true; $('discForm').hidden = false; paintPay(); $('discValue').focus(); };
$('discRemove').onclick = clearDiscount;
// Tekan butang tetap: isi jenis + nilai + sebab (nama butang) sekali gus. Tekan semula = buang. Kasir masih boleh ubah borang selepas itu.
$('discPresets').addEventListener('click', async e => {
  const b = e.target.closest('[data-preset]');
  if (!b) return;
  const i = Number(b.dataset.preset), p = discountPresets()[i];
  if (!p) return;
  if (disc.on && disc.preset === i) { clearDiscount(); return; }
  if (!(await askManagerPin(t('Give a discount')))) return;
  Object.assign(disc, { on: true, type: p.type, preset: i });
  $('discValue').value = String(Number(p.value)); $('discReason').value = p.name.trim().slice(0, 100);
  $('discForm').hidden = false; $('cashIn').value = '';
  paintPay();
});
$('discType').addEventListener('click', e => {
  const b = e.target.closest('[data-dtype]');
  if (!b || b.dataset.dtype === disc.type) return;
  disc.type = b.dataset.dtype; disc.preset = null; $('discValue').value = ''; paintPay();
});
// Ubah nilai/sebab dengan tangan = bukan lagi butang tetap itu (butang tak lagi dipapar aktif).
$('discValue').addEventListener('input', () => { disc.preset = null; $('cashIn').value = ''; paintPay(); });
$('discReason').addEventListener('input', () => { disc.preset = null; paintPay(); });

$('payConfirm').onclick = async () => {
  const tapAt = Date.now();   // had masa cetakan automatik dikira dari sini (printer.MAX_DELAY_MS)
  $('payConfirm').disabled = true;
  const label = $('payConfirm').textContent;
  $('payConfirm').textContent = t('Saving…');
  const cash = isCash(payMethod) ? Math.round(Number($('cashIn').value) * 100) / 100 : null;
  const method = payMethod;
  if (st.offline) { await finishOfflinePay(method, cash, tapAt); $('payConfirm').textContent = label; paintPay(); return; }
  let kitchen, data;
  // Had masa bayar: tanpanya, internet tersangkut (wifi kedai lemah) buat butang "Saving…" menunggu berminit-minit, kemudian
  // jualan offline + resit + laci keluar "sendiri". Lepas PAY_WAIT_MS dianggap putus talian -> jual offline sekarang.
  // Selamat: kalau permintaan asal sampai juga ke pelayan, pos_pay_order_offline pulangkan already_paid (tiada bayar dua kali).
  const c0 = st.cart, args = { p_order: c0.id, p_payment_method: method, p_cash_received: cash };
  if (disc.on && st.hasDiscount) {   // diskaun bil: jenis + nilai + sebab (DB kira jumlah muktamad)
    Object.assign(args, { p_discount_type: disc.type, p_discount_value: discountUnits($('discValue').value) / 100, p_discount_reason: $('discReason').value.trim() });
  }
  let gaveUp = false;
  const attempt = (async () => {
    const k = await syncCart(c0);
    if (gaveUp) throw new Error('network timeout');          // dah jual offline: jangan bayar lagi dari sini
    const r = await sb.rpc('pos_pay_order', args);
    if (r.error) throw r.error;
    return { k, d: r.data };
  })();
  attempt.catch(() => {});                                     // jawapan lewat diabaikan
  try {
    ({ k: kitchen, d: data } = await within(attempt, PAY_WAIT_MS));
  } catch (e) {
    gaveUp = true;
    // Tamat masa: permintaan lama mungkin masih berjalan dan akan mengubah troli c0 bila selesai. Jual offline guna salinan
    // supaya item tak tersalah tanda "sudah dihantar" (peti keluar mesti hantar semuanya).
    if (e?.message === 'TIMEOUT') st.cart = clone(c0);
    if (isNetErr(e) && st.hasOfflinePay) {   // talian putus semasa bayar: jual secara offline (pos_pay_order selamat dipanggil semula bila dihantar)
      st.offline = true; paintNet();
      await finishOfflinePay(method, cash, tapAt); $('payConfirm').textContent = label; paintPay(); return;
    }
    // Hanya di sini bayaran BENAR-BENAR tak masuk.
    toast(t('Payment not completed: ') + errText(e), 'error');
    renderCart();
    $('payConfirm').textContent = label;
    paintPay();
    return;
  }
  // Bayaran dah masuk database. Apa-apa yang gagal selepas ini (ambil resit, cetak) TIDAK boleh dipapar sebagai bayaran gagal.
  const cart = st.cart;
  $('payDialog').close();
  outbox.del(cart.id).catch(() => {});   // salinan offline (kalau ada) sudah dibayar di pelayan
  st.cart = newCart(); renderOrder(); closeCart(); refreshOpenCount(); paintSync();   // bil dah dibayar: kosongkan supaya tak dibayar semula
  st.lastReceipt = null; st.lastOrderId = cart.id;
  // Ambil resit dengan had masa: tanpanya, internet perlahan boleh buat resit (dan laci) keluar beberapa minit kemudian.
  // Kalau resit lewat sampai, hasilnya diabaikan (tiada cetakan); "Print again" ambil semula.
  showDone(data, null, method);   // terus papar "siap" (jumlah + baki dari pos_pay_order); jangan tunggu resit
  offerRest(cart.rest);           // pecah bil: tawar bayar baki bil asal (tak ditunggu; cetakan resit tak tertangguh)
  $('donePrint').textContent = t('Printing receipt…');
  let receipt = null;
  try { receipt = await within(fetchReceipt(cart.id), RECEIPT_WAIT_MS); } catch { /* lihat di bawah */ }
  try {
    if (receipt) {
      st.lastReceipt = receipt;
      let bytes = receiptBytes(receipt, { drawer: cash != null });   // tunai: buka laci duit sekali
      if (st.settings.kitchen_slip && kitchen.length) bytes = concat(bytes, kitchenSlip({ ...cart, orderNo: data.order_no }, kitchen));
      await tryPrint(bytes, true, { label: receiptLabel(receipt.order), since: tapAt });
    } else {
      $('donePrint').textContent = t('Paid. Receipt could not be loaded. Tap "Print again" when the connection is back.');
      // Tunai: laci tetap dibuka sekarang (perlu beri baki), tanpa resit.
      if (cash != null && printer.status().connected) {
        printer.print(printer.escpos().init().drawer().bytes(), { label: `${t('Cash drawer')} · ${t('Sale')}${data?.order_no ? ' #' + data.order_no : ''}`, since: tapAt }).catch(() => {});
      }
      if (st.settings.kitchen_slip && kitchen.length) await tryPrint(kitchenSlip({ ...cart, orderNo: data.order_no }, kitchen), false, { label: t('Kitchen slip'), since: tapAt });
    }
  } catch {
    $('donePrint').textContent = t('Paid. Receipt could not be loaded. Tap "Print again" when the connection is back.');
  } finally {
    $('payConfirm').textContent = label;
    paintPay();
  }
};

function showDone(res, receipt, method = '') {
  $('doneTotal').textContent = rm(res.total);
  $('doneDisc').hidden = !(Number(res.discount) > 0);
  $('doneDisc').textContent = Number(res.discount) > 0 ? `${t('Discount')} −${rm(res.discount)} · ${t('Subtotal')} ${rm(res.subtotal)}` : '';
  const cash = res.change != null;
  $('doneBody').classList.toggle('is-cash', cash);
  if (cash) {
    // Label kecil "Change" di atas, amaun besar di bawahnya
    const lbl = document.createElement('span');
    lbl.className = 'done-change-label';
    lbl.textContent = t('Change');
    $('doneChange').replaceChildren(lbl, rm(res.change));
  } else {
    $('doneChange').textContent = receipt?.order?.payment_method || method;
  }
  $('donePrint').textContent = '';
  if (!$('doneDialog').open) $('doneDialog').showModal();   // showModal() dua kali melontar ralat
}
$('doneNext').onclick = () => $('doneDialog').close();

// ----- Pecah bil: bayar baki terus dari skrin "Paid" -----
// rest = troli bil asal yang diingat semasa pecah. Dalam talian: ambil semula dari pelayan (mungkin sudah diubah/dibayar di tablet lain);
// tiada talian: guna salinan yang diingat. Bil asal sudah dibayar/dibatalkan = tiada tawaran.
let restCart = null;
function paintRest() {
  const on = !!restCart;
  $('doneRest').hidden = !on;
  $('doneNext').classList.toggle('primary', !on); $('doneNext').classList.toggle('ghost', on);
  $('doneNext').textContent = on ? t('Keep the rest in Open bills') : t('Next order');
  if (on) $('doneRest').textContent = t('Pay the rest{x} · {y}', { x: restCart.orderNo ? ' #' + restCart.orderNo : '', y: rm(cartTotalOf(restCart) / 100) });
}
const cartTotalOf = c => subtotalSen(c.lines.filter(l => !l.removed));
async function offerRest(rest) {
  restCart = rest ? clone(rest) : null;
  paintRest();
  if (!rest || st.offline) return;
  try {
    const { data: o } = await within(sb.from('pos_orders').select('*').eq('id', rest.id).maybeSingle(), RECEIPT_WAIT_MS);
    if (restCart?.id !== rest.id) return;                          // tawaran lain sudah menggantikan
    if (!o || o.status !== 'terbuka') { restCart = null; paintRest(); return; }
    const items = await itemsOf([o.id]);
    if (restCart?.id !== rest.id) return;
    const fresh = cartFromServer(o, items);
    restCart = fresh.lines.length ? fresh : null;
    paintRest();
  } catch { /* guna salinan yang diingat */ }
}
$('doneRest').onclick = () => {
  if (!restCart) return;
  st.cart = restCart; restCart = null;
  $('doneDialog').close();
  renderOrder(); openCart();
  $('payBtn').click();   // terus ke skrin bayar baki
};
$('doneDialog').addEventListener('close', () => { if (restCart) { restCart = null; paintRest(); } });   // baki kekal di Open bills
$('reprint').onclick = async () => {
  try { if (!st.lastReceipt && st.lastOrderId) st.lastReceipt = await fetchReceipt(st.lastOrderId); }
  catch { $('donePrint').textContent = t('Paid. Receipt could not be loaded. Tap "Print again" when the connection is back.'); return; }
  if (st.lastReceipt) tryPrint(receiptBytes(st.lastReceipt), true, { label: receiptLabel(st.lastReceipt.order, t('Reprint')) });
};

async function fetchReceipt(orderId) {
  const [o, i] = await Promise.all([
    sb.from('pos_orders').select('*').eq('id', orderId).single(),
    sb.from('pos_order_items').select('id,name,unit_price,qty,line_total,note,removed_at' + modCol()).eq('order_id', orderId).is('removed_at', null).order('created_at')
  ]);
  // Gagal ambil = lontar ralat (jangan pulangkan resit kosong yang menyebabkan ralat lain dalam receiptBytes).
  if (o.error || !o.data) throw o.error || new Error('NO_ORDER');
  if (i.error) throw i.error;
  return { order: o.data, items: i.data || [] };
}

// ================= Resit (ESC/POS) =================
const W = printer.WIDTH;
const receiptAmount = n => rm(n).replace('RM ', 'RM').replace('−', '-');
// Label log cetakan: "Receipt #12 · Cash RM 5.00"
const receiptLabel = (order, prefix = t('Receipt')) => `${prefix}${order?.order_no ? ' #' + order.order_no : ''} · ${order?.payment_method || ''} ${rm(order?.total ?? 0)}`.trim();
// Tunggu janji paling lama ms; lepas itu ralat TIMEOUT (janji asal dibiarkan, hasilnya diabaikan).
const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), ms))]);
const RECEIPT_WAIT_MS = 10000;
const PAY_WAIT_MS = 15000;   // had masa simpan bil + bayar (biasanya ~1s)

function itemLines(p, name, amount, indent = '') {
  const parts = printer.wrap(name, Math.min(W - 3, W - indent.length - (amount ? amount.length + 1 : 0)));
  const first = indent + (parts[0] || '');
  p.text(amount ? printer.lr(first, amount) : first);
  parts.slice(1).forEach(line => p.text('   ' + line));
}
function receiptBytes({ order, items }, { drawer = false } = {}) {
  const outlet = session.outlets.find(o => o.id === order.outlet_id) || {};
  const company = outlet.company_name?.trim() || session.business?.name || 'OutletCFO';
  const p = printer.escpos().init();
  if (drawer) p.drawer();          // laci terbuka semasa resit dicetak (cetak semula: tidak)
  p.align('center');
  p.bold(true).size(1, 2); printer.wrap(company).forEach(l => p.text(l)); p.size(1, 1).bold(false);
  if (outlet.name && outlet.name !== company) printer.wrap(outlet.name).forEach(l => p.text(l));
  if (outlet.company_reg_no) printer.wrap(outlet.company_reg_no).forEach(l => p.text(l));
  if (st.settings.receipt_header) st.settings.receipt_header.split('\n').forEach(r => printer.wrap(r).forEach(l => p.text(l)));
  const number = order.order_no ? '#' + order.order_no : '';
  const date = new Date(order.paid_at || order.created_at);
  const stamp = date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })
    + ' ' + date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false, hour: '2-digit', minute: '2-digit' });
  const tags = [order.order_type === 'bungkus' ? t('Takeaway') : t('Dine in'), order.table_no ? `${t('Table')} ${order.table_no}` : '', order.label || ''].filter(Boolean).join(' / ');
  p.feed(1).align('left').bold(true);
  if (number && number.length + stamp.length + 1 <= W) {
    p.text(printer.lr(number, stamp));
  } else {
    printer.wrap(number).forEach(l => p.text(l));
    p.text(stamp);
  }
  p.bold(false);
  printer.wrap(tags).forEach(l => p.text(l));
  p.line();
  nested(items, 'parent_item_id').forEach(it => {
    const mods = it.modifiers || [];
    const amount = receiptAmount(mods.length ? Number(it.unit_price) * it.qty : it.line_total);
    const qtyName = `${it.qty}x ${it.name}`;
    itemLines(p, it.parent_item_id && Number(it.qty) === 1 ? it.name : qtyName, amount, it.parent_item_id ? '  + ' : '');
    if (Number(it.qty) > 1) p.text(`   ${it.qty} x ${receiptAmount(it.unit_price)}`);
    mods.forEach(md => itemLines(p, md.name, Number(md.price) > 0 ? receiptAmount(Number(md.price) * it.qty) : '', '  + '));
    if (it.note) itemLines(p, it.note, '', '  * ');
  });
  p.line();
  if (Number(order.discount_amount) > 0) {   // Fasa 32: subjumlah + diskaun sebelum JUMLAH
    const pct = order.discount_type === 'peratus' ? ` ${Number(order.discount_value)}%` : '';
    p.text(printer.lr(t('Subtotal'), receiptAmount(order.subtotal)));
    p.text(printer.lr(t('Discount') + pct, '-' + receiptAmount(order.discount_amount)));
  }
  p.bold(true).size(1, 2).text(printer.lr(t('TOTAL'), receiptAmount(order.total))).size(1, 1).bold(false);
  p.text(printer.lr(t(order.payment_method || ''), receiptAmount(order.cash_received ?? order.total)));
  if (order.change_amount != null) p.text(printer.lr(t('Change'), receiptAmount(order.change_amount)));
  p.line().align('center');
  const footer = st.settings.receipt_footer?.trim() || (getLang() === 'ms' ? 'Terima kasih!' : 'Thank you!');
  footer.split('\n').forEach(r => printer.wrap(r).forEach(l => p.text(l)));
  p.text(`Ref ${order.id.slice(0, 8).toUpperCase()}`);
  return p.feed(4).cut().bytes();
}
function kitchenSlip(cart, lines) {
  const p = printer.escpos().init().align('center').bold(true).size(2, 2);
  p.text(cart.orderNo ? '#' + cart.orderNo : (cart.type === 'bungkus' ? t('TAKEAWAY') : t('KITCHEN')));
  p.size(1, 1);
  p.text([cart.type === 'bungkus' ? t('Takeaway') : t('Dine in'), cart.table ? `${t('Table')} ${cart.table}` : '', cart.label || ''].filter(Boolean).join(' / '));
  p.bold(false).text(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false, hour: '2-digit', minute: '2-digit' }));
  p.align('left').line();
  lines.forEach(l => {
    if (l.addon) { p.bold(true); printer.wrap(`  + ${l.name}`).forEach(s => p.text(s)); p.bold(false); return; }
    p.bold(true).size(1, 2); printer.wrap(`${l.qty} x ${l.name}`).forEach(s => p.text(s)); p.size(1, 1).bold(false);
    if (l.mods?.length) { p.bold(true); l.mods.forEach(md => printer.wrap('  + ' + md.name).forEach(s => p.text(s))); p.bold(false); }
    if (l.note) printer.wrap('  * ' + l.note).forEach(s => p.text(s));
  });
  return p.line().feed(4).cut().bytes();
}
const concat = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };

async function tryPrint(bytes, fromDone, opts = {}) {
  try {
    await printer.print(bytes, opts);
    if (fromDone) $('donePrint').textContent = t('Receipt printed.');
  } catch (e) {
    const msg = e.message === 'NOT_CONNECTED' ? t('Printer not connected. Tap "Printer" at the top, then "Print again".')
      : e.message === 'STALE' ? t('Not printed: it took too long (slow internet or printer). Tap "Print again" if needed.')
      : t('Print failed: ') + e.message;
    if (fromDone) $('donePrint').textContent = msg; else toast(msg, 'error');
  }
  paintPrinter();
}

// ================= Printer =================
function paintPrinter() {
  const s = printer.status();
  $('printerBtn').classList.toggle('ok', s.connected);
  $('printerLabel').textContent = s.connected ? (s.name || t('Printer')) : s.connecting ? t('Connecting printer...') : t('Connect printer');
}
printer.onStatus(paintPrinter);
// Tekan 1 (printer pernah disambung): cuba sambung semula, TANPA senarai pilih. Kalau gagal, tekan 2 buka senarai pilih.
// (Senarai pilih perlukan sentuhan baharu; menunggu sambungan menghabiskan sentuhan tadi, jadi tak boleh dalam tekanan yang sama.)
let pickNext = false;
$('printerBtn').onclick = async () => {
  if (!printer.supported()) { toast(t('This browser cannot use Bluetooth. Use Chrome on Android.'), 'error'); return; }
  if (printer.status().connected) {
    if (confirm(t('Print a test receipt?'))) tryPrint(printer.escpos().init().align('center').text('OutletCFO POS').text(t('Printer OK')).feed(4).cut().bytes(), false, { label: t('Test print') });
    return;
  }
  try {
    if (printer.known() && printer.canReconnect() && !pickNext) {
      toast(t('Connecting printer...'));
      if (await printer.reconnect({ timeout: 5000 })) toast(t('Printer connected.'));
      else { pickNext = true; toast(t('Printer not found. Switch it on, then tap Printer again to pick it from the list.'), 'error'); }
    } else {
      await printer.choose(); pickNext = false; toast(t('Printer connected.'));
    }
  } catch (e) { if (e.name !== 'NotFoundError') toast(t('Could not connect printer: ') + e.message, 'error'); }
  paintPrinter();
};
// Chrome Android tak benarkan sambung semula senyap selepas POS dibuka (getDevices() mati lalai), jadi sentuhan PERTAMA
// pada skrin (sekali setiap kali POS dibuka, hanya bila printer pernah disambung tetapi kini putus) membuka senarai pilih
// yang tunjuk printer terakhir sahaja: peniaga tekan satu baris, siap. Tidak mengganggu butang atau dialog yang ditekan.
let askedOnce = false;
addEventListener('click', async e => {
  const s = printer.status();
  if (askedOnce || !printer.supported() || s.connected || s.connecting || !printer.known() || printer.canReconnect()) return;
  if (e.target.closest?.('dialog, #printerBtn')) return;
  askedOnce = true;
  try { await printer.choose({ remembered: true }); toast(t('Printer connected.')); }
  catch (err) { if (err.name !== 'NotFoundError') toast(t('Could not connect printer: ') + err.message, 'error'); }
  paintPrinter();
}, true);

// ================= Bil terbuka =================
// Bil terbuka di pelayan + bil offline belum dihantar. Bil di pelayan disimpan (saveBills) untuk senarai offline.
async function refreshOpenCount() {
  if (st.offline) {
    st.openCount = (await offlineOpenBills()).length;
  } else {
    const { data: orders, error } = await sb.from('pos_orders').select('*').eq('outlet_id', st.outletId).eq('status', 'terbuka').order('created_at');
    if (error) return;
    saveBills(st.outletId, orders || [], orders?.length ? await itemsOf(orders.map(o => o.id)) : []);
    st.openCount = orders?.length || 0;
  }
  $('billCount').hidden = !st.openCount;
  $('billCount').textContent = st.openCount;
}
setInterval(() => { if (!$('app').hidden) refreshOpenCount(); }, 60000);

async function itemsOf(ids) {
  if (!ids.length) return [];
  const { data } = await sb.from('pos_order_items').select('id,order_id,menu_item_id,name,unit_price,qty,line_total,note,removed_at,created_at' + modCol()).in('order_id', ids).order('created_at');
  return data || [];
}
const timeOf = iso => new Date(iso).toLocaleTimeString(locale(), { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit' });
const orderTitle = o => [o.order_no ? '#' + o.order_no : '', o.table_no ? `${t('Table')} ${o.table_no}` : '', o.label || '', o.order_type === 'bungkus' ? t('Takeaway') : ''].filter(Boolean).join(' · ') || t('Bill {x}', { x: timeOf(o.paid_at || o.created_at) });   // bil dibayar offline: created_at = masa dihantar, paid_at = masa bayar sebenar

// Troli dari bil di pelayan (order + item).
function cartFromServer(o, items) {
  return {
    id: o.id, existing: true, orderNo: o.order_no, type: o.order_type, table: o.table_no || '', label: o.label || '',
    lines: items.filter(i => i.order_id === o.id && !i.removed_at).map(i => ({ key: uuid(), id: i.id, menuId: i.menu_item_id, name: i.name, price: Number(i.unit_price), mods: i.modifiers || [], parentId: i.parent_item_id || null, qty: i.qty, origQty: i.qty, note: i.note || '', origNote: i.note || '', saved: true, removed: false }))
  };
}
// Bil terbuka semasa tiada talian: bil di pelayan (gambaran terakhir) kecuali yang diubah di tablet ini, ditambah bil baru belum dihantar.
async function offlineOpenBills() {
  const local = await outbox.all(st.outletId).catch(() => []);
  const mine = new Set(local.map(b => b.id));
  const snap = loadBills(st.outletId);
  return [
    ...snap.orders.filter(o => !mine.has(o.id)).map(o => ({ id: o.id, o, items: snap.items.filter(i => i.order_id === o.id && !i.removed_at), cart: null })),
    ...local.filter(b => !b.pay).map(b => ({ id: b.id, o: null, items: null, cart: b.cart, at: b.createdAt }))
  ];
}
async function renderBillsOffline() {
  const box = $('viewBills');
  const rows = await offlineOpenBills();
  st.openCount = rows.length; $('billCount').hidden = !rows.length; $('billCount').textContent = rows.length;
  box.innerHTML = rows.length ? rows.map(r => {
    const c = r.cart, lines = c ? c.lines.filter(l => !l.removed) : null;
    const qty = c ? lines.reduce((a, l) => a + l.qty, 0) : r.items.reduce((a, i) => a + i.qty, 0);
    const total = c ? lines.reduce((a, l) => a + unitSen(l) * l.qty, 0) / 100 : r.items.reduce((a, i) => a + sen(i.line_total), 0) / 100;
    const at = c ? new Date(r.at).toISOString() : r.o.created_at;
    const title = c ? ([c.orderNo ? '#' + c.orderNo : '', c.table ? `${t('Table')} ${c.table}` : '', c.label || '', c.type === 'bungkus' ? t('Takeaway') : ''].filter(Boolean).join(' · ') || t('Bill {x}', { x: timeOf(at) })) : orderTitle(r.o);
    return `<div class="row"><div class="main"><b>${esc(title)}</b><small>${timeOf(at)} · ${t(qty === 1 ? '{n} item' : '{n} items', { n: qty })}${c ? ' · ' + esc(t('Waiting to send')) : ''}</small></div>
      <span class="amt">${rm(total)}</span><button type="button" class="btn primary" data-open="${esc(r.id)}">${t('Open')}</button></div>`;
  }).join('') : `<div class="empty">${t('No open bills. Save a bill from the Order screen to pay later.')}</div>`;
  box.onclick = e => {
    const b = e.target.closest('[data-open]');
    if (!b) return;
    const r = rows.find(x => x.id === b.dataset.open);
    st.cart = r.cart ? clone(r.cart) : cartFromServer(r.o, r.items);
    showView('order'); renderOrder();
    $('viewOrder').classList.add('cart-open');
  };
}

async function renderBills() {
  if (st.offline) { await renderBillsOffline(); return; }
  const box = $('viewBills');
  box.innerHTML = `<div class="empty">${t('Loading…')}</div>`;
  const { data: orders, error } = await sb.from('pos_orders').select('*').eq('outlet_id', st.outletId).eq('status', 'terbuka').order('created_at');
  if (error) { box.innerHTML = `<div class="empty">${t('Could not load bills.')}</div>`; return; }
  const items = await itemsOf(orders.map(o => o.id));
  saveBills(st.outletId, orders, items);
  st.openCount = orders.length; $('billCount').hidden = !orders.length; $('billCount').textContent = orders.length;
  box.innerHTML = orders.length ? orders.map(o => {
    const its = items.filter(i => i.order_id === o.id && !i.removed_at);
    const total = its.reduce((a, i) => a + sen(i.line_total), 0) / 100;
    return `<div class="row"><div class="main"><b>${esc(orderTitle(o))}</b><small>${timeOf(o.created_at)} · ${t(its.length === 1 ? '{n} item' : '{n} items', { n: its.reduce((a, i) => a + i.qty, 0) })}</small></div>
      <span class="amt">${rm(total)}</span><button type="button" class="btn primary" data-open="${esc(o.id)}">${t('Open')}</button></div>`;
  }).join('') : `<div class="empty">${t('No open bills. Save a bill from the Order screen to pay later.')}</div>`;
  box.onclick = async e => {
    const b = e.target.closest('[data-open]');
    if (!b) return;
    const o = orders.find(x => x.id === b.dataset.open);
    st.cart = cartFromServer(o, items);
    showView('order'); renderOrder();
    openCart();
  };
}

// ================= Hari ini =================
let summaryRequest = 0;

async function loadSummaryRows(query) {
  const rows = [];
  const ordered = query.order('id');
  const pageSize = 1000;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await ordered.range(start, start + pageSize - 1);
    if (error) return null;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

// Penapis Summary: satu senarai pada satu masa (kategori / item / bayaran / staf).
const SUMMARY_TABS = [['category', 'Category'], ['item', 'Item'], ['payment', 'Payment'], ['staff', 'Staff']];

function salesList(groups) {
  return [...groups].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([label, amount]) =>
    `<div class="row"><div class="main">${esc(label)}</div><span class="amt">${rm(amount / 100)}</span></div>`).join('');
}

async function renderSummary() {
  const request = ++summaryRequest;
  const box = $('viewSummary');
  const outlet = st.outletId;
  // Ikut masa BAYAR (paid_at, waktu Malaysia), sama dengan Rekod & shift, bukan order_date (tarikh bil dibuka).
  const today = todayKL();
  const from = `${today}T00:00:00+08:00`, to = `${addDays(today, 1)}T00:00:00+08:00`;
  box.innerHTML = `<div class="empty">${t('Loading…')}</div>`;

  const [orders, items, members] = await Promise.all([
    loadSummaryRows(sb.from('pos_orders').select('id,total,payment_method,paid_by' + (st.hasDiscount ? ',discount_amount' : ''))
      .eq('outlet_id', outlet).eq('status', 'dibayar').gte('paid_at', from).lt('paid_at', to)),
    loadSummaryRows(sb.from('pos_order_items')
      .select('id,name,line_total,menu_items(category),pos_orders!inner(id)')
      .eq('pos_orders.outlet_id', outlet).eq('pos_orders.status', 'dibayar')
      .gte('pos_orders.paid_at', from).lt('pos_orders.paid_at', to).is('removed_at', null)),
    session.isAdminUp ? sb.rpc('list_members') : null,
  ]);
  if (request !== summaryRequest || st.outletId !== outlet || st.view !== 'summary') return;
  if (!orders || !items) {
    box.innerHTML = `<div class="empty" role="alert">${t('Could not load summary')}</div>`;
    return;
  }
  if (!orders.length) {
    box.innerHTML = `<div class="empty">${t('No orders yet today.')}</div>`;
    return;
  }

  const categories = new Map(), products = new Map(), methods = new Map(), staff = new Map();
  const names = new Map((members?.data || []).map(member => [member.user_id, member.email]));
  if (session.user?.id && session.user.email) names.set(session.user.id, session.user.email);
  const add = (groups, key, amount) => groups.set(key, (groups.get(key) || 0) + sen(amount));
  let unnamedStaff = 0;
  for (const order of orders) {
    const cashier = order.paid_by;
    if (cashier && !names.get(cashier)) names.set(cashier, t('Staff {n}', { n: ++unnamedStaff }));
    add(methods, order.payment_method || t('Unknown'), order.total);
    add(staff, names.get(cashier) || t('Unknown'), order.total);
  }
  const paidIds = new Set(orders.map(order => order.id));
  for (const item of items) {
    if (!paidIds.has(item.pos_orders.id)) continue;
    add(categories, item.menu_items?.category?.trim() || t('Uncategorised'), item.line_total);
    add(products, item.name, item.line_total);
  }

  const totalSen = orders.reduce((a, o) => a + sen(o.total), 0);
  const discountSen = orders.reduce((a, o) => a + sen(o.discount_amount), 0);   // Fasa 32
  // Refund (owner/admin sahaja, sama sumber dengan tab Today): null = tiada akses / Fasa 26 belum dijalankan.
  const refunds = session.isAdminUp ? await refundTotals(orders.map(o => o.id)) : null;
  if (request !== summaryRequest || st.outletId !== outlet || st.view !== 'summary') return;
  const refundSen = refunds ? [...refunds.values()].reduce((a, v) => a + v, 0) : 0;
  const groups = { category: categories, item: products, payment: methods, staff };
  const paint = () => {
    const tab = groups[st.sumTab] ? st.sumTab : 'category';
    box.innerHTML = `<div class="summary"><div><b>${rm(totalSen / 100)}</b><span>${t('{n} paid orders', { n: orders.length })}</span></div>
        ${discountSen ? `<div><b>${rm(discountSen / 100)}</b><span>${t('Discounts given')}</span></div>` : ''}
        ${refundSen ? `<div><b class="neg">−${rm(refundSen / 100)}</b><span>${t('Refunds')}</span></div>
        <div><b>${rm((totalSen - refundSen) / 100)}</b><span>${t('Net sales')}</span></div>` : ''}</div>
      <div class="seg" role="tablist">${SUMMARY_TABS.map(([k, label]) =>
        `<button type="button" role="tab" class="seg-opt ${k === tab ? 'on' : ''}" aria-selected="${k === tab}" data-sum="${k}">${t(label)}</button>`).join('')}</div>
      <p class="muted">${t(discountSen ? 'Sales before refunds and discounts' : 'Sales before refunds')}</p>
      ${salesList(groups[tab])}`;
  };
  paint();
  box.onclick = e => {
    const b = e.target.closest('[data-sum]');
    if (!b) return;
    st.sumTab = b.dataset.sum;
    paint();
  };
}

// Hari yang dipapar di tab Today. Owner/admin boleh pilih hari lepas (untuk batal/refund order semalam selepas shift ditutup);
// manager ke bawah kekal hari ini sahaja (RLS pun hanya beri mereka order hari ini). Dipulihkan ke hari ini bila POS dibuka semula.
let todayPick = '';
async function renderToday() {
  const box = $('viewToday');
  box.innerHTML = `<div class="empty">${t('Loading…')}</div>`;
  const realToday = todayKL();
  const today = session.isAdminUp && todayPick && todayPick < realToday ? todayPick : realToday;
  const isPast = today !== realToday;
  // Ikut masa BAYAR / BATAL (waktu Malaysia), sama dengan Rekod & shift, bukan order_date (tarikh bil dibuka).
  const from = new Date(`${today}T00:00:00+08:00`).toISOString(), to = new Date(`${addDays(today, 1)}T00:00:00+08:00`).toISOString();
  const { data, error } = await sb.from('pos_orders').select('*').eq('outlet_id', st.outletId)
    .or(`and(status.eq.dibayar,paid_at.gte.${from},paid_at.lt.${to}),and(status.eq.batal,voided_at.gte.${from},voided_at.lt.${to})`);
  if (error) { box.innerHTML = `<div class="empty">${t('Could not load orders.')}</div>`; return; }
  const when = o => o.paid_at || o.voided_at || o.created_at;
  const orders = (data || []).sort((a, b) => when(b).localeCompare(when(a)));
  const paid = orders.filter(o => o.status === 'dibayar');
  const byMethod = {};
  paid.forEach(o => { byMethod[o.payment_method] = (byMethod[o.payment_method] || 0) + sen(o.total); });
  const sum = paid.reduce((a, o) => a + sen(o.total), 0);
  const discSum = paid.reduce((a, o) => a + sen(o.discount_amount), 0);   // Fasa 32 (undefined sebelum migration = 0)
  // Refund (Fasa 26, owner/admin): null = belum dijalankan, butang Refund disembunyi.
  const refunds = session.isAdminUp ? await refundTotals(paid.map(o => o.id)) : null;
  const refundSum = refunds ? [...refunds.values()].reduce((a, v) => a + v, 0) : 0;
  const dayNav = session.isAdminUp ? `<div class="daynav"><button type="button" class="btn ghost" data-day="-1" aria-label="${t('Previous day')}">‹</button>
      <input type="date" id="todayDate" value="${esc(today)}" max="${esc(realToday)}" aria-label="${t('Date')}">
      <button type="button" class="btn ghost" data-day="1" aria-label="${t('Next day')}" ${isPast ? '' : 'disabled'}>›</button>
      ${isPast ? `<button type="button" class="btn ghost" data-day="0">${t('Today')}</button>` : ''}</div>` : '';
  box.innerHTML = `${dayNav}${isPast ? '' : '<div id="todayShift"></div>'}<div class="summary"><div><b>${rm(sum / 100)}</b><span>${t('{n} paid orders', { n: paid.length })}</span></div>
      ${Object.entries(byMethod).map(([m, v]) => `<div><b>${rm(v / 100)}</b><span>${esc(m)}</span></div>`).join('')}
      ${discSum ? `<div><b>${rm(discSum / 100)}</b><span>${t('Discounts given')}</span></div>` : ''}
      ${refundSum ? `<div><b class="neg">−${rm(refundSum / 100)}</b><span>${t('Refunds')}</span></div>` : ''}</div>
    ${orders.length ? orders.map(o => `<div class="row ${o.status === 'batal' ? 'void' : ''}"><div class="main"${o.status === 'dibayar' ? ` data-view="${esc(o.id)}"` : ''}><b>${esc(orderTitle(o))}</b>
        <small>${timeOf(when(o))} · ${o.status === 'batal' ? `${t('Cancelled')}${o.void_reason ? ': ' + esc(o.void_reason) : ''}` : esc(o.payment_method || '')}${Number(o.discount_amount) > 0 && o.status !== 'batal' ? ` · ${t('Discount')} −${rm(o.discount_amount)}${o.discount_reason ? ' (' + esc(o.discount_reason) + ')' : ''}` : ''}</small></div>
        <span class="amt">${rm(o.total)}${refunds?.get(o.id) ? `<small class="neg">−${rm(refunds.get(o.id) / 100)}</small>` : ''}</span>
        ${o.status === 'dibayar' ? `<button type="button" class="btn ghost" data-view="${esc(o.id)}">${t('View')}</button><button type="button" class="btn ghost" data-print="${esc(o.id)}">${t('Print')}</button>${refunds ? `<button type="button" class="btn ghost" data-refund="${esc(o.id)}">${t('Refund')}</button>` : ''}${session.isAdminUp && !refunds?.get(o.id) ? `<button type="button" class="btn link danger" data-void="${esc(o.id)}">${t('Cancel')}</button>` : ''}` : ''}
      </div>`).join('') : `<div class="empty">${isPast ? t('No orders on this day.') : t('No orders yet today.')}</div>`}`;
  if (!isPast) renderShiftToday($('todayShift'));
  box.onchange = e => {
    if (e.target.id !== 'todayDate' || !e.target.value) return;
    todayPick = e.target.value >= realToday ? '' : e.target.value;   // tak boleh hari depan
    renderToday();
  };
  box.onclick = async e => {
    const dn = e.target.closest('[data-day]');
    if (dn) {
      const step = Number(dn.dataset.day);
      todayPick = step === 0 ? '' : (addDays(today, step) >= realToday ? '' : addDays(today, step));
      renderToday();
      return;
    }
    const vw = e.target.closest('[data-view]');
    if (vw) { openReceipt(vw.dataset.view); return; }
    const pr = e.target.closest('[data-print]');
    if (pr) {
      const since = Date.now();
      try { const r = await fetchReceipt(pr.dataset.print); st.lastReceipt = r; tryPrint(receiptBytes(r), false, { label: receiptLabel(r.order, t('Reprint')), since }); }
      catch (err) { toast(t('Print failed: ') + errText(err), 'error'); }
      return;
    }
    const rf = e.target.closest('[data-refund]');
    if (rf) { openRefund(orders.find(o => o.id === rf.dataset.refund), { onDone: renderToday, print: bytes => tryPrint(bytes, false, { label: t('Refund slip') }) }); return; }
    const v = e.target.closest('[data-void]');
    if (!v) return;
    // Order hari lepas dibayar tunai: pembatalan ditolak dari jangkaan laci shift yang sedang dibuka (void_shift_id), jadi beri amaran.
    const vo = orders.find(o => o.id === v.dataset.void);
    if (isPast && isCash(vo?.payment_method) && !confirm(t('This is a cash order from an earlier day. Cancelling it takes the cash out of the drawer of the shift that is open now. Continue?'))) return;
    const reason = prompt(t('Reason for cancelling this paid order:'));
    if (reason === null) return;
    const { error: err } = await sb.rpc('pos_void_order', { p_order: v.dataset.void, p_reason: reason });
    if (err) { toast(errText(err), 'error'); return; }
    toast(t('Order cancelled. The sale was removed from Records (kept in the Audit log).'));
    renderToday();
  };
}

// Lihat resit atas skrin tanpa cetak (permintaan pelanggan 7 Dis). Kandungan = receiptBytes() yang dinyahkod,
// jadi apa yang dipapar sama persis dengan kertas. Laci TIDAK dibuka (drawer: false).
let viewing = null;   // resit yang sedang dipapar
async function openReceipt(orderId) {
  viewing = null;
  $('receiptPaper').innerHTML = `<div class="c">${esc(t('Loading…'))}</div>`;
  $('receiptMsg').hidden = true;
  $('receiptPrint').disabled = true;
  if (!$('receiptDialog').open) $('receiptDialog').showModal();
  try {
    viewing = await within(fetchReceipt(orderId), RECEIPT_WAIT_MS);
    $('receiptPaper').innerHTML = printer.toLines(receiptBytes(viewing)).map(l =>
      `<div class="${[l.align === 'center' ? 'c' : l.align === 'right' ? 'r' : '', l.bold ? 'b' : '', l.tall ? 't' : ''].join(' ').trim()}">${esc(l.text)}</div>`).join('');
    $('receiptPrint').disabled = false;
  } catch (err) {
    $('receiptPaper').innerHTML = '';
    $('receiptMsg').textContent = t('Receipt could not be loaded: ') + errText(err);
    $('receiptMsg').hidden = false;
  }
}
$('receiptPrint').onclick = () => {
  if (!viewing) return;
  st.lastReceipt = viewing;
  tryPrint(receiptBytes(viewing), false, { label: receiptLabel(viewing.order, t('Reprint')), since: Date.now() });
};

// ================= Menu lain =================
$('moreBtn').onclick = () => {
  document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === getLang()));
  $('changeOutlet').hidden = session.outlets.length < 2;
  $('moreDialog').showModal();
};
document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { setLang(b.dataset.lang); renderThemeList(); if (menuEditReady) setupDialogs(); $('moreDialog').close(); renderOrder(); paintPrinter(); if (st.view !== 'order') showView(st.view); });
$('changeOutlet').onclick = () => { $('moreDialog').close(); pickedOutlet.set(''); pickOutlet(); };
// Buka laci duit tanpa jualan (tukar duit kecil, semak laci). Hanya hantar arahan ke printer: tiada rekod di pangkalan data,
// jadi dihadkan kepada manager ke atas. Laci tidak buka jika printer belum bersambung.
$('openDrawer').onclick = async () => {
  if (!session.isManagerUp) return;
  if (!printer.status().connected) { toast(t('Connect the printer first to open the cash drawer.'), 'error'); return; }
  try { await printer.print(printer.escpos().init().drawer().bytes(), { label: t('Open cash drawer') }); $('moreDialog').close(); toast(t('Cash drawer opened.')); }
  catch (e) { toast(t('Could not open the cash drawer: ') + e.message, 'error'); }
};
// Log cetakan: bila resit dicetak / laci dibuka di tablet ini (untuk semak "laci terbuka sendiri").
const clock = ms => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false });
const dayOf = ms => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: '2-digit' });
$('printLogBtn').onclick = () => {
  const rows = printer.printLog();
  $('printLogList').innerHTML = rows.length ? rows.map(r => {
    const wait = Math.round((r.at - (r.since || r.at)) / 1000);
    const res = r.ok ? t('Printed') : r.err === 'STALE' ? t('Cancelled (too late)') : r.err === 'NOT_CONNECTED' ? t('Printer not connected') : t('Failed') + ': ' + (r.err || '');
    return `<div class="sync-row"><b>${esc(dayOf(r.at))} ${esc(clock(r.at))} · ${esc(r.label || t('Print'))}</b>
      <small class="${r.ok ? 'muted' : 'neg'}">${esc(res)}${r.ok && r.drawer ? ' · ' + esc(t('drawer opened')) : ''}${wait >= 5 ? ' · ' + esc(t('{n}s after the tap', { n: wait })) : ''}${r.retry ? ' · ' + esc(t('resent after error')) : ''}</small></div>`;
  }).join('') : `<div class="empty">${t('Nothing printed yet on this tablet.')}</div>`;
  $('moreDialog').close();
  $('printLogDialog').showModal();
};
$('lockNow').onclick = () => { $('moreDialog').close(); lockNow(); };
$('logout').onclick = async () => {
  if (st.pending > 0) { toast(t('Send unsent sales before logging out.'), 'error'); return; }   // jualan belum dihantar mesti dihantar oleh pengguna yang sama
  if (!confirm(t('Log out from this tablet?'))) return;
  await sb.auth.signOut({ scope: 'local' });
  clearSnapshots();
  location.reload();
};
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => $(b.dataset.close).close()));

// Service worker: simpan fail app supaya POS boleh dibuka tanpa internet (pos/sw.js).
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => { /* pelayar tak benarkan: POS jalan seperti biasa */ }));
