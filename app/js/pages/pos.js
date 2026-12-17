// POS (back office): tetapan POS seoutlet + menu yang dijual di POS.
// Owner/admin sahaja (router). Database kunci: tetapan & ubah menu = can_admin_outlet; menu perlu Pro (Fasa 12).
import { $, esc, icon, toast } from '../ui.js';
import { sb, session, ALL_OUTLETS, outletName } from '../session.js';
import { rm } from '../format.js';
import { isPro, lockCard } from '../plan.js';
import { t } from '../i18n.js';

let outletId = null;   // outlet yang sedang diurus di halaman ini
let menus = [];

const pickOutlet = () => {
  if (session.outletId !== ALL_OUTLETS) return session.outletId;
  return outletId && session.outlets.some(o => o.id === outletId) ? outletId : session.outlets[0]?.id;
};

export default {
  async render(view) {
    outletId = pickOutlet();
    const many = session.outletId === ALL_OUTLETS && session.outlets.length > 1;
    view.innerHTML = `
      <section class="card stack">
        <div class="section-row"><h2 class="section-title">${t('Point of sale')}</h2>
          <a class="btn primary" href="../pos/?outlet=${encodeURIComponent(outletId || '')}" target="_blank" rel="noopener">${icon('cart')}${t('Open POS')}</a></div>
        <p class="note">${t('Open POS on the counter tablet in Chrome. Staff log in with their own account. Sales are added to Records as "Jualan POS" when the shift is closed.')}</p>
        ${many ? `<label class="field">${t('Outlet')}<select id="posOutlet">${session.outlets.map(o => `<option value="${esc(o.id)}" ${o.id === outletId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>` : ''}
      </section>
      <section class="card stack" id="posSet"><div class="skel"></div></section>
      <section class="card stack" id="posPin" hidden></section>
      <div class="section-row"><h2 class="section-title">${t('POS menu')}</h2>${isPro() ? `<button class="btn white" id="pmAdd" type="button">${t('+ Add menu')}</button>` : ''}</div>
      <div id="pmList" class="list"><div class="skel"></div></div>
      ${dialogHTML()}`;
    if ($('posOutlet')) $('posOutlet').onchange = e => { outletId = e.target.value; this.render(view); };
    bindDialog(() => loadMenus());
    if ($('pmAdd')) $('pmAdd').onclick = () => openMenu(null);
    await Promise.all([loadSettings(), loadMenus(), loadPin()]);
  }
};

// ---------- PIN POS (Fasa 44): setiap orang ada PIN sendiri. Owner: suis + minit. Owner/admin: PIN sendiri. PIN tak pernah dibaca balik. ----------
async function loadPin() {
  const box = $('posPin');
  if (!box) return;
  const { data: c, error } = await sb.rpc('get_pos_pin_config');
  if (error || !c) return;   // sebelum Fasa 44 dijalankan: kad tak dipapar
  const owner = session.role === 'owner';
  const chk = (id, on, label, hint) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> <span>${label}<br><small>${hint}</small></span></label>`;
  box.hidden = false;
  box.innerHTML = `
    <h2 class="section-title">${t('POS PIN')}</h2>
    <p class="note">${t('Everyone has their own 4-digit PIN. Staff create theirs on the POS tablet the first time. The Manager PIN is the PIN of a manager, admin or the owner, so staff cannot approve for themselves, and every approval is recorded.')}</p>
    ${owner ? `<div class="stack">
      ${chk('pnLock', c.lock_enabled, t('Screen lock'), t('Locks the POS after the tablet is idle. Each person unlocks with their own PIN.'))}
      <label class="field">${t('Lock after')}<select id="pnMin">${[1, 2, 5, 10, 15, 30].map(m => `<option value="${m}" ${m === c.lock_minutes ? 'selected' : ''}>${t('{n} min', { n: m })}</option>`).join('')}</select></label>
      ${chk('pnMgr', c.manager_enabled, t('Manager PIN'), t('Cashiers need a manager\'s PIN to give a discount or remove an item that was already sent. Managers, admins and the owner are not asked.'))}
      <button class="btn primary" id="pnSave" type="button">${t('Save PIN settings')}</button>
    </div>` : `<p class="note"><b>${c.lock_enabled ? t('Screen lock is on.') : t('Screen lock is off.')} ${c.manager_enabled ? t('Manager PIN is on.') : t('Manager PIN is off.')}</b> ${t('Only the owner can change this.')}</p>`}
    <h3 class="pm-cat">${t('My PIN')}</h3>
    <p class="note"><b>${c.has_my_pin ? '✓ ' + t('You have a PIN') : t('You have no PIN yet')}</b> ${t('It is used to approve at the POS as a manager and to unlock your screen.')}</p>
    ${c.has_my_pin ? `<label class="field">${t('Current PIN')}<input id="pnCur" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="••••"></label>` : ''}
    <div class="two">
      <label class="field">${c.has_my_pin ? t('New PIN') : t('PIN (4 digits)')}<input id="pnNew" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="••••"></label>
      <label class="field">${t('Repeat PIN')}<input id="pnRep" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="••••"></label>
    </div>
    <button class="btn white" id="pnMine" type="button">${t('Save my PIN')}</button>
    <p class="note">${t('Forgot a PIN? Tap Reset PIN next to the person in Menu → User accounts, then they create a new one.')}</p>`;
  for (const id of ['pnCur', 'pnNew', 'pnRep']) $(id)?.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  if (owner) $('pnSave').onclick = async () => {
    $('pnSave').disabled = true;
    const { error: e } = await sb.rpc('set_pos_pin_config', { p_lock: $('pnLock').checked, p_manager: $('pnMgr').checked, p_minutes: Number($('pnMin').value) });
    $('pnSave').disabled = false;
    if (e) { toast(t('Save failed: ') + e.message, 'error'); return; }
    toast(t('PIN settings saved.'));
  };
  $('pnMine').onclick = async () => {
    const pin = $('pnNew').value, rep = $('pnRep').value;
    if (!/^\d{4}$/.test(pin)) { toast(t('PIN must be exactly 4 digits.'), 'error'); return; }
    if (pin !== rep) { toast(t('The two PINs do not match.'), 'error'); return; }
    $('pnMine').disabled = true;
    const { error: e } = await sb.rpc('set_my_pin', { p_pin: pin, p_current: c.has_my_pin ? $('pnCur').value : null });
    $('pnMine').disabled = false;
    if (e) { toast(/PIN semasa salah/.test(e.message) ? t('Current PIN is wrong.') : /Terlalu banyak/.test(e.message) ? t('Too many wrong tries. Wait a few minutes.') : t('Save failed: ') + e.message, 'error'); return; }
    toast(t('Your PIN is saved.'));
    loadPin();
  };
}

// ---------- Tetapan ----------
// Butang diskaun tetap (Fasa 35): senarai {name, type: 'rm' | 'peratus', value}, maks 10. value disimpan sebagai teks semasa disunting.
const MAX_PRESETS = 10;
let presets = [];
const presetRows = () => presets.map((p, i) => `<div class="dp-row">
    <div class="field"><input class="dp-name" data-i="${i}" maxlength="40" value="${esc(p.name)}" placeholder="${t('e.g. Student')}" aria-label="${t('Name')}"></div>
    <div class="field"><select class="dp-type" data-i="${i}" aria-label="${t('Type')}"><option value="rm" ${p.type === 'rm' ? 'selected' : ''}>RM</option><option value="peratus" ${p.type === 'peratus' ? 'selected' : ''}>%</option></select></div>
    <div class="field"><input class="dp-val" data-i="${i}" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(String(p.value))}" placeholder="2" aria-label="${t('Amount')}"></div>
    <button type="button" class="icon-btn dp-del" data-i="${i}" aria-label="${t('Remove')}">${icon('x')}</button>
  </div>`).join('');
function paintPresets() {
  $('psPresets').innerHTML = presetRows();
  $('psPresetAdd').hidden = presets.length >= MAX_PRESETS;
}
// Semak senarai sebelum simpan: baris kosong dibuang, baris separuh siap ditolak. null = ada ralat (toast sudah dipapar).
function collectPresets() {
  const out = [];
  for (const p of presets) {
    const name = p.name.trim(), blank = String(p.value).trim() === '';
    if (!name && blank) continue;
    const value = Math.round(Number(p.value) * 100) / 100;
    if (!name || blank || !(value > 0) || (p.type === 'peratus' && value > 100)) { toast(t('Each discount button needs a name and an amount above 0 (percent: up to 100).'), 'error'); return null; }
    out.push({ name, type: p.type, value });
  }
  return out;
}

async function loadSettings() {
  const box = $('posSet');
  const [{ data, error }, probe] = await Promise.all([
    sb.from('pos_settings').select('*').eq('outlet_id', outletId).maybeSingle(),
    sb.from('pos_settings').select('discount_presets').limit(1)]);   // lajur Fasa 35 belum wujud = bahagian butang disembunyi
  if (error) { box.innerHTML = `<div class="empty">${t('Could not load POS settings. Has the POS database update (Fasa 19) been applied?')}</div>`; return; }
  const s = data || {};
  const hasPresets = !probe.error;
  presets = hasPresets && Array.isArray(s.discount_presets) ? s.discount_presets.map(p => ({ name: String(p.name ?? ''), type: p.type === 'peratus' ? 'peratus' : 'rm', value: p.value ?? '' })) : [];
  const chk = (id, on, label, hint) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> <span>${label}<br><small>${hint}</small></span></label>`;
  box.innerHTML = `
    <h2 class="section-title">${t('POS settings')} · ${esc(outletName(outletId))}</h2>
    ${chk('psNo', s.order_numbers, t('Order numbers'), t('#1, #2… restarting every day, printed large on the receipt.'))}
    ${chk('psTable', s.table_numbers, t('Table numbers'), t('Ask for a table number for dine-in orders.'))}
    ${chk('psKitchen', s.kitchen_slip, t('Kitchen slip'), t('Print a second slip (items and notes, no prices) for the kitchen.'))}
    <label class="field">${t('Receipt header')} <small>${t('optional, e.g. address or phone')}</small><textarea id="psHead" rows="2" maxlength="300">${esc(s.receipt_header || '')}</textarea></label>
    <label class="field">${t('Receipt footer')} <small>${t('optional')}</small><textarea id="psFoot" rows="2" maxlength="300" placeholder="${t('e.g. Thank you, come again!')}">${esc(s.receipt_footer || '')}</textarea></label>
    ${hasPresets ? `<div class="stack">
      <h3 class="pm-cat">${t('Discount buttons')}</h3>
      <p class="note">${t('Shown on the payment screen. One tap fills in the discount and its reason, so cashiers do not need to type. Example: Student, RM 2.')}</p>
      <div id="psPresets" class="stack"></div>
      <button type="button" class="btn white" id="psPresetAdd">${t('+ Add discount button')}</button>
    </div>` : ''}
    <button class="btn primary" id="psSave" type="button">${t('Save settings')}</button>`;
  if (hasPresets) {
    paintPresets();
    $('psPresetAdd').onclick = () => { if (presets.length < MAX_PRESETS) { presets.push({ name: '', type: 'rm', value: '' }); paintPresets(); $('psPresets').querySelector('.dp-row:last-child .dp-name').focus(); } };
    const box2 = $('psPresets');
    box2.addEventListener('input', e => { const i = Number(e.target.dataset.i); if (!presets[i]) return; if (e.target.classList.contains('dp-name')) presets[i].name = e.target.value; if (e.target.classList.contains('dp-val')) presets[i].value = e.target.value; });
    box2.addEventListener('change', e => { const i = Number(e.target.dataset.i); if (presets[i] && e.target.classList.contains('dp-type')) presets[i].type = e.target.value; });
    box2.addEventListener('click', e => { const b = e.target.closest('.dp-del'); if (b) { presets.splice(Number(b.dataset.i), 1); paintPresets(); } });
  }
  $('psSave').onclick = async () => {
    const row = {
      outlet_id: outletId, order_numbers: $('psNo').checked, table_numbers: $('psTable').checked, kitchen_slip: $('psKitchen').checked,
      receipt_header: $('psHead').value.trim() || null, receipt_footer: $('psFoot').value.trim() || null, updated_at: new Date().toISOString()
    };
    if (hasPresets) { const list = collectPresets(); if (!list) return; row.discount_presets = list; }
    $('psSave').disabled = true;
    const { error: e } = await sb.from('pos_settings').upsert(row, { onConflict: 'outlet_id' });
    $('psSave').disabled = false;
    if (e) { toast(t('Save failed: ') + e.message, 'error'); return; }
    if (hasPresets) { presets = row.discount_presets.map(p => ({ ...p })); paintPresets(); }   // papar versi yang dibersihkan (baris kosong dibuang)
    toast(t('POS settings saved.'));
  };
}

// ---------- Menu ----------
async function loadMenus() {
  const box = $('pmList');
  if (!isPro()) { box.innerHTML = lockCard('POS menu', 'Set up the menu sold at the POS counter, with categories and sold-out status.'); return; }
  const { data, error } = await sb.from('menu_items').select('id,outlet_id,name,selling_price,category,available,sort_order')
    .eq('outlet_id', outletId).order('category', { nullsFirst: false }).order('sort_order').order('name');
  if (error) { box.innerHTML = `<div class="empty">${t('Could not load the menu.')}</div>`; return; }
  menus = data || [];
  if (!menus.length) { box.innerHTML = `<div class="empty">${t('No menu yet.')}<br>${t('Tap <b>+ Add menu</b> to add the first item.')}</div>`; return; }
  let lastCat = null;
  box.innerHTML = menus.map(m => {
    const cat = m.category || t('Other');
    const head = cat !== lastCat ? `<h3 class="pm-cat">${esc(cat)}</h3>` : '';
    lastCat = cat;
    const sold = Number(m.selling_price) > 0;
    return `${head}<div class="row-btn pm-row ${m.available ? '' : 'inactive'}">
      <button type="button" class="pm-main" data-edit="${esc(m.id)}"><span>${esc(m.name)}<small>${sold ? rm(m.selling_price) : t('Price RM 0: not shown at POS')}</small></span></button>
      <button type="button" class="pill ${m.available ? 'ok' : ''}" data-avail="${esc(m.id)}" aria-pressed="${m.available}">${m.available ? t('Available') : t('Sold out')}</button>
    </div>`;
  }).join('');
}

function dialogHTML() {
  return `<dialog id="pmDialog"><form id="pmForm" class="stack" novalidate>
    <h2 id="pmTitle">${t('Add menu')}</h2>
    <label class="field">${t('Name')}<input id="pmName" maxlength="80" autocomplete="off" placeholder="${t('e.g. Nasi Lemak Ayam')}"></label>
    <div class="two">
      <label class="field">${t('Price (RM)')}<input id="pmPrice" type="number" inputmode="decimal" min="0" step="0.01"></label>
      <label class="field">${t('Category')}<input id="pmCat" maxlength="40" list="pmCats" placeholder="${t('e.g. Drinks')}"></label>
    </div>
    <datalist id="pmCats"></datalist>
    <label class="field">${t('Order in list')} <small>${t('smaller number shows first')}</small><input id="pmSort" type="number" inputmode="numeric" step="1" value="0"></label>
    <label class="check"><input type="checkbox" id="pmAvail" checked> ${t('Available today')}</label>
    <p class="note">${t('Recipes and cost per plate are set in Food Cost.')}</p>
    <div class="dialog-actions"><button class="btn ghost" type="button" id="pmCancel">${t('Cancel')}</button><button class="btn primary" id="pmSave">${t('Save')}</button></div>
  </form></dialog>`;
}

let editing = null;
function openMenu(m) {
  editing = m;
  $('pmTitle').textContent = m ? t('Edit menu') : t('Add menu');
  $('pmName').value = m?.name || '';
  $('pmPrice').value = m ? Number(m.selling_price).toFixed(2) : '';
  $('pmCat').value = m?.category || '';
  $('pmSort').value = m?.sort_order ?? 0;
  $('pmAvail').checked = m ? m.available : true;
  $('pmCats').innerHTML = [...new Set(menus.map(x => x.category).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('');
  $('pmDialog').showModal();
  $('pmName').focus();
}

function bindDialog(refresh) {
  $('pmCancel').onclick = () => $('pmDialog').close();
  $('pmForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('pmName').value.trim(), price = Number($('pmPrice').value);
    if (!name) { toast(t('Enter the menu name.'), 'error'); return; }
    if ($('pmPrice').value.trim() === '' || !(price >= 0)) { toast(t('Enter a valid price.'), 'error'); return; }
    const row = { name, selling_price: Math.round(price * 100) / 100, category: $('pmCat').value.trim() || null,
      sort_order: Math.trunc(Number($('pmSort').value) || 0), available: $('pmAvail').checked };
    $('pmSave').disabled = true;
    const res = editing
      ? await sb.from('menu_items').update({ ...row, updated_at: new Date().toISOString() }).eq('id', editing.id).select('id')
      : await sb.from('menu_items').insert({ ...row, outlet_id: outletId }).select('id');
    $('pmSave').disabled = false;
    if (res.error || !res.data?.length) { toast(t('Save failed: ') + (res.error?.message || t('no access.')), 'error'); return; }
    $('pmDialog').close();
    toast(editing ? t('Menu updated.') : t('Menu added.'));
    refresh();
  });
  $('pmList').addEventListener('click', async e => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { openMenu(menus.find(m => m.id === ed.dataset.edit)); return; }
    const av = e.target.closest('[data-avail]');
    if (!av) return;
    const m = menus.find(x => x.id === av.dataset.avail);
    av.disabled = true;
    const { error } = await sb.rpc('pos_set_available', { p_menu: m.id, p_available: !m.available });
    av.disabled = false;
    if (error) { toast(t('Save failed: ') + error.message, 'error'); return; }
    toast(!m.available ? t('"{x}" is available.', { x: m.name }) : t('"{x}" marked sold out.', { x: m.name }));
    refresh();
  });
}
