// Android kurulum dosyası (APK). Gradle ve dış kütüphane kullanılmaz: yalnız Google'ın resmî derleme araçları.
// Gerekir: JDK 17+, ANDROID_HOME (build-tools ve platforms). İmza dosyası depoya konmaz:
// DENEME_APK=1: yalnız sanal telefonda denemek için, hata ayıklamaya açık ayrı dosya; kullanıcıya verilmez.
//   IMZA_DOSYASI=/yol/imza.p12 IMZA_PAROLA_DOSYASI=/yol/parola.txt node android/derle.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const kok = import.meta.dirname;
const cikti = path.join(kok, 'build');
fs.mkdirSync(cikti, { recursive: true });

// Yalnız testler için: Android'deki org.json'un bilgisayar karşılığı.
const jar = path.join(cikti, 'json.jar');
if (!fs.existsSync(jar)) {
  const b = Buffer.from(await (await fetch('https://repo1.maven.org/maven2/org/json/json/20250517/json-20250517.jar')).arrayBuffer());
  if (createHash('sha256').update(b).digest('hex') !== '3ea61b2a06e31edf1c91134fe9106b0ebb16628be169f3db75bc7a2b06b45796') throw new Error('json.jar beklenen dosya değil.');
  fs.writeFileSync(jar, b);
}

const { ANDROID_HOME: sdk, IMZA_DOSYASI: imza, IMZA_PAROLA_DOSYASI: parola } = process.env;
if (!sdk || !imza || !parola) throw new Error('ANDROID_HOME, IMZA_DOSYASI ve IMZA_PAROLA_DOSYASI gerekli.');
const son = (d) => path.join(sdk, d, fs.readdirSync(path.join(sdk, d)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
const arac = son('build-tools');
const platform = path.join(son('platforms'), 'android.jar');
const surum = JSON.parse(fs.readFileSync(path.join(kok, '..', 'package.json'), 'utf8')).version;
const [a, b, c] = surum.split('.').map(Number);
const calis = (komut, ...arg) => execFileSync(komut, arg, { stdio: 'inherit', cwd: cikti });
const t = (ad) => path.join(arac, ad);

for (const d of ['sinif', 'dex', 'assets', 'res.zip', 'ham.apk', 'hizali.apk']) fs.rmSync(path.join(cikti, d), { recursive: true, force: true });
for (const d of ['sinif', 'dex']) fs.mkdirSync(path.join(cikti, d));
fs.cpSync(path.join(kok, '..', 'web'), path.join(cikti, 'assets', 'web'), { recursive: true });

// Deneme dosyasına, gerçek Android'de çalışan sınama sınıfı da eklenir.
const deneme = Boolean(process.env.DENEME_APK);
let manifest = path.join(kok, 'AndroidManifest.xml');
if (deneme) {
  const metin = fs.readFileSync(manifest, 'utf8').replace('</manifest>', '<instrumentation android:name=".CihazDenemesi" android:targetPackage="com.trendavci.app" /></manifest>');
  manifest = path.join(cikti, 'AndroidManifest.xml');
  fs.writeFileSync(manifest, metin);
}

calis(t('aapt2'), 'compile', '--dir', path.join(kok, 'res'), '-o', 'res.zip');
calis(t('aapt2'), 'link', ...(deneme ? ['--debug-mode'] : []), '-o', 'ham.apk', '-I', platform, '--manifest', manifest, '-A', 'assets', '--java', 'sinif',
  '--min-sdk-version', '29', '--target-sdk-version', '35', '--version-name', surum, '--version-code', String(a * 10000 + b * 100 + c), 'res.zip');
const java = path.join(kok, 'src/com/trendavci/app');
calis('javac', '-nowarn', '-encoding', 'UTF-8', '--release', '11', '-cp', platform, '-d', 'sinif',
  'sinif/com/trendavci/app/R.java', ...fs.readdirSync(java).map((x) => path.join(java, x)), ...(deneme ? [path.join(kok, 'test/CihazDenemesi.java')] : []));
const siniflar = fs.readdirSync(path.join(cikti, 'sinif'), { recursive: true }).filter((x) => x.endsWith('.class')).map((x) => path.join('sinif', x));
calis(t('d8'), '--release', '--min-api', '29', '--lib', platform, '--output', 'dex', ...siniflar);
calis('zip', '-q', '-j', 'ham.apk', 'dex/classes.dex');
calis(t('zipalign'), '-f', '-P', '16', '4', 'ham.apk', 'hizali.apk');
const apk = path.join(cikti, `TrendAvci-${surum}${deneme ? '-deneme' : ''}.apk`);
calis(t('apksigner'), 'sign', '--ks', imza, '--ks-type', 'PKCS12', '--ks-pass', `file:${parola}`, '--out', apk, 'hizali.apk');
calis(t('apksigner'), 'verify', '--verbose', '--print-certs', apk);
console.log(apk, fs.statSync(apk).size);
