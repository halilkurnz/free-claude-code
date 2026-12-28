// Kullanıcının kendi sesiyle seslendirme.
// 1) Gemini "ses kopyalama": kısa bir örnek + onay cümlesi Google'a gönderilir, 7 gün geçerli bir ses anahtarı döner.
// 2) Anahtar alınamazsa: kullanıcının sesine en yakın cihaz sesi, perde ve hız ayarı.
import { call } from '../native.js';
import { postJson, base64ToBytes, bytesToBase64, HttpError } from '../net.js';
import { state, save } from '../store.js';
import { rateLimitFrom } from './providers.js';
import { audioFrom, decode, voicesFor, deviceVoices, VOICE_RATE } from '../media/voice.js';
import { analyzePitch, speechSpans, wavBytes } from '../media/pcm.js';

export const CONSENT_TEXT = 'Bu sesin sahibi benim ve Google\'ın bu sesi kullanarak sentetik bir ses modeli oluşturmasına izin veriyorum.';

export const READING_TEXT = 'Bir, iki, üç, dört, beş, altı, yedi, sekiz, dokuz, on. '
  + 'Merhaba! Bugün size çok ilginç bir şey anlatacağım. Hiç düşündünüz mü, gökyüzü neden mavi görünür? '
  + 'Cevabı duyunca şaşıracaksınız. Hadi gelin, birlikte bakalım. Beğendiyseniz takip etmeyi unutmayın.';

export const MIN_SAMPLE = 8;
export const MAX_SAMPLE = 30;

const MODEL = 'gemini-3.8-flash-tts';
const API = 'https://generativelanguage.googleapis.com/v1beta';
const KEY_LIFE = 6 * 86400000; // anahtar 7 gün geçerli; bir gün önce yenile

export const myVoice = () => state.voice || {};
export const hasRecordings = () => Boolean(myVoice().sample && myVoice().consent);

// Kaydı 24 kHz mono WAV'a çevirip saklanacak hale getirir.
export async function prepareRecording(blob, { max = MAX_SAMPLE } = {}) {
  let samples = await decode(new Uint8Array(await blob.arrayBuffer()));
  const spans = speechSpans(samples, VOICE_RATE);
  if (!spans.length) throw new Error('Kayıtta ses duyulmuyor. Mikrofonu kontrol edip yeniden dene.');
  const from = Math.max(0, spans[0].start - 0.2);
  const to = Math.min(samples.length / VOICE_RATE, spans[spans.length - 1].end + 0.3, from + max);
  samples = samples.slice(Math.round(from * VOICE_RATE), Math.round(to * VOICE_RATE));
  const speaking = spans.reduce((s, x) => s + x.end - x.start, 0);
  return { base64: bytesToBase64(wavBytes(samples, VOICE_RATE)), seconds: samples.length / VOICE_RATE, speaking, samples };
}

// Örnekten sesin ortalama perdesi ve konuşma hızı.
export function analyze(samples, text) {
  const pitch = analyzePitch(samples, VOICE_RATE);
  const speaking = speechSpans(samples, VOICE_RATE).reduce((s, x) => s + x.end - x.start, 0);
  const vowels = (text.toLocaleLowerCase('tr').match(/[aeıioöuü]/g) || []).length;
  return {
    pitch: pitch.median,
    low: pitch.low,
    high: pitch.high,
    pace: speaking > 0 ? vowels / speaking : 0, // saniyede hece
    gender: pitch.median && pitch.median < 165 ? 'erkek' : 'kadın',
  };
}

export async function saveRecording(kind, blob) {
  const rec = await prepareRecording(blob, { max: kind === 'consent' ? 15 : MAX_SAMPLE });
  if (kind === 'sample' && rec.speaking < MIN_SAMPLE) {
    throw new Error(`Örnek kayıt çok kısa (${Math.round(rec.speaking)} saniye konuşma). Metnin tamamını rahat bir hızda oku.`);
  }
  const next = { ...myVoice(), [kind]: rec.base64, key: '', keyAt: 0 };
  if (kind === 'sample') next.analysis = analyze(rec.samples, READING_TEXT);
  state.voice = next;
  await save('voice');
  return next;
}

export async function forgetVoice() {
  state.voice = { sample: '', consent: '', key: '', keyAt: 0, analysis: null, accepted: false };
  await save('voice');
}

