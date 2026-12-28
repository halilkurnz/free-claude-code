import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgKapisi } from '../src/main/ag-kapisi.js';
import { islemleriKur } from '../src/main/islemler.js';
import { ANAHTARLAR } from '../src/main/anahtarlar.js';
import { IZINLI_HOSTLAR, KAYNAKLAR, topluAra } from '../src/main/kaynaklar.js';
import { Kasa } from '../src/main/kasa.js';
import { beslemeOku, duzMetin } from '../src/main/metin.js';
import { ornekTasima } from './ornek-tasima.js';

const istek = (x = {}) => ({ sorgu: '', ulke: 'TR', dil: 'tr', gun: 0, sure: '', sirala: 'karisik', ...x });

test('düz metin: HTML, gizli karakter ve uzunluk', () => {
  assert.equal(duzMetin('<b>a</b> &amp;lt;script&amp;gt; \u202ex'), 'a <script> x');
  assert.equal(duzMetin('😀'.repeat(10), 5), '😀😀😀😀…');
  const t = Date.now();
  duzMetin('<'.repeat(20000));
  beslemeOku(`<rss>${'<item><title>'.repeat(50000)}</rss>`);
  assert.ok(Date.now() - t < 1500, 'kötü niyetli metin dondurmaz');
});

test('RSS, Atom ve RDF okunur', () => {
  const atom = beslemeOku('<feed><entry><title>A</title><link rel="self" href="https://a.com/s"/><link href="https://a.com/1?x=1&amp;y=2"/><updated>2026-01-02T00:00:00Z</updated></entry></feed>');
  assert.deepEqual([atom[0].url, atom[0].tarih], ['https://a.com/1?x=1&y=2', '2026-01-02T00:00:00.000Z']);
  const rdf = beslemeOku('<rdf:RDF><item rdf:about="x"><title>B</title><link>http://b.com/1</link><dc:date>2026-01-02T00:00:00Z</dc:date></item></rdf:RDF>');
  assert.equal(rdf[0].url, 'https://b.com/1');
  assert.throws(() => beslemeOku('<html>giriş yapın</html>'));
});

test('bir kaynak bozulunca diğerleri çalışır, adı bildirilir', async () => {
  const kapi = new AgKapisi({ izinli: IZINLI_HOSTLAR, tasima: ornekTasima });
  const y = await topluAra(kapi, istek(), { secili: ['youtube', 'dailymotion', 'gtrend', 'trt', 'webtekno', 'viki', 'arsiv'] });
  assert.deepEqual(y.hatalar.map((h) => h.ad).sort(), ['Webtekno', 'YouTube']);
  assert.deepEqual(y.atlanan, ['İnternet Arşivi']);
  const v = y.ogeler.filter((o) => o.kaynak === 'viki');
  assert.deepEqual(v.map((o) => o.baslik), ['Avatar: Ateş ve Kül']);
  assert.equal(y.ogeler.find((o) => o.kaynak === 'gtrend').sayi, 20000);
  assert.ok(y.ogeler.every((o) => o.url.startsWith('https://') && !o.baslik.includes('<')));
});

test('arama, süre süzgeci ve sıralama', async () => {
  const kapi = new AgKapisi({ izinli: IZINLI_HOSTLAR, tasima: ornekTasima });
  const secili = ['dailymotion', 'trt', 'arsiv'];
  const y = await topluAra(kapi, istek({ sorgu: 'ISTANBUL yagis', sirala: 'sayi' }), { secili });
  assert.deepEqual(y.ogeler.slice(0, 2).map((o) => o.kaynak), ['dailymotion', 'arsiv']);
  assert.equal(y.ogeler.filter((o) => o.kaynak === 'trt').length, 3);
  const kisa = await topluAra(kapi, istek({ sorgu: 'istanbul', sure: 'kisa' }), { secili });
  assert.ok(!kisa.ogeler.some((o) => o.kaynak === 'dailymotion'));
});

