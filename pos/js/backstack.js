// Butang Back (Android) / gerak isyarat Back: tutup lapisan paling atas dahulu (troli di phone, tab selain Order),
// BUKAN keluar dari POS. Setiap lapisan menolak satu entri sejarah; Back membuang entri itu dan menutup lapisan.
// Dialog <dialog> juga dapat lapisan (lihat showModal di bawah): WebView APK TIDAK menutup dialog sendiri bila Back, jadi tanpa ini Back keluar dari POS.
const layers = [];      // { id, close }
let quiet = 0;          // popstate yang kita cetuskan sendiri (history.back selepas lapisan ditutup oleh UI)

export function pushLayer(id, close) {
  if (layers.some(l => l.id === id)) return;
  layers.push({ id, close });
  try { history.pushState({ bpLayer: id }, ''); } catch { /* abaikan */ }
}

// Dipanggil bila UI sendiri menutup lapisan (butang "Kembali", bayar siap, dll.): buang entri sejarah yang sepadan.
export function dropLayer(id) {
  const i = layers.findIndex(l => l.id === id);
  if (i < 0) return;
  const top = i === layers.length - 1;
  layers.splice(i, 1);
  if (top && history.state?.bpLayer === id) { quiet++; history.back(); }
}

addEventListener('popstate', () => {
  if (quiet) { quiet--; return; }
  const l = layers.pop();
  if (l) l.close();
});

// Setiap dialog modal yang dibuka menjadi satu lapisan: Back menutup dialog teratas (APK/WebView), bukan keluar POS.
// Bila dialog ditutup oleh UI (Close, Add, bayar siap) atau oleh Chrome sendiri, entri sejarahnya dibuang melalui dropLayer.
const origShowModal = HTMLDialogElement.prototype.showModal;
let dlgSeq = 0;
HTMLDialogElement.prototype.showModal = function () {
  origShowModal.call(this);   // lontar ralat kalau sudah terbuka: jangan tolak lapisan dua kali
  const id = 'dlg:' + (this.id || (this._bpLayer ||= ++dlgSeq));
  pushLayer(id, () => this.close());
  this.addEventListener('close', () => dropLayer(id), { once: true });
};

// APK natif (Capacitor): Android menutup app terus bila Back ditekan KECUALI plugin @capacitor/app dipasang dan JS menangkap event "backButton".
// Ada lapisan terbuka (dialog/troli/tab) => history.back() (popstate di atas menutupnya); tiada => keluar app seperti biasa.
// APK lama (tanpa plugin App): isPluginAvailable palsu, tiada apa berlaku (Back kekal keluar app, tiada ralat).
const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
if (cap?.isNativePlatform?.() && cap.isPluginAvailable?.('App') && typeof cap.addListener === 'function') {
  cap.addListener('App', 'backButton', () => {
    if (layers.length) history.back();
    else cap.nativePromise?.('App', 'exitApp', {});
  });
}
