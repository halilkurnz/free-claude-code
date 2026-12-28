import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const giden = [];
let yanit = () => ({});
globalThis.window = { desktopBridge: { call: async (m, p) => {
  if (m !== 'net.fetch') return { ok: true, result: {} };
  giden.push({ ...p, json: p.body && JSON.parse(p.body) });
  const y = yanit(p, giden.length);
  return { ok: true, result: { status: 200, headers: {}, ...y } };
}, onEvent() {} } };
const { DEFAULTS } = await import('../web/js/store.js');
const { CLOUD, estimate, cloudVoices, forgetVoices } = await import('../web/js/media/cloud-voice.js');
const { narrate, narrationKey } = await import('../web/js/media/voice.js');
const { clonedSpeech } = await import('../web/js/ai/voiceclone.js');
const { state } = await import('../web/js/store.js');
const require = createRequire(import.meta.url);
const { NetGuard, BUILTIN_HOSTS } = require('../desktop/core/netguard.js');

const ton = (sn = 1) => {
  const b = Buffer.alloc(24000 * sn * 2);
  for (let i = 0; i < b.length / 2; i += 1) b.writeInt16LE(Math.round(9000 * Math.sin(i / 9)), i * 2);
  return b.toString('base64');
};
const ayar = (x) => ({ ...DEFAULTS.settings.video, ...x });
const sahneler = [{ narration: 'Birinci sahne burada.' }, { narration: 'İkinci sahne burada.' }];
const sifirla = (f) => { giden.length = 0; forgetVoices(); yanit = f; };

test('ElevenLabs: her sahne ayrı istek, ses sırası ve bağlam doğru', async () => {
  sifirla((p) => ({ body: p.url.includes('/v2/voices') ? JSON.stringify({ voices: [{ voice_id: 'a1', name: 'A' }, { voice_id: '../x' }] }) : ton() }));
  const y = await narrate(sahneler, ayar({ voiceEngine: 'elevenlabs', rate: 1.4 }));
  assert.equal(y.length, 2);
  assert.ok(y.every((s) => s.samples.length > 20000 && s.seconds > 0.9));
  const [liste, bir, iki] = giden;
  assert.equal(giden.length, 3);
  assert.equal(liste.auth, 'elevenlabs');
  assert.match(bir.url, /text-to-speech\/a1\?output_format=pcm_24000$/);
  assert.equal(bir.json.voice_settings.speed, 1.2);
  assert.equal(bir.json.next_text, sahneler[1].narration);
  assert.equal(iki.json.previous_text, sahneler[0].narration);
  await narrate(sahneler.slice(0, 1), ayar({ voiceEngine: 'elevenlabs', elevenModel: 'eleven_v4' }));
  assert.equal(giden.at(-1).json.model_id, 'eleven_v4');
  assert.ok(!('next_text' in giden.at(-1).json));
});

test('Gemini 3.8: üslup metnin içine karışmaz', async () => {
  sifirla(() => ({ body: JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: ton(2) } }] } }] }) }));
  const y = await narrate(sahneler, ayar({ voiceEngine: 'gemini', geminiModel: 'gemini-3.8-flash-lite-tts' }));
  assert.equal(y.length, 2);
  assert.match(giden[0].url, /gemini-3\.8-flash-lite-tts:generateContent$/);
  const [parca] = giden[0].json.contents[0].parts;
  assert.equal(parca.text, 'Birinci sahne burada.\n\nİkinci sahne burada.');
  assert.match(parca.speechMetadata.style, /storyteller/);
  state.voice = { sample: 'x', consent: 'y', key: 'voicekey_1', keyAt: Date.now() };
  await clonedSpeech('Merhaba', { style: 'warm' });
  assert.deepEqual(giden.at(-1).json.contents[0].parts, [{ text: 'Merhaba', speechMetadata: { style: 'warm' } }]);
  assert.deepEqual(giden.at(-1).json.generationConfig.speechConfig, { voiceConfig: { voice: 'voicekey_1' } });
});

test('Google Cloud: sesler modele göre süzülür', async () => {
  sifirla(() => ({ body: JSON.stringify({ voices: [{ name: 'tr-TR-Chirp3-HD-Kore', ssmlGender: 'FEMALE' }, { name: 'tr-TR-Wavenet-B', ssmlGender: 'MALE' }, { name: 'tr-TR-Neural2-A' }] }) }));
  assert.deepEqual(await cloudVoices('googletts', ayar({ googleModel: 'Wavenet' })), [['tr-TR-Wavenet-B', 'B (erkek)']]);
  assert.deepEqual(await cloudVoices('googletts', ayar({})), [['tr-TR-Chirp3-HD-Kore', 'Kore (kadın)']]);
  assert.equal(giden.length, 1);
});

test('hatalar Türkçe ve anlaşılır', async () => {
  sifirla(() => ({ status: 401, body: JSON.stringify({ detail: { status: 'quota_exceeded', message: 'x' } }) }));
  await assert.rejects(narrate(sahneler, ayar({ voiceEngine: 'elevenlabs' })), /kredin doldu/);
  sifirla(() => ({ status: 400, body: '{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}' }));
  await assert.rejects(narrate(sahneler, ayar({ voiceEngine: 'googletts' })), /Anahtar geçersiz/);
});

