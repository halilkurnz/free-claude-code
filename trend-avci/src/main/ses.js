// Yapay zekâ ile seslendirme. Her motor metni 24 kHz, 16 bit, tek kanal PCM sese çevirir; program WAV yapar.
// Bilgiler Aralık 2026'da servislerin kendi belgelerinden alındı. OpenAI eklenmedi: ses modelleri 6 Ocak 2027'de kapanıyor.
import { ANAHTARLAR } from './anahtarlar.js';
import { AgHatasi } from './ag-kapisi.js';

export const HIZ = 24_000;
export const EN_COK_METIN = 20_000;
const SES_SECENEK = { sureMs: 180_000, enCok: 64 * 1024 * 1024 };
const SANIYEDE_KARAKTER = 14; // tahmini süre ve ücret için

const GEMINI_SESLER = ['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus',
  'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar',
  'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat'];

const yeniYil = () => Date.now() >= Date.UTC(2027, 0, 1);
// Gemini: saniyede 25 ses jetonu. Ücretler 1 Ocak 2027'de ikiye katlanıyor.
const geminiUcret = (milyonJeton) => (n) => ((n / SANIYEDE_KARAKTER) * 25 * milyonJeton * (yeniYil() ? 2 : 1)) / 1e6;
const karakterUcret = (milyonKarakter) => (n) => (n * milyonKarakter) / 1e6;

export const MOTORLAR = [
  {
    kimlik: 'gemini', ad: 'Gemini', anahtar: 'gemini', parca: 3000, uslup: true,
    not: 'Ücretsiz katmanı vardır; günlük istek sınırı düşüktür.',
    modeller: [
      { kimlik: 'gemini-3.8-flash-tts', ad: 'Gemini 3.8 Flash TTS', ucret: geminiUcret(9) },
      { kimlik: 'gemini-3.8-flash-lite-tts', ad: 'Gemini 3.8 Flash-Lite TTS (hızlı)', ucret: geminiUcret(6) },
    ],
    sesler: async () => GEMINI_SESLER.map((s) => ({ kimlik: s, ad: s })),
    async uret(kapi, { model, ses, dil, uslup, parca }) {
      const y = await kapi.json(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        ...SES_SECENEK, anahtar: 'gemini',
        gonder: {
          contents: [{ role: 'user', parts: [{ text: parca, ...(uslup ? { speechMetadata: { style: uslup } } : {}) }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            responseFormat: { audio: { mimeType: 'AUDIO_L16', sampleRate: HIZ } },
            speechConfig: { languageCode: BOLGE[dil], voiceConfig: { prebuiltVoiceConfig: { voiceName: ses } } },
          },
        },
      });
      const veri = (y.candidates?.[0]?.content?.parts ?? []).filter((p) => p.inlineData?.data);
      if (!veri.length) throw new AgHatasi('Model ses üretmedi; metin reddedilmiş olabilir.', 'bos');
      return Buffer.concat(veri.map((p) => pcmAl(Buffer.from(p.inlineData.data, 'base64'))));
    },
  },
  {
    kimlik: 'elevenlabs', ad: 'ElevenLabs', anahtar: 'elevenlabs', parca: 4500, hiz: [0.7, 1.2],
    not: 'Ücretsiz plan ayda 10.000 kredidir; ticari kullanıma izin vermez ve ElevenLabs adının yazılmasını ister.',
    modeller: [
      { kimlik: 'eleven_multilingual_v2', ad: 'Multilingual v2', ucret: karakterUcret(80) },
      { kimlik: 'eleven_v4', ad: 'Eleven v4 (en yeni)', ucret: karakterUcret(80) },
      { kimlik: 'eleven_v4_turbo', ad: 'Eleven v4 Turbo', ucret: karakterUcret(40) },
      { kimlik: 'eleven_flash_v2_5', ad: 'Flash v2.5 (hızlı)', ucret: karakterUcret(40) },
    ],
    async sesler(kapi) {
      const y = await kapi.json('https://api.elevenlabs.io/v2/voices?page_size=100', { anahtar: 'elevenlabs' });
      return (y.voices ?? []).map((v) => ({ kimlik: v.voice_id, ad: v.name ?? v.voice_id }));
    },
    async uret(kapi, { model, ses, hiz, parca, onceki, sonraki }) {
      const govde = await kapi.ham(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(ses)}?output_format=pcm_${HIZ}`, {
        ...SES_SECENEK, anahtar: 'elevenlabs', tur: '*/*',
        gonder: {
          text: parca, model_id: model, voice_settings: { speed: hiz },
          ...(model === 'eleven_multilingual_v2' ? { previous_text: onceki || undefined, next_text: sonraki || undefined } : {}),
        },
      });
      return pcmAl(govde);
    },
  },
  {
    kimlik: 'googletts', ad: 'Google Cloud', anahtar: 'googletts', parca: 1200, hiz: [0.5, 1.5],
    not: 'Google Cloud projesinde faturalandırma açık olmalıdır. Aylık ücretsiz hak: Chirp 1 milyon, WaveNet ve Standard 4 milyon karakter.',
    modeller: [
      { kimlik: 'Chirp3-HD', ad: 'Chirp 3 HD (en doğal)', hizYok: true, ucret: karakterUcret(30) },
      { kimlik: 'Wavenet', ad: 'WaveNet', ucret: karakterUcret(4) },
      { kimlik: 'Standard', ad: 'Standard', ucret: karakterUcret(4) },
    ],
    async sesler(kapi, { dil }) {
      const y = await kapi.json(`https://texttospeech.googleapis.com/v1/voices?languageCode=${BOLGE[dil]}`, { anahtar: 'googletts' });
      const cins = { MALE: 'erkek', FEMALE: 'kadın' };
      return (y.voices ?? []).flatMap((v) => {
        const m = /^[a-z]+-[A-Z]+-(Chirp3-HD|Wavenet|Standard)-(\w+)$/.exec(v.name);
        return m ? [{ kimlik: v.name, ad: `${m[2]}${cins[v.ssmlGender] ? ` (${cins[v.ssmlGender]})` : ''}`, model: m[1] }] : [];
      });
    },
    async uret(kapi, { model, ses, hiz, parca }) {
      const y = await kapi.json('https://texttospeech.googleapis.com/v1/text:synthesize', {
        ...SES_SECENEK, anahtar: 'googletts',
        gonder: {
          input: { text: parca }, voice: { languageCode: ses.split('-').slice(0, 2).join('-'), name: ses },
          audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: HIZ, ...(model === 'Chirp3-HD' ? {} : { speakingRate: hiz }) },
        },
      });
      return pcmAl(Buffer.from(y.audioContent ?? '', 'base64'));
    },
  },
];