test('YouTube: arama ve istatistik birleşir, anahtar adreste görünmez', async () => {
  const adresler = [];
  const kapi = new AgKapisi({
    izinli: IZINLI_HOSTLAR, anahtarlar: ANAHTARLAR, anahtarOku: () => 'AIzaGIZLIANAHTAR',
    tasima: async (u, b) => {
      adresler.push(u.href);
      assert.equal(b['x-goog-api-key'], 'AIzaGIZLIANAHTAR');
      const j = u.pathname.endsWith('/search') ? { items: [{ id: { videoId: 'abc' } }] }
        : { items: [{ id: 'abc', snippet: { title: 'T' }, statistics: { viewCount: '1234' }, contentDetails: { duration: 'PT1H2M3S' } }] };
      return { durum: 200, basliklar: {}, govde: Buffer.from(JSON.stringify(j)) };
    },
  });
  const y = await topluAra(kapi, istek({ sorgu: 'x' }), { secili: ['youtube'], anahtarVar: () => true });
  assert.deepEqual([y.ogeler[0].sayi, y.ogeler[0].sure], [1234, 3723]);
  assert.ok(adresler.length === 2 && !adresler.join().includes('GIZLI'));
});

async function kur(onay = true) {
  const kasa = new Kasa(await mkdtemp(path.join(tmpdir(), 'islem-')), { var: async () => false }, { kdf: { N: 1024, r: 8, p: 1 } });
  const acilan = [];
  let istekSayisi = 0;
  const kapi = new AgKapisi({
    izinli: IZINLI_HOSTLAR, tasima: (u) => (istekSayisi++, ornekTasima(u)),
    kullaniciHostlari: () => (kasa.veri?.ayarlar.rss ?? []).map((r) => new URL(r.url).hostname),
  });
  const i = islemleriKur({ kasa, kapi, kilitle: () => kasa.kilitle(), ortam: { tarayicidaAc: async (u) => acilan.push(u), onaySor: async () => onay, ekranEngeli() {} } });
  return { ...i, kasa, acilan, istekler: () => istekSayisi };
}

test('kilitliyken hiçbir işlem çalışmaz, liste dışı işlem yok', async () => {
  const i = await kur();
  for (const ad of ['durum', 'ara', 'ac', 'kaydet', 'anahtarYaz']) assert.equal((await i.cagir(ad, {})).hata.kod, 'kilitli');
  for (const ad of ['constructor', '__proto__', 'eval', null, {}]) assert.ok((await i.cagir(ad, {})).hata);
});

test('anahtar yazılır ama arayüze hiç dönmez', async () => {
  const i = await kur();
  await i.cagir('kasaOlustur', { parola: 'uzun parola' });
  const y = await i.cagir('anahtarYaz', { kimlik: 'youtube', deger: 'AIzaCokGizliAnahtar' });
  assert.equal(y.sonuc.anahtarlar[0].var, true);
  assert.ok(!JSON.stringify([y, await i.cagir('durum')]).includes('CokGizli'));
});

test('yalnız aramada görülen adres açılır ve kaydedilir; sonuç önbelleğe alınır', async () => {
  const i = await kur();
  await i.cagir('kasaOlustur', { parola: 'uzun parola' });
  assert.ok((await i.cagir('ac', { url: 'https://kotu.com/' })).hata);
  await i.cagir('ayarla', { kaynaklar: ['trt'] });
  const y = await i.cagir('ara', istek({ sorgu: 'yağış' }));
  const { url } = y.sonuc.ogeler[0];
  await i.cagir('ac', { url });
  assert.deepEqual(i.acilan, [url]);
  assert.equal((await i.cagir('kaydet', { url })).sonuc.kayitlar.length, 1);
  await i.cagir('ara', istek({ sorgu: 'yağış' }));
  assert.equal(i.istekler(), 1);
  assert.deepEqual((await i.cagir('durum')).sonuc.gecmis, ['yağış']);
});

test('yeni RSS adresi onaysız eklenmez', async () => {
  const hayir = await kur(false);
  await hayir.cagir('kasaOlustur', { parola: 'uzun parola' });
  assert.equal((await hayir.cagir('rssEkle', { url: 'https://blog.ornek.com/rss' })).sonuc.ayarlar.rss.length, 0);
  assert.equal(hayir.istekler(), 0);
  const evet = await kur();
  await evet.cagir('kasaOlustur', { parola: 'uzun parola' });
  assert.equal((await evet.cagir('rssEkle', { url: 'https://blog.ornek.com/rss' })).sonuc.ayarlar.rss[0].ad, 'Örnek akış');
  assert.ok((await evet.cagir('rssEkle', { url: 'https://192.168.1.1/rss' })).hata);
});

test('kaynak kimlikleri tekil ve hepsinin izinli adresi var', () => {
  assert.equal(new Set(KAYNAKLAR.map((k) => k.kimlik)).size, KAYNAKLAR.length);
  assert.ok(KAYNAKLAR.every((k) => k.host.length));
});
