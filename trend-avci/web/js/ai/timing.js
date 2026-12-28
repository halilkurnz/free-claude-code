// Sözcük sözcük altyazı zamanı: üretilen ses Groq Whisper'a dinletilir, her sözcüğün gerçek anı alınır.
import { request, bytesToBase64 } from '../net.js';
import { resample, wavBytes } from '../media/pcm.js';
import { rateLimitFrom } from './providers.js';

const RATE = 16000;
const GAP = 0.6;
const MAX_SECONDS = 480;

async function listen(samples, language) {
  const res = await request('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST', auth: 'groq', timeoutMs: 180000,
    form: [
      { name: 'model', value: 'whisper-large-v3-turbo' }, { name: 'language', value: language.slice(0, 2) },
      { name: 'response_format', value: 'verbose_json' }, { name: 'timestamp_granularities[]', value: 'word' }, { name: 'temperature', value: '0' },
      { name: 'file', filename: 'ses.wav', type: 'audio/wav', base64: bytesToBase64(wavBytes(samples, RATE)) },
    ],
  });
  return (JSON.parse(res.body).words || []).map((w) => ({ word: String(w.word || ''), start: Number(w.start) || 0, end: Number(w.end) || 0 }));
}

// Sahne sesleri araya sessizlik konarak birleştirilir: az istek, kesin sınır.
export async function wordMarks(voice, language, { signal } = {}) {
  const groups = [];
  let cur = null;
  voice.forEach((v, i) => {
    if (!v.samples?.length) return;
    if (!cur || cur.seconds + v.seconds > MAX_SECONDS) groups.push(cur = { seconds: 0, parts: [] });
    cur.parts.push({ i, at: cur.seconds, seconds: v.seconds });
    cur.seconds += v.seconds + GAP;
  });
  const marks = voice.map(() => null);
  for (const g of groups) {
    signal?.throwIfAborted();
    const all = new Float32Array(Math.ceil(g.seconds * RATE) + RATE);
    for (const p of g.parts) all.set(resample(voice[p.i].samples, voice[p.i].rate, RATE), Math.round(p.at * RATE));
    let words;
    try {
      words = await listen(all, language);
    } catch (err) {
      throw rateLimitFrom(err) || err;
    }
    for (const p of g.parts) {
      marks[p.i] = words.filter((w) => (w.start + w.end) / 2 >= p.at - GAP / 2 && (w.start + w.end) / 2 < p.at + p.seconds + GAP / 2)
        .map((w) => ({ word: w.word, start: Math.max(0, w.start - p.at), end: Math.min(p.seconds, w.end - p.at) }));
    }
  }
  return marks;
}
