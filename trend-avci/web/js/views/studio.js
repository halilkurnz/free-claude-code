// Stüdyo: konu -> senaryo -> görünüm ve ses -> ses/altyazı eşleme -> video.
import { h, clear, field, select, toast, clock, fill } from '../dom.js';
import { call, ANDROID } from '../native.js';
import { state, save } from '../store.js';
import { jobs } from '../jobs.js';
import { makeScript } from '../ai/make.js';
import { providerLabel } from '../ai/providers.js';
import { ideasBox } from './library.js';
import { LONG_MINUTES } from '../ai/long.js';
import { MAX_SCENES, countWords, draft, metaText, needsEditing, languageInfo } from '../ai/script.js';
import { produce, saveText, baseName } from '../media/produce.js';
import { recordButton } from '../media/recorder.js';
import { playSamples, stopPlayback } from '../media/play.js';
import { decode, VOICE_RATE } from '../media/voice.js';
import { recordProduced } from '../auto/engine.js';
import { searchTools, rememberSearch } from './searchbox.js';
import { lookPanel } from './studio-look.js';
import { syncPanel } from './studio-sync.js';
import { myVoicePanel } from './studio-myvoice.js';

const empty = () => ({
  topic: '', mode: 'original', item: null, script: null, recordings: [], own: [], prepared: null, result: null,
  writing: null, autoWrite: false, open: new Set([0]), step: 0,
});
let studio = empty();
let repaint = () => {};
let panels = [];
let page = 'video';

function closePanels() {
  for (const p of panels) p.close();
  panels = [];
  stopPlayback();
}

export function resetStudio() {
  closePanels();
  studio.writing?.abort();
  if (studio.result?.url) URL.revokeObjectURL(studio.result.url);
  studio = empty();
  repaint = () => {};
}

export function openStudio({ topic = '', item = null, mode = 'original', write = false, script = null }) {
  resetStudio();
  page = 'video';
  Object.assign(studio, { topic: topic || item?.title || '', item, mode, autoWrite: write, script: script && structuredClone(script), step: script ? 1 : 0 });
}

