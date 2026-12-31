// Seslendirme: cihaz sesleri, yapay zekâ sesleri (Gemini, ElevenLabs, Google Cloud), kendi sesinin kopyası, kendi kaydın veya sessiz (yalnız altyazı).
import { call, ANDROID } from '../native.js';
import { base64ToBytes } from '../net.js';
import { countWords, languageInfo } from '../ai/script.js';
import { speechSpans, resample } from './pcm.js';
import { clonedSpeech, myVoiceStamp } from '../ai/voiceclone.js';
import { CLOUD, cloudSpeech, geminiSpeech, modelOf } from './cloud-voice.js';
import { agentVoice, findAgent } from '../ai/agents.js';

export const VOICE_RATE = 24000;

let voiceCache = null;
export async function deviceVoices() {
  if (!voiceCache?.length) voiceCache = (await call('tts.voices')).voices;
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

// Sahne sınırları: gerçek duraklamalar arasından, uzunluğu ve yeri en uygun olanlar birlikte seçilir.
// Yeterli duraklama yoksa null döner.
export function pauseSplit(samples, rate, weights) {
  const spans = speechSpans(samples, rate);
  const need = weights.length - 1;
  if (need < 1) return [0, samples.length];
  const pauses = spans.slice(1).map((s, i) => ({ at: (s.start + spans[i].end) / 2, length: s.start - spans[i].end })).filter((p) => p.length >= 0.2);
  if (pauses.length < need) return null;
  const from = spans[0].start;
  const talk = spans[spans.length - 1].end - from;
  const total = weights.reduce((a, b) => a + b, 0);
  let cum = 0;
  const wanted = weights.slice(0, -1).map((w) => { cum += w; return from + (cum / total) * talk; });
  const cost = (p, k) => Math.abs(p.at - wanted[k]) / (0.25 * (talk / weights.length)) - Math.min(1.2, p.length) * 2.5;
  let row = pauses.map((p) => ({ c: cost(p, 0), path: [p.at] }));
  for (let k = 1; k < need; k += 1) {
    let best = null;
    row = pauses.map((p, i) => {
      if (i > 0 && row[i - 1] && (!best || row[i - 1].c < best.c)) best = row[i - 1];
      return best ? { c: best.c + cost(p, k), path: [...best.path, p.at] } : null;
    });
  }
  const best = row.filter(Boolean).sort((a, b) => a.c - b.c)[0];
  return best ? [0, ...best.path.map((t) => Math.round(t * rate)), samples.length] : null;
}

// Bölünen parçaların süresi metin uzunluğuyla uyuşuyor mu? Uyuşmuyorsa sahneler tek tek istenir.
export function splitLooksRight(points, weights) {
  const all = points[points.length - 1] - points[0];
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.every((w, i) => {
    const ratio = ((points[i + 1] - points[i]) / all) / (w / total);
    return ratio > 0.5 && ratio < 1.9;
  });
}

// Aynı metin aynı sesle yeniden istenmez: bir sahne değişince yalnız o sahne üretilir, hak ve zaman boşa gitmez.
const made = new Map();
let madeSize = 0;
export function forgetMade() { made.clear(); madeSize = 0; }
async function once(key, task) {
  if (made.has(key)) return made.get(key);
  const samples = await task();
  made.set(key, samples);
  madeSize += samples.length;
  for (const [old, s] of made) {
    if (madeSize < 40e6) break;
    made.delete(old);
    madeSize -= s.length;
  }
  return samples;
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

// Saniyede okunan harf sayısı olağan aralıkta mı?
export function soundsComplete(samples, text) {
  const talk = speechSpans(samples, VOICE_RATE).reduce((n, x) => n + x.end - x.start, 0);
  if (text.length < 40) return talk > 0.2;
  const pace = text.length / Math.max(0.1, talk);
  return pace > 5 && pace < 32;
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
    const clone = v.voiceEngine === 'clone';
    const pace = v.rate > 1.1 ? ' at a brisk pace' : v.rate < 0.9 ? ' slowly' : '';
    // Uzun metinde ses kayar; kısa gruplar daha tutarlıdır. "scene" seçilirse her sahne ayrı istenir.
    const groups = v.voiceCare === 'scene' ? scenes.map((_, i) => [i]) : groupScenes(scenes, clone ? 700 : 1200);
    let done = 0;
    for (const group of groups) {
      signal?.throwIfAborted();
      const speak = (text) => once(JSON.stringify([v.voiceEngine, clone ? myVoiceStamp() : [modelOf(v)[0], v.geminiVoice, english, v.dialect], pace, text]), () => patiently(async () => {
        const make = clone
          // Kopya sesin tonunu örnek kayıt belirler; ek üslup yazmak sesi örnekten uzaklaştırır.
          ? () => clonedSpeech(text, { style: pace ? `speak${pace}` : '' })
          : async () => audioFrom(await geminiSpeech(v, text, `Engaging ${english} storyteller${v.dialect ? ` using ${v.dialect}` : ''}${pace}. Pause for a moment between paragraphs.`));
        const samples = await make();
        // Yarım kalmış ya da takılmış sesi bir kez yenile.
        return soundsComplete(samples, text) ? samples : make();
      }, { signal, onWait }));
      const weights = group.map((i) => scenes[i].narration.length);
      let parts = null;
      const whole = await speak(group.map((i) => scenes[i].narration).join('\n\n'));
      const points = group.length === 1 ? [0, whole.length] : pauseSplit(whole, VOICE_RATE, weights);
      if (points && splitLooksRight(points, weights)) parts = group.map((_, k) => whole.slice(points[k], points[k + 1]));
      if (!parts) {
        parts = [];
        try {
          for (const i of group) parts.push(await speak(scenes[i].narration));
        } catch (err) {
          if (err.code !== 'RATE') throw err;
          const near = splitPoints(whole, VOICE_RATE, weights); // hak bitti: en yakın sessizliklerden böl
          parts = group.map((_, k) => whole.slice(near[k], near[k + 1]));
        }
      }
      group.forEach((i, k) => { out[i] = tighten(parts[k]); });
      done += group.length;
      onProgress(done / scenes.length);
    }
    return out;
  }
  if (CLOUD[v.voiceEngine]) {
    // Sahne sahne istenir; böylece sahne sınırları kesin olur ve altyazı kaymaz.
    const c = CLOUD[v.voiceEngine];
    for (let i = 0; i < scenes.length; i += 1) {
      signal?.throwIfAborted();
      const text = scenes[i].narration;
      const samples = await once(JSON.stringify([v.voiceEngine, modelOf(v)[0], v[c.voiceKey], v.language, v.rate, text]), async () => {
        const { bytes, pcm } = await patiently(() => cloudSpeech(v, text, {
          before: scenes[i - 1]?.narration, after: scenes[i + 1]?.narration,
        }), { signal, onWait });
        return pcm ? pcmSamples(bytes, VOICE_RATE) : decode(bytes);
      });
      out.push(tighten(samples));
      onProgress((i + 1) / scenes.length);
    }
    return out;
  }
  if (v.voiceEngine.startsWith('agent:')) {
    const agent = findAgent(v.voiceEngine, 'voice');
    for (let i = 0; i < scenes.length; i += 1) {
      signal?.throwIfAborted();
      const text = scenes[i].narration;
      out.push(tighten(await once(JSON.stringify([agent, v.rate, text]), async () => decode(await patiently(() => agentVoice(undefined, v.voiceEngine, text, v.rate), { signal, onWait })))));
      onProgress((i + 1) / scenes.length);
    }
    return out;
  }
  const available = voicesFor(await deviceVoices(), v.language);
  if (!available.length) {
    throw new Error(ANDROID ? 'Telefonda bu dil için yüklü ses yok. Telefon ayarlarında “Metin okuma” bölümünden dili indir ya da Gemini sesini seç.' : 'Cihazda bu dil için yüklü ses yok. Sistem ayarlarından (Saat ve dil > Konuşma / Metin okuma) ses ekle ya da Gemini sesini seç.');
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
  CLOUD[v.voiceEngine] ? [modelOf(v)[0], v[CLOUD[v.voiceEngine].voiceKey]] : 0,
  v.voiceEngine === 'clone' ? myVoiceStamp() : 0, v.voiceCare, v.captionTiming,
  v.voiceEngine === 'record' ? script.scenes.map((_, i) => recordings[i]?.size || 0) : 0,
]);
