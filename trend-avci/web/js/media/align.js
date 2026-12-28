// Altyazıyı sese eşleme: sözcükler hece sayısına göre, cümle araları sesteki gerçek duraklamalara oturtulur.
// Saf işlevler; testte de çalışır.

// Noktalama sözcüğüne yapışık kalır: açılış işaretleri sonraki, diğerleri önceki sözcüğe.
export function tokenize(text, locale) {
  const tokens = [];
  let prefix = '';
  let gap = true;
  for (const part of new Intl.Segmenter(locale, { granularity: 'word' }).segment(String(text))) {
    const piece = part.segment.trim();
    if (!piece) {
      gap = true;
      continue;
    }
    if (part.isWordLike) {
      tokens.push(prefix + piece);
      prefix = '';
    } else if (gap && tokens.length && /^[—–-]+$/.test(piece)) {
      tokens[tokens.length - 1] += ` ${piece}`;
    } else if (gap || !tokens.length || prefix) {
      prefix += piece;
    } else {
      tokens[tokens.length - 1] += piece;
    }
    gap = false;
  }
  if (prefix) {
    if (tokens.length) tokens[tokens.length - 1] += prefix;
    else tokens.push(prefix);
  }
  return tokens;
}

const VOWELS = /[aeıioöuüâîûáàãåéèêëíìïóòôõúùýąęėįųāēīōūœæаеёиоуыэюяіїєαεηιουω]/gi;

// Bir sözcüğün okunma süresine ağırlığı (yaklaşık hece sayısı).
export function syllables(token) {
  const word = token.toLocaleLowerCase('tr');
  const digits = word.match(/\d/g)?.length || 0;
  const cjk = word.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length || 0;
  let n = digits * 1.7 + cjk;
  const vowels = word.match(VOWELS)?.length || 0;
  if (/[a-z]/.test(word) && !/[ışğİ]/.test(word) && /(th|wh|ee|oo|ea|ou|ai)/.test(word)) {
    n += word.match(/[aeiouy]+/g)?.length || 0; // İngilizce: yan yana ünlüler tek hece
  } else {
    n += vowels;
  }
  if (!n) n = Math.max(1, word.replace(/[^\p{L}]/gu, '').length / 2); // Arapça, İbranice gibi ünlüsüz yazımlar
  return n + 0.25;
}

const BREAK = /[.!?…;:,。！？、，]["'”’)]*$/;

function spread(tokens, weights, from, to) {
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let t = from;
  return tokens.map((text, i) => {
    const d = (weights[i] / total) * (to - from);
    const word = { text, start: t, end: t + d };
    t += d;
    return word;
  });
}

// spans: konuşma aralıkları (saniye). Dönen zamanlar da aynı ses dosyasına görelidir.
export function alignWords(text, spans, seconds, locale = 'tr-TR') {
  const tokens = tokenize(text, locale);
  if (!tokens.length) return [];
  const weights = tokens.map(syllables);
  const speech = (spans || []).filter((s) => s.end > s.start);
  if (!speech.length) return spread(tokens, weights, Math.min(0.05, seconds / 10), Math.max(0.1, seconds - 0.05));

  // "Konuşma zamanı": duraklamalar çıkarılmış zaman ekseni.
  const starts = [];
  let total = 0;
  for (const s of speech) { starts.push(total); total += s.end - s.start; }
  const toReal = (v, isEnd) => {
    let i = speech.length - 1;
    while (i > 0 && (isEnd ? starts[i] >= v - 1e-9 : starts[i] > v + 1e-9)) i -= 1;
    return Math.min(speech[i].end, speech[i].start + Math.max(0, v - starts[i]));
  };
  const pauses = speech.slice(1).map((s, i) => ({ at: starts[i + 1], length: s.start - speech[i].end }));

  const sum = weights.reduce((a, b) => a + b, 0);
  const anchors = [{ index: 0, at: 0 }];
  let acc = 0;
  let nextPause = 0;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    acc += weights[i];
    if (!BREAK.test(tokens[i])) continue;
    const last = anchors[anchors.length - 1];
    // Beklenen yer, son sabitlenen noktadan itibaren yeniden hesaplanır: hata birikmez.
    const before = weights.slice(0, last.index).reduce((a, b) => a + b, 0);
    const expected = last.at + ((acc - before) / (sum - before)) * (total - last.at);
    const reach = Math.max(0.6, total * 0.12);
    let best = -1;
    let score = Infinity;
    for (let k = nextPause; k < pauses.length; k += 1) {
      const miss = Math.abs(pauses[k].at - expected);
      if (miss > reach) continue;
      const strong = /[.!?…。！？]["'”’)]*$/.test(tokens[i]) ? 1.2 : 0.6;
      const s = miss - Math.min(0.6, pauses[k].length) * strong;
      if (s < score) { score = s; best = k; }
    }
    if (best >= 0 && pauses[best].at > last.at) {
      anchors.push({ index: i + 1, at: pauses[best].at });
      nextPause = best + 1;
    }
  }
  anchors.push({ index: tokens.length, at: total });

  const words = [];
  for (let a = 0; a + 1 < anchors.length; a += 1) {
    const from = anchors[a];
    const to = anchors[a + 1];
    for (const w of spread(tokens.slice(from.index, to.index), weights.slice(from.index, to.index), from.at, to.at)) {
      const start = toReal(w.start, false);
      words.push({ text: w.text, start, end: Math.max(start + 0.02, toReal(w.end, true)) });
    }
  }
  return words;
}

// Sözcükleri ekranda birlikte görünecek satırlara böler.
export function chunkWords(words, perChunk, maxChars = 26) {
  const chunks = [];
  let cur = [];
  let chars = 0;
  const flush = () => {
    if (cur.length) chunks.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end });
    cur = [];
    chars = 0;
  };
  for (const w of words) {
    if (cur.length && (cur.length >= perChunk || chars + w.text.length > maxChars)) flush();
    cur.push(w);
    chars += w.text.length + 1;
    if (/[.!?…。！？]$/.test(w.text)) flush();
  }
  flush();
  return chunks;
}

