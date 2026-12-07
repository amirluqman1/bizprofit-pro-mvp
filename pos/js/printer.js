// Printer resit Bluetooth (BLE) + arahan ESC/POS untuk kertas 58mm.
// Terbukti dengan ZyWell Z58-III: servis 000018f0-..., tulis ke 00002af1-... (writeWithoutResponse).
//
// Sambungan: pengguna pilih printer SEKALI (choose). Selepas itu printer disambung semula SENDIRI:
//  - bila POS dibuka semula (start): getDevices() + peranti terakhir yang diingat;
//  - bila sambungan terputus (printer tidur / keluar jangkauan): cuba lagi dengan jeda 1s, 2s, 4s ... maksimum 15s;
//  - bila skrin kembali kelihatan, dan masa cetak (print) kalau belum bersambung.
// Setiap percubaan ada had masa (gatt.connect() asalnya boleh tergantung lama).
import { isNative, nativeBluetooth } from './printer-native.js';
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb', '0000ae00-0000-1000-8000-00805f9b34fb'
];
export const WIDTH = 32;                 // aksara sebaris (58mm, font A)
const CONNECT_MS = 8000;                 // had masa satu percubaan sambung
const PRINT_CONNECT_MS = 6000;           // had masa sambung semasa cetak (peniaga sedang menunggu)
const MAX_AUTO_TRIES = 12;               // selepas ini berhenti sampai skrin dibuka semula / cetak / tekan butang
const STORE = 'bp.pos.printer';
let device = null, channel = null, inflight = null, retryTimer = null, retryN = 0, wanted = false, started = false;
const hooked = new WeakSet();
// Pengangkutan: app Android natif (Capacitor) guna plugin Bluetooth yang boleh sambung semula senyap; Chrome guna Web Bluetooth.
let nativeBt = null;
const bt = () => (isNative() ? (nativeBt ||= nativeBluetooth({ recall })) : navigator.bluetooth);
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn(status()));

export const supported = () => isNative() || 'bluetooth' in navigator;
export const status = () => ({ connected: !!(channel && device?.gatt?.connected), connecting: !!inflight, name: device?.name || '' });
export const onStatus = fn => { listeners.add(fn); return () => listeners.delete(fn); };

// Ingat printer terakhir (id peranti Chrome) supaya sambung semula memilih yang betul, bukan sebarang peranti yang pernah dibenarkan.
const recall = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const remember = d => { try { localStorage.setItem(STORE, JSON.stringify({ id: d.id || '', name: d.name || '' })); } catch { /* abaikan */ } };
// Ada printer yang pernah disambung (dalam ingatan atau tersimpan)? Kalau ada, sambung semula dulu sebelum buka senarai pilih.
export const known = () => !!(device || recall().id);

const withTimeout = (p, ms, onTimeout) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { try { onTimeout?.(); } catch { /* abaikan */ } reject(new Error('TIMEOUT')); }, ms);
  p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
});

function scheduleRetry() {
  if (retryTimer || !wanted || !device || status().connected || retryN >= MAX_AUTO_TRIES) return;
  if (typeof document !== 'undefined' && document.hidden) return;      // jimat bateri; sambung semula bila skrin kelihatan
  const wait = Math.min(1000 * 2 ** retryN, 15000); retryN++;
  retryTimer = setTimeout(async () => { retryTimer = null; if (!(await reconnect())) scheduleRetry(); }, wait);
}

async function attach(dev, ms = CONNECT_MS) {
  device = dev;
  if (!hooked.has(dev)) {          // satu pendengar sahaja setiap peranti, walau berapa kali sambung semula
    hooked.add(dev);
    dev.addEventListener('gattserverdisconnected', () => { channel = null; emit(); retryN = 0; scheduleRetry(); });
  }
  const server = await withTimeout(dev.gatt.connect(), ms, () => dev.gatt.disconnect());
  let found = null;
  for (const s of await server.getPrimaryServices()) {
    for (const c of await s.getCharacteristics()) {
      if (!found && (c.properties.writeWithoutResponse || c.properties.write)) found = c;
    }
  }
  if (!found) throw new Error('No writable channel on this printer');
  channel = found; wanted = true; retryN = 0; clearTimeout(retryTimer); retryTimer = null;
  remember(dev);
  emit();
}

// Pilih printer (perlu sentuhan pengguna). Hanya perlu SEKALI; selepas itu sambung semula automatik.
// remembered: senarai pilih hanya tunjuk printer terakhir (tapis ikut nama), jadi pengguna tekan satu baris sahaja.
export async function choose({ remembered = false } = {}) {
  const nm = remembered ? recall().name : '';
  const opts = nm ? { filters: [{ namePrefix: nm }], optionalServices: SERVICES } : { acceptAllDevices: true, optionalServices: SERVICES };
  const dev = await bt().requestDevice(opts);
  await attach(dev);
}

