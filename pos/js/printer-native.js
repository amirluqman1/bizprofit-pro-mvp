// Penyesuai Bluetooth natif untuk app Android (Capacitor, plugin @capacitor-community/bluetooth-le).
// Chrome Android tak boleh sambung semula printer tanpa sentuhan pengguna (getDevices() dimatikan), jadi app natif memegang
// sambungan sendiri. Penyesuai ini MENIRU bentuk Web Bluetooth (requestDevice / getDevices / gatt.connect / pencirian tulis)
// supaya semua logik dalam printer.js (sambung semula, had masa, cetak sambung dari bait terakhir) kekal dan tak perlu ditulis dua kali.
//
// Halaman web dimuat dari alamat jauh (outletcfo.app), jadi tiada @capacitor/core dibundel: kita panggil jambatan natif yang
// disuntik Capacitor terus (`Capacitor.nativePromise` dan `Capacitor.addListener`). Data ditulis sebagai rentetan heks (cara plugin).
// Di Chrome biasa (tiada window.Capacitor) fail ini tak buat apa-apa.
const PLUGIN = 'BluetoothLe';
const CONNECT_MS = 7500;     // had masa sambungan di sebelah natif (printer.js ada had masa sendiri yang lebih ketat)

const cap = () => (typeof window !== 'undefined' ? window.Capacitor : undefined);
export const isNative = () => !!(cap()?.isNativePlatform?.() && typeof cap().nativePromise === 'function');
const call = (method, opts) => cap().nativePromise(PLUGIN, method, opts);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

let ready = null;   // initialize() sekali sahaja (minta kebenaran Bluetooth Android bila perlu)
const init = () => (ready ||= call('initialize', { androidNeverForLocation: true }).catch(e => { ready = null; throw e; }));

function makeChar(id, service, c) {
  const p = c.properties || {};
  const w = method => part => call(method, { deviceId: id, service, characteristic: c.uuid, value: hex(part) });
  return { uuid: c.uuid, properties: { writeWithoutResponse: !!p.writeWithoutResponse, write: !!p.write },
    writeValueWithoutResponse: w('writeWithoutResponse'), writeValueWithResponse: w('write') };
}

function makeDevice(id, name) {
  const watchers = new Set(); let connected = false, hooked = false;
  const hook = () => {   // satu pendengar putus-sambung sahaja setiap peranti
    if (hooked) return; hooked = true;
    cap().addListener(PLUGIN, `disconnected|${id}`, () => { connected = false; watchers.forEach(fn => fn()); });
  };
  return {
    id, name: name || '',
    gatt: {
      get connected() { return connected; },
      async connect() {
        await init(); hook();
        await call('connect', { deviceId: id, timeout: CONNECT_MS });
        connected = true;
        return {
          async getPrimaryServices() {
            const r = await call('getServices', { deviceId: id });
            return (r?.services || []).map(s => ({ uuid: s.uuid, getCharacteristics: async () => (s.characteristics || []).map(c => makeChar(id, s.uuid, c)) }));
          }
        };
      },
      disconnect() { connected = false; call('disconnect', { deviceId: id }).catch(() => { /* abaikan */ }); }
    },
    addEventListener(type, fn) { if (type === 'gattserverdisconnected') watchers.add(fn); }
  };
}

// recall(): fungsi yang pulangkan {id, name} printer terakhir (dari printer.js), supaya getDevices() boleh pulangkan terus
// printer itu tanpa mengimbas dan tanpa sentuhan pengguna (inilah beza utama dengan Chrome).
export function nativeBluetooth({ recall }) {
  const devices = new Map();
  const get = (id, name) => { if (!devices.has(id)) devices.set(id, makeDevice(id, name)); return devices.get(id); };
  return {
    async requestDevice(opts = {}) {
      await init();
      const namePrefix = opts.filters?.find(f => f.namePrefix)?.namePrefix;
      const d = await call('requestDevice', namePrefix ? { namePrefix } : {});
      return get(d.deviceId, d.name);
    },
    async getDevices() { const r = recall(); return r.id ? [get(r.id, r.name)] : []; }
  };
}