// words: satır başına sözcük (0 = ekrana göre otomatik).
export function chunkShape(portrait, words = 0) {
  if (words > 0) return [words, Math.max(14, words * 14)];
  return portrait ? [4, 24] : [7, 46];
}

const letters = (s) => String(s).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu, '');

// marks: ses tanımadan gelen gerçek sözcük zamanları. Yazım küçük farklar içerebileceği için
// sözcükler, harf sayısına göre oranlanarak eşlenir. Metinler çok farklıysa null döner.
export function alignMarks(text, marks, locale = 'tr-TR') {
  const tokens = tokenize(text, locale);
  const heard = (marks || []).map((m) => ({ n: letters(m.word).length, start: m.start, end: m.end })).filter((m) => m.n && m.end > m.start);
  const total = heard.reduce((s, m) => s + m.n, 0);
  const sizes = tokens.map((t) => letters(t).length);
  const want = sizes.reduce((a, b) => a + b, 0);
  if (!total || !want || total / want < 0.75 || total / want > 1.3) return null;
  let k = 0;
  let passed = 0;
  const timeAt = (chars, isEnd) => {
    while (k < heard.length - 1 && (isEnd ? passed + heard[k].n < chars - 1e-6 : passed + heard[k].n <= chars + 1e-6)) { passed += heard[k].n; k += 1; }
    const m = heard[k];
    return m.start + (m.end - m.start) * Math.min(1, Math.max(0, (chars - passed) / m.n));
  };
  let sum = 0;
  let last = 0;
  return tokens.map((token, i) => {
    const start = Math.max(last, timeAt((sum * total) / want, false));
    sum += sizes[i];
    const end = Math.max(start + 0.04, timeAt((sum * total) / want, true));
    last = end;
    return { text: token, start, end };
  });
}

export function makeLines(text, spans, seconds, locale, portrait, words = 0, marks = null) {
  const [perChunk, maxChars] = chunkShape(portrait, words);
  return chunkWords(alignMarks(text, marks, locale) || alignWords(text, spans, seconds, locale), perChunk, maxChars);
}

// Elle düzeltme: satır başlangıçları değişince sözcükler yeni aralığa yeniden yayılır.
export function retime(lines, speechEnd) {
  return lines.map((line, i) => {
    const next = lines[i + 1];
    const limit = next ? next.start : Math.max(speechEnd, line.start + 0.3);
    const natural = line.words[line.words.length - 1].end - line.words[0].start;
    const end = Math.max(line.start + 0.08, Math.min(limit, line.start + Math.max(natural, 0.3)));
    const oldStart = line.words[0].start;
    const scale = (end - line.start) / Math.max(0.01, natural);
    const words = line.words.map((w) => ({
      text: w.text,
      start: line.start + (w.start - oldStart) * scale,
      end: line.start + (w.end - oldStart) * scale,
    }));
    return { words, start: line.start, end };
  });
}
