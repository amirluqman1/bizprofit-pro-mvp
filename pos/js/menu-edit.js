// Mod "Edit menu" dalam POS (owner/admin): tambah / ubah / padam menu, kategori (nama + warna),
// dan seret untuk susun menu & kategori. Semua sekatan dikuatkuasa di database (Fasa 12 + Fasa 22):
// manager & staff tidak boleh ubah, pakej Free baca sahaja. UI ini hanya menyusun paparan.
import { inject } from './inject.js';
import { $, esc, icon, toast } from '../../app/js/ui.js';
import { sb, session } from '../../app/js/session.js';
import { t } from '../../app/js/i18n.js';
import { rm } from '../../app/js/format.js';
import { openModifierManager } from './modifiers.js';

export const OTHER = '__other';                       // kunci kategori untuk menu tanpa kategori
export const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#94a3b8'];
export const canEdit = () => session.isAdminUp;       // owner / admin (DB semak outlet + pakej)

let ctx = null;   // { st, reload, render }

// Kategori ikut susunan: dari menu_categories, kemudian kategori menu yang belum ada dalam table
// (cth. sebelum Fasa 22 dijalankan), dan "Lain-lain" (tanpa kategori) paling akhir.
export function categoryList(st) {
  const known = [...st.categories].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const names = new Set(known.map(c => c.name));
  const extra = [...new Set(st.menus.map(m => m.category).filter(c => c && !names.has(c)))].sort()
    .map(name => ({ name, color: null, sort_order: 1e6 }));
  const list = [...known, ...extra].map(c => ({ key: c.name, name: c.name, color: c.color }));
  if (st.menus.some(m => !m.category)) list.push({ key: OTHER, name: t('Other'), color: null });
  return list;
}
export const catKey = m => m.category || OTHER;
export function sortedMenus(st) {
  const order = new Map(categoryList(st).map((c, i) => [c.key, i]));
  return [...st.menus].sort((a, b) => (order.get(catKey(a)) ?? 1e6) - (order.get(catKey(b)) ?? 1e6)
    || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}
export const colorOf = (st, m) => st.categories.find(c => c.name === m.category)?.color || null;

const errText = e => {
  if (e?.code === '23505') return t('A menu with this name already exists.');
  if (e?.code === '23503') return t('This menu is used as a side dish in another menu\'s recipe (Food Cost). Remove it from that recipe first.');
  return e?.message || t('Unknown error.');
};

// ================= Seret untuk susun =================
// Seret elemen `item` dalam `container` (melalui `handle` jika diberi). Kotak lain beralih.
// onDrop(senarai data-id ikut susunan baru). Klik selepas seret diabaikan.
export function sortable(container, { item, handle, onDrop }) {
  container.addEventListener('click', ev => {
    if (Date.now() - (container.dragEndedAt || 0) < 400) { ev.stopPropagation(); ev.preventDefault(); }
  }, true);
  container.addEventListener('pointerdown', e => {
    if (!container.classList.contains('editing')) return;
    const grip = e.target.closest(handle || item);
    const el = grip?.closest(item);
    if (!el || !container.contains(el) || el.dataset.id == null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    const rect = el.getBoundingClientRect();
    let ghost = null, timer = null, last = null;
    const scroll = () => {   // tatal automatik bila hampir tepi
      if (!last) return;
      const r = container.getBoundingClientRect();
      if (last.y < r.top + 40) container.scrollTop -= 14; else if (last.y > r.bottom - 40) container.scrollTop += 14;
      if (last.x < r.left + 30) container.scrollLeft -= 14; else if (last.x > r.right - 30) container.scrollLeft += 14;
    };
    const move = ev => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!ghost) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        ghost = el.cloneNode(true);
        ghost.classList.add('drag-ghost');
        Object.assign(ghost.style, { width: rect.width + 'px', height: rect.height + 'px' });
        document.body.append(ghost);
        el.classList.add('drag-ph');
        timer = setInterval(scroll, 30);
      }
      ev.preventDefault();
      ghost.style.transform = `translate(${ev.clientX - rect.width / 2}px, ${ev.clientY - rect.height / 2}px)`;
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(item);
      if (over && over !== el && container.contains(over) && over.dataset.id != null) {
        const all = [...container.querySelectorAll(item)];
        if (all.indexOf(el) < all.indexOf(over)) over.after(el); else over.before(el);
      }
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      clearInterval(timer);
      if (!ghost) return;
      ghost.remove();
      el.classList.remove('drag-ph');
      container.dragEndedAt = Date.now();   // klik yang terhasil selepas seret diabaikan (lihat bawah)
      onDrop([...container.querySelectorAll(item)].filter(x => x.dataset.id != null).map(x => x.dataset.id));
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
}

// ================= Simpan susunan =================
async function saveMenuOrder(ids) {
  ids.forEach((id, i) => { const m = ctx.st.menus.find(x => x.id === id); if (m) m.sort_order = i + 1; });
  const { error } = await sb.rpc('reorder_menu', { p_outlet: ctx.st.outletId, p_ids: ids });
  if (error) { toast(t('Could not save the order: ') + errText(error), 'error'); await ctx.reload(); }
  ctx.render();
}
async function saveCategoryOrder(keys) {
  const names = keys.filter(k => k && k !== OTHER);
  names.forEach((n, i) => { const c = ctx.st.categories.find(x => x.name === n); if (c) c.sort_order = i + 1; });
  const { error } = await sb.rpc('reorder_menu_categories', { p_outlet: ctx.st.outletId, p_names: names });
  if (error) { toast(t('Could not save the order: ') + errText(error), 'error'); await ctx.reload(); }
  ctx.render();
}

// ================= Dialog menu =================
let editingMenu = null;
export function openMenuDialog(menu) {
  const st = ctx.st;
  editingMenu = menu || null;
  $('meTitle').textContent = menu ? t('Edit menu') : t('Add menu');
  $('meName').value = menu?.name || '';
  $('mePrice').value = menu ? Number(menu.selling_price).toFixed(2) : '';
  const cats = categoryList(st).filter(c => c.key !== OTHER);
  const current = menu ? (menu.category || '') : (st.cat && st.cat !== OTHER ? st.cat : '');
  $('meCat').innerHTML = [`<option value="">${esc(t('No category'))}</option>`,
    ...cats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`),
    `<option value="__new">${esc(t('+ New category…'))}</option>`].join('');
  $('meCat').value = current;
  $('meNewCat').value = ''; $('meNewCat').hidden = true;
  $('meAvail').checked = menu ? menu.available : true;
  $('meOpenBox').hidden = !st.hasOpenPrice;   // sebelum Fasa 44: tiada harga terbuka
  $('meOpen').checked = !!(st.hasOpenPrice && menu?.open_price);
  $('meDelete').hidden = !menu;
  paintMenuMods(menu ? (st.modLinks?.get(menu.id) || []) : []);
  loadDrafts(menu); paintLists();
  $('menuEditDialog').showModal();
  if (!menu) $('meName').focus();
}

// ================= Pilihan harga penuh + add-on milik menu (Fasa 28) =================
// vDraft: "Pilih satu" (Telur RM3 -> resit "Nasi Lemak Telur"). aDraft: add-on (+RM1.50 -> resit "+ Telur").
// Disembunyi sebelum Fasa 28 (st.hasVariants false).
let vDraft = [], aDraft = [], origV = [], origA = [];
const blank = () => ({ id: null, name: '', price: '', available: true });
function loadDrafts(menu) {
  const st = ctx.st;
  const vs = menu ? (st.variants?.get(menu.id) || []) : [];
  const g = menu ? st.menuAddonGroup?.get(menu.id) : null;
  vDraft = vs.map(v => ({ id: v.id, name: v.name, price: v.price.toFixed(2), available: v.available }));
  aDraft = (g?.options || []).map(o => ({ id: o.id, name: o.name, price: o.price.toFixed(2), available: o.available }));
  origV = vDraft.map(x => x.id); origA = aDraft.map(x => x.id);
  $('meAddonOne').checked = g ? g.multi === false : false;   // add-on tak wajib; hidup = hanya satu boleh dipilih (multi=false)
}
const named = list => list.filter(x => x.name.trim());
function paintLists() {
  const on = !!ctx.st.hasVariants;
  $('meLists').hidden = !on;
  if (!on) return;
  const rows = (list, k, ph, plus) => list.map((x, i) => `<div class="ed-row" data-k="${k}" data-i="${i}">
      <input class="ed-name" data-f="name" maxlength="40" value="${esc(x.name)}" placeholder="${esc(ph)}" autocomplete="off">
      <label class="ed-price"><span>${plus ? '+RM' : 'RM'}</span><input data-f="price" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(x.price)}" placeholder="0.00"></label>
      <button type="button" class="ed-avail ${x.available ? 'on' : ''}" data-f="avail">${x.available ? t('On') : t('Sold out')}</button>
      <button type="button" class="ed-del" data-del aria-label="${esc(t('Remove'))}">${icon('x')}</button></div>`).join('');
  $('meVariants').innerHTML = rows(vDraft, 'v', t('e.g. Egg'), false);
  $('meOwnAddons').innerHTML = rows(aDraft, 'a', t('e.g. Extra egg'), true);
  paintPriceHint();
}
// Harga menu ikut pilihan termurah: kemas kini teks sahaja (tanpa lukis semula baris, supaya kursor kekal).
function paintPriceHint() {
  const vs = named(vDraft).map(x => Number(x.price)).filter(n => n > 0);
  const open = !!(ctx.st.hasOpenPrice && $('meOpen').checked);   // harga terbuka: tiada harga tetap, tiada "Pilih satu"
  $('mePriceBox').hidden = open || vs.length > 0;
  $('mePriceAuto').hidden = open || !vs.length;
  $('mePriceAuto').textContent = vs.length ? t('Price follows the choices below (from {x}).', { x: rm(Math.min(...vs)) }) : '';
  $('meVarSec').hidden = open;
  $('meOpenHint').hidden = !open;
}
function checkLists() {
  for (const [list, k] of [[vDraft, 'v'], [aDraft, 'a']]) {
    const n = named(list);
    // Pilih satu: harga penuh wajib > 0. Add-on: harga kosong = RM0 (percuma), hanya harga negatif ditolak.
    const bad = n.find(x => k === 'v' ? !(Number(x.price) > 0) : !(Number(x.price || 0) >= 0));
    if (bad) {
      const el = document.querySelector(`#meForm .ed-row[data-k="${k}"][data-i="${list.indexOf(bad)}"] [data-f="price"]`);
      el?.focus(); el?.scrollIntoView({ block: 'center' });   // bawa pengguna terus ke baris yang bermasalah
      const x = bad.name.trim();
      return k === 'v' ? t('Choice "{x}" needs a price above RM 0.', { x }) : t('Add-on "{x}" cannot have a negative price.', { x });
    }
    if (new Set(n.map(x => x.name.trim().toLowerCase())).size !== n.length) return t('Two rows have the same name.');
  }
  return null;
}
async function syncRows(table, list, orig, extra) {
  const keep = named(list), keepIds = new Set(keep.filter(x => x.id).map(x => x.id));
  const gone = orig.filter(id => !keepIds.has(id));
  if (gone.length) { const { error } = await sb.from(table).delete().in('id', gone); if (error) return error; }
  for (const [i, x] of keep.entries()) {
    const r = { name: x.name.trim(), price: Math.round(Number(x.price) * 100) / 100, available: x.available, sort_order: i + 1 };
    const { error } = x.id ? await sb.from(table).update(r).eq('id', x.id) : await sb.from(table).insert({ ...r, ...extra });
    if (error) return error;
  }
  return null;
}
async function saveLists(menuId) {
  const st = ctx.st;
  if (!st.hasVariants) return null;
  let err = await syncRows('menu_variants', vDraft, editingMenu ? origV : [], { menu_item_id: menuId });
  if (err) return err;
  let g = editingMenu ? st.menuAddonGroup.get(menuId) : null;
  const one = $('meAddonOne').checked;
  if (!named(aDraft).length) {   // tiada add-on lagi: buang kumpulan (pilihan & lekatan ikut terpadam)
    if (g) { const { error } = await sb.from('menu_modifier_groups').delete().eq('id', g.id); if (error) return error; }
    return null;
  }
  if (!g) {
    const { data, error } = await sb.from('menu_modifier_groups')
      .insert({ outlet_id: st.outletId, name: 'Add-on', multi: !one, required: false, menu_item_id: menuId }).select('id').single();
    if (error) return error;
    g = { id: data.id };
    const { error: e2 } = await sb.from('menu_modifier_links').insert({ menu_item_id: menuId, group_id: g.id });
    if (e2) return e2;
  } else if (g.multi === one) {   // suis berubah: simpan (multi = boleh pilih banyak)
    const { error } = await sb.from('menu_modifier_groups').update({ multi: !one }).eq('id', g.id);
    if (error) return error;
  }
  return syncRows('menu_modifier_options', aDraft, editingMenu ? origA : [], { group_id: g.id });
}

