import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { beklemeSuresi, Kasa } from '../src/main/kasa.js';

const kdf = { N: 1024, r: 8, p: 1 }; // testler hızlı bitsin
const cihazYok = { var: async () => false };
const cihaz = (n) => ({
  var: async () => true,
  sifrele: async (m) => Buffer.from(`${n}:${m}`),
  coz: async (b) => {
    const [k, m] = b.toString().split(':');
    if (k !== n) throw new Error('başka cihaz');
    return m;
  },
});
const klasor = () => mkdtemp(path.join(tmpdir(), 'kasa-'));
const kod = (k) => (e) => e.kod === k;

test('oluştur, kilitle, aç; dosyada açık metin yok', async () => {
  const d = await klasor();
  const k = new Kasa(d, cihaz('a'), { kdf });
  await k.olustur('çok gizli parola', { not: 'GIZLI-VERI' });
  const ham = await readFile(path.join(d, 'kasa.json'), 'utf8');
  assert.ok(!ham.includes('GIZLI-VERI') && !ham.includes('gizli'));
  k.kilitle();
  assert.equal(k.veri, null);
  assert.throws(() => k.kaydet(), kod('kilitli'));
  await k.ac('çok gizli parola');
  assert.equal(k.veri.not, 'GIZLI-VERI');
  await assert.rejects(k.olustur('başka parola', {}), kod('kasa-var'));
});

test('kısa parola reddedilir; gerçek ayarlarla da çalışır', async () => {
  const k = new Kasa(await klasor(), cihazYok);
  await assert.rejects(k.olustur('1234567', {}), kod('parola-kisa'));
  await k.olustur('12345678', { a: 1 });
  k.kilitle();
  await k.ac('12345678');
  assert.equal(k.veri.a, 1);
});

test('yanlış parolada bekleme artar, yeniden başlatınca sürer, doğru parola sıfırlar', async () => {
  const d = await klasor();
  let t = 1_000_000;
  const s = { kdf, simdi: () => t };
  await new Kasa(d, cihazYok, s).olustur('doğru parola', {});
  let k = new Kasa(d, cihazYok, s);
  for (let i = 0; i < 3; i++) await assert.rejects(k.ac('yanlış'), kod('parola-yanlis'));
  k = new Kasa(d, cihazYok, s);
  await assert.rejects(k.ac('doğru parola'), kod('bekle'));
  t += 5001;
  await k.ac('doğru parola');
  k.kilitle();
  await assert.rejects(k.ac('yanlış'), (e) => e.kalanMs === 0);
  assert.deepEqual([1, 3, 4, 5, 60].map(beklemeSuresi), [0, 5000, 10000, 20000, 900000]);
});

test('aynı anda gelen denemeler reddedilir', async () => {
  const k = new Kasa(await klasor(), cihazYok, { kdf });
  await k.olustur('doğru parola', {});
  k.kilitle();
  const y = await Promise.allSettled([k.ac('yanlış1'), k.ac('yanlış2'), k.ac('yanlış3')]);
  assert.deepEqual(y.map((x) => x.reason.kod), ['parola-yanlis', 'mesgul', 'mesgul']);
});

test('başka bilgisayara kopyalanan kasa açılmaz', async () => {
  const d = await klasor();
  await new Kasa(d, cihaz('a'), { kdf }).olustur('doğru parola', {});
  await assert.rejects(new Kasa(d, cihaz('b'), { kdf }).ac('doğru parola'), kod('cihaz'));
});

test('değiştirilen ya da bozulan dosya fark edilir', async () => {
  const d = await klasor();
  const f = path.join(d, 'kasa.json');
  await new Kasa(d, cihazYok, { kdf }).olustur('doğru parola', { a: 1 });
  const kasa = JSON.parse(await readFile(f, 'utf8'));
  const b = Buffer.from(kasa.veri.metin, 'base64');
  b[0] ^= 1;
  await writeFile(f, JSON.stringify({ ...kasa, veri: { ...kasa.veri, metin: b.toString('base64') } }));
  await assert.rejects(new Kasa(d, cihazYok, { kdf }).ac('doğru parola'), kod('kasa-bozuk'));
  await writeFile(f, '{yarım');
  const k = new Kasa(d, cihazYok, { kdf });
  assert.equal(await k.varMi(), true); // bozuk dosyanın üstüne yeni kasa kurulmaz
  await assert.rejects(k.ac('doğru parola'), kod('kasa-bozuk'));
});

test('parola değişince eskisi geçmez, veri kalır', async () => {
  const d = await klasor();
  const k = new Kasa(d, cihaz('a'), { kdf });
  await k.olustur('eski parola', { a: 1 });
  k.veri.a = 2;
  await assert.rejects(k.parolaDegistir('yanlış', 'yeni parola'), kod('parola-yanlis'));
  await k.parolaDegistir('eski parola', 'yeni parola');
  k.kilitle();
  await assert.rejects(k.ac('eski parola'), kod('parola-yanlis'));
  await k.ac('yeni parola');
  assert.equal(k.veri.a, 2);
});
