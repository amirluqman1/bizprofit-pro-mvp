// Bina APK Android (TWA, Trusted Web Activity) untuk OutletCFO / OutletCFO POS dengan @bubblewrap/core (pembina TWA rasmi Google).
// APK hanya membuka laman web kita dalam Chrome (tiada bar URL bila domain disahkan); kemas kini app = push ke main, TIDAK perlu bina semula
// kecuali tukar nama, ikon, domain atau versi Android. Printer Bluetooth (Web Bluetooth), service worker & offline POS jalan kerana enjinnya Chrome.
//
// Keperluan (LUAR repo; jangan commit): Android SDK (platforms;android-36, build-tools;35.0.0), JDK 17+, @bubblewrap/core dipasang dengan npm
// dalam folder lain, dan kunci tandatangan .jks + kata laluan. KUNCI YANG SAMA mesti digunakan untuk setiap kemas kini, kalau tidak APK baru
// tak boleh dipasang atas yang lama (pengguna kena nyahpasang dulu).
//   ANDROID_HOME=/var/tmp/android/sdk BUBBLEWRAP=/var/tmp/twa/node_modules/@bubblewrap/core \
//   KEYSTORE=/var/tmp/twa/keys/bizprofit-release.jks KEY_ALIAS=bizprofit KEY_PASS_FILE=/var/tmp/twa/keys/pass.txt \
//   node android/build.js android/bizprofit.json /tmp/keluar
// Hasil: <keluar>/<packageId>-<versionName>.apk (bertandatangan) dan <keluar>/assetlinks.json (untuk /.well-known/ di domain).
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { TwaManifest, TwaGenerator, ConsoleLog } = require(process.env.BUBBLEWRAP || '@bubblewrap/core');

