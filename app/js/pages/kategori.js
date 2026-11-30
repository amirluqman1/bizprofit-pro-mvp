// Kategori Rekod (Fasa 31): tambah, tukar nama/jenis, sembunyi, padam. Owner dan admin sahaja (router).
// Database kuatkuasa: semua tulis melalui fungsi category_* (hanya owner/admin), kategori sistem dikunci, setiap ubah direkod.
import { $, esc, icon, toast } from '../ui.js';
import { sb } from '../session.js';
import { t } from '../i18n.js';

// Jenis = gabungan penanda (jualan / kira dalam untung). Nilai mesti sama dengan category_add() di database.
const KINDS = {
  In: [
    ['sales', 'Sales', 'Counts as sales and in profit'],
    ['income', 'Other income', 'Counts in profit, not as sales'],
    ['non_profit_in', 'Not profit (owner money, loan)', 'Money in that is not income']],
  Out: [
    ['expense', 'Expense', 'Counts against profit'],
    ['non_profit_out', 'Not an expense (owner draw, loan repaid, tax, assets)', 'Money out that is not a running cost']]
};
// Sama dengan category_locked() di database: kod POS dan gaji menulis nama ini terus.
const LOCKED_KEYS = ['INPOS', 'OUTREFUNDPOS', 'OUT06'];
const LOCKED_NAMES = ['Jualan POS', 'Refund POS', 'Staff Wages'];
const isLocked = c => LOCKED_KEYS.includes(c.key) || LOCKED_NAMES.includes(c.name);
const kindOf = c => c.type === 'In' ? (c.is_sales ? 'sales' : c.counts_in_profit ? 'income' : 'non_profit_in')
  : (c.counts_in_profit ? 'expense' : 'non_profit_out');
const kindLabel = k => t(Object.values(KINDS).flat().find(x => x[0] === k)?.[1] || k);

let cats = [];
let dlg = null;   // { mode: 'add' | 'edit', type, cat }
const errText = e => (e?.code === 'PGRST202' || /Could not find the function/i.test(e?.message || ''))
  ? t('Categories need the latest database update (Fasa 31).') : (e?.message || t('Unknown error.'));

export default {
  async render(view) {
    view.innerHTML = `
      <section class="card stack">
        <h2 class="section-title">${t('Categories')}</h2>
        <p class="note">${t('These are the categories you pick in Key In and Records. Renaming a category also renames it on all existing records. A category that is already used cannot be deleted, but you can hide it.')}</p>
      </section>
      <div id="catBox"><div class="skel"></div></div>
      ${dialogHTML()}`;
    bindDialog();
    $('catBox').addEventListener('click', onClick);
    await load();
  }
};

async function load() {
  let { data, error } = await sb.from('categories').select('key,name,type,counts_in_profit,is_sales,active').order('key');
  if (error) {   // sebelum Fasa 31: lajur active belum wujud
    ({ data, error } = await sb.from('categories').select('key,name,type,counts_in_profit,is_sales').order('key'));
  }
  if (error) { $('catBox').innerHTML = `<div class="empty">${t('Could not load the category list.')}</div>`; return; }
  cats = data || [];
  paint();
}

function paint() {
  const section = (type, title) => `
    <div class="section-row"><h2 class="section-title">${title}</h2><button class="btn white" type="button" data-add="${type}">${t('+ Add category')}</button></div>
    <div class="list cat-list">${cats.filter(c => c.type === type).map(rowHTML).join('') || `<div class="empty">${t('No categories yet.')}</div>`}</div>`;
  $('catBox').innerHTML = section('In', t('Money in')) + section('Out', t('Money out'));
}

function rowHTML(c) {
  const locked = isLocked(c), hidden = c.active === false;
  const sub = [kindLabel(kindOf(c)), hidden ? t('Hidden') : '', locked ? t('System (locked)') : ''].filter(Boolean).join(' · ');
  return `<div class="cat-row${hidden ? ' off' : ''}" data-key="${esc(c.key)}">
    <div class="cat-main"><b>${esc(c.name)}</b><small>${locked ? icon('lock') : ''}${esc(sub)}</small></div>
    ${locked ? '' : `<div class="cat-actions">
      <button type="button" class="btn ghost" data-edit="${esc(c.key)}">${t('Edit')}</button>
      <button type="button" class="btn ghost" data-toggle="${esc(c.key)}">${hidden ? t('Show') : t('Hide')}</button>
      <button type="button" class="btn danger" data-del="${esc(c.key)}">${t('Delete')}</button></div>`}
  </div>`;
}