// Modifier untuk menu ini (Fasa 25): senarai kumpulan dengan kotak tick. Disembunyi sebelum Fasa 25.
function paintMenuMods(checked) {
  const st = ctx.st, on = new Set(checked);
  $('meModsBox').hidden = !st.hasMods;
  if (!st.hasMods) return;
  $('meMods').innerHTML = st.modGroups.length
    ? st.modGroups.map(g => `<div class="me-mod"><label class="check"><input type="checkbox" data-mg="${esc(g.id)}" ${on.has(g.id) ? 'checked' : ''}>
        <span><b>${esc(g.name)}</b> <small class="muted">${g.multi ? t('Pick any') : t('Pick one')}${g.required ? ' · ' + t('Required') : ''} · ${esc(g.options.map(o => o.name + (o.price > 0 ? ' +' + rm(o.price) : '')).join(', ') || '-')}</small></span></label>
        <button type="button" class="btn link" data-editmg="${esc(g.id)}" aria-label="${esc(t('Edit group'))}">${icon('pencil')}</button></div>`).join('')
    : `<p class="muted small">${t('No modifier groups yet. Create one, e.g. "Side dish" with Fried egg, Boiled egg, Fried chicken.')}</p>`;
}
const checkedMods = () => [...document.querySelectorAll('#meMods [data-mg]:checked')].map(x => x.dataset.mg);
// Buka pengurus modifier dari dialog menu. Bila ditutup: kekalkan tick semasa, tick kumpulan baru,
// dan ikut perubahan "Used by menus" yang dibuat untuk menu ini dalam pengurus.
function groupFromMenu(opts) {
  const st = ctx.st, keep = new Set(checkedMods()), before = new Set(st.modGroups.map(g => g.id));
  const linksOf = () => new Set(editingMenu ? (st.modLinks.get(editingMenu.id) || []) : []);
  const was = linksOf();
  openModifierManager({ ...opts, onClose: () => {
    const now = linksOf();
    const ids = st.modGroups.map(g => g.id).filter(id =>
      !before.has(id) || (was.has(id) !== now.has(id) ? now.has(id) : keep.has(id)));
    paintMenuMods(ids);
  } });
}
async function saveMenuMods(menuId) {
  const st = ctx.st;
  if (!st.hasMods) return null;
  // Hanya kumpulan KONGSI (kumpulan add-on milik menu diurus oleh saveLists).
  const shared = new Set(st.modGroups.map(g => g.id));
  const now = checkedMods(), was = editingMenu ? (st.modLinks.get(menuId) || []).filter(id => shared.has(id)) : [];
  const add = now.filter(id => !was.includes(id)), del = was.filter(id => !now.includes(id));
  if (del.length) { const { error } = await sb.from('menu_modifier_links').delete().eq('menu_item_id', menuId).in('group_id', del); if (error) return error; }
  if (add.length) { const { error } = await sb.from('menu_modifier_links').insert(add.map(g => ({ menu_item_id: menuId, group_id: g }))); if (error) return error; }
  return null;
}

