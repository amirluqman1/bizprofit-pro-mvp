// Refund sebahagian order POS (Fasa 26): owner/admin pilih item + kuantiti, wajib sebab.
// Jumlah muktamad, semakan baki dan transaksi "Refund POS" dibuat oleh DATABASE (pos_refund_order).
// Tablet hanya papar anggaran dan hantar ID item + kuantiti. ID refund dijana sekali setiap dialog
// supaya tekan dua kali / line lemah tidak mencipta refund kedua.
import { inject } from './inject.js';
import { $, esc, toast } from '../../app/js/ui.js';
import { sb, session } from '../../app/js/session.js';
import { rm } from '../../app/js/format.js';
import { t } from '../../app/js/i18n.js';
import * as printer from './printer.js';

const sen = n => Math.round(Number(n || 0) * 100);
const isCash = name => /tunai|cash/i.test(name || '');
let cur = null;   // { order, items: [{ id, name, mods, unitSen, qty, done, pick }], refundId, onDone, print }

// Ringkasan refund untuk senarai order (owner/admin). null = Fasa 26 belum dijalankan / tiada akses.
export async function refundTotals(orderIds) {
  if (!orderIds.length) return new Map();
  const { data, error } = await sb.from('pos_refunds').select('order_id,amount').in('order_id', orderIds);
  if (error) return null;
  const m = new Map();
  (data || []).forEach(r => m.set(r.order_id, (m.get(r.order_id) || 0) + sen(r.amount)));
  return m;
}

export async function openRefund(order, { onDone, print }) {
  const [{ data: items, error }, { data: refs, error: e2 }] = await Promise.all([
    sb.from('pos_order_items').select('id,name,unit_price,mod_price,modifiers,qty').eq('order_id', order.id).is('removed_at', null).order('created_at'),
    sb.from('pos_refunds').select('id,amount').eq('order_id', order.id)
  ]);
  if (error || e2) { toast(t('Could not load the order items.'), 'error'); return; }
  const ids = (refs || []).map(r => r.id);
  const { data: done } = ids.length ? await sb.from('pos_refund_items').select('order_item_id,qty').in('refund_id', ids) : { data: [] };
  const doneQty = new Map();
  (done || []).forEach(d => doneQty.set(d.order_item_id, (doneQty.get(d.order_item_id) || 0) + d.qty));
  // Fasa 32: order berdiskaun = refund ikut kadar (jumlah dibayar / subtotal). priorSen = refund terdahulu.
  const discounted = Number(order.discount_amount) > 0 && Number(order.subtotal) > 0;
  cur = {
    order, onDone, print, refundId: crypto.randomUUID(), discounted,
    priorSen: (refs || []).reduce((a, r) => a + sen(r.amount), 0),
    ratioNum: sen(order.total), ratioDen: sen(order.subtotal),
    items: (items || []).map(i => ({ id: i.id, name: i.name, mods: i.modifiers || [], unitSen: sen(i.unit_price) + sen(i.mod_price), qty: i.qty, done: doneQty.get(i.id) || 0, pick: 0 }))
  };
  $('rfTitle').textContent = t('Refund {x}', { x: order.order_no ? '#' + order.order_no : '' }).trim();
  $('rfInfo').textContent = t('Paid {x} by {m}. Money goes back the same way.', { x: rm(order.total), m: order.payment_method || '' })
    + (isCash(order.payment_method) ? ' ' + t('Cash is taken from the drawer (shift must be open).') : '')
    + (discounted ? ' ' + t('This bill had a discount, so refunds are in proportion to what was paid.') : '');
  $('rfReason').value = '';
  paint();
  $('refundDialog').showModal();
}

const left = i => i.qty - i.done;
const rawSen = () => cur.items.reduce((a, i) => a + i.unitSen * i.pick, 0);       // harga penuh item dipilih
// Anggaran jumlah refund (DATABASE mengira muktamad). Berdiskaun: ikut kadar; kalau semua item dipulangkan = baki tepat.
const totalSen = () => {
  const raw = rawSen();
  if (!cur.discounted || !raw) return raw;
  if (cur.items.every(i => i.pick === left(i))) return sen(cur.order.total) - cur.priorSen;
  return Math.floor((2 * raw * cur.ratioNum + cur.ratioDen) / (2 * cur.ratioDen));
};

function paint() {
  $('rfItems').innerHTML = cur.items.map((i, k) => `<div class="rf-row ${left(i) ? '' : 'off'}" data-k="${k}">
      <div class="rf-name"><b>${esc(i.name)}</b>${i.mods.length ? `<small class="ln-mods">${esc(i.mods.map(m => m.name).join(', '))}</small>` : ''}
        <small>${rm(i.unitSen / 100)} · ${t('bought {n}', { n: i.qty })}${i.done ? ' · ' + t('refunded {n}', { n: i.done }) : ''}</small></div>
      ${left(i) ? `<div class="ln-ctl"><button type="button" data-act="minus" aria-label="${esc(t('Less'))}">−</button><span class="qty">${i.pick}</span><button type="button" data-act="plus" aria-label="${esc(t('More'))}">+</button></div>`
        : `<span class="muted small">${t('Fully refunded')}</span>`}
    </div>`).join('');
  const tot = totalSen();
  $('rfTotal').textContent = rm(tot / 100);
  $('rfConfirm').disabled = !tot;
  $('rfAll').hidden = !cur.items.some(i => left(i) > i.pick);
}

