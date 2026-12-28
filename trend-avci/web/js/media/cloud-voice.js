// İnternetten yapay zekâ sesleri: Gemini, ElevenLabs, Google Cloud, Azure, Cartesia.
// Model adları, sınırlar ve ücretler Aralık 2026'da servislerin kendi belgelerinden alındı.
// OpenAI sesi eklenmedi: ses modelleri 6 Ocak 2027'de kapanıyor.
import { getJson, postJson, request, base64ToBytes, HttpError } from '../net.js';
import { rateLimitFrom } from '../ai/providers.js';

const GEMINI_NAMES = [
  ['Kore', 'Kore (kadın, net)'], ['Aoede', 'Aoede (kadın, sıcak)'], ['Leda', 'Leda (kadın, genç)'], ['Zephyr', 'Zephyr (kadın, parlak)'],
  ['Puck', 'Puck (erkek, neşeli)'], ['Charon', 'Charon (erkek, bilgi verici)'], ['Fenrir', 'Fenrir (erkek, heyecanlı)'], ['Orus', 'Orus (erkek, tok)'],
  ...['Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia',
    'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat'].map((n) => [n, n]),
];

const CHARS_PER_SECOND = 14;
// Gemini saniyede 25 ses jetonu sayar; ücretler 1 Ocak 2027'de ikiye katlanıyor.
const geminiPrice = (perMillion) => (chars, now) => ((chars / CHARS_PER_SECOND) * 25 * perMillion * (now >= Date.UTC(2027, 0, 1) ? 2 : 1)) / 1e6;
const charPrice = (perMillion) => (chars) => (chars * perMillion) / 1e6;

// [model, ad, ücret hesabı]
export const CLOUD = {
  gemini: {
    label: 'Gemini yapay zekâ sesi', short: 'Gemini', key: 'gemini', modelKey: 'geminiModel', voiceKey: 'geminiVoice',
    models: [['gemini-3.8-flash-tts', 'Gemini 3.8 Flash (kaliteli)', geminiPrice(9)], ['gemini-3.8-flash-lite-tts', 'Gemini 3.8 Flash-Lite (hızlı)', geminiPrice(6)]],
    note: 'Ücretsiz katmanı vardır, günlük istek sınırı düşüktür.',
  },
  elevenlabs: {
    label: 'ElevenLabs sesi', short: 'ElevenLabs', key: 'elevenlabs', modelKey: 'elevenModel', voiceKey: 'elevenVoice',
    models: [['eleven_multilingual_v2', 'Multilingual v2', charPrice(80)], ['eleven_v4', 'Eleven v4 (en yeni)', charPrice(80)],
      ['eleven_v4_turbo', 'Eleven v4 Turbo', charPrice(40)], ['eleven_flash_v2_5', 'Flash v2.5 (hızlı)', charPrice(40)]],
    note: 'Ücretsiz plan ayda 10.000 kredi verir; ticari kullanıma izin vermez ve ElevenLabs adının yazılmasını ister.',
  },
  googletts: {
    label: 'Google Cloud sesi', short: 'Google Cloud', key: 'googletts', modelKey: 'googleModel', voiceKey: 'googleVoice',
    models: [['Chirp3-HD', 'Chirp 3 HD (en doğal)', charPrice(30)], ['Wavenet', 'WaveNet', charPrice(4)], ['Standard', 'Standard', charPrice(4)]],
    note: 'Aylık ücretsiz hak: Chirp 1 milyon, WaveNet ve Standard 4 milyon karakter. Google Cloud faturalandırmasının açık olmasını ister.',
  },
  azure: {
    label: 'Microsoft Azure sesi', short: 'Azure', key: 'azure', modelKey: 'azureModel', voiceKey: 'azureVoice',
    models: [['Neural', 'Neural (doğal)', null], ['Multilingual', 'Neural çok dilli', null]],
    note: 'Ücretsiz planı ayda 500.000 karakter verir. Ticari kullanım hakkı için Microsoft’un şartlarını kontrol et. Kaynağını açtığın bölgeyi de seçmelisin.',
  },
  cartesia: {
    label: 'Cartesia sesi', short: 'Cartesia', key: 'cartesia', modelKey: 'cartesiaModel', voiceKey: 'cartesiaVoice',
    models: [['sonic-3.6', 'Sonic 3.6 (en yeni)', null], ['sonic-3.5', 'Sonic 3.5', null]],
    note: 'Ücretsiz planı ayda 20.000 karakter (yaklaşık 27 dakika) verir; ticari kullanım ücretli plan ister.',
  },
};

export const modelOf = (v, engine = v.voiceEngine) => {
  const c = CLOUD[engine];
  return c.models.find((m) => m[0] === v[c.modelKey]) || c.models[0];
};

