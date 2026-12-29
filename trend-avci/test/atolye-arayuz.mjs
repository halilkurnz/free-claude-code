// Atölye'yi gerçek programda, ffmpeg ile yapılan örnek uzun videoyla dener. Playwright ve ffmpeg gerekir.
// Kullanım: node test/atolye-arayuz.mjs [dakika]. Linux'ta root olmayan kullanıcı ve xvfb-run ile.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const dakika = Number(process.argv[2]) || 20;
const goruntu = process.env.GORUNTU_KLASORU;
const klasor = await mkdtemp(path.join(tmpdir(), 'atolye-'));
const kaynak = process.env.ORNEK_VIDEO || path.join(klasor, 'Ornek_mac.mp4');
const sure = dakika * 60;
const goller = (process.env.GOLLER?.split(',') ?? [0.2, 0.45, 0.8].map((x) => sure * x)).map((x) => Math.round(Number(x)));
if (!existsSync(kaynak)) {
  const gol = goller.map((g) => `between(t,${g},${g + 6})`).join('+');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=1280x720:r=25:d=${sure}`, '-f', 'lavfi', '-i', `aevalsrc='(0.03+0.4*(${gol}))*sin(2*PI*330*t)|(0.03+0.4*(${gol}))*sin(2*PI*440*t)':s=48000:d=${sure}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '100', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', kaynak]);
}
const surec = spawn(require('electron'), ['--remote-debugging-port=0', path.join(import.meta.dirname, 'deneme-main.cjs')], { env: { ...process.env, TREND_DENEME: klasor }, stdio: ['ignore', 'pipe', 'pipe'] });
let kayit = '';
surec.stdout.on('data', (d) => { kayit += d; });
const adres = await new Promise((tamam, hata) => {
  let m = '';
  const bekle = setTimeout(() => hata(new Error(`Program açılmadı:\n${m}`)), 20_000);
  surec.stderr.on('data', (d) => {
    m += d;
    const e = /DevTools listening on (ws:\S+)/.exec(m);
    if (e) { clearTimeout(bekle); tamam(e[1]); }
  });
});
const tarayici = await chromium.connectOverCDP(adres);
const baglam = tarayici.contexts()[0];
const s = baglam.pages()[0] ?? await baglam.waitForEvent('page');
s.setDefaultTimeout(8000);
const sorunlar = [];
s.on('pageerror', (e) => sorunlar.push(e.message));
s.on('console', (m) => m.type() === 'error' && sorunlar.push(`${m.text()} ${m.location().url}`));
let no = 0;
const cek = async (ad) => { no += 1; if (goruntu) await s.screenshot({ path: path.join(goruntu, `atolye-${no}-${ad}.png`) }); };
const saniye = (x) => x.split(':').reduce((n, p) => n * 60 + Number(p), 0);
const kok = path.join(klasor, 'videolar', 'TrendAvci');
const uretimSuresi = Number(process.env.URETIM_SURESI || 400) * 1000;