export function findKey(node, depth = 0) {
  if (typeof node === 'string') return /^voice(key)?_[A-Za-z0-9_\-+/=.]+$/.test(node) ? node : '';
  if (!node || typeof node !== 'object' || depth > 6) return '';
  for (const value of Object.values(node)) {
    const found = findKey(value, depth + 1);
    if (found) return found;
  }
  return '';
}

export async function createKey() {
  const v = myVoice();
  if (!hasRecordings()) throw new Error('Önce ses örneğini ve onay cümlesini kaydet (Stüdyo → Kendi sesim).');
  const keys = await call('secret.list');
  if (!keys.gemini) throw new Error('Kendi sesinle seslendirme için Ayarlar bölümüne Google Gemini anahtarı ekle.');
  let res;
  try {
    res = await postJson(`${API}/voices`, {
      store: false,
      voice: {
        model: MODEL,
        type: 'replicated',
        display_name: 'Benim sesim',
        replicated: {
          source_audio: { mime_type: 'audio/wav', data: v.sample },
          consent_audio: { mime_type: 'audio/wav', data: v.consent },
        },
      },
    }, { auth: 'gemini', timeoutMs: 180000 });
  } catch (err) {
    const rate = rateLimitFrom(err);
    if (rate) throw rate;
    if (err instanceof HttpError && err.status === 400) {
      throw new Error(`Google ses kaydını kabul etmedi. Onay cümlesini aynen ve temiz bir ortamda yeniden kaydet. (${err.message})`);
    }
    throw err;
  }
  const key = findKey(res);
  if (!key) throw new Error('Google ses anahtarı döndürmedi. Bu özellik hesabında veya bölgende açık olmayabilir.');
  state.voice = { ...myVoice(), key, keyAt: Date.now() };
  await save('voice');
  return key;
}

export async function clonedSpeech(text, { style = '' } = {}) {
  const v = myVoice();
  let key = v.key && Date.now() - v.keyAt < KEY_LIFE ? v.key : await createKey();
  const speak = (voice) => postJson(`${API}/models/${MODEL}:generateContent`, {
    contents: [{ role: 'user', parts: [{ text: style ? `Read in a ${style} style:\n\n${text}` : text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice } } },
  }, { auth: 'gemini', timeoutMs: 180000 });
  try {
    return await audioFrom(await speak(key));
  } catch (err) {
    // Anahtar süresinden önce düşmüş olabilir: bir kez yenile.
    if (err instanceof HttpError && [400, 403, 404].includes(err.status)) {
      key = await createKey();
      return audioFrom(await speak(key));
    }
    throw rateLimitFrom(err) || err;
  }
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// İnternetsiz yedek: cihaz seslerini deneyip perdesi en yakın olanı seçer, farkı perde/hız ayarıyla kapatır.
export async function closestDeviceVoice(language, onProgress = () => {}) {
  const mine = myVoice().analysis;
  if (!mine?.pitch) throw new Error('Önce ses örneğini kaydet; analiz oradan yapılır.');
  const voices = voicesFor(await deviceVoices(), language).slice(0, 6);
  if (!voices.length) throw new Error('Cihazda bu dil için yüklü ses yok.');
  const text = 'Bir, iki, üç, dört, beş. Bugün size çok ilginç bir şey anlatacağım.';
  let best = null;
  for (let i = 0; i < voices.length; i += 1) {
    const { base64 } = await call('tts.synthesize', { text, voice: voices[i].id, rate: 1, pitch: 1 });
    const theirs = analyze(await decode(base64ToBytes(base64)), text);
    const distance = theirs.pitch ? Math.abs(Math.log2(theirs.pitch / mine.pitch)) : 9;
    if (!best || distance < best.distance) best = { voice: voices[i], theirs, distance };
    onProgress((i + 1) / voices.length);
  }
  return {
    voice: best.voice.id,
    name: best.voice.name,
    pitch: best.theirs.pitch ? Number(clamp(mine.pitch / best.theirs.pitch, 0.7, 1.4).toFixed(2)) : 1,
    rate: best.theirs.pace && mine.pace ? Number(clamp(mine.pace / best.theirs.pace, 0.75, 1.3).toFixed(2)) : 1,
  };
}
