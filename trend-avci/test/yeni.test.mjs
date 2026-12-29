// 1.4.0: parolasız açılış, klasörler, dikkat puanı, müzik, ajanlar, ses bölme, otomatik sıra.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Vault } = require('../desktop/core/vault.js');
const files = require('../desktop/core/files.js');
globalThis.window ||= {};
const { rate, isDull, alike, keywords } = await import('../web/js/sources/score.js');
const { pauseSplit, splitLooksRight, soundsComplete } = await import('../web/js/media/voice.js');
const { parseIdeas } = await import('../web/js/ai/ideas.js');
const { chain, sceneType, nasaOwned, nasaRendition } = await import('../web/js/media/visuals.js');
const { alignMarks } = await import('../web/js/media/align.js');
const { state } = await import('../web/js/store.js');
const { engine } = await import('../web/js/auto/engine.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'trend-'));
const koruma = (n) => ({ protect: (b) => Buffer.from(b.map((x) => x ^ n)), unprotect: (b) => Buffer.from(b.map((x) => x ^ n)) });

test('kasa: ilk açılış parolasız, veri şifreli, parola sonradan konup kaldırılabilir', async () => {
  const dir = tmp();
  let v = new Vault(dir, koruma(7));
  assert.equal((await v.start()).unlocked, true);
  v.set('settings', '"gizli-deger"');
  assert.ok(!fs.readdirSync(dir).some((f) => fs.readFileSync(path.join(dir, f)).includes('gizli-deger')));
  v.lock();
  v = new Vault(dir, koruma(7));
  await v.start();
  assert.equal(v.get('settings'), '"gizli-deger"');
  await v.setPassword('uzun bir parola');
  v.lock();
  v = new Vault(dir, koruma(7));
  assert.equal((await v.start()).unlocked, false, 'parola konunca kendiliğinden açılmamalı');
  await assert.rejects(v.unlock('yanlış parola'));
  await v.unlock('uzun bir parola');
  await v.removePassword('uzun bir parola');
  v.lock();
  v = new Vault(dir, koruma(7));
  assert.equal((await v.start()).unlocked, true);
  assert.equal(v.get('settings'), '"gizli-deger"');
  for (const p of [koruma(9), null]) {
    const other = new Vault(dir, p);
    let opened = false;
    try { opened = (await other.start()).unlocked && other.get('settings') === '"gizli-deger"'; } catch { /* beklenen */ }
    assert.equal(opened, false, 'başka hesapta açılmamalı');
    assert.equal(other.exists(), true, 'var olan kasanın üzerine yenisi yazılmamalı');
  }
});

test('kasa: uymayan parolasız anahtar varsa parola sorulur, dosya silinmez', async () => {
  const dir = tmp();
  let v = new Vault(dir, koruma(7));
  await v.start();
  const eski = fs.readFileSync(path.join(dir, 'auto.bin'));
  v.reset();
  await v.create('uzun bir parola'); // eski sürümün açtığı parolalı kasa
  v.setSecret('gemini', 'anahtar-1');
  fs.writeFileSync(path.join(dir, 'auto.bin'), eski);

  v = new Vault(dir, koruma(7));
  const s = await v.start();
  assert.deepEqual([s.unlocked, s.exists, s.passwordless, s.autoFailed], [false, true, false, true]);
  await assert.rejects(v.startFresh(), { code: 'EXISTS' });
  await assert.rejects(v.unlock('yanlış parola'), { code: 'BAD_PASSWORD' });
  await assert.rejects(v.startFresh(), { code: 'EXISTS' }, 'yanlış parola kasayı kenara aldırmamalı');
  assert.equal((await v.unlock('uzun bir parola')).unlocked, true);
  assert.equal(v.secret('gemini').value, 'anahtar-1');
  const kenar = fs.readdirSync(dir).find((f) => f.startsWith('eski-'));
  assert.deepEqual(fs.readFileSync(path.join(dir, kenar, 'auto.bin')), eski);
  await v.removePassword('uzun bir parola');
  v = new Vault(dir, koruma(7));
  assert.equal((await v.start()).unlocked, true);
  assert.equal(v.secret('gemini').value, 'anahtar-1');
});

// Gerçek DPAPI gibi: başka hesabın verisinde hata atar.
const hesap = (n) => ({ protect: (b) => Buffer.concat([Buffer.from([n]), b]), unprotect: (b) => { if (b[0] !== n) throw new Error('DPAPI'); return Buffer.from(b.subarray(1)); } });

test('kasa: hiç okunamayan kayıt kenara alınır ve yeni anahtarlar kaydedilir', async () => {
  for (const parolali of [false, true]) {
    const dir = tmp();
    let v = new Vault(dir, hesap(7));
    await v.start();
    if (parolali) await v.setPassword('uzun bir parola');
    const veri = fs.readFileSync(path.join(dir, 'data.bin'));
    v = new Vault(dir, hesap(9)); // başka Windows hesabı
    await assert.rejects(v.startFresh(), { code: 'EXISTS' });
    if (parolali) { await v.start(); await assert.rejects(v.unlock('uzun bir parola'), { code: 'WRONG_DEVICE' }); } else await assert.rejects(v.start(), { code: 'WRONG_DEVICE' });
    assert.equal((await v.startFresh()).unlocked, true);
    v.setSecret('gemini', 'anahtar-2');
    const kenar = fs.readdirSync(dir).find((f) => f.startsWith('eski-'));
    assert.deepEqual(fs.readFileSync(path.join(dir, kenar, 'data.bin')), veri);
    v = new Vault(dir, hesap(9));
    assert.equal((await v.start()).unlocked, true);
    assert.equal(v.secret('gemini').value, 'anahtar-2');
  }
});

test('dosyalar: her üretim ayrı klasörde, dışına çıkılamaz', () => {
  const Sinif = files.Files || files.FileStore || Object.values(files).find((x) => typeof x === 'function' && x.prototype?.folder);
  const f = new Sinif(tmp());
  const a = f.folder('Deneme: ../../kaçış');
  const b = f.folder('Deneme: ../../kaçış');
  assert.notEqual(a.path, b.path);
  assert.ok(a.path.startsWith(f.dir + path.sep));
  assert.equal(f.owns(path.join(f.dir, '..', 'x.mp4')), false);
  fs.writeFileSync(path.join(a.path, 'x.mp4'), '');
  assert.equal(f.owns(path.join(a.path, 'x.mp4')), true);
  assert.equal(f.owns(os.homedir()), false);
  assert.throws(() => f.start('x.exe', a.id));
});

test('dikkat puanı: gündem öne, sıkıcı içerik arkaya, aynı olay tek satıra', () => {
  const now = Date.now();
  const h = (n) => now - n * 3600e3;
  const it = (id, source, title, metric, hours) => ({ id, source, kind: source === 'youtube' ? 'video' : 'article', title, metric, publishedAt: h(hours), snippet: '', url: '' });
  const out = rate([
    it('1', 'news', 'Bilim insanları yeni bir gezegen keşfetti', 0, 3), it('2', 'news', 'İstanbul hava durumu 5 günlük tahmin', 0, 1),
    it('3', 'youtube', 'Yeni gezegen keşfedildi! Bilim insanları şaşkın', 900000, 5), it('4', 'youtube', 'Sıradan bir vlog günü', 1200, 400),
  ], { now });
  assert.equal(out.length, 3);
  assert.match(out[0].title, /gezegen/);
  assert.equal(out[0].also.length, 1);
  assert.ok(out[0].why.some((w) => /2 ayrı kaynak/.test(w)));
  assert.ok(out.find((x) => x.id === '2').score < 45 && isDull(out.find((x) => x.id === '2')));
  assert.ok(!alike(keywords('Ankara trafik kazası'), keywords('Mars yolculuğu planı')));
});

test('ses: uzun kayıt gerçek duraklamalardan bölünür', () => {
  const hiz = 24000;
  const parca = (sn, ses) => Float32Array.from({ length: sn * hiz }, (_, i) => (ses ? 0.3 * Math.sin(i / 15) : 0));
  const dizi = [parca(3, 1), parca(0.7, 0), parca(6, 1), parca(0.7, 0), parca(3, 1)];
  const hepsi = new Float32Array(dizi.reduce((n, d) => n + d.length, 0));
  let at = 0;
  for (const d of dizi) { hepsi.set(d, at); at += d.length; }
  const nokta = pauseSplit(hepsi, hiz, [50, 100, 50]);
  assert.ok(Math.abs(nokta[1] / hiz - 3.35) < 0.2 && Math.abs(nokta[2] / hiz - 10.05) < 0.2, String(nokta.map((x) => x / hiz)));
  assert.ok(splitLooksRight(nokta, [50, 100, 50]));
  assert.equal(pauseSplit(parca(5, 1), hiz, [50, 50]), null);
  assert.equal(soundsComplete(parca(1, 1), 'a'.repeat(400)), false);
});

test('görsel: kaynaklar anahtara göre, türler çeşitli', () => {
  assert.ok(chain('auto', {}, { type: 'photo', query: 'cat' }).includes('openverse'));
  assert.ok(!chain('auto', {}, { type: 'photo', query: 'cat' }).includes('pexels'));
  assert.equal(chain('auto', {}, { type: 'photo', query: 'mars planet' })[0], 'nasa');
  assert.ok(!chain('auto', {}, { type: 'photo', off: ['openverse'] }).includes('openverse'));
  assert.ok(new Set(Array.from({ length: 6 }, (_, i) => sceneType('variety', i))).size >= 4);
});

test('NASA: başka kurumun görüntüsü alınmaz, yeterli boy seçilir', () => {
  assert.equal(nasaOwned({ nasa_id: 'KSC-1-Rocket_Lab_PREFIRE', photographer: 'Rocket Lab', title: 'Launch' }), false);
  assert.equal(nasaOwned({ nasa_id: 'x', secondary_creator: 'ESA/Hubble', title: 'Nebula' }), false);
  assert.equal(nasaOwned({ nasa_id: 'PIA1', secondary_creator: 'NASA/JPL/Cornell', title: 'Mars', description: 'Messages from Mars' }), true);
  const l = (w, s = 1) => ({ href: `http://images-assets.nasa.gov/a/${w}.jpg`, width: w, height: 500, size: s });
  assert.match(nasaRendition([l(640), l(1920), l(3000)]), /^https:.*1920\.jpg$/);
  assert.match(nasaRendition([l(640), l(1024)]), /1024/);
  assert.equal(nasaRendition([l(640)]), '');
});

test('altyazı: sözcük zamanları metne oturur', () => {
  const w = alignMarks('Merhaba güzel dünya', [{ word: 'merhaba', start: 0.2, end: 0.6 }, { word: 'güzel', start: 0.7, end: 1 }, { word: 'dünya', start: 1.5, end: 2 }], 'tr-TR');
  assert.equal(w.length, 3);
  assert.ok(Math.abs(w[2].start - 1.5) < 0.01);
});

test('benzer öneriler: bozuk yanıt anlaşılır hata verir', () => {
  assert.equal(parseIdeas('```{"ideas":[{"title":"Mars’ta su","why":"x"},{"title":""}]}```').length, 1);
  assert.throws(() => parseIdeas('olmadı'), /Tekrar dene/);
});

test('otomatik: puan sırası, onay, yasaklı sözcük, yinelenen konu', () => {
  Object.assign(state, {
    library: { items: { a: { title: 'A', score: 50 }, b: { title: 'B', score: 90 } }, produced: [], ideas: {} },
    auto: { queue: ['a', 'b'], processed: {}, order: 'score', approve: true, approved: {}, first: {}, minScore: 45, block: 'maç, Seçim', hoursFrom: 22, hoursTo: 6 },
  });
  assert.deepEqual(engine.waiting(), ['b', 'a']);
  assert.equal(engine.pending(), null);
  state.auto.approved.a = 1;
  assert.equal(engine.pending(), 'a');
  assert.equal(engine.wants({ title: 'Derbi MAÇ sonucu', score: 90 }, []), false);
  assert.equal(engine.wants({ title: 'Yeni gezegen keşfedildi', score: 30 }, []), false);
  assert.equal(engine.wants({ title: 'Yeni gezegen keşfedildi', score: 80 }, [keywords('Gezegen keşfedildi')]), false);
  assert.equal(engine.wants({ title: 'Yeni gezegen keşfedildi', score: 80 }, []), true);
  assert.equal(engine.inHours(new Date(2026, 0, 1, 23).getTime()), true);
  assert.equal(engine.inHours(new Date(2026, 0, 1, 12).getTime()), false);
});