try {
  await s.locator('nav button', { hasText: 'Atölye' }).click();
  await cek('bos');
  // 50 MB'tan büyük dosya için yol CDP ile verilir.
  const cdp = await baglam.newCDPSession(s);
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file][accept^="video"]' });
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [kaynak] });
  await s.getByRole('heading', { name: '2. Önemli anları bul' }).waitFor();
  const bul = s.getByRole('button', { name: 'Önemli anları bul' });
  assert.ok(await bul.isDisabled(), 'kullanma hakkı işaretlenmeden başlamamalı');
  await s.getByText('Bu videoyu kullanma hakkım var').click();
  await s.locator('label', { hasText: 'Kaç an' }).locator('select').selectOption('3');
  const basla = Date.now();
  await bul.click();
  await s.locator('.moment').first().waitFor({ timeout: 900_000 });
  console.log(`inceleme: ${dakika} dakikalık video ${((Date.now() - basla) / 1000).toFixed(1)} sn`);
  const yerler = await s.locator('.moment .row-main > .meta').allInnerTexts();
  console.log(yerler);
  assert.equal(yerler.length, 3);
  yerler.forEach((y, i) => { const [a, b] = y.split(' – ').map(saniye); assert.ok(a < goller[i] && b > goller[i], y); });
  assert.equal(kayit.includes('ISTEK'), false, 'dinleme kapalıyken hiçbir yere bağlanmamalı');
  await cek('anlar');
  if (process.env.YALNIZ_INCELEME) { await tarayici.close(); surec.kill(); process.exit(0); }

  await s.locator('.moment').first().getByRole('button', { name: '▶ İzle' }).click();
  await s.waitForFunction(([g]) => { const v = document.querySelector('video'); return !v.paused && v.currentTime > g - 15; }, [goller[0]]);
  await s.getByRole('button', { name: '1. anın sonunu 1 saniye ileri al' }).click();
  assert.equal(await s.evaluate(() => document.querySelector('video').paused), false, 'düzeltme izlemeyi kesmemeli');
  await s.locator('.moment .pick').nth(2).uncheck();
  assert.match(await s.locator('.view').innerText(), /2 an seçili/);

  await s.getByRole('button', { name: 'Kısa videoyu üret' }).click();
  await s.locator('nav button', { hasText: 'Kayıtlar' }).click(); // başka ekrandayken de sürer
  await s.locator('nav button', { hasText: 'Atölye' }).click();
  await s.getByRole('heading', { name: 'Kısa video hazır' }).waitFor({ timeout: uretimSuresi });
  await cek('hazir');
  const [ad] = await readdir(kok);
  const dosyalar = await readdir(path.join(kok, ad));
  const mp4 = path.join(kok, ad, dosyalar.find((d) => d.endsWith('.mp4')));
  assert.match(await readFile(path.join(kok, ad, dosyalar.find((d) => d.endsWith('.txt'))), 'utf8'), /KAYNAK VİDEODAKİ YERLER/);
  const bilgi = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mp4]));
  console.log(mp4, bilgi.format.duration, bilgi.streams.map((x) => `${x.codec_name} ${x.width || ''}x${x.height || ''} ${x.channels || ''}`));
  assert.equal(bilgi.streams.length, 2);
  assert.ok(Math.abs(Number(bilgi.format.duration) - 31) < 6);

  // Konuşma dinlenirse: altyazı dosyası da çıkar; her an ayrı video olabilir.
  await s.evaluate(async () => { for (const name of ['groq', 'gemini']) await window.desktopBridge.call('secret.set', { name, value: 'deneme-anahtari' }); });
  await s.locator('nav button', { hasText: 'Kayıtlar' }).click();
  assert.ok(await s.getByText('Atölye ·').count());
  await s.locator('nav button', { hasText: 'Atölye' }).click();
  await s.waitForTimeout(300);
  await s.getByText('Konuşmaları da dinle').first().click();
  await s.getByRole('button', { name: 'Yeniden bul' }).click();
  await s.locator('.moment h3', { hasText: 'Seçilen an' }).first().waitFor({ timeout: 120_000 });
  assert.ok(kayit.includes('ISTEK api.groq.com'));
  await cek('yapay-zeka');
  await s.locator('label', { hasText: 'Ne üretilsin' }).locator('select').selectOption('each');
  await s.getByRole('button', { name: 'Kısa videoyu üret' }).click();
  await s.getByRole('heading', { name: 'Kısa videolar hazır' }).waitFor({ timeout: uretimSuresi });
  const hepsi = await readdir(kok);
  assert.equal(hepsi.length, 3);
  for (const k of hepsi.filter((x) => x !== ad)) assert.ok((await readdir(path.join(kok, k))).some((d) => d.endsWith('.srt')), k);
  await cek('ayri-videolar');

  // Dublaj: çeviri, başka dilde ses, özgün ses konuşma sırasında kısık, iki dilde altyazı.
  await s.evaluate(async () => { await window.desktopBridge.call('secret.set', { name: 'googletts', value: 'deneme-anahtari' }); });
  await s.locator('nav button', { hasText: 'Kayıtlar' }).click();
  await s.locator('nav button', { hasText: 'Atölye' }).click();
  await s.waitForTimeout(300);
  await s.locator('label', { hasText: 'Ne üretilsin' }).locator('select').selectOption('one');
  const kutu = (ad) => s.locator('label.field').filter({ has: s.getByText(ad, { exact: true }) }).locator('select');
  await kutu('Dublaj').selectOption('en-US');
  await kutu('Ses türü').selectOption('googletts');
  await s.locator('select[aria-label="Dublaj sesi"] option', { hasText: 'Puck' }).waitFor({ state: 'attached' });
  await s.getByRole('heading', { name: 'Dil', exact: true }).scrollIntoViewIfNeeded();
  await cek('dublaj-ayar');
  await s.getByRole('button', { name: 'Kısa videoyu üret' }).click();
  await s.locator('.item-row', { hasText: 'Turning points' }).waitFor({ timeout: uretimSuresi });
  await cek('dublaj-hazir');
  const dublaj = (await readdir(kok)).find((k) => k.includes('Turning points'));
  const cikan = await readdir(path.join(kok, dublaj));
  assert.ok(cikan.some((d) => d.endsWith('points.srt')) && cikan.some((d) => d.endsWith('.tr-TR.srt')), String(cikan));
  assert.match(await readFile(path.join(kok, dublaj, cikan.find((d) => d.endsWith('points.srt'))), 'utf8'), /dubbed line/);
  assert.match(await readFile(path.join(kok, dublaj, cikan.find((d) => d.endsWith('.txt'))), 'utf8'), /yapay zekâ ile İngilizce/);
  // Örnek dublaj sesi 191 Hz, özgün ses 330 Hz: ilk 2 saniyede yalnız dublaj baskın olmalı.
  const guc = (hz) => Number(/mean_volume: (\S+)/.exec(spawnSync('ffmpeg', ['-ss', '0.5', '-t', '2', '-i', path.join(kok, dublaj, cikan.find((d) => d.endsWith('.mp4'))), '-af', `pan=mono|c0=c0,bandpass=f=${hz}:width_type=h:w=20,bandpass=f=${hz}:width_type=h:w=20,volumedetect`, '-vn', '-f', 'null', '-']).stderr)[1]);
  console.log('dublaj', guc(191), 'dB, özgün', guc(330), 'dB');
  assert.ok(guc(191) > guc(330) + 15);

  // Dublajsız, altyazı başka dilde.
  await kutu('Dublaj').selectOption('');
  await kutu('Altyazı dili').selectOption('de-DE');
  await s.getByRole('button', { name: 'Kısa videoyu üret' }).click();
  await s.locator('.item-row', { hasText: 'Maçın kırılma anları' }).last().waitFor({ timeout: uretimSuresi });
  const ceviri = (await readdir(kok)).find((k) => k.includes('kırılma'));
  assert.ok((await readdir(path.join(kok, ceviri))).some((d) => d.endsWith('.de-DE.srt')));
  assert.deepEqual(sorunlar, []);
  console.log('Atölye denemesi başarılı.', klasor);
} catch (e) {
  await cek('hata');
  console.error(e, sorunlar, kayit.slice(-1500), await s.locator('.toast').allInnerTexts().catch(() => ''));
  process.exitCode = 1;
} finally {
  await tarayici.close().catch(() => {});
  surec.kill();
}
