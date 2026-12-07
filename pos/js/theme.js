// Rupa POS: 5 tema, disimpan pada peranti (localStorage), bukan dalam database.
// Gaya sebenar ada dalam pos.css (blok html[data-theme="..."]). Fail ini hanya pilih tema + papar pemilih.
// Skrip kecil di <head> pos/index.html membaca kunci yang sama supaya tiada kelipan; senarai id mesti sama di sana.
import { $, esc, icon, store } from '../../app/js/ui.js';
import { t } from '../../app/js/i18n.js';

const KEY = 'bp.pos.theme';
const LIGHT_KEY = 'bp.pos.theme.light';   // tema cerah terakhir, untuk butang togol
export const DEFAULT = 'default';
const DARK = 'night';

// sw = 4 warna pratonton (latar, rel, butang bayar, warna kategori); bar = warna bar status browser
export const THEMES = [
  { id: 'default', name: 'Cream & Green', sw: ['#F7F5F0', '#1F2A37', '#0F7B55', '#F59E0B'], bar: '#1F2A37' },
  { id: 'kopitiam', name: 'Warm Kopitiam', sw: ['#F3EBE2', '#3B2417', '#B45309', '#E0952A'], bar: '#3B2417' },
  { id: 'modern', name: 'Clean & Modern', sw: ['#F1F5F9', '#FFFFFF', '#1D4ED8', '#0EA5E9'], bar: '#FFFFFF' },
  { id: 'keys', name: 'Colour Keys', sw: ['#F7F5F0', '#1F2A37', '#0F7B55', '#EF4444'], bar: '#1F2A37' },
  { id: 'night', name: 'Night Counter', sw: ['#0F172A', '#0A101E', '#10B981', '#FBBF24'], bar: '#0A101E' }
];
const find = id => THEMES.find(x => x.id === id);

export const currentTheme = () => document.documentElement.dataset.theme || DEFAULT;

export function applyTheme(id) {
  const th = find(id) || find(DEFAULT);
  document.documentElement.dataset.theme = th.id;
  store.set(KEY, th.id);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.bar);
  paint();
}

function paint() {
  const cur = currentTheme();
  document.querySelectorAll('[data-theme-id]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeId === cur)));
  const tg = $('themeToggle');
  if (tg) { tg.innerHTML = icon(cur === DARK ? 'sun' : 'moon'); tg.setAttribute('aria-label', t('Switch light / dark')); tg.title = t('Switch light / dark'); }
}

export function renderThemeList() {
  $('themeList').innerHTML = THEMES.map(th => `<button type="button" class="theme-opt" data-theme-id="${th.id}" aria-pressed="false">
    <span class="theme-sw" aria-hidden="true">${th.sw.map(c => `<i style="background:${c}"></i>`).join('')}</span>
    <span>${esc(t(th.name))}${th.id === DEFAULT ? ` <small class="muted">· ${esc(t('Default'))}</small>` : ''}</span></button>`).join('');
  paint();
}

export function setupTheme() {
  const saved = store.get(KEY);
  applyTheme(find(saved) ? saved : DEFAULT);   // pastikan sepadan walaupun skrip <head> gagal
  renderThemeList();
  $('themeList').addEventListener('click', e => {
    const b = e.target.closest('[data-theme-id]'); if (b) applyTheme(b.dataset.themeId);
  });
  // Togol cepat cerah <-> gelap: ingat tema cerah terakhir
  $('themeToggle').addEventListener('click', () => {
    const cur = currentTheme();
    if (cur === DARK) applyTheme(find(store.get(LIGHT_KEY)) && store.get(LIGHT_KEY) !== DARK ? store.get(LIGHT_KEY) : DEFAULT);
    else { store.set(LIGHT_KEY, cur); applyTheme(DARK); }
  });
}
