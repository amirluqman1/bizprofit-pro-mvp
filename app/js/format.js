// Format duit, nombor dan tarikh (waktu Malaysia).
import { getLang, locale } from './i18n.js';
const fmt2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQty = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 3 });

export const rm = n => (n < 0 ? '−' : '') + 'RM ' + fmt2.format(Math.abs(Number(n) || 0));
export const qty = n => fmtQty.format(Number(n) || 0);

// Jumlah duit dalam sen (integer) supaya tiada ralat pecahan.
export const sen = rows => key => rows.reduce((t, r) => t + Math.round(Number(r[key]) * 100), 0);

export const todayKL = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuala_Lumpur' });

// Tarikh kerja dikongsi antara halaman: Rekod (Sales & Key In), Report (harian) dan Staff → Attendance.
// Pilih tarikh di satu tempat, tempat lain terus ikut. Disimpan dalam memori sahaja (bukan localStorage)
// dan hanya untuk hari ia dipilih: buka semula app atau hari bertukar = kembali ke tarikh lalai,
// supaya tak tersilap key in / tanda kehadiran ke tarikh lama. Payroll (julat gaji) TIDAK ikut.
let work = null, workVer = 0;   // work = { d: tarikh dipilih, on: hari ia dipilih }
const workLive = () => !!work && work.on === todayKL();
export const workDate = fallback => (workLive() ? work.d : fallback);
// Nombor versi: halaman yang simpan tarikh sendiri (Report, Attendance) ikut hanya bila tarikh dikongsi berubah.
export const workDateVer = () => (workLive() ? workVer : 0);
export function setWorkDate(d) {
  if (!d || (workLive() && work.d === d)) return;
  work = { d, on: todayKL() }; workVer++;
}
// Tanda input tarikh bila bukan hari ini (warna amber), supaya jelas sedang guna tarikh lain.
export const markNotToday = input => input.classList.toggle('not-today', !!input.value && input.value !== todayKL());
// Ikat input tarikh Rekod: isi dengan tarikh dikongsi, simpan bila ditukar.
export function bindWorkDate(input, fallback) {
  input.value = workDate(fallback);
  markNotToday(input);
  input.addEventListener('change', () => { setWorkDate(input.value); markNotToday(input); });
}

export function addDays(iso, d) {
  const t = new Date(iso + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + d);
  return t.toISOString().slice(0, 10);
}

export function endOfMonth(iso) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// Nama hari & bulan ikut bahasa. Array dikemas kini di tempat yang sama bila bahasa bertukar.
const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_MS = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_MS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
export const DAYS = [];
export const MONTHS = [];
const syncNames = () => {
  DAYS.splice(0, 7, ...(getLang() === 'ms' ? DAYS_MS : DAYS_EN));
  MONTHS.splice(0, 12, ...(getLang() === 'ms' ? MONTHS_MS : MONTHS_EN));
};
syncNames();
window.addEventListener('bp:lang', syncNames);
export const dayName = iso => DAYS[new Date(iso + 'T00:00:00Z').getUTCDay()];

export const dateLong = iso => new Date(iso + 'T00:00:00').toLocaleDateString(locale(),
  { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const dateShort = iso => new Date(iso + 'T00:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

export function dateRange(from, to) {
  if (from === to) return dateLong(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return dateShort(from) + (sameYear ? '' : ' ' + from.slice(0, 4)) + ' – ' + dateShort(to) + ' ' + to.slice(0, 4);
}

// Hari pertama minggu yang mengandungi tarikh d. ws: 0 = Ahad ... 6 = Sabtu (lalai 1 = Isnin).
export const weekStartOf = (d, ws = 1) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() - ws + 7) % 7));

// Skala paksi graf: garisan pada nombor bulat (0, 500, 1k...). Sifar sentiasa dalam julat supaya bar/kawasan
// berpijak pada garis sifar (graf jujur). Pulangkan { lo, hi, ticks }.
export function niceScale(min, max, count = 3) {
  min = Math.min(0, min); max = Math.max(0, max);
  if (max === min) max = min + 100;   // semua sifar: paksi 0–100, bukan 0–1
  const raw = (max - min) / count || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.max(Math.ceil(max / step) * step, lo + step);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return { lo, hi, ticks };
}

// Nombor pendek untuk paksi: 1500 → 1.5k, −200 → −200, 2000000 → 2M.
export const shortNum = v => {
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  const f = (n, u) => s + String(Math.round(n * 10) / 10) + u;
  return a >= 1e6 ? f(a / 1e6, 'M') : a >= 1e3 ? f(a / 1e3, 'k') : f(a, '');
};