async function saveMenu(e) {
  e.preventDefault();
  const st = ctx.st;
  const name = $('meName').value.trim();
  if (!name) { toast(t('Enter the menu name.'), 'error'); return; }
  const open = !!(st.hasOpenPrice && $('meOpen').checked);
  if (open && st.hasVariants && named(vDraft).length) { toast(t('An open price menu cannot have "Choose one" choices. Remove them first.'), 'error'); return; }
  const listErr = st.hasVariants ? checkLists() : null;
  if (listErr) { toast(listErr, 'error'); return; }
  // Menu yang ada pilihan: harga menu = pilihan termurah (untuk grid & Food Cost).
  const vPrices = st.hasVariants && !open ? named(vDraft).map(x => Number(x.price)) : [];
  const price = open ? 0 : vPrices.length ? Math.min(...vPrices) : Number($('mePrice').value) || 0;
  // Tanpa harga asas dan tanpa "Pilih satu": dibenarkan jika ada add-on (harga datang dari add-on yang dipilih).
  const fromAddons = !vPrices.length && st.hasVariants && named(aDraft).some(x => x.available);
  if (!open && !(price > 0) && !fromAddons) { toast(t('Enter a price above RM 0, or add an add-on (menus without either are not shown at the POS).'), 'error'); return; }
  let category = $('meCat').value;
  if (category === '__new') {
    category = $('meNewCat').value.trim();
    if (!category) { toast(t('Enter the new category name.'), 'error'); return; }
  }
  category = category || null;
  const row = { name, selling_price: Math.round(price * 100) / 100, category, available: $('meAvail').checked, ...(st.hasOpenPrice ? { open_price: open } : {}) };
  // Tukar kategori: letak di hujung kategori baru.
  if (editingMenu && (editingMenu.category || null) !== category) {
    row.sort_order = Math.max(0, ...st.menus.filter(m => (m.category || null) === category).map(m => m.sort_order)) + 1;
  }
  $('meSave').disabled = true;
  const res = editingMenu
    ? await sb.from('menu_items').update(row).eq('id', editingMenu.id).select('id')
    : await sb.from('menu_items').insert({ ...row, outlet_id: st.outletId }).select('id');
  $('meSave').disabled = false;
  if (res.error || !res.data?.length) { toast(t('Save failed: ') + (res.error ? errText(res.error) : t('no access.')), 'error'); return; }
  const modErr = (await saveLists(res.data[0].id)) || (await saveMenuMods(res.data[0].id));
  if (modErr) toast(t('Menu saved, but add-ons/modifiers were not saved: ') + (modErr.message || ''), 'error');
  $('menuEditDialog').close();
  toast(editingMenu ? t('Menu updated.') : t('Menu added.'));
  if (category && !editingMenu) st.cat = category;
  await ctx.reload(); ctx.render();
}

