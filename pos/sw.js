// Service worker POS (Offline POS Bahagian A): simpan fail app supaya POS boleh dibuka tanpa internet.
// Strategi: rangkaian dahulu (versi terkini bila ada talian), jatuh balik ke simpanan bila rangkaian gagal atau lambat.
// Panggilan ke Supabase TIDAK disentuh (data diurus oleh pos/js/offline.js).
// Tambah fail JS/CSS baharu dalam pos/ atau app/js yang diimport POS? Tambah ke SHELL dan naikkan CACHE.
const CACHE = 'bizprofit-pos-v27';
const SHELL = [
  './', './index.html', './pos.css', './manifest.webmanifest',
  './js/app.js', './js/printer.js', './js/printer-native.js', './js/shift.js', './js/modifiers.js', './js/inject.js', './js/refund.js', './js/theme.js', './js/menu-edit.js', './js/offline.js', './js/outbox.js', './js/backstack.js', './js/calc.js', './js/split.js', './js/openprice.js',
  '../config.js',
  '../app/js/ui.js', '../app/js/session.js', '../app/js/i18n.js', '../app/js/i18n-ms.js', '../app/js/format.js',
  '../app/icons/icon-192.png', '../app/icons/icon-512.png'
];
// Pustaka luar (versi tetap): cuba simpan, tapi jangan gagalkan pemasangan jika CDN tak dapat dicapai.
const CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.81.1/dist/umd/supabase.js',
  'https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&family=Nunito:wght@600;700;800&family=Inter:wght@500;600;700&family=Manrope:wght@500;600;700;800&display=swap'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    await Promise.allSettled(CDN.map(u => cache.add(u)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('bizprofit-pos-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isFont = url => url.hostname === 'fonts.gstatic.com';
const isCdn = url => url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com';

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('.supabase.co')) return;        // data: bukan urusan SW
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !isFont(url) && !isCdn(url)) return;   // selain itu biar pelayar uruskan

  // Fon dan pustaka versi tetap: simpanan dahulu (tak berubah). Selebihnya: rangkaian dahulu.
  e.respondWith(isFont(url) || url.pathname.includes('supabase-js@') ? cacheFirst(req) : networkFirst(req, req.mode === 'navigate'));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

async function networkFirst(req, isNav) {
  const cache = await caches.open(CACHE);
  const key = isNav ? './index.html' : req;               // halaman: ?outlet=... tetap guna index.html yang sama
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);    // rangkaian lambat = anggap putus, guna simpanan
    const res = await fetch(req, { signal: ctl.signal, cache: 'no-cache' });
    clearTimeout(timer);
    if (res.ok || res.type === 'opaque') cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key, { ignoreSearch: !isNav });
    if (hit) return hit;
    throw err;
  }
}
