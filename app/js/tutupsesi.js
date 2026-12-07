// Tutup sesi: isi jualan satu sesi (siang/malam/sehari) ikut format laporan WhatsApp kedai.
// Cash di sini = baki cash bersih laci (boleh NEGATIF bila belanja dari laci lebih besar dari jualan cash).
// Belanja laci (cth. ais) di-key in waktu beli di Key In (Money out · Cash · resit). Di sini ia ditanda,
// dan app kira: jualan cash = cash bersih + belanja laci. Database hanya terima amaun positif;
// tiada rekod negatif disimpan, dan belanja tidak dicipta semula (tiada rekod berganda).
//
// Rujukan sesi disimpan dalam reference_no setiap baris jualan:
//   SESI-MALAM                      (tiada belanja laci)
//   SESI-MALAM|101,102|1500         (id belanja laci yang ditanda | belanja laci lain dalam sen)
// Laporan guna rujukan ini untuk tulis semula ringkasan WhatsApp: CASH bersih + baris belanja (cth. AIS).
import { $, esc, icon, toast } from './ui.js';
import { sb, session, outletName } from './session.js';
import { rm, todayKL, dateShort } from './format.js';
import { isPro, freeHistoryStart } from './plan.js';
import { t } from './i18n.js';

export const SESSIONS = [
  { k: 'SIANG', label: 'Daytime', desc: 'Day sales' },
  { k: 'MALAM', label: 'Night', desc: 'Night sales' },
  { k: 'HARI', label: 'Full day', desc: 'Full day sales' }
];
export const isCash = name => /tunai|cash/i.test(name || '');

// 'SESI-MALAM|101,102|1500' → { session: 'MALAM', ids: ['101','102'], other: 1500 }; bukan rujukan sesi → null
export function parseSessionRef(ref) {
  const m = /^SESI-(SIANG|MALAM|HARI)(?:\|([\d,]*)\|(\d+))?$/.exec(ref || '');
  if (!m) return null;
  return { session: m[1], ids: (m[2] || '').split(',').filter(Boolean), other: Number(m[3] || 0) };
}
const makeRef = (k, ids, other) => (ids.length || other ? `SESI-${k}|${ids.join(',')}|${other}` : `SESI-${k}`);

// Amaun gaya app bank (digit sahaja, 2 digit terakhir = sen). Nilai dalam sen (integer).
const MAX_DIGITS = 10;
const fmtAmt = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const centsOf = el => Number((el.value || '').replace(/\D/g, '')) || 0;
function bankAmount(el, onChange) {
  const toEnd = () => { const n = el.value.length; try { el.setSelectionRange(n, n); } catch { /* abaikan */ } };
  el.addEventListener('input', () => {
    const digits = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS);
    el.value = digits ? fmtAmt.format(Number(digits) / 100) : '';
    toEnd(); onChange();
  });
  ['focus', 'click', 'keyup'].forEach(ev => el.addEventListener(ev, () => requestAnimationFrame(toEnd)));
}
const rmSen = c => rm(c / 100);
// Jam semasa waktu Malaysia (petang ke atas: pilih sesi Malam secara lalai).
const hourKL = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', hour12: false })) % 24;

async function salesCategories() {
  let { data, error } = await sb.from('categories').select('name,type,is_sales,active').eq('type', 'In').order('key');
  if (error) ({ data, error } = await sb.from('categories').select('name,type,is_sales').eq('type', 'In').order('key'));
  if (error) throw new Error(t('Could not load the category list.'));
  const live = (data || []).filter(c => c.active !== false);
  const sales = live.filter(c => c.is_sales);
  return (sales.length ? sales : live).map(c => c.name);
}

