// Gerçek programı örnek yanıtlarla açıp dener. Playwright gerekir; Linux'ta root olmayan kullanıcı ve xvfb-run ile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const klasor = await mkdtemp(path.join(tmpdir(), 'trend-'));
const goruntu = process.env.GORUNTU_KLASORU;
const surec = spawn(require('electron'), ['--remote-debugging-port=0', path.join(import.meta.dirname, 'deneme-main.cjs')], { env: { ...process.env, TREND_DENEME: klasor }, stdio: ['ignore', 'pipe', 'pipe'] });
let kayit = '';
surec.stdout.on('data', (d) => { kayit += d; });
const adres = await new Promise((tamam, hata) => {
  let m = '';
  const sure = setTimeout(() => hata(new Error(`Program açılmadı:\n${m}`)), 20_000);
  surec.stderr.on('data', (d) => {
    m += d;
    const e = /DevTools listening on (ws:\S+)/.exec(m);
    if (e) { clearTimeout(sure); tamam(e[1]); }
  });
});
const istekler = (host) => kayit.split('\n').filter((l) => l.startsWith(`ISTEK ${host}`));
const tarayici = await chromium.connectOverCDP(adres);
const baglam = tarayici.contexts()[0];
const s = baglam.pages()[0] ?? await baglam.waitForEvent('page');
s.setDefaultTimeout(8000);
const sorunlar = [];
s.on('pageerror', (e) => sorunlar.push(e.message));
s.on('console', (m) => m.type() === 'error' && sorunlar.push(m.text()));
let no = 0;
const cek = async (ad) => { no += 1; if (goruntu) await s.screenshot({ path: path.join(goruntu, `${no}-${ad}.png`) }); };
const git = (ad) => s.locator('nav button', { hasText: ad }).first().click();
const kutu = (ad) => s.locator('.look-body label', { hasText: ad }).locator('select').first();

try {
  await s.fill('input[placeholder^="Yeni parola"]', 'deneme parolası');
  await s.fill('input[aria-label="Parola tekrar"]', 'deneme parolası');
  await cek('kilit');
  await s.click('button[type=submit]');
  await s.locator('nav button', { hasText: 'Ayarlar' }).first().waitFor();
  await cek('kesfet');
  for (const ad of ['Kayıtlar', 'Otomatik', 'Komut']) { await git(ad); await s.waitForTimeout(200); await cek(ad.toLowerCase()); }

  await git('Ayarlar');
  for (const ad of ['Google Gemini', 'ElevenLabs', 'Google Cloud Text-to-Speech']) assert.ok(await s.getByText(ad).count(), ad);
  await cek('ayarlar');
  await s.evaluate(async () => {
    for (const name of ['gemini', 'elevenlabs', 'googletts']) await window.desktopBridge.call('secret.set', { name, value: 'deneme-anahtari' });
  });

  await git('Stüdyo');
  await s.fill('input[aria-label="Videonun konusu"]', 'Gökyüzü neden mavi');
  await s.getByRole('button', { name: 'Boş taslak' }).click();
  const sahneler = s.locator('textarea[aria-label^="Sahne"]');
  const adet = await sahneler.count();
  for (let i = 0; i < adet; i += 1) await sahneler.nth(i).fill(`Bu ${i + 1}. sahnenin deneme metnidir.`);
  await s.getByRole('tab', { name: 'Ses', exact: true }).click();

  await kutu('Seslendirme').selectOption('googletts');
  await s.locator('option', { hasText: 'Puck' }).waitFor({ state: 'attached' });
  assert.equal(await s.locator('.look-body input[type=range]').count(), 0, 'Chirp hız ayarı kabul etmez');
  await kutu('Model').selectOption('Wavenet');
  await s.locator('option', { hasText: 'A (kadın)' }).waitFor({ state: 'attached' });
  await s.locator('.look-body').scrollIntoViewIfNeeded();
  await cek('ses-google');

  await kutu('Seslendirme').selectOption('gemini');
  assert.equal(await kutu('Model').locator('option').count(), 2);
  await cek('ses-gemini');

  await kutu('Seslendirme').selectOption('elevenlabs');
  await s.locator('option', { hasText: 'Kaan' }).waitFor({ state: 'attached' });
  await s.locator('select[aria-label="ElevenLabs sesi"]').selectOption('e2');
  assert.match(await s.locator('.look-body').innerText(), /ABD doları/);
  await s.locator('summary', { hasText: 'karşılaştır' }).click();
  await s.getByRole('button', { name: 'ElevenLabs Eleven v4 (en yeni)' }).waitFor();
  await cek('ses-elevenlabs');
  await s.getByRole('button', { name: 'ElevenLabs Eleven v4 (en yeni)' }).click();
  await s.getByRole('button', { name: '■ Durdur' }).first().waitFor();
  assert.match(istekler('api.elevenlabs.io').at(-1), /text-to-speech\/e2 .*"model_id":"eleven_v4"/);
  await s.getByRole('button', { name: '■ Durdur' }).first().click();

  // Uçtan uca: ElevenLabs sesiyle video üret.
  await s.getByRole('tab', { name: 'Görseller', exact: true }).click();
  await kutu('Görsel kaynağı').selectOption('generated');
  const once = istekler('api.elevenlabs.io').length;
  await s.getByRole('button', { name: 'Videoyu üret' }).click();
  await s.getByRole('heading', { name: 'Video hazır' }).waitFor({ timeout: Number(process.env.URETIM_SURESI || 240) * 1000 });
  assert.equal(istekler('api.elevenlabs.io').length - once, adet, 'her sahne bir kez istenmeli');
  const dosyalar = await readdir(path.join(klasor, 'videolar', 'TrendAvci'));
  for (const uz of ['.mp4', '.srt', '.txt']) assert.ok(dosyalar.some((d) => d.endsWith(uz)), uz);
  const mp4 = path.join(klasor, 'videolar', 'TrendAvci', dosyalar.find((d) => d.endsWith('.mp4')));
  console.log('video:', mp4, (await stat(mp4)).size);
  await cek('video-hazir');

  await git('Kilitle');
  await s.waitForSelector('input[placeholder="Parola"]');
  assert.deepEqual(sorunlar.filter((x) => !/404/.test(x)), []);
  console.log('Arayüz denemesi başarılı.');
} catch (e) {
  await cek('hata');
  console.error(e, sorunlar, kayit.slice(-1500), await s.locator('.toast').allInnerTexts().catch(() => ''));
  process.exitCode = 1;
} finally {
  await tarayici.close().catch(() => {});
  surec.kill();
}
