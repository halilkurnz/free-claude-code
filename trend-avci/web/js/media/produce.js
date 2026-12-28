// Senaryodan bitmiş videoya: ses ve altyazı hazırlığı, görseller, karıştırma, kodlama ve kaydetme.
import { call } from '../native.js';
import { bytesToBase64, base64ToBytes } from '../net.js';
import { narrate, narrationKey } from './voice.js';
import { gatherVisuals } from './visuals.js';
import { createMixer } from './audio.js';
import { createRenderer, dimensions, toSrt, wordsPerLine } from './render.js';
import { makeLines } from './align.js';
import { encodeVideo } from './encode.js';
import { metaText, needsEditing, languageInfo } from '../ai/script.js';
import { translateLines } from '../ai/translate.js';
import { wordMarks } from '../ai/timing.js';
import { prepareMusic } from './music.js';

export const MIN_SECONDS = 61;
export const STREAM_ABOVE = 240; // saniye: bundan uzun video doğrudan diske yazılır
const PAD = 0.3;
const CHUNK = 768 * 1024;

export async function saveBlob(name, blob, folder = '') {
  const { id } = await call('file.start', { name, folder });
  try {
    for (let off = 0; off < blob.size; off += CHUNK) {
      const bytes = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
      await call('file.append', { id, base64: bytesToBase64(bytes) });
    }
    return await call('file.finish', { id });
  } catch (err) {
    await call('file.abort', { id }).catch(() => {});
    throw err;
  }
}

export async function openStream(name, folder = '') {
  const { id } = await call('file.start', { name, folder });
  return {
    async write(bytes, position) {
      for (let off = 0; off < bytes.length; off += CHUNK) {
        await call('file.write', { id, position: position + off, base64: bytesToBase64(bytes.subarray(off, off + CHUNK)) });
      }
    },
    finish: () => call('file.finish', { id }),
    abort: () => call('file.abort', { id }).catch(() => {}),
  };
}

export const saveText = (name, text, folder = '') => saveBlob(name, new Blob(['\ufeff', text], { type: 'text/plain' }), folder);

// Her sahnenin başlangıç ve bitişi; toplam bir dakikadan kısaysa araya nefes payı eklenir.
export function buildTimeline(scenes, voice, minSeconds = MIN_SECONDS) {
  const base = voice.reduce((s, v) => s + v.seconds + PAD, 0);
  const extra = Math.min(1.4, Math.max(0, (minSeconds - base) / scenes.length));
  let t = 0;
  const out = scenes.map((s, i) => {
    const start = t;
    const voiceEnd = start + voice[i].seconds;
    t = voiceEnd + PAD + extra;
    return { ...s, start, voiceEnd, end: t };
  });
  return { scenes: out, duration: t };
}

