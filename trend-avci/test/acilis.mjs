// Silinmiş Windows klasörleriyle açılışı gerçek Electron'da dener. Koşullar arayuz.mjs ile aynıdır.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const { Vault } = require('../desktop/core/vault.js');
const gecici = () => mkdtemp(path.join(tmpdir(), 'trend-'));

async function ac(eksik, klasor) {
  const surec = spawn(require('electron'), ['--remote-debugging-port=0', path.join(import.meta.dirname, 'deneme-main.cjs')], { env: { ...process.env, TREND_DENEME: klasor, TREND_EKSIK: eksik }, stdio: ['ignore', 'pipe', 'pipe'] });
  const d = { surec, cikti: '', hata: '' };
  surec.stdout.on('data', (x) => { d.cikti += x; });
  surec.stderr.on('data', (x) => { d.hata += x; });
  d.bitti = new Promise((tamam) => { surec.on('close', tamam); });
  return d;
}
const bekle = (ms) => new Promise((tamam) => { setTimeout(tamam, ms); });

async function pencere(d) {
  let adres;
  for (let i = 0; i < 100 && !adres; i += 1) { adres = /DevTools listening on (ws:\S+)/.exec(d.hata)?.[1]; await bekle(200); }
  assert.ok(adres, `Program açılmadı:\n${d.hata}`);
  const baglam = (await chromium.connectOverCDP(adres)).contexts()[0];
  const s = baglam.pages()[0] ?? await baglam.waitForEvent('page', { timeout: 15_000 });
  s.setDefaultTimeout(15_000);
  return s;
}
const cek = async (s, ad) => { if (process.env.GORUNTU_KLASORU) await s.screenshot({ path: path.join(process.env.GORUNTU_KLASORU, `${ad}.png`) }); };
// deneme-main.cjs'deki taklit hesap koruması.
const koruma = { protect: (b) => Buffer.from(b).reverse(), unprotect: (b) => Buffer.from(b).reverse() };

// 1. Dört klasör de yok: pencere yine açılmalı.
const a = await ac('downloads,documents,desktop,videos', await gecici());
try {
  const s = await pencere(a);
  await s.locator('nav button', { hasText: 'Keşfet' }).first().waitFor();
  assert.doesNotMatch(a.cikti, /HATA KUTUSU/);
  console.log('Eksik klasörlerle açıldı.');
} finally {
  a.surec.kill();
}

// 2. Giderilemeyen açılış hatası: nedeni gösterilmeli ve program arka planda kalmamalı.
const b = await ac('userData', await gecici());
const kod = await Promise.race([b.bitti, bekle(20_000).then(() => 'kapanmadı')]);
if (kod === 'kapanmadı') b.surec.kill();
assert.equal(kod, 1);
assert.match(b.cikti, /HATA KUTUSU Trend Avcı açılamadı .*\n\nFailed to get 'userData' path/);
console.log('Açılış hatası gösterildi ve program kapandı.');

// 3. Birbirine uymayan iki anahtar dosyası: parola sorulmalı, girilince kayıtlar açılmalı.
{
  const klasor = await gecici();
  const kasa = path.join(klasor, 'kasa');
  const v = new Vault(kasa, koruma);
  await v.start();
  const eski = await readFile(path.join(kasa, 'auto.bin'));
  v.reset();
  await v.create('deneme parolası');
  v.setSecret('gemini', 'anahtar-1');
  await writeFile(path.join(kasa, 'auto.bin'), eski);
  const c = await ac('', klasor);
  try {
    const s = await pencere(c);
    await s.getByText('Daha önce belirlediğin parolayı girersen').waitFor();
    await cek(s, 'parola-sor');
    await s.fill('input[placeholder="Parola"]', 'deneme parolası');
    await s.click('button[type=submit]');
    await s.locator('nav button', { hasText: 'Ayarlar' }).first().click();
    await s.getByRole('tab', { name: 'Servisler' }).click();
    await s.getByText('Kayıtlı ✓').first().waitFor();
    console.log('Uymayan anahtarda parola soruldu, kayıtlar açıldı.');
  } finally {
    c.surec.kill();
  }
}

// 4. Hiç okunamayan kayıt: anahtarlar yeniden girilip kaydedilebilmeli.
{
  const klasor = await gecici();
  const kasa = path.join(klasor, 'kasa');
  await new Vault(kasa, koruma).start();
  await writeFile(path.join(kasa, 'auto.bin'), 'bozuk');
  const c = await ac('', klasor);
  try {
    const s = await pencere(c);
    const dugme = s.getByRole('button', { name: 'Anahtarlarımı yeniden gireceğim' });
    await dugme.waitFor();
    await cek(s, 'okunamadi');
    await dugme.click();
    await s.fill('input[aria-label="Google Gemini"]', 'anahtar-2');
    await cek(s, 'anahtar-gir');
    await s.locator('.key-row', { hasText: 'Google Gemini' }).getByRole('button', { name: 'Kaydet' }).click();
    await s.getByText('Kayıtlı ✓').first().waitFor();
    console.log('Okunamayan kayıtta anahtar yeniden girildi.');
  } finally {
    c.surec.kill();
  }
}
process.exit(0);
