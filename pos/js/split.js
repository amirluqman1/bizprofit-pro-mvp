// Pecah bil ikut item (Fasa 43, pos_split_order). Kasir pilih item + kuantiti dari bil terbuka untuk dipindah ke bil BARU
// (cth. setiap orang di meja bayar item sendiri). DATABASE memindah item dengan nama & harga asal; tablet hanya papar anggaran.
// Add-on ikut item induknya (tak dipilih sendiri). Bil asal mesti tinggal sekurang-kurangnya satu item.
import { $, esc, toast } from '../../app/js/ui.js';
import { sb } from '../../app/js/session.js';
import { rm } from '../../app/js/format.js';
import { t } from '../../app/js/i18n.js';
import { unitSen } from './calc.js';
import { inject } from './inject.js';

let cur = null;   // { cart, newId, items: [{ id, name, mods, addons, unitSen, qty, pick }], onDone }

// Fasa 43 dijalankan? (jadual pos_order_splits wujud). Kalau belum, butang Split bill disembunyi.
export async function splitReady() {
  const { error } = await sb.from('pos_order_splits').select('id').limit(1);
  return !error;
}

// cart = troli yang SUDAH disimpan ke pelayan (semua baris saved). onDone(newOrderId) dipanggil selepas berjaya.
export function openSplit(cart, { onDone }) {
  const lines = cart.lines.filter(l => !l.removed);
  cur = {
    cart, onDone,
    newId: crypto.randomUUID(),   // tetap untuk dialog ini: tekan semula selepas internet putus tak cipta bil kedua (DB pulangkan hasil sama)
    items: lines.filter(l => !l.parentId).map(l => {
      const kids = lines.filter(k => k.parentId === l.id);
      // Harga seunit termasuk add-on (kuantiti add-on = kuantiti induk).
      return { id: l.id, name: l.name, mods: l.mods || [], addons: kids.map(k => k.name), qty: l.qty, pick: 0,
        unitSen: unitSen(l) + kids.reduce((a, k) => a + unitSen(k) * k.qty, 0) / l.qty };
    })
  };
  $('spTitle').textContent = t('Split bill {x}', { x: cart.orderNo ? '#' + cart.orderNo : '' }).trim();
  $('spLabel').value = '';
  $('spConfirm').disabled = false;
  paint();
  $('splitDialog').showModal();
}

const pickedSen = () => Math.round(cur.items.reduce((a, i) => a + i.unitSen * i.pick, 0));
const totalSen = () => Math.round(cur.items.reduce((a, i) => a + i.unitSen * i.qty, 0));
const pickedAll = () => cur.items.every(i => i.pick === i.qty);

function paint() {
  $('spItems').innerHTML = cur.items.map((i, k) => `<div class="rf-row" data-k="${k}">
      <div class="rf-name"><b>${esc(i.name)}</b>${i.mods.length ? `<small class="ln-mods">${esc(i.mods.map(m => m.name).join(', '))}</small>` : ''}
        ${i.addons.length ? `<small class="ln-mods">+ ${esc(i.addons.join(', '))}</small>` : ''}
        <small>${rm(i.unitSen / 100)} · ${t('{n} in bill', { n: i.qty })}</small></div>
      <div class="ln-ctl"><button type="button" data-act="minus" aria-label="${esc(t('Less'))}">−</button><span class="qty">${i.pick}</span><button type="button" data-act="plus" aria-label="${esc(t('More'))}">+</button></div>
    </div>`).join('');
  const picked = pickedSen(), all = pickedAll();
  $('spNew').textContent = rm(picked / 100);
  $('spLeft').textContent = rm((totalSen() - picked) / 100);
  $('spWarn').hidden = !all;
  $('spConfirm').disabled = !picked || all;
}

async function confirmSplit() {
  const picks = cur.items.filter(i => i.pick > 0);
  if (!picks.length || pickedAll()) return;
  $('spConfirm').disabled = true;
  const label = $('spConfirm').textContent;
  $('spConfirm').textContent = t('Saving…');
  const { data, error } = await sb.rpc('pos_split_order', {
    p_order: cur.cart.id, p_new_order: cur.newId,
    p_items: picks.map(i => ({ id: i.id, qty: i.pick })), p_label: $('spLabel').value.trim() || null
  });
  $('spConfirm').textContent = label;
  if (error) { toast(t('Could not split the bill: ') + (error.message || ''), 'error'); paint(); return; }
  $('splitDialog').close();
  toast(t('New bill{x} is open. After it is paid, you can pay the rest straight away.', { x: data?.order_no ? ' #' + data.order_no : '' }));
  await cur.onDone?.(cur.newId);
}

export function setupSplit() {
  inject('split', `
  <dialog id="splitDialog"><div class="stack">
    <h2 id="spTitle"></h2>
    <p class="muted small">${t('Choose the items for the new bill. The rest stays in this bill.')}</p>
    <div id="spItems" class="stack"></div>
    <label class="field"><span>${t('New bill name (optional)')}</span><input id="spLabel" maxlength="40" autocomplete="off" placeholder="${esc(t('e.g. Ali'))}"></label>
    <div class="mp-foot"><span>${t('New bill')}</span><b id="spNew"></b></div>
    <div class="mp-foot muted"><span>${t('Left in this bill')}</span><b id="spLeft"></b></div>
    <p class="bad small" id="spWarn" hidden>${t('Leave at least one item in this bill.')}</p>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" id="spCancel">${t('Cancel')}</button>
      <button type="button" class="btn primary" id="spConfirm" disabled>${t('Move to new bill')}</button>
    </div>
  </div></dialog>`);
  $('spCancel').onclick = () => $('splitDialog').close();
  $('spConfirm').onclick = confirmSplit;
  $('spItems').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = cur.items[Number(b.closest('[data-k]').dataset.k)];
    if (b.dataset.act === 'plus' && i.pick < i.qty) i.pick++;
    if (b.dataset.act === 'minus' && i.pick > 0) i.pick--;
    paint();
  });
}
