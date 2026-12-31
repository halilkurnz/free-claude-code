// Telefon sürümünün kuralları masaüstüyle aynı mı? Java bölümü, javac ve android/build/json.jar varsa çalışır (node android/derle.mjs indirir).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const kok = path.join(import.meta.dirname, '..');
const kaynak = (ad) => fs.readFileSync(path.join(kok, 'android/src/com/trendavci/app', `${ad}.java`), 'utf8');
const { BUILTIN_HOSTS, AUTH } = require('../desktop/core/netguard.js');
const jar = path.join(kok, 'android/build/json.jar');
const hazir = fs.existsSync(jar) && spawnSync('javac', ['-version']).status === 0;

test('android: arayüzün kullandığı her işlem telefonda da var', () => {
  const kullanilan = new Set();
  const gez = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) gez(p);
      else for (const m of fs.readFileSync(p, 'utf8').matchAll(/call\((?:android \? )?'([a-z]+\.\w+)'/g)) kullanilan.add(m[1]);
    }
  };
  gez(path.join(kok, 'web/js'));
  const java = new Set([...kaynak('AnaEkran').matchAll(/case "([a-z]+\.\w+)"/g)].map((m) => m[1]));
  for (const ad of ['vault.create', 'vault.unlock', 'file.share', 'file.write']) assert.ok(java.has(ad), ad);
  const eksik = [...kullanilan].filter((m) => !java.has(m) && m !== 'output.choose' && m !== 'output.reset');
  assert.deepEqual(eksik, []);
});

test('android: bütün işlemler (açılış dışındakiler) kasa açılmadan çalışmaz', () => {
  const [once] = kaynak('AnaEkran').split('kasa.acikOlmali();');
  assert.deepEqual([...once.matchAll(/case "([a-z]+\.\w+)"/g)].map((m) => m[1]),
    ['app.info', 'vault.status', 'vault.start', 'vault.create', 'vault.unlock', 'vault.lock', 'vault.reset']);
});

test('android: güvenlik ayarları ve içerik kuralı masaüstüyle aynı', () => {
  const csp = (s) => [...s.match(/CSP = ([^;]*?;[^]*?none'");/)[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('');
  assert.equal(csp(kaynak('AnaEkran')), csp(fs.readFileSync(path.join(kok, 'desktop/main.js'), 'utf8')));
  const manifest = fs.readFileSync(path.join(kok, 'android/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /allowBackup="false"/);
  assert.deepEqual([...manifest.matchAll(/uses-permission android:name="android\.permission\.(\w+)"/g)].map((m) => m[1]), ['INTERNET', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS']);
  assert.doesNotMatch(kaynak('AnaEkran'), /setWebContentsDebuggingEnabled|setAllowFileAccess\(true|setAllowContentAccess\(true/);
});

test('android: Java güvenlik denemeleri (kasa, ağ kapısı, scrypt)', { skip: !hazir && 'javac ya da json.jar yok' }, () => {
  const cikti = fs.mkdtempSync(path.join(os.tmpdir(), 'trend-java-'));
  const src = path.join(kok, 'android/src/com/trendavci/app');
  const env = { ...process.env, JAVA_TOOL_OPTIONS: '' };
  execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-cp', jar, '-d', cikti, ...['Hata', 'Scrypt', 'Kasa', 'AgKapisi'].map((a) => path.join(src, `${a}.java`)), path.join(kok, 'android/test/Deneme.java')], { env });
  const calis = (...a) => execFileSync('java', ['-Dfile.encoding=UTF-8', '-cp', `${cikti}${path.delimiter}${jar}`, 'com.trendavci.app.Deneme', ...a], { env, encoding: 'utf8' });
  assert.match(calis(), /tamam \d+/);
  const [hostlar, ...yetkiler] = calis('liste').trim().split('\n');
  assert.deepEqual(hostlar.split(' ').sort(), [...BUILTIN_HOSTS].sort());
  const java = Object.fromEntries(yetkiler.map((l) => [l.split(' ')[0], l.slice(l.indexOf('[') + 1, -1).split(', ')]));
  assert.deepEqual(Object.keys(java).sort(), Object.keys(AUTH).sort());
  for (const [ad, k] of Object.entries(AUTH)) {
    const [baslik, deger] = k.query ? [`?${k.query}`, 'X'] : Object.entries(k.header('X'))[0];
    assert.deepEqual(java[ad], [k.host ?? 'null', k.path, baslik, deger.replace(/X$/, '')], ad);
  }
});