// Boleh sambung semula TANPA senarai pilih? getDevices() dimatikan secara lalai di Chrome Android (perlu flag),
// jadi selepas POS ditutup dan dibuka semula, satu-satunya jalan ialah senarai pilih (perlu sentuhan pengguna).
export const canReconnect = () => !!(device || bt()?.getDevices);

async function doReconnect(ms) {
  try {
    if (device) { await attach(device, ms); return true; }
    if (!bt()?.getDevices) return false;
    let list = await bt().getDevices();
    const id = recall().id, mine = list.filter(d => d.id === id);
    if (mine.length) list = mine;                      // ada printer terakhir: cuba itu sahaja
    for (const d of list) { try { await attach(d, ms); return true; } catch { /* cuba seterusnya */ } }
  } catch { /* abaikan */ }
  return false;
}

// Sambung semula ke printer yang dikenali. Panggilan serentak berkongsi satu percubaan (tak bertindih).
export function reconnect({ timeout = CONNECT_MS } = {}) {
  if (status().connected) return Promise.resolve(true);
  if (!inflight) { inflight = doReconnect(timeout).finally(() => { inflight = null; emit(); }); emit(); }
  return inflight;
}

// Dipanggil sekali bila POS dibuka: sambung semula, dan teruskan cuba sendiri kalau printer belum hidup.
export async function start() {
  if (!started) {
    started = true;
    wanted = !!recall().id;
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
      if (!document.hidden && wanted && !status().connected) { retryN = 0; reconnect().then(ok => { if (!ok) scheduleRetry(); }); }
    });
  }
  const ok = await reconnect();
  if (!ok) scheduleRetry();
  return ok;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Cetakan automatik yang lewat TIDAK dicetak. Sebelum ini, bila internet perlahan (ambil resit tergantung) atau tablet
// tidur di tengah jalan, resit + laci duit boleh keluar beberapa minit kemudian, "sendiri", ketika juruwang sedang layan
// pelanggan lain. Had: 45 saat dari tekanan butang (since). Lepas itu cetakan dibatalkan (ralat STALE), tekan "Print again".
export const MAX_DELAY_MS = 45000;

// Arahan laci ESC p m t1 t2 (5 bait). Teks resit hanya ASCII 0x20-0x7E + \n, jadi 0x1B hanya muncul dalam arahan kita.
const isKick = (b, i) => b[i] === 0x1B && b[i + 1] === 0x70;
const hasDrawer = b => { for (let i = 0; i + 1 < b.length; i++) if (isKick(b, i)) return true; return false; };
export function stripDrawer(b) {
  const out = [];
  for (let i = 0; i < b.length;) { if (isKick(b, i)) { i += 5; continue; } out.push(b[i++]); }
  return new Uint8Array(out);
}

// Log cetakan (tablet ini sahaja, 40 terakhir): bila setiap cetakan/buka laci berlaku, untuk apa, berjaya atau tidak.
const LOG = 'bp.pos.printlog', LOG_MAX = 40;
export function printLog() { try { return JSON.parse(localStorage.getItem(LOG)) || []; } catch { return []; } }
function addLog(entry) {
  try { localStorage.setItem(LOG, JSON.stringify([entry, ...printLog()].slice(0, LOG_MAX))); } catch { /* abaikan */ }
}

// Satu cetakan pada satu masa. Dua cetakan serentak bercampur bait di printer, dan plugin Bluetooth natif hanya
// ingat SATU panggilan tulis bagi setiap pencirian (panggilan kedua menimpa yang pertama, yang pertama tergantung).
let queue = Promise.resolve();
// label: untuk log (cth. "Receipt #12 · Cash"). since: masa pengguna tekan butang (lalai: sekarang).
export function print(bytes, { label = '', since = Date.now() } = {}) {
  const job = queue.then(() => runJob(bytes, label, since));
  queue = job.catch(() => {});
  return job;
}

async function runJob(bytes, label, since) {
  const notAfter = since + MAX_DELAY_MS;
  const entry = { at: Date.now(), since, label, drawer: false, ok: false };
  const late = () => { if (Date.now() > notAfter) throw new Error('STALE'); };
  try {
    late();
    if (!status().connected && !(await reconnect({ timeout: PRINT_CONNECT_MS }))) throw new Error('NOT_CONNECTED');
    late();
    entry.at = Date.now();
    entry.drawer = hasDrawer(bytes);
    let data = bytes, sent = 0;   // bait yang SUDAH disahkan sampai (chunk yang gagal tak dikira)
    const send = async size => {
      while (sent < data.length) {
        if (!channel) throw new Error('NOT_CONNECTED');
        const part = data.slice(sent, sent + size);
        if (channel.properties.writeWithoutResponse) await channel.writeValueWithoutResponse(part);
        else await channel.writeValueWithResponse(part);
        sent += part.length;
        await sleep(20);
      }
    };
    // Gagal dengan chunk 100: sambung dari bait terakhir yang disahkan dengan chunk 20 (JANGAN hantar semula dari awal).
    // Chunk yang "gagal" (cth. had masa 5s plugin) mungkin SEBENARNYA sudah sampai ke printer, jadi arahan laci dalam
    // baki dibuang: laci tidak boleh dibuka dua kali. Kalau sambungan terputus, sambung semula dahulu; kalau sudah
    // terlalu lewat, berhenti (jangan cetak separuh resit beberapa minit kemudian).
    try { await send(100); } catch (e) {
      entry.retry = String(e?.message || e).slice(0, 80);
      if (!status().connected && !(await reconnect({ timeout: PRINT_CONNECT_MS }))) throw new Error('NOT_CONNECTED');
      late();
      data = stripDrawer(data.slice(sent)); sent = 0;
      await send(20);
    }
    entry.ok = true;
  } catch (e) {
    entry.err = e?.message || String(e);
    throw e;
  } finally {
    entry.end = Date.now();
    addLog(entry);
  }
}

