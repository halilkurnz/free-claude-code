// Atölye: uzun videoyu aç, önemli anları bul, seçtiklerinden kısa video yap.
import { h, fill, field, select, toggle, toast, clock, dropVideos } from '../dom.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { jobs } from '../jobs.js';
import { recordProduced } from '../auto/engine.js';
import { stopPlayback } from '../media/play.js';
import { MUSIC_STYLES } from '../media/audio.js';
import { openLong, analyzeLong, thumbnails } from '../media/longvideo.js';
import { KINDS, findMoments, nudge } from '../media/moments.js';
import { hearMoments, chooseMoments, momentText, needsHearing } from '../ai/pickmoments.js';
import { produceMoments } from '../media/recut.js';
import { LANGUAGES, languageInfo } from '../ai/script.js';
import { agentsFor } from '../ai/agents.js';
import { hasRecordings } from '../ai/voiceclone.js';
import { CLOUD, cloudVoices, estimate } from '../media/cloud-voice.js';
import { narrate, deviceVoices, voicesFor } from '../media/voice.js';
import { confirmCloneConsent } from './studio-voice.js';
import { playButton } from './play-button.js';

const LENGTHS = [[8, '8 saniye'], [15, '15 saniye'], [30, '30 saniye'], [60, '1 dakika']];
const fresh = () => ({ file: null, url: '', media: null, track: null, allowed: false, moments: null, title: '', details: {}, notes: [], results: [], busy: false });
let work = fresh();
let repaint = () => {};

function release() {
  for (const m of work.moments || []) if (m.thumb) URL.revokeObjectURL(m.thumb);
  for (const r of work.results) if (r.url) URL.revokeObjectURL(r.url);
  if (work.url) URL.revokeObjectURL(work.url);
  work.media?.dispose();
}

export function resetWorkshop() {
  release();
  work = fresh();
}

const stem = (name) => String(name).replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim().slice(0, 80);
const chosen = () => (work.moments || []).filter((m) => m.on);
const total = (list) => list.reduce((s, m) => s + m.end - m.start, 0);

async function addThumbs(media, moments) {
  const blobs = await thumbnails(media, moments);
  moments.forEach((m, i) => { m.thumb = URL.createObjectURL(blobs[i]); });
}

