// Halaman Home: sekilas hari ini. Profit + trend 7 hari, Jualan, Perbelanjaan, Transaksi,
// "Needs attention" (stok habis/rendah, food cost outlet melebihi 35%), transaksi terkini.
// Graf penuh, outlet dan analisa ada di Report. Staff tidak dibenarkan masuk (ada profit).
import { $, esc, icon, countUp, store } from '../ui.js';
import { sb, session, ALL_OUTLETS, outletName, weekStartDay } from '../session.js';
import { rm, qty, todayKL, addDays, dayName, niceScale, shortNum, dateShort, weekStartOf, MONTHS } from '../format.js';
import { isPro, PLANS, freeHistoryStart } from '../plan.js';
import { t, locale } from '../i18n.js';

const FC_LIMIT = 35;   // sama dengan Food Cost: hijau ≤ 35%

const fmt2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = n => `<small>RM</small><span data-count="${n}" data-fmt="money">${n < 0 ? '−' : ''}${fmt2.format(Math.abs(n))}</span>`;
const forOutlet = q => (session.outletId !== ALL_OUTLETS ? q.eq('outlet_id', session.outletId) : q);

// % perubahan berbanding semalam. null jika semalam 0.
const change = (now, before) => (before ? (now - before) / Math.abs(before) * 100 : null);
function badge(pct, higherIsGood = true, suffix = '', none = t('no data yesterday')) {
  if (pct === null || !Number.isFinite(pct)) return `<span class="chg flat">${esc(none)}</span>`;
  const up = pct >= 0;
  return `<span class="chg ${up === higherIsGood ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%${suffix}</span>`;
}

// Graf profit (Daily 7 hari / Weekly 8 minggu / Monthly 6 bulan): garis + kawasan gradient (SVG diregang ikut lebar kad).
// Titik, label nilai, nombor paksi dan label bawah dalam HTML supaya kekal bulat/tajam (SVG preserveAspectRatio="none"
// akan menjadikan bulatan bujur). `pts` = titik siri: { profit, axis (label bawah), long (label penuh) }.
const CW = 600, CH = 180, CPAD = 14, CTOP = 34, CBOT = 6;
function chartHTML(pts0, mode) {
  const vals = pts0.map(x => x.profit), n = vals.length;
  const sc = niceScale(Math.min(...vals), Math.max(...vals));
  const x = i => (n === 1 ? CW / 2 : CPAD + i * (CW - 2 * CPAD) / (n - 1));
  const y = v => CTOP + (1 - (v - sc.lo) / (sc.hi - sc.lo)) * (CH - CTOP - CBOT);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {   // lengkung licin (Catmull-Rom → Bezier)
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)},${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)},${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  const last = pts.length - 1, y0 = y(0).toFixed(1), slot = CW / Math.max(n, 2);
  const pctX = px => (px / CW * 100).toFixed(2) + '%', pctY = py => (py / CH * 100).toFixed(2) + '%';
  const grid = sc.ticks.map(v => `<line class="grid${v === 0 ? ' zero' : ''}" x1="0" x2="${CW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" vector-effect="non-scaling-stroke"/>`).join('');
  const yax = sc.ticks.map(v => `<span style="top:${pctY(y(v))}">${shortNum(v)}</span>`).join('');
  const dots = pts.map((p, i) => `<i class="h-dot${i === last ? ' now' : ''}" style="--k:${i};left:${pctX(p[0])};top:${pctY(p[1])}"></i>`).join('');
  const hits = pts.map((p, i) => `<rect class="hit" data-i="${i}" x="${(p[0] - slot / 2).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${CH}" tabindex="0" role="button" aria-label="${esc(pts0[i].long)}: ${esc(rm(vals[i]))}"/>`).join('');
  const days = pts0.map((w, i) => `<span style="left:${pctX(x(i))}">${esc(w.axis)}</span>`).join('');
  return `<div class="h-plot">
      <div class="h-yax" aria-hidden="true">${yax}</div>
      <div class="h-svgwrap">
        <svg class="h-svg" viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="none" role="group" aria-label="${esc(RANGE_TXT[mode]())}">
          <defs><linearGradient id="hArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient>
            <clipPath id="hPos"><rect x="0" y="0" width="${CW}" height="${y0}"/></clipPath></defs>
          ${grid}
          <path class="area" fill="url(#hArea)" clip-path="url(#hPos)" d="${d} L${x(last).toFixed(1)} ${y0} L${x(0).toFixed(1)} ${y0} Z"/>
          <path class="line" d="${d}" vector-effect="non-scaling-stroke"/>
          <line class="guide" x1="${x(last).toFixed(1)}" x2="${x(last).toFixed(1)}" y1="${pts[last][1].toFixed(1)}" y2="${y0}" vector-effect="non-scaling-stroke"/>
          ${hits}
        </svg>
        ${dots}<b class="h-pill" style="left:${pctX(pts[last][0])};top:${pctY(pts[last][1])}">${esc(rm(vals[last]))}</b>
      </div>
      <div class="h-days${n > 7 ? ' dense' : ''}" aria-hidden="true">${days}</div>
    </div>`;
}

