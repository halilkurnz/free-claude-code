// Uzun videodan seçilen anları yeni bir videoda birleştirir: kendi sesi, altyazı, kapak yazısı ve filigranla.
import { call } from '../native.js';
import { encodeVideo } from './encode.js';
import { createRenderer, dimensions, toSrt, wordsPerLine } from './render.js';
import { createMixer, RATE } from './audio.js';
import { makeLines } from './align.js';
import { readSound } from './longvideo.js';
import { baseName, decodeLogo, openStream, saveBlob, saveText, placeCues, STREAM_ABOVE } from './produce.js';
import { metaText, languageInfo } from '../ai/script.js';
import { momentText } from '../ai/pickmoments.js';
import { translateDub } from '../ai/dubtext.js';
import { translateLines } from '../ai/translate.js';
import { narrate, VOICE_RATE } from './voice.js';
import { speechSpans, stretch, resample } from './pcm.js';
import { phrases, fitDub, quietSpans, gainAt } from './dub.js';
import { clock } from '../dom.js';

const EDGE = 0.06; // an başında ve sonunda "tık" sesi çıkmasın diye kısa geçiş (saniye)

// Anları arka arkaya dizer; her birinin yeni videodaki yeri.
export function layout(moments) {
  let t = 0;
  const scenes = moments.map((m) => {
    const start = t;
    t += m.end - m.start;
    return { start, voiceEnd: t, end: t, narration: momentText(m), chapter: '', linger: 0.8, moment: m };
  });
  return { scenes, duration: t };
}

// Seçilen anların özgün sesi (iki kanal). Aynı anda yalnız bir anın sesi bellekte durur.
// dubs: an başına { samples (48 kHz, tek kanal), quiet } ya da null. keep: konuşma sırasında kalan özgün ses (0..1).
export function momentMixer({ scenes, duration, load, bed = null, dubs = [], keep = 0.12 }) {
  const length = Math.ceil(duration * RATE);
  let open = { i: -1, sound: null };
  const edge = Math.round(EDGE * RATE);
  return {
    length,
    async block(from, frames) {
      const n = Math.max(0, Math.min(frames, length - from));
      const out = bed ? await bed.block(from, n) : [new Float32Array(n), new Float32Array(n)];
      for (let i = 0; i < scenes.length; i += 1) {
        const a = Math.round(scenes[i].start * RATE);
        const b = Math.round(scenes[i].end * RATE);
        if (b <= from || a >= from + n) continue;
        if (open.i !== i) open = { i, sound: await load(scenes[i].moment) };
        const dub = dubs[i];
        if (!open.sound && !dub) continue;
        const { left, right } = open.sound || { left: [], right: [] };
        let level = 1;
        for (let at = Math.max(a, from); at < Math.min(b, from + n); at += 1) {
          const k = at - a;
          const gain = Math.min(1, k / edge, (b - at) / edge);
          if (dub && (k % 48 === 0 || at === Math.max(a, from))) level = gainAt(dub.quiet, k / RATE, keep);
          const voice = dub ? dub.samples[k] || 0 : 0;
          out[0][at - from] = Math.max(-1, Math.min(1, out[0][at - from] + ((left[k] || 0) * level + voice) * gain));
          out[1][at - from] = Math.max(-1, Math.min(1, out[1][at - from] + ((right[k] || 0) * level + voice) * gain));
        }
      }
      return out;
    },
  };
}

// Anın içindeki sözcükler; zamanlar anın başına göre.
const wordsIn = (m) => (m.words || []).filter((w) => w.start >= m.start - 0.05 && w.end <= m.end + 0.3)
  .map((w) => ({ word: w.word, start: Math.max(0, w.start - m.start), end: Math.min(m.end - m.start, w.end - m.start) }));

const cueLines = (m, language, portrait, words) => {
  const text = momentText(m);
  if (!text) return [];
  const seconds = m.end - m.start;
  const marks = wordsIn(m);
  return makeLines(text, [{ start: marks[0].start, end: marks[marks.length - 1].end }], seconds, language, portrait, words, marks);
};

const loudness = (samples) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < samples.length; i += 5) if (Math.abs(samples[i]) > 0.01) { sum += samples[i] * samples[i]; n += 1; }
  return n ? Math.sqrt(sum / n) : 0;
};