// ---------- ESC/POS ----------
// Hanya ASCII: printer murah tak kenal UTF-8 (huruf berloghat dibuang).
export const ascii = s => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '');
export const lr = (l, r, w = WIDTH) => { l = ascii(l); r = ascii(r); return l.slice(0, Math.max(0, w - r.length - 1)).padEnd(w - r.length) + r; };
export const wrap = (s, w = WIDTH) => {
  const out = []; let line = '';
  ascii(s).split(/\s+/).filter(Boolean).forEach(word => {
    while (word.length > w) { if (line) { out.push(line); line = ''; } out.push(word.slice(0, w)); word = word.slice(w); }
    if ((line + ' ' + word).trim().length > w) { out.push(line); line = word; } else line = (line + ' ' + word).trim();
  });
  if (line) out.push(line);
  return out;
};

export function escpos() {
  const out = [];
  const api = {
    raw: (...b) => { out.push(...b); return api; },
    init: () => api.raw(0x1B, 0x40),
    align: a => api.raw(0x1B, 0x61, { left: 0, center: 1, right: 2 }[a]),
    bold: on => api.raw(0x1B, 0x45, on ? 1 : 0),
    size: (w, h) => api.raw(0x1D, 0x21, ((w - 1) << 4) | (h - 1)),
    text: s => { out.push(...new TextEncoder().encode(ascii(s) + '\n')); return api; },
    line: (ch = '-') => api.text(ch.repeat(WIDTH)),
    feed: n => api.raw(0x1B, 0x64, n),
    cut: () => api.raw(0x1D, 0x56, 0x42, 0x00),
    // Buka laci duit yang dicucuk ke port DK/RJ11 printer: ESC p m t1 t2 (denyut 50ms, rehat 500ms).
    // Hantar untuk pin 2 DAN pin 5 (laci berbeza guna pin berbeza). Printer tanpa laci abaikan.
    drawer: () => api.raw(0x1B, 0x70, 0x00, 0x19, 0xFA, 0x1B, 0x70, 0x01, 0x19, 0xFA),
    bytes: () => new Uint8Array(out)
  };
  return api;
}

// Tukar bait ESC/POS kembali kepada baris teks untuk paparan resit atas skrin (sama persis dengan cetakan).
// Hanya arahan yang escpos() di atas keluarkan difahami: init, align, bold, size, feed, cut, laci.
// Pulangkan [{ text, align: 'left'|'center'|'right', bold, tall, wide }]. Suapan kertas & potong di hujung dibuang.
export function toLines(bytes) {
  const lines = [], dec = new TextDecoder();
  let align = 'left', bold = false, tall = false, wide = false, buf = [];
  const flush = () => { lines.push({ text: dec.decode(new Uint8Array(buf)), align, bold, tall, wide }); buf = []; };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x1B) {
      const c = bytes[i + 1];
      if (c === 0x40) { align = 'left'; bold = tall = wide = false; i += 1; }
      else if (c === 0x61) { align = ['left', 'center', 'right'][bytes[i + 2]] || 'left'; i += 2; }
      else if (c === 0x45) { bold = !!bytes[i + 2]; i += 2; }
      else if (c === 0x64) { for (let n = 0; n < bytes[i + 2]; n++) lines.push({ text: '', align, bold: false, tall: false, wide: false }); i += 2; }
      else if (c === 0x70) i += 4;                       // laci: tiada paparan
      else i += 1;
    } else if (b === 0x1D) {
      const c = bytes[i + 1];
      if (c === 0x21) { const n = bytes[i + 2]; wide = (n >> 4) > 0; tall = (n & 15) > 0; i += 2; }
      else if (c === 0x56) i += 3;                       // potong kertas
      else i += 1;
    } else if (b === 0x0A) flush();
    else buf.push(b);
  }
  if (buf.length) flush();
  while (lines.length && !lines[lines.length - 1].text) lines.pop();
  return lines;
}