// Bar mini (hiasan; nilai sebenar ada pada label kad). Bar `on` = tempoh dipilih.
function mini(values, out = false, on = values.length - 1) {
  const max = Math.max(...values.map(v => Math.abs(v)), 1);
  return `<span class="h-mini${out ? ' out' : ''}" aria-hidden="true">${values.map((v, k) => `<i class="${k === on ? 'on' : ''}" style="--h:${Math.max(4, Math.abs(v) / max * 100).toFixed(0)}%;--k:${k}"></i>`).join('')}</span>`;
}

// ===== Julat graf: Daily (7 hari) / Weekly (8 minggu) / Monthly (6 bulan) =====
// Setiap siri ada SATU titik tambahan di depan (tak dipapar) supaya titik pertama pun ada perbandingan "vs sebelum".
const RANGES = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
const RANGE_TXT = { day: () => t('Last 7 days'), week: () => t('Last 8 weeks'), month: () => t('Last 6 months') };
const RANGE_KEY = 'bp.home.range';
const monthLong = from => new Date(from + 'T00:00:00').toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const blank = (from, to) => ({ from, to, sales: 0, out: 0, profit: 0, count: 0 });

// Baris daily_summary dalam julat (berhalaman: PostgREST pulangkan maksimum 1000 baris sekali).
async function summaryRows(from, to) {
  const rows = [], STEP = 1000;
  for (let a = 0; ; a += STEP) {
    const { data, error } = await forOutlet(sb.from('daily_summary').select('transaction_date,money_out,profit,bil_transaksi,sales')
      .gte('transaction_date', from).lte('transaction_date', to)).order('transaction_date').range(a, a + STEP - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < STEP) return rows;
  }
}
// Kumpul baris ke dalam tempoh (buckets = [{from, to, ...}] tersusun), tambah label.
function fill(buckets, rows) {
  for (const r of rows) {
    const b = buckets.find(x => r.transaction_date >= x.from && r.transaction_date <= x.to);
    if (!b) continue;
    b.sales += Number(r.sales); b.out += Number(r.money_out); b.profit += Number(r.profit); b.count += Number(r.bil_transaksi);
  }
  return buckets;
}
function label(mode, b, cur) {
  if (mode === 'day') return { axis: cur ? t('Today') : dayName(b.from), long: cur ? t('{day} · today', { day: dayName(b.from) }) : `${dayName(b.from)}, ${dateShort(b.from)}`, short: dayName(b.from) };
  if (mode === 'week') { const r = `${dateShort(b.from)} – ${dateShort(b.to)}`; return { axis: cur ? t('This week') : dateShort(b.from), long: cur ? t('This week') + ` (${r})` : r, short: dateShort(b.from) }; }
  return { axis: cur ? t('This month') : MONTHS[Number(b.from.slice(5, 7)) - 1], long: monthLong(b.from), short: MONTHS[Number(b.from.slice(5, 7)) - 1] };
}
const seriesCache = new Map();
async function loadSeries(mode, dayAll) {
  const today = todayKL(), key = `${mode}|${session.outletId}|${today}`;
  let buckets;
  if (mode === 'day') buckets = dayAll.map(d => ({ ...blank(d.date, d.date), sales: d.sales, out: d.out, profit: d.profit, count: d.count }));
  else if (seriesCache.has(key)) return seriesCache.get(key);
  else {
    if (mode === 'week') {
      const w0 = weekStartOf(today, weekStartDay());
      buckets = Array.from({ length: 9 }, (_, k) => { const f = addDays(w0, (k - 8) * 7); return blank(f, addDays(f, 6)); });
    } else {
      const [y, m] = today.split('-').map(Number);
      buckets = Array.from({ length: 7 }, (_, k) => {
        const f = new Date(Date.UTC(y, m - 1 + k - 6, 1)).toISOString().slice(0, 10);
        return blank(f, addDays(new Date(Date.UTC(y, m + k - 6, 1)).toISOString().slice(0, 10), -1));
      });
    }
    fill(buckets, await summaryRows(buckets[0].from, today));
  }
  // Pakej Percuma: data sebelum 1hb bulan lepas tak boleh dibaca (Fasa 16). Buang tempoh yang bermula sebelum had,
  // supaya graf tak tunjuk sifar palsu (kekal satu titik di depan untuk perbandingan bila ada).
  if (!isPro() && mode !== 'day') { const floor = freeHistoryStart(); buckets = buckets.filter(b => b.from >= floor); }
  const last = buckets.length - 1;
  const series = buckets.map((b, i) => ({ ...b, ...label(mode, b, i === last) }));
  // Titik pertama = rujukan perbandingan sahaja (tak dipapar), kecuali bila siri terlalu pendek.
  const out = series.length > 2 ? { pts: series.slice(1), before: series[0] } : { pts: series, before: null };
  if (mode !== 'day') seriesCache.set(key, out);
  return out;
}

