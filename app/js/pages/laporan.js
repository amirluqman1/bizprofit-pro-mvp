// Report ikut tempoh. Satu butang kalendar buka panel: pilihan cepat (hari ini, minggu ini,
// bulan lepas, ...) atau Custom (dari tarikh – hingga tarikh). ‹ › anjak ke tempoh sebelum/seterusnya. Owner, admin & manager sahaja.
// Ringkasan profit + perbandingan tempoh sebelum, sorotan, graf masuk/keluar,
// prestasi outlet, perbelanjaan ikut kategori, jualan ikut kaedah bayaran, kongsi ringkasan.
import { $, esc, icon, toast } from '../ui.js';
import { sb, session, ALL_OUTLETS, outletName } from '../session.js';
import { rm, todayKL, addDays, endOfMonth, MONTHS, dateRange, dateShort, dayName, niceScale, shortNum } from '../format.js';
import { isPro, freeHistoryStart } from '../plan.js';
import { t, locale } from '../i18n.js';
import { parseSessionRef } from '../tutupsesi.js';

const PERIODS = { harian: 'Daily', mingguan: 'Weekly', bulanan: 'Monthly', tahunan: 'Yearly', julat: 'Custom' };
// Pilihan cepat dalam panel kalendar. pro: perlu pakej Pro.
const PRESETS = [
  { k: 'today', label: 'Today', period: 'harian', date: t => t },
  { k: 'yesterday', label: 'Yesterday', period: 'harian', date: t => addDays(t, -1) },
  { k: 'thisweek', label: 'This week', period: 'mingguan', date: t => t },
  { k: 'lastweek', label: 'Last week', period: 'mingguan', date: t => addDays(t, -7), pro: true },
  { k: 'thismonth', label: 'This month', period: 'bulanan', date: t => t, pro: true },
  { k: 'lastmonth', label: 'Last month', period: 'bulanan', date: t => shiftDate('bulanan', t, -1), pro: true },
  { k: 'thisyear', label: 'This year', period: 'tahunan', date: t => t, pro: true },
  { k: 'lastyear', label: 'Last year', period: 'tahunan', date: t => shiftDate('tahunan', t, -1), pro: true }
];
const PAGE = 1000;
const FC_GOOD = 35;
const COLORS = 6;    // --c1..--c6 dalam CSS

// Kekal semasa tukar halaman/outlet.
const state = { period: 'harian', date: null, from: null, to: null };   // from/to: tempoh Custom
let version = 0;
let catInfo = null;  // Map "type|name" -> { counts_in_profit, is_sales }
window.addEventListener('bp:categories', () => { catInfo = null; });   // kategori diurus (Fasa 31): muat semula

function shiftDate(period, iso, dir) {
  if (period === 'harian') return addDays(iso, dir);
  if (period === 'mingguan') return addDays(iso, 7 * dir);
  const [y, m, d] = iso.split('-').map(Number);
  if (period === 'tahunan') return `${y + dir}-${String(m).padStart(2, '0')}-${String(Math.min(d, 28)).padStart(2, '0')}`;
  const t = new Date(Date.UTC(y, m - 1 + dir, 1));
  const first = t.toISOString().slice(0, 10);
  const last = Number(endOfMonth(first).slice(-2));
  return first.slice(0, 8) + String(Math.min(d, last)).padStart(2, '0');
}

function buildPeriod(period, date) {
  let from = date, to = date, groups = [];
  const year = date.slice(0, 4);
  if (period === 'tahunan') {
    from = `${year}-01-01`; to = `${year}-12-31`;
    groups = MONTHS.map((label, i) => {
      const s = `${year}-${String(i + 1).padStart(2, '0')}-01`;
      return { label, from: s, to: endOfMonth(s) };
    });
  } else if (period === 'bulanan') {
    from = date.slice(0, 7) + '-01'; to = endOfMonth(from);
    const last = Number(to.slice(-2));
    for (let d = 1; d <= last; d += 7) {
      const e = Math.min(d + 6, last);
      groups.push({ label: d === e ? String(d) : `${d}–${e}`, from: addDays(from, d - 1), to: addDays(from, e - 1) });
    }
  } else {
    if (period === 'mingguan') {
      const dow = new Date(date + 'T00:00:00Z').getUTCDay();
      from = addDays(date, -((dow + 6) % 7)); to = addDays(from, 6);   // Isnin – Ahad
    }
    const start = period === 'harian' ? addDays(date, -6) : from;
    groups = Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); return { label: d.slice(-2), from: d, to: d }; });
  }
  return { from, to, groups };
}

const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5) + 1;

// Tempoh Custom: graf ikut hari (≤ 31 hari), minggu (≤ 4 bulan), bulan (≤ 3 tahun), atau tahun.
function buildCustom(from, to) {
  const n = daysBetween(from, to);
  const groups = [];
  if (n <= 31) {
    for (let d = from; d <= to; d = addDays(d, 1)) groups.push({ label: d.slice(-2), from: d, to: d });
  } else if (n <= 124) {
    for (let d = from; d <= to; d = addDays(d, 7)) {
      const e = addDays(d, 6) < to ? addDays(d, 6) : to;
      groups.push({ label: dateShort(d).replace(' ', '\u00a0'), from: d, to: e });
    }
  } else if (n <= 1096) {
    for (let d = from; d <= to;) {
      const e = endOfMonth(d) < to ? endOfMonth(d) : to;
      groups.push({ label: MONTHS[Number(d.slice(5, 7)) - 1] + (from.slice(0, 4) !== to.slice(0, 4) ? '\u00a0' + d.slice(2, 4) : ''), from: d, to: e });
      d = addDays(e, 1);
    }
  } else {
    for (let d = from; d <= to;) {
      const e = d.slice(0, 4) + '-12-31' < to ? d.slice(0, 4) + '-12-31' : to;
      groups.push({ label: d.slice(0, 4), from: d, to: e });
      d = addDays(e, 1);
    }
  }
  return { from, to, groups };
}