export const SES_DILLERI = ['tr', 'en', 'de', 'fr', 'es', 'it', 'nl', 'ru', 'ar', 'pt', 'ja', 'hi'];
const BOLGE = { tr: 'tr-TR', en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', nl: 'nl-NL', ru: 'ru-RU', ar: 'ar-XA', pt: 'pt-BR', ja: 'ja-JP', hi: 'hi-IN' };

/** Arayüze giden tanım: işlev içermez. */
export const motorTanimlari = () => MOTORLAR.map(({ kimlik, ad, anahtar, not, uslup, hiz, modeller }) => ({
  kimlik, ad, anahtar, anahtarAdi: ANAHTARLAR[anahtar].ad, not, uslup: Boolean(uslup), hiz: hiz ?? null,
  modeller: modeller.map((m) => ({ kimlik: m.kimlik, ad: m.ad, hizYok: Boolean(m.hizYok), dolarBin: m.ucret(1000) })),
}));

/** WAV gelirse başlığını okur, çıplak PCM gelirse olduğu gibi alır. Sonuç: 24 kHz tek kanal PCM. */
export function pcmAl(b) {
  if (b.length < 2) throw new AgHatasi('Servis boş ses gönderdi.', 'bos');
  if (b.toString('latin1', 0, 4) !== 'RIFF') {
    if (/^(ID3|\{|<|OggS|fLaC)/.test(b.toString('latin1', 0, 4))) throw new AgHatasi('Servis beklenmeyen bir ses biçimi gönderdi.', 'bicim');
    return b.subarray(0, b.length & ~1);
  }
  let bicim = null;
  for (let i = 12; i + 8 <= b.length;) {
    const ad = b.toString('latin1', i, i + 4);
    const boy = b.readUInt32LE(i + 4);
    if (ad === 'fmt ' && i + 24 <= b.length) bicim = [b.readUInt16LE(i + 10), b.readUInt32LE(i + 12), b.readUInt16LE(i + 22)];
    if (ad === 'data') {
      if (bicim?.join() !== `1,${HIZ},16`) break;
      const son = Math.min(b.length, i + 8 + boy);
      return b.subarray(i + 8, son - ((son - i) % 2));
    }
    i += 8 + boy + (boy % 2);
  }
  throw new AgHatasi('Servis beklenmeyen bir ses biçimi gönderdi.', 'bicim');
}

export function wavYap(pcm) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + pcm.length, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(HIZ, 24);
  b.writeUInt32LE(HIZ * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([b, pcm]);
}

/** Uzun metni paragraf, cümle, en son sözcük sınırından böler; hiçbir sözcük kaybolmaz. */
export function metniBol(metin, enCok) {
  const parcalar = [];
  let kalan = metin.replace(/\r\n?/g, '\n').trim();
  while (kalan.length > enCok) {
    const pencere = kalan.slice(0, enCok);
    let kes = pencere.lastIndexOf('\n');
    if (kes < enCok / 3) kes = Math.max(...['. ', '! ', '? ', '… ', '.\n'].map((x) => pencere.lastIndexOf(x))) + 1;
    if (kes < enCok / 3) kes = pencere.lastIndexOf(' ');
    if (kes <= 0) kes = /[\ud800-\udbff]$/.test(pencere) ? enCok - 1 : enCok;
    parcalar.push(kalan.slice(0, kes).trim());
    kalan = kalan.slice(kes).trim();
  }
  if (kalan) parcalar.push(kalan);
  return parcalar.filter(Boolean);
}

export async function seslendir(kapi, istek) {
  const motor = MOTORLAR.find((m) => m.kimlik === istek.motor);
  const parcalar = metniBol(istek.metin, motor.parca);
  const bosluk = Buffer.alloc(Math.round(HIZ * 0.25) * 2);
  const sesler = [];
  for (const [i, parca] of parcalar.entries()) {
    try {
      const pcm = await motor.uret(kapi, { ...istek, parca, onceki: parcalar[i - 1]?.slice(-300), sonraki: parcalar[i + 1]?.slice(0, 300) });
      if (i) sesler.push(bosluk);
      sesler.push(pcm);
    } catch (e) {
      if (parcalar.length > 1 && e.kod) e.message = `${i + 1}/${parcalar.length}. bölümde durdu: ${e.message}`;
      throw e;
    }
  }
  const pcm = Buffer.concat(sesler);
  return { wav: wavYap(pcm), sure: pcm.length / 2 / HIZ };
}
