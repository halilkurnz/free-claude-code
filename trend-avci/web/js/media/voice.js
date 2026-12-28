// Seslendirme: cihaz sesleri, Gemini sesleri, kendi sesinin kopyası, kendi kaydın veya sessiz (yalnız altyazı).
import { call } from '../native.js';
import { base64ToBytes, postJson, HttpError } from '../net.js';
import { rateLimitFrom } from '../ai/providers.js';
import { countWords, languageInfo } from '../ai/script.js';
import { speechSpans, resample } from './pcm.js';
import { clonedSpeech } from '../ai/voiceclone.js';

export const GEMINI_VOICES = [
  ['Kore', 'Kore (kadın, net)'], ['Aoede', 'Aoede (kadın, sıcak)'], ['Leda', 'Leda (kadın, genç)'], ['Zephyr', 'Zephyr (kadın, parlak)'],
  ['Puck', 'Puck (erkek, neşeli)'], ['Charon', 'Charon (erkek, bilgi verici)'], ['Fenrir', 'Fenrir (erkek, heyecanlı)'], ['Orus', 'Orus (erkek, tok)'],
];
const TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
export const VOICE_RATE = 24000;

let voiceCache = null;
export async function deviceVoices() {
  if (!voiceCache) voiceCache = (await call('tts.voices')).voices;
  return voiceCache;
}

const norm = (l) => String(l || '').toLowerCase().replace('_', '-');

export function voicesFor(voices, language) {
  const want = norm(language);
  const base = want.split('-')[0];
  const exact = voices.filter((v) => norm(v.lang) === want);
  const near = voices.filter((v) => norm(v.lang) !== want && norm(v.lang).split('-')[0] === base);
  return [...exact, ...near];
}

// Her biçimdeki sesi tek kanallı 24 kHz örneklere çevirir.
export async function decode(bytes) {
  const ctx = new OfflineAudioContext(1, 1, VOICE_RATE);
  const buffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i += 1) out[i] += data[i] / buffer.numberOfChannels;
  }
  return out;
}

export function pcmSamples(bytes, sampleRate) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = view.getInt16(i * 2, true) / 32768;
  return resample(out, sampleRate, VOICE_RATE);
}

// Baştaki ve sondaki sessizliği kırpar; konuşma aralıklarını da verir (altyazı eşlemesi için).
export function tighten(samples, rate = VOICE_RATE) {
  const spans = speechSpans(samples, rate);
  if (!spans.length) return { samples, rate, seconds: samples.length / rate, spans: [] };
  const from = Math.max(0, spans[0].start - 0.12);
  const to = Math.min(samples.length / rate, spans[spans.length - 1].end + 0.2);
  const cut = samples.slice(Math.round(from * rate), Math.round(to * rate));
  return { samples: cut, rate, seconds: cut.length / rate, spans: spans.map((s) => ({ start: s.start - from, end: s.end - from })) };
}

// Tek parça anlatımı, beklenen sınırlara en yakın sessizliklerden sahnelere böler.
export function splitPoints(samples, sampleRate, weights) {
  const frame = Math.round(sampleRate * 0.02);
  const energy = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j += 1) sum += samples[j] * samples[j];
    energy.push(Math.sqrt(sum / frame));
  }
  const peak = energy.reduce((m, e) => Math.max(m, e), 1e-9);
  const total = weights.reduce((a, b) => a + b, 0);
  const points = [0];
  let cum = 0;
  for (let k = 0; k < weights.length - 1; k += 1) {
    cum += weights[k];
    const expected = Math.round((cum / total) * energy.length);
    const span = Math.max(25, Math.round(0.45 * (Math.min(weights[k], weights[k + 1]) / total) * energy.length));
    let best = expected;
    let score = Infinity;
    for (let f = Math.max(0, expected - span); f < Math.min(energy.length, expected + span); f += 1) {
      // Uzun bir boşluk ara (paragraf arası); uzaklığa küçük ceza ver.
      let quiet = 0;
      for (let d = -8; d <= 8; d += 1) quiet += energy[Math.min(energy.length - 1, Math.max(0, f + d))];
      const s = quiet / 17 / peak + 0.12 * (Math.abs(f - expected) / span);
      if (s < score) { score = s; best = f; }
    }
    points.push(Math.max(points[points.length - 1] + 1, best * frame));
  }
  points.push(samples.length);
  return points;
}

async function geminiSpeech(text, voice) {
  let lastError;
  for (const model of TTS_MODELS) {
    try {
      const res = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        contents: [{ parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }, { auth: 'gemini', timeoutMs: 180000 });
      return await audioFrom(res);
    } catch (err) {
      lastError = err;
      if (!(err instanceof HttpError && err.status === 404)) break;
    }
  }
  throw rateLimitFrom(lastError) || lastError;
}