async function deleteMenu() {
  const m = editingMenu;
  if (!m || !confirm(t('Delete "{x}"? Past orders keep their name and price. Its recipe in Food Cost is also deleted.', { x: m.name }))) return;
  const { error, data } = await sb.from('menu_items').delete().eq('id', m.id).select('id');
  if (error || !data?.length) { toast(t('Could not delete: ') + (error ? errText(error) : t('no access.')), 'error'); return; }
  $('menuEditDialog').close();
  toast(t('"{x}" deleted.', { x: m.name }));
  await ctx.reload(); ctx.render();
}

// ================= Dialog kategori =================
let editingCat = null, pickedColor = null;
export function openCategoryDialog(name) {
  const st = ctx.st;
  editingCat = name ? st.categories.find(c => c.name === name) || { name, color: null, missing: true } : null;
  pickedColor = editingCat?.color || null;
  $('ceTitle').textContent = editingCat ? t('Edit category') : t('Add category');
  $('ceName').value = editingCat?.name || '';
  paintSwatches();
  const used = editingCat ? st.menus.filter(m => m.category === editingCat.name).length : 0;
  $('ceDelete').hidden = !editingCat;
  $('ceDelete').disabled = used > 0;
  $('ceInfo').textContent = editingCat ? (used ? t('{n} menus in this category. Move or delete them before deleting the category.', { n: used }) : t('This category is empty.')) : '';
  $('catEditDialog').showModal();
  if (!editingCat) $('ceName').focus();
}
function paintSwatches() {
  $('ceColors').innerHTML = [null, ...PALETTE].map(c => `<button type="button" class="sw-btn ${c === pickedColor ? 'on' : ''}" data-color="${c || ''}"
    style="${c ? `--c:${c}` : ''}" aria-label="${c || esc(t('No colour'))}" aria-pressed="${c === pickedColor}">${c ? '' : '∅'}</button>`).join('');
}

