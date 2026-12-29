// Müzik: videodan bağımsız, sıfırdan enstrümantal müzik ya da sözlü şarkı üretir.
import { h, fill, field, group, select, toggle, toast, clock, ago } from '../dom.js';
import { icon } from '../icons.js';
import { call } from '../native.js';
import { getBytes } from '../net.js';
import { state, save } from '../store.js';
import { parseLink } from '../sources/link.js';
import { decode, VOICE_RATE } from '../media/voice.js';
import { resample } from '../media/pcm.js';
import { STYLES, KEYS, PARTS, keyName, newSeed } from '../music/compose.js';
import { analyzeSong, nearestStyle } from '../music/listen.js';
import { LINKS, LYRIA_PRICE, SONG_LANGUAGES, VOICES, aceReady, aceConnect, caption, describeMusic, referenceClip, writeLyrics } from '../music/engines.js';
import { maker, ENGINE_NAMES } from '../music/maker.js';
import { openLink, empty } from './common.js';

const LENGTHS = [15, 30, 60, 90, 120, 180, 240, 300, 480, 600];
const MAX_SAMPLE = 200 * 1024 * 1024;
const AUDIO_LINK = /\.(mp3|wav|ogg|oga|m4a|flac|opus)$/i;
// Örneğin sesi yalnız bellekte durur, kasaya yazılmaz.
const memory = { tab: '', ace: null, install: null, sample: null, reading: '', writing: false, url: '', shown: 30, unsubscribe: null };

export function resetMusic() {
  maker.halt();
  memory.unsubscribe?.();
  Object.assign(memory, { tab: '', ace: null, install: null, sample: null, reading: '', writing: false, url: '', shown: 30, unsubscribe: null });
}

const run = (task) => Promise.resolve().then(task).catch((e) => { if (e.name !== 'AbortError') toast(e.message, 'error', 12000); });