const status = x => (Number(x.target_qty) <= 0 ? 'unset' : Number(x.current_qty) <= 0 ? 'habis' : Number(x.current_qty) < Number(x.target_qty) ? 'rendah' : 'ok');
const timeOf = iso => (iso ? new Date(iso).toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kuala_Lumpur' }) : '');

async function load() {
  const today = todayKL();
  const from = addDays(today, -7);   // semalam + 7 hari trend
  const jobs = [
    forOutlet(sb.from('daily_summary').select('transaction_date,outlet_id,money_out,profit,bil_transaksi,sales')
      .gte('transaction_date', from).lte('transaction_date', today)),
    forOutlet(sb.from('transactions').select('id,type,category,amount,description,outlet_id,created_at')
      .eq('transaction_date', today).order('created_at', { ascending: false }).limit(5)),
    forOutlet(sb.from('inventory_items').select('id,name,unit,current_qty,target_qty,outlet_id')),
    session.isAdminUp
      ? forOutlet(sb.from('daily_food_cost').select('transaction_date,outlet_id,ingredients').gte('transaction_date', addDays(today, -6)).lte('transaction_date', today))
      : Promise.resolve({ data: [] })
  ];
  const [sum, tx, inv, fc] = await Promise.all(jobs);
  if (sum.error) throw sum.error;

  const byDate = new Map();
  for (let i = 7; i >= 0; i--) byDate.set(addDays(today, -i), { date: addDays(today, -i), sales: 0, out: 0, profit: 0, count: 0 });
  const salesByOutlet = new Map();   // 7 hari terakhir, untuk food cost
  for (const r of sum.data || []) {
    const d = byDate.get(r.transaction_date);
    if (!d) continue;
    d.sales += Number(r.sales); d.out += Number(r.money_out);
    d.profit += Number(r.profit); d.count += Number(r.bil_transaksi);
    if (r.transaction_date >= addDays(today, -6)) salesByOutlet.set(r.outlet_id, (salesByOutlet.get(r.outlet_id) || 0) + Number(r.sales));
  }
  const all = [...byDate.values()];
  const profitByOutlet = new Map();   // hari ini sahaja
  for (const r of sum.data || []) if (r.transaction_date === today) profitByOutlet.set(r.outlet_id, (profitByOutlet.get(r.outlet_id) || 0) + Number(r.profit));

  // Needs attention: stok dahulu (habis, kemudian rendah), kemudian food cost.
  const stock = (inv.data || []).map(x => ({ ...x, st: status(x) })).filter(x => x.st === 'habis' || x.st === 'rendah')
    .sort((a, b) => (a.st === b.st ? Number(a.current_qty) / Number(a.target_qty) - Number(b.current_qty) / Number(b.target_qty) : a.st === 'habis' ? -1 : 1));
  const ingByOutlet = new Map();
  for (const r of fc.data || []) ingByOutlet.set(r.outlet_id, (ingByOutlet.get(r.outlet_id) || 0) + Number(r.ingredients));
  const fcAlerts = [...ingByOutlet].map(([id, ing]) => ({ id, pct: salesByOutlet.get(id) ? ing / salesByOutlet.get(id) * 100 : null }))
    .filter(f => f.pct != null && f.pct > FC_LIMIT).sort((a, b) => b.pct - a.pct);

  // Food cost keseluruhan 7 hari (admin ke atas sahaja), hanya outlet yang ada jualan.
  let fcAll = null;
  if (session.isAdminUp && isPro() && !fc.error) {
    let ing = 0, sales = 0;
    for (const [id, v] of ingByOutlet) if (salesByOutlet.get(id)) { ing += v; sales += salesByOutlet.get(id); }
    const each = [...ingByOutlet].filter(([id]) => salesByOutlet.get(id)).map(([id, v]) => ({ id, pct: v / salesByOutlet.get(id) * 100 })).sort((x, y) => y.pct - x.pct);
    fcAll = { pct: sales ? ing / sales * 100 : null, worst: each.length > 1 ? each[0] : null };
  }
  const outlets = [...profitByOutlet].map(([id, p]) => ({ id, p })).sort((a, b) => b.p - a.p);

  return { all, today: all[7], yesterday: all[6], week: all.slice(1), tx: tx.error ? null : tx.data || [], stock: inv.error ? null : stock, fcAlerts, fcAll, outlets };
}

function attentionHTML(stock, fcAlerts) {
  if (stock === null) return `<li><span class="empty-row">${t('Could not load stock.')}</span></li>`;
  const STOCK_SHOWN = 5;
  const items = [
    ...fcAlerts.map(f => `<li><span class="alert-ic ${f.pct > 40 ? 'crit' : 'warn'}" aria-hidden="true">${icon('chart')}</span>
      <div style="min-width:0"><div class="t">${t('Food cost at {outlet}: {pct}%', { outlet: esc(outletName(f.id)), pct: f.pct.toFixed(1) })}</div><div class="m">${t('Above the {n}% guide, last 7 days', { n: FC_LIMIT })}</div></div>
      <a class="pill ${f.pct > 40 ? 'crit' : 'warn'}" href="#/foodcost">${t('Review')}</a></li>`),
    ...stock.slice(0, STOCK_SHOWN).map(x => `<li><span class="alert-ic ${x.st === 'habis' ? 'crit' : 'warn'}" aria-hidden="true">${icon('box')}</span>
      <div style="min-width:0"><div class="t">${esc(x.name)}</div><div class="m">${x.st === 'habis' ? t('Out of stock') : `${qty(x.current_qty)}${x.unit ? ' ' + esc(x.unit) : ''} ${t('left')}`} · ${t('target')} ${qty(x.target_qty)}${x.unit ? ' ' + esc(x.unit) : ''}${session.outletId === ALL_OUTLETS ? ' · ' + esc(outletName(x.outlet_id)) : ''}</div></div>
      <span class="pill ${x.st === 'habis' ? 'crit' : 'warn'}">${x.st === 'habis' ? t('None left') : t('Low')}</span></li>`)
  ];
  if (!items.length) return `<li><span class="empty-row">${t('All good. Nothing needs attention right now.')}</span></li>`;
  return items.join('');
}

function txHTML(tx) {
  if (tx === null) return `<li><span class="empty-row">${t('Could not load transactions.')}</span></li>`;
  if (!tx.length) return `<li><span class="empty-row">${t('No transactions yet today.')}</span></li>`;
  return tx.map(t => {
    const meta = [session.outletId === ALL_OUTLETS ? outletName(t.outlet_id) : '', timeOf(t.created_at), t.description ? t.category : ''].filter(Boolean).join(' · ');
    const inn = t.type === 'In';
    return `<li><div style="min-width:0"><div class="t">${esc(t.description || t.category)}</div><div class="m">${esc(meta)}</div></div>
      <div class="amt ${inn ? 'in' : ''}">${inn ? '+' : '−'}${esc(rm(Math.abs(Number(t.amount))))}</div></li>`;
  }).join('');
}

function outletHTML(outlets) {
  const max = Math.max(...outlets.map(o => Math.abs(o.p)), 1);
  return `<section class="panel">
    <div class="ph"><h2>${t('Profit by outlet')}</h2><span class="sub">${t('Today')}</span></div>
    <div class="h-outlets">${outlets.map((o, i) => `<div>
      <div class="h-o-top"><b>${esc(outletName(o.id))}</b><span class="${o.p < 0 ? 'neg' : ''}">${esc(rm(o.p))}</span></div>
      <div class="h-bar ${o.p < 0 ? 'neg' : i === outlets.length - 1 ? 'low' : ''}" role="img" aria-label="${esc(outletName(o.id))}: ${esc(rm(o.p))}"><i style="--w:${(Math.abs(o.p) / max * 100).toFixed(1)}%"></i></div>
    </div>`).join('')}</div>
    <div class="panel-foot"><span></span><a href="#/laporan">${t('Full report →')}</a></div>
  </section>`;
}

function goalHTML(margin, noSales) {
  return `<div class="h-goal-row"><span>${t('Profit margin')}</span><b>${margin === null ? '–' : margin.toFixed(1) + '%'}</b></div>
    <div class="h-bar ${margin !== null && margin < 0 ? 'neg' : margin !== null && margin < 15 ? 'low' : ''}" role="img" aria-label="${margin === null ? esc(noSales) : t('Profit margin {pct}% of sales', { pct: margin.toFixed(1) })}"><i style="--w:${margin === null ? 0 : Math.min(100, Math.abs(margin)).toFixed(1)}%"></i></div>
    <div class="h-goal-row"><span>${margin === null ? esc(noSales) : t('of every RM 1 sold')}</span><span class="num">${margin === null ? '' : 'RM ' + (Math.max(margin, 0) / 100).toFixed(2)}</span></div>`;
}

// Teks bergantung pada julat & sama ada titik terkini dipilih.
const HERO = {
  day: { cur: () => t('Net profit today'), prev: () => t('yesterday'), per: () => t('today'), noSales: () => t('No sales yet today'), none: () => t('no data yesterday') },
  week: { cur: () => t('Net profit this week'), prev: () => t('last week'), per: () => t('this week'), noSales: () => t('No sales yet this week'), none: () => t('no data last week') },
  month: { cur: () => t('Net profit this month'), prev: () => t('last month'), per: () => t('this month'), noSales: () => t('No sales yet this month'), none: () => t('no data last month') }
};

// Pilih satu tempoh (tekan titik graf): kad untung di atas + kad Jualan / Perbelanjaan / Transaksi ikut tempoh itu.
function paint(view, mode, S, i) {
  const p = S.pts[i], prev = i > 0 ? S.pts[i - 1] : S.before, last = i === S.pts.length - 1, H = HERO[mode];
  const vsName = last ? H.prev() : prev?.short || '';
  const none = last ? H.none() : t('no earlier data');
  $('hLbl').textContent = last ? H.cur() : t('Net profit · {x}', { x: p.long });
  const big = $('hBig');
  big.innerHTML = money(p.profit); big.classList.toggle('neg', p.profit < 0);
  $('hMeta').innerHTML = badge(prev ? change(p.profit, prev.profit) : null, true, '', none)
    + (prev?.profit ? `<span>${t('vs {x} ({amt})', { x: esc(vsName), amt: esc(rm(prev.profit)) })}</span>` : '');
  $('hGoal').innerHTML = goalHTML(p.sales ? p.profit / p.sales * 100 : null, last ? H.noSales() : t('No sales'));
  view.querySelectorAll('[data-per]').forEach(el => { el.textContent = ' · ' + (last ? H.per() : p.short); });   // kad kecil: label pendek
  const vals = k => S.pts.map(x => x[k]);
  $('hSales').innerHTML = money(p.sales);
  $('hSalesFoot').innerHTML = badge(prev ? change(p.sales, prev.sales) : null, true, '', none) + mini(vals('sales'), false, i);
  $('hExp').innerHTML = money(p.out);
  $('hExpFoot').innerHTML = badge(prev ? change(p.out, prev.out) : null, false, '', none) + mini(vals('out'), true, i);
  $('hTx').textContent = String(p.count);
  const dc = prev ? p.count - prev.count : null;
  $('hTxFoot').innerHTML = `<span class="chg flat">${dc === null ? esc(none) : `${dc >= 0 ? '+' : '−'}${Math.abs(dc)} ${t('vs {x}', { x: esc(vsName) })}`}</span>` + mini(vals('count'), false, i);
  $('hAvg').textContent = p.count ? rm(p.sales / p.count) : '–';
}

function wireChart(view, mode, S, keep = false) {
  const svg = view.querySelector('.h-svg'); if (!svg) return;
  const dots = [...view.querySelectorAll('.h-dot')], guide = svg.querySelector('.guide'), pill = view.querySelector('.h-pill');
  const labels = [...view.querySelectorAll('.h-days span')];
  const hits = [...svg.querySelectorAll('.hit')];
  let sel = S.pts.length - 1;   // lalai = tempoh terkini
  // Tunjuk satu titik: label nilai + garis putus ke paksi sifar.
  const show = i => {
    dots.forEach((o, k) => o.classList.toggle('on', k === i));
    labels.forEach((o, k) => o.classList.toggle('on', k === i));
    const r = hits[i], cx = Number(r.getAttribute('x')) + Number(r.getAttribute('width')) / 2;
    guide.setAttribute('x1', cx); guide.setAttribute('x2', cx);
    guide.setAttribute('y1', parseFloat(dots[i].style.top) / 100 * CH);
    pill.style.left = dots[i].style.left; pill.style.top = dots[i].style.top; pill.textContent = rm(S.pts[i].profit);
    pill.classList.toggle('neg', S.pts[i].profit < 0);
    const px = parseFloat(dots[i].style.left);   // dekat tepi kad: label beralih ke dalam supaya tak terpotong
    pill.classList.toggle('edge-r', px > 75); pill.classList.toggle('edge-l', px < 25);
  };
  // Tekan (phone) / klik = pilih tempoh itu, nombor di atas bertukar dan kekal. Tetikus: hover = pratonton sahaja.
  const choose = i => { sel = i; show(i); paint(view, mode, S, i); hits.forEach((h, k) => h.setAttribute('aria-pressed', String(k === i))); };
  hits.forEach(h => {
    const i = Number(h.dataset.i);
    h.addEventListener('click', () => choose(i));
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(i); } });
    h.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(i); });
    h.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(sel); });
  });
  // Buka kali pertama pada Daily: nombor hari ini sudah ada (dengan animasi kira naik), cuma tanda titik + label tempoh.
  if (keep) { show(sel); view.querySelectorAll('[data-per]').forEach(el => { el.textContent = ' · ' + HERO.day.per(); }); }
  else choose(sel);
}

