// Sesle arama: telefonda sistemin konuşma tanıması, bilgisayarda kısa kayıt + Gemini ile yazıya çevirme.
import { call } from '../native.js';
import { postJson, bytesToBase64 } from '../net.js';
import { state } from '../store.js';
import { modelFor, rateLimitFrom } from './providers.js';
import { languageInfo } from './script.js';
import { decode, VOICE_RATE } from '../media/voice.js';
import { resample, speechSpans, wavBytes } from '../media/pcm.js';

export const onAndroid = () => Boolean(window.AndroidBridge);

export async function canTranscribe() {
  const keys = await call('secret.list');
  return Boolean(keys.speech || keys.gemini);
}

// Google Cloud Speech-to-Text (anahtarı varsa).
async function cloudSpeech(wav16, language) {
  const res = await postJson('https://speech.googleapis.com/v1/speech:recognize', {
    config: { encoding: 'LINEAR16', sampleRateHertz: 16000, languageCode: language, enableAutomaticPunctuation: false },
    audio: { content: bytesToBase64(wav16) },
  }, { auth: 'speech', timeoutMs: 60000 });
  return cleanTranscript((res.results || []).map((r) => r.alternatives?.[0]?.transcript || '').join(' '));
}

export function cleanTranscript(text) {
  return String(text ?? '').replace(/\s+/g, ' ').replace(/^["'“”\s]+|["'“”\s]+$/g, '').replace(/[.!?…]+$/, '').slice(0, 200);
}

export async function transcribe(blob, language = 'tr-TR') {
  const samples = await decode(new Uint8Array(await blob.arrayBuffer()));
  if (!speechSpans(samples, VOICE_RATE).length) return '';
  const wav = wavBytes(resample(samples.subarray(0, VOICE_RATE * 30), VOICE_RATE, 16000), 16000);
  const keys = await call('secret.list');
  if (keys.speech) {
    try {
      return await cloudSpeech(wav, language);
    } catch (err) {
      // Faturalandırma kapalı ya da kota dolu olabilir; Gemini anahtarı varsa onunla sürdür.
      if (!keys.gemini) throw err;
    }
  }
  const model = modelFor({ ...state.settings.ai, provider: 'gemini' });
  try {
    const res = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      contents: [{
        role: 'user',
        parts: [
          { text: `Transcribe the speech in this recording (expected language: ${languageInfo(language)[2]}). It is a short search query. Reply with the transcript only, nothing else. If there is no speech, reply with an empty string.` },
          { inlineData: { mimeType: 'audio/wav', data: bytesToBase64(wav) } },
        ],
      }],
      generationConfig: { temperature: 0, maxOutputTokens: 500 },
    }, { auth: 'gemini', timeoutMs: 60000 });
    return cleanTranscript((res.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(''));
  } catch (err) {
    throw rateLimitFrom(err) || err;
  }
}
