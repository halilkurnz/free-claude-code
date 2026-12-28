import assert from 'node:assert/strict';
import test from 'node:test';
import { AgKapisi } from '../src/main/ag-kapisi.js';
import { ANAHTARLAR } from '../src/main/anahtarlar.js';
import { HIZ, metniBol, MOTORLAR, motorTanimlari, pcmAl, seslendir, wavYap } from '../src/main/ses.js';

const pcm = Buffer.alloc(HIZ * 2, 1); // 1 saniye
const kur = (yanit) => {
  const giden = [];
  const kapi = new AgKapisi({
    izinli: Object.values(ANAHTARLAR).map((a) => a.host), anahtarlar: ANAHTARLAR, anahtarOku: (a) => `anahtar-${a}`,
    tasima: async (u, b, { govde } = {}) => {
      giden.push({ u, b, g: govde && JSON.parse(govde) });
      return { durum: 200, basliklar: {}, ...yanit(u, giden.length) };
    },
  });
  return { kapi, giden };
};
const j = (x) => ({ govde: Buffer.from(JSON.stringify(x)) });
const istek = (x) => ({ dil: 'tr', metin: 'Merhaba dünya.', uslup: '', hiz: 1, ...x });

test('metin sınırda bölünür, hiçbir sözcük kaybolmaz', () => {
  const m = Array.from({ length: 900 }, (_, i) => `sözcük${i}${i % 9 ? '' : '.'}`).join(' ');
  const p = metniBol(m, 500);
  assert.ok(p.every((x) => x.length <= 500 && x));
  assert.equal(p.join(' '), m);
  assert.ok(p.slice(0, -1).every((x) => x.endsWith('.')));
  assert.equal(metniBol('😀'.repeat(300), 101).join(''), '😀'.repeat(300));
  assert.deepEqual(metniBol('  ', 10), []);
});

test('Google bölümleri Türkçe harflerle 5000 bayt sınırını aşmaz', () => {
  assert.ok(MOTORLAR.find((m) => m.kimlik === 'googletts').parca * 4 < 5000);
});

test('WAV yazılıp geri okunur; yanlış biçim reddedilir', () => {
  const w = wavYap(pcm);
  assert.deepEqual(pcmAl(w), pcm);
  assert.deepEqual(pcmAl(pcm), pcm);
  const yanlis = Buffer.from(w);
  yanlis.writeUInt32LE(48000, 24);
  assert.throws(() => pcmAl(yanlis), (e) => e.kod === 'bicim');
  assert.throws(() => pcmAl(Buffer.from('ID3 mp3 verisi')), (e) => e.kod === 'bicim');
  assert.throws(() => pcmAl(Buffer.alloc(0)), (e) => e.kod === 'bos');
});

test('Gemini isteği', async () => {
  const { kapi, giden } = kur(() => j({ candidates: [{ content: { parts: [{ inlineData: { data: pcm.toString('base64') } }] } }] }));
  const y = await seslendir(kapi, istek({ motor: 'gemini', model: 'gemini-3.8-flash-tts', ses: 'Kore', uslup: 'sıcak' }));
  assert.equal(y.sure, 1);
  const { u, b, g } = giden[0];
  assert.equal(u.href, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent');
  assert.equal(b['x-goog-api-key'], 'anahtar-gemini');
  assert.deepEqual(g.contents[0].parts, [{ text: 'Merhaba dünya.', speechMetadata: { style: 'sıcak' } }]);
  assert.equal(g.generationConfig.speechConfig.languageCode, 'tr-TR');
});

test('ElevenLabs isteği; uzun metin bölünüp birleştirilir', async () => {
  const { kapi, giden } = kur(() => ({ govde: pcm }));
  const y = await seslendir(kapi, istek({ motor: 'elevenlabs', model: 'eleven_multilingual_v2', ses: 'abc', metin: 'Bir cümle. '.repeat(600), hiz: 1.1 }));
  assert.equal(giden.length, 2);
  assert.equal(y.sure, 2.25);
  assert.equal(giden[0].u.search, '?output_format=pcm_24000');
  assert.equal(giden[0].b['xi-api-key'], 'anahtar-elevenlabs');
  assert.equal(giden[0].g.voice_settings.speed, 1.1);
  assert.ok(giden[0].g.next_text && giden[1].g.previous_text);
});

test('Google Cloud isteği: Chirp hız kabul etmez, WaveNet eder', async () => {
  const { kapi, giden } = kur(() => j({ audioContent: wavYap(pcm).toString('base64') }));
  await seslendir(kapi, istek({ motor: 'googletts', model: 'Chirp3-HD', ses: 'tr-TR-Chirp3-HD-Kore', hiz: 1.2 }));
  await seslendir(kapi, istek({ motor: 'googletts', model: 'Wavenet', ses: 'tr-TR-Wavenet-B', hiz: 1.2 }));
  assert.equal(giden[0].g.audioConfig.speakingRate, undefined);
  assert.equal(giden[1].g.audioConfig.speakingRate, 1.2);
  assert.equal(giden[1].g.voice.languageCode, 'tr-TR');
});

test('hata olunca hangi bölümde durduğu söylenir; anahtarsız gönderim yasak', async () => {
  const { kapi } = kur((_, n) => (n === 1 ? { govde: pcm } : { durum: 401, ...j({ detail: { status: 'quota_exceeded' } }) }));
  await assert.rejects(
    seslendir(kapi, istek({ motor: 'elevenlabs', model: 'eleven_v4', ses: 'a', metin: 'Bir cümle. '.repeat(600) })),
    (e) => e.kod === 'kota' && /^2\/2\. bölümde durdu/.test(e.message),
  );
  await assert.rejects(kapi.al('https://api.elevenlabs.io/x', { gonder: {} }), (e) => e.kod === 'izinsiz');
});

test('arayüze giden tanımda işlev yok, ücretler hesaplı', () => {
  const t = motorTanimlari();
  assert.deepEqual(structuredClone(t), t);
  assert.ok(t.every((m) => m.modeller.every((x) => x.dolarBin > 0)));
});