export async function renderCloseSession(box, { payments, defaultOutlet }) {
  let cats;
  try { cats = await salesCategories(); }
  catch (e) { box.innerHTML = `<section class="card"><p class="greet-sub">${esc(e.message)}</p></section>`; return; }
  if (!cats.length || !payments.length) {
    box.innerHTML = `<section class="card"><p class="greet-sub">${t('Add a sales category and a payment method first.')}</p></section>`;
    return;
  }
  const cashMethods = payments.filter(isCash);
  const date = `<label class="field">${t('Date')}<input id="csDate" type="date"></label>`;
  const top = session.isOwner && session.outlets.length > 1
    ? `<div class="two ki-top">${date}<label class="field">${t('Outlet')}<select id="csOutlet">${session.outlets.map(o =>
        `<option value="${esc(o.id)}" ${o.id === defaultOutlet() ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label></div>`
    : `${date}<p class="note-line">${icon('store')}${t('For <b>{o}</b>', { o: esc(outletName(defaultOutlet())) })}</p>`;

  box.innerHTML = `<form id="csForm" class="card stack" novalidate>
    <p class="note-line">${icon('receipt')}${t('Fill in like your sales report. Cash is what is left in the drawer after drawer spending, so it can be negative.')}</p>
    ${top}
    <div class="seg" role="radiogroup" aria-label="${t('Session')}">
      ${SESSIONS.map((s, i) => `<label class="seg-opt"><input type="radio" name="csSess" value="${s.k}" ${i === (hourKL() >= 16 ? 1 : 0) ? 'checked' : ''}>${t(s.label)}</label>`).join('')}
    </div>
    ${cats.length > 1 ? `<label class="field">${t('Sales category')}<select id="csCat">${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>` : ''}
    <fieldset class="field plain"><legend>${t('Sales by payment method')}</legend>
      <div class="cs-pays">${payments.map((p, i) => `
        <div class="cs-pay">
          <span class="cs-name">${esc(p)}</span>
          <span class="amount sm">${isCash(p)
            ? `<button type="button" class="cs-sign" data-sign="${i}" aria-pressed="false" aria-label="${t('Make negative')}">+/−</button>`
            : ''}<span class="cs-minus" id="csMinus${i}" hidden>−</span><span>RM</span><input id="csAmt${i}" data-pay="${i}" type="text" inputmode="numeric" autocomplete="off" placeholder="0.00" aria-label="${esc(p)}"></span>
        </div>`).join('')}
      </div>
    </fieldset>
    ${cashMethods.length ? `<fieldset class="field plain"><legend>${t('Paid from the drawer (already keyed in)')}</legend>
      <div id="csSpend" class="cs-spend"><p class="hint left">${t('Loading…')}</p></div>
      <p class="note-line">${icon('camera')}${t('Key in drawer spending when you buy it: Key In · Money out · Cash, with the receipt photo. Then tick it here.')}</p>
      <label class="field">${t('Other drawer spending not listed')} <span class="muted-inline">(${t('optional')})</span>
        <span class="amount sm"><span>RM</span><input id="csOther" type="text" inputmode="numeric" autocomplete="off" placeholder="0.00"></span></label>
    </fieldset>` : ''}
    <div id="csSum" class="cs-sum" aria-live="polite"></div>
    <button class="btn primary block" id="csSave">${t('Save session sales')}</button>
  </form>`;

  const neg = new Set();   // indeks kaedah cash yang ditanda negatif
  const outletId = () => ($('csOutlet') ? $('csOutlet').value : defaultOutlet());
  const sessionKey = () => document.querySelector('input[name="csSess"]:checked').value;
  let spends = [];         // belanja cash Money out untuk tarikh & outlet ini: { id, label, cents, usedBy }
  let existing = [];       // sesi yang sudah disimpan untuk tarikh & outlet ini
  $('csDate').value = todayKL();
  if (!isPro()) $('csDate').min = freeHistoryStart();

  function values() {
    const amounts = payments.map((p, i) => centsOf($('csAmt' + i)) * (neg.has(i) ? -1 : 1));
    const ticked = spends.filter(s => $('csSp' + s.id)?.checked);
    const other = $('csOther') ? centsOf($('csOther')) : 0;
    const drawer = ticked.reduce((n, s) => n + s.cents, 0) + other;
    // Belanja laci dicampur balik ke kaedah cash pertama (biasanya hanya satu: Cash/Tunai).
    const cashIdx = payments.findIndex(isCash);
    const sales = amounts.map((a, i) => (i === cashIdx ? a + drawer : a));
    return { amounts, ticked, other, drawer, cashIdx, sales, total: sales.reduce((n, a) => n + a, 0) };
  }
  function problem(v) {
    const short = v.sales.find(a => a < 0);
    if (short !== undefined) return t('Cash sales would be {a}. The drawer is short: check the cash count and tick all drawer spending.', { a: rmSen(short) });
    if (!v.sales.some(a => a > 0)) return t('Enter at least one sales amount.');
    return null;
  }
  function renderSum() {
    const v = values();
    const lines = payments.map((p, i) => v.sales[i] ? `<div><span>${esc(p)}</span><b class="${v.sales[i] < 0 ? 'neg' : ''}">${esc(rmSen(v.sales[i]))}</b></div>` : '').join('');
    const cashNote = v.cashIdx >= 0 && v.drawer
      ? `<p class="note-line">${icon('check')}${t('Cash sales {s} = drawer cash {c} + drawer spending {d}', {
          s: `<b>${esc(rmSen(v.sales[v.cashIdx]))}</b>`, c: esc(rmSen(v.amounts[v.cashIdx])), d: esc(rmSen(v.drawer)) })}</p>` : '';
    const err = problem(v);
    $('csSum').innerHTML = !v.total && !v.drawer ? '' : `
      <div class="cs-total"><span>${t('Total sales')}</span><b>${esc(rmSen(v.total))}</b></div>
      <div class="cs-lines">${lines}</div>
      ${v.drawer ? `<div class="cs-lines"><div><span>${t('Drawer spending (already in Records)')}</span><b>${esc(rmSen(v.drawer))}</b></div></div>` : ''}
      ${cashNote}
      ${err ? `<p class="cs-err">${icon('alert')}${esc(err)}</p>` : ''}`;
  }

  let run = 0;
  async function loadDay() {
    const r = ++run;
    const d = $('csDate').value;
    if (!d) return;
    const { data, error } = await sb.from('transactions')
      .select('id,type,category,amount,description,payment_method,reference_no')
      .eq('transaction_date', d).eq('outlet_id', outletId()).limit(500);
    if (r !== run) return;
    if (error) { if ($('csSpend')) $('csSpend').innerHTML = `<p class="hint left">${t('Could not load entries for this date. Try again.')}</p>`; return; }
    existing = [];
    const used = new Map();   // id belanja → sesi yang sudah mengiranya
    data.filter(x => x.type === 'In').forEach(x => {
      const ref = parseSessionRef(x.reference_no);
      if (!ref) return;
      if (!existing.includes(ref.session)) existing.push(ref.session);
      ref.ids.forEach(id => used.set(id, ref.session));
    });
    spends = data.filter(x => x.type === 'Out' && isCash(x.payment_method))
      .map(x => ({ id: String(x.id), label: x.description || x.category, cat: x.category, cents: Math.round(Number(x.amount) * 100), usedBy: used.get(String(x.id)) }));
    drawSpends();
    renderSum();
  }
  function drawSpends() {
    if (!$('csSpend')) return;
    const cur = sessionKey();
    const keep = new Set(spends.filter(s => $('csSp' + s.id)?.checked).map(s => s.id));   // kekalkan tanda bila sesi ditukar
    $('csSpend').innerHTML = spends.length ? spends.map(s => {
      const other = s.usedBy && s.usedBy !== cur;
      const lbl = SESSIONS.find(x => x.k === s.usedBy)?.label;
      return `<label class="cs-sp${other ? ' used' : ''}"><input type="checkbox" id="csSp${esc(s.id)}" ${other ? 'disabled' : keep.has(s.id) ? 'checked' : ''}>
        <span class="cs-sp-name">${esc(s.label)}${s.label !== s.cat ? ` <span class="muted-inline">· ${esc(s.cat)}</span>` : ''}${other ? `<br><span class="muted-inline">${t('Counted in {s} session', { s: t(lbl) })}</span>` : ''}</span>
        <b>${esc(rmSen(s.cents))}</b></label>`;
    }).join('') : `<p class="hint left">${session.role === 'staff' && $('csDate').value !== todayKL()
      ? t('Staff can only see entries keyed in today.')
      : t('No cash spending keyed in for this date.')}</p>`;
  }

  payments.forEach((p, i) => bankAmount($('csAmt' + i), renderSum));
  if ($('csOther')) bankAmount($('csOther'), renderSum);
  $('csForm').addEventListener('click', e => {
    const b = e.target.closest('[data-sign]');
    if (!b) return;
    const i = Number(b.dataset.sign);
    if (neg.has(i)) neg.delete(i); else neg.add(i);
    b.setAttribute('aria-pressed', String(neg.has(i)));
    $('csMinus' + i).hidden = !neg.has(i);
    renderSum();
  });
  $('csForm').addEventListener('change', e => {
    if (e.target.name === 'csSess') drawSpends();
    if (e.target.matches('input[type="checkbox"]') || e.target.name === 'csSess') renderSum();
  });
  $('csDate').addEventListener('change', loadDay);
  if ($('csOutlet')) $('csOutlet').addEventListener('change', loadDay);
  loadDay();
  renderSum();

  $('csForm').addEventListener('submit', async e => {
    e.preventDefault();
    const d = $('csDate').value;
    if (!d) { toast(t('Choose the transaction date.'), 'error'); return; }
    if (!isPro() && d < freeHistoryStart()) {
      toast(t('Free plan can key in from {d} only. Upgrade to key in older dates.', { d: dateShort(freeHistoryStart()) }), 'error'); return;
    }
    const v = values();
    const err = problem(v);
    if (err) { toast(err, 'error'); return; }
    const k = sessionKey();
    const s = SESSIONS.find(x => x.k === k);
    if (existing.includes(k) && !confirm(t('Sales for the {s} session on this date were already saved. Save again?', { s: t(s.label) }))) return;
    const ref = makeRef(k, v.ticked.map(x => x.id), v.other);
    const desc = t(s.desc);
    const cat = $('csCat') ? $('csCat').value : cats[0];
    const rows = payments.map((p, i) => ({ p, i, a: v.sales[i] })).filter(x => x.a > 0).map(x => ({
      transaction_date: d, type: 'In', category: cat, amount: x.a / 100,
      description: x.i === v.cashIdx && v.drawer
        ? `${desc} · ${t('drawer {c} + spending {s}', { c: rmSen(v.amounts[x.i]), s: rmSen(v.drawer) })}` : desc,
      payment_method: x.p, reference_no: ref, outlet_id: outletId()
    }));
    const btn = $('csSave');
    btn.disabled = true; btn.textContent = t('Saving…');
    // Satu permintaan = satu kenyataan INSERT: semua baris masuk atau tiada langsung.
    const { error } = await sb.from('transactions').insert(rows);
    btn.disabled = false; btn.textContent = t('Save session sales');
    if (error) { toast(t('Transaction not saved: ') + error.message, 'error'); return; }
    payments.forEach((p, i) => { $('csAmt' + i).value = ''; });
    if ($('csOther')) $('csOther').value = '';
    neg.clear();
    document.querySelectorAll('[data-sign]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    document.querySelectorAll('.cs-minus').forEach(m => { m.hidden = true; });
    toast(t('Saved {n} sales records for the {s} session. Total {a}.', { n: rows.length, s: t(s.label), a: rmSen(v.total) }));
    loadDay();
  });
}
