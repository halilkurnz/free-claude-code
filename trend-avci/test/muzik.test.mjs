// 1.6.0: Müzik sekmesi: besteci, örnek dinleme, yapay zekâ istekleri.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ||= {};
const { STYLES, compose, layout, normalize } = await import('../web/js/music/compose.js');
const { findTempo, findKey, analyzeSong, nearestStyle } = await import('../web/js/music/listen.js');
const { stringSamples } = await import('../web/js/music/synth.js');
const engines = await import('../web/js/music/engines.js');
const { wavStereo } = await import('../web/js/media/pcm.js');
const { parseCommand } = await import('../web/js/commands.js');

test('besteci: her tarz istenen sürede, geçerli notalarla bestelenir', () => {
  for (const style of Object.keys(STYLES)) {
    for (const seconds of [15, 60, 180, 600]) {
      const s = compose({ style, seconds, seed: 42 });
      assert.ok(Math.abs(s.duration - seconds) < 2, `${style} ${seconds}: ${s.duration}`);
      assert.ok(s.notes.length > 10);
      for (const n of s.notes) assert.ok(n.m >= 24 && n.m <= 96 && n.t >= 0 && n.d > 0 && n.d < 5.1 && n.t < s.duration, `${style} ${JSON.stringify(n)}`);
      assert.equal(s.sections.at(-1).end <= s.duration, true);
    }
  }
});

test('besteci: aynı numara aynı beste, başka numara başka beste', () => {
  const notes = (seed, more = {}) => JSON.stringify(compose({ style: 'pop', seconds: 60, seed, ...more }).notes);
  assert.equal(notes(7), notes(7));
  assert.notEqual(notes(7), notes(8));
});

test('besteci: kullanıcının seçtiği ton, gam ve çalgılara uyar', () => {
  const s = compose({ style: 'rock', seconds: 60, seed: 3, key: 2, scale: 'hicaz', parts: { drums: false, arp: false } });
  assert.equal(s.hits.length, 0);
  assert.ok(!s.notes.some((n) => n.part === 'arp'));
  const allowed = new Set([0, 1, 4, 5, 7, 8, 10].map((x) => (x + 2) % 12));
  assert.ok(s.notes.every((n) => allowed.has(n.m % 12)));
  assert.equal(normalize({ style: 'yok', key: null, seconds: 9999 }).seconds, 600);
});

test('bölümler ölçüleri boşluksuz kaplar', () => {
  for (let bars = 4; bars < 330; bars += 1) {
    let at = 0;
    for (const s of layout(bars)) { assert.equal(s.from, at); assert.ok(s.bars > 0); at += s.bars; }
    assert.equal(at, bars);
  }
});

test('örnek dinleme: tempo ve ton bulunur', () => {
  const rate = 24000;
  for (const bpm of [90, 120]) {
    const x = new Float32Array(rate * 20);
    for (let t = 0; t < 19.5; t += 60 / bpm) for (let i = 0; i < 2000; i += 1) x[Math.round(t * rate) + i] += Math.sin(i / 8) * Math.exp(-i / 400);
    assert.ok(Math.abs(findTempo(x, rate) - bpm) <= 2, `${bpm}: ${findTempo(x, rate)}`);
  }
  const chord = (midis) => (i) => midis.reduce((s, m) => s + Math.sin((2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * i) / rate), 0) / midis.length;
  const bars = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]].map(chord); // Do majör: I IV V I
  const song = Float32Array.from({ length: rate * 8 }, (_, i) => bars[Math.floor(i / (rate * 2))](i) * 0.5);
  assert.deepEqual([findKey(song, rate).key, findKey(song, rate).scale], [0, 'major']);
  const about = analyzeSong(song, rate);
  assert.ok(STYLES[nearestStyle(about)] && about.energy >= 10 && about.energy <= 100);
});

test('tel sesi doğru perdede', () => {
  const s = stringSamples(57, 0.6); // La = 220 Hz
  let best = 0;
  let value = -Infinity;
  for (let lag = 150; lag < 260; lag += 1) {
    let sum = 0;
    for (let i = 4000; i < 12000; i += 1) sum += s[i] * s[i + lag];
    if (sum > value) { value = sum; best = lag; }
  }
  assert.ok(Math.abs(44100 / best - 220) < 2, String(44100 / best));
});

test('ACE-Step isteği: sözlü ve enstrümantal ayrılır', () => {
  const o = { style: 'anadolu', seconds: 120, bpm: 98, key: 2, scale: 'hicaz', language: 'tr', voice: 'female vocal', lyrics: '[Verse]\nMerhaba', description: '' };
  const sung = engines.aceFields({ ...o, vocal: true });
  assert.equal(sung.vocal_language, 'tr');
  assert.equal(sung.lyrics, '[Verse]\nMerhaba');
  assert.equal(sung.key_scale, 'D minor');
  assert.match(sung.prompt, /sung in Turkish/);
  const plain = engines.aceFields({ ...o, vocal: false });
  assert.equal(plain.lyrics, '[Instrumental]');
  assert.match(plain.prompt, /no vocals/);
  assert.equal(engines.aceFields({ ...o, seconds: 600 }).audio_format, 'mp3');
  // 32 bit, 48 kHz, iki kanal WAV 40 MB yanıt sınırını yaklaşık 109. saniyede aşar.
  assert.equal(engines.aceFields({ ...o, seconds: 60 }).audio_format, 'wav');
  assert.equal(engines.aceFields({ ...o, seconds: 120 }).audio_format, 'mp3');
  assert.match(engines.lyriaPrompt({ ...o, vocal: false }), /2 minutes[^]*Instrumental only/);
  // Örnek parça, programın 2 MB istek sınırına sığmalı.
  assert.ok(engines.referenceClip(new Float32Array(32000 * 90), 32000).length < 2 * 1024 * 1024 - 5000);
});

test('örnek tarifi: bozuk ya da kötü yanıt ayarları bozamaz', () => {
  const d = engines.parseDescription('```json\n{"style":"__proto__","bpm":900,"key":"Bb","mode":"minor","energy":500,"description":"warm"}```');
  assert.deepEqual([d.style, d.bpm, d.key, d.scale, d.energy], [null, 0, 10, 'minor', 60]);
  assert.throws(() => engines.parseDescription('olmadı'), /Tekrar dene/);
  assert.equal(engines.cleanLyrics('```\n[Verse]\r\n**Merhaba**\n```'), '[Verse]\nMerhaba');
});

test('stereo WAV başlığı doğru', () => {
  const [head, data] = wavStereo(new Int16Array(200), 44100);
  const v = new DataView(head.buffer);
  assert.deepEqual([head.length, v.getUint16(22, true), v.getUint32(28, true), v.getUint16(32, true), v.getUint32(40, true), data.length], [44, 2, 176400, 4, 400, 200]);
});

test('komut: müzik ekranı açılır', () => assert.deepEqual(parseCommand('müzik üret'), { type: 'open', value: 'music' }));