export function baseName(title) {
  const clean = String(title).replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${date} ${clean || 'video'}`;
}

export async function decodeLogo(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(String(dataUrl || ''));
  return m ? createImageBitmap(new Blob([base64ToBytes(m[2])], { type: m[1] })) : null;
}

const isPortrait = (v) => {
  const { width, height } = dimensions(v.format, v.quality);
  return height > width;
};

// Altyazı satırlarının bölünüşünü belirleyen ayarlar.
export const shapeKey = (v) => `${isPortrait(v)}|${wordsPerLine(v)}`;

export function buildLines(script, voice, v) {
  const portrait = isPortrait(v);
  return script.scenes.map((s, i) => makeLines(s.narration, voice[i].spans, voice[i].seconds, v.language, portrait, wordsPerLine(v), voice[i].marks));
}

// Sesi üretir ve altyazı satırlarını sese oturtur. Eşleme ekranı ve video üretimi aynı sonucu kullanır.
export async function prepareNarration({ script, settings, recordings = [], signal, onProgress = () => {}, onWait = () => {} }) {
  if (needsEditing(script)) throw new Error('Senaryodaki […] bölümlerini doldurmadan seslendirme yapılamaz.');
  const v = settings.video;
  const voice = await narrate(script.scenes, v, {
    recordings, signal,
    onProgress: (p) => onProgress('Seslendirme hazırlanıyor', p),
    onWait: (s) => onProgress(`Ücretsiz sınır: ${s} saniye bekleniyor`, 0),
  });
  onWait(0);
  let timing = 'pauses';
  let timingError = '';
  if (v.captionTiming !== 'pauses' && v.voiceEngine !== 'none' && (await call('secret.list')).groq) {
    onProgress('Altyazı sözcük sözcük eşleniyor', 1);
    try {
      (await wordMarks(voice, v.language, { signal })).forEach((m, i) => { voice[i].marks = m; });
      timing = 'words';
    } catch (err) {
      if (signal?.aborted) throw err;
      timingError = err.message; // altyazı yine duraklamalara göre eşlenir
    }
  }
  signal?.throwIfAborted();
  return { key: narrationKey(script, v, recordings), shape: shapeKey(v), voice, lines: buildLines(script, voice, v), subs: {}, edited: false, timing, timingError };
}

export const isFresh = (prepared, script, settings, recordings) => Boolean(prepared) && prepared.key === narrationKey(script, settings.video, recordings);

// Ayar değiştiyse satırları yeniden böler (ses aynı kalır).
export function reshape(prepared, script, v) {
  if (prepared.shape === shapeKey(v)) return prepared;
  prepared.lines = buildLines(script, prepared.voice, v);
  prepared.shape = shapeKey(v);
  prepared.subs = {};
  prepared.edited = false;
  return prepared;
}

export const lineText = (line) => line.words.map((w) => w.text).join(' ');

export function subLanguages(v) {
  const wanted = [...(v.subExport || [])];
  if (v.captions && v.subMode !== 'main' && v.subLanguage) wanted.push(v.subLanguage);
  return [...new Set(wanted)].filter((l) => l && l !== v.language);
}

export async function translateNarration({ prepared, language, settings, signal, onProgress = () => {} }) {
  const existing = prepared.subs[language];
  const missing = prepared.lines.map((_, i) => i).filter((i) => !existing?.[i]);
  if (!missing.length) return existing;
  const flat = missing.flatMap((i) => prepared.lines[i].map(lineText));
  const translated = await translateLines({
    lines: flat, from: settings.video.language, to: language, ai: settings.ai, signal,
    onProgress: (p) => onProgress(`Altyazı çevriliyor (${languageInfo(language)[1]})`, p),
  });
  const out = existing ? [...existing] : prepared.lines.map(() => null);
  let k = 0;
  for (const i of missing) out[i] = prepared.lines[i].map(() => translated[k++]);
  prepared.subs[language] = out;
  return out;
}

// Satır zamanlarını sahnenin videodaki yerine taşır.
export function placeCues(scenes, lines, subs = null) {
  scenes.forEach((s, i) => {
    s.cues = lines[i].map((line, k) => ({
      start: s.start + line.start,
      end: s.start + line.end,
      words: line.words.map((w) => ({ text: w.text, start: s.start + w.start, end: s.start + w.end })),
      sub: subs?.[i]?.[k] || '',
    }));
  });
  return scenes;
}

export async function produce({ script, settings, prepared = null, sourceUrl = '', recordings = [], own = [], signal, onProgress = () => {} }) {
  if (needsEditing(script)) throw new Error('Senaryodaki […] bölümlerini doldurmadan video üretilemez.');
  const v = settings.video;
  const { width, height } = dimensions(v.format, v.quality);
  const fps = Number(v.fps) || 30;
  const step = (label, from, span) => (inner, p) => onProgress(inner || label, from + span * p);
  const warnings = [];

  onProgress('Seslendirme hazırlanıyor', 0.01);
  if (isFresh(prepared, script, settings, recordings)) reshape(prepared, script, v);
  else prepared = await prepareNarration({ script, settings, recordings, signal, onProgress: step('Seslendirme hazırlanıyor', 0.01, 0.16) });
  const { voice } = prepared;
  if (prepared.timingError) warnings.push(`Altyazı duraklamalara göre eşlendi (sözcük eşleme çalışmadı: ${prepared.timingError})`);

  let sound = { music: 'none' };
  try {
    sound = await prepareMusic(v);
  } catch (err) {
    warnings.push(`Müzik eklenemedi: ${err.message}`);
  }

  const languages = subLanguages(v);
  for (const language of languages) {
    try {
      await translateNarration({ prepared, language, settings, signal, onProgress: step('Altyazı çevriliyor', 0.17, 0.03) });
    } catch (err) {
      if (signal?.aborted) throw err;
      warnings.push(`${languageInfo(language)[1]} altyazı hazırlanamadı: ${err.message}`);
    }
  }
  signal?.throwIfAborted();

  const keys = await call('secret.list');
  const { visuals, errors } = await gatherVisuals(script.scenes, {
    choice: v.visuals, media: v.media, keys, width, height, topic: script.title, own, sampleAs: v.sampleAs,
    seconds: voice.map((x) => x.seconds + 1), signal,
    off: Object.entries(settings.visualSources || {}).filter(([, on]) => !on).map(([k]) => k), agents: settings.agents,
    onProgress: (p) => onProgress('Görseller toplanıyor', 0.2 + 0.16 * p),
  });
  if (errors.length) warnings.push(`Bazı görseller alınamadı: ${errors[0]}`);
  signal?.throwIfAborted();

  const timeline = buildTimeline(script.scenes, voice);
  if (timeline.duration < 60) warnings.push(`Video ${Math.round(timeline.duration)} saniye oldu. Bir dakikayı geçmesi için senaryoya birkaç cümle ekle.`);
  if (v.longMinutes > 0 && timeline.duration < v.longMinutes * 60 * 0.85) {
    warnings.push(`Video hedeflenen ${v.longMinutes} dakikadan kısa (${Math.round(timeline.duration / 60)} dk). Sahnelere metin ekleyebilirsin.`);
  }
  placeCues(timeline.scenes, prepared.lines, prepared.subs[v.subLanguage]);
  timeline.scenes.forEach((s, i) => { s.visual = visuals[i]; });

  const mixer = createMixer({
    voice: timeline.scenes.map((s, i) => ({ samples: voice[i].samples, rate: voice[i].rate, start: s.start })),
    duration: timeline.duration, music: sound.music, volume: v.musicVolume, ...(sound.render ? { render: sound.render } : {}),
  });
  const logo = await decodeLogo(settings.brand.logo);
  const draw = createRenderer({
    width, height, scenes: timeline.scenes, duration: timeline.duration, style: v, brand: settings.brand,
    language: v.language, title: script.thumbnailText || script.title, logo,
  });

  const name = baseName(script.title);
  const long = timeline.duration > STREAM_ABOVE;
  // Her üretim kendi klasörüne kaydedilir: video, metin ve bütün altyazılar bir arada durur.
  const folder = await call('file.folder', { name });
  let sink = null;
  let encoded;
  let video;
  try {
    if (long) sink = await openStream(`${name}.mp4`, folder.id);
    encoded = await encodeVideo({
      width, height, fps, duration: timeline.duration, mixer, draw, sink, signal, density: long ? 0.085 : 0.13,
      onProgress: (p) => onProgress('Video oluşturuluyor', 0.37 + 0.59 * p),
    });
    onProgress('Dosyalar kaydediliyor', 0.97);
    video = sink ? await sink.finish() : await saveBlob(`${name}.mp4`, encoded.blob, folder.id);
  } catch (err) {
    await sink?.abort();
    await call('file.dropFolder', { id: folder.id }).catch(() => {});
    throw err;
  } finally {
    draw.close();
    logo?.close();
  }

  const stem = video.name.replace(/\.mp4$/, '');
  const credits = [...new Map(visuals.filter((i) => i.credit).map((i) => [i.credit.url || i.credit.text, i.credit])).values()];
  if (sound.credit) credits.push(sound.credit);
  const chapters = timeline.scenes.filter((s) => s.chapter).map((s) => ({ title: s.chapter, start: s.start }));
  const text = await saveText(`${stem}.txt`, metaText({
    script, credits, sourceUrl, videoName: video.name, seconds: timeline.duration, language: v.language, chapters, music: sound.music !== 'none' && !sound.credit,
  }), folder.id);
  const offset = Number(v.captionOffset) || 0;
  const srt = await saveText(`${stem}.srt`, toSrt(timeline.scenes, { offset }), folder.id);
  const extraSubtitles = [];
  for (const language of languages) {
    if (!prepared.subs[language]) continue;
    placeCues(timeline.scenes, prepared.lines, prepared.subs[language]);
    extraSubtitles.push(await saveText(`${stem}.${language}.srt`, toSrt(timeline.scenes, { offset, text: (c) => c.sub }), folder.id));
  }
  onProgress('Hazır', 1);
  return { folder: { path: folder.path, name: folder.name }, video, text, srt, extraSubtitles, blob: encoded.blob, duration: timeline.duration, width, height, codecs: encoded.codecs, warnings, prepared };
}
