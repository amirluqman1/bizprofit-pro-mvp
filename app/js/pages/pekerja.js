// Pekerja: Kehadiran harian, senarai pekerja, payroll ringkas.
// Owner: semua pekerja. Manager: pekerja outlet sendiri yang bukan peringkat pengurus.
// Semua sekatan ini dikuatkuasa di database; UI hanya menyusun paparan.
import { $, esc, icon, toast, loadJsPdf, pdfText } from '../ui.js';
import { sb, session, ALL_OUTLETS, outletName, outletCompany, weekStartDay } from '../session.js';
import { rm, todayKL, addDays, endOfMonth, dateRange, dateLong, weekStartOf } from '../format.js';
import { isPro, lockCard, proTag } from '../plan.js';
import { t, locale, getLang } from '../i18n.js';

const STATUS = { hadir: 'Present', separuh: 'Half day', cuti: 'Leave', tidak_hadir: 'Absent' };
const DAY_VALUE = { hadir: 1, separuh: 0.5, cuti: 0, tidak_hadir: 0 };
const state = { tab: 'kehadiran', date: null, from: null, to: null, preset: 'bulan_ini', payTab: null, openCard: null, payEmp: null };   // payEmp: null = senarai nama, id = satu staff, 'ALL' = semua staff   // payTab: jenis gaji dipapar di Payroll
let employees = [];
let payMethods = null;

const tabFromHash = () => {
  const m = location.hash.match(/t=(kehadiran|pekerja|gaji)/);
  return m ? m[1] : 'kehadiran';
};
const cents = n => Math.round(Number(n || 0) * 100);
const fromCents = c => c / 100;
// Bahagi dan bundar separuh ke atas secara TEPAT (integer, BigInt): sama dengan round() dalam
// payroll_calc() di database. Jangan guna float untuk gaji: 1 sen beza = bayaran ditolak.
const rdiv = (a, b) => Number((2n * BigInt(a) + BigInt(b)) / (2n * BigInt(b)));
const PAY_TYPE = { harian: ['Daily', '/day', 'Daily wage (RM)'], mingguan: ['Weekly', '/week', 'Weekly wage (RM)'], bulanan: ['Monthly', '/month', 'Monthly salary (RM)'] };   // diterjemah semasa papar
const payLabel = e => `${t(PAY_TYPE[e.pay_type][0])} ${rm(e.rate)}${t(PAY_TYPE[e.pay_type][1])}${Number(e.ot_rate) ? ' · OT ' + rm(e.ot_rate) + t('/hr') : ''}`;
// Bilangan minggu dalam tempoh (contoh 7 hari = 1, 30 hari = 4.29)
const weeksIn = (from, to) => Math.round(((new Date(to) - new Date(from)) / 86400000 + 1) / 7 * 100) / 100;
const errText = e => e?.message || t('Unknown error.');

// Peraturan tidak hadir (gaji mingguan/bulanan sahaja; upah harian memang tak dibayar bila tak hadir).
//   penuh  : bayar penuh, tiada potongan automatik
//   sehari : potong gaji sehari = gaji ÷ hari bekerja (pemilik tetapkan, cth. 26 sebulan)
//   tetap  : potong RM tetap setiap hari tidak hadir
// Separuh hari = separuh potongan. Cuti dan hari tidak ditanda tidak dipotong.
const ABSENT_RULES = { penuh: 'Pay in full (no deduction)', sehari: "Deduct 1 day's pay", tetap: 'Deduct a fixed amount per day' };
const ABSENT_VALUE = { tidak_hadir: 1, separuh: 0.5 };
const DEFAULT_WORKDAYS = { mingguan: 6, bulanan: 26 };
const absentRuleOf = e => (e.pay_type === 'harian' ? 'penuh' : e.absent_rule || 'penuh');
// Potongan sehari dalam sen (boleh ada pecahan; dibundarkan selepas darab hari).
const absentPerDay = e => absentRuleOf(e) === 'sehari' ? cents(e.rate) / Number(e.absent_workdays || DEFAULT_WORKDAYS[e.pay_type])
  : absentRuleOf(e) === 'tetap' ? cents(e.absent_amount) : 0;   // paparan sahaja
// Jumlah potongan (sen) untuk `halves` separuh hari tidak hadir; dibundar sekali (sama dengan database).
const absentFull = (e, halves) => absentRuleOf(e) === 'sehari'
  ? rdiv(BigInt(halves) * BigInt(cents(e.rate)), 2 * Number(e.absent_workdays || DEFAULT_WORKDAYS[e.pay_type]))
  : absentRuleOf(e) === 'tetap' ? rdiv(BigInt(halves) * BigInt(cents(e.absent_amount)), 2) : 0;
const daysInMonth = iso => Number(endOfMonth(iso).slice(-2));

// Adakah tempoh ini tepat satu kitaran bulan? (1–30 Nov, atau 15 Nov – 14 Dis)
function isMonthCycle(from, to) {
  const d = Number(from.slice(-2));
  if (d === 1) return to === endOfMonth(from);
  const next = addDays(endOfMonth(from), 1);                 // 1hb bulan berikutnya
  const day = Math.min(d - 1, daysInMonth(next));
  return to === next.slice(0, 8) + String(day).padStart(2, '0');
}

// Gaji bulanan (sen) untuk hari yang belum dibayar.
// Satu kitaran bulan penuh = gaji penuh. Tempoh lain dikira pro-rata ikut hari kalendar:
// setiap hari bernilai gaji ÷ bilangan hari bulan itu (Nov = 30, Dis = 31).
// Contoh: gaji RM2,000, tempoh 7 hari dalam November = 2000 × 7/30 = RM466.67.
// 377580 = KSK(28, 29, 30, 31): setiap hari = 377580 ÷ hari bulan itu, supaya kiraan tepat tanpa pecahan.
// Mesti sama dengan payroll_calc() di database (Fasa 20).
const MONTH_LCM = 377580;
function monthlyBase(rateCents, days, from, to) {
  if (to < from || !days.length) return 0;
  if (isMonthCycle(from, to)) {
    const total = Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
    return rdiv(BigInt(rateCents) * BigInt(days.length), total);
  }
  const share = days.reduce((acc, d) => acc + MONTH_LCM / daysInMonth(d), 0);
  return rdiv(BigInt(rateCents) * BigInt(share), MONTH_LCM);
}

const EMP_COLS = 'id,outlet_id,name,position,phone,pay_type,rate,ot_rate,is_manager,active,absent_rule,absent_workdays,absent_amount';
async function loadEmployees() {
  const query = cols => {
    let q = sb.from('employees').select(cols).order('name');
    if (session.outletId !== ALL_OUTLETS) q = q.eq('outlet_id', session.outletId);
    return q;
  };
  let { data, error } = await query(EMP_COLS + ',pay_items');
  if (error) ({ data, error } = await query(EMP_COLS));   // migration Fasa 44 belum dijalankan: lajur pay_items belum ada
  if (error) throw error;
  employees = data || [];
}

async function loadPayMethods() {
  if (payMethods) return payMethods;
  const { data } = await sb.from('payment_methods').select('name').order('name');
  payMethods = (data || []).map(p => p.name);
  return payMethods;
}

function presetRange(preset) {
  const td = todayKL();
  if (preset === 'bulan_lepas') { const s = addDays(td.slice(0, 7) + '-01', -1).slice(0, 7) + '-01'; return [s, endOfMonth(s)]; }
  if (preset === 'minggu_ini') { const s = weekStartOf(td, weekStartDay()); return [s, addDays(s, 6)]; }
  if (preset === 'minggu_lepas') { const s = addDays(weekStartOf(td, weekStartDay()), -7); return [s, addDays(s, 6)]; }
  const s = td.slice(0, 7) + '-01'; return [s, endOfMonth(s)];
}

// ================= Halaman =================
export default {
  async render(view) {
    state.tab = tabFromHash();
    if (state.tab !== 'gaji') state.payEmp = null;   // keluar dari Payroll: balik ke senarai nama bila masuk semula
    state.date = state.date || todayKL();
    if (!state.from) [state.from, state.to] = presetRange(state.preset);
    const tabs = { kehadiran: t('Attendance'), pekerja: t('Staff'), gaji: isPro() ? t('Payroll') : `${t('Payroll')} ${proTag()}` };
    view.innerHTML = `
      <div class="seg tabs" role="tablist">${Object.entries(tabs).map(([k, v]) =>
        `<a class="seg-opt ${state.tab === k ? 'on' : ''}" href="#/pekerja?t=${k}" role="tab" aria-selected="${state.tab === k}">${v}</a>`).join('')}</div>
      <div id="pkBody"><div class="skel"></div></div>
      ${dialogsHTML()}`;
    bindDialogs(view);
    try { await loadEmployees(); }
    catch { $('pkBody').innerHTML = `<div class="empty">${t('Could not load staff list. Check your internet and try again.')}</div>`; return; }
    if (state.tab === 'pekerja') return renderStaffList();
    if (state.tab === 'gaji') return renderPayroll();
    return renderAttendance();
  }
};

// ================= Kehadiran =================
// Tiga paparan: Hari (tanda satu tarikh + OT), Minggu dan Bulan (grid pekerja × hari).
const AT_VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
async function renderAttendance() {
  const box = $('pkBody');
  state.atView = state.atView || 'day';
  box.innerHTML = `
    <div class="seg" role="group" aria-label="${t('Attendance view')}">${AT_VIEWS.map(([k, v]) =>
      `<button type="button" class="seg-opt ${state.atView === k ? 'on' : ''}" data-atview="${k}" aria-pressed="${state.atView === k}">${t(v)}</button>`).join('')}</div>
    <div id="atBody" class="stack"></div>`;
  box.querySelectorAll('[data-atview]').forEach(b => b.addEventListener('click', () => { state.atView = b.dataset.atview; renderAttendance(); }));
  return state.atView === 'day' ? renderAttendanceDay($('atBody')) : renderAttendanceGrid($('atBody'));
}

// ---------- Hari yang gajinya sudah dibayar (Fasa 21) ----------
// Dikunci di database: manager & staff tak boleh ubah; owner/admin hanya melalui
// change_paid_attendance() dengan sebab (direkod dalam attendance_audit). Slip dibayar tak berubah.
const dayKey = (id, d) => `${id}|${d}`;
async function loadPaidDays(ids, from, to) {
  if (!ids.length) return new Set();
  const { data, error } = await sb.from('payroll_days').select('employee_id,work_date')
    .in('employee_id', ids).gte('work_date', from).lte('work_date', to);
  return new Set(error ? [] : (data || []).map(r => dayKey(r.employee_id, r.work_date)));   // gagal baca: DB tetap kunci
}
// Pulangkan true jika berjaya diubah. status null = buang tanda.
async function changePaidDay(empId, date, status, ot) {
  if (!session.isAdminUp) { toast(t('Salary for this day is already paid. Only the owner or admin can change it.'), 'error'); return false; }
  const reason = prompt(t('Salary for {d} is already paid. Why are you changing it? (saved in the log)\n\nForgot OT? Add it as an allowance with a reason in the next payslip.', { d: dateLong(date) }));
  if (reason === null) return false;
  if (!reason.trim()) { toast(t('Write a reason to change a paid day.'), 'error'); return false; }
  const { error } = await sb.rpc('change_paid_attendance', { p_employee: empId, p_date: date, p_status: status, p_ot: ot || 0, p_reason: reason.trim() });
  if (error) { toast(t('Save failed: ') + errText(error), 'error'); return false; }
  toast(t('Changed and logged. The paid payslip does not change.'));
  return true;
}