async function confirmRefund() {
  const reason = $('rfReason').value.trim();
  if (!reason) { toast(t('Write the reason for this refund.'), 'error'); $('rfReason').focus(); return; }
  const picks = cur.items.filter(i => i.pick > 0);
  const tot = totalSen();
  if (!picks.length) return;
  if (!confirm(t('Refund {x} by {m}?', { x: rm(tot / 100), m: cur.order.payment_method || '' }))) return;
  $('rfConfirm').disabled = true;
  const { data, error } = await sb.rpc('pos_refund_order', {
    p_refund: cur.refundId, p_order: cur.order.id, p_reason: reason,
    p_items: picks.map(i => ({ item_id: i.id, qty: i.pick }))
  });
  if (error) { toast(error.message || t('Unknown error.'), 'error'); $('rfConfirm').disabled = false; return; }
  const c = cur;
  $('refundDialog').close();
  toast(t('Refunded {x}. Recorded in Records as "Refund POS".', { x: rm(data.amount) }));
  // Slip refund; laci dibuka untuk refund tunai (sekali sahaja, bukan bila dihantar semula).
  if (c.print) await c.print(slip(c, picks, data, reason));
  c.onDone?.();
}

function slip(c, picks, res, reason) {
  const o = c.order, outlet = session.outlets.find(x => x.id === o.outlet_id) || {};
  const p = printer.escpos().init();
  if (isCash(res.payment_method) && !res.already) p.drawer();
  p.align('center').bold(true).size(1, 2).text(t('REFUND')).size(1, 1).bold(false);
  printer.wrap(outlet.company_name?.trim() || session.business?.name || outlet.name || 'BizProfit').forEach(l => p.text(l));
  if (o.order_no) p.text(t('Order {x}', { x: '#' + o.order_no }));
  p.text(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false }));
  p.align('left').line();
  picks.forEach(i => {
    const amt = rm(i.unitSen * i.pick / 100).replace('RM ', '');
    const parts = printer.wrap(`${i.pick} x ${i.name}`, printer.WIDTH - amt.length - 1);
    parts.forEach((s, k) => p.text(k === parts.length - 1 ? printer.lr(s, amt) : s));
    if (i.mods.length) printer.wrap('  + ' + i.mods.map(m => m.name).join(', ')).forEach(l => p.text(l));
  });
  const share = picks.reduce((a, i) => a + i.unitSen * i.pick, 0) / 100 - Number(res.amount);          // bahagian diskaun yang tak dipulangkan
  p.line();
  if (c.discounted && share > 0.004) p.text(printer.lr(t('Discount share'), '-' + rm(share).replace('RM ', '')));
  p.bold(true).text(printer.lr(t('REFUND'), rm(res.amount))).bold(false);
  p.text(printer.lr(res.payment_method || '', rm(res.amount)));
  printer.wrap(t('Reason') + ': ' + reason).forEach(l => p.text(l));
  p.line().align('center').text(`Ref ${String(res.refund_id).slice(0, 8).toUpperCase()}`);
  return p.feed(4).cut().bytes();
}

export function setupRefund() {
  inject('refund', `
  <dialog id="refundDialog"><div class="stack">
    <h2 id="rfTitle"></h2>
    <p class="muted small" id="rfInfo"></p>
    <div id="rfItems" class="stack"></div>
    <button type="button" class="btn ghost" id="rfAll">${t('Select all remaining')}</button>
    <label class="field"><span>${t('Reason (required)')}</span><input id="rfReason" maxlength="200" autocomplete="off" placeholder="${esc(t('e.g. Wrong order, item spilled'))}"></label>
    <div class="mp-foot"><span>${t('Refund')}</span><b id="rfTotal"></b></div>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" id="rfCancel">${t('Cancel')}</button>
      <button type="button" class="btn primary" id="rfConfirm" disabled>${t('Refund')}</button>
    </div>
  </div></dialog>`);
  $('rfCancel').onclick = () => $('refundDialog').close();
  $('rfConfirm').onclick = confirmRefund;
  $('rfAll').onclick = () => { cur.items.forEach(i => { i.pick = left(i); }); paint(); };
  $('rfItems').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = cur.items[Number(b.closest('[data-k]').dataset.k)];
    if (b.dataset.act === 'plus' && i.pick < left(i)) i.pick++;
    if (b.dataset.act === 'minus' && i.pick > 0) i.pick--;
    paint();
  });
}
