// Gerçek programı örnek yanıtlarla açıp dener. Playwright gerekir; Linux'ta root olmayan kullanıcı ve xvfb-run ile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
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
  // İlk açılış: parola sorulmaz.
  await s.locator('nav button', { hasText: 'Keşfet' }).first().waitFor();
  assert.equal(await s.locator('input[type=password]').count(), 0);
  await cek('kesfet-bos');
  await s.getByRole('button', { name: 'Bugünün gündemi', exact: true }).click();
  await s.locator('.card h3', { hasText: 'gezegen' }).waitFor({ timeout: 40000 });
  assert.equal(await s.locator('.card h3', { hasText: 'hava durumu' }).count(), 0, 'sıkıcı içerik gizlenmeli');
  await cek('kesfet-kart');
  await s.getByRole('button', { name: 'Ayrıntılı liste' }).click();
  await s.locator('.item-row .pick').first().check();
  await cek('kesfet-liste');
  await s.getByRole('button', { name: 'Otomatik sıraya ekle' }).click();
  await s.getByRole('button', { name: 'Sıkışık liste' }).click();
  await cek('kesfet-sikisik');
  await git('Kayıtlar'); await cek('kayitlar-bos');
  await git('Otomatik');
  await s.locator('.item-row').first().waitFor();
  await cek('otomatik-sira');
  await s.getByRole('tab', { name: 'Plan' }).click(); await cek('otomatik-plan');

  await git('Ayarlar'); await cek('ayarlar-genel');
  await s.getByRole('tab', { name: 'Servisler' }).click();
  await s.locator('summary', { hasText: 'Seslendirme' }).click();
  for (const ad of ['Google Gemini', 'ElevenLabs', 'Google Cloud Text-to-Speech', 'Cartesia', 'Microsoft Azure Speech']) assert.ok(await s.getByText(ad).count(), ad);
  await cek('ayarlar-servisler');
  await s.getByRole('tab', { name: 'Ajanlar' }).click(); await cek('ayarlar-ajanlar');
  await s.getByRole('button', { name: /Kendi ses sunucum/ }).click();
  await cek('ajan-ekle');
  await s.evaluate(async () => {
    for (const name of ['gemini', 'elevenlabs', 'googletts']) await window.desktopBridge.call('secret.set', { name, value: 'deneme-anahtari' });
  });

  await git('Stüdyo');
  await cek('studyo-konu');
  await s.fill('input[aria-label="Videonun konusu"]', 'Gökyüzü neden mavi');
  await s.getByRole('button', { name: 'Boş taslak' }).click();
  const sahneler = s.locator('textarea[aria-label^="Sahne"]');
  const adet = await sahneler.count();
  for (let i = 0; i < adet; i += 1) await sahneler.nth(i).fill(`Bu ${i + 1}. sahnenin deneme metnidir.`);
  await cek('studyo-senaryo');
  await s.getByRole('button', { name: /^Devam/ }).click();
  await s.waitForTimeout(500); await cek('studyo-gorsel');
  await s.getByRole('tab', { name: 'Müzik', exact: true }).click(); await cek('studyo-muzik');
  await kutu('Müzik nereden').selectOption('library');
  await s.fill('input[aria-label="Müzik ara"]', 'calm');
  await s.locator('.look-body').getByRole('button', { name: 'Ara', exact: true }).click();
  await s.locator('.item-row', { hasText: 'Calm Morning' }).getByRole('button', { name: 'Kullan', exact: true }).click();
  await s.getByText('Seçili ✓').first().waitFor();
  await cek('studyo-muzik-arsiv');
  await s.getByRole('tab', { name: 'Altyazı', exact: true }).click(); await cek('studyo-altyazi');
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
  await kutu('Görseller nereden').selectOption('generated');
  await s.locator('.step', { hasText: 'Üret' }).click();
  await cek('studyo-uret');
  const once = istekler('api.elevenlabs.io').length;
  await s.getByRole('button', { name: 'Videoyu üret' }).click();
  await s.getByRole('heading', { name: 'Video hazır' }).waitFor({ timeout: Number(process.env.URETIM_SURESI || 240) * 1000 });
  assert.equal(istekler('api.elevenlabs.io').length - once, adet, 'her sahne bir kez istenmeli');
  const kok = path.join(klasor, 'videolar', 'TrendAvci');
  const klasorler = await readdir(kok);
  assert.equal(klasorler.length, 1, 'tek klasör olmalı');
  const dosyalar = await readdir(path.join(kok, klasorler[0]));
  for (const uz of ['.mp4', '.srt', '.txt']) assert.ok(dosyalar.some((d) => d.endsWith(uz)), uz);
  assert.match(await readFile(path.join(kok, klasorler[0], dosyalar.find((d) => d.endsWith('.txt'))), 'utf8'), /Calm Morning/, 'müzik sahibi yazılmalı');
  const mp4 = path.join(kok, klasorler[0], dosyalar.find((d) => d.endsWith('.mp4')));
  console.log('video:', mp4, (await stat(mp4)).size);
  await cek('video-hazir');

  await git('Kayıtlar');
  await s.getByRole('button', { name: 'Ayrıntı ve öneriler' }).click();
  await cek('kayitlar');
  await s.setViewportSize({ width: 900, height: 700 }).catch(() => {});
  await s.waitForTimeout(300); await cek('dar');

  // İsteyen parola koyabilir; o zaman kilit çalışır.
  await git('Ayarlar');
  await s.getByRole('tab', { name: 'Genel' }).click();
  assert.equal(await s.locator('nav button', { hasText: 'Kilitle' }).count(), 0);
  await s.locator('summary', { hasText: 'Açılışa parola koy' }).click();
  await s.fill('input[aria-label="Yeni parola"]', 'deneme parolası');
  await s.getByRole('button', { name: 'Parolayı belirle' }).click();
  await git('Kilitle');
  await s.waitForSelector('input[placeholder="Parola"]');
  await cek('kilit');
  await s.fill('input[placeholder="Parola"]', 'deneme parolası');
  await s.click('button[type=submit]'); // "bir daha sorma" işaretli gelir
  await s.locator('nav button', { hasText: 'Keşfet' }).first().waitFor();
  assert.equal(await s.locator('nav button', { hasText: 'Kilitle' }).count(), 0);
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
