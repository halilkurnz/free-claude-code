// Uzun video senaryosu: önce bölüm planı, sonra bölüm bölüm yazım. Yarıda kalırsa kaldığı yerden sürer.
import { generate } from './providers.js';
import { languageInfo, normalizeScript, systemPrompt } from './script.js';

export const LONG_MINUTES = [8, 10, 15, 20, 30];
export const chapterCount = (minutes) => Math.max(4, Math.min(16, Math.round(minutes / 2)));

const cache = new Map();

export function parseJson(text) {
  const start = String(text).indexOf('{');
  const end = String(text).lastIndexOf('}');
  try {
    return JSON.parse(String(text).slice(start, end + 1));
  } catch {
    throw new Error('Yapay zekâ beklenen biçimde yanıt vermedi. Tekrar dene.');
  }
}

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function patient(task, { signal, onWait }) {
  for (let attempt = 0; ; attempt += 1) {
    signal?.throwIfAborted();
    try {
      return await task();
    } catch (err) {
      if (err.code === 'RATE') {
        const wait = err.retryAt - Date.now();
        if (wait > 3 * 60000 || attempt >= 3) throw err;
        onWait(Math.ceil(wait / 1000));
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, wait + 1000);
          signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
        });
      } else if (attempt >= 1 || err.code === 'HTTP') {
        throw err;
      }
    }
  }
}

export async function writeLong({ topic, mode = 'original', language = 'tr-TR', dialect = '', minutes = 15, background = [], ai, signal, onProgress = () => {}, onWait = () => {} }) {
  if (ai.provider === 'offline') throw new Error('Uzun video senaryosu için Ayarlar bölümünde bir yapay zekâ seç.');
  const [, , english, wps] = languageInfo(language);
  const system = systemPrompt(english, dialect);
  const count = chapterCount(minutes);
  const words = Math.round(minutes * 60 * wps);
  const perChapter = Math.round(words / count);
  const facts = background.filter(Boolean).join('\n').replace(/<\/?background>/gi, '').slice(0, 5000);
  const id = JSON.stringify([topic, mode, language, dialect, minutes]);
  const job = cache.get(id) || { outline: null, chapters: [] };
  cache.set(id, job);

  if (!job.outline) {
    onProgress('Bölüm planı hazırlanıyor', 0.02);
    const approach = mode === 'similar' ? 'Same subject and angle as the reference, new wording and structure.' : 'A clearly original angle and structure.';
    const prompt = `Plan a ${minutes}-minute YouTube video about: ${String(topic).slice(0, 300)}
${approach}
<background>
${facts || '(no background; stay with well-established knowledge)'}
</background>
Return only JSON: {"title":"","titles":["","",""],"description":"","tags":[""],"hashtags":[""],"thumbnailText":"","pinnedComment":"","chapters":[{"title":"","points":""}]}
Give exactly ${count} chapters that build on each other: a strong opening, rising interest, and a satisfying ending. "points" lists what the chapter covers in one or two sentences. Give 15 to 25 tags and 8 to 12 hashtags.`;
    job.outline = await patient(async () => {
      const o = parseJson(await generate({ ai, system, prompt }));
      if (!Array.isArray(o.chapters) || o.chapters.length < 3) throw new Error('Bölüm planı alınamadı. Tekrar dene.');
      return o;
    }, { signal, onWait });
  }
  const chapters = job.outline.chapters.slice(0, 16).map((c) => ({ title: clean(c.title, 80), points: clean(c.points, 400) })).filter((c) => c.title);

  for (let i = job.chapters.length; i < chapters.length; i += 1) {
    onProgress(`Bölüm ${i + 1}/${chapters.length} yazılıyor`, 0.05 + (i / chapters.length) * 0.95);
    const previous = job.chapters.at(-1)?.map((s) => s.narration).join(' ').slice(-500) || '';
    const prompt = `Video: ${clean(job.outline.title, 100)} (topic: ${String(topic).slice(0, 300)})
Full outline: ${chapters.map((c, k) => `${k + 1}) ${c.title}`).join('; ')}
Write ONLY chapter ${i + 1}: "${chapters[i].title}". It covers: ${chapters[i].points}
About ${perChapter} words of narration (at least ${Math.round(perChapter * 0.9)}), split into scenes of 2 to 4 sentences each.
${previous ? `The previous chapter ended with: "${previous.replace(/"/g, "'")}". Continue smoothly; do not greet again or repeat.` : 'Open with a strong hook.'}
${i === chapters.length - 1 ? 'End with a short call to action.' : 'Do not conclude the video yet.'}
<background>
${facts || '(none)'}
</background>
Return only JSON: {"scenes":[{"narration":"","caption":"","visual":""}]}
"caption" is a 2 to 5 word on-screen phrase. "visual" is 2 to 4 English keywords for a stock footage search that matches that scene.`;
    const scenes = await patient(async () => {
      const o = parseJson(await generate({ ai, system, prompt }));
      const list = (Array.isArray(o.scenes) ? o.scenes : []).filter((s) => clean(s?.narration, 10));
      if (!list.length) throw new Error('Bölüm yazılamadı. Tekrar dene.');
      return list;
    }, { signal, onWait });
    job.chapters.push(scenes);
  }

  const script = normalizeScript({
    ...job.outline,
    scenes: job.chapters.flatMap((scenes, i) => scenes.map((s, k) => ({ ...s, chapter: k === 0 ? chapters[i].title : '' }))),
  }, topic);
  cache.delete(id);
  return script;
}
