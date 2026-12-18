// Modifier menu POS (Fasa 25): pilih saiz/gula/ais, extra berbayar.
// Kaunter: pemilih modifier bila menu ada kumpulan. Owner/admin: urus kumpulan di "Edit menu".
// Harga & sekatan dikuatkuasa DATABASE (trigger pos_items_before_write); tablet hanya hantar ID pilihan.
// Tahan jika Fasa 25 belum dijalankan: tiada kumpulan = POS berjalan seperti biasa.
import { inject } from './inject.js';
import { $, esc, icon, toast } from '../../app/js/ui.js';
import { sb } from '../../app/js/session.js';
import { rm } from '../../app/js/format.js';
import { t } from '../../app/js/i18n.js';

import { sen, modPriceSen } from './calc.js';
export { modPriceSen };   // kiraan sebenar di calc.js
let ctx = null;   // { st, reload, render }

const errText = e => {
  if (e?.code === '23505') return t('That name is already used.');
  if (e?.code === '42501') return t('No access. Modifiers need the Pro plan or higher and an owner/admin account.');
  return e?.message || t('Unknown error.');
};

// ================= Muat =================
// st.allGroups   = semua kumpulan [{ id, name, multi, required, menu_item_id, options: [...] }]
// st.modGroups   = kumpulan KONGSI sahaja (cth. Ais) untuk pengurus kumpulan
// st.menuAddonGroup = Map(menuId -> kumpulan add-on milik menu itu, Fasa 28)
// st.modLinks    = Map(menuId -> [groupId])
// st.variants    = Map(menuId -> [{ id, name, price, available }]) pilihan harga penuh (Fasa 28)
export async function loadModifiers(st) {
  await Promise.all([loadAddons(st), loadVariants(st)]);
  st.allGroups = []; st.modGroups = []; st.menuAddonGroup = new Map(); st.modLinks = new Map(); st.hasMods = false;
  let g = await sb.from('menu_modifier_groups').select('id,name,multi,required,sort_order,menu_item_id').eq('outlet_id', st.outletId);
  if (g.error) g = await sb.from('menu_modifier_groups').select('id,name,multi,required,sort_order').eq('outlet_id', st.outletId);   // sebelum Fasa 28
  const [o, l] = await Promise.all([
    sb.from('menu_modifier_options').select('id,group_id,name,price,available,sort_order'),
    sb.from('menu_modifier_links').select('menu_item_id,group_id')]);
  if (g.error || o.error || l.error) return;   // sebelum Fasa 25: tiada modifier
  st.hasMods = true;                            // lajur pos_order_items.modifiers wujud
  const bySort = (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  st.allGroups = (g.data || []).sort(bySort).map(x => ({
    ...x, menu_item_id: x.menu_item_id || null,
    options: (o.data || []).filter(op => op.group_id === x.id).sort(bySort).map(op => ({ ...op, price: Number(op.price) }))
  }));
  st.modGroups = st.allGroups.filter(x => !x.menu_item_id);
  st.allGroups.filter(x => x.menu_item_id).forEach(x => st.menuAddonGroup.set(x.menu_item_id, x));
  const ids = new Set(st.allGroups.map(x => x.id));
  for (const link of l.data || []) {
    if (!ids.has(link.group_id)) continue;
    if (!st.modLinks.has(link.menu_item_id)) st.modLinks.set(link.menu_item_id, []);
    st.modLinks.get(link.menu_item_id).push(link.group_id);
  }
}

// Pilihan harga penuh (Fasa 28). st.hasVariants = false sebelum migration.
async function loadVariants(st) {
  st.variants = new Map(); st.hasVariants = false;
  const { data, error } = await sb.from('menu_variants').select('id,menu_item_id,name,price,available,sort_order').order('sort_order').order('name');
  if (error) return;
  st.hasVariants = true;
  for (const v of data || []) {
    if (!st.variants.has(v.menu_item_id)) st.variants.set(v.menu_item_id, []);
    st.variants.get(v.menu_item_id).push({ ...v, price: Number(v.price) });
  }
}
// Harga add-on yang tersedia untuk satu menu (kumpulan milik menu itu).
const addonPrices = (st, menuId) => (st.menuAddonGroup?.get(menuId)?.options || []).filter(o => o.available).map(o => o.price);
// Menu berharga RM0 hanya dijual jika ada add-on tersedia (harga = add-on yang dipilih).
export const hasAddonPrice = (st, menuId) => addonPrices(st, menuId).length > 0;
export const variantsFor = (st, menuId) => st.variants?.get(menuId) || [];
const availVariants = (st, menuId) => variantsFor(st, menuId).filter(v => v.available);
// Harga dipapar di grid: "dari RM3" jika ada pilihan.
export function priceLabel(st, m) {
  const vs = availVariants(st, m.id);
  if (!vs.length && Number(m.selling_price) === 0) {   // harga asas RM0: harga datang dari add-on (paparan "dari RM x")
    const ps = addonPrices(st, m.id);
    return ps.length ? t('from {x}', { x: rm(Math.min(...ps)) }) : rm(0);
  }
  if (!vs.length) return rm(m.selling_price);
  const min = Math.min(...vs.map(v => v.price)), max = Math.max(...vs.map(v => v.price));
  return min === max ? rm(min) : t('from {x}', { x: rm(min) });
}

// Add-on dari menu sedia ada (Fasa 27). st.addonLinks = Map(menuId -> [menuId add-on ikut susunan]).
// st.hasAddons = false sebelum Fasa 27 (lajur parent_item_id belum wujud).
async function loadAddons(st) {
  st.addonLinks = new Map(); st.hasAddons = false;
  const { data, error } = await sb.from('menu_addons').select('menu_item_id,addon_item_id,sort_order').order('sort_order');
  if (error) return;
  st.hasAddons = true;
  for (const a of data || []) {
    if (!st.addonLinks.has(a.menu_item_id)) st.addonLinks.set(a.menu_item_id, []);
    st.addonLinks.get(a.menu_item_id).push(a.addon_item_id);
  }
}
// Menu add-on untuk satu menu (hanya yang wujud dalam senarai menu POS outlet ini).
export function addonsFor(st, menuId) {
  return (st.addonLinks?.get(menuId) || []).map(id => st.menus.find(m => m.id === id)).filter(Boolean);
}

// Kumpulan untuk satu menu (hanya yang ada sekurang-kurangnya satu pilihan tersedia), ikut susunan kumpulan.
export function groupsFor(st, menuId) {
  const linked = new Set(st.modLinks?.get(menuId) || []);
  return (st.allGroups || []).filter(g => linked.has(g.id) && g.options.some(o => o.available));
}
export const modSig = mods => (mods || []).map(m => m.id || `${m.group}:${m.name}`).sort().join('|');

// ================= Skrin pilih item (kaunter) =================
export const needsSheet = (st, m) => !!(availVariants(st, m.id).length || groupsFor(st, m.id).length || addonsFor(st, m.id).length);

// Pulangkan { variant, mods: [{ id, group, name, price }], addons: [menu], qty } atau null jika dibatalkan.
export function pickItem(st, menu) {
  const variants = variantsFor(st, menu.id), needV = variants.some(v => v.available);
  const zeroBase = !needV && Number(menu.selling_price) === 0;   // tiada harga asas: wajib pilih sekurang-kurangnya satu add-on
  const groups = groupsFor(st, menu.id);
  const own = groups.find(g => g.menu_item_id === menu.id), shared = groups.filter(g => g !== own);
  const menuAddons = addonsFor(st, menu.id);
  return new Promise(resolve => {
    let variant = null, qty = 1, settled = false;
    const sel = new Set(), addSel = new Set();
    const dlg = $('itemSheet');
    const finish = v => { if (settled) return; settled = true; dlg.close(); resolve(v); };
    const mods = () => groups.flatMap(g => g.options.filter(o => sel.has(o.id)).map(o => ({ id: o.id, group: g.name, name: o.name, price: o.price })));
    const picked = () => menuAddons.filter(a => addSel.has(a.id));
    const card = (attrs, on, name, price, off) => `<button type="button" class="opt-card ${on ? 'on' : ''}" ${attrs} ${off ? 'disabled' : ''} aria-pressed="${on}">
        <b>${esc(name)}</b><span>${off ? t('Sold out') : price}</span><i class="tick" aria-hidden="true">✓</i></button>`;
    const section = (title, hint, body) => `<section class="sheet-sec"><h3>${esc(title)} <small>${esc(hint)}</small></h3><div class="opt-grid">${body}</div></section>`;
    const paint = () => {
      $('isTitle').textContent = variant ? `${menu.name} ${variant.name}` : menu.name;
      $('isBody').innerHTML =
        (variants.length ? section(t('Choose one'), t('Required'), variants.map(v => card(`data-v="${esc(v.id)}"`, variant?.id === v.id, v.name, rm(v.price), !v.available)).join('')) : '')
        + shared.map(g => section(g.name, g.required ? t('Required') : g.multi ? t('Pick any') : t('Optional'),
            g.options.filter(o => o.available).map(o => card(`data-g="${esc(g.id)}" data-o="${esc(o.id)}"`, sel.has(o.id), o.name, o.price > 0 ? '+' + rm(o.price) : '')).join(''))).join('')
        + (own || menuAddons.length ? section(t('Add-ons'), zeroBase ? t('Required') : own && !own.multi ? t('Pick one (optional)') : t('Pick any'),
            (own ? own.options.filter(o => o.available).map(o => card(`data-g="${esc(own.id)}" data-o="${esc(o.id)}"`, sel.has(o.id), o.name, '+' + rm(o.price))).join('') : '')
            + menuAddons.map(a => card(`data-a="${esc(a.id)}"`, addSel.has(a.id), a.name, '+' + rm(a.selling_price), !a.available)).join('')) : '');
      const base = variant ? sen(variant.price) : needV ? 0 : sen(menu.selling_price);
      const each = base + modPriceSen(mods()) + picked().reduce((x, a) => x + sen(a.selling_price), 0);
      const noneYet = zeroBase && !mods().length && !picked().length;
      const ready = !(needV && !variant) && !noneYet && !shared.some(g => g.required && !g.options.some(o => sel.has(o.id)));
      $('isQty').textContent = qty;
      $('isAdd').disabled = !ready;
      $('isAdd').textContent = ready ? `${t('Add')} · ${rm(each * qty / 100)}` : (needV && !variant ? t('Choose one first') : noneYet ? t('Choose an add-on first') : t('Choose the required options'));
    };
    $('isBody').onclick = e => {
      const b = e.target.closest('button.opt-card');
      if (!b || b.disabled) return;
      if (b.dataset.v) { const v = variants.find(x => x.id === b.dataset.v); variant = variant?.id === v.id ? null : v; }
      else if (b.dataset.a) { if (addSel.has(b.dataset.a)) addSel.delete(b.dataset.a); else addSel.add(b.dataset.a); }
      else if (b.dataset.o) {
        const g = groups.find(x => x.id === b.dataset.g);
        if (sel.has(b.dataset.o)) sel.delete(b.dataset.o);
        else { if (!g.multi) g.options.forEach(o => sel.delete(o.id)); sel.add(b.dataset.o); }
      }
      paint();
    };
    $('isMinus').onclick = () => { if (qty > 1) { qty--; paint(); } };
    $('isPlus').onclick = () => { if (qty < 99) { qty++; paint(); } };
    $('isAdd').onclick = () => finish({ variant, mods: mods(), addons: picked(), qty });
    $('isClose').onclick = () => finish(null);
    dlg.onclose = () => finish(null);
    // Ketukan kedua yang laju pada menu yang sama jatuh atas kad/butang dalam sheet yang baru terbuka (nampak macam "auto pick").
    // Abaikan semua ketukan dalam 500ms pertama; butang Close dikecualikan supaya sheet masih boleh ditutup.
    let openedAt = 0;
    if (dlg._guard) dlg.removeEventListener('click', dlg._guard, true);
    dlg._guard = e => { if (Date.now() - openedAt < 500 && !e.target.closest('#isClose')) { e.stopImmediatePropagation(); e.preventDefault(); } };
    dlg.addEventListener('click', dlg._guard, true);
    paint();
    openedAt = Date.now();
    dlg.showModal();
    $('isBody').scrollTop = 0;
  });
}

// ================= Pengurus kumpulan (owner/admin) =================
let draft = null;   // { id, name, multi, required, options: [{ id, name, price, available }], menus: Set, origOpts: [], origMenus: Set }

function listGroups() {
  const st = ctx.st;
  $('mmList').hidden = false; $('mmEdit').hidden = true;
  $('mmList').innerHTML = (st.modGroups.length ? st.modGroups.map(g => `<button type="button" class="mm-row" data-g="${esc(g.id)}">
      <b>${esc(g.name)}</b><small>${g.multi ? t('Pick any') : t('Pick one')}${g.required ? ' · ' + t('Required') : ''} · ${esc(g.options.map(o => o.name).join(', ') || '-')}</small></button>`).join('')
    : `<p class="muted">${t('No modifier groups yet. Example: "Ice" with Less ice / No ice, or "Extra" with Egg +RM1.50.')}</p>`)
    + `<button type="button" class="btn ghost" id="mmNew">${t('+ New group')}</button>`;
}

function openEdit(g) {
  const links = ctx.st.menus.filter(m => g && (ctx.st.modLinks.get(m.id) || []).includes(g.id)).map(m => m.id);
  draft = g
    ? { id: g.id, name: g.name, multi: g.multi, required: g.required, options: g.options.map(o => ({ ...o })), menus: new Set(links), origOpts: g.options.map(o => o.id), origMenus: new Set(links) }
    : { id: null, name: '', multi: false, required: false, options: [{ id: null, name: '', price: 0, available: true }], menus: new Set(), origOpts: [], origMenus: new Set() };
  paintEdit();
}
function paintEdit() {
  const st = ctx.st, d = draft;
  $('mmList').hidden = true; $('mmEdit').hidden = false;
  $('mmEdit').innerHTML = `
    <label class="field"><span>${t('Group name')}</span><input data-f="name" maxlength="40" value="${esc(d.name)}" placeholder="${esc(t('e.g. Ice, Size, Extra'))}"></label>
    <div class="seg" role="group"><button type="button" class="seg-opt ${d.multi ? '' : 'on'}" data-multi="0">${t('Pick one')}</button><button type="button" class="seg-opt ${d.multi ? 'on' : ''}" data-multi="1">${t('Pick any')}</button></div>
    <label class="check"><input type="checkbox" data-f="required" ${d.required ? 'checked' : ''}> <span>${t('Required (must choose before adding)')}</span></label>
    <div class="field"><span>${t('Options')}</span>
      ${d.options.map((o, i) => `<div class="mm-opt" data-i="${i}">
        <input data-f="oname" maxlength="40" value="${esc(o.name)}" placeholder="${esc(t('Option name'))}">
        <input data-f="oprice" type="number" inputmode="decimal" min="0" step="0.01" value="${o.price ? Number(o.price).toFixed(2) : ''}" placeholder="+RM">
        <label class="check"><input type="checkbox" data-f="oavail" ${o.available ? 'checked' : ''}> <span>${t('On')}</span></label>
        <button type="button" class="btn link danger" data-rmopt="${i}" aria-label="${esc(t('Remove option'))}">${icon('x')}</button></div>`).join('')}
      <button type="button" class="btn ghost" id="mmAddOpt">${t('+ Option')}</button></div>
    <div class="field"><span>${t('Used by menus')}</span>
      <div class="mm-menus">${st.menus.map(m => `<label class="check"><input type="checkbox" data-menu="${esc(m.id)}" ${d.menus.has(m.id) ? 'checked' : ''}> <span>${esc(m.name)}</span></label>`).join('') || `<p class="muted small">${t('No menu yet.')}</p>`}</div></div>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" id="mmBack">${t('Back')}</button>
      <button type="button" class="btn primary" id="mmSave">${t('Save')}</button>
    </div>
    ${d.id ? `<button type="button" class="btn link danger" id="mmDelete">${t('Delete group')}</button>` : ''}`;
}

async function saveGroup() {
  const d = draft, st = ctx.st;
  d.name = d.name.trim();
  const opts = d.options.map(o => ({ ...o, name: o.name.trim() })).filter(o => o.name || o.id);
  if (!d.name) { toast(t('Enter the group name.'), 'error'); return; }
  if (!opts.length || opts.some(o => !o.name)) { toast(t('Add at least one option and name every option.'), 'error'); return; }
  if (new Set(opts.map(o => o.name.toLowerCase())).size !== opts.length) { toast(t('Two options have the same name.'), 'error'); return; }
  $('mmSave').disabled = true;
  try {
    let gid = d.id;
    const row = { name: d.name, multi: d.multi, required: d.required };
    if (gid) {
      const { data, error } = await sb.from('menu_modifier_groups').update(row).eq('id', gid).select('id');
      if (error) throw error;
      if (!data?.length) throw { code: '42501' };
    } else {
      const { data, error } = await sb.from('menu_modifier_groups')
        .insert({ ...row, outlet_id: st.outletId, sort_order: Math.max(0, ...st.modGroups.map(g => g.sort_order || 0)) + 1 }).select('id').single();
      if (error) throw error;
      gid = data.id;
    }
    const keep = new Set(opts.filter(o => o.id).map(o => o.id));
    const gone = d.origOpts.filter(id => !keep.has(id));
    if (gone.length) { const { error } = await sb.from('menu_modifier_options').delete().in('id', gone); if (error) throw error; }
    for (const [i, o] of opts.entries()) {
      const r = { name: o.name, price: Math.round(Number(o.price || 0) * 100) / 100, available: o.available, sort_order: i + 1 };
      const { error } = o.id ? await sb.from('menu_modifier_options').update(r).eq('id', o.id)
                            : await sb.from('menu_modifier_options').insert({ ...r, group_id: gid });
      if (error) throw error;
    }
    const add = [...d.menus].filter(id => !d.origMenus.has(id)), del = [...d.origMenus].filter(id => !d.menus.has(id));
    if (del.length) { const { error } = await sb.from('menu_modifier_links').delete().eq('group_id', gid).in('menu_item_id', del); if (error) throw error; }
    if (add.length) { const { error } = await sb.from('menu_modifier_links').insert(add.map(id => ({ menu_item_id: id, group_id: gid }))); if (error) throw error; }
    toast(t('Group saved.'));
    await ctx.reload(); ctx.render(); listGroups();
  } catch (e) { toast(t('Save failed: ') + errText(e), 'error'); await ctx.reload(); }
  const b = $('mmSave'); if (b) b.disabled = false;
}

async function deleteGroup() {
  if (!draft?.id || !confirm(t('Delete the group "{x}"? Past orders keep their choices.', { x: draft.name }))) return;
  const { error, data } = await sb.from('menu_modifier_groups').delete().eq('id', draft.id).select('id');
  if (error || !data?.length) { toast(t('Could not delete: ') + errText(error || { code: '42501' }), 'error'); return; }
  toast(t('Group deleted.'));
  await ctx.reload(); ctx.render(); listGroups();
}

// Buka pengurus (juga dari dialog Edit menu). startNew = terus ke borang kumpulan baru.
// onClose dipanggil sekali bila dialog ditutup.
export function openModifierManager({ startNew = false, editId = null, onClose } = {}) {
  const g = editId && ctx.st.modGroups.find(x => x.id === editId);
  if (g) openEdit(g); else if (startNew) openEdit(null); else listGroups();
  const dlg = $('modMgrDialog');
  if (onClose) dlg.addEventListener('close', () => onClose(), { once: true });
  dlg.showModal();
}

// ================= Pasang =================
export function setupModifiers(c, canEdit) {
  ctx = c;
  inject('modifiers', `
  <dialog id="itemSheet" class="sheet"><div class="sheet-wrap">
    <header class="sheet-head"><button type="button" class="btn ghost" id="isClose" aria-label="${esc(t('Back'))}">←</button><h2 id="isTitle"></h2></header>
    <div id="isBody" class="sheet-body"></div>
    <footer class="sheet-foot">
      <div class="qty-big"><button type="button" id="isMinus" aria-label="${esc(t('Less'))}">−</button><b id="isQty">1</b><button type="button" id="isPlus" aria-label="${esc(t('More'))}">+</button></div>
      <button type="button" class="btn primary big" id="isAdd"></button>
    </footer>
  </div></dialog>
  <dialog id="modMgrDialog"><div class="stack">
    <h2>${t('Modifiers')}</h2>
    <div id="mmList" class="stack"></div>
    <div id="mmEdit" class="stack" hidden></div>
    <button type="button" class="btn link" id="mmClose">${t('Close')}</button>
  </div></dialog>`);
  $('mmClose').onclick = () => $('modMgrDialog').close();
  if (!canEdit) return;
  document.getElementById('modMgrBtn')?.remove();   // bina semula: elak butang berganda
  $('editDone').insertAdjacentHTML('beforebegin', `<button type="button" class="btn ghost" id="modMgrBtn">${t('Modifiers')}</button>`);
  $('modMgrBtn').onclick = () => openModifierManager();
  $('mmList').addEventListener('click', e => {
    if (e.target.closest('#mmNew')) { openEdit(null); return; }
    const r = e.target.closest('[data-g]');
    if (r) openEdit(ctx.st.modGroups.find(g => g.id === r.dataset.g));
  });
  const ed = $('mmEdit');
  ed.addEventListener('input', e => {
    const f = e.target.dataset.f, row = e.target.closest('[data-i]');
    if (!f) return;
    if (f === 'name') draft.name = e.target.value;
    else if (f === 'required') draft.required = e.target.checked;
    else if (row) {
      const o = draft.options[Number(row.dataset.i)];
      if (f === 'oname') o.name = e.target.value;
      else if (f === 'oprice') o.price = e.target.value;
      else if (f === 'oavail') o.available = e.target.checked;
    }
  });
  ed.addEventListener('change', e => {
    const m = e.target.dataset.menu;
    if (m) { if (e.target.checked) draft.menus.add(m); else draft.menus.delete(m); }
  });
  ed.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.multi != null) { draft.multi = b.dataset.multi === '1'; paintEdit(); }
    else if (b.id === 'mmAddOpt') { draft.options.push({ id: null, name: '', price: 0, available: true }); paintEdit(); }
    else if (b.dataset.rmopt != null) { draft.options.splice(Number(b.dataset.rmopt), 1); paintEdit(); }
    else if (b.id === 'mmBack') listGroups();
    else if (b.id === 'mmSave') saveGroup();
    else if (b.id === 'mmDelete') deleteGroup();
  });
}