async function renderAttendanceDay(box) {
  const active = employees.filter(e => e.active);
  box.innerHTML = `
    <section class="card stack at-top">
      <div class="datenav at-nav">
        <button type="button" id="atPrev" aria-label="${t('Previous')}">‹</button>
        <label class="at-datepick"><span id="atDateLabel">${esc(dateLong(state.date))}</span><input id="atDate" type="date" max="${todayKL()}" value="${state.date}" aria-label="${t('Date')}"></label>
        <button type="button" id="atNext" aria-label="${t('Next')}">›</button>
      </div>
      <div class="at-sum-row"><div class="at-sum" id="atSummary"></div><button type="button" class="at-today" id="atToday">${t('Today')}</button></div>
      <button class="btn ghost block" id="atAll" type="button">${t('Mark all unmarked: Present')}</button>
      <button class="at-undo" id="atUndo" type="button">${icon('undo', 'ic-sm')} ${t('Undo last bulk marking')}</button>
    </section>
    <div id="atList" class="list at-list"></div>`;
  if (!active.length) { $('atList').innerHTML = emptyStaff(); $('atAll').hidden = true; $('atUndo').hidden = true; return; }

  let marks = new Map(), paid = new Set(), logs = new Map();
  const locked = id => paid.has(dayKey(id, state.date));
  async function load() {
    const ids = active.map(e => e.id);
    const [{ data, error }, paidSet] = await Promise.all([
      sb.from('attendance').select('employee_id,status,ot_hours').eq('work_date', state.date).in('employee_id', ids),
      loadPaidDays(ids, state.date, state.date)]);
    if (error) { toast(t('Could not load attendance.'), 'error'); return; }
    marks = new Map((data || []).map(a => [a.employee_id, a]));
    paid = paidSet;
    logs = new Map();
    if (session.isAdminUp && paid.size) {   // log perubahan selepas bayar (owner/admin sahaja boleh baca)
      const { data: lg } = await sb.from('attendance_audit').select('employee_id,reason,changed_by_email,changed_at')
        .eq('work_date', state.date).in('employee_id', ids).order('changed_at', { ascending: false });
      (lg || []).forEach(l => { if (!logs.has(l.employee_id)) logs.set(l.employee_id, l); });
    }
    draw();
  }
  function draw() {
    $('atList').innerHTML = active.map(e => {
      const m = marks.get(e.id), lock = locked(e.id), off = lock && !session.isAdminUp ? 'disabled' : '';
      const log = logs.get(e.id);
      return `<div class="card emp${lock ? ' locked' : ''}" data-emp="${esc(e.id)}" data-st="${esc(m?.status || '')}">
        <div class="emp-head"><div><b>${esc(e.name)}</b><span class="sub">${esc([e.position, session.outletId === ALL_OUTLETS ? outletName(e.outlet_id) : ''].filter(Boolean).join(' · '))}</span></div>
          <label class="ot">OT<input type="number" inputmode="decimal" min="0" max="24" step="0.5" value="${m ? Number(m.ot_hours) : 0}" data-ot="${esc(e.id)}" ${off} aria-label="${t('OT hours {x}', { x: esc(e.name) })}">hrs</label></div>
        <div class="chips st">${Object.entries(STATUS).map(([k, v]) =>
          `<button type="button" class="chip ${k} ${m?.status === k ? 'on' : ''}" data-status="${k}" data-id="${esc(e.id)}" ${off} aria-pressed="${m?.status === k}">${t(v)}</button>`).join('')}</div>
        ${lock ? `<p class="note-line small">${icon('lock')}${session.isAdminUp ? t('Salary paid for this day. Changes need a reason and are logged.') : t('Salary paid for this day. Locked.')}</p>` : ''}
        ${log ? `<p class="note-line small">${t('Changed after payment: {r} ({w}, {d})', { r: esc(log.reason), w: esc(log.changed_by_email || '-'),
          d: esc(new Date(log.changed_at).toLocaleString(locale(), { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) })}</p>` : ''}
      </div>`;
    }).join('');
    const count = k => [...marks.values()].filter(m => m.status === k).length;
    $('atSummary').innerHTML = [['hadir', 'Present', count('hadir')], ['separuh', 'Half day', count('separuh')], ['cuti', 'Leave', count('cuti')],
      ['tidak_hadir', 'Absent', count('tidak_hadir')], ['', 'Unmarked', active.length - marks.size]].map(([k, l, n]) => `<span class="at-pill ${k}">${t(l)} <b>${n}</b></span>`).join('');
  }
  async function save(id, status, ot) {
    const { error } = await sb.from('attendance')
      .upsert({ employee_id: id, work_date: state.date, status, ot_hours: ot }, { onConflict: 'employee_id,work_date' });
    if (error) { toast(t('Save failed: ') + errText(error), 'error'); return false; }
    marks.set(id, { employee_id: id, status, ot_hours: ot });
    return true;
  }

  $('atList').addEventListener('click', async e => {
    const b = e.target.closest('[data-status]');
    if (!b) return;
    const id = b.dataset.id, cur = marks.get(id);
    if (locked(id)) {                                // hari dibayar: owner/admin dengan sebab
      const next = cur?.status === b.dataset.status ? null : b.dataset.status;
      if (await changePaidDay(id, state.date, next, next ? Number(cur?.ot_hours || 0) : 0)) load();
      return;
    }
    if (cur?.status === b.dataset.status) {          // tekan sekali lagi = buang tanda
      const { error } = await sb.from('attendance').delete().eq('employee_id', id).eq('work_date', state.date);
      if (error) { toast(t('Could not remove mark.'), 'error'); return; }
      marks.delete(id); draw(); return;
    }
    if (await save(id, b.dataset.status, Number(cur?.ot_hours || 0))) draw();
  });
  $('atList').addEventListener('change', async e => {
    const inp = e.target.closest('[data-ot]');
    if (!inp) return;
    const ot = Number(inp.value);
    if (!(ot >= 0 && ot <= 24)) { toast(t('OT hours must be between 0 and 24.'), 'error'); inp.value = marks.get(inp.dataset.ot)?.ot_hours || 0; return; }
    const cur = marks.get(inp.dataset.ot);
    if (locked(inp.dataset.ot)) {
      if (await changePaidDay(inp.dataset.ot, state.date, cur?.status || 'hadir', ot)) load();
      else inp.value = cur ? Number(cur.ot_hours) : 0;
      return;
    }
    if (await save(inp.dataset.ot, cur?.status || 'hadir', ot)) { draw(); toast(t('OT saved.')); }
  });
  const paintNav = () => {
    const today = todayKL();
    $('atDate').value = state.date; $('atDateLabel').textContent = dateLong(state.date);
    $('atNext').disabled = state.date >= today; $('atToday').hidden = state.date === today;
  };
  const setDate = d => {
    if (!d || d > todayKL()) { paintNav(); return; }
    state.date = d; paintNav(); load();
  };
  $('atDate').addEventListener('change', e => setDate(e.target.value));
  $('atPrev').onclick = () => setDate(addDays(state.date, -1));
  $('atNext').onclick = () => setDate(addDays(state.date, 1));
  $('atToday').onclick = () => setDate(todayKL());
  paintNav();
  $('atAll').onclick = async () => {
    const todo = active.filter(e => !marks.has(e.id) && !locked(e.id));   // hari dibayar tidak disentuh
    if (!todo.length) { toast(t('All staff are already marked.')); return; }
    if (!confirm(t('Mark {n} unmarked staff as Present for {d}?', { n: todo.length, d: dateLong(state.date) }))) return;
    const { error } = await sb.from('attendance').upsert(
      todo.map(e => ({ employee_id: e.id, work_date: state.date, status: 'hadir', ot_hours: 0 })), { onConflict: 'employee_id,work_date' });
    if (error) { toast(t('Could not mark: ') + errText(error), 'error'); return; }
    toast(t('{n} staff marked Present.', { n: todo.length }));
    load();
  };
  $('atUndo').onclick = () => undoBulk(state.date, state.date, active.map(e => e.id), load);
  await load();
}

// ---------- Grid minggu / bulan ----------
// Kod huruf ikut bahasa: EN P/½/L/A, BM H/½/C/T (Hadir, Separuh, Cuti, Tidak hadir).
const AT_CODES = { en: { hadir: 'P', separuh: '½', cuti: 'L', tidak_hadir: 'A' }, ms: { hadir: 'H', separuh: '½', cuti: 'C', tidak_hadir: 'T' } };
const atCode = st => (AT_CODES[getLang()] || AT_CODES.en)[st];
const AT_CYCLE = [null, 'hadir', 'separuh', 'cuti', 'tidak_hadir'];   // tekan kotak: kosong → P → ½ → L → A → kosong
const DOW1S = { en: ['S', 'M', 'T', 'W', 'T', 'F', 'S'], ms: ['A', 'I', 'S', 'R', 'K', 'J', 'S'] };
const dow1 = i => (DOW1S[getLang()] || DOW1S.en)[i];

function gridRange() {
  const d = state.date;
  if (state.atView === 'week') {
    const s = weekStartOf(d, weekStartDay());   // ikut tetapan outlet (lalai Isnin – Ahad)
    return [s, addDays(s, 6)];
  }
  const s = d.slice(0, 8) + '01';
  return [s, endOfMonth(s)];
}

async function renderAttendanceGrid(box) {
  const active = employees.filter(e => e.active);
  const today = todayKL();
  const [from, to] = gridRange();
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const label = state.atView === 'week' ? dateRange(from, to)
    : new Date(from + 'T00:00:00').toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  box.innerHTML = `
    <section class="card stack">
      <div class="datenav at-nav">
        <button type="button" id="agPrev" aria-label="${t('Previous')}">‹</button>
        <span class="at-label">${esc(label)}</span>
        <button type="button" id="agNext" aria-label="${t('Next')}" ${to >= today ? 'disabled' : ''}>›</button>
      </div>
      <p class="greet-sub" id="agSum">${t('Loading…')}</p>
      <button class="btn ghost block" id="agAll" type="button">${t('Mark all empty days: Present')}</button>
      <button class="at-undo" id="agUndo" type="button">${icon('undo', 'ic-sm')} ${t('Undo last bulk marking')}</button>
    </section>
    ${active.length ? `<div class="card at-grid-wrap"><table class="at-grid">
      <thead><tr><th class="at-corner">${t('Staff')}</th>${days.map(d => `<th class="${d === today ? 'today' : ''}"><button type="button" class="at-day" data-day="${d}" ${d > today ? 'disabled' : ''} aria-label="${esc(t('Edit {d}', { d: dateLong(d) }))}"><span>${dow1(new Date(d + 'T00:00:00Z').getUTCDay())}</span>${Number(d.slice(-2))}</button></th>`).join('')}<th>${t('Days')}</th></tr></thead>
      <tbody>${active.map(e => `<tr>
        <th scope="row"><button type="button" class="at-name" data-fill="${esc(e.id)}" title="${esc(t("Mark {x}'s empty days Present", { x: e.name }))}">${esc(e.name)}</button></th>
        ${days.map(d => `<td><button type="button" class="at-cell" data-c="${esc(e.id)}|${d}" ${d > today ? 'disabled' : ''} aria-label="${esc(e.name)} ${esc(d)}"></button></td>`).join('')}
        <td class="at-tot" data-tot="${esc(e.id)}"></td></tr>`).join('')}</tbody>
    </table></div>
    <p class="note-line small">${icon('check')}${t('Tap a box: <b>{p}</b> Present → <b>½</b> Half day → <b>{l}</b> Leave → <b>{a}</b> Absent → empty. Tap a <b>name</b> to mark that person\'s empty days Present. Tap a <b>date</b> to edit OT for that day.', { p: atCode('hadir'), l: atCode('cuti'), a: atCode('tidak_hadir') })}</p>
    <p class="note-line small">${icon('lock')}${t('Dashed box = salary already paid for that day. Only the owner or admin can change it, with a reason.')}</p>` : emptyStaff()}`;

  $('agPrev').onclick = () => { state.date = state.atView === 'week' ? addDays(from, -7) : addDays(from, -1); renderAttendance(); };
  $('agNext').onclick = () => {
    const n = state.atView === 'week' ? addDays(from, 7) : addDays(to, 1);
    state.date = n > today ? today : n; renderAttendance();
  };
  if (!active.length) { $('agAll').hidden = true; $('agUndo').hidden = true; $('agSum').textContent = ''; return; }

  const marks = new Map();   // "empId|tarikh" -> { status, ot }
  const { data, error } = await sb.from('attendance').select('employee_id,work_date,status,ot_hours')
    .gte('work_date', from).lte('work_date', to).in('employee_id', active.map(e => e.id));
  if (error) { $('agSum').textContent = t('Could not load attendance. Try again.'); return; }
  (data || []).forEach(a => marks.set(`${a.employee_id}|${a.work_date}`, { status: a.status, ot: Number(a.ot_hours) }));
  const paid = await loadPaidDays(active.map(e => e.id), from, to);

  const grid = box.querySelector('.at-grid');
  const paintCell = key => {
    const el = grid.querySelector(`[data-c="${key}"]`);
    const st = marks.get(key)?.status;
    el.className = 'at-cell' + (st ? ' s-' + st : '') + (paid.has(key) ? ' locked' : '');
    el.textContent = st ? atCode(st) : '';
    el.title = (st ? t(STATUS[st]) + (marks.get(key).ot ? ' · ' + t('OT {n} hrs', { n: marks.get(key).ot }) : '') : t('Not marked'))
      + (paid.has(key) ? ' · ' + t('Salary paid (locked)') : '');
  };
  const paintTotals = () => {
    active.forEach(e => {
      const v = days.reduce((acc, d) => acc + (DAY_VALUE[marks.get(`${e.id}|${d}`)?.status] || 0), 0);
      grid.querySelector(`[data-tot="${e.id}"]`).textContent = v;
    });
    const past = days.filter(d => d <= today);
    const all = active.flatMap(e => past.map(d => marks.get(`${e.id}|${d}`)?.status));
    const n = k => all.filter(x => x === k).length;
    $('agSum').textContent = `${t('Present')} ${n('hadir')} · ${t('Half day')} ${n('separuh')} · ${t('Leave')} ${n('cuti')} · ${t('Absent')} ${n('tidak_hadir')} · ${t('Empty')} ${n(undefined)}`;
  };
  new Set([...marks.keys(), ...paid]).forEach(k => { if (grid.querySelector(`[data-c="${k}"]`)) paintCell(k); });
  paintTotals();

  // Simpan selepas berhenti menekan (boleh tekan berulang kali untuk pilih status).
  const timers = new Map();
  const save = async key => {
    const [id, d] = key.split('|');
    const m = marks.get(key);
    const { error: err } = m?.status
      ? await sb.from('attendance').upsert({ employee_id: id, work_date: d, status: m.status, ot_hours: m.ot || 0 }, { onConflict: 'employee_id,work_date' })
      : await sb.from('attendance').delete().eq('employee_id', id).eq('work_date', d);
    if (err) { toast(t('Save failed: ') + errText(err), 'error'); renderAttendance(); }
  };
  const fill = async ids => {
    const rows = ids.flatMap(id => days.filter(d => d <= today && !marks.get(`${id}|${d}`)?.status && !paid.has(`${id}|${d}`))
      .map(d => ({ employee_id: id, work_date: d, status: 'hadir', ot_hours: 0 })));
    if (!rows.length) { toast(t('No empty days to mark.')); return; }
    const staffN = new Set(rows.map(r => r.employee_id)).size;
    if (!confirm(t('Mark {n} empty days ({m} staff) as Present?\n\nCheck first: absent and leave days must be marked before this.', { n: rows.length, m: staffN }))) return;
    const { error: err } = await sb.from('attendance').upsert(rows, { onConflict: 'employee_id,work_date' });
    if (err) { toast(t('Could not mark: ') + errText(err), 'error'); return; }
    rows.forEach(r => { const k = `${r.employee_id}|${r.work_date}`; marks.set(k, { status: 'hadir', ot: 0 }); paintCell(k); });
    paintTotals();
    toast(t(rows.length === 1 ? '{n} day marked Present.' : '{n} days marked Present.', { n: rows.length }));
  };

  grid.addEventListener('click', e => {
    const cell = e.target.closest('[data-c]');
    if (cell) {
      const key = cell.dataset.c, cur = marks.get(key);
      const next = AT_CYCLE[(AT_CYCLE.indexOf(cur?.status ?? null) + 1) % AT_CYCLE.length];
      if (paid.has(key)) {                           // hari dibayar: terus (tanpa tunggu), dengan sebab
        const [id, d] = key.split('|');
        changePaidDay(id, d, next, next ? (cur?.ot || 0) : 0).then(ok => {
          if (!ok) return;
          marks.set(key, { status: next, ot: next ? (cur?.ot || 0) : 0 }); paintCell(key); paintTotals();
        });
        return;
      }
      marks.set(key, { status: next, ot: next ? (cur?.ot || 0) : 0 });
      paintCell(key); paintTotals();
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => { timers.delete(key); save(key); }, 600));
      return;
    }
    const name = e.target.closest('[data-fill]');
    if (name) { fill([name.dataset.fill]); return; }
    const day = e.target.closest('[data-day]');
    if (day) { timers.forEach((tm, k) => { clearTimeout(tm); save(k); }); state.date = day.dataset.day; state.atView = 'day'; renderAttendance(); }
  });
  $('agAll').onclick = () => fill(active.map(e => e.id));
  $('agUndo').onclick = () => undoBulk(from, to, active.map(e => e.id), renderAttendance);
}

