// Butang Back (Android) / gerak isyarat Back: tutup lapisan paling atas dahulu (troli di phone, tab selain Order),
// BUKAN keluar dari POS. Setiap lapisan menolak satu entri sejarah; Back membuang entri itu dan menutup lapisan.
// Dialog <dialog> tak dikendalikan di sini: Chrome Android 120+ menutupnya sendiri bila Back ditekan.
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