// Ücretsiz hak hesaba katılmadan yaklaşık ABD doları.
export const estimate = (v, chars, now = Date.now()) => (CLOUD[v.voiceEngine] && modelOf(v)[2] ? modelOf(v)[2](chars, now) : 0);

export const speed = (v, engine = v.voiceEngine) => {
  if (engine === 'cartesia') return Math.min(1.5, Math.max(0.6, v.rate));
  if (engine === 'elevenlabs') return Math.min(1.2, Math.max(0.7, v.rate));
  return Math.min(1.4, Math.max(0.7, v.rate));
};

// Chirp sesleri hız ayarını kabul etmez.
export const hasSpeed = (v) => !(v.voiceEngine === 'googletts' && modelOf(v)[0] === 'Chirp3-HD');

const listCache = new Map();
export const forgetVoices = () => listCache.clear();

export async function cloudVoices(engine, v) {
  if (engine === 'gemini') return GEMINI_NAMES;
  const id = `${engine}|${engine === 'elevenlabs' ? '' : v.language}|${engine === 'azure' ? v.azureRegion : ''}`;
  if (!listCache.has(id)) listCache.set(id, await { elevenlabs: elevenVoices, googletts: googleVoices, azure: azureVoices, cartesia: cartesiaVoices }[engine](v.language, v));
  const list = listCache.get(id);
  if (engine === 'azure') return list.filter(([name]) => /Multilingual/.test(name) === (modelOf(v, engine)[0] === 'Multilingual'));
  return engine === 'googletts' ? list.filter(([name]) => name.includes(`-${modelOf(v, engine)[0]}-`)) : list;
}

async function elevenVoices() {
  const res = await guard(() => getJson('https://api.elevenlabs.io/v2/voices?page_size=100', { auth: 'elevenlabs' }));
  return (res.voices || []).filter((x) => /^[\w-]{1,80}$/.test(x.voice_id)).map((x) => [x.voice_id, String(x.name || x.voice_id).slice(0, 60)]);
}

export const AZURE_REGIONS = ['westeurope', 'northeurope', 'francecentral', 'germanywestcentral', 'swedencentral', 'switzerlandnorth', 'uksouth', 'italynorth', 'eastus', 'eastus2', 'westus2', 'westus3', 'centralus', 'southcentralus', 'canadacentral', 'brazilsouth', 'uaenorth', 'centralindia', 'southeastasia', 'japaneast', 'koreacentral', 'australiaeast'];
const azureBase = (v) => `https://${AZURE_REGIONS.includes(v.azureRegion) ? v.azureRegion : 'westeurope'}.tts.speech.microsoft.com/cognitiveservices`;

async function azureVoices(language, v) {
  const list = await guard(() => getJson(`${azureBase(v)}/voices/list`, { auth: 'azure' }));
  const gender = { Male: 'erkek', Female: 'kadın' };
  return (Array.isArray(list) ? list : [])
    .filter((x) => /^[\w-]{5,80}$/.test(x.ShortName) && (x.Locale === language || (x.SecondaryLocaleList || []).includes(language)))
    .map((x) => [x.ShortName, `${x.LocalName || x.DisplayName || x.ShortName}${gender[x.Gender] ? ` (${gender[x.Gender]})` : ''}`]);
}

async function cartesiaVoices(language) {
  const want = language.slice(0, 2);
  const out = [];
  let after = '';
  for (let page = 0; page < 6; page += 1) {
    const res = await guard(() => getJson(`https://api.cartesia.ai/voices?limit=100${after ? `&starting_after=${encodeURIComponent(after)}` : ''}`, { auth: 'cartesia' }));
    const list = res.data || [];
    out.push(...list);
    if (!res.has_more || !list.length) break;
    after = list[list.length - 1].id;
  }
  const native = (x) => String(x.language || '').slice(0, 2) === want;
  const speaks = (x) => native(x) || (x.locales || []).some((l) => String(l.locale || l).slice(0, 2) === want);
  return out.filter((x) => /^[\w-]{8,80}$/.test(x.id) && speaks(x)).sort((a, b) => native(b) - native(a)).map((x) => [x.id, String(x.name).slice(0, 60)]);
}

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function googleVoices(language) {
  const res = await guard(() => getJson(`https://texttospeech.googleapis.com/v1/voices?languageCode=${encodeURIComponent(language)}`, { auth: 'googletts' }));
  const gender = { MALE: 'erkek', FEMALE: 'kadın' };
  return (res.voices || []).flatMap((x) => {
    const m = /^[a-z]{2,3}-[A-Z]{2}-(?:Chirp3-HD|Wavenet|Standard)-(\w+)$/.exec(x.name);
    return m ? [[x.name, `${m[1]}${gender[x.ssmlGender] ? ` (${gender[x.ssmlGender]})` : ''}`]] : [];
  });
}