export function studioView(app) {
  closePanels();
  const root = h('div', { class: 'view studio' });
  const scriptBox = h('section', { class: 'panel', hidden: true });
  const resultBox = h('section', { class: 'panel', hidden: true });

  const v = () => state.settings.video;
  const sync = syncPanel({ studio });
  const look = lookPanel({
    studio,
    onChange: (kind) => {
      if (kind === 'language') updateTotal();
      if (kind === 'engine') paintScript();
      sync.refresh();
    },
    onMyVoice: () => showPage('voice'),
  });
  panels = [sync, look];
  const voicePage = myVoicePanel({
    onUse: () => {
      look.rebuild();
      paintScript();
      sync.refresh();
    },
  });

  // --- Adım 1: konu ---
  const topicInput = h('input', {
    type: 'text', value: studio.topic, maxLength: 200, placeholder: 'Videonun konusu', 'aria-label': 'Videonun konusu',
    onInput: (e) => { studio.topic = e.target.value; studio.item = null; },
  });
  const tools = searchTools({ input: topicInput, key: 'studio' });
  const writeButton = h('button', { class: 'primary', type: 'submit' }, 'Senaryo yaz');
  const lengthBox = h('div', { class: 'form-grid' });

  function paintLength() {
    const range = () => {
      const out = h('output', {}, clock(v().seconds));
      return h('div', { class: 'range' }, h('input', {
        type: 'range', min: 62, max: 180, step: 1, value: v().seconds,
        onInput: (e) => { v().seconds = Number(e.target.value); out.textContent = clock(v().seconds); },
        onChange: () => save('settings'),
      }), out);
    };
    fill(lengthBox,
      field('Video uzunluğu', select([['0', 'Kısa video (1–3 dakika)'], ...LONG_MINUTES.map((m) => [String(m), `Uzun video: yaklaşık ${m} dakika`])], String(v().longMinutes), async (x) => {
        v().longMinutes = Number(x);
        if (v().longMinutes > 0 && v().format === '9:16') {
          v().format = '16:9';
          toast('Uzun video için biçim yatay 16:9 yapıldı. “Görünüm” bölümünden değiştirebilirsin.');
        }
        await save('settings');
        paintLength();
        look.rebuild();
      }), v().longMinutes > 0 ? 'Senaryo bölüm bölüm yazılır. Ücretsiz sınıra takılırsa bekler; tekrar basarsan kaldığı yerden sürer.' : ''),
      v().longMinutes > 0 ? null : field('Hedef süre', range()));
  }

  const topicForm = h('form', { class: 'panel', onSubmit: (e) => { e.preventDefault(); write(); } },
    h('h2', {}, '1. Konu'),
    h('div', { class: 'search-line' }, topicInput, tools.buttons),
    tools.panel,
    lengthBox,
    h('div', { class: 'row wrap' },
      select([['original', 'Özgün: farklı bir anlatım ve hikâye'], ['similar', 'Benzer: aynı konu, yeni cümleler']], studio.mode, (m) => { studio.mode = m; }, { 'aria-label': 'Senaryo türü' }),
      writeButton,
      h('button', {
        type: 'button',
        onClick: () => {
          if (!studio.topic.trim()) return topicInput.focus();
          setScript(draft(studio.topic.trim()));
          paintScript();
          return showStep(1);
        },
      }, 'Boş taslak')),
    studio.item?.url ? h('p', { class: 'hint' }, `Esin kaynağı: ${studio.item.title}`) : null,
    h('p', { class: 'hint' }, `Yazan: ${providerLabel(state.settings.ai)} · Ayarlar’dan değiştirilebilir.`));

  function setScript(script) {
    studio.script = script;
    studio.recordings = [];
    studio.prepared = null;
    studio.open = new Set([0]);
    sync.refresh();
    look.refresh();
  }

  const writingStatus = h('div', { class: 'loading' });
  function paintWriting(label = 'Senaryo yazılıyor…') {
    scriptBox.hidden = false;
    writingStatus.textContent = label;
    fill(scriptBox, writingStatus, h('button', { type: 'button', class: 'ghost small', onClick: () => studio.writing?.abort(new DOMException('İptal edildi', 'AbortError')) }, 'Vazgeç'));
  }

  async function write() {
    if (!studio.topic.trim()) return topicInput.focus();
    if (studio.writing) return undefined;
    const current = studio;
    const controller = new AbortController();
    current.writing = controller;
    writeButton.disabled = true;
    rememberSearch('studio', current.topic).catch(() => {});
    paintWriting();
    showStep(1);
    try {
      const script = await makeScript({
        item: current.item, topic: current.topic, mode: current.mode, signal: controller.signal,
        onProgress: (label, p) => { writingStatus.textContent = `${label}… %${Math.round(p * 100)}`; },
        onWait: (s) => { writingStatus.textContent = `Ücretsiz dakikalık sınır: ${s} saniye bekleniyor…`; },
      });
      if (current !== studio || controller.signal.aborted) return undefined;
      setScript(script);
    } catch (err) {
      if (err.name !== 'AbortError') toast(err.message, 'error', 12000);
    } finally {
      current.writing = null;
      writeButton.disabled = false;
      repaint();
      if (current === studio && !current.script) showStep(0);
    }
    return undefined;
  }

  // --- Adım 2: senaryo ---
  const totalInfo = h('p', { class: 'hint' });
  function updateTotal() {
    if (!studio.script) return;
    const words = studio.script.scenes.reduce((n, s) => n + countWords(s.narration, v().language), 0);
    const seconds = words / languageInfo(v().language)[3];
    const short = seconds < 62 ? ' — bir dakikayı geçmesi için biraz daha metin ekle' : '';
    totalInfo.textContent = `${studio.script.scenes.length} sahne · ${words} sözcük · yaklaşık ${clock(seconds)}${short}`;
  }

  const input = (object, key, props = {}) => h('input', { type: 'text', value: object[key], ...props, onInput: (e) => { object[key] = e.target.value; } });

  function recordControls(index) {
    const status = h('span', { class: 'hint' }, studio.recordings[index] ? 'Kayıt hazır ✓' : 'Kayıt yok');
    return h('div', { class: 'row wrap' },
      recordButton({
        label: studio.recordings[index] ? 'Yeniden kaydet' : '🎤 Bu sahneyi oku', maxSeconds: 120,
        onRecorded: (blob) => {
          studio.recordings[index] = blob;
          status.textContent = 'Kayıt hazır ✓';
          sync.check();
        },
        onError: (e) => toast(e.message, 'error'),
      }),
      h('button', {
        type: 'button', class: 'small',
        onClick: async () => {
          if (!studio.recordings[index]) return toast('Bu sahnede henüz kayıt yok.');
          try {
            playSamples(await decode(new Uint8Array(await studio.recordings[index].arrayBuffer())), VOICE_RATE);
          } catch (e) {
            toast(e.message, 'error');
          }
          return undefined;
        },
      }, 'Dinle'),
      status);
  }

  function removeScene(i) {
    const { scenes } = studio.script;
    if (scenes.length < 2) return;
    const [gone] = scenes.splice(i, 1);
    if (gone.chapter && scenes[i] && !scenes[i].chapter) scenes[i].chapter = gone.chapter;
    studio.recordings.splice(i, 1);
    paintScript();
    sync.refresh();
  }

  const sceneCard = (scene, i) => h('div', { class: 'scene' },
    h('div', { class: 'scene-head' },
      h('b', {}, `Sahne ${i + 1}`),
      h('button', { class: 'ghost small', type: 'button', onClick: () => removeScene(i) }, 'Sil')),
    h('textarea', {
      rows: 3, value: scene.narration, maxLength: 700, 'aria-label': `Sahne ${i + 1} metni`,
      onInput: (e) => { scene.narration = e.target.value; updateTotal(); sync.check(); },
    }),
    h('div', { class: 'two' },
      field('Ekrandaki kısa ifade', input(scene, 'caption', { maxLength: 60 })),
      field('Görsel arama sözcükleri (İngilizce)', input(scene, 'visual', { maxLength: 80 }))),
    v().voiceEngine === 'record' ? recordControls(i) : null);

  // Uzun senaryoda sahneler bölümlere ayrılır; yalnızca açık bölüm çizilir.
  function sceneList(script) {
    const chapters = [];
    script.scenes.forEach((s, i) => {
      if (s.chapter || !chapters.length) chapters.push({ title: s.chapter || '', items: [] });
      chapters[chapters.length - 1].items.push(i);
    });
    if (chapters.length < 2) return h('div', { class: 'scenes' }, script.scenes.map(sceneCard));
    return h('div', { class: 'scenes' }, chapters.map((c, k) => {
      const inner = h('div', { class: 'scenes' });
      const paintInner = () => fill(inner, c.items.map((i) => sceneCard(script.scenes[i], i)));
      const details = h('details', {
        class: 'chapter', open: studio.open.has(k),
        onToggle: () => {
          if (details.open) {
            studio.open.add(k);
            paintInner();
          } else {
            studio.open.delete(k);
            clear(inner);
          }
        },
      }, h('summary', {}, `Bölüm ${k + 1}: ${c.title || 'Giriş'} (${c.items.length} sahne)`), inner);
      if (studio.open.has(k)) paintInner();
      return details;
    }));
  }

  function paintScript() {
    if (studio.writing) return paintWriting(writingStatus.textContent || undefined);
    paintSteps();
    const script = studio.script;
    scriptBox.hidden = !script;
    clear(scriptBox);
    if (!script) return undefined;

    fill(scriptBox,
      h('h2', {}, '2. Senaryo'),
      needsEditing(script) ? h('div', { class: 'notice warn' }, '[… …] ile gösterilen yerleri kendi cümlelerinle doldur.') : null,
      field('Başlık', input(script, 'title', { maxLength: 100 })),
      script.titles.length ? h('div', { class: 'chips' }, script.titles.map((t) => h('button', { type: 'button', class: 'chip', onClick: () => { script.title = t; paintScript(); } }, t))) : null,
      sceneList(script),
      h('button', {
        type: 'button',
        onClick: () => {
          if (script.scenes.length >= MAX_SCENES) return;
          script.scenes.push({ narration: '', caption: '', visual: studio.topic });
          paintScript();
          sync.refresh();
        },
      }, 'Sahne ekle'),
      totalInfo,
      h('details', {}, h('summary', {}, 'Açıklama, etiket ve kapak yazısı'),
        field('Açıklama', h('textarea', { rows: 4, value: script.description, onInput: (e) => { script.description = e.target.value; } })),
        field('Etiketler (virgülle)', h('input', { type: 'text', value: script.tags.join(', '), onInput: (e) => { script.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); } })),
        field('Hashtag’ler (boşlukla)', h('input', { type: 'text', value: script.hashtags.join(' '), onInput: (e) => { script.hashtags = e.target.value.split(/\s+/).filter(Boolean); } })),
        field('Kapak yazısı', input(script, 'thumbnailText', { maxLength: 60 })),
        field('Sabitlenecek yorum', input(script, 'pinnedComment', { maxLength: 300 }))),
      h('button', {
        type: 'button', class: 'ghost',
        onClick: async () => {
          try {
            const file = await saveText(`${baseName(script.title)} senaryo.txt`, metaText({ script, sourceUrl: studio.item?.url, videoName: '(henüz video yok)', language: v().language }));
            toast(`Metin kaydedildi: ${file.name}`);
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      }, 'Yalnızca metin dosyasını kaydet'));
    updateTotal();
    return undefined;
  }

  // --- Adım 5: üretim ---
  const produceButton = h('button', { class: 'primary large', type: 'button', onClick: start }, 'Videoyu üret');

  async function start() {
    const current = studio;
    if (!current.script) return toast('Önce senaryo yaz veya boş taslak aç.', 'error');
    if (current.script.scenes.some((s) => !s.narration.trim())) return toast('Boş sahne var: metin yaz veya sahneyi sil.', 'error');
    if (document.querySelector('button.recording')) return toast('Önce ses kaydını bitir.', 'error');
    stopPlayback();
    produceButton.disabled = true;
    if (jobs.busy) toast('Sıraya alındı; önceki iş bitince başlayacak.');
    const script = structuredClone(current.script);
    const settings = structuredClone(state.settings);
    try {
      const result = await jobs.run(`Video: ${script.title}`, (ctx) => produce({
        script, settings, prepared: current.prepared, sourceUrl: current.item?.url || '', recordings: current.recordings, own: current.own, ...ctx,
      }));
      current.prepared = result.prepared;
      if (current.result?.url) URL.revokeObjectURL(current.result.url);
      current.result = { ...result, url: result.blob ? URL.createObjectURL(result.blob) : '', blob: null, prepared: null };
      const saved = recordProduced({ title: script.title, result, sourceUrl: current.item?.url, script });
      current.result.record = saved;
      await save('library');
      toast(`Video hazır: ${result.video.name}`);
      repaint();
    } catch (err) {
      toast(err.name === 'AbortError' ? 'Üretim iptal edildi.' : err.message, err.name === 'AbortError' ? 'info' : 'error', 12000);
    } finally {
      produceButton.disabled = false;
    }
    return undefined;
  }

  function paintResult() {
    const r = studio.result;
    resultBox.hidden = !r;
    clear(resultBox);
    if (!r) return;
    const android = app.info.platform === 'android';
    const openButton = (file, label) => h('button', {
      type: 'button',
      onClick: () => call(android ? 'file.share' : 'file.reveal', { path: file.path }).catch((e) => toast(e.message, 'error')),
    }, label);
    fill(resultBox,
      h('h2', {}, 'Video hazır'),
      r.warnings.map((w) => h('div', { class: 'notice warn' }, w)),
      r.url ? h('video', { controls: true, src: r.url, class: 'result-video' })
        : h('p', { class: 'hint' }, 'Uzun video doğrudan dosyaya yazıldı; klasörden açıp izleyebilirsin.'),
      h('p', { class: 'hint' }, `${r.width}×${r.height} · ${clock(r.duration)} · ${r.video.name}`),
      h('p', { class: 'hint' }, `Hepsi “${r.folder.name}” klasöründe: video, paylaşım metni (${r.text.name}) ve altyazı (${r.srt.name}).`
        + (r.extraSubtitles.length ? ` Diğer diller: ${r.extraSubtitles.map((f) => f.name).join(', ')}.` : '')),
      h('div', { class: 'row wrap' },
        android ? [openButton(r.video, 'Videoyu paylaş'), openButton(r.text, 'Metni paylaş'), openButton(r.srt, 'Altyazıyı paylaş')] : [openButton(r.folder, 'Klasörü göster'), h('button', { type: 'button', onClick: () => call('file.play', { path: r.video.path }).catch((e) => toast(e.message, 'error')) }, 'Videoyu oynat')],
        h('button', { type: 'button', class: 'ghost', onClick: () => { resetStudio(); app.go('studio'); } }, 'Yeni videoya başla')),
      r.record ? [h('h3', {}, 'Bundan sonra ne yapabilirsin?'), ideasBox({ id: r.record.id, title: r.record.title, tags: r.record.tags, app })] : null);
  }

  repaint = () => {
    if (!root.isConnected) return;
    paintScript();
    paintResult();
    sync.refresh();
  };

  // --- Üst sekmeler ve adım çubuğu ---
  const videoPage = h('div', { class: 'studio-page' });
  const pageTabs = h('div', { class: 'tabs studio-tabs', role: 'tablist' }, [['video', 'Video hazırla'], ['voice', 'Kendi sesim']].map(([key, label]) => h('button', {
    type: 'button', role: 'tab', dataset: { page: key }, onClick: () => showPage(key),
  }, label)));
  const settingsNote = h('p', { class: 'hint' });
  const resultOrProduce = h('section', { class: 'panel' }, h('h2', {}, '5. Üret'), settingsNote,
    h('p', { class: 'hint' }, ANDROID ? 'Video telefonunda oluşturulur; telefonun hızına göre birkaç dakika ya da daha uzun sürebilir. Bitene kadar uygulamayı açık tut, başka uygulamaya geçme.' : 'Video bilgisayarında oluşturulur; birkaç dakika sürebilir. Bu sırada diğer ekranları kullanabilirsin.'), produceButton);

  // Her adım kendi sayfasında: ekranda yalnız o an gerekenler görünür.
  const STEPS = [['Konu', [topicForm]], ['Senaryo', [scriptBox]], ['Görünüm ve ses', [look.element]], ['Altyazı eşleme', [sync.element]], ['Üret', [resultOrProduce, resultBox]]];
  const pages = STEPS.map(([, items]) => h('div', { class: 'stack' }, items));
  const stepBar = h('nav', { class: 'steps', 'aria-label': 'Adımlar' }, STEPS.map(([label], i) => h('button', { type: 'button', class: 'step', onClick: () => showStep(i) }, h('span', { class: 'step-no' }, String(i + 1)), label)));
  const back = h('button', { type: 'button', class: 'ghost', onClick: () => showStep(studio.step - 1) }, '← Geri');
  const next = h('button', { type: 'button', class: 'primary', onClick: () => showStep(studio.step + 1) });
  const skipToEnd = h('button', { type: 'button', class: 'ghost', onClick: () => showStep(4) }, 'Ayarlar uygun, üretime geç');
  const ready = () => Boolean(studio.script || studio.writing);

  function paintSteps() {
    const at = studio.step;
    pages.forEach((p, i) => { p.hidden = i !== at; });
    [...stepBar.children].forEach((b, i) => {
      b.classList.toggle('on', i === at);
      b.classList.toggle('done', i < at);
      b.disabled = i > 0 && !ready();
      if (i === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    back.hidden = at === 0;
    next.hidden = at === 0 || at === STEPS.length - 1;
    next.disabled = !studio.script;
    next.textContent = at < STEPS.length - 1 ? `Devam: ${STEPS[at + 1][0]} →` : '';
    skipToEnd.hidden = at !== 1 || !studio.script;
    if (at === 4) settingsNote.textContent = look.summary();
  }

  function showStep(i) {
    if (i > 0 && !ready()) return toast('Önce konu yazıp senaryo oluştur ya da boş taslak aç.');
    stopPlayback();
    studio.step = i;
    paintSteps();
    root.closest('.main')?.scrollTo({ top: 0 });
    if (i === 2) look.refresh();
    return undefined;
  }
  videoPage.append(stepBar, ...pages, h('div', { class: 'step-nav' }, back, h('span', { class: 'grow' }), skipToEnd, next));

  function showPage(key) {
    page = key;
    stopPlayback();
    for (const b of pageTabs.children) {
      const on = b.dataset.page === key;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }
    videoPage.hidden = key !== 'video';
    voicePage.element.hidden = key !== 'voice';
    if (key === 'voice') voicePage.refresh();
  }

  paintLength();
  paintScript();
  paintResult();
  paintSteps();
  showPage(page);
  root.append(
    h('header', { class: 'view-head' }, h('h1', {}, 'Stüdyo'),
      h('button', { class: 'ghost small', onClick: () => { resetStudio(); app.go('studio'); } }, 'Yeni video')),
    pageTabs, videoPage, voicePage.element);

  if (studio.autoWrite) {
    studio.autoWrite = false;
    queueMicrotask(write);
  }
  return root;
}
