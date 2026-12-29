// Uzun videodan seçilen anları yeni bir videoda birleştirir: kendi sesi, altyazı, kapak yazısı ve filigranla.
import { call } from '../native.js';
import { encodeVideo } from './encode.js';
import { createRenderer, dimensions, toSrt, wordsPerLine } from './render.js';
import { createMixer, RATE } from './audio.js';
import { makeLines } from './align.js';
import { readSound } from './longvideo.js';
import { baseName, decodeLogo, openStream, saveBlob, saveText, placeCues, STREAM_ABOVE } from './produce.js';
import { metaText } from '../ai/script.js';
import { momentText } from '../ai/pickmoments.js';
import { clock } from '../dom.js';

const EDGE = 0.06; // an başında ve sonunda "tık" sesi çıkmasın diye kısa geçiş (saniye)

// Anları arka arkaya dizer; her birinin yeni videodaki yeri.
export function layout(moments) {
  let t = 0;
  const scenes = moments.map((m) => {
    const start = t;
    t += m.end - m.start;
    return { start, voiceEnd: t, end: t, narration: momentText(m), chapter: '', moment: m };
  });
  return { scenes, duration: t };
}

// Seçilen anların özgün sesi (iki kanal). Aynı anda yalnız bir anın sesi bellekte durur.
export function momentMixer({ scenes, duration, load, bed = null }) {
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
        if (!open.sound) continue;
        const { left, right } = open.sound;
        for (let at = Math.max(a, from); at < Math.min(b, from + n); at += 1) {
          const k = at - a;
          const gain = Math.min(1, k / edge, (b - at) / edge);
          out[0][at - from] = Math.max(-1, Math.min(1, out[0][at - from] + (left[k] || 0) * gain));
          out[1][at - from] = Math.max(-1, Math.min(1, out[1][at - from] + (right[k] || 0) * gain));
        }
      }
      return out;
    },
  };
}

const cueLines = (m, language, portrait, words) => {
  const text = momentText(m);
  if (!text) return [];
  const seconds = m.end - m.start;
  const marks = m.words.filter((w) => w.start >= m.start - 0.05 && w.end <= m.end + 0.3).map((w) => ({ word: w.word, start: Math.max(0, w.start - m.start), end: Math.min(seconds, w.end - m.start) }));
  return makeLines(text, [{ start: marks[0].start, end: marks[marks.length - 1].end }], seconds, language, portrait, words, marks);
};

// moments: [{ start, end, title?, words? }]  options: settings.workshop
export async function produceMoments({ media, blob, fileName, moments, title, details = {}, language, options, settings, signal, onProgress = () => {} }) {
  if (!moments.length) throw new Error('En az bir an seç.');
  const style = {
    ...settings.video, format: options.format, fit: options.fit, captionOffset: 0, subMode: 'main', headline: options.headline,
    captions: options.captions && moments.some((m) => momentText(m)),
  };
  const { width, height } = dimensions(style.format, style.quality);
  const { scenes, duration } = layout(moments);
  const lines = [];
  for (const m of moments) lines.push(cueLines(m, language, height > width, wordsPerLine(style)));
  placeCues(scenes, lines);
  for (const s of scenes) {
    s.visual = { kind: 'video', blob, start: s.moment.start, length: Math.min(media.duration - s.moment.start, s.end - s.start + 0.5) };
  }
  const bed = options.music === 'none' ? null : createMixer({ voice: [], duration, music: options.music, volume: Math.round(settings.video.musicVolume * 0.4) });
  const mixer = momentMixer({ scenes, duration, bed, load: (m) => (media.audio ? readSound(media, m.start, m.end) : null) });
  const logo = await decodeLogo(settings.brand.logo);
  const draw = createRenderer({ width, height, scenes, duration, style, brand: settings.brand, language, title, logo });
  const name = baseName(title);
  const folder = await call('file.folder', { name });
  let sink = null;
  let video;
  let encoded;
  try {
    if (duration > STREAM_ABOVE) sink = await openStream(`${name}.mp4`, folder.id);
    encoded = await encodeVideo({
      width, height, fps: Number(style.fps) || 30, duration, mixer, draw, sink, signal,
      onProgress: (p) => onProgress('Kısa video oluşturuluyor', p * 0.96),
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
    title, titles: [], description: details.description || '', tags: details.tags || [], hashtags: details.hashtags || [], thumbnailText: title, pinnedComment: '',
    scenes: scenes.map((s) => ({ narration: s.narration || '(konuşma yazıya çevrilmedi)' })),
  };
  const used = moments.map((m, i) => `${i + 1}. ${clock(m.start)} – ${clock(m.end)}${m.title ? ` · ${m.title}` : ''}`);
  const text = await saveText(`${stem}.txt`, [
    metaText({ script, videoName: video.name, seconds: duration, language, credits: [{ text: `Görüntü ve ses: ${fileName}` }], music: Boolean(bed) }),
    '', 'KAYNAK VİDEODAKİ YERLER', ...used,
  ].join('\r\n'), folder.id);
  const files = { video, text };
  if (scenes.some((s) => s.cues.length)) files.srt = await saveText(`${stem}.srt`, toSrt(scenes), folder.id);
  onProgress('Hazır', 1);
  return { folder: { path: folder.path, name: folder.name }, ...files, extraSubtitles: [], blob: encoded.blob, duration, width, height, script };
}
