// Jualan POS ikut tarikh (back office, owner/admin): pilih satu hari atau julat melalui kalendar, lihat jumlah, diskaun, refund dan
// pecahan ikut hari / kategori / item / kaedah bayar / staf (/ outlet bila "All outlets"). Sumber SAMA dengan tab Summary di POS
// (pos_orders + pos_order_items + pos_refunds, ikut masa BAYAR waktu Malaysia), tetapi tidak terhad kepada hari ini.
// Keselamatan di pangkalan data: RLS "baca order pos" memberi owner/admin SEMUA order semua tarikh; manager hanya order hari ini, jadi
// halaman ini sengaja untuk owner/admin sahaja (kalau tidak, manager nampak data separuh bagi tarikh lama). Tiada migration.
import { $, esc, icon, toast } from '../ui.js';
import { sb, session, ALL_OUTLETS, weekStartDay } from '../session.js';
import { rm, todayKL, addDays, dateRange, dateShort, dayName, weekStartOf } from '../format.js';
import { t } from '../i18n.js';

const PAGE = 1000;
const MAX_DAYS = 120;          // had julat Custom: lebih lama = terlalu banyak baris untuk phone
const PRESETS = [
  { k: 'today', label: 'Today', r: t0 => [t0, t0] },
  { k: 'yesterday', label: 'Yesterday', r: t0 => [addDays(t0, -1), addDays(t0, -1)] },
  { k: 'week', label: 'This week', r: (t0, ws) => [weekStartOf(t0, ws), t0] },
  { k: 'lastweek', label: 'Last week', r: (t0, ws) => { const s = weekStartOf(t0, ws); return [addDays(s, -7), addDays(s, -1)]; } },
  { k: 'month', label: 'This month', r: t0 => [t0.slice(0, 8) + '01', t0] },
  { k: 'lastmonth', label: 'Last month', r: t0 => { const last = addDays(t0.slice(0, 8) + '01', -1); return [last.slice(0, 8) + '01', last]; } },
  { k: '7d', label: 'Last 7 days', r: t0 => [addDays(t0, -6), t0] },
  { k: '30d', label: 'Last 30 days', r: t0 => [addDays(t0, -29), t0] }
];

// Kekal semasa tukar halaman/outlet.
const state = { from: null, to: null, tab: 'category' };
let version = 0;

const toSen = v => Math.round((Number(v) || 0) * 100);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const klDay = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });
const startISO = d => new Date(`${d}T00:00:00+08:00`).toISOString();

async function allRows(make) {
  const rows = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await make().range(start, start + PAGE - 1);
    if (error) return { error };
    rows.push(...(data || []));
    if ((data || []).length < PAGE) return { rows };
  }
}

// Muat semua data satu julat. refunds = null kalau tak boleh dibaca (Fasa 26 belum dijalankan / tiada akses): jumlah refund disembunyi.
async function load(from, to) {
  const gte = startISO(from), lt = startISO(addDays(to, 1));
  const one = session.outletId === ALL_OUTLETS ? null : session.outletId;
  const orderQ = cols => () => {
    let q = sb.from('pos_orders').select(cols).eq('status', 'dibayar').gte('paid_at', gte).lt('paid_at', lt).order('id');
    return one ? q.eq('outlet_id', one) : q;
  };
  const embedQ = (table, cols) => () => {
    let q = sb.from(table).select(cols).eq('pos_orders.status', 'dibayar').gte('pos_orders.paid_at', gte).lt('pos_orders.paid_at', lt).order('id');
    if (table === 'pos_order_items') q = q.is('removed_at', null);
    return one ? q.eq('pos_orders.outlet_id', one) : q;
  };
  const base = 'id,outlet_id,total,payment_method,paid_by,paid_at';
  const [o1, items, refunds, members] = await Promise.all([
    allRows(orderQ(base + ',discount_amount')),          // Fasa 32; kalau lajur belum wujud, cuba tanpa
    allRows(embedQ('pos_order_items', 'id,name,qty,line_total,menu_items(category),pos_orders!inner(id)')),
    allRows(embedQ('pos_refunds', 'id,amount,pos_orders!inner(id)')),
    sb.rpc('list_members')
  ]);
  let orders = o1;
  if (orders.error) orders = await allRows(orderQ(base));
  if (orders.error || items.error) return null;
  return { orders: orders.rows, items: items.rows, refunds: refunds.error ? null : refunds.rows, members: members.data || [] };
}

