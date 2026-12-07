// Pembantu kecil untuk paparan.
export const $ = id => document.getElementById(id);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// cls pilihan: 'ic-sm' = ikon sebaris dengan teks (saiz ikut fon)
export const icon = (name, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#i-${name}"/></svg>`;

let toastTimer;
export function toast(text, kind = 'ok') {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('error', kind === 'error');
  t.hidden = false;
  // <dialog> modal duduk di "top layer" dan menutup elemen biasa (termasuk toast): mesej ralat dalam dialog tak nampak.
  // Naikkan toast ke top layer juga (Popover API). Pelayar lama: kekal toast biasa.
  try {
    if (!t.hasAttribute('popover')) t.setAttribute('popover', 'manual');
    if (t.matches(':popover-open')) t.hidePopover();
    t.showPopover();
  } catch { /* tak disokong */ }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; try { t.hidePopover(); } catch { /* abaikan */ } }, 3500);
}

// localStorage boleh gagal (mod peribadi, storan disekat) — jangan biar app rosak.
export const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* abaikan */ } }
};

// ---------- Animasi masuk (sekali bila halaman dibuka) ----------
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Bekas ini tak dianimasikan sendiri; anak-anaknya yang muncul satu-satu.
// Senarai panjang (stok, pekerja) TIDAK dipecah: ia muncul sebagai satu blok
// supaya phone tak perlu lukis puluhan animasi serentak (punca tersangkut).
const WRAPPERS = '.stats3, .shortcuts, #pkBody, #rekodBody, .h-bento, .home-grid';
let revealObs = null;

export function animateIn(root) {
  revealObs?.disconnect();
  if (calm() || !('IntersectionObserver' in window)) return;
  const targets = [];
  const walk = el => {
    for (const c of el.children) {
      if (c.hidden || c.tagName === 'DIALOG' || c.tagName === 'SCRIPT') continue;
      if (c.matches(WRAPPERS)) walk(c); else targets.push(c);
    }
  };
  walk(root);
  revealObs = new IntersectionObserver(entries => {
    const shown = entries.filter(e => e.isIntersecting).map(e => e.target);
    shown.forEach((el, i) => {
      revealObs.unobserve(el);
      el.style.setProperty('--d', Math.min(i * 50, 250) + 'ms');
      el.classList.add('in');
      el.addEventListener('animationend', () => { el.classList.remove('rv', 'in'); el.style.removeProperty('--d'); }, { once: true });
    });
  }, { rootMargin: '0px 0px -20px 0px' });
  targets.forEach(el => { el.classList.add('rv'); revealObs.observe(el); });
}

// Nombor naik dari 0 ke nilai sebenar. Elemen: data-count="1630.6" data-fmt="money|int".
const money2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function countUp(root, ms = 900) {
  if (calm()) return;
  root.querySelectorAll('[data-count]').forEach(el => {
    const end = Number(el.dataset.count);
    if (!Number.isFinite(end) || end === 0) return;
    const show = v => {
      if (el.dataset.fmt === 'int') { el.textContent = String(Math.round(v)); return; }
      const t = money2.format(Math.abs(v));
      el.textContent = (v < 0 ? '−' : '') + (el.dataset.fmt === 'rm' ? 'RM ' : '') + t;
    };
    const start = performance.now();
    const step = now => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      show(p < 1 ? end * eased : end);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    show(0);
    requestAnimationFrame(step);
  });
}

// jsPDF dimuat hanya bila diperlukan (tidak melambatkan app). Diguna oleh slip gaji & penyata untung rugi.
const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
export function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = JSPDF_URL;
    sc.onload = () => (window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF')));
    sc.onerror = () => reject(new Error('jsPDF'));
    document.head.append(sc);
  });
}

// Fon asas PDF tiada simbol tolak (−) atau sengkang panjang; guna "-" biasa.
export const pdfText = t => String(t).replace(/−/g, '-').replace(/[—–]/g, '-');