// Seçilen anların konuşmasını çevirir, seslendirir ve yerine oturtur.
// voice: Stüdyo'nun ses ayarları (dil, ses ve model dublaja göre değiştirilmiş).
export async function prepareDub({ moments, from, voice, title, description, ai, signal, onProgress = () => {} }) {
  const parts = moments.flatMap((m, scene) => phrases(wordsIn(m)).map((p) => ({ ...p, scene })));
  if (!parts.length) throw new Error('Seçtiğin anlarda konuşma bulunamadı, dublaj yapılamıyor. Dublajı kapat ya da başka anlar seç.');
  // Bir parçanın kullanabileceği süre, sonraki parçaya kadardır.
  const room = (p, i) => (parts[i + 1]?.scene === p.scene ? parts[i + 1].start : moments[p.scene].end - moments[p.scene].start) - p.start;
  onProgress('Konuşma çevriliyor', 0);
  const text = await translateDub({
    parts: parts.map((p, i) => ({ text: p.text, seconds: Math.min(room(p, i), (p.end - p.start) * 1.25 + 0.3) })), from, to: voice.language, title, description, ai, signal,
    onWait: (s) => onProgress(`Ücretsiz sınır: ${s} saniye bekleniyor`, 0),
  });
  const spoken = parts.map((p, i) => ({ ...p, narration: text.lines[i] })).filter((p) => p.narration);
  if (!spoken.length) throw new Error('Çeviri boş geldi. Tekrar dene.');
  const sounds = await narrate(spoken, voice, {
    signal, onProgress: (p) => onProgress('Dublaj seslendiriliyor', 0.2 + p * 0.8), onWait: (s) => onProgress(`Ücretsiz sınır: ${s} saniye bekleniyor`, 0.2),
  });
  let cut = 0;
  const dubs = moments.map((m, scene) => {
    const mine = spoken.map((p, i) => ({ ...p, sound: sounds[i] })).filter((p) => p.scene === scene);
    if (!mine.length) return null;
    const seconds = m.end - m.start;
    const fit = fitDub(mine.map((p) => p.start), mine.map((p) => p.sound.seconds), seconds);
    cut = Math.max(cut, fit.cut);
    const samples = new Float32Array(Math.ceil(seconds * RATE));
    const lines = [];
    fit.list.forEach((at, i) => {
      const quick = stretch(mine[i].sound.samples, VOICE_RATE, at.factor);
      const level = Math.min(4, 0.16 / Math.max(0.02, loudness(quick)));
      const full = resample(quick, VOICE_RATE, RATE);
      const offset = Math.round(at.start * RATE);
      for (let k = 0; k < full.length && offset + k < samples.length; k += 1) samples[offset + k] += Math.max(-0.95, Math.min(0.95, full[k] * level));
      lines.push({ text: mine[i].narration, start: at.start, seconds: quick.length / VOICE_RATE, spans: speechSpans(quick, VOICE_RATE) });
    });
    return { samples, lines, quiet: quietSpans([...wordsIn(m), ...fit.list], seconds) };
  });
  return { dubs, title: text.title, description: text.description, cut };
}

// Dublaj metninin altyazı satırları; zamanlar anın başına göre.
const dubCues = (dub, seconds, language, portrait, words) => (dub ? dub.lines.flatMap((l) => makeLines(l.text, l.spans, l.seconds, language, portrait, words)
  .map((c) => ({ start: c.start + l.start, end: c.end + l.start, words: c.words.map((w) => ({ text: w.text, start: w.start + l.start, end: w.end + l.start })) }))
  .filter((c) => c.start < seconds)) : []);