// Servis hatalarını anlaşılır Türkçeye çevirir.
async function guard(task) {
  try {
    return await task();
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    const body = String(err.body || '');
    if (/quota_exceeded/.test(body)) throw new Error('ElevenLabs kredin doldu; ay başında yenilenir.');
    if (/paid_plan_required|payment_required/.test(body) || err.status === 402) throw new Error('Bu ses ya da model ücretli plan istiyor.');
    if (/BILLING_DISABLED|billing to be enabled/i.test(body)) throw new Error('Google Cloud projesinde faturalandırma açık değil.');
    if (/SERVICE_DISABLED|has not been used in project/i.test(body)) throw new Error('Google Cloud projesinde Text-to-Speech API açılmamış.');
    if (/API_KEY_INVALID|invalid_api_key/.test(body) || err.status === 401 || err.status === 403) throw new Error('Anahtar geçersiz ya da bu işleme izni yok. Ayarlar bölümünden kontrol et.');
    throw rateLimitFrom(err) || err;
  }
}

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';

// Gemini 3.8 metni aynen okur; üslup bu yüzden metnin içine değil ayrı alana yazılır.
export const geminiBody = (text, voiceConfig, style) => ({
  contents: [{ role: 'user', parts: [{ text, ...(style ? { speechMetadata: { style } } : {}) }] }],
  generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig } },
});

export const geminiSpeech = (v, text, style) => guard(() => postJson(`${GEMINI_API}/${modelOf(v, 'gemini')[0]}:generateContent`,
  geminiBody(text, { prebuiltVoiceConfig: { voiceName: v.geminiVoice } }, style), { auth: 'gemini', timeoutMs: 180000 }));

// ElevenLabs, Google Cloud, Azure ve Cartesia: bir sahnenin sesi. { bytes, pcm } döndürür; pcm true ise 24 kHz ham ses.
export async function cloudSpeech(v, text, { before = '', after = '' } = {}) {
  const [model] = modelOf(v);
  const voices = await cloudVoices(v.voiceEngine, v);
  const voice = (voices.find(([id]) => id === v[CLOUD[v.voiceEngine].voiceKey]) || voices[0])?.[0];
  if (!voice) throw new Error('Bu dil ve model için ses bulunamadı. Başka bir model seç.');
  if (v.voiceEngine === 'elevenlabs') {
    // Önceki ve sonraki cümle, sahneler arasında tonun kopmamasını sağlar (yalnız bu model destekler).
    const context = model === 'eleven_multilingual_v2' ? { ...(before && { previous_text: before }), ...(after && { next_text: after }) } : {};
    const res = await guard(() => request(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=pcm_24000`, {
      method: 'POST', as: 'base64', auth: 'elevenlabs', timeoutMs: 180000, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: model, voice_settings: { speed: speed(v) }, ...context }),
    }));
    return { bytes: base64ToBytes(res.body), pcm: true };
  }
  if (v.voiceEngine === 'azure') {
    const rate = Math.round((speed(v) - 1) * 100);
    const res = await guard(() => request(`${azureBase(v)}/v1`, {
      method: 'POST', as: 'base64', auth: 'azure', timeoutMs: 120000, headers: { 'content-type': 'application/ssml+xml' },
      body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xml(v.language)}"><voice name="${xml(voice)}"><lang xml:lang="${xml(v.language)}"><prosody rate="${rate >= 0 ? '+' : ''}${rate}%">${xml(text)}</prosody></lang></voice></speak>`,
    }));
    return { bytes: base64ToBytes(res.body), pcm: false };
  }
  if (v.voiceEngine === 'cartesia') {
    const res = await guard(() => request('https://api.cartesia.ai/tts/bytes', {
      method: 'POST', as: 'base64', auth: 'cartesia', timeoutMs: 180000, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model_id: model, transcript: text, voice, language: v.language.slice(0, 2), generation_config: { speed: speed(v) },
        output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: 24000 },
      }),
    }));
    return { bytes: base64ToBytes(res.body), pcm: true };
  }
  const res = await guard(() => postJson('https://texttospeech.googleapis.com/v1/text:synthesize', {
    input: { text },
    voice: { languageCode: voice.split('-').slice(0, 2).join('-'), name: voice },
    audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000, ...(hasSpeed(v) ? { speakingRate: speed(v) } : {}) },
  }, { auth: 'googletts', timeoutMs: 180000 }));
  if (!res.audioContent) throw new Error('Google Cloud ses döndürmedi.');
  return { bytes: base64ToBytes(res.audioContent), pcm: false };
}
