// Gerçek uygulamayı örnek verilerle açar ve dener. Playwright gerekir (Linux'ta: xvfb-run npm run test:arayuz).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const kok = path.join(import.meta.dirname, '..');
const klasor = await mkdtemp(path.join(tmpdir(), 'trend-'));
const goruntu = process.env.GORUNTU_KLASORU;

/** Uygulamayı kullanıcı gibi başlatır, yalnız bu testte açılan hata ayıklama kapısından sürer. */
async function ac() {
  const surec = spawn(require('electron'), ['--remote-debugging-port=0', kok], {
    env: { ...process.env, TREND_DENEME_KLASORU: klasor, TREND_ORNEK_VERI: '1' }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  const adres = await new Promise((tamam, hata) => {
    let m = '';
    const sure = setTimeout(() => hata(new Error(`Uygulama açılmadı:\n${m}`)), 15_000);
    surec.stderr.on('data', (d) => {
      m += d;
      const e = /DevTools listening on (ws:\S+)/.exec(m);
      if (e) tamam(e[1]), clearTimeout(sure);
    });
  });
  const tarayici = await chromium.connectOverCDP(adres, { timeout: 10_000 });
  const baglam = tarayici.contexts()[0];
  const sayfa = baglam.pages()[0] ?? (await baglam.waitForEvent('page', { timeout: 10_000 }));
  sayfa.setDefaultTimeout(8000);
  return {
    sayfa, baglam,
    async yenidenBaglan() {
      const t = await chromium.connectOverCDP(adres, { timeout: 10_000 });
      return t.contexts()[0].pages()[0];
    },
    async kapat() {
      const bitti = new Promise((r) => (surec.exitCode === null ? surec.once('exit', r) : r()));
      await tarayici.close().catch(() => {});
      surec.kill();
      await bitti;
    },
  };
}
const cek = async (s, ad) => goruntu && s.screenshot({ path: path.join(goruntu, `${ad}.png`) });

let uyg = await ac();
try {
  let s = uyg.sayfa;
  const sorunlar = [];
  s.on('pageerror', (e) => sorunlar.push(e.message));
  s.on('console', (m) => m.type() === 'error' && sorunlar.push(m.text()));
  await s.waitForSelector('#kilit:not([hidden])');
  await cek(s, '1-ilk-acilis');
  await s.fill('#parola', 'deneme parolası');
  await s.fill('#parola2', 'farklı');
  await s.click('#kilit-dugme');
  assert.match(await s.textContent('#kilit-hata'), /aynı değil/);
  await s.fill('#parola2', 'deneme parolası');
  await s.click('#kilit-dugme');
  await s.waitForSelector('#uygulama:not([hidden])');

  await s.click('#trendler');
  await s.waitForSelector('#sonuclar .kart');
  assert.match(await s.textContent('#hatalar'), /Webtekno/);
  assert.equal(await s.locator('#sonuclar img').count(), 0);
  await cek(s, '2-trendler');

  await s.fill('#sorgu', 'istanbul');
  await s.click('#favori');
  await s.click('#arama-form button.ana');
  await s.waitForFunction(() => /sonuç\./.test(document.querySelector('#arama-durum').textContent));
  await s.locator('#sonuclar .kart button', { hasText: 'Kaydet' }).first().click();
  await s.waitForSelector('#sonuclar button:text("Kaydı sil")');
  await s.click('#gecmis-kutu summary');
  await s.click('#kaynak-kutu summary');
  assert.ok((await s.locator('#gecmis .cip').count()) >= 2);
  await s.locator('#kaynaklar label', { hasText: 'Hacker News' }).click();
  await s.waitForFunction(() => document.querySelector('#kaynaklar input[value=hn]').checked);
  await cek(s, '3-kaynaklar');

  await s.click('nav button[data-ekran=kayitlar]');
  assert.equal(await s.locator('#kayit-liste .kart').count(), 1);
  await s.click('nav button[data-ekran=ayarlar]');
  const satir = s.locator('#anahtarlar form', { hasText: 'Gemini' });
  await satir.locator('input').fill('AIzaDenemeAnahtari123');
  await satir.locator('button').first().click();
  await s.waitForSelector('#anahtarlar >> text=Gemini: kayıtlı');
  assert.ok(!(await s.content()).includes('AIzaDeneme'));
  await cek(s, '4-ayarlar');

  await s.click('nav button[data-ekran=seslendirme]');
  await s.waitForSelector('#ses-ses option[value=Kore]', { state: 'attached' });
  await s.fill('#ses-metin', 'Merhaba, bu bir deneme.');
  await s.click('#ses-uret');
  await s.waitForSelector('#ses-liste audio');
  const calan = await s.evaluate(async () => {
    const a = document.querySelector('#ses-liste audio');
    a.muted = true;
    await a.play();
    a.pause();
    return [a.duration, a.paused];
  });
  assert.deepEqual(calan, [0.5, true]);
  await cek(s, '6-seslendirme');
  await s.selectOption('#ses-motor', 'elevenlabs');
  assert.ok(await s.isDisabled('#ses-uret'));
  assert.match(await s.textContent('#ses-bilgi'), /ElevenLabs anahtarını girin/);
  await s.selectOption('#ses-motor', 'cihaz');
  assert.match(await s.textContent('#ses-bilgi'), /hiçbir şey gönderilmez/);

  // Güvenlik: arayüz internete çıkamaz, dış betik ve Node yok
  const kacis = await s.evaluate(async () => ({
    ag: await fetch('https://example.com').then(() => true, () => false),
    node: typeof window.require !== 'undefined' || typeof window.process !== 'undefined',
    kopru: Object.keys(window.trend),
    html: (() => { try { document.createElement('div').innerHTML = '<b>x</b>'; return true; } catch { return false; } })(),
    pencere: window.open('https://example.com') !== null,
  }));
  assert.deepEqual(kacis, { ag: false, node: false, kopru: ['cagir', 'kilitlenince'], html: false, pencere: false });

  await s.click('#kilitle');
  await s.waitForSelector('#kilit:not([hidden])');
  assert.equal(await s.locator('.kart, .ses').count(), 0);
  for (let i = 0; i < 3; i++) {
    await s.fill('#parola', `yanlış ${i}`);
    await s.click('#kilit-dugme');
    await s.waitForFunction(() => document.querySelector('#kilit-hata').textContent.includes('yanlış'));
    if (i < 2) await s.waitForSelector('#kilit-dugme:enabled');
  }
  assert.ok(await s.isDisabled('#kilit-dugme'));
  await cek(s, '5-bekleme');

  // Dar pencerede yatay taşma olmamalı
  await s.setViewportSize({ width: 820, height: 560 });
  assert.ok(await s.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Yeniden başlatınca kayıtlar duruyor
  await uyg.kapat();
  uyg = await ac();
  s = uyg.sayfa;
  await s.waitForTimeout(5000);
  await s.fill('#parola', 'deneme parolası');
  await s.click('#kilit-dugme');
  await s.waitForSelector('#uygulama:not([hidden])');
  await s.click('nav button[data-ekran=kayitlar]');
  assert.equal(await s.locator('#kayit-liste .kart').count(), 1);

  // Arayüz çökerse kendini toplar, siyah ekranda kalmaz
  const cdp = await uyg.baglam.newCDPSession(s);
  cdp.send('Page.crash').catch(() => {});
  await new Promise((r) => setTimeout(r, 3000));
  s = await uyg.yenidenBaglan();
  await s.waitForSelector('#kilit:not([hidden])');
  assert.ok(await s.isVisible('#parola'));

  const ham = await readFile(path.join(klasor, 'kasa.json'), 'utf8');
  assert.ok(!ham.includes('istanbul') && !ham.includes('AIza'));
  // fetch/innerHTML denemelerinin kendi engel iletileri dışında hata olmamalı
  assert.deepEqual(sorunlar.filter((x) => !/example\.com|TrustedHTML|Trusted Type|Failed to load resource/i.test(x)), []);
  console.log('Arayüz denemesi geçti.');
  process.exitCode = 0;
} finally {
  await uyg.kapat();
}
process.exit();