// Batal tanda pukal terakhir: "Tanda semua … Hadir" simpan semua baris dalam SATU arahan,
// jadi semuanya ada updated_at yang sama tepat. Cari kumpulan terkini (>= 2 baris Hadir, OT 0)
// dalam tempoh yang dipapar dan padam baris itu sahaja. Tanda satu-satu tidak tersentuh.
async function undoBulk(from, to, ids, after) {
  if (!ids.length) return;
  const { data, error } = await sb.from('attendance').select('id,employee_id,work_date,updated_at')
    .eq('status', 'hadir').eq('ot_hours', 0).gte('work_date', from).lte('work_date', to).in('employee_id', ids)
    .order('updated_at', { ascending: false }).limit(5000);
  if (error) { toast(t('Could not load attendance.'), 'error'); return; }
  const paid = await loadPaidDays(ids, from, to);   // hari dibayar tidak dibatalkan
  const groups = new Map();
  (data || []).filter(r => !paid.has(dayKey(r.employee_id, r.work_date)))
    .forEach(r => groups.set(r.updated_at, [...(groups.get(r.updated_at) || []), r]));
  const batch = [...groups.entries()].find(([, rows]) => rows.length >= 2);
  if (!batch) { toast(t('No bulk marking found in this period.')); return; }
  const [when, rows] = batch;
  const staffN = new Set(rows.map(r => r.employee_id)).size;
  const at = new Date(when).toLocaleString(locale(), { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (!confirm(t('Undo the bulk "Present" marking from {at}?\n\n{n} days ({m} staff) will become empty again. Other marks are not touched.', { at, n: rows.length, m: staffN }))) return;
  for (let i = 0; i < rows.length; i += 200) {
    const { error: err } = await sb.from('attendance').delete().in('id', rows.slice(i, i + 200).map(r => r.id));
    if (err) { toast(t('Undo failed: ') + errText(err), 'error'); after(); return; }
  }
  toast(t('{n} days cleared.', { n: rows.length }));
  after();
}

function emptyStaff() {
  return `<div class="empty">${t('No staff yet.')}<br>${t('Open the <b>Staff</b> tab and tap <b>+ Add staff</b>.')}</div>`;
}

// ================= Senarai pekerja =================
function renderStaffList() {
  const box = $('pkBody');
  const sorted = [...employees].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'ms-MY'));
  box.innerHTML = `
    <div class="section-row"><h2 class="section-title">${t('{n} staff', { n: employees.length })}</h2><button class="btn white" id="empAdd" type="button">${t('+ Add staff')}</button></div>
    <div class="list" id="empList">${sorted.length ? sorted.map(e => `
      <button type="button" class="row-btn emp-row ${e.active ? '' : 'inactive'}" data-edit="${esc(e.id)}">
        ${icon('user')}<span>${esc(e.name)}${e.is_manager ? ` <i class="tag">${t('Management level')}</i>` : ''}${e.active ? '' : ` <i class="tag off">${t('Inactive')}</i>`}
        <small>${esc([e.position, outletName(e.outlet_id), payLabel(e), absentRuleOf(e) === 'penuh' ? '' : t('Absent: {x}', { x: rm(fromCents(absentPerDay(e))) + t('/day') })].filter(Boolean).join(' · '))}</small></span>${icon('chev-right')}
      </button>`).join('') : `<div class="empty">${t('No staff yet.')}<br>${t('Tap <b>+ Add staff</b>.')}</div>`}</div>
    ${session.isAdminUp ? '' : '<p class="note-line small">' + icon('lock') + t('Management-level staff are managed only by the owner or an admin.') + '</p>'}`;
  $('empAdd').onclick = () => openEmployee(null);
  $('empList').addEventListener('click', e => {
    const b = e.target.closest('[data-edit]');
    if (b) openEmployee(employees.find(x => x.id === b.dataset.edit));
  });
}

function openEmployee(emp) {
  $('empTitle').textContent = emp ? t('Edit staff') : t('Add staff');
  $('empForm').dataset.id = emp?.id || '';
  $('empName').value = emp?.name || '';
  $('empPosition').value = emp?.position || '';
  $('empPhone').value = emp?.phone || '';
  if ($('empOutlet')) $('empOutlet').value = emp?.outlet_id || (session.outletId !== ALL_OUTLETS ? session.outletId : session.profile.outlet_id);
  $('empPayType').value = emp?.pay_type || 'harian';
  $('empRate').value = emp ? emp.rate : '';
  $('empOt').value = emp ? emp.ot_rate : 0;
  $('empAbsRule').value = emp?.absent_rule || 'penuh';
  $('empAbsDays').value = emp?.absent_workdays || '';
  $('empAbsAmt').value = emp?.absent_amount ?? '';
  if ($('empManager')) $('empManager').checked = !!emp?.is_manager;
  $('empActiveWrap').hidden = !emp;
  ensureLabelList();
  $('empItemsBox').hidden = !isPro();
  $('empItemsHost').innerHTML = itemsEditorHTML(itemsFromDb(emp?.pay_items));
  $('empActive').checked = emp ? emp.active : true;
  $('empHistory').hidden = !emp || !isPro() || !session.isManagerUp;
  $('empHistory').onclick = () => emp && openHistory(emp);
  syncRateLabel();
  $('empDialog').showModal();
}
function syncRateLabel() {
  const type = $('empPayType').value;
  $('empRateLabel').firstChild.textContent = t(PAY_TYPE[type][2]);
  // Peraturan tidak hadir hanya untuk gaji mingguan/bulanan.
  const rule = $('empAbsRule').value;
  $('empAbsBox').hidden = type === 'harian';
  $('empAbsDaysWrap').hidden = rule !== 'sehari';
  $('empAbsAmtWrap').hidden = rule !== 'tetap';
  $('empAbsDaysWrap').firstChild.textContent = t(type === 'mingguan' ? 'Working days per week' : 'Working days per month');
  if (!$('empAbsDays').value) $('empAbsDays').placeholder = String(DEFAULT_WORKDAYS[type] || 26);
  const rate = Number($('empRate').value), days = Number($('empAbsDays').value || DEFAULT_WORKDAYS[type]);
  const perDay = rule === 'sehari' ? (rate > 0 && days > 0 ? rate / days : 0) : Number($('empAbsAmt').value || 0);
  $('empAbsHint').textContent = rule === 'penuh'
    ? t('Absent days are shown on the payslip but not deducted. You can still deduct manually under "Deduction".')
    : t('1 absent day = −{a}, half day = −{h}. Leave and unmarked days are not deducted.', { a: rm(perDay), h: rm(perDay / 2) });
}

async function saveEmployee(e) {
  e.preventDefault();
  const id = $('empForm').dataset.id;
  const payload = {
    name: $('empName').value.trim(),
    position: $('empPosition').value.trim() || null,
    phone: $('empPhone').value.trim() || null,
    outlet_id: $('empOutlet') ? $('empOutlet').value : session.profile.outlet_id,
    pay_type: $('empPayType').value,
    rate: Number($('empRate').value),
    ot_rate: Number($('empOt').value || 0),
    active: $('empActive').checked,
    absent_rule: $('empPayType').value === 'harian' ? 'penuh' : $('empAbsRule').value,
    absent_workdays: null, absent_amount: null
  };
  if (payload.absent_rule === 'sehari') payload.absent_workdays = Number($('empAbsDays').value || DEFAULT_WORKDAYS[payload.pay_type]);
  if (payload.absent_rule === 'tetap') payload.absent_amount = Number($('empAbsAmt').value);
  if ($('empManager')) payload.is_manager = $('empManager').checked;
  if (isPro()) {
    const x = readItems($('empItemsHost'));
    if (x.error) { toast(t(x.error), 'error'); return; }
    // Hantar hanya bila ada item (atau baru dibuang) supaya app tetap jalan sebelum migration Fasa 44.
    const had = employees.find(z => z.id === id)?.pay_items?.length > 0;
    if (x.items.length || had) payload.pay_items = itemsToDb(x.items);
  }
  if (!payload.name) { toast(t('Enter the staff name.'), 'error'); return; }
  if ($('empRate').value.trim() === '' || !(payload.rate >= 0) || !(payload.ot_rate >= 0)) { toast(t('Enter a valid pay rate.'), 'error'); return; }
  if (payload.absent_rule === 'sehari' && !(Number.isInteger(payload.absent_workdays) && payload.absent_workdays >= 1 && payload.absent_workdays <= 31)) { toast(t('Working days must be a whole number from 1 to 31.'), 'error'); return; }
  if (payload.absent_rule === 'tetap' && !($('empAbsAmt').value.trim() !== '' && payload.absent_amount >= 0)) { toast(t('Enter the deduction per absent day.'), 'error'); return; }
  $('empSave').disabled = true;
  const res = id
    ? await sb.from('employees').update(payload).eq('id', id).select('id')
    : await sb.from('employees').insert(payload).select('id');
  $('empSave').disabled = false;
  if (res.error) { toast(t('Save failed: ') + errText(res.error), 'error'); return; }
  if (!res.data?.length) { toast(t('Nothing was saved. You may not have access.'), 'error'); return; }
  $('empDialog').close();
  toast(id ? t('Staff updated.') : t('Staff added.'));
  await loadEmployees();
  renderStaffList();
}

// ================= Item elaun & potongan berbaris (Fasa 44) =================
// Item: { label, kind: 'add' | 'ded', c: sen }. Jumlah 'add' = allowance, jumlah 'ded' = deduction (database menyemak jumlah ini sama).
// Slip lama (hanya jumlah, tiada item) berfungsi seperti dahulu; draf lama dijadikan 1-2 baris item supaya boleh disunting.
const MAX_ITEMS = 10;
const MAX_ITEM_SEN = 100000000;   // RM 1,000,000 (had database)
const ITEM_PRESETS = ['Bonus', 'Commission', 'Incentive', 'Meal allowance', 'Transport allowance', 'Phone allowance', 'Late penalty', 'Uniform', 'Shortage / damage'];
const itemsFromDb = list => (Array.isArray(list) ? list : []).map(x => ({ label: String(x.label), kind: x.kind === 'ded' ? 'ded' : 'add', c: cents(x.amount) }));
const itemsToDb = items => items.map(x => ({ label: x.label, kind: x.kind, amount: fromCents(x.c) }));
const itemSum = (items, kind) => items.reduce((acc, x) => acc + (x.kind === kind ? x.c : 0), 0);
function slipItems(slip) {
  const own = itemsFromDb(slip?.items);
  if (own.length || !slip) return own;
  const out = [];
  if (cents(slip.allowance) > 0) out.push({ label: t('Allowance'), kind: 'add', c: cents(slip.allowance) });
  if (cents(slip.deduction) > 0) out.push({ label: t('Deduction'), kind: 'ded', c: cents(slip.deduction) });
  return out;
}
// Baris elaun/potongan dalam slip (teks, PDF, salin). Slip lama tanpa item kekal dua baris jumlah.
function allowLines(r) {
  const money = c => rm(fromCents(c));
  if (r.items?.length) return r.items.map(x => [x.label, (x.kind === 'ded' ? '-' : '') + money(x.c)]);
  return [[t('Allowance'), money(r.allow)], [t('Deduction'), '-' + money(r.ded)]];
}
// Item bernama dijumlahkan ikut nama + jenis merentas beberapa slip (slip gabungan).
function namedTotals(list) {
  const map = new Map();
  list.forEach(r => (r.items || []).forEach(x => {
    const k = x.kind + '|' + x.label.toLowerCase();
    const o = map.get(k) || { label: x.label, kind: x.kind, c: 0 };
    o.c += x.c; map.set(k, o);
  }));
  return [...map.values()];
}
const itemRowHTML = it => `<div class="item-row" data-item>
    <input type="text" class="i-label" maxlength="60" list="itemLabels" autocomplete="off" value="${esc(it.label)}" placeholder="${t('Item, e.g. Bonus')}" aria-label="${t('Item name')}" data-ilabel>
    <select class="i-kind" aria-label="${t('Type')}" data-ikind><option value="add"${it.kind === 'add' ? ' selected' : ''}>${t('Add')}</option><option value="ded"${it.kind === 'ded' ? ' selected' : ''}>${t('Deduct')}</option></select>
    <input type="number" class="i-amt" inputmode="decimal" min="0" step="0.01" value="${it.c ? fromCents(it.c) : ''}" placeholder="0.00" aria-label="${t('Amount (RM)')}" data-iamt>
    <button class="btn ghost i-del" type="button" aria-label="${t('Remove item')}" data-idel>×</button>
  </div>`;
const itemsEditorHTML = items => `<div class="field items-editor" data-items>
    <div class="items-list" data-ilist>${items.map(itemRowHTML).join('')}</div>
    <button class="btn ghost" type="button" data-iadd>${t('+ Add item')}</button>
  </div>`;
