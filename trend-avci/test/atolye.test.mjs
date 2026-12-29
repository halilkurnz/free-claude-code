import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.window = { desktopBridge: { call: async () => ({ ok: true, result: {} }), onEvent() {} } };
const { STEP, findMoments, nudge, parsePicks } = await import('../web/js/media/moments.js');
const { layout, momentMixer } = await import('../web/js/media/recut.js');
const { RATE } = await import('../web/js/media/audio.js');

// Sakin anlatım; verilen saniyelerde tezahürat.
const mac = (duration, goller) => {
  const loud = Float32Array.from({ length: duration / STEP }, (_, i) => {
    const t = i * STEP;
    const gol = goller.find((g) => t >= g && t < g + 6);
    return (gol === undefined ? 0.03 : 0.3) * (1 + 0.2 * Math.sin(i * 1.7));
  });
  return { loud, visual: [], duration };
};

test('önemli anlar: iki saatlik maçta tezahüratlar bulunur, öncesi de alınır', () => {
  const goller = [900, 2500, 4100, 6000];
  const t = Date.now();
  const anlar = findMoments(mac(7200, goller), { kind: 'sport', count: 4, length: 20 });
  assert.ok(Date.now() - t < 3000);
  assert.equal(anlar.length, 4);
  anlar.forEach((a, i) => {
    assert.ok(a.start < goller[i] - 2 && a.end > goller[i] + 3, JSON.stringify(a));
    assert.ok(Math.abs(a.end - a.start - 20) <= 3.5);
    assert.ok(a.why.length);
  });
});

test('önemli anlar: düz sesli iki saatte üç kısa tezahürat kaçmaz', () => {
  const goller = [1440, 3240, 5760];
  const loud = Float32Array.from({ length: 7200 / STEP }, (_, i) => (goller.some((g) => i * STEP >= g && i * STEP < g + 6) ? 0.3 : 0.02));
  const visual = Array.from({ length: 900 }, (_, i) => ({ t: i * 8, change: 0.02 + 0.02 * (i % 7) }));
  const anlar = findMoments({ loud, visual, duration: 7200 }, { kind: 'sport', count: 3, length: 15 });
  anlar.forEach((a, i) => assert.ok(a.start < goller[i] && a.end > goller[i] + 2, JSON.stringify(a)));
});

test('önemli anlar: çakışmaz, videonun dışına taşmaz, kısa videoda da çalışır', () => {
  for (const [sure, count] of [[40, 12], [6, 3], [600, 12]]) {
    const anlar = findMoments(mac(sure, [2]), { kind: 'film', count, length: 15 });
    assert.ok(anlar.length >= 1);
    anlar.forEach((a, i) => {
      assert.ok(a.start >= 0 && a.end <= sure + 1e-6 && a.end > a.start);
      if (i) assert.ok(a.start >= anlar[i - 1].end);
    });
  }
});

test('önemli anlar: ses yoksa görüntü değişimine bakılır', () => {
  const visual = Array.from({ length: 300 }, (_, i) => ({ t: i * 2, change: i >= 100 && i < 110 ? 0.4 : 0.01 }));
  const [a] = findMoments({ loud: new Float32Array(0), visual, duration: 600 }, { kind: 'sport', count: 1, length: 15 });
  assert.ok(a.start > 180 && a.end < 240, JSON.stringify(a));
  assert.deepEqual(a.why, ['Görüntü çok hareketli']);
});

test('an kenarı: videonun dışına çıkmaz, çok kısalmaz', () => {
  assert.equal(nudge({ start: 0.5, end: 10 }, 'start', -1, 20).start, 0);
  assert.equal(nudge({ start: 5, end: 7.5 }, 'end', -1, 20).end, 7.5);
  assert.equal(nudge({ start: 5, end: 19.5 }, 'end', 1, 20).end, 20);
});

test('yapay zekâ seçimi: geçersiz ve yinelenen numaralar atılır', () => {
  const aday = [{ start: 50, end: 60, why: ['x'] }, { start: 10, end: 20, why: ['y'] }];
  const p = parsePicks('```{"title":"T","hashtags":["#maç günü"],"moments":[{"n":1,"title":"A","why":"z"},{"n":1},{"n":9},{"n":2}]}```', aday, 5);
  assert.deepEqual(p.moments.map((m) => m.start), [10, 50]);
  assert.equal(p.moments[1].title, 'A');
  assert.deepEqual(p.hashtags, ['#maçgünü']);
  assert.throws(() => parsePicks('yok', aday, 2));
  assert.throws(() => parsePicks('{"moments":[{"n":7}]}', aday, 2));
});

