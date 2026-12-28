import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { adresDenetle, AgKapisi, guvenliLookup, metneCevir, yerelAdresMi } from '../src/main/ag-kapisi.js';

const yanit = (govde, durum = 200, basliklar = {}) => ({ durum, basliklar, govde: Buffer.from(govde) });
const kod = (k) => (e) => e.kod === k;

test('yerel ve özel adresler yasak', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'ff02::1', 'saçma']) {
    assert.equal(yerelAdresMi(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '142.250.187.110', '2a00:1450:4017:80b::200e']) assert.equal(yerelAdresMi(ip), false, ip);
});

test('adres biçimi denetlenir', () => {
  for (const a of ['http://a.com', 'file:///c:/x', 'https://1.2.3.4/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/',
    'https://yazici.local/', 'https://a.com:8443/', 'https://u:p@a.com/', 'javascript:alert(1)', 'x']) {
    assert.throws(() => adresDenetle(a), undefined, a);
  }
  assert.equal(adresDenetle('https://a.com/x').hostname, 'a.com');
});

test('DNS yerel adres verirse bağlantı kurulmaz', async () => {
  const sor = (adresler) => new Promise((r) => guvenliLookup('a.com', { all: true }, (e, l) => r([e?.kod, l]), (_h, _s, g) => g(null, adresler)));
  const iyi = { address: '8.8.8.8', family: 4 };
  assert.deepEqual(await sor([iyi]), [undefined, [iyi]]);
  assert.equal((await sor([iyi, { address: '192.168.1.5', family: 4 }]))[0], 'yerel');
});

test('izin listesi yönlendirmede de geçerlidir', async () => {
  const kapi = new AgKapisi({
    izinli: ['a.com', 'b.com'],
    tasima: async (u) => (u.pathname === '/iyi' ? yanit('', 302, { location: 'https://b.com/son' })
      : u.pathname === '/kotu' ? yanit('', 302, { location: 'https://kotu.com/' })
        : u.pathname === '/dongu' ? yanit('', 302, { location: '/dongu' }) : yanit('tamam')),
  });
  assert.equal(await kapi.al('https://a.com/iyi'), 'tamam');
  await assert.rejects(kapi.al('https://a.com/kotu'), kod('izinsiz'));
  await assert.rejects(kapi.al('https://a.com/dongu'), kod('yonlendirme'));
  await assert.rejects(kapi.al('https://c.com/'), kod('izinsiz'));
});

test('anahtar yalnız kendi adresine gider, yönlendirme izlenmez', async () => {
  const giden = [];
  const kapi = new AgKapisi({
    izinli: ['a.com', 'b.com'], anahtarlar: { k: { host: 'a.com', baslik: 'x-key' } }, anahtarOku: () => 'GIZLI',
    tasima: async (u, b) => (giden.push([u.hostname, b['x-key']]), u.pathname === '/git' ? yanit('', 302, { location: 'https://b.com/' }) : yanit('{}')),
  });
  await kapi.json('https://a.com/', { anahtar: 'k' });
  await assert.rejects(kapi.al('https://b.com/', { anahtar: 'k' }), kod('anahtar'));
  await assert.rejects(kapi.al('https://a.com/git', { anahtar: 'k' }), kod('yonlendirme'));
  assert.deepEqual(giden, [['a.com', 'GIZLI'], ['a.com', 'GIZLI']]);
});

test('hatalar anlaşılır Türkçe döner, sıkıştırma ve harf kodlaması çözülür', async () => {
  const y = { '/kota': yanit('{"reason":"quotaExceeded"}', 403), '/yok': yanit('', 404), '/gz': { ...yanit(''), govde: gzipSync('çğış'), basliklar: { 'content-encoding': 'gzip' } },
    '/bomba': { ...yanit(''), govde: gzipSync(Buffer.alloc(20e6)), basliklar: { 'content-encoding': 'gzip' } } };
  const kapi = new AgKapisi({ izinli: ['a.com'], tasima: async (u) => y[u.pathname] });
  await assert.rejects(kapi.al('https://a.com/kota'), kod('kota'));
  await assert.rejects(kapi.al('https://a.com/yok'), kod('yok'));
  await assert.rejects(kapi.al('https://a.com/bomba'));
  assert.equal(await kapi.al('https://a.com/gz'), 'çğış');
  assert.equal(metneCevir(Buffer.from([0xfe, 0xfd]), 'text/xml; charset=windows-1254'), 'şı');
});