// Baca item dari editor. Baris kosong (tiada nama & jumlah) atau RM 0 diabaikan. Pulangkan { items } atau { error }.
function readItems(root) {
  const items = [];
  for (const row of root.querySelectorAll('[data-item]')) {
    const label = row.querySelector('[data-ilabel]').value.trim();
    const raw = row.querySelector('[data-iamt]').value.trim();
    if (!label && !raw) continue;
    if (!label) return { error: 'Enter a name for each item.' };
    const amt = Number(raw);
    if (raw === '' || !Number.isFinite(amt) || amt < 0) return { error: 'Enter a valid amount for each item.' };
    const c = Math.round(amt * 100);
    if (c > MAX_ITEM_SEN) return { error: 'Item amount is too large.' };
    if (c === 0) continue;
    items.push({ label, kind: row.querySelector('[data-ikind]').value === 'ded' ? 'ded' : 'add', c });
  }
  return { items };
}
function addItemRow(root) {
  const list = root.querySelector('[data-ilist]');
  if (list.children.length >= MAX_ITEMS) { toast(t('Up to {n} items per payslip.', { n: MAX_ITEMS }), 'error'); return; }
  list.insertAdjacentHTML('beforeend', itemRowHTML({ label: '', kind: 'add', c: 0 }));
  list.lastElementChild.querySelector('[data-ilabel]').focus();
}
// Senarai cadangan nama item (satu untuk seluruh halaman): item siap sedia + nama yang pernah dipakai pada profil staf.
function ensureLabelList() {
  let dl = document.getElementById('itemLabels');
  if (!dl) { dl = document.createElement('datalist'); dl.id = 'itemLabels'; document.body.appendChild(dl); }
  const names = [...ITEM_PRESETS.map(x => t(x)), ...employees.flatMap(e => itemsFromDb(e.pay_items).map(x => x.label))];
  dl.replaceChildren(...[...new Set(names)].map(v => new Option(v)));
}

// ================= Gaji =================
// Advance ditolak automatik (maksimum = gaji kasar); lebihan dibawa ke gaji seterusnya.
function recalc(r) {
  // Potongan tidak hadir tidak boleh jadikan gaji negatif.
  if (!r.paid) r.absDed = Math.min(r.absFull || 0, Math.max(0, r.base + r.otAmt + r.allow - r.ded));
  const gross = Math.max(0, r.base + r.otAmt + r.allow - r.ded - r.absDed);
  r.adv = Math.min(r.due ?? r.bal, gross);   // Fasa 45: ansuran (due) dari database; sebelum itu seluruh baki
  r.net = gross - r.adv;
  return r;
}
// Baris slip dari rekod `payroll` yang tersimpan (dibayar atau draf): angka diambil terus dari slip, tiada kiraan semula.
const slipRow = (e, slip, bal = 0, due = bal) => ({ e, slip, paid: slip.status === 'dibayar', note: slip.note || '', from: slip.period_start, to: slip.period_end,
  days: Number(slip.days_worked), ot: Number(slip.ot_hours), absent: 0,
  base: cents(slip.base_amount), otAmt: cents(slip.ot_amount), allow: cents(slip.allowance), ded: cents(slip.deduction),
  absDays: Number(slip.absent_days || 0), absDed: cents(slip.absent_deduction), absFull: cents(slip.absent_deduction),
  adv: cents(slip.advance_deduction), bal, due, net: cents(slip.net_amount),
  items: slip.status === 'dibayar' ? itemsFromDb(slip.items) : slipItems(slip),
  weeks: weeksIn(slip.period_start, slip.period_end), rate: Number(slip.rate), otRate: Number(slip.ot_rate), payType: slip.pay_type });

// Data slip (satu sumber untuk teks WhatsApp, PDF dan paparan dalam app).
function slipData(r) {
  const money = c => rm(fromCents(c));
  const baseItem = r.payType === 'harian' ? [t('Daily wage ({n} days × {r})', { n: r.days, r: rm(r.rate) }), money(r.base)]
    : r.payType === 'mingguan' ? [t('Weekly wage ({n} weeks × {r})', { n: r.weeks, r: rm(r.rate) }), money(r.base)]
    : [r.base === cents(r.rate) ? t('Monthly salary') : t('Monthly salary (pro-rated, {r}/month)', { r: rm(r.rate) }), money(r.base)];
  const items = [baseItem, [t('OT ({n} hrs × {r})', { n: r.ot, r: rm(r.otRate) }), money(r.otAmt)], ...allowLines(r)];
  if (r.absDed) items.push([t('Absent deduction ({n} days)', { n: r.absDays }), '-' + money(r.absDed)]);
  if (r.adv) items.push([t('Advance deduction'), '-' + money(r.adv)]);
  const co = outletCompany(r.e.outlet_id);
  return {
    business: co.name, regNo: co.regNo,
    info: [['Name', r.e.name], ...(r.e.position ? [['Position', r.e.position]] : []), ['Outlet', outletName(r.e.outlet_id)],
      ['Period', dateRange(r.from, r.to)], ...(r.note && (r.allow || r.ded) ? [['Note', r.note]] : [])],
    items, total: money(r.net),
    status: r.paid ? `${t('Paid')} ${new Date(r.slip.paid_at).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}`
      : r.slip ? t('Draft (unpaid)') : t('Unpaid')
  };
}