function summarise(d, from, to) {
  const names = new Map(d.members.map(m => [m.user_id, m.email]));
  if (session.user?.id && session.user.email) names.set(session.user.id, session.user.email);
  const grp = () => new Map();
  const g = { day: grp(), category: grp(), item: grp(), payment: grp(), staff: grp(), outlet: grp() };
  const add = (m, key, sen, n = 0, q = 0) => { const v = m.get(key) || { sen: 0, n: 0, qty: 0 }; v.sen += sen; v.n += n; v.qty += q; m.set(key, v); };
  let unnamed = 0;
  const outletOf = id => session.outlets.find(o => o.id === id)?.name || t('Unknown');
  for (const o of d.orders) {
    const s = toSen(o.total);
    if (o.paid_by && !names.get(o.paid_by)) names.set(o.paid_by, t('Staff {n}', { n: ++unnamed }));
    add(g.day, klDay(o.paid_at), s, 1);
    add(g.payment, o.payment_method || t('Unknown'), s, 1);
    add(g.staff, names.get(o.paid_by) || t('Unknown'), s, 1);
    add(g.outlet, outletOf(o.outlet_id), s, 1);
  }
  for (const i of d.items) {
    const s = toSen(i.line_total);
    add(g.category, i.menu_items?.category?.trim() || t('Uncategorised'), s);
    add(g.item, i.name, s, 0, Number(i.qty) || 0);
  }
  const totalSen = d.orders.reduce((a, o) => a + toSen(o.total), 0);
  const discountSen = d.orders.reduce((a, o) => a + toSen(o.discount_amount), 0);
  const refundSen = d.refunds ? d.refunds.reduce((a, r) => a + toSen(r.amount), 0) : 0;
  return { g, totalSen, discountSen, refundSen, count: d.orders.length, hasRefunds: !!d.refunds, days: daysBetween(from, to) + 1 };
}

function listHTML(tab, groups, total) {
  const rows = [...groups].sort((a, b) => tab === 'day' ? b[0].localeCompare(a[0]) : b[1].sen - a[1].sen || a[0].localeCompare(b[0]));
  if (!rows.length) return `<ul class="rows"><li class="empty-row">${t('No paid POS orders in this period.')}</li></ul>`;
  return `<ul class="rows">${rows.map(([key, v]) => {
    const label = tab === 'day' ? `${dayName(key)} ${dateShort(key)}` : key;
    const pct = total ? Math.round(v.sen * 100 / total) : 0;
    const meta = tab === 'item' ? `${v.qty} ×` : tab === 'category' ? `${pct}%` : `${t('{n} paid orders', { n: v.n })} · ${pct}%`;
    return `<li><div><div class="t">${esc(label)}</div><div class="m">${esc(meta)}</div></div><span class="amt">${rm(v.sen / 100)}</span></li>`;
  }).join('')}</ul>`;
}

