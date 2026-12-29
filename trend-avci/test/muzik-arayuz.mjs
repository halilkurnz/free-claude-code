// Müzik sekmesini gerçek programda dener (ACE-Step yerine örnek yanıt). Çalıştırma koşulları arayuz.mjs ile aynıdır.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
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
const istekler = (yol) => kayit.split('\n').filter((l) => l.startsWith(`ISTEK 127.0.0.1:8001 ${yol}`));
const tarayici = await chromium.connectOverCDP(adres);
const baglam = tarayici.contexts()[0];
const s = baglam.pages()[0] ?? await baglam.waitForEvent('page');
s.setDefaultTimeout(8000);
const sorunlar = [];
s.on('pageerror', (e) => sorunlar.push(e.message));
s.on('console', (m) => m.type() === 'error' && sorunlar.push(m.text()));
let no = 0;
const cek = async (ad) => { no += 1; if (goruntu) await s.screenshot({ path: path.join(goruntu, `muzik-${no}-${ad}.png`) }); };
const dugme = (ad, tam = true) => s.getByRole('button', { name: ad, exact: tam });
const kok = path.join(klasor, 'videolar', 'TrendAvci');

try {
  await s.locator('nav button', { hasText: 'Müzik' }).click();
  await s.getByRole('heading', { name: 'Müzik', exact: true }).waitFor();
  await cek('enstrumantal');

  // Bestecinin 12 tarzı da gerçekten ses üretir: sessiz, taşan ya da bozuk örnek yok.
  const olcum = await s.evaluate(async () => {
    const { STYLES, compose } = await import('./js/music/compose.js');
    const { renderScore } = await import('./js/music/synth.js');
    const { analyzeSong } = await import('./js/music/listen.js');
    const out = {};
    for (const style of Object.keys(STYLES)) {
      const score = compose({ style, seconds: 32, seed: 11 });
      const { pcm, seconds } = await renderScore(score);
      let sum = 0; let peak = 0; let jump = 0;
      const mono = new Float32Array(pcm.length / 2);
      for (let i = 0; i < pcm.length; i += 2) {
        mono[i / 2] = (pcm[i] + pcm[i + 1]) / 65536;
        sum += mono[i / 2] ** 2; peak = Math.max(peak, Math.abs(pcm[i]) / 32768);
      }
      // Dilim sınırında (30. saniye) çıt sesi olmamalı.
      for (const t of [30]) { const k = t * 44100; const at = Math.abs(mono[k] - mono[k - 1]); let near = 0; for (let i = k - 2000; i < k + 2000; i += 1) if (i !== k) near = Math.max(near, Math.abs(mono[i] - mono[i - 1])); jump = Math.max(jump, at / (near || 1)); }
      const heard = analyzeSong(mono, 44100);
      if (style === 'lofi' || style === 'cinematic' || style === 'piano') {
        const { wavStereo } = await import('./js/media/pcm.js');
        const { saveBlob } = await import('./js/media/produce.js');
        await saveBlob(`ornek-${style}.wav`, new Blob(wavStereo(pcm, 44100)));
      }
      out[style] = { seconds, rms: Math.sqrt(sum / mono.length), peak, jump, bpm: score.recipe.bpm, heard: heard.bpm };
    }
    return out;
  });
  console.log(olcum);
  for (const [ad, o] of Object.entries(olcum)) {
    assert.ok(o.rms > 0.04 && o.rms < 0.35 && o.peak <= 1 && o.jump <= 1.5 && Math.abs(o.seconds - 32) < 2, `${ad} ${JSON.stringify(o)}`);
  }

  for (const ad of await readdir(kok)) {
    if (goruntu) await writeFile(path.join(goruntu, ad), await readFile(path.join(kok, ad)));
    await rm(path.join(kok, ad));
  }

  // Anahtarsız, internetsiz beste.
  await dugme('Anadolu esintisi').click();
  await s.locator('label', { hasText: 'Süre' }).locator('select').selectOption('30');
  await dugme('Müziği üret').click();
  await s.locator('.music-work audio').waitFor({ timeout: 60000 });
  await cek('hazir');
  const sure = await s.locator('.music-work audio').evaluate(async (a) => { if (!(a.duration > 0)) await new Promise((r) => { a.onloadedmetadata = r; }); return a.duration; });
  assert.ok(Math.abs(sure - 30) < 2, String(sure));
  await dugme('Kaydet').click();
  await dugme('Klasörde göster').waitFor();
  let klasorler = await readdir(kok);
  assert.equal(klasorler.length, 1);
  let dosyalar = await readdir(path.join(kok, klasorler[0]));
  assert.deepEqual(dosyalar.map((d) => path.extname(d)).sort(), ['.txt', '.wav']);
  const wav = await readFile(path.join(kok, klasorler[0], dosyalar.find((d) => d.endsWith('.wav'))));
  assert.equal(wav.length, wav.readUInt32LE(40) + 44);
  if (goruntu) await writeFile(path.join(goruntu, 'ornek-anadolu.wav'), wav);

  // Örnek dosya: tarzı alınır.
  await s.locator('input[type=file]').setInputFiles({ name: 'örnek şarkı.wav', mimeType: 'audio/wav', buffer: wav });
  await s.getByText('örnek şarkı.wav').waitFor({ timeout: 30000 });
  await cek('ornek');

  // Sözlü şarkı: ACE-Step bağlantısı, sözler ve örnek birlikte gider.
  await s.getByRole('tab', { name: 'Sözlü şarkı' }).click();
  assert.equal(await dugme(/Programın bestecisi/, false).count(), 0, 'besteci sözlü şarkı yapamaz');
  await cek('sozlu-kurulum');
  assert.equal(istekler('/health').length, 0, 'onay olmadan bağlanmamalı');
  await dugme('Müziği üret').click();
  await s.getByText('Önce şarkının sözlerini yaz', { exact: false }).waitFor();
  await s.locator('textarea[placeholder^="[Verse]"]').fill('[Verse]\nMerhaba dünya');
  await dugme('Müziği üret').click();
  await s.getByText('ACE-Step bilgisayarında bulunamadı', { exact: false }).waitFor();
  // Sahte ACE-Step: açılınca işaret dosyası bırakır, kapanınca siler.
  const paket = path.join(klasor, 'indirilenler', 'ACE-Step', 'ACE-Step-1.5');
  const isaret = path.join(klasor, 'ace-acik');
  for (const d of ['python_embeded', 'acestep']) await mkdir(path.join(paket, d), { recursive: true });
  for (const m of ['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B', 'Qwen3-Embedding-0.6B', 'vae']) {
    await mkdir(path.join(paket, 'checkpoints', m), { recursive: true });
    await writeFile(path.join(paket, 'checkpoints', m, 'model.safetensors'), '');
  }
  await writeFile(path.join(paket, 'acestep', 'api_server.py'), '');
  await writeFile(path.join(paket, 'python_embeded', 'python.exe'), `#!/bin/sh\ntrap 'rm -f "${isaret}"; exit 0' TERM\ntest -f "$1" && test "$HF_HUB_OFFLINE" = 1 && test "$TREND_ACE_ROOT" = "$PWD" || exit 3\nsleep 2\ntouch "${isaret}"\nwhile :; do sleep 0.2; done\n`, { mode: 0o755 });
  await dugme('Müziği üret').click();
  await s.getByText('ACE-Step açılıyor', { exact: false }).waitFor();
  await s.getByText('Müziğin hazır ve kaydedildi.').waitFor({ timeout: 30000 });
  const istek = istekler('/release_task').at(-1);
  assert.match(istek.replace(/[\r\n]|\\n/g, ' '), /name="vocal_language" +tr /);
  assert.match(istek, /name="reference_audio"/);
  assert.match(istek, /Merhaba dünya/);
  klasorler = await readdir(kok);
  assert.equal(klasorler.length, 2, 'yapay zekâ müziği kendiliğinden kaydedilmeli');
  await cek('sozlu-hazir');
  await s.getByText('ACE-Step programa bağlı ✓').waitFor();
  await stat(isaret);

  await s.getByRole('tab', { name: /Müziklerim/ }).click();
  assert.equal(await s.locator('.record').count(), 2);
  await cek('muziklerim');
  // Başka ekrana geçince üretim sürer.
  await s.getByRole('tab', { name: 'Enstrümantal müzik' }).click();
  await s.locator('label', { hasText: 'Süre' }).locator('select').selectOption('90');
  await dugme('Müziği üret').click();
  await s.locator('nav button', { hasText: 'Kayıtlar' }).click();
  await s.getByText('Müziğin hazır.', { exact: true }).waitFor({ timeout: 120000 });
  await s.locator('nav button', { hasText: 'Müzik' }).click();
  await s.locator('.music-work audio').waitFor();
  await s.setViewportSize({ width: 700, height: 800 }).catch(() => {});
  await s.waitForTimeout(300); await cek('dar');
  assert.deepEqual(sorunlar.filter((x) => !/404/.test(x)), []);
  console.log('Müzik denemesi başarılı.');
} catch (e) {
  await cek('hata');
  console.error(e, sorunlar, kayit.slice(-1500), await s.locator('.toast').allInnerTexts().catch(() => ''));
  process.exitCode = 1;
} finally {
  await tarayici.close().catch(() => {});
  surec.kill();
  await new Promise((r) => { setTimeout(r, 1500); });
  if (!process.exitCode && (await readdir(klasor)).includes('ace-acik')) { console.error('Program kapandı ama ACE-Step açık kaldı.'); process.exitCode = 1; }
}