// Slip GABUNGAN: semua slip seorang pekerja dalam tempoh dipilih jadi satu slip
// (contoh 6 slip mingguan → 1 slip sebulan). Slip asal tidak berubah.
function comboData(list, period = [state.from, state.to]) {
  const r0 = list[0], money = c => rm(fromCents(c));
  const sum = k => list.reduce((acc, r) => acc + r[k], 0);
  const short = iso => new Date(iso + 'T00:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  const items = list.map(r => [
    `${dateRange(r.from, r.to)} · ${r.payType === 'bulanan' ? t('salary') : t('{n} days', { n: r.days })}${r.ot ? ' + ' + t('OT {n} hrs', { n: r.ot }) : ''}${r.paid ? '' : ` (${t('unpaid')})`}`,
    money(r.base + r.otAmt)]);
  // Slip lama (tiada item) = jumlah allowance/deduction; item bernama dijumlahkan ikut nama.
  const legacy = list.filter(r => !r.items?.length);
  const allow = legacy.reduce((acc, r) => acc + r.allow, 0), ded = legacy.reduce((acc, r) => acc + r.ded, 0), adv = sum('adv'), absDed = sum('absDed');
  if (allow) items.push([t('Allowance (total)'), money(allow)]);
  if (ded) items.push([t('Deduction (total)'), '-' + money(ded)]);
  namedTotals(list).forEach(o => items.push([o.label, (o.kind === 'ded' ? '-' : '') + money(o.c)]));
  if (absDed) items.push([t('Absent deduction (total {n} days)', { n: sum('absDays') }), '-' + money(absDed)]);
  if (adv) items.push([t('Advance deduction (total)'), '-' + money(adv)]);
  const paid = list.filter(r => r.paid);
  const notes = list.filter(r => r.note && (r.allow || r.ded)).map(r => r.note);
  const co = outletCompany(r0.e.outlet_id);
  return {
    business: co.name, regNo: co.regNo, compact: items.length > 9,
    info: [['Name', r0.e.name], ...(r0.e.position ? [['Position', r0.e.position]] : []), ['Outlet', outletName(r0.e.outlet_id)],
      ['Payments', t('{n} payslips combined', { n: list.length })], ['Period', dateRange(period[0], period[1])],
      ...(notes.length ? [['Note', notes.join('; ')]] : [])],
    items, total: money(sum('net')),
    status: paid.length === list.length
      ? t(paid.length === 1 ? 'Paid in {n} payment ({d})' : 'Paid in {n} payments ({d})', { n: paid.length, d: paid.map(r => short(new Date(r.slip.paid_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' }))).join(', ') })
      : t('{n} of {m} paid', { n: paid.length, m: list.length })
  };
}

function drawSlip(doc, d) {
  const W = 148, M = 12, R = W - M;
  const GREEN = [17, 90, 55], INK = [22, 28, 25], GREY = [95, 105, 100], LINE = [214, 221, 217];
  const fill = c => doc.setFillColor(...c), stroke = c => doc.setDrawColor(...c), color = c => doc.setTextColor(...c);

  // Kepala: nama perniagaan, tajuk SLIP GAJI dengan bar hijau, tempoh di kanan.
  color(INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(pdfText(d.business), M, d.regNo ? 14.5 : 17, { maxWidth: W - M * 2 });
  if (d.regNo) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); color(GREY); doc.text(pdfText(d.regNo), M, 19.3); doc.setFont('helvetica', 'bold'); }
  fill(GREEN); doc.rect(M, 23, 1.6, 8.5, 'F');
  color(GREEN); doc.setFontSize(19); doc.text(t('PAYSLIP'), M + 5, 30.3);
  color(INK); doc.setFontSize(9.5);
  doc.text(pdfText(d.info.find(i => i[0] === 'Period')[1]), R, 29.5, { align: 'right' });
  stroke(GREEN); doc.setLineWidth(0.8); doc.line(M, 35, R, 35);

  // Maklumat pekerja.
  let y = 45;
  doc.setFontSize(10);
  d.info.filter(i => i[0] !== 'Period').forEach(([k, v]) => {
    doc.setFont('helvetica', 'normal'); color(GREY); doc.text(t(k), M + 1, y); doc.text(':', M + 29, y);
    doc.setFont('helvetica', 'bold'); color(INK);
    const lines = doc.splitTextToSize(pdfText(v), R - M - 35);   // nota panjang: turun baris, jangan bertindih
    doc.text(lines, M + 35, y);
    y += 6.5 + (lines.length - 1) * 4.5;
  });
  y += 1; stroke(LINE); doc.setLineWidth(0.3); doc.line(M, y, R, y); y += 7;

  // Jadual Perihal / Amaun.
  const split = R - 42, hH = 8.5;
  fill(GREEN); doc.rect(M, y, R - M, hH, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text(t('Description'), M + 4, y + 5.7); doc.text(t('Amount (RM)'), R - 4, y + 5.7, { align: 'right' });
  stroke([255, 255, 255]); doc.setLineWidth(0.3); doc.line(split, y, split, y + hH);
  y += hH;
  // Baris menyusut bila item banyak supaya jumlah bersih kekal di atas ruang tandatangan (slip biasa: tinggi tak berubah).
  const rH = Math.min(d.compact ? 7 : 8.5, (150 - y) / d.items.length);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(rH >= 8.5 ? 9.5 : rH >= 7 ? 8.5 : rH >= 5.5 ? 7.5 : 6.5); stroke(LINE);
  const ty = rH >= 8.5 ? 5.7 : rH >= 7 ? 4.8 : rH * 0.68;
  d.items.forEach(([k, v]) => {
    doc.rect(M, y, R - M, rH); doc.line(split, y, split, y + rH);
    color(INK); doc.text(pdfText(k), M + 4, y + ty, { maxWidth: split - M - 8 });
    doc.text(pdfText(v), R - 4, y + ty, { align: 'right' });
    y += rH;
  });
  const tH = 11;
  fill([230, 245, 236]); doc.rect(M, y, R - M, tH, 'FD');
  color([11, 60, 36]); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5);
  doc.text(t('NET PAY'), M + 4, y + 7.3);
  doc.setFontSize(13); doc.text(pdfText(d.total), R - 4, y + 7.5, { align: 'right' });
  y += tH + 8;

  // Status.
  color(INK); doc.setFontSize(10); doc.text(t('Status:'), M, y);
  const sw = doc.getTextWidth(t('Status:') + ' ');
  doc.setFont('helvetica', 'normal'); doc.text(pdfText(d.status), M + sw, y, { maxWidth: R - M - sw });

  // Tandatangan dan kaki.
  const sy = 176;
  stroke([60, 70, 65]); doc.setLineWidth(0.3);
  doc.line(M + 1, sy, M + 50, sy); doc.line(R - 50, sy, R - 1, sy);
  color(INK); doc.setFontSize(9); doc.text(t('Employee signature'), M + 1, sy + 5.5); doc.text(t('Employer signature'), R - 50, sy + 5.5);
  stroke([180, 188, 184]); doc.line(M - 2, 191, R + 2, 191);
  doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); color([110, 118, 114]);
  doc.text(t('Generated by OutletCFO · ') + new Date().toLocaleString(locale()), W / 2, 197, { align: 'center' });
}

let pdfFile = null;   // fail PDF terakhir, untuk dialog Muat turun / Kongsi

// Bina fail PDF (null jika jsPDF gagal dimuat).
async function buildPdf(list, filename, toData = slipData) {
  let JsPDF;
  try { JsPDF = await loadJsPdf(); }
  catch { toast(t('Could not create the PDF. Check your internet connection.'), 'error'); return null; }
  const doc = new JsPDF({ unit: 'mm', format: 'a5' });
  list.forEach((r, i) => { if (i) doc.addPage(); drawSlip(doc, toData(r)); });
  const safe = filename.replace(/[^\w.-]+/g, '_');
  return new File([doc.output('blob')], safe, { type: 'application/pdf' });
}

async function makePdf(list, filename, label, toData = slipData) {
  const file = await buildPdf(list, filename, toData);
  if (!file) return;
  pdfFile = file;
  const safe = file.name;
  $('pdfInfo').textContent = `${label} · ${safe}`;
  $('pdfShare').hidden = !(navigator.canShare && navigator.canShare({ files: [pdfFile] }));
  $('pdfDialog').showModal();
}

// ===== Paparan slip dalam app (permintaan pelanggan 7 Dis): HTML dari data yang SAMA dengan PDF. Tiada iframe PDF
// (tak jalan di Chrome Android / TWA). PDF dibina di latar belakang semasa slip dibuka, supaya Share terus jalan.
function slipHTML(d) {
  const period = d.info.find(i => i[0] === 'Period')?.[1] || '';
  return `<article class="slip-doc">
    <header><b class="sd-biz">${esc(d.business)}</b>${d.regNo ? `<small>${esc(d.regNo)}</small>` : ''}
      <div class="sd-title"><span>${t('PAYSLIP')}</span><small>${esc(period)}</small></div></header>
    <dl class="sd-info">${d.info.filter(i => i[0] !== 'Period').map(([k, v]) => `<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <table class="sd-items"><thead><tr><th>${t('Description')}</th><th>${t('Amount (RM)')}</th></tr></thead>
      <tbody>${d.items.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th>${t('NET PAY')}</th><th>${esc(d.total)}</th></tr></tfoot></table>
    <p class="sd-status"><b>${t('Status:')}</b> ${esc(d.status)}</p>
  </article>`;
}
let slipShown = null;   // { list, filename, toData, pdf: Promise<File|null> }
function openSlip(list, filename, toData = slipData) {
  slipShown = { list, filename, toData, pdf: null };
  $('slipView').innerHTML = list.map(r => slipHTML(toData(r))).join('');
  $('slipView').scrollTop = 0;
  if (!$('slipDialog').open) $('slipDialog').showModal();
  slipShown.pdf = buildPdf(list, filename, toData);
}
async function slipPdf() {
  const cur = slipShown;
  if (!cur) return null;
  const file = await (cur.pdf ||= buildPdf(cur.list, cur.filename, cur.toData));
  if (!file) cur.pdf = null;   // cuba lagi pada tekan seterusnya
  return file;
}
const viewOne = r => openSlip([r], `Payslip_${r.e.name}_${r.from}_${r.to}.pdf`);
function viewCombo(list, period) {
  openSlip([list], `Payslip_${list[0].e.name}_${period[0]}_${period[1]}_combined.pdf`, l => comboData(l, period));
}

// ===== Sejarah slip setiap staff: semua slip tersimpan (dibayar & draf), terbaru dahulu, dikumpul ikut bulan tamat tempoh.
const SLIP_KIND = { mingguan: 'Weekly payslip {d}', bulanan: 'Monthly payslip {d}', harian: 'Daily-wage payslip {d}' };
let historyRows = [];
async function openHistory(emp) {
  $('histTitle').textContent = t('Payslip history · {x}', { x: emp.name });
  $('histList').innerHTML = '<div class="skel"></div>';
  if (!$('histDialog').open) $('histDialog').showModal();
  const { data, error } = await sb.from('payroll').select('*').eq('employee_id', emp.id).order('period_start', { ascending: false }).limit(200);
  if (error) { $('histList').innerHTML = `<p class="note">${t('Could not load payroll data.')}</p>`; return; }
  historyRows = (data || []).map(sl => slipRow(emp, sl));
  if (!historyRows.length) { $('histList').innerHTML = `<p class="note">${t('No payslips saved yet for this staff member.')}</p>`; return; }
  const months = [];
  historyRows.forEach((r, i) => {
    const m = r.to.slice(0, 7), g = months.at(-1);
    if (g && g.m === m) g.idx.push(i); else months.push({ m, idx: [i] });
  });
  $('histList').innerHTML = months.map((g, k) => {
    const name = new Date(g.m + '-01T00:00:00').toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
    const nameShort = new Date(g.m + '-01T00:00:00').toLocaleDateString(locale(), { month: 'short' });
    return `<section class="hist-month"><h3>${esc(name)}</h3>
      ${g.idx.length > 1 ? `<button type="button" class="hist-row combo" data-hist-combo="${k}"><span>${icon('layers')}${esc(t('Combined payslip {m} ({n} slips)', { m: nameShort, n: g.idx.length }))}</span>
        <b>${rm(fromCents(g.idx.reduce((a, i) => a + historyRows[i].net, 0)))}</b></button>` : ''}
      ${g.idx.map(i => { const r = historyRows[i]; return `<button type="button" class="hist-row" data-hist="${i}">
        <span>${esc(t(SLIP_KIND[r.payType] || 'Payslip {d}', { d: dateRange(r.from, r.to) }))}
          ${r.paid ? `<span class="pill ok">${t('Paid')}</span>` : `<span class="pill rendah">${t('Draft')}</span>`}</span>
        <b>${rm(fromCents(r.net))}</b></button>`; }).join('')}
    </section>`;
  }).join('');
  $('histList').onclick = e => {
    const one = e.target.closest('[data-hist]');
    if (one) { viewOne(historyRows[Number(one.dataset.hist)]); return; }
    const c = e.target.closest('[data-hist-combo]');
    if (!c) return;
    const list = months[Number(c.dataset.histCombo)].idx.map(i => historyRows[i]).reverse();   // lama → baru
    viewCombo(list, [list[0].from, list.reduce((a, r) => (r.to > a ? r.to : a), list[0].to)]);
  };
}

function downloadPdf() {
  if (!pdfFile) return;
  const url = URL.createObjectURL(pdfFile);
  const a = document.createElement('a');
  a.href = url; a.download = pdfFile.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(t('PDF downloaded. Check your Downloads folder.'));
}

async function sharePdf() {
  if (!pdfFile) return;
  try { await navigator.share({ files: [pdfFile], title: pdfFile.name }); }
  catch (e) { if (e?.name !== 'AbortError') toast(t('Share failed. Try Download.'), 'error'); }
}

// Tab Payroll ikut jenis gaji (permintaan pelanggan 7 Dis): hanya muncul bila syarikat ada lebih dari satu jenis.
// PAPARAN SAHAJA: kiraan gaji, slip dibayar (terkunci) dan sekatan bayar dua kali tidak berubah.
const PAY_TABS = [['bulanan', 'Monthly'], ['mingguan', 'Weekly'], ['harian', 'Daily']];
const PRESETS = {
  bulanan: [['bulan_ini', 'This month'], ['bulan_lepas', 'Last month'], ['minggu_ini', 'This week']],
  mingguan: [['minggu_ini', 'This week'], ['minggu_lepas', 'Last week'], ['bulan_ini', 'This month'], ['bulan_lepas', 'Last month']],
  harian: [['bulan_ini', 'This month'], ['bulan_lepas', 'Last month'], ['minggu_ini', 'This week'], ['minggu_lepas', 'Last week']]
};
// Pratetap yang sepadan dengan tarikh (supaya butang menyala bila tarikh dipilih dari kad ringkasan).
const presetOf = (from, to) => ['minggu_ini', 'minggu_lepas', 'bulan_ini', 'bulan_lepas'].find(k => { const [f, x] = presetRange(k); return f === from && x === to; }) || 'tersuai';

let payrollVersion = 0;   // hanya pemuatan terkini dipaparkan (elak paparan berganda)

// Senarai nama Payroll: satu nama satu baris. Tekan = payroll staff itu (skrin sendiri). Tiada kiraan di sini.
function renderPayNames(box) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'ms-MY');
  const act = employees.filter(e => e.active).sort(byName), off = employees.filter(e => !e.active).sort(byName);
  const row = e => `<button type="button" class="row-btn emp-row ${e.active ? '' : 'inactive'}" data-pyemp="${esc(e.id)}">
      ${icon('user')}<span>${esc(e.name)}${e.is_manager ? ` <i class="tag">${t('Management level')}</i>` : ''}${e.active ? '' : ` <i class="tag off">${t('Inactive')}</i>`}
      <small>${esc([outletName(e.outlet_id), payLabel(e)].join(' · '))}</small></span>${icon('chev-right')}</button>`;
  if (!employees.length) { box.innerHTML = emptyStaff(); return; }
  box.innerHTML = `
    <div class="list py-names">${act.map(row).join('')}</div>
    ${off.length ? `<details class="py-inactive"><summary>${t('Inactive staff ({n})', { n: off.length })}</summary><div class="list">${off.map(row).join('')}</div></details>` : ''}
    <button class="btn ghost block" type="button" data-pyall>${t('All staff overview')}</button>`;
  box.onclick = e => {
    const b = e.target.closest('[data-pyemp]'), all = e.target.closest('[data-pyall]');
    if (!b && !all) return;
    if (all) state.payEmp = 'ALL';
    else {
      const emp = employees.find(x => x.id === b.dataset.pyemp);
      if (!emp) return;
      state.payEmp = emp.id; state.payTab = emp.pay_type; state.openCard = null;
      // Tempoh awal ikut jenis gaji (sama seperti tab: mingguan = minggu ini, bulanan = bulan ini, harian kekal)
      const def = { mingguan: 'minggu_ini', bulanan: 'bulan_ini' }[emp.pay_type];
      if (def) { state.preset = def; [state.from, state.to] = presetRange(def); }
      else if (!PRESETS.harian.some(([k]) => k === state.preset)) { state.preset = 'bulan_ini'; [state.from, state.to] = presetRange('bulan_ini'); }
    }
    renderPayroll(); scrollTo({ top: 0 });
  };
}

async function renderPayroll() {
  const v = ++payrollVersion;
  const canPay = session.isAdminUp;   // bayar gaji & advance: owner/admin sahaja (dikunci di database, Fasa 20)
  const box = $('pkBody');
  // Jenis gaji yang wujud (semua pekerja, termasuk tak aktif: slip lama mereka mesti masih boleh dilihat).
  const types = PAY_TABS.map(x => x[0]).filter(k => employees.some(e => e.pay_type === k));
  if (!types.includes(state.payTab)) state.payTab = types[0] || 'bulanan';
  if (!isPro()) { box.innerHTML = lockCard('Payroll', 'Calculate daily, weekly or monthly pay with OT, allowances, deductions and advances, then share a PDF payslip.'); return; }
  // Senarai nama dahulu; tekan nama = payroll staff itu sahaja. Kiraan di bawah TIDAK berubah: hanya staff yang dipaparkan ditapis.
  const one = state.payEmp && state.payEmp !== 'ALL' ? employees.find(e => e.id === state.payEmp) : null;
  if (state.payEmp && state.payEmp !== 'ALL' && !one) state.payEmp = null;
  if (!state.payEmp) { renderPayNames(box); return; }
  const showTabs = !one && types.length > 1;
  const emps = one ? [one] : showTabs ? employees.filter(e => e.pay_type === state.payTab) : employees;
  const presets = PRESETS[one ? one.pay_type : showTabs ? state.payTab : (types.length === 1 ? types[0] : 'bulanan')];
  box.innerHTML = `
    <div class="py-back"><button class="btn ghost sm" type="button" data-pyback>‹ ${t('Back')}</button>${one ? `<b>${esc(one.name)}</b><span class="sub">${esc(payLabel(one))}</span>` : `<b>${t('All staff')}</b>`}</div>
    ${showTabs ? `<div class="seg pay-tabs" role="tablist" aria-label="${t('Pay type')}">${PAY_TABS.filter(([k]) => types.includes(k)).map(([k, v]) =>
      `<button type="button" role="tab" class="seg-opt ${state.payTab === k ? 'on' : ''}" aria-selected="${state.payTab === k}" data-paytab="${k}">${t(v)} <small>${employees.filter(e => e.pay_type === k && e.active).length}</small></button>`).join('')}</div>` : ''}
    <section class="card stack">
      <div class="seg" role="group" aria-label="${t('Pay period')}">
        ${presets.map(([k, v]) =>
          `<button type="button" class="seg-opt ${state.preset === k ? 'on' : ''}" data-preset="${k}">${t(v)}</button>`).join('')}
      </div>
      <details class="py-custom" ${one && state.preset !== 'tersuai' ? '' : 'open'}><summary>${t('Custom dates')}</summary><div class="two">
        <label class="field">${t('From')}<input id="pyFrom" type="date" value="${state.from}"></label>
        <label class="field">${t('To')}<input id="pyTo" type="date" value="${state.to}"></label>
      </div></details>
      <div class="kv total" id="pyTotal"></div>
      <p class="greet-sub right" id="pyPaid"></p>
      <div class="two" id="pyPdfBtns" hidden>
        <button class="btn ghost" id="pyPdfAll" type="button">${icon('download')} ${t('PDF all payslips')}</button>
        <button class="btn ghost" id="pyPdfCombo" type="button">${icon('download')} ${t('1 slip per staff')}</button>
      </div>
    </section>
    <details class="card adv-box" id="pyAdvances"></details>
    ${canPay ? `<button class="btn ghost block" id="pyAdvanceBtn" type="button">${t('+ Give advance (early pay)')}</button>` : ''}
    <div id="pyList" class="list"><div class="skel"></div></div>
    <p class="note-line small">${icon('lock')}${t('Daily wage = days present × rate (half day = 0.5). Monthly salary is paid in full for a full month; shorter periods are pro-rated by calendar days. Weekly and monthly absences follow each staff member\'s setting in the Staff tab. Paid payslips are locked.')}</p>`;

  box.classList.toggle('py-one', !!one);
  if (canPay) $('pyAdvanceBtn').onclick = () => openAdvance(one ? one.id : null);
  box.querySelector('[data-pyback]').onclick = () => { state.payEmp = null; state.openCard = null; renderPayroll(); scrollTo({ top: 0 }); };
  box.querySelectorAll('[data-paytab]').forEach(b => b.onclick = () => {
    state.payTab = b.dataset.paytab;
    // Weekly: mula dengan minggu ini; Monthly: bulan ini (cara asal). Daily: kekalkan tempoh.
    const def = { mingguan: 'minggu_ini', bulanan: 'bulan_ini' }[state.payTab];
    if (def) { state.preset = def; [state.from, state.to] = presetRange(def); }
    renderPayroll();
  });
  box.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    state.preset = b.dataset.preset; [state.from, state.to] = presetRange(state.preset); renderPayroll();
  });
  const onDates = () => {
    const f = $('pyFrom').value, to = $('pyTo').value;
    if (!f || !to || to < f) { toast(t('"To" date must be after "From".'), 'error'); return; }
    state.preset = 'tersuai'; state.from = f; state.to = to; renderPayroll();
  };
  $('pyFrom').onchange = onDates; $('pyTo').onchange = onDates;

  const ids = emps.map(e => e.id);
  if (!ids.length) { $('pyList').innerHTML = emptyStaff(); $('pyTotal').innerHTML = ''; return; }
  const [att, pr, adv, paidAdv, dues, adStatus] = await Promise.all([
    sb.from('attendance').select('employee_id,work_date,status,ot_hours').gte('work_date', state.from).lte('work_date', state.to).in('employee_id', ids),
    // Semua slip yang BERTINDIH dengan tempoh ini (contoh slip mingguan dalam paparan bulanan).
    sb.from('payroll').select('*').lte('period_start', state.to).gte('period_end', state.from).in('employee_id', ids).order('period_start'),
    sb.from('salary_advances').select('employee_id,amount,advance_date,note,created_at').in('employee_id', ids).order('created_at', { ascending: false }),
    sb.from('payroll').select('employee_id,advance_deduction').eq('status', 'dibayar').in('employee_id', ids),
    sb.rpc('advance_dues', { p_employees: ids }),     // Fasa 45 (ralat sebelum migration: diabaikan, jatuh balik ke baki penuh)
    sb.rpc('advance_status', { p_employees: ids })
  ]);
  if (v !== payrollVersion) return;   // pengguna dah tukar tempoh; abaikan hasil lama
  if (att.error || pr.error || adv.error || paidAdv.error) { $('pyList').innerHTML = `<div class="empty">${t('Could not load payroll data.')}</div>`; return; }
  // Slip tempoh ini (sama tepat: draf/dibayar) dan slip DIBAYAR lain yang bertindih.
  const exactOf = new Map(), paidOther = new Map();
  (pr.data || []).forEach(p => {
    if (p.period_start === state.from && p.period_end === state.to) exactOf.set(p.employee_id, p);
    else if (p.status === 'dibayar') paidOther.set(p.employee_id, [...(paidOther.get(p.employee_id) || []), p]);
  });
  // Baki advance belum ditolak (sen) = semua advance − yang sudah ditolak dalam gaji dibayar
  const balance = new Map();
  (adv.data || []).forEach(a => balance.set(a.employee_id, (balance.get(a.employee_id) || 0) + cents(a.amount)));
  (paidAdv.data || []).forEach(p => balance.set(p.employee_id, (balance.get(p.employee_id) || 0) - cents(p.advance_deduction)));
  // Fasa 45: baki + jumlah KENA BAYAR pada slip ini dari database (satu sumber dengan pay_payroll). Tiada = baki penuh seperti dahulu.
  const dueOf = new Map();
  if (!dues.error && Array.isArray(dues.data)) dues.data.forEach(x => { balance.set(x.employee_id, cents(x.balance)); dueOf.set(x.employee_id, cents(x.due)); });

  const allDays = [];
  for (let d = state.from; d <= state.to; d = addDays(d, 1)) allDays.push(d);
  const paidRow = (e, slip) => { const b = Math.max(0, balance.get(e.id) || 0); return slipRow(e, slip, b, dueOf.has(e.id) ? Math.min(dueOf.get(e.id), b) : b); };

  // Kira dalam sen supaya tiada ralat pecahan.
  const rows = [];
  // Staff mingguan dalam paparan SEBULAN (satu kitaran bulan): SATU kad ringkasan, bukan beberapa kad bertindih.
  // Bayaran dibuat dari paparan minggu (butang minggu dalam kad). Ringkasan hanya membaca slip sedia ada.
  const monthView = isMonthCycle(state.from, state.to);
  const summaries = [];
  const today = todayKL();
  emps.forEach(e => {
    if (monthView && e.pay_type === 'mingguan') {
      const slips = (pr.data || []).filter(p => p.employee_id === e.id);
      // Hari yang belum masuk mana-mana slip (dibayar atau draf), sehingga hari ini sahaja (hari depan belum bekerja).
      const free = allDays.filter(d => d <= today && !slips.some(sl => d >= sl.period_start && d <= sl.period_end));
      if (!e.active && !slips.length) return;
      if (!slips.length && !free.length) return;
      const mine = (att.data || []).filter(a => a.employee_id === e.id && free.includes(a.work_date));
      const ot100 = mine.reduce((acc, a) => acc + Math.round(Number(a.ot_hours) * 100), 0);
      const absHalves = absentRuleOf(e) === 'penuh' ? 0 : mine.reduce((acc, a) => acc + (ABSENT_VALUE[a.status] || 0) * 2, 0);
      const base = rdiv(BigInt(rdiv(free.length * 100, 7)) * BigInt(cents(e.rate)), 100), otAmt = rdiv(BigInt(ot100) * BigInt(cents(e.ot_rate)), 100);
      const est = Math.max(0, base + otAmt - Math.min(absentFull(e, absHalves), base + otAmt));   // anggaran sahaja (tanpa advance)
      // Minggu yang ada hari belum dibayar: butang untuk buka minggu itu dan bayar di sana.
      const weeks = [...new Set(free.map(d => weekStartOf(d, weekStartDay())))];
      summaries.push({ e, list: slips.map(sl => paidRow(e, sl)), free, est, weeks });
      return;
    }
    const others = paidOther.get(e.id) || [];
    const exact = exactOf.get(e.id);
    if (!e.active && !exact && !others.length) return;
    others.forEach(sl => rows.push(paidRow(e, sl)));
    if (exact?.status === 'dibayar') { rows.push(paidRow(e, exact)); return; }

    // Hari yang sudah dibayar dalam slip lain tidak dikira lagi (elak bayar dua kali).
    const covered = new Set(allDays.filter(d => others.some(sl => d >= sl.period_start && d <= sl.period_end)));
    const openDays = allDays.length - covered.size;
    if (covered.size && !openDays && !exact) return;          // semua hari dah dibayar
    const mine = (att.data || []).filter(a => a.employee_id === e.id && !covered.has(a.work_date));
    // Semua dalam integer (separuh hari, jam OT × 100) supaya sama tepat dengan payroll_calc() di database.
    const halves = mine.reduce((acc, a) => acc + DAY_VALUE[a.status] * 2, 0);
    const ot100 = mine.reduce((acc, a) => acc + Math.round(Number(a.ot_hours) * 100), 0);
    const days = halves / 2, ot = ot100 / 100;
    const absent = mine.filter(a => a.status === 'tidak_hadir').length;
    const absHalves = absentRuleOf(e) === 'penuh' ? 0 : mine.reduce((acc, a) => acc + (ABSENT_VALUE[a.status] || 0) * 2, 0);
    const absDays = absHalves / 2;
    const absFull = absentFull(e, absHalves);
    const weeks100 = rdiv(openDays * 100, 7);                 // minggu × 100 (30 hari = 429 → 4.29 minggu)
    const weeks = weeks100 / 100;
    const base = e.pay_type === 'harian' ? rdiv(BigInt(halves) * BigInt(cents(e.rate)), 2)
      : e.pay_type === 'mingguan' ? rdiv(BigInt(weeks100) * BigInt(cents(e.rate)), 100)
      : monthlyBase(cents(e.rate), allDays.filter(d => !covered.has(d)), state.from, state.to);
    const otAmt = rdiv(BigInt(ot100) * BigInt(cents(e.ot_rate)), 100);
    if (covered.size && !exact && base + otAmt === 0) return;  // baki hari tiada gaji
    const items = exact ? slipItems(exact) : itemsFromDb(e.pay_items);   // slip baharu: item tetap dari profil staf
    const allow = itemSum(items, 'add'), ded = itemSum(items, 'ded'), note = exact?.note || '';
    const bal = Math.max(0, balance.get(e.id) || 0), due = dueOf.has(e.id) ? Math.min(dueOf.get(e.id), bal) : bal;
    rows.push(recalc({ e, slip: exact, paid: false, note, from: state.from, to: state.to, partial: covered.size ? openDays : 0, openDays,
      days, ot, absent, absDays, absFull, absDed: 0, weeks, base, otAmt, allow, ded, items, tpl: !exact && items.length > 0, bal, due, rate: Number(e.rate), otRate: Number(e.ot_rate), payType: e.pay_type }));
  });

  const sumRows = summaries.flatMap(x => x.list);
  const total = rows.reduce((acc, r) => acc + r.net, 0) + sumRows.reduce((acc, r) => acc + r.net, 0) + summaries.reduce((acc, x) => acc + x.est, 0);
  const paid = [...rows, ...sumRows].filter(r => r.paid).reduce((acc, r) => acc + r.net, 0);
  $('pyTotal').innerHTML = `<span>${t('Total payroll {d}', { d: esc(dateRange(state.from, state.to)) })}</span><b>${rm(fromCents(total))}</b>`;
  const overlap = rows.filter(r => r.from !== state.from || r.to !== state.to).length;
  $('pyPaid').textContent = `${t('Paid')} ${rm(fromCents(paid))} · ${t('Unpaid')} ${rm(fromCents(total - paid))}`
    + (overlap ? ' · ' + t(overlap === 1 ? 'includes {n} payslip from other pay periods that overlap these dates'
      : 'includes {n} payslips from other pay periods that overlap these dates', { n: overlap }) : '');
  if (!rows.length && !summaries.length) { $('pyList').innerHTML = emptyStaff(); return; }
  // PDF semua / 1 slip setiap staff: kad biasa + slip dalam kad ringkasan mingguan.
  const pdfRows = [...sumRows, ...rows];
  $('pyPdfBtns').hidden = !pdfRows.length || !!one;
  $('pyPdfAll').onclick = () => makePdf(pdfRows, `Payslips_All_${state.from}_${state.to}.pdf`, t('{n} payslips', { n: pdfRows.length }));
  // Kumpulan slip ikut pekerja (baris pekerja sama sentiasa bersebelahan).
  const groups = [];
  rows.forEach((r, i) => {
    const g = groups.at(-1);
    if (g && g.e.id === r.e.id) g.idx.push(i); else groups.push({ e: r.e, idx: [i] });
  });
  const listOf = g => g.idx.map(i => rows[i]);
  const pdfGroups = [...summaries.filter(x => x.list.length).map(x => x.list), ...groups.map(listOf)];
  $('pyPdfCombo').onclick = () => makePdf(pdfGroups, `Payslips_Combined_${state.from}_${state.to}.pdf`,
    t(pdfGroups.length === 1 ? '{n} combined payslip' : '{n} combined payslips', { n: pdfGroups.length }), comboData);

  const monthName = Number(state.from.slice(-2)) === 1
    ? new Date(state.from + 'T00:00:00').toLocaleDateString(locale(), { month: 'long' }) : dateRange(state.from, state.to);
  const summaryHTML = summaries.map((x, k) => {
    const nPaid = x.list.filter(r => r.paid).length, nDraft = x.list.length - nPaid;
    const amount = x.list.reduce((acc, r) => acc + r.net, 0) + x.est;
    const parts = [...(x.list.length ? [t(x.list.length === 1 ? '{n} weekly payslip' : '{n} weekly payslips', { n: x.list.length }), t('{n} paid', { n: nPaid })] : []),
      ...(nDraft ? [t(nDraft === 1 ? '{n} draft' : '{n} drafts', { n: nDraft })] : []),
      ...(x.free.length ? [t(x.free.length === 1 ? '{n} day not paid yet' : '{n} days not paid yet', { n: x.free.length })] : [])];
    const sumKey = `s:${x.e.id}`, sumOpen = !!one || state.openCard === sumKey;
    return `<section class="card slip wk-sum" data-sum="${k}" data-key="${esc(sumKey)}">
      <div class="emp-head slip-head" role="button" tabindex="0" data-toggle aria-expanded="${sumOpen}"><div><b>${esc(x.e.name)}</b><span class="sub">${esc(outletName(x.e.outlet_id))} · ${t('Weekly')} ${rm(x.e.rate)}${t('/week')}</span></div>
        <span class="slip-side"><strong class="wk-amt">${rm(fromCents(amount))}</strong></span><i class="chev" aria-hidden="true"></i></div>
      <div class="slip-body" ${sumOpen ? '' : 'hidden'}>
      <p class="wk-line"><b>${esc(monthName)}:</b> ${esc(parts.join(' · '))}</p>
      <div class="kv-list">
        ${x.list.map(r => `<div class="kv"><span>${esc(dateRange(r.from, r.to))} ${r.paid ? `<span class="pill ok">${t('Paid')}</span>` : `<span class="pill rendah">${t('Draft')}</span>`}</span><b>${rm(fromCents(r.net))}</b></div>`).join('')}
        ${x.free.length ? `<div class="kv"><span>${t(x.free.length === 1 ? '{n} day not in a payslip yet (estimate)' : '{n} days not in a payslip yet (estimate)', { n: x.free.length })}</span><b>≈ ${rm(fromCents(x.est))}</b></div>` : ''}
      </div>
      ${x.weeks.length ? `<p class="note-line small">${icon('lock')}${t('Pay weekly staff from the week view. Open a week:')}</p>
        <div class="wk-weeks">${x.weeks.map(w => `<button class="btn ghost" type="button" data-week="${w}">${esc(dateRange(w, addDays(w, 6)))}</button>`).join('')}</div>` : ''}
      ${x.list.length ? `<div class="dialog-actions">
        <button class="btn ghost" type="button" data-sum-pdf>${icon('receipt')}${t('1 combined slip')}</button>
        <button class="btn ghost" type="button" data-sum-copy>${t('Copy')}</button>
        <button class="btn ghost" type="button" data-sum-history>${icon('history')}${t('History')}</button></div>` : `<div class="dialog-actions">
        <button class="btn ghost" type="button" data-sum-history>${icon('history')}${t('History')}</button></div>`}
      </div>
    </section>`;
  }).join('');

  ensureLabelList();
  $('pyList').innerHTML = summaryHTML + rows.map((r, i) => {
    const st = r.paid ? `<span class="pill ok">${t('Paid')}</span>` : r.slip ? `<span class="pill rendah">${t('Draft')}</span>` : `<span class="pill">${t('Not saved')}</span>`;
    const absentNote = r.absent && !r.absFull ? ` (${t('{n} days absent', { n: r.absent })})` : '';
    const absLine = r.absFull
      ? `<div class="kv"><span>${t('Absent deduction ({n} days)', { n: r.absDays })}</span><b class="neg" data-absded>−${rm(fromCents(r.absDed))}</b></div>` : '';
    const baseLine = r.payType === 'harian'
      ? `<div class="kv"><span>${t('{n} days × {r}', { n: r.days, r: rm(r.rate) })}</span><b>${rm(fromCents(r.base))}</b></div>`
      : r.payType === 'mingguan'
      ? `<div class="kv"><span>${t('{n} weeks × {r}', { n: r.weeks, r: rm(r.rate) })}${absentNote}</span><b>${rm(fromCents(r.base))}</b></div>`
      : `<div class="kv"><span>${r.base === cents(r.rate) ? t('Monthly salary') : t('Monthly salary (pro-rated, {r}/month)', { r: rm(r.rate) })}${absentNote}</span><b>${rm(fromCents(r.base))}</b></div>`;
    const advLine = (r.adv || r.bal)
      ? `<div class="kv"><span>${t('Advance deduction')}${r.paid ? '' : ` (${t('balance')} ${rm(fromCents(r.bal))}${r.due < r.bal ? ' · ' + t('instalment') + ' ' + rm(fromCents(r.due)) : ''})`}</span><b class="neg" data-adv>−${rm(fromCents(r.adv))}</b></div>` : '';
    const own = r.from !== state.from || r.to !== state.to;
    const g = groups.find(x => x.idx[0] === i && x.idx.length > 1);
    const combo = g ? `<div class="combo-bar" data-combo="${groups.indexOf(g)}">
        <div><b>${esc(r.e.name)}</b><span>${t('{n} payslips', { n: g.idx.length })} · ${rm(fromCents(listOf(g).reduce((acc, x) => acc + x.net, 0)))}</span></div>
        <div class="combo-actions"><button class="btn ghost" type="button" data-combo-pdf>${icon('receipt')}${t('1 combined slip')}</button>
        <button class="btn ghost" type="button" data-combo-copy>${t('Copy')}</button></div></div>` : '';
    const openKey = `r:${r.e.id}:${r.from}:${r.to}`, isOpen = !!one || state.openCard === openKey;
    return `${combo}<section class="card slip" data-row="${i}" data-key="${esc(openKey)}">
      <div class="emp-head slip-head" role="button" tabindex="0" data-toggle aria-expanded="${isOpen}"><div><b>${esc(r.e.name)}</b><span class="sub">${esc(outletName(r.e.outlet_id))}${r.e.is_manager ? ' · ' + t('Management level') : ''}${own ? ' · ' + esc(dateRange(r.from, r.to)) : ''}</span></div>
        <span class="slip-side">${st}<strong class="slip-amt" data-net-head>${rm(fromCents(r.net))}</strong></span><i class="chev" aria-hidden="true"></i></div>
      <div class="slip-body" ${isOpen ? '' : 'hidden'}>
      ${r.partial ? `<p class="note-line small">${icon('lock')}${t(r.partial === 1 ? 'Only {n} day not covered by paid payslips is counted.' : 'Only {n} days not covered by paid payslips are counted.', { n: r.partial })}</p>` : ''}
      <div class="kv-list">
        ${baseLine}
        <div class="kv"><span>${t('OT {n} hrs × {r}', { n: r.ot, r: rm(r.otRate) })}</span><b>${rm(fromCents(r.otAmt))}</b></div>
        ${r.paid
          ? `${allowLines(r).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b${v.startsWith('-') ? ' class="neg"' : ''}>${esc(v.startsWith('-') ? '−' + v.slice(1) : v)}</b></div>`).join('')}
              ${r.note && (r.allow || r.ded) ? `<p class="note-line small">${t('Reason: {x}', { x: esc(r.note) })}</p>` : ''}`
          : `<p class="note-line small"><b>${t('Allowances & deductions')}</b></p>
              ${itemsEditorHTML(r.items)}
              ${r.tpl ? `<p class="note-line small">${t('Includes fixed items from the staff profile. Save the draft to keep your changes.')}</p>` : ''}
              <label class="field">${t('Note (optional)')}<input type="text" maxlength="200" value="${esc(r.note)}" data-note></label>`}
        ${absLine}
        ${advLine}
      </div>
      <div class="kv total"><span>${t('Total')}</span><b data-net>${rm(fromCents(r.net))}</b></div>
      ${r.paid ? `<p class="greet-sub">${t('Paid')} ${esc(new Date(r.slip.paid_at).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }))} · ${t('recorded as "Staff Wages"')}</p>` : ''}
      <div class="dialog-actions">
        <button class="btn ghost" type="button" data-pdf>${icon('receipt')}${t('View')}</button>
        <button class="btn ghost" type="button" data-history>${icon('history')}${t('History')}</button>
        <button class="btn ghost" type="button" data-copy>${t('Copy payslip')}</button>
        ${canPay && r.e.active && !r.paid ? `<button class="btn ghost" type="button" data-advance>${t('+ Advance')}</button>` : ''}
        ${r.paid ? '' : `<button class="btn ghost" type="button" data-draft>${t('Save draft')}</button>${canPay ? `<button class="btn primary" type="button" data-pay>${t('Pay')}</button>` : ''}`}
      </div>
      ${!canPay && !r.paid ? `<p class="note-line small">${icon('lock')}${t('Only the owner or admin can pay salaries. Save a draft for them to review and pay.')}</p>` : ''}
      </div>
    </section>`;
  }).join('');

  const rowOf = el => rows[Number(el.closest('[data-row]').dataset.row)];
  const readExtras = card => {
    const x = readItems(card.querySelector('[data-items]'));
    return x.error ? null : { items: x.items, allow: itemSum(x.items, 'add'), ded: itemSum(x.items, 'ded') };
  };
  // Selaraskan baris dengan editor item dan kemas kini jumlah yang dipapar.
  const applyItems = card => {
    const r = rowOf(card), x = readExtras(card);
    if (!x) return;
    r.items = x.items; r.allow = x.allow; r.ded = x.ded; recalc(r);
    card.querySelector('[data-net]').textContent = rm(fromCents(r.net));
    const headNet = card.querySelector('[data-net-head]');
    if (headNet) headNet.textContent = rm(fromCents(r.net));
    const advEl = card.querySelector('[data-adv]');
    if (advEl) advEl.textContent = '−' + rm(fromCents(r.adv));
    const absEl = card.querySelector('[data-absded]');
    if (absEl) absEl.textContent = '−' + rm(fromCents(r.absDed));
  };
  $('pyList').addEventListener('input', e => {
    if (e.target.matches('[data-note]')) { rowOf(e.target).note = e.target.value; return; }
    if (e.target.matches('[data-ilabel],[data-ikind],[data-iamt]')) applyItems(e.target.closest('[data-row]'));
  });

  async function saveDraft(r) {
    const payload = {
      employee_id: r.e.id, period_start: state.from, period_end: state.to, pay_type: r.payType,
      rate: r.rate, days_worked: r.days, ot_hours: r.ot, ot_rate: r.otRate,
      base_amount: fromCents(r.base), ot_amount: fromCents(r.otAmt), allowance: fromCents(r.allow), deduction: fromCents(r.ded),
      absent_days: r.absDays || 0, absent_deduction: fromCents(r.absDed || 0),
      note: (r.note || '').trim() || null,   // nota (pilihan); slip lama tanpa item masih perlukan sebab sebelum bayar
      open_days: r.openDays   // database semak semula semasa bayar (hari yang belum dibayar)
    };
    // Item bernama: hantar bila ada, atau bila slip sedia ada baru dikosongkan. (Tahan sebelum migration Fasa 44.)
    if (r.items?.length || (Array.isArray(r.slip?.items) && r.slip.items.length)) payload.items = itemsToDb(r.items || []);
    const res = r.slip
      ? await sb.from('payroll').update(payload).eq('id', r.slip.id).select('id').maybeSingle()
      : await sb.from('payroll').insert(payload).select('id').maybeSingle();
    if (res.error || !res.data) { toast(t('Could not save draft: ') + errText(res.error), 'error'); return null; }
    r.slip = { ...(r.slip || {}), id: res.data.id, status: 'draf', items: payload.items || [] };
    return res.data.id;
  }

  const copyCombo = async list => {
    const d = comboData(list);
    const lines = [`${t('PAYSLIP (COMBINED)')} — ${d.business}${d.regNo ? ` (${d.regNo})` : ''}`, ...d.info.map(([k, v]) => `${t(k)}: ${v}`),
      ...d.items.map(([k, v]) => `${k}: ${v}`), `${t('TOTAL')}: ${d.total}`, `${t('Status:')} ${d.status}`];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('Combined payslip copied. Paste into WhatsApp.')); }
    catch { toast(t('Copy failed.'), 'error'); }
  };
  // Senarai ikut nama: tekan nama untuk buka payroll dia; satu kad terbuka pada satu masa (paparan sahaja, kiraan tak disentuh).
  const toggleSlip = head => {
    const card = head.closest('.slip'), open = head.getAttribute('aria-expanded') !== 'true';
    $('pyList').querySelectorAll('.slip-head[aria-expanded="true"]').forEach(h => { h.setAttribute('aria-expanded', 'false'); h.closest('.slip').querySelector('.slip-body').hidden = true; });
    head.setAttribute('aria-expanded', String(open));
    card.querySelector('.slip-body').hidden = !open;
    state.openCard = open ? card.dataset.key : null;
    if (open) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $('pyList').addEventListener('keydown', e => {
    const h = e.target.closest?.('.slip-head');
    if (h && h === e.target && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleSlip(h); }
  });
  $('pyList').addEventListener('click', async e => {
    const head = e.target.closest('.slip-head');
    if (head) { toggleSlip(head); return; }
    const wk = e.target.closest('[data-week]');
    if (wk) {
      state.from = wk.dataset.week; state.to = addDays(state.from, 6); state.preset = presetOf(state.from, state.to);
      renderPayroll(); scrollTo({ top: 0 });
      return;
    }
    const sb2 = e.target.closest('[data-sum] button');
    if (sb2) {
      const x = summaries[Number(sb2.closest('[data-sum]').dataset.sum)];
      if (sb2.matches('[data-sum-pdf]')) viewCombo(x.list, [state.from, state.to]);
      else if (sb2.matches('[data-sum-history]')) openHistory(x.e);
      else if (sb2.matches('[data-sum-copy]')) copyCombo(x.list);
      return;
    }
    const cb = e.target.closest('[data-combo] button');
    if (cb) {
      const list = listOf(groups[Number(cb.closest('[data-combo]').dataset.combo)]);
      if (cb.matches('[data-combo-pdf]')) { viewCombo(list, [state.from, state.to]); return; }
      copyCombo(list);
      return;
    }
    const btn = e.target.closest('button');
    if (!btn || !btn.closest('[data-row]')) return;
    const card = btn.closest('[data-row]'), r = rowOf(card);
    if (btn.matches('[data-iadd]')) { addItemRow(card.querySelector('[data-items]')); return; }
    if (btn.matches('[data-idel]')) { btn.closest('[data-item]').remove(); applyItems(card); return; }
    if (btn.matches('[data-copy]')) {
      const d = slipData(r);
      const lines = [`${t('PAYSLIP')} — ${d.business}${d.regNo ? ` (${d.regNo})` : ''}`, ...d.info.map(([k, v]) => `${t(k)}: ${v}`),
        ...d.items.map(([k, v]) => `${k}: ${v}`), `${t('TOTAL')}: ${d.total}`, `${t('Status:')} ${d.status}`];
      try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('Payslip copied. Paste into WhatsApp.')); }
      catch { toast(t('Copy failed.'), 'error'); }
      return;
    }
    if (btn.matches('[data-pdf]')) { viewOne(r); return; }
    if (btn.matches('[data-history]')) { openHistory(r.e); return; }
    if (btn.matches('[data-advance]')) { openAdvance(r.e.id); return; }
    const ex = readItems(card.querySelector('[data-items]'));
    if (ex.error) { toast(t(ex.error), 'error'); return; }
    applyItems(card);   // pastikan baris sepadan dengan apa yang dipapar sebelum simpan/bayar
    if (btn.matches('[data-draft]')) {
      btn.disabled = true;
      if (await saveDraft(r)) { toast(t('Draft saved.')); renderPayroll(); }
      btn.disabled = false;
      return;
    }
    if (btn.matches('[data-pay]')) {
      if (r.net <= 0 && r.adv <= 0) { toast(t('Total is RM 0, nothing to pay.'), 'error'); return; }
      if ((r.allow || r.ded) && !r.items?.length && !(r.note || '').trim()) {
        toast(t('Write the reason for the allowance or deduction before paying.'), 'error');
        card.querySelector('[data-note]')?.focus();
        return;
      }
      const methods = await loadPayMethods();
      $('payInfo').textContent = `${r.e.name} · ${dateRange(r.from, r.to)} · ${rm(fromCents(r.net))}` + (r.adv ? ` (${t('after advance deduction {a}', { a: rm(fromCents(r.adv)) })})` : '');
      $('payMethod').replaceChildren(...methods.map(m => new Option(m, m)));
      $('payDialog').dataset.row = rows.indexOf(r);
      $('payDialog').showModal();
    }
  });

  $('payConfirm').onclick = async () => {
    const r = rows[Number($('payDialog').dataset.row)];
    if (!r) return;
    $('payConfirm').disabled = true;
    const id = await saveDraft(r);            // simpan nilai terkini dahulu
    if (!id) { $('payConfirm').disabled = false; return; }
    // Database kira semula dan tolak bayaran jika angka atau jumlah bersih tak sama dengan yang dipapar.
    const { error } = await sb.rpc('pay_payroll', { p_payroll: id, p_payment_method: $('payMethod').value, p_expected_net: fromCents(r.net) });
    $('payConfirm').disabled = false;
    if (error) {
      toast(t('Payment failed: ') + errText(error), 'error');
      $('payDialog').close();
      renderPayroll();   // papar angka terkini dari database sebelum cuba lagi
      return;
    }
    $('payDialog').close();
    toast(r.net > 0 ? t("{x}'s salary paid and recorded as Staff Wages.", { x: r.e.name }) : t("{x}'s salary is fully covered by advance.", { x: r.e.name }));
    renderPayroll();
  };

  // Senarai advance dalam tempoh ini
  const inPeriod = (adv.data || []).filter(a => a.advance_date >= state.from && a.advance_date <= state.to);
  const empName = id => emps.find(x => x.id === id)?.name || '-';
  // Fasa 45: advance yang masih dibayar balik + butang ubah ansuran (owner/admin).
  const active = (!adStatus.error && Array.isArray(adStatus.data) ? adStatus.data : []).filter(a => cents(a.left_amt) > 0);
  const activeHTML = active.length ? `<p class="note-line small adv-sub"><b>${t('Being repaid')}</b></p>` + active.map(a => `<div class="kv adv-row"><span>${esc(new Date(a.advance_date + 'T00:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' }))} · ${esc(empName(a.employee_id))}${a.note ? ' · ' + esc(a.note) : ''}<small>${esc(rm(a.amount))} · ${a.per_slip ? esc(t('{a} per payslip', { a: rm(a.per_slip) })) : t('all at once')}</small></span><b>${t('balance')} ${rm(a.left_amt)}</b>${canPay ? `<button type="button" class="btn ghost" data-advplan="${esc(a.advance_id)}">${t('Change plan')}</button>` : ''}</div>`).join('') : '';
  $('pyAdvances').innerHTML = `<summary>${t('Advances in this period ({n})', { n: inPeriod.length })} · ${rm(fromCents(inPeriod.reduce((acc, a) => acc + cents(a.amount), 0)))}</summary>
    ${inPeriod.length ? inPeriod.map(a => `<div class="kv"><span>${esc(new Date(a.advance_date + 'T00:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' }))} · ${esc(empName(a.employee_id))}${a.note ? ' · ' + esc(a.note) : ''}</span><b>${rm(a.amount)}</b></div>`).join('')
      : `<p class="note">${t('No advances in this period.')}</p>`}${activeHTML}`;
  $('pyAdvances').onclick = e => {
    const b = e.target.closest('[data-advplan]');
    if (b) openAdvPlan(active.find(x => x.advance_id === b.dataset.advplan));
  };
}

