// Offline POS, Bahagian B: peti keluar (outbox) dalam IndexedDB.
// Setiap bil yang disimpan atau dibayar semasa tiada talian disimpan di sini sehingga berjaya dihantar ke pelayan.
// Rekod: { id (= ID order), outletId, createdAt, updatedAt, cart, pay, error }
//   cart  = troli penuh (garis, penanda saved/origQty/kQty) supaya penghantaran boleh diulang (ID dijana di tablet, upsert abaikan salinan)
//   pay   = null (bil terbuka) | { method, cash, discount, paidAt, expectedSen, receipt }
//   error = teks ralat dari pelayan (bukan ralat rangkaian) bila penghantaran ditolak; rekod TIDAK dibuang, perlu semakan.
// Jangan simpan token atau kata laluan di sini.
const DB = 'bp-pos-outbox', STORE = 'bills';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('NO_IDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('outlet', 'outletId'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
const run = (mode, fn) => open().then(db => new Promise((resolve, reject) => {
  const tx = db.transaction(STORE, mode);
  const out = fn(tx.objectStore(STORE));
  tx.oncomplete = () => resolve(out?.result);
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error);
}));

export const outbox = {
  // Boleh dipakai? (mod peribadi / pelayar lama mungkin tiada IndexedDB)
  async ready() { try { await open(); return true; } catch { return false; } },
  put(bill) { return run('readwrite', s => s.put({ ...bill, updatedAt: Date.now() })); },
  get(id) { return run('readonly', s => s.get(id)); },
  del(id) { return run('readwrite', s => s.delete(id)); },
  async all(outletId) {
    const rows = await run('readonly', s => s.index('outlet').getAll(outletId));
    return (rows || []).sort((a, b) => a.createdAt - b.createdAt);
  },
  async count(outletId) { return (await this.all(outletId)).length; },
  // Minta Chrome jangan padam simpanan POS bila ruang tablet sedikit (bil belum dihantar tak boleh hilang).
  async persist() { try { return await navigator.storage?.persist?.(); } catch { return false; } }
};