export default {
  render(view) {
    const today = todayKL();
    const ws = weekStartDay();
    if (!state.from || state.to > today) { state.from = today; state.to = today; }

    view.innerHTML = `
      <div class="rep-controls">
        <div class="datenav">
          <button type="button" id="psPrev" aria-label="${t('Previous period')}">‹</button>
          <button type="button" class="rep-pick" id="psPick" aria-haspopup="dialog">${icon('calendar')}<span id="psLabel"></span><span class="rep-chev" aria-hidden="true">▾</span></button>
          <button type="button" id="psNext" aria-label="${t('Next period')}">›</button>
        </div>
      </div>
      <div id="psBody" class="stack"><p class="loading-line">${t('Loading…')}</p></div>
      <dialog id="psDlg" class="range-dialog" aria-labelledby="psDlgTitle"><div class="stack">
        <h2 id="psDlgTitle">${t('Choose period')}</h2>
        <div class="preset-grid">${PRESETS.map(p => `<button type="button" class="preset" data-preset="${p.k}">${t(p.label)}</button>`).join('')}</div>
        <div class="custom-range">
          <p class="custom-lbl">${t('Custom range')}</p>
          <div class="two">
            <label class="field">${t('From')}<input id="psFrom" type="date" max="${today}"></label>
            <label class="field">${t('To')}<input id="psTo" type="date" max="${today}"></label>
          </div>
        </div>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" id="psCancel">${t('Cancel')}</button>
          <button class="btn primary" type="button" id="psApply">${t('Show custom range')}</button>
        </div>
      </div></dialog>`;

    const sync = () => {
      $('psLabel').textContent = state.from === state.to ? `${dayName(state.from)} ${dateRange(state.from, state.from)}` : dateRange(state.from, state.to);
      $('psNext').disabled = state.to >= today;
    };
    const set = (from, to) => { state.from = from; state.to = to; show(); };

    async function show() {
      const v = ++version;
      sync();
      const { from, to } = state;
      $('psBody').innerHTML = `<p class="loading-line">${t('Loading…')}</p>`;
      const d = await load(from, to);
      if (v !== version || !$('psBody')) return;          // pengguna sudah tukar tarikh/halaman
      if (!d) { $('psBody').innerHTML = `<section class="card placeholder"><h2>${t('Could not load POS sales')}</h2><p>${t('Check your internet and try again.')}</p></section>`; return; }
      const s = summarise(d, from, to);
      const tabs = [...(s.days > 1 ? [['day', 'Day']] : []), ['category', 'Category'], ['item', 'Item'], ['payment', 'Payment'], ['staff', 'Staff'],
        ...(session.outletId === ALL_OUTLETS && session.outlets.length > 1 ? [['outlet', 'Outlet']] : [])];
      if (!tabs.some(([k]) => k === state.tab)) state.tab = 'category';
      const net = s.totalSen - s.refundSen;
      const paint = () => {
        $('psBody').innerHTML = `
          <section class="card"><div class="pos-sum">
            <div><b>${rm(s.totalSen / 100)}</b><span>${t('{n} paid orders', { n: s.count })}</span></div>
            <div><b>${s.count ? rm(Math.round(s.totalSen / s.count) / 100) : rm(0)}</b><span>${t('Average per order')}</span></div>
            ${s.discountSen ? `<div><b>${rm(s.discountSen / 100)}</b><span>${t('Discounts given')}</span></div>` : ''}
            ${s.refundSen ? `<div><b class="neg">−${rm(s.refundSen / 100)}</b><span>${t('Refunds')}</span></div><div><b>${rm(net / 100)}</b><span>${t('Net sales')}</span></div>` : ''}
          </div></section>
          <div class="seg scroll" role="tablist">${tabs.map(([k, label]) => `<button type="button" role="tab" class="seg-opt ${k === state.tab ? 'on' : ''}" aria-selected="${k === state.tab}" data-ps="${k}">${t(label)}</button>`).join('')}</div>
          <section class="card">${listHTML(state.tab, s.g[state.tab], s.totalSen)}</section>
          <p class="foot-note">${t(s.discountSen ? 'Sales before refunds and discounts' : 'Sales before refunds')}. ${t('Counts paid bills by payment time (Malaysia time). Open bills and cancelled orders are not included.')}</p>`;
      };
      paint();
      $('psBody').onclick = e => { const b = e.target.closest('[data-ps]'); if (b) { state.tab = b.dataset.ps; paint(); } };
    }

    $('psPrev').addEventListener('click', () => { const n = daysBetween(state.from, state.to) + 1; set(addDays(state.from, -n), addDays(state.from, -1)); });
    $('psNext').addEventListener('click', () => { const n = daysBetween(state.from, state.to) + 1; const to = addDays(state.to, n); set(addDays(state.from, n), to > today ? today : to); });
    $('psPick').addEventListener('click', () => { $('psFrom').value = state.from; $('psTo').value = state.to; $('psDlg').showModal(); });
    $('psCancel').addEventListener('click', () => $('psDlg').close());
    view.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
      const [from, to] = PRESETS.find(p => p.k === b.dataset.preset).r(today, ws);
      $('psDlg').close(); set(from, to);
    }));
    $('psApply').addEventListener('click', () => {
      const from = $('psFrom').value, to = $('psTo').value;
      if (!from || !to) { toast(t('Pick both dates.'), 'error'); return; }
      if (from > to) { toast(t('The start date must be before the end date.'), 'error'); return; }
      if (to > today) { toast(t('Dates cannot be in the future.'), 'error'); return; }
      if (daysBetween(from, to) + 1 > MAX_DAYS) { toast(t('Choose up to {n} days.', { n: MAX_DAYS }), 'error'); return; }
      $('psDlg').close(); set(from, to);
    });
    show();
    return () => { version++; };       // batalkan muatan yang masih berjalan bila meninggalkan halaman
  }
};