function periodLabel(period, date) {
  const { from, to } = buildPeriod(period, date);
  if (period === 'tahunan') return from.slice(0, 4);
  if (period === 'bulanan') return new Date(from + 'T00:00:00').toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  if (period === 'mingguan') return `${dateShort(from)} – ${dateShort(to)}`;
  return new Date(date + 'T00:00:00').toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

const forOutlet = q => (session.outletId !== ALL_OUTLETS ? q.eq('outlet_id', session.outletId) : q);

async function fetchAll(make) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await make().range(offset, offset + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}
const fetchSummary = (from, to) => fetchAll(() => forOutlet(sb.from('daily_summary')
  .select('transaction_date,outlet_id,money_in,money_out,profit,bil_transaksi,sales')
  .gte('transaction_date', from).lte('transaction_date', to).order('transaction_date').order('outlet_id')));
const fetchTx = (from, to) => fetchAll(() => forOutlet(sb.from('transactions')
  .select('id,transaction_date,type,category,amount,payment_method,description,reference_no')
  .gte('transaction_date', from).lte('transaction_date', to).order('id')));

async function loadCategories() {
  if (catInfo) return catInfo;
  const { data, error } = await sb.from('categories').select('name,type,counts_in_profit,is_sales');
  if (error) throw error;
  catInfo = new Map((data || []).map(c => [c.type + '|' + c.name, c]));
  return catInfo;
}

// Jumlah dalam sen supaya tiada ralat pecahan.
function totals(rows) {
  const s = k => rows.reduce((t, r) => t + Math.round(Number(r[k]) * 100), 0);
  return { sales: s('sales'), moneyIn: s('money_in'), out: s('money_out'), profit: s('profit'),
    count: rows.reduce((t, r) => t + Number(r.bil_transaksi), 0) };
}

const pctChange = (now, before) => (before ? (now - before) / Math.abs(before) * 100 : null);
function chip(pct, higherIsGood = true) {
  if (pct === null || !Number.isFinite(pct)) return '';
  const up = pct >= 0;
  return `<em class="chg ${up === higherIsGood ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%</em>`;
}
const rmSen = c => rm(c / 100);
const perOutletProfit = rows => {
  const m = new Map();
  rows.forEach(r => m.set(r.outlet_id, (m.get(r.outlet_id) || 0) + Math.round(Number(r.profit) * 100)));
  return m;
};

function chartHTML(groups, rows, today) {
  const vals = groups.map(g => {
    const tt = totals(rows.filter(r => r.transaction_date >= g.from && r.transaction_date <= g.to));
    return { ...g, inn: tt.moneyIn, out: tt.out, future: g.from > today };
  });
  // Skala ikut nombor bulat (0, 1k, 2k...) supaya garisan paksi sejajar dengan bar.
  const sc = niceScale(0, Math.max(1, ...vals.flatMap(v => [v.inn, v.out])) / 100);
  const max = sc.hi * 100;
  const axis = `<div class="bar-yax" aria-hidden="true">${sc.ticks.map(v => `<span style="bottom:${(v / sc.hi * 100).toFixed(2)}%">${shortNum(v)}</span>`).join('')}</div>
    <div class="bar-grid" aria-hidden="true">${sc.ticks.map(v => `<i class="${v === 0 ? 'zero' : ''}" style="bottom:${(v / sc.hi * 100).toFixed(2)}%"></i>`).join('')}</div>`;
  const bars = vals.map((v, i) => {
    const text = v.future ? `${dateRange(v.from, v.to)} · ${t('No data yet')}`
      : `${dateRange(v.from, v.to)} · ${t('In')} ${rmSen(v.inn)} · ${t('Out')} ${rmSen(v.out)} · ${t('Profit')} ${rmSen(v.inn - v.out)}`;
    return `<button class="bar-group" type="button" data-i="${i}" data-text="${esc(text)}" aria-label="${esc(text)}">
      <span class="bars" aria-hidden="true"><span class="bar in" style="height:${v.inn / max * 100}%"></span><span class="bar out" style="height:${v.out / max * 100}%"></span></span>
      <span class="bar-label">${esc(v.label)}</span></button>`;
  }).join('');
  return `<div class="bar-plot">${axis}<div class="bar-chart" id="repChart" style="--groups:${groups.length}">${bars}</div></div>`;
}

// Nama kategori/kaedah bayaran ialah data pengguna (boleh diubah di Menu → Kategori) dan dipapar seperti di Rekod: JANGAN diterjemah
// (dulu t(n) hanya menukar "Ingredients" → "Bahan" kerana kebetulan ada kunci itu, jadi senarai bercampur BM/English). Hanya "Others" ialah teks app.
function breakdownHTML(items, total, empty) {
  if (!total) return `<p class="loading-line">${t(empty)}</p>`;
  const top = items.slice(0, COLORS - 1);
  const rest = items.slice(COLORS - 1).reduce((t, [, v]) => t + v, 0);
  if (rest) top.push(['Others', rest]);
  return `<div class="stackbar" aria-hidden="true">${top.map(([, v], i) => `<i style="width:${(v / total * 100).toFixed(2)}%;background:var(--c${i + 1})"></i>`).join('')}</div>
    <ul class="rows brk">${top.map(([n, v], i) => `<li><span class="dot" style="background:var(--c${i + 1})"></span><div class="t">${esc(n === 'Others' ? t(n) : n)}</div><span class="amt">${rmSen(v)}</span><span class="pct">${(v / total * 100).toFixed(1)}%</span></li>`).join('')}</ul>`;
}

// Ringkasan jualan harian ikut syif (format WhatsApp kedai), contoh:
//   15/11/2026 (AHAD)
//   SALE SIANG RM820.90
//   • QR RM628.90
//   • CASH RM182
//   ...
//   TOTAL SALE RM1992.80
// Hanya untuk SATU outlet yang staffnya tulis "pagi"/"siang"/"malam" dalam keterangan jualan.
// Selain itu pulangkan null (guna ringkasan biasa).
const HARI = ['AHAD', 'ISNIN', 'SELASA', 'RABU', 'KHAMIS', 'JUMAAT', 'SABTU'];
const PAY_LABEL = { 'DuitNow QR': 'QR', Cash: 'CASH', Card: 'CARD', 'E-wallet': 'E-WALLET', 'Bank Transfer': 'TRANSFER', Other: 'LAIN' };
const PAY_ORDER = ['QR', 'CASH'];
// Sesi jualan: rujukan Tutup sesi (reference_no) dahulu, kemudian perkataan dalam description.
const shiftOf = r => {
  const ref = parseSessionRef(r.reference_no);
  if (ref) return ref.session;   // SIANG / MALAM / HARI (sesi sehari penuh)
  const t = (r.description || '').toLowerCase();
  return /\bmalam\b/.test(t) ? 'MALAM' : /\b(pagi|siang)\b/.test(t) ? 'SIANG' : null;
};
const waRm = c => 'RM' + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));   // ikut gaya kedai: tiada koma, buang .00
function shiftSalesText(saleRows, from, upTo, allRows = []) {
  if (session.outletId === ALL_OUTLETS || !saleRows.some(r => shiftOf(r) || parseSessionRef(r.reference_no))) return null;
  const byId = new Map(allRows.map(r => [String(r.id), r]));
  const lines = [`*${outletName().toUpperCase()}*`];
  for (let d = from; d <= upTo; d = addDays(d, 1)) {
    const [y, m, dd] = d.split('-');
    lines.push(`${dd}/${m}/${y} (${HARI[new Date(d + 'T00:00:00Z').getUTCDay()]})`);
    const dayRows = saleRows.filter(r => r.transaction_date === d);
    if (!dayRows.length) { lines.push('TIADA JUALAN DIREKOD', '----------------------'); continue; }
    let dayTotal = 0;
    for (const shift of ['SIANG', 'MALAM', 'HARI', null]) {
      const rs = dayRows.filter(r => shiftOf(r) === shift);
      if (!rs.length) continue;
      const byPay = new Map();
      rs.forEach(r => { const k = PAY_LABEL[r.payment_method] || (r.payment_method || 'LAIN').toUpperCase(); byPay.set(k, (byPay.get(k) || 0) + Math.round(Number(r.amount) * 100)); });
      const sum = [...byPay.values()].reduce((a, b) => a + b, 0);
      dayTotal += sum;
      // Tutup sesi: belanja yang dibayar dari laci ditolak dari CASH (jadi baki bersih laci, boleh negatif)
      // dan disenarai sebagai baris sendiri (cth. AIS), sama macam laporan WhatsApp kedai.
      const drawer = new Map();   // label → sen
      const seen = new Set(), counted = new Set();
      const addSpend = x => {
        if (!x || counted.has(String(x.id))) return;   // dipadam / di luar tempoh / sudah dikira: abaikan
        counted.add(String(x.id));
        const lbl = (x.description || x.category || 'BELANJA').toUpperCase();
        drawer.set(lbl, (drawer.get(lbl) || 0) + Math.round(Number(x.amount) * 100));
      };
      let isSession = false;
      rs.forEach(r => {
        const ref = parseSessionRef(r.reference_no);
        if (!ref) return;
        isSession = true;
        const key = r.reference_no;
        if (seen.has(key)) return;
        seen.add(key);
        ref.ids.forEach(id => addSpend(byId.get(id)));
        if (ref.other) drawer.set('BELANJA LACI', (drawer.get('BELANJA LACI') || 0) + ref.other);
      });
      // Belanja yang ditambah terus dalam borang Tutup sesi (Money out, reference_no SESI-<sesi>).
      if (isSession) allRows.filter(x => x.type === 'Out' && x.transaction_date === d).forEach(x => {
        const ref = parseSessionRef(x.reference_no);
        if (ref && ref.session === shift) addSpend(x);
      });
      const drawerTotal = [...drawer.values()].reduce((a, b) => a + b, 0);
      if (drawerTotal) byPay.set('CASH', (byPay.get('CASH') || 0) - drawerTotal);
      // Sesi sehari penuh: "SALE" sahaja (tiada siang/malam). Jualan tanpa sesi: "SALE LAIN".
      lines.push(`${shift === 'HARI' ? 'SALE' : `SALE ${shift || 'LAIN'}`} ${waRm(sum)}`);
      [...byPay].sort((a, b) => (PAY_ORDER.indexOf(a[0]) + 1 || 9) - (PAY_ORDER.indexOf(b[0]) + 1 || 9))
        .forEach(([k, v]) => lines.push(`• ${k} ${waRm(v)}`));
      drawer.forEach((v, k) => lines.push(`• ${k} ${waRm(v)}`));
    }
    lines.push(`TOTAL SALE ${waRm(dayTotal)}`, '----------------------');
  }
  return lines.join('\n');
}