// ================= Dialog =================
function dialogsHTML() {
  const outletSel = session.isOwner && session.outlets.length > 1
    ? `<label class="field">${t('Outlet')}<select id="empOutlet">${session.outlets.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></label>` : '';
  return `
  <dialog id="empDialog"><form id="empForm" class="stack" novalidate>
    <h2 id="empTitle">${t('Add staff')}</h2>
    <label class="field">${t('Name')}<input id="empName" maxlength="120" autocomplete="off"></label>
    <div class="two">
      <label class="field">${t('Position')}<input id="empPosition" maxlength="60" placeholder="${t('Optional')}"></label>
      <label class="field">${t('Phone')}<input id="empPhone" type="tel" maxlength="20" placeholder="${t('Optional')}"></label>
    </div>
    ${outletSel}
    <div class="two">
      <label class="field">${t('Pay type')}<select id="empPayType"><option value="harian">${t('Daily')}</option><option value="mingguan">${t('Weekly')}</option><option value="bulanan">${t('Monthly')}</option></select></label>
      <label class="field" id="empRateLabel">${t('Daily wage (RM)')}<input id="empRate" type="number" inputmode="decimal" min="0" step="0.01"></label>
    </div>
    <label class="field">${t('OT rate per hour (RM)')}<input id="empOt" type="number" inputmode="decimal" min="0" step="0.01" value="0"></label>
    <fieldset class="field plain" id="empAbsBox">
      <legend>${t('If absent')}</legend>
      <select id="empAbsRule" aria-label="${t('If absent')}">${Object.entries(ABSENT_RULES).map(([k, v]) => `<option value="${k}">${t(v)}</option>`).join('')}</select>
      <label class="field" id="empAbsDaysWrap">${t('Working days per month')}<input id="empAbsDays" type="number" inputmode="numeric" min="1" max="31" step="1"></label>
      <label class="field" id="empAbsAmtWrap">${t('Deduction per absent day (RM)')}<input id="empAbsAmt" type="number" inputmode="decimal" min="0" step="0.01"></label>
      <p class="note small" id="empAbsHint"></p>
    </fieldset>
    <fieldset class="field plain" id="empItemsBox">
      <legend>${t('Fixed items on every payslip')}</legend>
      <div id="empItemsHost"></div>
      <p class="note small">${t('Added to each new payslip (e.g. meal allowance). You can still change or remove them on any payslip.')}</p>
    </fieldset>
    ${session.isAdminUp ? `<label class="check"><input type="checkbox" id="empManager"> ${t('Management level')} <small>${t('(pay visible to owner &amp; admin only)')}</small></label>` : ''}
    <button class="btn ghost block" type="button" id="empHistory" hidden>${icon('history')} ${t('Payslip history')}</button>
    <label class="check" id="empActiveWrap"><input type="checkbox" id="empActive" checked> ${t('Still working (active)')}</label>
    <div class="dialog-actions"><button class="btn ghost" type="button" data-close="empDialog">${t('Cancel')}</button><button class="btn primary" id="empSave">${t('Save')}</button></div>
  </form></dialog>

  <dialog id="advPlanDialog"><form id="advPlanForm" class="stack" novalidate>
    <h2>${t('Change repayment')}</h2>
    <p class="note" id="advPlanInfo"></p>
    <label class="field">${t('Deduct per payslip (RM)')}<input id="advPlanAmt" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="${t('Empty = deduct all at once')}"></label>
    <p class="note small">${t('The deduction is capped by the payslip total; anything left is carried to the next payslip.')}</p>
    <div class="dialog-actions"><button class="btn ghost" type="button" data-close="advPlanDialog">${t('Cancel')}</button><button class="btn primary" id="advPlanSave">${t('Save')}</button></div>
  </form></dialog>
  <dialog id="advDialog"><form id="advForm" class="stack" novalidate>
    <h2>${t('Give advance (early pay)')}</h2>
    <label class="field">${t('Staff')}<select id="advEmp"></select></label>
    <label class="field">${t('Amount (RM)')}<input id="advAmount" type="number" inputmode="decimal" min="0.01" step="0.01"></label>
    <label class="field">${t('Repay over (payslips)')}<input id="advSlips" type="number" inputmode="numeric" min="1" max="60" step="1" value="1"></label>
    <p class="note small" id="advSlipsHint"></p>
    <label class="field">${t('Payment method')}<select id="advMethod"></select></label>
    <label class="field">${t('Note')}<input id="advNote" maxlength="120" placeholder="${t('Optional, e.g. house rent')}"></label>
    <p class="note">${t('The advance is recorded as "Staff Wages" today. The amount cannot be changed after saving, but you can change how it is repaid.')}</p>
    <div class="dialog-actions"><button class="btn ghost" type="button" data-close="advDialog">${t('Cancel')}</button><button class="btn primary" id="advSave">${t('Save advance')}</button></div>
  </form></dialog>

  <dialog id="pdfDialog">
    <div class="stack">
      <h2>${t('PDF payslip ready')}</h2>
      <p class="note" id="pdfInfo"></p>
      <button class="btn primary block" type="button" id="pdfShare">${t('Share (WhatsApp, email…)')}</button>
      <button class="btn ghost block" type="button" id="pdfDownload">${t('Download')}</button>
      <div class="dialog-actions"><button class="btn ghost" type="button" data-close="pdfDialog">${t('Close')}</button></div>
    </div>
  </dialog>

  <dialog id="slipDialog" class="slip-dialog">
    <div class="stack">
      <div id="slipView" class="slip-view"></div>
      <div class="dialog-actions">
        <button class="btn ghost" type="button" data-close="slipDialog">${t('Close')}</button>
        <button class="btn ghost" type="button" id="slipDownload">${icon('download')}${t('Download')}</button>
        <button class="btn primary" type="button" id="slipShare">${t('Share')}</button>
      </div>
    </div>
  </dialog>

  <dialog id="histDialog">
    <div class="stack">
      <h2 id="histTitle"></h2>
      <div id="histList" class="stack"></div>
      <div class="dialog-actions"><button class="btn ghost" type="button" data-close="histDialog">${t('Close')}</button></div>
    </div>
  </dialog>

  <dialog id="payDialog">
    <div class="stack">
      <h2>${t('Pay salary')}</h2>
      <p class="greet-sub" id="payInfo"></p>
      <label class="field">${t('Payment method')}<select id="payMethod"></select></label>
      <p class="note">${t('The salary will be recorded as a "Staff Wages" transaction today, and this payslip will be locked.')}</p>
      <div class="dialog-actions"><button class="btn ghost" type="button" data-close="payDialog">${t('Cancel')}</button><button class="btn primary" type="button" id="payConfirm">${t('Confirm payment')}</button></div>
    </div>
  </dialog>`;
}