async function saveCategory(e) {
  e.preventDefault();
  const st = ctx.st;
  const name = $('ceName').value.trim();
  if (!name || name.length > 40) { toast(t('Category name must be 1 to 40 characters.'), 'error'); return; }
  $('ceSave').disabled = true;
  let error = null;
  if (!editingCat) {
    const max = Math.max(0, ...st.categories.map(c => c.sort_order));
    ({ error } = await sb.from('menu_categories').insert({ outlet_id: st.outletId, name, color: pickedColor, sort_order: max + 1 }));
    if (!error) st.cat = name;
  } else {
    if (name !== editingCat.name) {
      ({ error } = await sb.rpc('rename_menu_category', { p_outlet: st.outletId, p_old: editingCat.name, p_new: name }));
      if (!error && st.cat === editingCat.name) st.cat = name;
    }
    if (!error && pickedColor !== (editingCat.color || null)) {
      const res = await sb.from('menu_categories').update({ color: pickedColor }).eq('outlet_id', st.outletId).eq('name', name).select('name');
      error = res.error || (res.data?.length ? null : { message: t('no access.') });
    }
  }
  $('ceSave').disabled = false;
  if (error) { toast(t('Save failed: ') + errText(error), 'error'); return; }
  $('catEditDialog').close();
  toast(t('Category saved.'));
  await ctx.reload(); ctx.render();
}

