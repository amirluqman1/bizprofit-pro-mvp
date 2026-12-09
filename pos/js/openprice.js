// Harga terbuka (Fasa 44): menu tanpa harga tetap. Ketuk menu → kalkulator harga → harga dimasukkan ke troli.
// Taip digit sahaja, 2 digit terakhir = sen (macam app bank / mesin kira): 1 → 0.01, 250 → 2.50, 1235 → 12.35.
// Pangkalan data hanya terima 0.01 hingga 99,999.99 untuk menu bertanda open_price (lihat migration Fasa 44).
import { $, esc } from '../../app/js/ui.js';
import { t } from '../../app/js/i18n.js';
import { rm } from '../../app/js/format.js';
import { inject } from './inject.js';

export const MAX_SEN = 9999999;   // RM 99,999.99
let open = null;                  // { digits, resolve }

const cents = () => Number(open?.digits || 0);
function paint() {
  const c = cents();
  $('opAmount').textContent = rm(c / 100);
  $('opAmount').classList.toggle('empty', c === 0);
  $('opOk').disabled = c <= 0;
}
function press(k) {
  if (!open) return;
  if (k === 'back') open.digits = open.digits.slice(0, -1);
  else if (k === 'clear') open.digits = '';
  else {
    const next = (open.digits + k).replace(/^0+/, '');
    if (Number(next || 0) > MAX_SEN) return;   // lebih RM 99,999.99: abaikan
    open.digits = next;
  }
  paint();
}
function finish(v) {
  if (!open) return;
  const { resolve } = open; open = null;
  if ($('opDialog').open) $('opDialog').close();
  resolve(v);
}

// Pulangkan harga dalam RM (cth. 12.35) atau null bila dibatalkan.
export function askPrice(menu) {
  if (open) return Promise.resolve(null);
  return new Promise(resolve => {
    open = { digits: '', resolve };
    $('opName').textContent = menu.name;
    paint();
    $('opDialog').showModal();
  });
}

export function setupOpenPrice() {
  open = null;
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', 'back'];
  inject('openprice', `
  <dialog id="opDialog"><div class="stack">
    <h2 id="opName"></h2>
    <p class="muted small">${t('Open price: type the price for this sale.')}</p>
    <div class="op-amount" id="opAmount" aria-live="polite"></div>
    <div class="op-pad">${keys.map(k => `<button type="button" class="op-key" data-k="${k}" ${k === 'back' ? `aria-label="${esc(t('Delete'))}"` : ''}>${k === 'back' ? '⌫' : k}</button>`).join('')}</div>
    <button type="button" class="btn link" id="opClear">${t('Clear')}</button>
    <div class="dialog-actions">
      <button type="button" class="btn ghost" id="opCancel">${t('Cancel')}</button>
      <button type="button" class="btn primary big" id="opOk" disabled>${t('Add to order')}</button>
    </div>
  </div></dialog>`);
  const dlg = $('opDialog');
  dlg.querySelector('.op-pad').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
  $('opClear').onclick = () => press('clear');
  $('opCancel').onclick = () => finish(null);
  $('opOk').onclick = () => { if (cents() > 0) finish(cents() / 100); };
  dlg.addEventListener('cancel', () => finish(null));   // Esc / butang Back
  dlg.addEventListener('close', () => finish(null));
  dlg.addEventListener('keydown', e => {                // papan kekunci fizikal
    if (/^\d$/.test(e.key)) { press(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { press('back'); e.preventDefault(); }
    else if (e.key === 'Enter') { if (cents() > 0) finish(cents() / 100); e.preventDefault(); }
  });
}