async function openAdvance(empId) {
  const list = employees.filter(e => e.active);
  if (!list.length) { toast(t('No active staff.'), 'error'); return; }
  $('advEmp').replaceChildren(...list.map(e => new Option(e.name + (session.outlets.length > 1 ? ' · ' + outletName(e.outlet_id) : ''), e.id)));
  if (empId) $('advEmp').value = empId;
  $('advMethod').replaceChildren(...(await loadPayMethods()).map(m => new Option(m, m)));
  $('advForm').reset();
  if (empId) $('advEmp').value = empId;
  syncAdvHint();
  $('advDialog').showModal();
  $('advAmount').focus();
}

// Bahagi sama rata, bundar KE ATAS ke sen (sama dengan give_advance di database): { per, slips, last } dalam sen.
function advSplit(c, n) {
  if (!(c > 0) || !(n >= 1)) return null;
  const per = Math.ceil(c / n), full = Math.floor(c / per), rest = c - full * per;
  return { per, slips: full + (rest > 0 ? 1 : 0), last: rest > 0 ? rest : per };
}
function syncAdvHint() {
  const n = Number($('advSlips').value), sp = advSplit(Math.round(Number($('advAmount').value) * 100), n);
  $('advSlipsHint').textContent = !sp ? '' : n === 1
    ? t('Deducted from the next payslip (up to the payslip total).')
    : t('{n} payslips: {a} each', { n: sp.slips, a: rm(fromCents(sp.per)) }) + (sp.last !== sp.per ? ' · ' + t('the last one {b}', { b: rm(fromCents(sp.last)) }) : '');
}
async function saveAdvance(e) {
  e.preventDefault();
  const amount = Number($('advAmount').value);
  if (!(amount > 0)) { toast(t('Enter an advance amount above RM 0.'), 'error'); return; }
  const slips = Number($('advSlips').value);
  if (!(Number.isInteger(slips) && slips >= 1 && slips <= 60)) { toast(t('Repay over 1 to 60 payslips.'), 'error'); return; }
  const name = employees.find(x => x.id === $('advEmp').value)?.name || '';
  const ask = slips === 1 ? t('Give an advance of {a} to {x}? It cannot be changed after saving.', { a: rm(amount), x: name })
    : t('Give an advance of {a} to {x}, repaid over {n} payslips? The amount cannot be changed after saving.', { a: rm(amount), x: name, n: slips });
  if (!confirm(ask)) return;
  $('advSave').disabled = true;
  const args = { p_employee: $('advEmp').value, p_amount: Math.round(amount * 100) / 100, p_payment_method: $('advMethod').value, p_note: $('advNote').value.trim() || null };
  if (slips > 1) args.p_installments = slips;   // 1 slip = panggilan lama (tahan sebelum migration Fasa 45)
  const { error } = await sb.rpc('give_advance', args);
  $('advSave').disabled = false;
  if (error) { toast(t('Could not save advance: ') + errText(error), 'error'); return; }
  $('advDialog').close();
  toast(t('Advance of {a} for {x} recorded.', { a: rm(amount), x: name }));
  if (state.tab === 'gaji') renderPayroll();
}