test('ücret tahmini ve ses imzası', () => {
  const v = ayar({ voiceEngine: 'gemini' });
  assert.equal(estimate(v, 1400, Date.UTC(2027, 0, 2)) / estimate(v, 1400, Date.UTC(2026, 11, 30)), 2);
  assert.equal(estimate(ayar({ voiceEngine: 'elevenlabs' }), 1000), 0.08);
  assert.equal(estimate(ayar({ voiceEngine: 'native' }), 1000), 0);
  const s = { scenes: sahneler };
  assert.notEqual(narrationKey(s, v), narrationKey(s, { ...v, geminiModel: 'gemini-3.8-flash-lite-tts' }));
});

test('ağ kapısı: yeni anahtarlar yalnız kendi adresine gider', async () => {
  const giden2 = [];
  const g = new NetGuard({
    vault: { requireUnlocked() {}, hosts: () => [], secret: (n) => ({ value: `gizli-${n}` }) },
    lookup: async () => [{ address: '8.8.8.8' }],
    transport: async (url, o) => (giden2.push([url, o.headers]), { status: 200, headers: {}, body: Buffer.from('{}') }),
  });
  for (const c of Object.values(CLOUD)) assert.ok(c.key);
  assert.ok(BUILTIN_HOSTS.has('api.elevenlabs.io') && BUILTIN_HOSTS.has('texttospeech.googleapis.com'));
  await g.fetch({ url: 'https://api.elevenlabs.io/v2/voices', auth: 'elevenlabs' });
  assert.equal(giden2[0][1]['xi-api-key'], 'gizli-elevenlabs');
  await g.fetch({ url: 'https://texttospeech.googleapis.com/v1/voices', auth: 'googletts' });
  assert.equal(giden2[1][1]['x-goog-api-key'], 'gizli-googletts');
  await assert.rejects(g.fetch({ url: 'https://api.elevenlabs.io/', auth: 'googletts' }), (e) => e.code === 'BAD_AUTH');
  await assert.rejects(g.fetch({ url: 'https://kotu.com/', auth: 'elevenlabs' }), (e) => e.code === 'NOT_ALLOWED');
  await assert.rejects(new NetGuard({ vault: g.vault, transport: g.transport, lookup: async () => [{ address: '192.168.1.1' }] })
    .fetch({ url: 'https://api.elevenlabs.io/' }), (e) => e.code === 'PRIVATE');
});

test('kendi sesim: bölünemeyen ses sahne sahne yeniden istenir, değişmeyen sahne tekrar üretilmez', async () => {
  // Uzunluğu metinle orantılı, duraklaması olmayan ses: grup bölünemez.
  sifirla((p) => {
    const metin = JSON.parse(p.body).contents[0].parts[0].text;
    return { body: JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: ton(Math.max(1, Math.round(metin.length / 14))) } }] } }] }) };
  });
  state.voice = { sample: 'x'.repeat(80), consent: 'y', key: 'voicekey_2', keyAt: Date.now() };
  const uzun = ['Gökyüzü gündüz mavi görünür çünkü ışık havada saçılır.', 'Akşam olunca ışık daha uzun yol alır ve kızıl görünür.'].map((narration) => ({ narration }));
  const y = await narrate(uzun, ayar({ voiceEngine: 'clone' }));
  assert.equal(y.length, 2);
  const metinler = giden.map((g) => g.json.contents[0].parts[0].text);
  assert.deepEqual(metinler, [uzun.map((s) => s.narration).join('\n\n'), ...uzun.map((s) => s.narration)]);
  assert.ok(giden.every((g) => !g.json.contents[0].parts[0].speechMetadata?.style), 'kopya sese ek üslup yazılmaz');
  uzun[1].narration = 'Bu cümle sonradan değiştirildi ve yeniden okunacak.';
  giden.length = 0;
  await narrate(uzun, ayar({ voiceEngine: 'clone', voiceCare: 'scene' }));
  assert.deepEqual(giden.map((g) => g.json.contents[0].parts[0].text), [uzun[1].narration]);
});

test('Azure ve Cartesia: istek biçimi', async () => {
  sifirla((p) => ({ body: p.url.endsWith('/voices/list') ? JSON.stringify([{ ShortName: 'tr-TR-EmelNeural', LocalName: 'Emel', Locale: 'tr-TR', Gender: 'Female' }]) : p.url.includes('/voices?') ? JSON.stringify({ data: [{ id: 'abcdefgh-1', name: 'Ada', language: 'tr' }] }) : ton() }));
  assert.deepEqual(await cloudVoices('azure', ayar({ azureRegion: 'westeurope' })), [['tr-TR-EmelNeural', 'Emel (kadın)']]);
  await narrate([{ narration: 'Bir & iki <üç> burada.' }], ayar({ voiceEngine: 'cartesia' }));
  const g = giden.at(-1);
  assert.equal(g.auth, 'cartesia');
  assert.equal(g.json.language, 'tr');
  assert.equal(g.json.voice, 'abcdefgh-1');
  assert.equal(g.json.output_format.encoding, 'pcm_s16le');
});
