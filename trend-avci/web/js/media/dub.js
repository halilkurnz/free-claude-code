// Dublaj yerleşimi: konuşmayı cümle parçalarına böler, çevrilen sesi özgün konuşmanın zamanına oturtur. Saf işlevler.
const MAX_SECONDS = 9;
const GAP = 0.65;
const FAST = 1.35; // bundan hızlısı doğal gelmez; yalnız başka çare yoksa aşılır
const LIMIT = 1.6;
const BREATH = 0.06;

// words: [{ word, start, end }] → [{ text, start, end }]. Duraklamada, cümle sonunda ya da uzayınca bölünür.
export function phrases(words) {
  const out = [];
  let cur = null;
  for (const w of words) {
    const text = String(w.word || '').trim();
    if (!text) continue;
    const ended = cur && /[.!?…。！？]["'”’)]*$/.test(cur.text) && cur.end - cur.start > 1;
    if (!cur || w.start - cur.end > GAP || w.end - cur.start > MAX_SECONDS || ended) out.push(cur = { text, start: w.start, end: w.end });
    else {
      cur.text += ` ${text}`;
      cur.end = Math.max(cur.end, w.end);
    }
  }
  return out;
}

// starts: parçaların özgün başlangıcı · lengths: çevrilmiş seslerin süresi · seconds: anın süresi.
// Her parça kendi yerinde başlar; sığmazsa biraz hızlanır, yine sığmazsa sonraki parçanın boşluğuna taşar.
export function fitDub(starts, lengths, seconds) {
  const place = (max) => {
    let cursor = 0;
    return starts.map((s, i) => {
      const start = Math.max(s, cursor);
      const room = Math.max(0.2, (starts[i + 1] ?? seconds) - start - BREATH);
      const factor = Math.min(max, Math.max(1, lengths[i] / room));
      const end = start + lengths[i] / factor;
      cursor = end + BREATH;
      return { start, end, factor };
    });
  };
  const over = (list) => (list.length ? list[list.length - 1].end - seconds : 0);
  let list = place(FAST);
  if (over(list) > 0.01) list = place(LIMIT);
  if (over(list) > 0.01) {
    // Son çare: baştan başlat, boşlukları kapat.
    const total = lengths.reduce((a, b) => a + b, 0);
    const factor = Math.min(LIMIT, Math.max(1, total / Math.max(0.5, seconds - BREATH * lengths.length)));
    let t = 0;
    list = lengths.map((n) => { const p = { start: t, end: t + n / factor, factor }; t = p.end + BREATH; return p; });
  }
  return { list, cut: Math.max(0, over(list)) };
}

// Özgün sesin kısılacağı aralıklar: hem eski hem yeni konuşma boyunca. Yakın aralıklar birleşir, ses inip çıkmaz.
export function quietSpans(spans, seconds, join = 0.8) {
  const out = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, s.start - 0.15);
    const end = Math.min(seconds, s.end + 0.2);
    const last = out[out.length - 1];
    if (last && start - last.end < join) last.end = Math.max(last.end, end);
    else if (end > start) out.push({ start, end });
  }
  return out;
}

// t anındaki özgün ses düzeyi: aralıkta "low", dışında 1; kenarlarda yumuşak geçiş.
export function gainAt(spans, t, low, ramp = 0.12) {
  let gain = 1;
  for (const s of spans) {
    if (t < s.start - ramp || t > s.end + ramp) continue;
    const depth = Math.min(1, (t - s.start + ramp) / ramp, (s.end + ramp - t) / ramp);
    gain = Math.min(gain, 1 - (1 - low) * Math.max(0, depth));
  }
  return gain;
}