export function musicView(app) {
  const f = () => state.songs.form;
  const persist = () => save('songs');
  const set = async (changes) => { Object.assign(f(), changes); paint(); await persist(); };
  const android = app.info.platform === 'android';
  const body = h('div', { class: 'stack' });
  const workBox = h('section', { class: 'panel music-work', 'aria-live': 'polite' });
  let keys = {};
  memory.tab ||= f().vocal ? 'vocal' : 'instrumental';

  const vocal = () => memory.tab === 'vocal';
  const engine = () => (vocal() ? f().vocalEngine : f().engine);
  const order = () => ({
    engine: engine(), vocal: vocal(), title: f().title.trim(), style: f().style, description: f().description, seconds: f().seconds,
    bpm: f().bpm, key: f().key, scale: f().scale || STYLES[f().style].scale, energy: f().energy, parts: f().parts,
    voice: f().voice, language: f().language, lyrics: vocal() ? f().lyrics.trim() : '',
  });

  async function make(seed) {
    const o = order();
    if (o.engine === 'local') o.seed = seed ?? newSeed();
    if (o.engine === 'ace') {
      if (o.vocal && !o.lyrics) throw new Error('Önce şarkının sözlerini yaz ya da “Sözleri yapay zekâ yazsın” düğmesine bas.');
      memory.install = await call('ace.status');
      if (memory.install.installed && memory.install.models) paint();
      else {
        memory.ace = await aceReady();
        paint();
        if (!memory.ace.ready) throw new Error('ACE-Step bilgisayarında bulunamadı. Yukarıdaki adımları tamamla.');
      }
      if (memory.sample?.clip) o.reference = memory.sample.clip;
    }
    if (o.engine === 'lyria' && !keys.gemini) throw new Error('Google Lyria için Ayarlar → Servisler bölümünde Gemini anahtarı gerekli.');
    await maker.make(o);
    toast(maker.result?.saved ? 'Müziğin hazır ve kaydedildi.' : 'Müziğin hazır.');
  }

  // --- Kim bestelesin ---
  const engineCard = ([id, name, price, text]) => h('button', { type: 'button', class: `choice ${engine() === id ? 'on' : ''}`, 'aria-pressed': String(engine() === id), onClick: () => run(() => set(vocal() ? { vocalEngine: id } : { engine: id })) },
    h('b', {}, name), h('span', {}, h('span', { class: `tag ${price === 'Ücretli' ? 'paid' : 'good'}` }, price)), h('span', {}, text));
  const ENGINES = [
    ['local', 'Programın bestecisi', 'Ücretsiz', 'Kurulum, anahtar ve internet istemez. Yalnız enstrümantal; saniyeler içinde hazır.'],
    ['ace', 'ACE-Step 1.5 (bilgisayarımda)', 'Ücretsiz', 'Açık kaynak yapay zekâ. Türkçe sözlü şarkı da yapar. Müzik üretirken kendisi açılır.'],
    ['site', 'ACE-Step 1.5 (internet sitesinde)', 'Ücretsiz', 'Kurulum istemez. Tarifini ve sözlerini kopyalar, üreticinin sitesini açar.'],
    ['lyria', 'Google Lyria 3.5', 'Ücretli', `Sözlü ve enstrümantal. Şarkı başına yaklaşık ${String(LYRIA_PRICE).replace('.', ',')} ABD doları; ücretsiz hakkı yok.`],
  ];

  // İndirme ana süreçte yürür; ekran yalnız durumunu izler.
  async function followInstall() {
    if (memory.following) return;
    memory.following = true;
    try {
      while (state.songs && memory.install?.install.phase) {
        await new Promise((r) => { setTimeout(r, 1000); });
        if (!state.songs) return;
        memory.install = await call('ace.status');
        const box = document.querySelector('.ace-install');
        if (box) fill(box, installLine());
      }
    } finally {
      memory.following = false;
    }
    if (memory.install?.installed && memory.install.models) toast('ACE-Step kuruldu.');
    else if (memory.install?.install.error) toast(memory.install.install.error, 'error', 12000);
    memory.repaint?.();
  }
  function installLine() {
    const i = memory.install.install;
    const gb = (x) => (x / 1e9).toFixed(1).replace('.', ',');
    return [h('span', { class: 'spinner' }), h('span', { class: 'row-main' }, { download: `ACE-Step iniyor: ${gb(i.done)} / ${gb(i.total)} GB`, verify: 'Paket doğrulanıyor', extract: 'Paket açılıyor, birkaç dakika sürebilir', models: `Modeller iniyor: ${gb(i.done)} / ${gb(i.total)} GB` }[i.phase] || 'Bitiyor'),
      i.phase === 'download' || i.phase === 'models' ? h('progress', { max: i.total, value: i.done }) : null,
      h('button', { type: 'button', class: 'ghost small', onClick: () => run(() => call('ace.installCancel')) }, 'Durdur')];
  }
  const installAce = () => run(async () => { memory.install = await call('ace.install'); paint(); await followInstall(); });
  const chooseAce = () => run(async () => { memory.install = await call('ace.choose'); paint(); if (memory.install.installed) toast('ACE-Step bulundu.'); });
  function acePanel() {
    if (memory.install?.installed && memory.install.models) {
      return h('div', { class: 'notice music-setup' },
        h('p', { class: 'ok' }, 'ACE-Step programa bağlı ✓'),
        h('p', { class: 'hint' }, '“Müziği üret”e basınca arka planda kendisi açılır (ilk şarkıda 1-2 dakika bekletir). Son müzikten 5 dakika sonra kendisi kapanır.'),
        h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'ghost small', disabled: maker.busy, onClick: chooseAce }, 'Başka klasör seç')));
    }
    if (memory.ace?.ready) return h('p', { class: 'ok' }, 'ACE-Step bağlı ve hazır ✓');
    if (memory.install?.install.phase) return h('div', { class: 'notice music-setup' }, h('div', { class: 'row ace-install' }, installLine()));
    return h('div', { class: 'notice music-setup' },
      h('b', {}, memory.install?.installed ? 'ACE-Step’in modelleri eksik' : 'ACE-Step bu bilgisayarda yok'),
      h('p', {}, 'Düğmeye bas, gerisini program yapar: indirir, kurar, müzik üretirken açar. '.concat(memory.install?.installed ? 'Yaklaşık 10 GB iner.' : 'Bir kez yaklaşık 12,5 GB iner; 22 GB boş yer gerekir.')),
      h('p', { class: 'hint' }, 'En az 4 GB bellekli NVIDIA ekran kartı önerilir. Ekran kartın uygun değilse “internet sitesinde” seçeneğini kullan. Adı benzeyen başka sitelerden indirme.'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'primary small', onClick: installAce }, 'İndir ve kur'),
        h('button', { type: 'button', class: 'small', onClick: chooseAce }, 'Bende var, klasörünü göster'),
        h('button', { type: 'button', class: 'small', onClick: () => openLink(LINKS.code) }, 'GitHub sayfası'),
        h('button', { type: 'button', class: 'small', onClick: () => openLink(LINKS.guide) }, 'Kurulum rehberi (İngilizce)'),
        h('button', { type: 'button', class: 'ghost small', onClick: () => run(async () => {
          memory.ace = await aceConnect();
          paint();
          if (memory.ace.approved && !memory.ace.ready) throw new Error('Açık bir ACE-Step bulunamadı.');
        }) }, 'Kendim açtım, bağlan')));
  }

  // --- Örnek müzik ---
  function useSample(name, about, clip = null) {
    memory.sample = { name, about, clip };
    return set({
      style: about.style || f().style, bpm: about.bpm || 0, key: Number.isInteger(about.key) ? about.key : null, scale: about.scale || '', energy: about.energy,
      description: about.description || f().description,
    });
  }
  async function hear(bytes, name) {
    let samples;
    try {
      samples = await decode(bytes);
    } catch {
      throw new Error('Bu dosyanın sesi açılamadı. MP3, WAV, M4A, OGG ya da MP4 dene.');
    }
    if (samples.length < VOICE_RATE * 5) throw new Error('Örnek en az 5 saniye olmalı.');
    const mine = analyzeSong(samples, VOICE_RATE);
    let about = { ...mine, style: nearestStyle(mine) };
    if (f().askGemini && keys.gemini) {
      status('Gemini örneği dinliyor…');
      const wav = referenceClip(samples, VOICE_RATE, 30, 16000);
      about = { ...about, ...Object.fromEntries(Object.entries(await describeMusic({ wav }, state.settings.ai)).filter(([, x]) => x !== null && x !== 0 && x !== '')) };
    }
    const clip = referenceClip(resample(samples, VOICE_RATE, 32000), 32000);
    await useSample(name, about, clip);
  }
  const status = (text) => { memory.reading = text; paint(); };
  const reading = (text, task) => run(async () => {
    if (memory.reading) return;
    status(text);
    try { await task(); toast('Örnek incelendi. Ayarlar ona göre dolduruldu.'); } finally { status(''); }
  });
  const readLink = () => reading('Bağlantı inceleniyor…', async () => {
    const link = parseLink(memory.url);
    if (link.platform === 'youtube') {
      if (!keys.gemini) throw new Error('YouTube bağlantısını dinlemek için Ayarlar → Servisler bölümüne ücretsiz Gemini anahtarı ekle. Anahtarsız yol: örneği dosya olarak ekle.');
      status('Gemini videoyu dinliyor (birkaç dakika sürebilir)…');
      return useSample('YouTube videosu', await describeMusic({ url: link.url }, state.settings.ai));
    }
    const u = new URL(link.url);
    if (!AUDIO_LINK.test(u.pathname)) throw new Error('Bu siteden ses dinlenemiyor. YouTube bağlantısı ya da .mp3, .wav ile biten bir adres yapıştır; olmuyorsa örneği dosya olarak ekle.');
    const { approved } = await call('net.approve', { url: link.url });
    if (!approved) throw new Error('Bu siteye bağlanmaya izin vermedin.');
    const { bytes } = await getBytes(link.url, { timeoutMs: 120000 });
    return hear(bytes, decodeURIComponent(u.pathname.split('/').pop()).slice(0, 80));
  });

  function samplePanel() {
    const s = memory.sample;
    return h('section', { class: 'panel' },
      h('h2', {}, 'Örneğe benzet (isteğe bağlı)'),
      h('p', { class: 'hint' }, 'Beğendiğin bir müziği ya da videoyu ver; tarzı, temposu ve havası alınır, yeni ve özgün bir müzik üretilir. Ezgisi kopyalanmaz.'),
      memory.reading ? h('div', { class: 'loading' }, h('span', { class: 'spinner' }), memory.reading) : [
        h('div', { class: 'form-grid' },
          field('Müzik ya da video dosyası', h('input', { type: 'file', accept: 'audio/*,video/*', onChange: (e) => {
            const file = e.target.files?.[0];
            if (file) reading('Örnek dinleniyor…', async () => {
              if (file.size > MAX_SAMPLE) throw new Error('Örnek dosya 200 MB’tan küçük olmalı.');
              await hear(new Uint8Array(await file.arrayBuffer()), file.name.slice(0, 80));
            });
          } })),
          h('form', { class: 'field', onSubmit: (e) => { e.preventDefault(); if (memory.url.trim()) readLink(); } },
            h('span', { class: 'field-label' }, 'ya da bağlantı'),
            h('div', { class: 'searchbar' }, h('input', { type: 'url', value: memory.url, maxLength: 1000, placeholder: 'YouTube adresi ya da .mp3 bağlantısı', 'aria-label': 'Örnek müzik bağlantısı', onInput: (e) => { memory.url = e.target.value; } }), h('button', { type: 'submit' }, 'İncele')))),
        keys.gemini ? toggle('Dosyayı Gemini de dinlesin, daha iyi anlar (30 saniyelik parça Google’a gönderilir)', f().askGemini, (x) => run(() => set({ askGemini: x }))) : null,
        s ? h('div', { class: 'item-row rows chosen' },
          h('div', { class: 'row-main' }, h('b', {}, s.name), h('span', { class: 'meta' }, [
            STYLES[s.about.style]?.name, s.about.bpm ? `yaklaşık ${s.about.bpm} vuruş/dk` : '', Number.isInteger(s.about.key) ? keyName(s.about.key, s.about.scale) : ''].filter(Boolean).join(' · ')),
          engine() === 'ace' && s.clip ? h('span', { class: 'meta' }, 'ACE-Step bu örneğin 30 saniyesini de dinleyecek.') : null),
          h('button', { type: 'button', class: 'ghost small', onClick: () => run(() => { memory.sample = null; return set({ bpm: 0, key: null, scale: '', description: '' }); }) }, 'Örneği kaldır')) : null,
      ]);
  }

  // --- Ayarlar ---
  const slider = (label, key, min, max, step, format, hint) => {
    const out = h('output', {}, format(f()[key]));
    return field(label, h('div', { class: 'range' }, h('input', { type: 'range', min, max, step, value: f()[key], onInput: (e) => { f()[key] = Number(e.target.value); out.textContent = format(f()[key]); }, onChange: () => run(persist) }), out), hint);
  };
  const text = (key, props, tag = 'input') => h(tag, { ...(tag === 'input' ? { type: 'text' } : {}), ...props, value: f()[key], onInput: (e) => { f()[key] = e.target.value; }, onChange: () => run(persist) });

  function lyricsPanel() {
    return h('section', { class: 'panel' },
      h('h2', {}, 'Sözler'),
      h('div', { class: 'form-grid' },
        field('Şarkı ne hakkında?', text('topic', { maxLength: 300, placeholder: 'Örnek: yaz akşamı, eski dostlar, İstanbul' })),
        field('Dil', select(SONG_LANGUAGES, f().language, (x) => run(() => set({ language: x })))),
        field('Ses', select(VOICES, f().voice, (x) => run(() => set({ voice: x }))))),
      h('div', { class: 'row wrap' }, h('button', { type: 'button', disabled: memory.writing, onClick: () => run(async () => {
        memory.writing = true;
        paint();
        try {
          const lyrics = await writeLyrics({ ai: state.settings.ai, topic: f().topic, style: f().style, language: f().language, seconds: f().seconds });
          f().lyrics = lyrics;
          await persist();
        } finally {
          memory.writing = false;
          paint();
        }
      }) }, memory.writing ? 'Sözler yazılıyor…' : 'Sözleri yapay zekâ yazsın'), h('span', { class: 'hint' }, 'Ayarlar’da seçtiğin senaryo yapay zekâsını kullanır.')),
      field('Şarkı sözleri', text('lyrics', { rows: 10, maxLength: 4000, placeholder: '[Verse]\nİlk bölümün sözleri…\n\n[Chorus]\nNakarat…' }, 'textarea'),
        engine() === 'lyria' ? 'Boş bırakırsan sözleri Lyria yazar.' : 'Bölümleri [Verse], [Chorus], [Bridge] satırlarıyla ayır. Yalnız kendi sözlerini ya da kullanma hakkın olanları yaz.'));
  }

  function settingsPanel() {
    const local = engine() === 'local';
    return h('section', { class: 'panel' },
      h('h2', {}, 'Nasıl bir müzik?'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Tarz' }, Object.entries(STYLES).map(([id, s]) => h('button', { type: 'button', class: `chip ${f().style === id ? 'on' : ''}`, 'aria-pressed': String(f().style === id), onClick: () => run(() => set({ style: id, scale: '' })) }, s.name))),
      h('div', { class: 'form-grid' },
        field('Süre', select(LENGTHS.map((s) => [String(s), s < 60 ? `${s} saniye` : `${String(s / 60).replace('.', ',')} dakika`]), String(f().seconds), (x) => run(() => set({ seconds: Number(x) }))), engine() === 'lyria' ? 'Lyria süreyi yaklaşık tutturur; uzun sürelerde kısa kalabilir.' : ''),
        field('Ad', text('title', { maxLength: 60, placeholder: 'Boş bırakırsan tarzın adı yazılır' })),
        local ? slider('Canlılık', 'energy', 0, 100, 5, (x) => `%${x}`) : null),
      local ? null : field('Eklemek istediklerin', text('description', { rows: 2, maxLength: 500, placeholder: 'Örnek: hüzünlü başlasın, sonra ney ve keman girsin' }, 'textarea'), 'İngilizce yazarsan yapay zekâ daha iyi anlar. Sanatçı ya da şarkı adı yazma.'),
      h('details', { open: f().advanced, onToggle: (e) => { if (f().advanced !== e.target.open) { f().advanced = e.target.open; run(persist); } } }, h('summary', {}, 'Ayrıntılı ayarlar'),
        h('div', { class: 'form-grid music-more' },
          field('Tempo', select([['0', 'Kendisi seçsin'], ...[...new Set([60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, f().bpm].filter(Boolean))].sort((a, b) => a - b).map((x) => [String(x), `${x} vuruş/dakika`])], String(f().bpm || 0), (x) => run(() => set({ bpm: Number(x) })))),
          field('Ton', select([['', 'Kendisi seçsin'], ...KEYS.map((k, i) => [String(i), k])], Number.isInteger(f().key) ? String(f().key) : '', (x) => run(() => set({ key: x === '' ? null : Number(x) })))),
          field('Gam', select([['', 'Tarza uygun'], ['major', 'Majör (parlak)'], ['minor', 'Minör (hüzünlü)'], ['hicaz', 'Hicaz']].filter(([k]) => local || k !== 'hicaz'), f().scale, (x) => run(() => set({ scale: x }))))),
        local ? group('Çalgılar', h('div', { class: 'row wrap' }, PARTS.map(([id, name]) => toggle(name, f().parts[id], (x) => { f().parts[id] = x; run(persist); })))) : null));
  }

  function makePanel() {
    if (engine() === 'site') {
      return h('section', { class: 'panel' }, h('h2', {}, 'Sitede üret'),
        h('p', {}, 'Düğme, tarifini ve sözlerini kopyalar ve acemusic.ai sitesini açar. Orada ACE-Step 1.5 modelini seçip yapıştır; şarkıyı siteden indir.'),
        h('p', { class: 'hint' }, 'Site, ACE-Step 1.5 ile üretimi ücretsiz ve sınırsız olarak duyuruyor (29 Aralık 2026). Diğer modellerinin sınırı vardır; ücret isteyen bir ekran gelirse modeli kontrol et.'),
        h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'primary large', onClick: () => run(async () => {
          const o = order();
          await navigator.clipboard.writeText([caption(o), ...(o.lyrics ? ['', o.lyrics] : [])].join('\n'));
          toast('Tarif kopyalandı.');
          openLink(LINKS.site);
        }) }, 'Kopyala ve siteyi aç')));
    }
    const label = engine() === 'lyria' ? `Müziği üret (yaklaşık ${String(LYRIA_PRICE).replace('.', ',')} $)` : 'Müziği üret';
    return h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'primary large', disabled: maker.busy, onClick: () => run(() => make()) }, label),
      h('span', { class: 'hint' }, 'Video üretimiyle aynı anda çalışabilir.'));
  }

  // --- Üretim ve sonuç ---
  let player = null;
  let shownUrl = '';
  function paintWork() {
    const r = maker.result;
    workBox.hidden = !maker.busy && !r;
    if (workBox.hidden) return;
    if (r && shownUrl !== r.url) {
      shownUrl = r.url;
      player = h('audio', { controls: true, src: r.url, 'aria-label': r.title });
    }
    fill(workBox,
      maker.busy ? h('div', { class: 'row' }, h('span', { class: 'spinner' }), h('span', { class: 'row-main' }, maker.step), maker.progress === null ? null : h('progress', { max: 1, value: maker.progress }), maker.paid ? null : h('button', { type: 'button', class: 'ghost small', onClick: () => maker.cancel() }, 'İptal')) : null,
      r && !maker.busy ? [
        h('div', { class: 'row' }, h('div', { class: 'row-main' }, h('b', {}, r.title), h('span', { class: 'meta' }, [clock(r.seconds), r.bpm ? `${r.bpm} vuruş/dk` : '', Number.isInteger(r.key) ? keyName(r.key, r.scale || 'minor') : '', ENGINE_NAMES[r.engine]].filter(Boolean).join(' · '))),
          h('button', { type: 'button', class: 'ghost small', 'aria-label': 'Çaları kapat', onClick: () => run(async () => {
            if (!r.saved && !(await call('ui.confirm', { message: 'Bu müzik kaydedilmedi. Yine de kapatılsın mı?' })).ok) return;
            maker.clear();
            paintWork();
          }) }, '✕')),
        player,
        h('div', { class: 'row wrap' },
          r.saved ? h('button', { type: 'button', class: 'small', onClick: () => run(() => call(android ? 'file.share' : 'file.reveal', { path: android ? r.saved.path : r.saved.folder })) }, android ? 'Paylaş' : 'Klasörde göster')
            : h('button', { type: 'button', class: 'primary small', disabled: r.saving, onClick: () => run(async () => { const saving = maker.save(); paintWork(); await saving; toast('Müzik kaydedildi.'); }) }, r.saving ? 'Kaydediliyor…' : 'Kaydet'),
          r.engine === 'local' ? h('button', { type: 'button', class: 'small', onClick: () => run(() => make()) }, 'Başka bir beste dene') : null,
          r.engine === 'local' ? h('button', { type: 'button', class: 'ghost small', title: 'Aynı bestede yalnız değiştirdiğin ayarlar uygulanır', onClick: () => run(() => make(r.seed)) }, 'Bu besteyi yeni ayarlarla çal') : null),
        r.lyrics ? h('details', {}, h('summary', {}, 'Sözler'), h('pre', { class: 'link-analysis' }, r.lyrics)) : null,
      ] : null);
  }

  // --- Üretilenler ---
  function songs() {
    const { list } = state.songs;
    if (!list.length) return empty('Henüz müzik yok', 'Ürettiğin ve kaydettiğin müzikler burada listelenir.');
    return [
      h('div', { class: 'item-list' }, list.slice(0, memory.shown).map((s) => h('article', { class: 'record' }, h('div', { class: 'record-head' },
        h('button', { type: 'button', class: 'play', 'aria-label': `Oynat: ${s.title}`, title: 'Oynat', onClick: () => run(() => call('file.play', { path: s.path })) }, '▶'),
        h('div', { class: 'row-main' }, h('h3', {}, s.title), h('span', { class: 'meta' }, [clock(s.seconds), s.vocal ? 'Sözlü' : 'Enstrümantal', STYLES[s.style]?.name, ENGINE_NAMES[s.engine], ago(s.at)].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: 'small', onClick: () => run(() => call(android ? 'file.share' : 'file.reveal', { path: android ? s.path : s.folder })) }, android ? 'Paylaş' : 'Klasörde göster'),
        h('button', { type: 'button', class: 'small', onClick: () => run(async () => {
          const o = s.order || {};
          memory.tab = s.vocal ? 'vocal' : 'instrumental';
          memory.sample = null;
          await set({
            title: o.title || '', style: STYLES[o.style] ? o.style : 'lofi', description: o.description || '', seconds: o.seconds || 60, bpm: o.bpm || 0, key: Number.isInteger(o.key) ? o.key : null, scale: o.scale || '',
            energy: o.energy ?? 60, parts: { ...f().parts, ...o.parts }, voice: o.voice || '', language: o.language || 'tr', lyrics: s.lyrics || '', [s.vocal ? 'vocalEngine' : 'engine']: s.engine,
          });
          app.go('music');
        }) }, 'Ayarlarını aç'),
        h('button', { type: 'button', class: 'ghost small danger', onClick: () => run(async () => {
          const { exists } = await call('file.exists', { path: s.folder });
          if (exists ? !(await call('file.trash', { path: s.folder })).ok : !(await call('ui.confirm', { message: 'Dosyası bulunamayan bu kayıt listeden silinsin mi?' })).ok) return;
          state.songs.list = state.songs.list.filter((x) => x !== s);
          await persist();
          paint();
        }) }, 'Sil'))))),
      list.length > memory.shown ? h('button', { type: 'button', class: 'more', onClick: () => { memory.shown += 30; paint(); } }, 'Daha fazla göster') : null,
    ];
  }

  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  function paint() {
    if (!state.songs) return;
    fill(tabs, [['instrumental', 'Enstrümantal müzik'], ['vocal', 'Sözlü şarkı'], ['list', `Müziklerim${state.songs.list.length ? ` (${state.songs.list.length})` : ''}`]].map(([id, name]) => h('button', {
      type: 'button', role: 'tab', class: memory.tab === id ? 'on' : '', 'aria-selected': String(memory.tab === id),
      onClick: () => run(async () => { memory.tab = id; if (id !== 'list') f().vocal = id === 'vocal'; paint(); await persist(); }),
    }, name)));
    if (memory.tab === 'list') fill(body, songs());
    else {
      fill(body,
        h('section', { class: 'panel' }, h('h2', {}, 'Kim bestelesin?'),
          h('div', { class: 'choices' }, ENGINES.filter(([id]) => !(vocal() && id === 'local') && !(android && id === 'ace')).map(engineCard)),
          engine() === 'ace' ? acePanel() : null,
          engine() === 'lyria' && !keys.gemini ? h('div', { class: 'notice warn row wrap' }, h('span', { class: 'row-main' }, 'Bunun için faturalandırması açık bir Gemini anahtarı gerekli.'), h('button', { type: 'button', class: 'small', onClick: () => app.go('settings') }, 'Ayarlar')) : null),
        settingsPanel(), vocal() ? lyricsPanel() : null, samplePanel(), makePanel());
    }
    paintWork();
  }

  memory.unsubscribe?.();
  memory.unsubscribe = maker.subscribe(() => {
    if (!state.songs) return;
    // Yalnız ilerleme değişince bütün ekran yeniden çizilmez; yazılan metin ve odak korunur.
    paintWork();
    for (const b of body.querySelectorAll('button.primary.large')) b.disabled = maker.busy && engine() !== 'site';
    if (memory.tab === 'list' && !maker.busy) paint();
  });
  memory.repaint = paint;
  paint();
  call('secret.list').then((x) => { keys = x; paint(); }).catch(() => {});
  if (!android) Promise.all([call('ace.status'), aceReady()]).then(([install, ace]) => { Object.assign(memory, { install, ace }); if (engine() === 'ace') paint(); if (install.install.phase) run(followInstall); }).catch(() => {});

  return h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('div', {}, h('h1', {}, 'Müzik'), h('p', { class: 'hint' }, 'Sıfırdan müzik üret. Videolardan bağımsız çalışır.')), icon('music', 30)),
    tabs, body, workBox);
}
