// Telefon boyutunda arayüz denemesi: gerçek arayüz + telefon köprüsünün taklidi (Java yerine masaüstü çekirdeği). Playwright gerekir.
// Android'in kendisini (WebView, TTS, MediaStore, paylaşma) denemez.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const { Vault } = require('../desktop/core/vault.js');
const { NetGuard } = require('../desktop/core/netguard.js');
const { Files } = require('../desktop/core/files.js');
const { createApi } = require('../desktop/core/api.js');
const { transport, ses, wav } = require('./sahte-ag.cjs');

const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'trend-tel-'));
const goruntu = process.env.GORUNTU_KLASORU;
const web = path.join(import.meta.dirname, '..', 'web');
const KAYNAK = 'https://trendavci.invalid/';
const CSP = /CSP = ([^;]*?;[^]*?none'");/.exec(fs.readFileSync(path.join(import.meta.dirname, '../desktop/main.js'), 'utf8'))[1].match(/"([^"]*)"/g).map((x) => x.slice(1, -1)).join('');
const TUR = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

const cagri = [];
const yanitlar = new Map();
const koruma = { protect: (b) => Buffer.from(b).reverse(), unprotect: (b) => Buffer.from(b).reverse() };
const vault = new Vault(path.join(gecici, 'kasa'), koruma);
const files = new Files(path.join(gecici, 'videolar'));
const api = createApi({
  vault, files,
  netguard: new NetGuard({ vault, transport: (u, o) => transport(null, u, o), lookup: async () => [{ address: '8.8.8.8' }] }),
  tts: { voices: async () => [{ id: 'tr-1', name: 'Türkçe ses 1', lang: 'tr-TR', gender: '' }], synthesize: async () => wav(ses(2)) },
  ui: { confirm: async () => true, keepAwake() {}, secureScreen() {} },
  info: () => ({ platform: 'android', version: 'deneme', startView: '', outputDir: 'İndirilenler/TrendAvci' }),
});
async function yerel(method, p) {
  cagri.push(method);
  if (method === 'speech.listen') return { text: 'uzay haberleri' };
  if (method === 'file.share') return { ok: true };
  if (method === 'net.fetch' && p.direct && p.as === 'base64') {
    const r = await api(method, p);
    yanitlar.set(String(yanitlar.size), Buffer.from(r.body, 'base64'));
    return { ...r, body: '', bodyUrl: `/__yanit/${yanitlar.size - 1}` };
  }
  return api(method, p);
}

const tarayici = await chromium.launch();
const baglam = await tarayici.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
const s = await baglam.newPage();
s.setDefaultTimeout(8000);
const sorunlar = [];
s.on('pageerror', (e) => sorunlar.push(e.message));
s.on('console', (m) => m.type() === 'error' && sorunlar.push(m.text()));
await s.route('**/*', async (r) => {
  const u = new URL(r.request().url());
  if (!u.href.startsWith(KAYNAK)) { sorunlar.push(`dış istek: ${u.href}`); return r.abort(); }
  if (u.pathname.startsWith('/__yanit/')) return r.fulfill({ body: yanitlar.get(u.pathname.slice(9)), contentType: 'application/octet-stream' });
  const f = path.join(web, u.pathname);
  if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
  return r.fulfill({ body: fs.readFileSync(f), headers: { 'content-type': TUR[path.extname(f)], 'content-security-policy': CSP } });
});
await s.exposeFunction('__yerel', async (method, json) => {
  try {
    return JSON.stringify({ ok: true, result: await yerel(method, JSON.parse(json)) });
  } catch (e) {
    return JSON.stringify({ ok: false, error: { code: e.code || 'ERROR', message: e.message } });
  }
});
await s.addInitScript(() => {
  window.AndroidBridge = { post: (id, m, p) => { window.__yerel(m, p).then((j) => window.__nativeResult(id, j)); } };
});

let no = 0;
const tasan = [];
const cek = async (ad) => {
  no += 1;
  const fazla = await s.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || r.right <= innerWidth + 1) return false;
    for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth && !p.matches('.main,body,html,.shell')) return false;
    return true;
  }).slice(0, 4).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`));
  if (fazla.length) tasan.push([ad, ...fazla]);
  if (goruntu) await s.screenshot({ path: path.join(goruntu, `t${String(no).padStart(2, '0')}-${ad}.png`) });
};
const git = (ad) => s.locator('nav button', { hasText: ad }).first().click();
const kutu = (ad) => s.locator('.look-body label', { hasText: ad }).locator('select').first();

try {
  await s.goto(`${KAYNAK}index.html`);
  await s.locator('nav button', { hasText: 'Keşfet' }).first().waitFor();
  await cek('kesfet');
  await s.getByRole('button', { name: 'Bugünün gündemi', exact: true }).click();
  await s.locator('.card h3', { hasText: 'gezegen' }).waitFor({ timeout: 40000 });
  await cek('kartlar');
  await s.getByRole('button', { name: 'Ayrıntılı liste' }).click(); await cek('liste');
  await s.locator('.main button', { hasText: '🎤' }).first().click();
  await s.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'uzay haberleri'));
  assert.ok(cagri.includes('speech.listen'), 'telefonun konuşma tanıması kullanılmalı');
  await git('Otomatik'); await cek('otomatik');
  await git('Ayarlar'); await cek('ayarlar');
  assert.doesNotMatch(await s.locator('.main').innerText(), /Windows|bilgisayar/i);
  assert.equal(await s.getByRole('button', { name: 'Başka klasör seç' }).count(), 0);
  await s.getByRole('tab', { name: 'Servisler' }).click(); await cek('servisler');
  await s.getByRole('tab', { name: 'Ajanlar' }).click(); await cek('ajanlar');
  assert.doesNotMatch(await s.locator('.main').innerText(), /Windows|bilgisayar/i);

  await git('Stüdyo'); await cek('konu');
  await s.fill('input[aria-label="Videonun konusu"]', 'Gökyüzü neden mavi');
  await s.getByRole('button', { name: 'Boş taslak' }).click();
  const sahneler = s.locator('textarea[aria-label^="Sahne"]');
  for (let i = 0; i < await sahneler.count(); i += 1) await sahneler.nth(i).fill(`Bu ${i + 1}. sahnenin metnidir.`);
  await cek('senaryo');
  await s.getByRole('button', { name: /^Devam/ }).click();
  await s.waitForTimeout(400); await cek('gorunum');
  await kutu('Görseller nereden').selectOption('generated');
  await s.getByRole('tab', { name: 'Müzik', exact: true }).click();
  await kutu('Müzik nereden').selectOption('library');
  await s.fill('input[aria-label="Müzik ara"]', 'calm');
  await s.locator('.look-body').getByRole('button', { name: 'Ara', exact: true }).click();
  await s.locator('.item-row', { hasText: 'Calm Morning' }).getByRole('button', { name: 'Kullan', exact: true }).click();
  await s.getByText('Seçili ✓').first().waitFor();
  await cek('muzik');
  await s.getByRole('tab', { name: 'Ses', exact: true }).click(); await cek('ses');
  await s.locator('.step').nth(4).click(); await cek('uret');
  await s.getByRole('button', { name: 'Videoyu üret' }).click();
  await s.getByRole('heading', { name: 'Video hazır' }).waitFor({ timeout: 200_000 });
  await cek('hazir');
  assert.ok(cagri.includes('ui.keepAwake'), 'üretim sırasında ekran açık tutulmalı');
  assert.ok(yanitlar.size > 0, 'müzik doğrudan okunmalı');
  await s.getByRole('button', { name: 'Videoyu paylaş' }).click();
  assert.ok(cagri.includes('file.share'));
  const [klasor] = fs.readdirSync(path.join(gecici, 'videolar'));
  const dosyalar = fs.readdirSync(path.join(gecici, 'videolar', klasor));
  for (const uz of ['.mp4', '.srt', '.txt']) assert.ok(dosyalar.some((d) => d.endsWith(uz)), uz);
  await git('Kayıtlar');
  await s.getByRole('button', { name: 'Ayrıntı ve öneriler' }).click(); await cek('kayitlar');
  assert.equal(await s.evaluate(() => window.__back()), true, 'geri tuşu ana sayfaya döner');
  assert.equal(await s.evaluate(() => window.__back()), false);
  assert.deepEqual(sorunlar.filter((x) => !/404/.test(x)), []);
  assert.deepEqual(tasan, [], 'ekrana sığmayan öğeler');
  console.log('Telefon arayüzü denemesi başarılı.');
} catch (e) {
  await cek('hata');
  console.error(e, sorunlar, tasan, await s.locator('.toast').allInnerTexts().catch(() => ''));
  process.exitCode = 1;
} finally {
  await tarayici.close();
}