export function workshopView(app) {
  const o = () => state.settings.workshop;
  const set = (key, repaintAfter = false) => (value) => { o()[key] = value; save('settings'); if (repaintAfter) paint(); };
  const filePanel = h('section', { class: 'panel' });
  const findPanel = h('section', { class: 'panel' });
  const listPanel = h('section', { class: 'panel' });
  const makePanel = h('section', { class: 'panel' });
  const resultPanel = h('section', { class: 'panel' });
  const root = h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('h1', {}, 'Atölye')),
    h('p', { class: 'hint' }, 'Film, dizi, maç, yarışma ya da belgesel gibi uzun bir videoyu aç; program önemli anlarını bulsun, seçtiklerinden kısa video yapsın.'),
    filePanel, findPanel, listPanel, makePanel, resultPanel);
  let keys = {};
  let player = null;
  let stopAt = Infinity;

  async function choose(file) {
    if (!file) return;
    if (work.busy) { toast('Önce süren işin bitmesini bekle ya da alttan iptal et.'); return; }
    stopPlayback();
    let media;
    try {
      media = await openLong(file);
    } catch (err) {
      toast(err.message, 'error', 12000);
      return;
    }
    const { allowed } = work;
    dropVideos(root);
    resetWorkshop();
    Object.assign(work, { file, media, allowed, url: URL.createObjectURL(file), title: stem(file.name) });
    if (media.silent) work.notes.push('Bu videoda ses yok; anlar yalnız görüntüye göre seçilir.');
    else if (!media.audio) work.notes.push('Bu videonun ses biçimi burada açılamıyor (filmlerde sık görülen AC3 ya da DTS olabilir). Anlar yalnız görüntüye göre seçilir ve kısa video sessiz olur. Sesi için dosyayı MP4 (AAC sesli) biçimine çevirip yeniden aç.');
    paint();
  }

  // Uzun iş boyunca başka ekrana geçilebilir; sonuç "work" içinde kalır.
  async function busy(label, target, task) {
    let done = null;
    const mine = work;
    mine.busy = true;
    paint();
    try {
      await jobs.run(label, (ctx) => task(mine, ctx));
      done = target;
    } catch (err) {
      const stopped = err.name === 'AbortError';
      toast(stopped ? 'İşlem iptal edildi.' : err.message, stopped ? 'info' : 'error', 12000);
    } finally {
      mine.busy = false;
      if (mine === work) repaint();
    }
    // Biten işin sonucu göze görünür yere gelsin.
    if (done && mine === work && root.isConnected) done.scrollIntoView({ block: 'start' });
  }

  const find = () => busy('Önemli anlar aranıyor', listPanel, async (mine, { signal, onProgress }) => {
    const options = structuredClone(o());
    const listen = options.listen && Boolean(keys.groq) && Boolean(mine.media.audio);
    if (!mine.track) mine.track = await analyzeLong(mine.media, { signal, onProgress: (s, p) => onProgress(s, p * (listen ? 0.8 : 0.95)) });
    const notes = mine.notes.filter((n) => !n.startsWith('Not: '));
    const count = Number(options.count);
    const length = Number(options.length);
    // Yapay zekâ seçecekse ona iki katı aday verilir.
    let moments = findMoments(mine.track, { kind: options.kind, count: listen ? Math.min(16, count * 2) : count, length });
    if (!moments.length) throw new Error('Bu videoda uygun bir an bulunamadı.');
    let details = {};
    let title = '';
    const best = (list) => [...list].sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.start - b.start);
    if (listen) {
      try {
        onProgress('Adayların konuşması yazıya çevriliyor', 0.84);
        moments = await hearMoments(mine.media, moments, options.language, { signal });
        signal.throwIfAborted();
        if (state.settings.ai.provider !== 'offline' && moments.some(momentText)) {
          onProgress('Yapay zekâ en iyi anları seçiyor', 0.92);
          const picked = await chooseMoments({ candidates: moments, count, kind: KINDS[options.kind].name, language: options.language, answerLanguage: state.settings.video.language, ai: state.settings.ai, name: mine.file.name });
          ({ moments, title, ...details } = picked);
        }
      } catch (err) {
        if (signal.aborted) throw err;
        notes.push(`Not: Yapay zekâ seçimi yapılamadı, anlar ses ve görüntüye göre seçildi (${err.message})`);
      }
      moments = best(moments);
    }
    signal.throwIfAborted();
    onProgress('Küçük resimler hazırlanıyor', 0.97);
    await addThumbs(mine.media, moments);
    if (mine !== work) return;
    if (moments.length < count) notes.push(`Not: ${count} an istedin, ${moments.length} uygun an bulundu. İstersen 3. adımda kendin ekle.`);
    const old = mine.moments || [];
    Object.assign(mine, { moments: moments.map((m) => ({ ...m, on: true })), details, notes, title: title || mine.title });
    repaint();
    for (const m of old) URL.revokeObjectURL(m.thumb);
  });

  const make = () => {
    const list = chosen().map((m) => ({ ...m }));
    if (!list.length) return toast('En az bir an seç.');
    const title = work.title.trim() || stem(work.file.name);
    const options = structuredClone(o());
    const settings = structuredClone(state.settings);
    stopWatching();
    return busy(`Kısa video: ${title}`, resultPanel, async (mine, { signal, onProgress }) => {
      let moments = list;
      const voice = dubReady() && options.dub ? dubVoice(settings, options) : null;
      if ((voice || (options.captions && options.listen && keys.groq && mine.media.audio)) && list.some(needsHearing)) {
        onProgress('Konuşma yazıya çevriliyor', 0);
        try {
          const missing = list.filter(needsHearing);
          const heard = await hearMoments(mine.media, missing, options.language, { signal });
          moments = list.map((m) => (missing.includes(m) ? heard[missing.indexOf(m)] : m));
        } catch (err) {
          if (signal.aborted || voice) throw err;
          toast(`Altyazı hazırlanamadı: ${err.message}`, 'error', 9000);
        }
      }
      if (voice && !moments.some(momentText)) throw new Error('Seçtiğin anlarda konuşma bulunamadı, dublaj yapılamıyor. Dublajı kapat ya da başka anlar seç.');
      if (voice && options.output === 'each' && !moments.every(momentText)) toast('Konuşma olmayan anlar dublajsız üretilecek.', 'info', 9000);
      const groups = options.output === 'each' ? moments.map((m, i) => [[m], m.title || `${title} ${i + 1}`]) : [[moments, title]];
      const old = mine.results;
      mine.results = [];
      if (mine === work) repaint(); // eski video ekrandan kalktıktan sonra bellekten bırakılır
      for (const r of old) if (r.url) URL.revokeObjectURL(r.url);
      for (const [i, [part, name]] of groups.entries()) {
        const result = await produceMoments({
          media: mine.media, blob: mine.file, fileName: mine.file.name, moments: part, title: name, details: mine.details, language: options.language, options, settings, voice: part.some(momentText) ? voice : null, signal,
          onProgress: (s, p) => onProgress(groups.length > 1 ? `${s} (${i + 1}/${groups.length})` : s, (i + p) / groups.length),
        });
        const shown = result.title;
        for (const w of result.warnings) toast(w, 'info', 12000);
        recordProduced({ title: shown, result, sourceUrl: '', script: null, from: 'workshop' });
        await save('library');
        mine.results.push({ ...result, title: shown, url: result.blob ? URL.createObjectURL(result.blob) : '', blob: null });
      }
      toast(groups.length > 1 ? `${groups.length} kısa video hazır.` : `Video hazır: ${title}`);
    });
  };

  // --- Dublaj ---
  const dubReady = () => Boolean(keys.groq) && Boolean(work.media?.audio) && state.settings.ai.provider !== 'offline';
  const dubMissing = () => (!work.media?.audio ? 'Dublaj için videonun sesinin okunabilmesi gerekir.'
    : !keys.groq ? 'Dublaj için Ayarlar → Servisler’e ücretsiz Groq anahtarı ekle (konuşmayı yazıya çevirir).'
      : 'Dublaj için Ayarlar → Servisler’de çeviriyi yapacak bir yapay zekâ seç.');

  // Stüdyo'daki model ayarları kullanılır; dil ve ses Atölye'de seçilenlerdir.
  function dubVoice(settings, options) {
    const v = { ...settings.video, language: options.dub, dialect: '', voiceEngine: options.dubEngine, rate: 1, pitch: 1 };
    const cloud = CLOUD[options.dubEngine];
    if (cloud) v[cloud.voiceKey] = options.dubVoice || (options.dubEngine === 'gemini' ? settings.video.geminiVoice : '');
    else if (options.dubEngine === 'native') v.voice = options.dubVoice;
    return v;
  }

  const SAMPLES = { tr: 'Merhaba, bu dublaj sesinin kısa bir örneğidir.', en: 'Hello, this is a short sample of the dubbing voice.', de: 'Hallo, das ist eine kurze Probe der Synchronstimme.', fr: 'Bonjour, voici un court exemple de la voix du doublage.', es: 'Hola, esta es una breve muestra de la voz del doblaje.', it: 'Ciao, questo è un breve esempio della voce del doppiaggio.', pt: 'Olá, esta é uma pequena amostra da voz da dublagem.', ru: 'Здравствуйте, это короткий пример голоса дубляжа.', ar: 'مرحبا، هذه عينة قصيرة من صوت الدبلجة.', az: 'Salam, bu dublyaj səsinin qısa nümunəsidir.', fa: 'سلام، این نمونه کوتاهی از صدای دوبله است.', hi: 'नमस्ते, यह डबिंग आवाज़ का एक छोटा नमूना है।', ja: 'こんにちは、これは吹き替え音声の短いサンプルです。', ko: '안녕하세요, 더빙 목소리의 짧은 예시입니다.', zh: '你好，这是配音声音的简短示例。' };

  function voiceList() {
    const engine = o().dubEngine;
    if (engine === 'clone' || engine.startsWith('agent:')) return null;
    const holder = h('select', { 'aria-label': 'Dublaj sesi', onChange: (e) => set('dubVoice')(e.target.value) }, h('option', { value: '' }, 'Yükleniyor…'));
    const say = (text) => fill(holder, h('option', { value: '' }, text));
    const load = engine === 'native'
      ? deviceVoices().then((all) => voicesFor(all, o().dub).map((x) => [x.id, `${x.name} (${x.lang})`]))
      : cloudVoices(engine, dubVoice(state.settings, o()));
    load.then((list) => {
      if (!list.length) return say(engine === 'native' ? 'Bilgisayarında bu dilde ses yok' : 'Bu dilde ses yok');
      fill(holder, list.map(([id, name]) => h('option', { value: id }, name)));
      const wanted = o().dubVoice || (engine === 'gemini' ? state.settings.video.geminiVoice : '');
      holder.value = list.some(([id]) => id === wanted) ? wanted : list[0][0];
      return undefined;
    }).catch((e) => { say('Sesler alınamadı'); toast(e.message, 'error', 9000); });
    return field('Dublaj sesi', holder, engine === 'native' ? 'Listede ses yoksa Windows Ayarlar → Saat ve dil → Konuşma bölümünden o dilin sesini ekle ya da başka bir ses türü seç.' : '');
  }

  function dubBox(list) {
    if (!dubReady()) return h('p', { class: 'hint' }, dubMissing());
    const change = (key, extra = {}) => async (x) => { Object.assign(o(), { [key]: x }, extra); await save('settings'); paintMake(); };
    const targets = LANGUAGES.filter((l) => l[0].slice(0, 2) !== o().language.slice(0, 2)).map((l) => [l[0], l[1]]);
    if (o().dub && !targets.some(([id]) => id === o().dub)) o().dub = '';
    const engines = [['native', 'Bilgisayarın sesi (anahtarsız)'], ...Object.entries(CLOUD).filter(([, c]) => keys[c.key]).map(([id, c]) => [id, c.label]),
      ...agentsFor('voice').map((a) => [`agent:${a.id}`, `Ajan: ${a.name}`]), ...(hasRecordings() ? [['clone', 'Kendi sesimin kopyası']] : [])];
    if (!engines.some(([id]) => id === o().dubEngine)) o().dubEngine = 'native';
    const language = field('Dublaj', select([['', 'Yok, özgün konuşma kalsın'], ...targets], o().dub, change('dub', { dubVoice: '' })));
    if (!o().dub) return h('div', { class: 'form-grid' }, language);
    const chars = list.reduce((n, m) => n + (momentText(m).length || (m.end - m.start) * 13), 0);
    const usd = estimate(dubVoice(state.settings, o()), chars);
    return h('div', { class: 'stack' },
      h('div', { class: 'form-grid' }, language,
        field('Ses türü', select(engines, o().dubEngine, async (x) => {
          if (x === 'clone' && !(await confirmCloneConsent())) { paintMake(); return; }
          await change('dubEngine', { dubVoice: '' })(x);
        })),
        voiceList(),
        field('Özgün ses', select([['low', 'Konuşma sırasında arkada kısık'], ['off', 'Konuşma sırasında tamamen kapalı']], o().dubKeep, set('dubKeep')), 'Konuşma olmayan yerlerde özgün ses aynen duyulur.')),
      h('div', { class: 'row wrap' }, playButton({ label: 'Sesi dinle', load: async () => (await narrate([{ narration: SAMPLES[o().dub.slice(0, 2)] || SAMPLES.en }], dubVoice(state.settings, o())))[0].samples }),
        usd ? h('span', { class: 'hint' }, `Ücretsiz hakkın dışında seslendirme yaklaşık ${usd.toLocaleString('tr-TR', { maximumSignificantDigits: 2 })} ABD doları.`) : null),
      h('p', { class: 'hint' }, `Seçtiğin anların sesi yazıya çevrilmek için Groq’a, yazısı çeviri için seçtiğin yapay zekâya${o().dubEngine === 'native' ? '' : ', çevirisi de seçtiğin ses servisine'} gönderilir. Bütün konuşmacılar aynı sesle seslendirilir; dudak hareketi değişmez. Başlık ve altyazı da ${languageInfo(o().dub)[1]} olur, özgün altyazı ayrı dosyada verilir.`));
  }

  function stopWatching() {
    stopAt = Infinity;
    player?.pause();
  }

  async function watch(m) {
    if (!player) return;
    stopAt = m.end;
    player.currentTime = m.start;
    player.scrollIntoView({ block: 'nearest' });
    try {
      await player.play();
    } catch (err) {
      if (err.name !== 'AbortError') toast('Bu dosya önizlemede oynatılamıyor; kısa video yine üretilebilir.', 'error', 8000);
    }
  }

  function addHere() {
    const length = Number(o().length);
    const at = player?.currentTime || 0;
    const start = Math.min(at, Math.max(0, work.media.duration - length));
    const m = { start, end: Math.min(work.media.duration, start + length), score: 0, why: ['Sen ekledin'], on: true };
    work.moments = [...(work.moments || []), m].sort((a, b) => a.start - b.start);
    addThumbs(work.media, [m]).then(() => repaint()).catch(() => {});
    paint();
  }

  function paintFile() {
    const f = work.file;
    fill(filePanel, h('h2', {}, '1. Videoyu aç'),
      field(f ? 'Başka bir video seç' : 'Video dosyası seç', h('input', { type: 'file', accept: 'video/*,.mkv', disabled: work.busy, onChange: (e) => choose(e.target.files?.[0]) }), 'MP4, MKV, MOV ya da WebM. Dosya bilgisayarında kalır, hiçbir yere yüklenmez.'),
      f ? h('p', {}, h('b', {}, f.name), h('span', { class: 'meta' }, ` · ${clock(work.media.duration)} · ${work.media.width}×${work.media.height}`)) : null,
      work.notes.map((n) => h('div', { class: 'notice warn' }, n.replace(/^Not: /, ''))),
      toggle('Bu videoyu kullanma hakkım var (kendi çekimim ya da izinli)', work.allowed, (on) => { work.allowed = on; paint(); }),
      h('p', { class: 'hint' }, 'Başkasının filmini ya da maç yayınını kısaltmak telif hakkını kaldırmaz; izinsiz paylaşırsan videon kaldırılabilir.'));
  }

  function paintFind() {
    findPanel.hidden = !work.file;
    if (!work.file) return;
    const canListen = Boolean(keys.groq) && Boolean(work.media.audio);
    fill(findPanel, h('h2', {}, '2. Önemli anları bul'),
      h('div', { class: 'choices small', role: 'group', 'aria-label': 'Videonun türü' }, Object.entries(KINDS).map(([id, k]) => h('button', {
        type: 'button', class: `choice ${o().kind === id ? 'on' : ''}`, 'aria-pressed': String(o().kind === id), onClick: () => set('kind', true)(id),
      }, h('b', {}, k.name), h('span', {}, k.hint)))),
      h('div', { class: 'form-grid' },
        field('Kaç an', select([3, 5, 8, 12].map((n) => [n, String(n)]), o().count, (x) => set('count')(Number(x)))),
        field('Her anın süresi', select(LENGTHS, o().length, (x) => set('length')(Number(x)))),
        field('Videonun dili', select(LANGUAGES.map((l) => [l[0], l[1]]), o().language, set('language')))),
      toggle('Konuşmaları da dinle (daha iyi seçim ve altyazı)', canListen && o().listen, async (on) => {
        if (on && !canListen) { toast(keys.groq ? 'Bu videonun sesi okunamıyor.' : 'Bunun için Ayarlar → Servisler’e ücretsiz Groq anahtarı ekle.', 'info', 8000); paint(); return; }
        set('listen')(on);
      }),
      h('p', { class: 'hint' }, 'Açarsan yalnız aday anların sesi yazıya çevrilmek için Groq’a, yazısı da seçtiğin senaryo yapay zekâsına gönderilir. Kapalıyken her şey bilgisayarında kalır; anlar ses ve görüntü hareketine göre bulunur.'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'primary', disabled: work.busy || !work.allowed, onClick: find }, work.busy ? 'Çalışıyor…' : work.moments ? 'Yeniden bul' : 'Önemli anları bul'),
        work.allowed ? null : h('span', { class: 'hint' }, 'Önce yukarıdaki kullanma hakkı kutusunu işaretle.')),
      h('p', { class: 'hint' }, 'İlk inceleme uzun videolarda birkaç dakika sürebilir. İlerlemeyi altta görürsün; bu sırada başka ekranları kullanabilirsin.'));
  }

  function row(m, i) {
    const move = (edge, by) => h('button', {
      type: 'button', class: 'ghost small', disabled: work.busy, 'aria-label': `${i + 1}. anın ${edge === 'start' ? 'başını' : 'sonunu'} 1 saniye ${by < 0 ? 'geri' : 'ileri'} al`,
      onClick: () => { Object.assign(m, nudge(m, edge, by, work.media.duration)); paintList(); paintMake(); },
    }, by < 0 ? '−1 sn' : '+1 sn');
    return h('article', { class: `item-row list moment ${m.on ? 'chosen' : ''}` },
      h('input', { type: 'checkbox', class: 'pick', checked: m.on, disabled: work.busy, 'aria-label': `${i + 1}. anı kullan`, onChange: (e) => { m.on = e.target.checked; paintList(); paintMake(); } }),
      h('div', { class: 'thumb' }, m.thumb ? h('img', { src: m.thumb, alt: '' }) : null, h('span', { class: 'duration' }, clock(m.end - m.start))),
      h('div', { class: 'row-main' },
        h('h3', {}, m.title || `${i + 1}. an`),
        h('div', { class: 'meta' }, `${clock(m.start)} – ${clock(m.end)}`),
        h('div', { class: 'why' }, m.why.map((w) => h('span', {}, w))),
        momentText(m) ? h('p', { class: 'snippet' }, momentText(m)) : null),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'small', onClick: () => watch(m) }, '▶ İzle'),
        h('span', { class: 'meta' }, 'Başı'), move('start', -1), move('start', 1),
        h('span', { class: 'meta' }, 'Sonu'), move('end', -1), move('end', 1)));
  }

  const rows = h('div', { class: 'item-list' });
  function paintList() {
    fill(rows, (work.moments || []).map(row));
  }

  // Oynatıcı yalnız dosya değişince yeniden kurulur: liste yenilenirken izleme kesilmesin.
  let playerOf = '';
  function paintPlayer() {
    listPanel.hidden = !work.file;
    if (!work.file) { playerOf = ''; player = null; fill(listPanel); return; }
    if (playerOf === work.url) return;
    playerOf = work.url;
    player = h('video', { class: 'result-video moment-player', controls: true, preload: 'metadata', src: work.url, onTimeupdate: () => {
      if (player.currentTime >= stopAt) stopWatching();
    } });
    fill(listPanel, h('h2', {}, '3. İzle ve seç'), player,
      h('div', { class: 'row wrap' }, h('button', { type: 'button', onClick: () => { if (!work.busy) addHere(); } }, 'Oynatıcının durduğu yerden an ekle')),
      rows);
  }

  function paintMake() {
    makePanel.hidden = !work.moments?.length;
    if (makePanel.hidden) return;
    const list = chosen();
    const seconds = total(list);
    const words = list.some(momentText) || (o().listen && keys.groq && work.media.audio);
    fill(makePanel, h('h2', {}, '4. Kısa videoyu yap'),
      field('Başlık', h('input', { type: 'text', maxLength: 100, value: work.title, onInput: (e) => { work.title = e.target.value; } })),
      h('div', { class: 'form-grid' },
        field('Ne üretilsin', select([['one', 'Hepsi tek videoda, arka arkaya'], ['each', 'Her an ayrı video']], o().output, set('output', true))),
        field('Biçim', select([['9:16', 'Dikey (Shorts, Reels, TikTok)'], ['16:9', 'Yatay (YouTube)'], ['1:1', 'Kare'], ['4:5', 'Dikey gönderi']], o().format, set('format'))),
        field('Yerleşim', select([['contain', 'Görüntünün tamamı, kenarlar bulanık'], ['cover', 'Ekranı doldur, kenarları kırp']], o().fit, set('fit'))),
        field('Arka plan müziği', select([['none', 'Yok, yalnız videonun sesi'], ...MUSIC_STYLES], o().music, set('music')))),
      h('h3', {}, 'Dil'), dubBox(list),
      toggle('Başlığı ilk saniyelerde ekrana yaz', o().headline, set('headline')),
      words || (o().dub && dubReady()) ? [toggle('Konuşmalara altyazı ekle', o().captions, set('captions', true)),
        o().captions && !(o().dub && dubReady()) && state.settings.ai.provider !== 'offline' ? h('div', { class: 'form-grid' }, field('Altyazı dili', select([['', 'Konuşulan dil'], ...LANGUAGES.filter((l) => l[0] !== o().language).map((l) => [l[0], l[1]])], o().captionLanguage, set('captionLanguage')))) : null] : h('p', { class: 'hint' }, 'Altyazı için 2. adımda “Konuşmaları da dinle”yi aç.'),
      h('p', { class: 'hint' }, `${list.length} an seçili, toplam ${clock(seconds)}. Kalite, altyazı biçimi, logo ve kanal adı Stüdyo ve Ayarlar’daki gibidir.`),
      o().output === 'one' && list.length && seconds < 60 ? h('div', { class: 'notice warn' }, 'Video bir dakikadan kısa olacak. Uzatmak için an ekle ya da anları uzat.') : null,
      h('button', { type: 'button', class: 'primary', disabled: work.busy || !list.length || !work.allowed, onClick: make }, work.busy ? 'Çalışıyor…' : 'Kısa videoyu üret'));
  }

  function paintResult() {
    dropVideos(resultPanel);
    resultPanel.hidden = !work.results.length;
    if (resultPanel.hidden) { fill(resultPanel); return; }
    const act = (method, path) => () => call(method, { path }).catch((e) => toast(e.message, 'error'));
    fill(resultPanel, h('h2', {}, work.results.length > 1 ? 'Kısa videolar hazır' : 'Kısa video hazır'),
      work.results.length === 1 && work.results[0].url ? h('video', { class: 'result-video', controls: true, src: work.results[0].url }) : null,
      work.results.map((r) => h('div', { class: 'item-row rows' },
        h('div', { class: 'row-main' }, h('b', {}, r.title), h('span', { class: 'meta' }, `${clock(r.duration)} · ${r.width}×${r.height}`)),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onClick: act('file.play', r.video.path) }, 'Oynat'), h('button', { type: 'button', class: 'small', onClick: act('file.reveal', r.folder.path) }, 'Klasörü göster')))),
      h('p', { class: 'hint' }, 'Videolar Kayıtlar bölümüne de eklendi.'));
  }

  function paint() {
    paintFile();
    paintFind();
    paintPlayer();
    paintList();
    paintMake();
    paintResult();
  }
  repaint = () => { if (root.isConnected) paint(); };
  paint();
  call('secret.list').then((k) => { keys = k; repaint(); }).catch(() => {});
  return root;
}