async function onClick(e) {
  const add = e.target.closest('[data-add]'), ed = e.target.closest('[data-edit]'), tg = e.target.closest('[data-toggle]'), dl = e.target.closest('[data-del]');
  if (add) return openDialog({ mode: 'add', type: add.dataset.add });
  const c = cats.find(x => x.key === (ed || tg || dl)?.dataset[ed ? 'edit' : tg ? 'toggle' : 'del']);
  if (!c) return;
  if (ed) return openDialog({ mode: 'edit', type: c.type, cat: c });
  if (tg) return call('category_set_active', { p_key: c.key, p_active: c.active === false }, c.active === false ? t('Category shown again.') : t('Category hidden. Old records keep it.'));
  if (dl) {
    if (!confirm(t('Delete "{x}"? This cannot be undone.', { x: c.name }))) return;
    await call('category_delete', { p_key: c.key }, t('Category deleted.'));
  }
}

// Selepas berjaya: kosongkan cache senarai kategori halaman lain (Rekod, Laporan) dan muat semula.
async function call(fn, args, okMsg) {
  const { error } = await sb.rpc(fn, args);
  if (error) { toast(errText(error), 'error'); return false; }
  window.dispatchEvent(new Event('bp:categories'));
  toast(okMsg);
  await load();
  return true;
}

// ---------- Dialog tambah / ubah ----------
function dialogHTML() {
  return `<dialog id="catDialog"><form id="catForm" class="stack" novalidate>
    <h2 id="cdTitle"></h2>
    <label class="field">${t('Name')}<input id="cdName" maxlength="40" autocomplete="off"></label>
    <label class="field">${t('Type')}<select id="cdKind"></select></label>
    <p id="cdHint" class="note"></p>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" id="cdCancel">${t('Cancel')}</button>
      <button class="btn primary" id="cdSave">${t('Save')}</button>
    </div>
  </form></dialog>`;
}

function bindDialog() {
  $('cdCancel').onclick = () => $('catDialog').close();
  $('cdKind').onchange = updateHint;
  $('catForm').onsubmit = save;
}

function updateHint() {
  const k = $('cdKind').value, base = Object.values(KINDS).flat().find(x => x[0] === k)?.[2];
  const changed = dlg.mode === 'edit' && k !== kindOf(dlg.cat);
  $('cdHint').textContent = (base ? t(base) + '. ' : '')
    + (changed ? t('Changing the type changes how existing records in this category are counted in reports.')
      : dlg.mode === 'edit' ? t('Renaming also renames it on all existing records.') : '');
}

function openDialog(d) {
  dlg = d;
  $('cdTitle').textContent = d.mode === 'add' ? (d.type === 'In' ? t('Add money-in category') : t('Add money-out category')) : t('Edit category');
  $('cdName').value = d.cat?.name || '';
  $('cdKind').innerHTML = KINDS[d.type].map(([v, label]) => `<option value="${v}">${esc(t(label))}</option>`).join('');
  $('cdKind').value = d.cat ? kindOf(d.cat) : KINDS[d.type][0][0];
  updateHint();
  $('catDialog').showModal();
  $('cdName').focus();
}

async function save(e) {
  e.preventDefault();
  const name = $('cdName').value.trim(), kind = $('cdKind').value;
  if (!name) { toast(t('Enter a name.'), 'error'); return; }
  const edit = dlg.mode === 'edit', kindChanged = edit && kind !== kindOf(dlg.cat);
  if (kindChanged && !confirm(t('Change the type? Existing records in this category will be counted differently in reports.'))) return;
  $('cdSave').disabled = true;
  const ok = edit
    ? await call('category_update', { p_key: dlg.cat.key, p_name: name, p_kind: kindChanged ? kind : null }, t('Category saved.'))
    : await call('category_add', { p_name: name, p_kind: kind }, t('Category added.'));
  $('cdSave').disabled = false;
  if (ok) $('catDialog').close();
}
