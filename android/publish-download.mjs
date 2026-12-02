#!/usr/bin/env node
// Terbitkan APK ke halaman muat turun (https://outletcfo.app/download/): salin fail dengan nama tetap, kira SHA-256 + saiz,
// tulis download/apk.json (halaman membacanya, jadi tak perlu edit HTML). Guna:
//   node android/publish-download.mjs <pos.apk> <backoffice.apk> <versionName>
// Kemudian commit download/ dan push ke main. APK yang diterbitkan ialah AWAM (sesiapa dengan pautan boleh muat turun); ia
// bertandatangan dan tak mengandungi rahsia, dan app tetap perlu log masuk.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [posApk, appApk, version] = process.argv.slice(2);
if (!posApk || !appApk || !version) { console.error('Guna: node android/publish-download.mjs <pos.apk> <backoffice.apk> <versionName>'); process.exit(1); }
const dir = path.join(root, 'download'); fs.mkdirSync(dir, { recursive: true });
const put = (src, name) => {
  const buf = fs.readFileSync(src);
  fs.writeFileSync(path.join(dir, name), buf);
  return { file: name, version, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
};
const out = { updated: new Date().toISOString().slice(0, 10), pos: put(posApk, 'outletcfo-pos.apk'), app: put(appApk, 'outletcfo-backoffice.apk') };
fs.writeFileSync(path.join(dir, 'apk.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