export async function audioFrom(res) {
  const data = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!data) throw new Error('Gemini ses döndürmedi.');
  const bytes = base64ToBytes(data.data);
  if (/wav|mp3|mpeg|ogg/i.test(data.mimeType)) return decode(bytes);
  return pcmSamples(bytes, Number(/rate=(\d+)/.exec(data.mimeType)?.[1]) || 24000);
}

// Ücretsiz katmanda dakikalık sınıra takılınca kısa süre bekleyip yeniden dener.
export async function patiently(task, { signal, onWait = () => {}, tries = 4 } = {}) {
  for (let i = 0; ; i += 1) {
    try {
      return await task();
    } catch (err) {
      const wait = err.code === 'RATE' ? err.retryAt - Date.now() : 0;
      if (!wait || wait > 3 * 60000 || i >= tries - 1) throw err;
      onWait(Math.ceil(wait / 1000));
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, wait + 1000);
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
      });
    }
  }
}

// Sahneleri, tek istekte okunacak boyutta gruplara ayırır (yaklaşık iki dakikalık parçalar).
export function groupScenes(scenes, maxChars = 1800) {
  const groups = [];
  let cur = [];
  let chars = 0;
  scenes.forEach((s, i) => {
    if (cur.length && chars + s.narration.length > maxChars) {
      groups.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(i);
    chars += s.narration.length;
  });
  if (cur.length) groups.push(cur);
  return groups;
}

export async function narrate(scenes, v, { recordings = [], signal, onProgress = () => {}, onWait } = {}) {
  const [, , english, wps] = languageInfo(v.language);
  if (v.voiceEngine === 'none') {
    return scenes.map((s) => ({ samples: null, rate: VOICE_RATE, spans: [], seconds: Math.max(2.5, countWords(s.narration, v.language) / wps + 0.6) }));
  }
  const out = [];
  if (v.voiceEngine === 'record') {
    for (let i = 0; i < scenes.length; i += 1) {
      if (!recordings[i]) throw new Error(`${i + 1}. sahne için ses kaydı yok.`);
      out.push(tighten(await decode(new Uint8Array(await recordings[i].arrayBuffer()))));
      onProgress((i + 1) / scenes.length);
    }
    return out;
  }
  if (v.voiceEngine === 'gemini' || v.voiceEngine === 'clone') {
    const pace = v.rate > 1.1 ? ' at a brisk pace' : v.rate < 0.9 ? ' slowly' : '';
    const groups = groupScenes(scenes);
    let done = 0;
    for (const group of groups) {
      signal?.throwIfAborted();
      const text = group.map((i) => scenes[i].narration).join('\n\n');
      const speak = v.voiceEngine === 'clone'
        ? () => clonedSpeech(text, { style: v.rate > 1.1 ? 'brisk and engaging' : 'natural and engaging storytelling' })
        : () => geminiSpeech(`Read this ${english} narration as an engaging storyteller${v.dialect ? ` using ${v.dialect}` : ''}${pace}. Pause for a moment between paragraphs.\n\n${text}`, v.geminiVoice);
      const whole = await patiently(speak, { signal, onWait });
      const points = splitPoints(whole, VOICE_RATE, group.map((i) => scenes[i].narration.length));
      group.forEach((i, k) => { out[i] = tighten(whole.slice(points[k], points[k + 1])); });
      done += group.length;
      onProgress(done / scenes.length);
    }
    return out;
  }
  const available = voicesFor(await deviceVoices(), v.language);
  if (!available.length) {
    throw new Error('Cihazda bu dil için yüklü ses yok. Sistem ayarlarından (Saat ve dil > Konuşma / Metin okuma) ses ekle ya da Gemini sesini seç.');
  }
  const voice = available.find((x) => x.id === v.voice) || available[0];
  for (let i = 0; i < scenes.length; i += 1) {
    signal?.throwIfAborted();
    const { base64 } = await call('tts.synthesize', { text: scenes[i].narration, voice: voice.id, rate: v.rate, pitch: v.pitch });
    out.push(tighten(await decode(base64ToBytes(base64))));
    onProgress((i + 1) / scenes.length);
  }
  return out;
}

// Hazırlanan sesin hâlâ geçerli olup olmadığını anlamak için imza.
export const narrationKey = (script, v, recordings = []) => JSON.stringify([
  script.scenes.map((s) => s.narration), v.voiceEngine, v.voice, v.geminiVoice, v.rate, v.pitch, v.language, v.dialect,
  v.voiceEngine === 'record' ? script.scenes.map((_, i) => recordings[i]?.size || 0) : 0,
]);