async function deleteCategory() {
  const c = editingCat;
  if (!c || !confirm(t('Delete the category "{x}"?', { x: c.name }))) return;
  const { error, data } = await sb.from('menu_categories').delete().eq('outlet_id', ctx.st.outletId).eq('name', c.name).select('name');
  if (error || !data?.length) { toast(t('Could not delete: ') + (error ? errText(error) : t('no access.')), 'error'); return; }
  $('catEditDialog').close();
  if (ctx.st.cat === c.name) ctx.st.cat = null;
  toast(t('Category deleted.'));
  await ctx.reload(); ctx.render();
}

// ================= Pasang =================
export function setupMenuEdit(c) {
  ctx = c;
  inject('menu-edit', `
  <dialog id="menuEditDialog"><form id="meForm" class="stack" novalidate>
    <h2 id="meTitle"></h2>
    <label class="field"><span>${t('Name')}</span><input id="meName" maxlength="80" autocomplete="off" placeholder="${esc(t('e.g. Nasi Lemak Ayam'))}"></label>
    <label class="field" id="mePriceBox"><span>${t('Price (RM)')}</span><input id="mePrice" type="number" inputmode="decimal" min="0" step="0.01"><small class="muted">${t('Leave empty if the price comes from the add-ons below.')}</small></label>
    <p class="muted small" id="mePriceAuto" hidden></p>
    <div id="meOpenBox" hidden>
      <label class="check"><input type="checkbox" id="meOpen"> <span>${t('Open price (type the price when selling)')}</span></label>
      <p class="muted small" id="meOpenHint" hidden>${t('At the POS, tapping this menu opens a price keypad. Good for items sold by weight or custom orders.')}</p>
    </div>
    <label class="field"><span>${t('Category')}</span><select id="meCat"></select></label>
    <input id="meNewCat" maxlength="40" placeholder="${esc(t('New category name'))}" hidden>
    <label class="check"><input type="checkbox" id="meAvail"> <span>${t('Available today')}</span></label>
    <div id="meLists" class="stack" hidden>
      <div class="ed-sec" id="meVarSec"><h3>${t('Choose one (full price)')}</h3>
        <p class="muted small">${t('e.g. Egg RM3, Chicken RM8. The receipt says "Nasi Lemak Egg". Leave empty if this menu has one price.')}</p>
        <div id="meVariants"></div><button type="button" class="btn ghost ed-add" data-addrow="v">${t('+ Add choice')}</button></div>
      <div class="ed-sec"><h3>${t('Add-ons')}</h3>
        <p class="muted small">${t('Extras customers can add, as many as they like. The receipt shows "+ Extra egg" under the item.')} ${t('Leave the price empty for a free add-on.')}</p>
        <div id="meOwnAddons"></div><button type="button" class="btn ghost ed-add" data-addrow="a">${t('+ Add add-on')}</button>
        <label class="check"><input type="checkbox" id="meAddonOne"> <span>${t('Customers can pick only one')}</span></label>
        <p class="muted small">${t('Optional. Turn on for choices like Hot / Iced where only one makes sense.')}</p></div>
    </div>
    <details class="field" id="meModsBox" hidden><summary>${t('More options (shared, e.g. Ice level)')}</summary>
      <div id="meMods" class="mm-menus"></div>
      <button type="button" class="btn ghost" id="meModsNew">${t('+ New modifier group')}</button></details>
    <p class="muted small">${t('Recipes and cost per plate are set in OutletCFO → Food Cost.')}</p>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" data-close="menuEditDialog">${t('Cancel')}</button>
      <button class="btn primary" id="meSave">${t('Save')}</button>
    </div>
    <button type="button" class="btn link danger" id="meDelete">${t('Delete menu')}</button>
  </form></dialog>
  <dialog id="catEditDialog"><form id="ceForm" class="stack" novalidate>
    <h2 id="ceTitle"></h2>
    <label class="field"><span>${t('Category name')}</span><input id="ceName" maxlength="40" autocomplete="off" placeholder="${esc(t('e.g. Drinks'))}"></label>
    <div class="field"><span>${t('Colour')}</span><div id="ceColors" class="swatches"></div></div>
    <p class="muted small" id="ceInfo"></p>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" data-close="catEditDialog">${t('Cancel')}</button>
      <button class="btn primary" id="ceSave">${t('Save')}</button>
    </div>
    <button type="button" class="btn link danger" id="ceDelete">${t('Delete category')}</button>
  </form></dialog>`);
  document.querySelectorAll('#menuEditDialog [data-close], #catEditDialog [data-close]').forEach(b => b.onclick = () => $(b.dataset.close).close());
  $('meCat').onchange = () => { $('meNewCat').hidden = $('meCat').value !== '__new'; if (!$('meNewCat').hidden) $('meNewCat').focus(); };
  $('meForm').addEventListener('submit', saveMenu);
  $('meDelete').onclick = deleteMenu;
  const lists = $('meLists');
  const rowOf = e => { const r = e.target.closest('[data-k]'); return r && { list: r.dataset.k === 'v' ? vDraft : aDraft, i: Number(r.dataset.i) }; };
  $('meOpen').addEventListener('change', paintPriceHint);
  lists.addEventListener('input', e => {
    const r = rowOf(e), f = e.target.dataset.f;
    if (!r || !f) return;
    r.list[r.i][f] = e.target.value;
    if (r.list === vDraft) paintPriceHint();
  });
  lists.addEventListener('click', e => {
    const add = e.target.closest('[data-addrow]');
    if (add) {
      const list = add.dataset.addrow === 'v' ? vDraft : aDraft;
      list.push(blank()); paintLists();
      $(add.dataset.addrow === 'v' ? 'meVariants' : 'meOwnAddons').querySelector('.ed-row:last-child .ed-name')?.focus();
      return;
    }
    const r = rowOf(e);
    if (!r) return;
    if (e.target.closest('[data-del]')) { r.list.splice(r.i, 1); paintLists(); }
    else if (e.target.closest('[data-f="avail"]')) { r.list[r.i].available = !r.list[r.i].available; paintLists(); }
  });
  $('meModsNew').onclick = () => groupFromMenu({ startNew: true });
  $('meMods').addEventListener('click', e => {
    const b = e.target.closest('[data-editmg]');
    if (b) { e.preventDefault(); groupFromMenu({ editId: b.dataset.editmg }); }
  });
  $('ceForm').addEventListener('submit', saveCategory);
  $('ceDelete').onclick = deleteCategory;
  $('ceColors').addEventListener('click', e => { const b = e.target.closest('[data-color]'); if (b) { pickedColor = b.dataset.color || null; paintSwatches(); } });
  sortable($('menuGrid'), { item: '.mi', handle: '.grip', onDrop: saveMenuOrder });
  sortable($('cats'), { item: '.cat', onDrop: saveCategoryOrder });
}