(async () => {
  const [cfgFile, outDir] = process.argv.slice(2);
  if (!cfgFile || !outDir) throw new Error('guna: node android/build.js <config.json> <folder keluar>');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  const SDK = process.env.ANDROID_HOME, KS = process.env.KEYSTORE, ALIAS = process.env.KEY_ALIAS || 'bizprofit';
  const PASS = fs.readFileSync(process.env.KEY_PASS_FILE, 'utf8').trim();
  if (!SDK || !KS) throw new Error('ANDROID_HOME dan KEYSTORE wajib');
  const origin = `https://${cfg.host}`, base = origin + (cfg.basePath || '');
  // ASSET_BASE (pilihan): ambil manifest + ikon dari tempat lain semasa MEMBINA (cth. http://localhost:8765 dari salinan repo, bila
  // sandbox tak boleh capai domain sebenar). Tetapan dalam APK (host, startUrl) kekal domain sebenar.
  const assetBase = process.env.ASSET_BASE ? process.env.ASSET_BASE.replace(/\/$/, '') + (cfg.basePath || '') : base;

  // 1) Mula dari manifest web sebenar, kemudian tetapkan nilai kita (pakej, nama, warna, versi, kunci)
  const m = await TwaManifest.fromWebManifest(assetBase + cfg.manifestPath);
  const ColorLib = require(require.resolve('color', { paths: [process.env.BUBBLEWRAP || __dirname] }));   // pakej 'color' yang sama dengan Bubblewrap
  const C = hex => (ColorLib.default || ColorLib)(hex);   // Bubblewrap perlukan objek Color, bukan teks
  const theme = C(cfg.themeColor), bg = C(cfg.backgroundColor);
  Object.assign(m, {
    packageId: cfg.packageId, host: cfg.host, name: cfg.name, launcherName: cfg.launcherName,
    startUrl: (cfg.basePath || '') + cfg.startPath,
    iconUrl: assetBase + cfg.iconPath, maskableIconUrl: cfg.maskableIconPath ? assetBase + cfg.maskableIconPath : undefined,
    themeColor: theme, themeColorDark: theme, navigationColor: theme, navigationColorDark: theme,
    navigationDividerColor: theme, navigationDividerColorDark: theme, backgroundColor: bg,
    orientation: cfg.orientation || 'default', display: 'standalone', enableNotifications: false, shortcuts: [],
    fallbackType: 'customtabs', minSdkVersion: 24 /* Android 7.0+: androidbrowserhelper 2.8 */, appVersionCode: cfg.versionCode, appVersionName: cfg.versionName,
    signingKey: { path: KS, alias: ALIAS }, fullScopeUrl: new URL(base + '/'), generatorApp: 'bizprofit-android-build'
  });
  const bad = m.validate(); if (bad) throw new Error('twa-manifest tak sah: ' + bad);

  // 2) Jana projek Android (dibina semula dari kosong setiap kali)
  const proj = path.join(outDir, 'projek-' + cfg.packageId);
  fs.rmSync(proj, { recursive: true, force: true }); fs.mkdirSync(proj, { recursive: true });
  await new TwaGenerator().createTwaProject(proj, m, new ConsoleLog('twa'));
  fs.writeFileSync(path.join(proj, 'twa-manifest.json'), JSON.stringify(m.toJson(), null, 2));
  // Kalau manifest/ikon diambil dari ASSET_BASE (cth. localhost), gantikan alamat itu dengan domain sebenar dalam projek yang dijana,
  // supaya APK tak menyimpan alamat tempatan (cth. web_manifest_url).
  if (assetBase !== base) {
    const swap = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'build' && e.name !== '.gradle') swap(f); continue; }
      if (!/\.(xml|json|gradle|java|kt|properties)$/.test(e.name)) continue;
      const t = fs.readFileSync(f, 'utf8'); if (t.includes(assetBase)) fs.writeFileSync(f, t.split(assetBase).join(base)); } };
    swap(proj);
    let left = '';
    try { left = execFileSync('grep', ['-rl', assetBase, proj, '--exclude-dir=build', '--exclude-dir=.gradle'], { encoding: 'utf8' }).trim(); }
    catch (e) { if (e.status !== 1) throw e; }   // grep keluar 1 = tiada padanan (yang kita mahu)
    if (left) throw new Error('alamat tempatan masih ada dalam projek: ' + left);
  }

  // 3) Bina, susun (zipalign) dan tandatangan (apksigner)
  const env = { ...process.env, ANDROID_HOME: SDK, ANDROID_SDK_ROOT: SDK };
  execFileSync('bash', ['./gradlew', 'assembleRelease', '--no-daemon', '-q'], { cwd: proj, env, stdio: 'inherit' });
  const bt = path.join(SDK, 'build-tools', fs.readdirSync(path.join(SDK, 'build-tools')).sort().pop());
  const unsigned = path.join(proj, 'app/build/outputs/apk/release/app-release-unsigned.apk');
  const aligned = path.join(outDir, 'aligned.apk'), apk = path.join(outDir, `${cfg.packageId}-${cfg.versionName}.apk`);
  execFileSync(path.join(bt, 'zipalign'), ['-f', '-p', '4', unsigned, aligned]);
  execFileSync(path.join(bt, 'apksigner'), ['sign', '--ks', KS, '--ks-key-alias', ALIAS, '--ks-pass', 'env:BP_KS_PASS', '--key-pass', 'env:BP_KS_PASS', '--out', apk, aligned],
    { env: { ...env, BP_KS_PASS: PASS } });
  fs.rmSync(aligned, { force: true });
  execFileSync(path.join(bt, 'apksigner'), ['verify', apk]);

  // 4) Cap jari kunci -> assetlinks.json (letak di https://<domain>/.well-known/assetlinks.json)
  const list = execFileSync('keytool', ['-list', '-v', '-keystore', KS, '-alias', ALIAS, '-storepass', PASS], { encoding: 'utf8' });
  const sha = (list.match(/SHA256:\s*([0-9A-F:]{95})/) || [])[1];
  const linksFile = path.join(outDir, 'assetlinks.json');
  const links = fs.existsSync(linksFile) ? JSON.parse(fs.readFileSync(linksFile, 'utf8')) : [];
  if (!links.some(l => l.target.package_name === cfg.packageId)) links.push({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: cfg.packageId, sha256_cert_fingerprints: [sha] } });
  fs.writeFileSync(linksFile, JSON.stringify(links, null, 2) + '\n');
  console.log(`SIAP: ${apk}\nassetlinks: ${linksFile} (cap jari ${sha})`);
})().catch(e => { console.error('GAGAL:', e.message); if (process.env.DEBUG_BUILD) console.error(e.stack); process.exit(1); });