// moments: [{ start, end, title?, words? }]  options: settings.workshop
export async function produceMoments({ media, blob, fileName, moments, title, details = {}, language, options, settings, voice = null, signal, onProgress = () => {} }) {
  if (!moments.length) throw new Error('En az bir an seç.');
  const warnings = [];
  let step = onProgress;
  let dub = null;
  if (voice) {
    dub = await prepareDub({ moments, from: language, voice, title, description: details.description, ai: settings.ai, signal, onProgress: (s, p) => onProgress(s, p * 0.4) });
    step = (s, p) => onProgress(s, 0.4 + p * 0.6);
    if (dub.cut > 0.3) warnings.push('Bir anın çevirisi süresine sığmadı, sonu kesildi. O anın sonunu birkaç saniye uzatıp yeniden üret.');
  }
  const spokenLanguage = voice ? voice.language : language;
  const shownTitle = dub?.title || title;
  // Dublajsız videoda altyazı başka dilde gösterilebilir.
  const subLanguage = !voice && options.captions && options.captionLanguage && options.captionLanguage !== language && moments.some((m) => momentText(m)) ? options.captionLanguage : '';
  const style = {
    ...settings.video, format: options.format, fit: options.fit, captionOffset: 0, subMode: subLanguage ? 'second' : 'main', subLanguage, headline: options.headline,
    captions: options.captions && moments.some((m) => momentText(m)),
  };
  const { width, height } = dimensions(style.format, style.quality);
  const { scenes, duration } = layout(moments);
  const original = moments.map((m) => cueLines(m, language, height > width, wordsPerLine(style)));
  const lines = dub ? moments.map((m, i) => dubCues(dub.dubs[i], m.end - m.start, spokenLanguage, height > width, wordsPerLine(style))) : original;
  let subs = null;
  if (subLanguage) {
    step('Altyazı çevriliyor', 0);
    const flat = await translateLines({ lines: original.flat().map((l) => l.words.map((w) => w.text).join(' ')), from: language, to: subLanguage, ai: settings.ai, signal });
    subs = original.map((list) => list.map(() => flat.shift()));
  }
  placeCues(scenes, lines, subs);
  for (const s of scenes) {
    s.visual = { kind: 'video', blob, start: s.moment.start, length: Math.min(media.duration - s.moment.start, s.end - s.start + 0.5) };
  }
  const bed = options.music === 'none' ? null : createMixer({ voice: [], duration, music: options.music, volume: Math.round(settings.video.musicVolume * 0.4) });
  const mixer = momentMixer({ scenes, duration, bed, dubs: dub?.dubs, keep: options.dubKeep === 'off' ? 0 : 0.12, load: (m) => (media.audio ? readSound(media, m.start, m.end) : null) });
  const logo = await decodeLogo(settings.brand.logo);
  const draw = createRenderer({ width, height, scenes, duration, style, brand: settings.brand, language: spokenLanguage, title: shownTitle, logo });
  const name = baseName(shownTitle);
  const folder = await call('file.folder', { name });
  let sink = null;
  let video;
  let encoded;
  try {
    if (duration > STREAM_ABOVE) sink = await openStream(`${name}.mp4`, folder.id);
    encoded = await encodeVideo({
      width, height, fps: Number(style.fps) || 30, duration, mixer, draw, sink, signal,
      onProgress: (p) => step('Kısa video oluşturuluyor', p * 0.96),
    });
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
  const script = {
    title: shownTitle, titles: [], description: dub?.description || details.description || '', tags: details.tags || [], hashtags: details.hashtags || [], thumbnailText: shownTitle, pinnedComment: '',
    scenes: scenes.map((s) => ({ narration: (dub ? dub.dubs[scenes.indexOf(s)]?.lines.map((l) => l.text).join(' ') : s.narration) || '(konuşma yazıya çevrilmedi)' })),
  };
  const used = moments.map((m, i) => `${i + 1}. ${clock(m.start)} – ${clock(m.end)}${m.title ? ` · ${m.title}` : ''}`);
  const text = await saveText(`${stem}.txt`, [
    metaText({ script, videoName: video.name, seconds: duration, language: spokenLanguage, credits: [{ text: `Görüntü ve ses: ${fileName}` }], music: Boolean(bed) }),
    '', 'KAYNAK VİDEODAKİ YERLER', ...used,
    ...(dub ? ['', `Bu video yapay zekâ ile ${languageInfo(spokenLanguage)[1]} diline dublajlandı. Paylaşırken platformun yapay zekâ etiketini işaretle.`] : []),
  ].join('\r\n'), folder.id);
  const files = { video, text };
  if (scenes.some((s) => s.cues.length)) files.srt = await saveText(`${stem}.srt`, toSrt(scenes), folder.id);
  const extraSubtitles = [];
  if (subs) extraSubtitles.push(await saveText(`${stem}.${subLanguage}.srt`, toSrt(scenes, { text: (c) => c.sub }), folder.id));
  if (dub && original.some((l) => l.length)) {
    placeCues(scenes, original);
    extraSubtitles.push(await saveText(`${stem}.${language}.srt`, toSrt(scenes), folder.id));
  }
  step('Hazır', 1);
  return { folder: { path: folder.path, name: folder.name }, ...files, extraSubtitles, warnings, title: shownTitle, blob: encoded.blob, duration, width, height, script };
}
