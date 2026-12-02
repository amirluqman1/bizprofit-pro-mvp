#!/usr/bin/env node
// Bina APK Android NATIF (Capacitor) untuk OutletCFO POS. Kenapa natif dan bukan TWA: Chrome Android tak boleh sambung semula
// printer Bluetooth tanpa sentuhan pengguna (getDevices() dimatikan). App natif memegang sambungan sendiri melalui plugin
// @capacitor-community/bluetooth-le; halaman POS tetap dimuat dari https://outletcfo.app/pos/ (kemas kini web = terus, tanpa APK baru).
//
// Guna (dari folder android/native, selepas `npm ci`):
//   ANDROID_HOME=/var/tmp/android/sdk KEYSTORE=/laluan/outletcfo-release.jks KEY_ALIAS=outletcfo KS_PASS=... \
//     node build.mjs pos [folder-keluar]
// Hasil: <keluar>/<appId>-<versionName>.apk (bertandatangan) + cap jari SHA-256 dicetak.
// Kunci .jks + kata laluan RAHSIA: jangan commit, jangan tampal dalam chat (lihat ../README.md).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const target = process.argv[2];
const outDir = path.resolve(process.argv[3] || path.join(here, 'out'));
const need = n => { if (!process.env[n]) { console.error(`Pembolehubah ${n} diperlukan.`); process.exit(1); } return process.env[n]; };
if (!target || !fs.existsSync(path.join(here, 'targets', `${target}.json`))) { console.error('Guna: node build.mjs <sasaran> [keluar]   (sasaran: pos)'); process.exit(1); }
const SDK = need('ANDROID_HOME'), KS = need('KEYSTORE'), ALIAS = need('KEY_ALIAS'); need('KS_PASS');
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'targets', `${target}.json`), 'utf8'));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const read = f => fs.readFileSync(f, 'utf8'), write = (f, s) => fs.writeFileSync(f, s);

// 1) Folder kerja bersih: package.json + node_modules (pautan) + www (halaman ganti) + capacitor.config.json
const work = path.join(here, 'build', target);
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'www'), { recursive: true });
fs.copyFileSync(path.join(here, 'package.json'), path.join(work, 'package.json'));
fs.symlinkSync(path.join(here, 'node_modules'), path.join(work, 'node_modules'), 'dir');
write(path.join(work, 'www/index.html'), `<!doctype html><meta charset="utf-8"><title>${cfg.appName}</title><meta http-equiv="refresh" content="0;url=${cfg.url}">`);
// Halaman ini dipapar bila ${cfg.url} tak dapat dimuat (cth. kali pertama tanpa internet). Selepas dimuat sekali, service worker POS yang urus mod offline.
write(path.join(work, 'www/error.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${cfg.appName}</title>
<style>body{font-family:sans-serif;background:${cfg.splashColor};color:#1d2b3a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;text-align:center}
div{max-width:320px;padding:24px}button{margin-top:18px;padding:14px 28px;font-size:18px;border:0;border-radius:12px;background:#0f7b55;color:#fff}</style></head>
<body><div><h2>No internet connection</h2><p>Tiada sambungan internet.<br>Connect to the internet and try again.</p>
<button onclick="location.href='${cfg.url}'">Retry / Cuba lagi</button></div></body></html>`);
write(path.join(work, 'capacitor.config.json'), JSON.stringify({
  appId: cfg.appId, appName: cfg.appName, webDir: 'www',
  server: { url: cfg.url, cleartext: false, errorPath: 'error.html' },
  android: { allowMixedContent: false }
}, null, 2));

// 2) Projek Android
const capCli = path.join(here, 'node_modules/@capacitor/cli/bin/capacitor');
const cap = (...a) => run(process.execPath, [capCli, ...a], { cwd: work });
cap('add', 'android'); cap('sync', 'android');
const A = path.join(work, 'android'), main = path.join(A, 'app/src/main');

// 3) Versi
const gradleFile = path.join(A, 'app/build.gradle');
write(gradleFile, read(gradleFile).replace(/versionCode \d+/, `versionCode ${cfg.versionCode}`).replace(/versionName "[^"]*"/, `versionName "${cfg.versionName}"`));

// 4) Manifest: kebenaran Bluetooth Android 12+ tanpa kebenaran lokasi (cara dalam README plugin) + xmlns:tools
const mf = path.join(main, 'AndroidManifest.xml');
let m = read(mf);
if (!m.includes('xmlns:tools')) m = m.replace('<manifest xmlns:android="http://schemas.android.com/apk/res/android">', '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools">');
m = m.replace('<!-- Permissions -->', `<!-- Permissions -->
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" tools:targetApi="s" />`);
write(mf, m);

// 5) Ikon + skrin pembuka
run('python3', ['-I', path.join(here, 'make-assets.py'), path.join(main, 'res'), repo, cfg.splashColor]);

// 6) Bina (belum bertandatangan) kemudian tandatangan dengan apksigner (kata laluan dibaca daripada env, tak masuk fail Gradle)
run('./gradlew', ['assembleRelease'], { cwd: A, env: { ...process.env, ANDROID_HOME: SDK } });
const unsigned = path.join(A, 'app/build/outputs/apk/release/app-release-unsigned.apk');
const apksigner = path.join(SDK, 'build-tools/36.0.0/apksigner');
fs.mkdirSync(outDir, { recursive: true });
const apk = path.join(outDir, `${cfg.appId}-${cfg.versionName}.apk`);
run(apksigner, ['sign', '--ks', KS, '--ks-key-alias', ALIAS, '--ks-pass', 'env:KS_PASS', '--out', apk, unsigned]);
run(apksigner, ['verify', '--print-certs', apk]);
console.log(`SIAP: ${apk}`);