const groupSum = (rows, keyFn) => {
  const m = new Map();
  rows.forEach(r => { const k = keyFn(r); m.set(k, (m.get(k) || 0) + Math.round(Number(r.amount) * 100)); });
  return [...m].sort((a, b) => b[1] - a[1]);
};

export default {
  render(view) {
    const today = todayKL();
    state.date = state.date || today;
    // Pakej Percuma: harian (bulan lepas + bulan ini) dan minggu ini sahaja; bulanan/tahunan perlu Pro.
    const pro = isPro();
    const minDate = pro ? '2000-01-01' : freeHistoryStart();
    const locked = k => !pro && (k === 'bulanan' || k === 'tahunan');
    if (locked(state.period)) state.period = 'harian';
    if (!pro && state.date < minDate) state.date = today;
    if (!pro && state.period === 'mingguan') state.date = today;
    // Custom: lalai awal bulan ini hingga hari ini; Percuma terhad dari 1hb bulan lepas.
    const clampDay = d => (d > today ? today : d < minDate ? minDate : d);
    state.to = clampDay(state.to || today);
    state.from = clampDay(state.from || today.slice(0, 8) + '01');
    if (state.from > state.to) [state.from, state.to] = [state.to, state.from];
    const presetLocked = p => !pro && p.pro;

    view.innerHTML = `
      <div class="rep-controls">
        <div class="datenav">
          <button type="button" id="repPrev" aria-label="${t('Previous period')}">‹</button>
          <button type="button" class="rep-pick" id="repPick" aria-haspopup="dialog">${icon('calendar')}<span id="repLabel"></span><span class="rep-chev" aria-hidden="true">▾</span></button>
          <button type="button" id="repNext" aria-label="${t('Next period')}">›</button>
        </div>
        <button class="share-btn" type="button" id="repShare">${icon('link')}${t('Share summary')}</button>
        ${session.isAdminUp ? `<a class="share-btn" href="#/pnl">${icon('receipt')}P&amp;L (Form B)</a>` : ''}
      </div>
      <div id="repBody" class="stack"><p class="loading-line">${t('Loading…')}</p></div>
      <dialog id="repDlg" class="range-dialog" aria-labelledby="repDlgTitle"><div class="stack">
        <h2 id="repDlgTitle">${t('Choose period')}</h2>
        <div class="preset-grid">${PRESETS.map(p => `<button type="button" class="preset" data-preset="${p.k}">${presetLocked(p) ? `<span class="seg-lock" aria-hidden="true">${icon('lock')}</span>` : ''}${t(p.label)}${presetLocked(p) ? '<span class="sr-only"> (Pro)</span>' : ''}</button>`).join('')}</div>
        <div class="custom-range">
          <p class="custom-lbl">${t('Custom range')}${pro ? '' : ` <span class="muted-inline">(${t('last month &amp; this month')})</span>`}</p>
          <div class="two">
            <label class="field">${t('From')}<input id="repFrom" type="date" min="${minDate}"></label>
            <label class="field">${t('To')}<input id="repTo" type="date" min="${minDate}"></label>
          </div>
        </div>
        <div class="dialog-actions">
          <button class="btn ghost" type="button" id="repCancel">${t('Cancel')}</button>
          <button class="btn primary" type="button" id="repApply">${t('Show custom range')}</button>
        </div>
      </div></dialog>`;

    const isPreset = p => state.period === p.period && state.period !== 'julat'
      && buildPeriod(p.period, p.date(today)).from === buildPeriod(state.period, state.date).from;
    const syncControls = () => {
      const custom = state.period === 'julat';
      if (custom) {
        $('repLabel').textContent = state.from === state.to ? periodLabel('harian', state.from) : dateRange(state.from, state.to);
        const n = daysBetween(state.from, state.to);
        $('repNext').disabled = state.to >= today;
        $('repPrev').disabled = addDays(state.from, -n) < minDate;
      } else {
        const hit = PRESETS.find(isPreset);
        $('repLabel').textContent = hit ? `${t(hit.label)} · ${periodLabel(state.period, state.date)}` : periodLabel(state.period, state.date);
        $('repNext').disabled = buildPeriod(state.period, state.date).to >= today;
        $('repPrev').disabled = !pro && (state.period === 'mingguan' || shiftDate(state.period, state.date, -1) < minDate);
      }
    };

    let shareText = '';

    // Tempoh dipaparkan: seluruh tempoh, atau satu bar graf yang ditekan (fokus). Semua bahagian Report ikut fokus.
    let ctx = null;          // { from, to, upTo, groups, rows, custom }
    let focusVersion = 0;

    async function show() {
      const v = ++version;
      syncControls();
      const custom = state.period === 'julat';
      const { from, to, groups } = custom ? buildCustom(state.from, state.to) : buildPeriod(state.period, state.date);
      const upTo = to < today ? to : today;                 // tempoh berjalan: banding hari yang sama
      $('repBody').innerHTML = `<p class="loading-line">${t('Loading…')}</p>`;
      shareText = '';
      ctx = null;

      let rows;
      try {
        const chartFrom = groups[0].from < from ? groups[0].from : from;
        [rows] = await Promise.all([fetchSummary(chartFrom, to > groups.at(-1).to ? to : groups.at(-1).to), loadCategories()]);
      } catch {
        if (v !== version) return;
        $('repBody').innerHTML = `<section class="card placeholder"><h2>${t('Could not load report')}</h2><p>${t('Check your internet and try again.')}</p></section>`;
        return;
      }
      if (v !== version) return;   // pengguna dah tukar tempoh
      ctx = { from, to, upTo, groups, rows, custom };

      $('repBody').innerHTML = `
        <div class="rep-focus" id="repFocus" hidden></div>
        <section class="insights" id="repIns" aria-label="${t('Highlights')}"></section>
        <div class="rep-grid">
          <section class="panel" id="repSum"></section>
          <section class="panel">
            <div class="ph"><div><h2>${t('Money in &amp; out')}</h2><div class="sub">${t('Tap a bar to see that period in the whole report')}</div></div>
              <span class="legend"><i class="in"></i>${t('In')} <i class="out"></i>${t('Out')}</span></div>
            <div class="chart-wrap">
              ${rows.length ? `${chartHTML(groups, rows, today)}
              <p class="rep-detail" id="repDetail" role="status"></p>
              <div class="seg-legs" id="repSegLeg"></div>` : `<p class="loading-line">${t('No transactions for this period.')}</p>`}
            </div>
          </section>
        </div>
        <div id="repOutlets"></div>
        <div class="rep-grid-2" id="repBrk"></div>`;

      if (rows.length) {
        const chart = $('repChart');
        chart.onclick = e => {
          const b = e.target.closest('.bar-group'); if (!b) return;
          const g = groups[Number(b.dataset.i)];
          if (g.from > today) { $('repDetail').textContent = b.dataset.text; return; }   // hari depan: tiada data
          // Tekan bar yang sama sekali lagi = kembali ke seluruh tempoh (kecuali Harian: tempoh = satu bar).
          const again = b.getAttribute('aria-pressed') === 'true';
          if (again && !isWhole(g)) { focusOn(null); return; }
          focusOn(isWhole(g) ? null : Number(b.dataset.i));
        };
      }
      // Harian: bar hari dipilih ditanda (tempoh = hari itu). Lain-lain: seluruh tempoh, tiada bar ditanda.
      focusOn(null, v);
      if (rows.length) segmentChart(v);
    }
    const isWhole = g => ctx && g.from === ctx.from && g.to === ctx.to;

    // Pecahan warna dalam bar (paparan sahaja, tinggi bar tak berubah): Masuk (hijau) ikut kaedah bayaran, Keluar (biru) ikut kategori belanja.
    // Dimuat SELEPAS carta dipapar; gagal = carta kekal bar biasa. Hanya transaksi yang dikira dalam profit (sama dengan daily_summary).
    async function segmentChart(v) {
      const { groups } = ctx;
      let tx, cats;
      try {
        const hi = groups.at(-1).to < today ? groups.at(-1).to : today;
        [tx, cats] = await Promise.all([fetchTx(groups[0].from, hi), loadCategories()]);
      } catch { return; }
      if (v !== version || !$('repChart')) return;
      const ramps = { in: ['#9BF5C4', '#0F7A5C', '#C8E65C', '#26B5B0', '#4B6B5F'], out: ['#C9D2FF', '#3F4FC0', '#B08CFF', '#5EB4F5', '#6B7396'] };
      const keyOf = { in: r => r.payment_method || t('Not set'), out: r => r.category };
      const per = groups.map(() => ({ in: new Map(), out: new Map() }));
      const glob = { in: new Map(), out: new Map() };
      for (const r of tx) {
        const k = r.type === 'In' ? 'in' : r.type === 'Out' ? 'out' : null;
        if (!k || !cats.get(r.type + '|' + r.category)?.counts_in_profit) continue;
        const gi = groups.findIndex(g => r.transaction_date >= g.from && r.transaction_date <= g.to);
        if (gi < 0) continue;
        const name = keyOf[k](r), c = Math.round(Number(r.amount) * 100);
        per[gi][k].set(name, (per[gi][k].get(name) || 0) + c);
        glob[k].set(name, (glob[k].get(name) || 0) + c);
      }
      // Warna ikut nama (sama di semua bar): 4 terbesar seluruh carta, selebihnya "Others".
      const color = { in: new Map(), out: new Map() }, legend = {};
      for (const k of ['in', 'out']) {
        const top = [...glob[k]].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n);
        top.forEach((n, i) => color[k].set(n, ramps[k][i]));
        legend[k] = [...top.map((n, i) => [n, ramps[k][i]]), ...(glob[k].size > 4 ? [[t('Others'), ramps[k][4]]] : [])];
      }
      const chart = $('repChart');
      groups.forEach((g, gi) => {
        const b = chart.children[gi]; if (!b) return;
        const notes = [];
        for (const k of ['in', 'out']) {
          const m = per[gi][k], tot = [...m.values()].reduce((a, x) => a + x, 0);
          if (!tot) continue;
          const parts = new Map();
          for (const [n, c] of m) { const key = color[k].has(n) ? n : t('Others'); parts.set(key, (parts.get(key) || 0) + c); }
          const list = [...parts].sort((a, b2) => b2[1] - a[1]);
          let acc = 0;
          const stops = list.map(([n, c]) => { const col = color[k].get(n) || ramps[k][4], s0 = acc / tot * 100; acc += c; return `${col} ${s0.toFixed(2)}% ${(acc / tot * 100).toFixed(2)}%`; });
          const bar = b.querySelector(k === 'in' ? '.bar.in' : '.bar.out');
          if (bar) { bar.style.background = `linear-gradient(to top, ${stops.join(', ')})`; bar.classList.add('seg'); }
          notes.push(`${t(k === 'in' ? 'In' : 'Out')}: ${list.map(([n, c]) => `${n} ${(c / tot * 100).toFixed(0)}%`).join(', ')}`);
        }
        if (notes.length && !b.dataset.text.includes(' — ')) b.dataset.text += ' — ' + notes.join(' · ');
      });
      const pressed = chart.querySelector('.bar-group[aria-pressed="true"]');
      if ($('repDetail') && pressed) $('repDetail').textContent = pressed.dataset.text;
      const leg = (k, label) => legend[k].length ? `<div class="seg-leg"><b>${esc(label)}</b>${legend[k].map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>` : '';
      $('repSegLeg').innerHTML = leg('in', t('In')) + leg('out', t('Out'));
    }

    // Paparkan Report untuk fokus i (indeks bar) atau null (seluruh tempoh).
    async function focusOn(i, v = version) {
      if (!ctx) return;
      const fv = ++focusVersion;
      const { groups, rows } = ctx;
      const g = i == null ? null : groups[i];
      const from = g ? g.from : ctx.from, to = g ? g.to : ctx.to;
      const upTo = to < today ? to : today;
      // Perbandingan: seluruh tempoh = tempoh sebelum (cara asal). Bar: bulan penuh = bulan sebelum; lain = sama panjang tepat sebelum.
      const fullMonth = from.slice(-2) === '01' && to === endOfMonth(from);
      let prevFrom, prevTo, prevName;
      const n = daysBetween(from, upTo);
      if (!g && !ctx.custom) {
        prevFrom = shiftDate(state.period, from, -1); prevTo = shiftDate(state.period, upTo, -1);
        prevName = t(state.period === 'harian' ? 'previous day' : state.period === 'mingguan' ? 'previous week' : state.period === 'bulanan' ? 'previous month' : 'previous year');
      } else if (g && fullMonth) {
        prevFrom = shiftDate('bulanan', from, -1); prevTo = shiftDate('bulanan', upTo, -1); prevName = t('previous month');
      } else {
        const len = g ? daysBetween(from, to) : daysBetween(from, to);
        prevFrom = addDays(from, -len); prevTo = addDays(from, -1);
        if (g) prevTo = addDays(prevFrom, n - 1);   // bar berjalan (minggu/bulan ini): banding bilangan hari yang sama
        prevName = len === 1 ? t('previous day') : t('previous {n} days', { n: len });
      }

      // Tanda bar + baris butiran + jalur fokus
      const chart = $('repChart');
      if (chart) {
        const pressed = g ? i : groups.findIndex(isWhole);
        chart.querySelectorAll('.bar-group').forEach((b, k) => b.setAttribute('aria-pressed', String(k === pressed)));
        $('repDetail').textContent = pressed >= 0 ? chart.children[pressed].dataset.text : '';
      }
      const focusBox = $('repFocus');
      const wholeLabel = ctx.custom ? (ctx.from === ctx.to ? periodLabel('harian', ctx.from) : dateRange(ctx.from, ctx.to)) : periodLabel(state.period, state.date);
      focusBox.hidden = !g;
      focusBox.innerHTML = g ? `<span>${icon('chart')}${t('Showing {x}', { x: `<b>${esc(from === to ? `${dayName(from)}, ${dateShort(from)}` : dateRange(from, to))}</b>` })}</span>
        <button type="button" class="btn ghost" id="repWhole">${t('Back to {x}', { x: esc(wholeLabel) })}</button>` : '';
      if (g) $('repWhole').onclick = () => focusOn(null);
      ['repIns', 'repSum', 'repOutlets', 'repBrk'].forEach(id => $(id).classList.add('rep-loading'));

      let prevRows, tx, cats, fcRows;
      try {
        [prevRows, tx, cats, fcRows] = await Promise.all([
          fetchSummary(prevFrom, prevTo), fetchTx(from, upTo), loadCategories(),
          session.isAdminUp && pro
            ? fetchAll(() => forOutlet(sb.from('daily_food_cost').select('transaction_date,outlet_id,ingredients').gte('transaction_date', from).lte('transaction_date', upTo).order('transaction_date')))
            : Promise.resolve(null)
        ]);
      } catch {
        if (fv !== focusVersion || v !== version) return;
        ['repIns', 'repSum', 'repOutlets', 'repBrk'].forEach(id => $(id)?.classList.remove('rep-loading'));
        toast(t('Could not load report'), 'error');
        return;
      }
      if (fv !== focusVersion || v !== version || !$('repIns')) return;   // pengguna dah tekan bar lain / tukar tempoh
      ['repIns', 'repSum', 'repOutlets', 'repBrk'].forEach(id => $(id).classList.remove('rep-loading'));

      const inRange = rows.filter(r => r.transaction_date >= from && r.transaction_date <= to);
      const tt = totals(inRange), p = totals(prevRows);
      const other = tt.moneyIn - tt.sales, pOther = p.moneyIn - p.sales;
      const margin = tt.sales ? tt.profit / tt.sales * 100 : null;
      const ing = fcRows ? fcRows.reduce((s, r) => s + Math.round(Number(r.ingredients) * 100), 0) : null;
      const fcPct = ing != null && tt.sales ? ing / tt.sales * 100 : null;

      // Sorotan
      const byDay = new Map();
      inRange.forEach(r => {
        const d = byDay.get(r.transaction_date) || { profit: 0, sales: 0, outlets: new Map() };
        d.profit += Math.round(Number(r.profit) * 100); d.sales += Math.round(Number(r.sales) * 100);
        d.outlets.set(r.outlet_id, (d.outlets.get(r.outlet_id) || 0) + Number(r.sales));
        byDay.set(r.transaction_date, d);
      });
      const days = Math.round((new Date(upTo) - new Date(from)) / 864e5) + 1;
      const best = [...byDay].sort((a, b) => b[1].profit - a[1].profit)[0];
      const bestOutlet = best && session.outletId === ALL_OUTLETS && best[1].outlets.size > 1
        ? [...best[1].outlets].sort((a, b) => b[1] - a[1])[0][0] : null;
      const profitChg = pctChange(tt.profit, p.profit);
      const prevSpan = prevFrom === prevTo ? `${dayName(prevFrom)}, ${dateShort(prevFrom)}` : dateRange(prevFrom, prevTo);
      const bestOutletAll = [...perOutletProfit(inRange)].sort((a, b) => b[1] - a[1])[0];

      // Outlet
      const perOutlet = new Map();
      inRange.forEach(r => {
        const o = perOutlet.get(r.outlet_id) || { sales: 0, out: 0, profit: 0 };
        o.sales += Math.round(Number(r.sales) * 100); o.out += Math.round(Number(r.money_out) * 100); o.profit += Math.round(Number(r.profit) * 100);
        perOutlet.set(r.outlet_id, o);
      });
      const showOutlets = session.outletId === ALL_OUTLETS && perOutlet.size > 1;
      const outletRows = [...perOutlet].sort((a, b) => outletName(a[0]).localeCompare(outletName(b[0]), 'ms-MY'));
      const bestMargin = Math.max(...outletRows.map(([, o]) => (o.sales ? o.profit / o.sales : -Infinity)));

      // Kategori & bayaran (hanya yang dikira dalam profit / jualan)
      const info = (r, k) => cats.get(r.type + '|' + r.category)?.[k];
      const expRows = tx.filter(r => r.type === 'Out' && info(r, 'counts_in_profit'));
      const saleRows = tx.filter(r => r.type === 'In' && info(r, 'is_sales'));
      const expItems = groupSum(expRows, r => r.category);
      const payItems = groupSum(saleRows, r => r.payment_method || t('Not set'));
      const expTotal = expItems.reduce((s, [, x]) => s + x, 0);
      const payTotal = payItems.reduce((s, [, x]) => s + x, 0);
      const scope = outletName();

      $('repIns').innerHTML = `
          <div class="ins"><span class="lbl">${t('vs {x}', { x: esc(prevName) })}</span>
            ${profitChg == null ? `<span class="v">—</span><span class="s">${t('No data to compare')}</span>`
              : `<span class="v ${profitChg >= 0 ? 'up' : 'down'}">${profitChg >= 0 ? '▲' : '▼'} ${Math.abs(profitChg).toFixed(1)}% ${t('profit')}</span><span class="s">${rmSen(tt.profit)} ${t('vs')} ${rmSen(p.profit)} (${esc(prevSpan)})</span>`}</div>
          ${days === 1
            ? `<div class="ins"><span class="lbl">${t('Profit margin')}</span><span class="v num">${margin == null ? '—' : margin.toFixed(1) + '%'}</span><span class="s">${t('Profit ÷ sales')}</span></div>
          <div class="ins"><span class="lbl">${t('Best outlet')}</span>${session.outletId === ALL_OUTLETS && bestOutletAll && bestOutletAll[1] > 0
              ? `<span class="v">${esc(outletName(bestOutletAll[0]))}</span><span class="s">${t('Profit')} ${rmSen(bestOutletAll[1])}</span>`
              : `<span class="v">${esc(outletName())}</span><span class="s">${session.outletId === ALL_OUTLETS ? t('No profit yet') : t('Selected outlet only')}</span>`}</div>`
            : `<div class="ins"><span class="lbl">${t('Average daily profit')}</span><span class="v num">${rmSen(Math.round(tt.profit / days))}</span><span class="s">${t(to > today ? 'Over {n} days so far' : 'Over {n} days', { n: days })}</span></div>
          <div class="ins"><span class="lbl">${t('Best day')}</span>${best && best[1].profit > 0
            ? `<span class="v">${esc(dayName(best[0]))}, ${esc(dateShort(best[0]))}</span><span class="s">${t('Profit')} ${rmSen(best[1].profit)}${bestOutlet ? ' · ' + t('{o} led sales', { o: esc(outletName(bestOutlet)) }) : ''}</span>`
            : `<span class="v">—</span><span class="s">${t('No profitable day yet')}</span>`}</div>`}`;

      $('repSum').innerHTML = `
            <div class="ph"><h2>${t('Profit summary')}</h2><span class="sub">${esc(dateRange(from, to))}</span></div>
            <div class="stmt">
              <div class="kv"><span>${t('Sales')}</span><b>${rmSen(tt.sales)}${chip(pctChange(tt.sales, p.sales))}</b></div>
              <div class="kv"><span>${t('Other income')}</span><b>${rmSen(other)}${chip(pctChange(other, pOther))}</b></div>
              <div class="kv"><span>${t('Expenses')}</span><b class="neg">${rmSen(tt.out)}${chip(pctChange(tt.out, p.out), false)}</b></div>
              <div class="kv total"><span>${t('Profit')}</span><b class="${tt.profit < 0 ? 'neg' : ''}">${rmSen(tt.profit)}</b></div>
              <div class="stmt-meta"><span>${t('{n} transactions', { n: tt.count })}</span>${margin != null ? `<span>${t('Margin')} ${margin.toFixed(1)}%</span>` : ''}${fcPct != null ? `<span>${t('Food cost')} ${fcPct.toFixed(1)}%${fcPct > FC_GOOD ? ' ' + icon('alert', 'ic-sm') : ''}</span>` : ''}</div>
            </div>
            <p class="note-line">${icon('lock')}${t('Owner money, loans, tax and asset purchases are not counted in profit.')}</p>`;

      $('repOutlets').innerHTML = showOutlets ? `<section class="panel">
          <div class="ph"><h2>${t('Outlet performance')}</h2><span class="sub">${t('Best margin tagged')}</span></div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>${t('Outlet')}</th><th>${t('Sales')}</th><th>${t('Expenses')}</th><th>${t('Profit')}</th><th>${t('Margin')}</th></tr></thead>
            <tbody>${outletRows.map(([id, o]) => {
              const m = o.sales ? o.profit / o.sales : null;
              return `<tr><td>${esc(outletName(id))}${m != null && m === bestMargin ? `<span class="best">${t('best margin')}</span>` : ''}</td>
                <td>${esc(rmSen(o.sales).replace('RM ', ''))}</td><td>${esc(rmSen(o.out).replace('RM ', ''))}</td>
                <td class="${o.profit < 0 ? 'n' : 'p'}">${esc(rmSen(o.profit).replace('RM ', ''))}</td><td>${m == null ? '—' : (m * 100).toFixed(1) + '%'}</td></tr>`;
            }).join('')}</tbody>
            <tfoot><tr><td>${t('Total')}</td><td>${esc(rmSen(tt.sales).replace('RM ', ''))}</td><td>${esc(rmSen(tt.out).replace('RM ', ''))}</td><td class="${tt.profit < 0 ? 'n' : 'p'}">${esc(rmSen(tt.profit).replace('RM ', ''))}</td><td>${margin == null ? '—' : margin.toFixed(1) + '%'}</td></tr></tfoot>
          </table></div>
        </section>` : '';

      $('repBrk').innerHTML = `
          <section class="panel">
            <div class="ph"><h2>${t('Expenses by category')}</h2><span class="sub">${rmSen(expTotal)}</span></div>
            ${breakdownHTML(expItems, expTotal, t('No expenses for this period.'))}
          </section>
          <section class="panel">
            <div class="ph"><h2>${t('Sales by payment method')}</h2><span class="sub">${rmSen(payTotal)}</span></div>
            ${breakdownHTML(payItems, payTotal, t('No sales for this period.'))}
          </section>`;

      const periodName = g ? (from === to ? t('Daily') : fullMonth ? t('Monthly') : t('Custom')) : t(PERIODS[state.period]);
      shareText = shiftSalesText(saleRows, from, upTo, tx) || [
        `${session.business?.name || 'OutletCFO'} · ${t('{p} report', { p: periodName })}`,
        `${dateRange(from, to)} (${scope})`,
        `${t('Sales')}: ${rmSen(tt.sales)}`,
        `${t('Expenses')}: ${rmSen(tt.out)}`,
        `${t('Profit')}: ${rmSen(tt.profit)}${profitChg == null ? '' : ` (${profitChg >= 0 ? '▲' : '▼'} ${Math.abs(profitChg).toFixed(1)}% ${t('vs')} ${prevName})`}`,
        `${margin != null ? `${t('Margin')}: ${margin.toFixed(1)}% · ` : ''}${t('{n} transactions', { n: tt.count })}`
      ].join('\n');
    }

    // Panel kalendar
    const dlg = $('repDlg');
    $('repPick').addEventListener('click', () => {
      view.querySelectorAll('[data-preset]').forEach(b => {
        const on = isPreset(PRESETS.find(p => p.k === b.dataset.preset));
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      });
      $('repFrom').value = state.period === 'julat' ? state.from : buildPeriod(state.period, state.date).from;
      $('repTo').value = state.period === 'julat' ? state.to : clampDay(buildPeriod(state.period, state.date).to);
      $('repFrom').max = today; $('repTo').max = today;
      dlg.showModal();
    });
    $('repCancel').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    view.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
      const p = PRESETS.find(x => x.k === b.dataset.preset);
      if (presetLocked(p)) { dlg.close(); location.hash = '#/pakej'; return; }
      state.period = p.period; state.date = p.date(today);
      dlg.close(); show();
    }));
    $('repApply').addEventListener('click', () => {
      let f = $('repFrom').value, to = $('repTo').value;
      if (!f || !to) { toast(t('Choose both From and To dates.'), 'error'); return; }
      f = clampDay(f); to = clampDay(to);
      if (f > to) [f, to] = [to, f];                 // tersalah susun: tukar sendiri
      state.period = 'julat'; state.from = f; state.to = to;
      dlg.close(); show();
    });
    ['repFrom', 'repTo'].forEach(id => $(id).addEventListener('click', e => { try { e.target.showPicker(); } catch { /* pelayar lama */ } }));

    // ‹ › : anjak tempoh. Custom: anjak sebanyak panjang julat.
    $('repPrev').addEventListener('click', () => {
      if (state.period === 'julat') {
        const n = daysBetween(state.from, state.to);
        state.from = addDays(state.from, -n); state.to = addDays(state.to, -n);
      } else state.date = shiftDate(state.period, state.date, -1);
      show();
    });
    $('repNext').addEventListener('click', () => {
      if (state.period === 'julat') {
        const n = daysBetween(state.from, state.to);
        state.from = addDays(state.from, n); state.to = clampDay(addDays(state.to, n));
      } else {
        const next = shiftDate(state.period, state.date, 1);
        state.date = next > today ? today : next;
      }
      show();
    });
    $('repShare').addEventListener('click', async () => {
      if (!shareText) { toast(t('Report is still loading.')); return; }
      try {
        if (navigator.share) { await navigator.share({ text: shareText }); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(shareText); toast(t('Summary copied. Paste it in WhatsApp.')); }
      catch { toast(t('Could not copy on this device.'), 'error'); }
    });
    show();
    return () => { version++; };
  }
};