// Ubah ansuran advance di tengah jalan (owner/admin; database menyemak).
function openAdvPlan(a) {
  if (!a) return;
  const name = employees.find(x => x.id === a.employee_id)?.name || '';
  $('advPlanInfo').textContent = `${name} · ${rm(a.amount)} · ${t('balance')} ${rm(a.left_amt)}`;
  $('advPlanForm').dataset.id = a.advance_id;
  $('advPlanAmt').value = a.per_slip ?? '';
  $('advPlanDialog').showModal();
  $('advPlanAmt').focus();
}
async function saveAdvPlan(e) {
  e.preventDefault();
  const raw = $('advPlanAmt').value.trim(), amt = raw === '' ? null : Number(raw);
  if (amt !== null && !(amt > 0)) { toast(t('Enter an amount above RM 0, or leave empty to deduct all at once.'), 'error'); return; }
  if (amt !== null && Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-6) { toast(t('Use at most 2 decimals.'), 'error'); return; }
  $('advPlanSave').disabled = true;
  const { error } = await sb.rpc('change_advance_plan', { p_advance: $('advPlanForm').dataset.id, p_per_slip: amt === null ? null : Math.round(amt * 100) / 100 });
  $('advPlanSave').disabled = false;
  if (error) { toast(t('Could not change repayment: ') + errText(error), 'error'); return; }
  $('advPlanDialog').close();
  toast(t('Repayment updated.'));
  if (state.tab === 'gaji') renderPayroll();
}

function bindDialogs(view) {
  $('pdfDownload').onclick = downloadPdf;
  $('pdfShare').onclick = sharePdf;
  $('slipDownload').onclick = async () => { const f = await slipPdf(); if (f) { pdfFile = f; downloadPdf(); } };
  $('slipShare').onclick = async () => {
    const f = await slipPdf();
    if (!f) return;
    pdfFile = f;
    if (navigator.canShare && navigator.canShare({ files: [f] })) sharePdf();
    else downloadPdf();   // pelayar tanpa kongsi fail (cth. komputer): muat turun
  };
  $('advForm').addEventListener('submit', saveAdvance);
  $('advPlanForm').addEventListener('submit', saveAdvPlan);
  ['advAmount', 'advSlips'].forEach(id => $(id).addEventListener('input', syncAdvHint));
  view.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => $(b.dataset.close).close()));
  ['empPayType', 'empAbsRule'].forEach(id => $(id).addEventListener('change', syncRateLabel));
  ['empRate', 'empAbsDays', 'empAbsAmt'].forEach(id => $(id).addEventListener('input', syncRateLabel));
  $('empForm').addEventListener('submit', saveEmployee);
  $('empForm').addEventListener('click', e => {
    const b = e.target.closest('[data-iadd],[data-idel]');
    if (!b) return;
    if (b.matches('[data-iadd]')) addItemRow($('empItemsHost').querySelector('[data-items]'));
    else b.closest('[data-item]').remove();
  });
}