test('kısa videonun sesi: her an kendi yerinde, iki kanal ayrı, bir kez okunur', async () => {
  const { scenes, duration } = layout([{ start: 100, end: 102 }, { start: 500, end: 503 }]);
  assert.equal(duration, 5);
  const okunan = [];
  const m = momentMixer({ scenes, duration, load: async (a) => {
    okunan.push(a.start);
    const n = Math.round((a.end - a.start) * RATE);
    return { left: new Float32Array(n).fill(a.start === 100 ? 0.2 : 0.6), right: new Float32Array(n).fill(-0.1) };
  } });
  const sol = [];
  const sag = [];
  for (let at = 0; at < m.length; at += 4800) { const [l, r] = await m.block(at, 4800); sol.push(...l); sag.push(...r); }
  assert.equal(sol.length, 5 * RATE);
  assert.deepEqual(okunan, [100, 500]);
  assert.ok(Math.abs(sol[RATE] - 0.2) < 1e-6 && Math.abs(sol[4 * RATE] - 0.6) < 1e-6 && Math.abs(sag[RATE] + 0.1) < 1e-6);
  assert.ok(Math.abs(sol[2 * RATE]) < 0.01, 'birleşme yerinde yumuşak geçiş');
});

const { phrases, fitDub, quietSpans, gainAt } = await import('../web/js/media/dub.js');
const { parseDub, roomFor } = await import('../web/js/ai/dubtext.js');
const { needsHearing } = await import('../web/js/ai/pickmoments.js');

test('dublaj: konuşma duraklamada, cümle sonunda ve uzayınca bölünür', () => {
  const w = (word, start, end) => ({ word, start, end });
  const p = phrases([w('Bir', 0, 0.6), w('gol!', 0.7, 1.5), w('Harika', 1.6, 2), w('oldu', 4, 4.5)]);
  assert.deepEqual(p.map((x) => x.text), ['Bir gol!', 'Harika', 'oldu']);
  const uzun = phrases(Array.from({ length: 60 }, (_, i) => w('a', i * 0.5, i * 0.5 + 0.4)));
  assert.ok(uzun.length > 3 && uzun.every((x) => x.end - x.start <= 9));
  assert.deepEqual(phrases([]), []);
});

test('dublaj: ses yerine oturur, üst üste binmez, sığmazsa hızlanır', () => {
  const rahat = fitDub([1, 6], [2, 2], 10);
  assert.deepEqual(rahat.list.map((x) => [x.start, x.factor]), [[1, 1], [6, 1]]);
  for (const [bas, uzun, sure] of [[[0, 3, 6], [4, 4, 4], 10], [[5, 7], [5, 5], 10], [[0, 1], [9, 9], 12]]) {
    const { list, cut } = fitDub(bas, uzun, sure);
    list.forEach((x, i) => { if (i) assert.ok(x.start >= list[i - 1].end); assert.ok(x.factor <= 1.6 && x.factor >= 1); });
    assert.ok(cut < 0.01, JSON.stringify([list, cut]));
  }
  assert.ok(fitDub([0], [30], 10).cut > 5, 'sığmayan bildirilir');
});

test('dublaj: özgün ses konuşmada kısılır, dışında açık kalır', () => {
  const q = quietSpans([{ start: 5, end: 6 }, { start: 2, end: 4.5 }], 10);
  assert.equal(q.length, 1);
  assert.ok(Math.abs(gainAt(q, 4, 0.12) - 0.12) < 1e-9);
  assert.equal(gainAt(q, 0.5, 0.12), 1);
  assert.equal(gainAt(q, 9, 0), 1);
});

test('dublaj çevirisi: satır sayısı tutmazsa kabul edilmez', () => {
  assert.equal(parseDub('```{"title":"T","lines":["a","b"]}```', 2).lines.length, 2);
  assert.throws(() => parseDub('{"lines":["a"]}', 2), /Tekrar dene/);
  assert.ok(roomFor(5, 'ja-JP') < roomFor(5, 'en-US'));
});

test('uzatılan an yeniden dinlenir', () => {
  const m = { start: 10, end: 20, heard: [10, 20], words: [] };
  assert.equal(needsHearing(m), false);
  assert.equal(needsHearing({ ...m, end: 21 }), true);
  assert.equal(needsHearing({ start: 1, end: 2 }), true);
});

test('altyazı: uzun duraklamada ekranda takılı kalmaz', async () => {
  const { cueAt } = await import('../web/js/media/render.js');
  const cues = [{ start: 1, end: 2 }, { start: 8, end: 9 }];
  assert.equal(cueAt({ cues, voiceEnd: 10, linger: 0.8 }, 2.5), cues[0]);
  assert.equal(cueAt({ cues, voiceEnd: 10, linger: 0.8 }, 5), null);
  assert.equal(cueAt({ cues, voiceEnd: 10 }, 5), cues[0]);
});