let rangeVersion = 0;
function setupRange(view, dayAll) {
  const btns = [...view.querySelectorAll('[data-range]')];
  const go = async (mode, first = false) => {
    const v = ++rangeVersion;
    btns.forEach(b => { const on = b.dataset.range === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    store.set(RANGE_KEY, mode);
    $('hRoDay').textContent = RANGE_TXT[mode]();
    if (mode !== 'day' && !first) { $('hPlot').innerHTML = '<div class="skel h-plot-skel"></div>'; $('hRoVal').textContent = ''; }
    let S;
    try { S = await loadSeries(mode, dayAll); }
    catch { if (v === rangeVersion) $('hPlot').innerHTML = `<p class="note">${t('Could not load the chart. Check your internet connection.')}</p>`; return; }
    if (v !== rangeVersion || !view.isConnected) return;   // pengguna dah tukar julat / halaman
    $('hRoVal').textContent = t('{amt} total', { amt: rm(S.pts.reduce((a, w) => a + w.profit, 0)) });
    $('hPlot').innerHTML = chartHTML(S.pts, mode);
    wireChart(view, mode, S, first && mode === 'day');
  };
  btns.forEach(b => b.onclick = () => go(b.dataset.range));
  const saved = store.get(RANGE_KEY);
  go(RANGES.some(r => r[0] === saved) ? saved : 'day', true);
}

export default {
  async render(view) {
    view.innerHTML = `<div class="skel-home" aria-busy="true" aria-label="${t('Loading')}"><div class="skel hero-skel"></div><div class="skel"></div></div>`;
    let d;
    try { d = await load(); }
    catch {
      view.innerHTML = `<section class="card placeholder">${icon('chart')}<h2>${t('Could not load summary')}</h2>
        <p>${t('Check your internet connection and try again.')}</p><button class="btn primary" id="retry" type="button">${t('Try again')}</button></section>`;
      $('retry').onclick = () => this.render(view);
      return;
    }
    const { all, today, yesterday, week, tx, stock, fcAlerts, fcAll, outlets } = d;
    const attnCount = stock === null ? 0 : stock.length + fcAlerts.length;
    const margin = today.sales ? today.profit / today.sales * 100 : null;
    const avgBill = today.count ? today.sales / today.count : null;
    const fcLocked = session.isAdminUp && !isPro();
    const showFc = fcAll !== null || fcLocked;
    const C = 2 * Math.PI * 28;   // lilitan gelang food cost
    const fcPct = fcAll?.pct;

    view.innerHTML = `
      <div class="h-actions"><a class="btn primary" href="#/rekod?t=keyin">${icon('plus-box')}${t('Key in transaction')}</a></div>

      <section class="h-bento${showFc ? '' : ' no-fc'}" aria-label="${t('Today at a glance')}">
        <div class="h-tile h-hero">
          <div class="h-top">
            <div>
              <p class="h-lbl">${icon('chart')}<span id="hLbl">${t('Net profit today')}</span> <span class="info" title="${t('Sales + other income − operating expenses. Owner money, loans, tax and asset purchases are not included.')}">i</span></p>
              <p class="h-big ${today.profit < 0 ? 'neg' : ''}" id="hBig">${money(today.profit)}</p>
              <div class="h-meta" id="hMeta">${badge(change(today.profit, yesterday.profit))}${yesterday.profit ? `<span>${t('vs yesterday ({amt})', { amt: esc(rm(yesterday.profit)) })}</span>` : ''}</div>
            </div>
            <div class="h-goal" id="hGoal">${goalHTML(margin, t('No sales yet today'))}</div>
          </div>
          <div class="h-chart">
            <div class="seg h-range" role="tablist" aria-label="${t('Chart range')}">${RANGES.map(([k, v]) => `<button type="button" role="tab" class="seg-opt" data-range="${k}">${t(v)}</button>`).join('')}</div>
            <div class="h-readout" aria-live="polite"><span id="hRoDay">${t('Last 7 days')}</span><b id="hRoVal"></b></div>
            <div id="hPlot"></div>
          </div>
        </div>

        <a class="h-tile h-sales" href="#/laporan">
          <p class="h-lbl">${icon('download')}${t('Sales')}<span class="h-per" data-per></span></p>
          <p class="h-val" id="hSales">${money(today.sales)}</p>
          <div class="h-foot" id="hSalesFoot">${badge(change(today.sales, yesterday.sales))}${mini(week.map(w => w.sales))}</div>
        </a>
        <a class="h-tile h-exp" href="#/laporan">
          <p class="h-lbl">${icon('receipt')}${t('Expenses')}<span class="h-per" data-per></span></p>
          <p class="h-val" id="hExp">${money(today.out)}</p>
          <div class="h-foot" id="hExpFoot">${badge(change(today.out, yesterday.out), false)}${mini(week.map(w => w.out), true)}</div>
        </a>
        <a class="h-tile h-tx" href="#/rekod?t=sejarah">
          <p class="h-lbl">${icon('history')}${t('Transactions')}<span class="h-per" data-per></span></p>
          <p class="h-val" id="hTx"><span data-count="${today.count}" data-fmt="int">${today.count}</span></p>
          <div class="h-foot" id="hTxFoot"><span class="chg flat">${today.count - yesterday.count >= 0 ? '+' : '−'}${Math.abs(today.count - yesterday.count)} ${t('vs yesterday')}</span>${mini(week.map(w => w.count))}</div>
          <p class="h-note">${t('Average bill')} <b id="hAvg">${avgBill === null ? '–' : esc(rm(avgBill))}</b></p>
        </a>
        ${fcLocked ? `<a class="h-tile h-fc h-locked" href="#/pakej">
          <p class="h-lbl">${icon('cart')}${t('Food cost · 7 days')}</p>
          <p class="h-note">${t('See your food cost % and which menu makes money.')}</p>
          <span class="chg flat" style="align-self:flex-start">${icon('lock')} ${t('Pro · RM {n}/month', { n: PLANS.pro.price })}</span>
        </a>` : showFc ? `<a class="h-tile h-fc" href="#/foodcost">
          <p class="h-lbl">${icon('cart')}${t('Food cost · 7 days')}</p>
          <div class="h-ring-row">
            <svg class="h-ring${fcPct > FC_LIMIT ? ' over' : ''}" viewBox="0 0 70 70" aria-hidden="true">
              <circle class="track" cx="35" cy="35" r="28"/>
              <circle class="prog" cx="35" cy="35" r="28" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}" data-to="${fcPct == null ? C.toFixed(1) : (C * (1 - Math.min(fcPct, 100) / 100)).toFixed(1)}"/>
              <circle class="limit" cx="35" cy="35" r="28" stroke-dasharray="1.4 ${(C - 1.4).toFixed(1)}" stroke-dashoffset="${(-C * FC_LIMIT / 100).toFixed(1)}"/>
            </svg>
            <div class="h-ring-txt"><b class="num">${fcPct == null ? '–' : fcPct.toFixed(1) + '%'}</b><span>${t('Guide {n}%', { n: FC_LIMIT })}</span>
              ${fcPct == null ? `<span class="chg flat">${t('No data')}</span>` : fcPct > FC_LIMIT ? `<span class="chg bad">${t('Above guide')}</span>` : `<span class="chg good">${t('On track')}</span>`}</div>
          </div>
          ${fcAll.worst ? `<p class="h-note">${t('Highest:')} <b>${esc(outletName(fcAll.worst.id))} ${fcAll.worst.pct.toFixed(1)}%</b></p>` : ''}
        </a>` : ''}
      </section>

      <div class="home-grid">
        <div class="h-col">
        <section class="panel">
          <div class="ph"><h2>${t('Needs attention')}</h2><span class="sub">${attnCount ? t('{n} items', { n: attnCount }) : ''}</span></div>
          <ul class="rows alerts">${attentionHTML(stock, fcAlerts)}</ul>
          ${stock && stock.length ? `<div class="panel-foot"><span>${t('{n} stock items to restock', { n: stock.length })}</span><a href="#/stok">${t('Open Stock →')}</a></div>` : ''}
        </section>
        ${session.outletId === ALL_OUTLETS && outlets.length > 1 ? outletHTML(outlets) : ''}
        </div>

        <section class="panel">
          <div class="ph"><h2>${t('Recent transactions')}</h2><span class="sub">${t('Today')}</span></div>
          <ul class="rows">${txHTML(tx)}</ul>
          <div class="panel-foot"><span>${tx && tx.length ? t('{a} of {b} today', { a: tx.length, b: today.count }) : ''}</span><a href="#/rekod?t=sejarah">${t('View all →')}</a></div>
        </section>
      </div>

      <nav class="quick" aria-label="${t('Shortcuts')}">
        <a href="#/laporan">${icon('chart')}${t('Full report')}</a>
        ${session.isAdminUp ? `<a href="#/pnl">${icon('receipt')}${t('Profit &amp; Loss (Form B)')}</a><a href="#/foodcost">${icon('cart')}${t('Food Cost')}</a>` : ''}
        <a href="#/rekod?t=sejarah">${icon('history')}${t('Transaction history')}</a>
      </nav>`;

    countUp(view);
    setupRange(view, all);
    requestAnimationFrame(() => view.querySelectorAll('.h-ring .prog').forEach(c => c.setAttribute('stroke-dashoffset', c.dataset.to)));
  }
};
