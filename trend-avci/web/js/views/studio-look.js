// Stüdyo 3. adım: görünüm ve ses. Sekmeler ve sürüklenebilir canlı önizleme.
import { h, fill, clear, field, select, toggle, toast, clock, colorPicker, group } from '../dom.js';
import { state, save } from '../store.js';
import { bytesToBase64 } from '../net.js';
import { LANGUAGES, DIALECTS, languageInfo } from '../ai/script.js';
import { VOICE_RATE, deviceVoices, voicesFor, narrate } from '../media/voice.js';
import { CLOUD, cloudVoices, estimate, hasSpeed } from '../media/cloud-voice.js';
import { call } from '../native.js';
import { dimensions, createRenderer, wordsPerLine, CAPTION_FONTS, CAPTION_STYLES } from '../media/render.js';
import { generated, decodeImage, VISUAL_SOURCES } from '../media/visuals.js';
import { agentsFor } from '../ai/agents.js';
import { AZURE_REGIONS, forgetVoices } from '../media/cloud-voice.js';
import { MUSIC_STYLES } from '../media/audio.js';
import { saveTemplate, applyTemplate, removeTemplate } from '../templates.js';
import { musicTab } from './studio-music.js';
import { stillFrame } from '../media/clips.js';
import { makeLines } from '../media/align.js';
import { decodeLogo } from '../media/produce.js';
import { playButton } from './play-button.js';
import { hasRecordings } from '../ai/voiceclone.js';
import { confirmCloneConsent } from './studio-voice.js';

const TABS = [['visuals', 'Görseller'], ['voice', 'Ses'], ['music', 'Müzik'], ['captions', 'Altyazı'], ['video', 'Biçim'], ['logo', 'Filigran']];
const MAX_OWN = 40;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const percent = (x) => `%${x}`;
let openTab = 'visuals';
const VOICE_NAMES = { native: 'Cihaz sesi', clone: 'Kendi sesinin kopyası', record: 'Kendi okuman', none: 'Sessiz' };

export async function resizeLogo(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Filigran için PNG, JPG veya WEBP dosyası seç.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return `data:image/png;base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

export function lookPanel({ studio, onChange, onMyVoice }) {
  const v = () => state.settings.video;
  const brand = () => state.settings.brand;
  const body = h('div', { class: 'look-body' });
  const canvas = h('canvas', { class: 'preview preview-canvas', width: 2, height: 2 });
  const panel = h('section', { class: 'panel' });

  const persist = async (kind = 'look') => {
    await save('settings');
    paintPreview();
    onChange(kind);
  };
  const set = (key, value, kind) => { v()[key] = value; return persist(kind); };

  const range = (object, key, min, max, step, format, kind = 'look') => {
    const out = h('output', {}, format(object()[key]));
    return h('div', { class: 'range' }, h('input', {
      type: 'range', min, max, step, value: object()[key],
      onInput: (e) => { object()[key] = Number(e.target.value); out.textContent = format(object()[key]); paintPreview(); },
      onChange: () => persist(kind),
    }), out);
  };
  const pickSetting = (options, key, kind, after) => select(options, String(v()[key]), async (x) => {
    await set(key, typeof v()[key] === 'number' ? Number(x) : x, kind);
    after?.();
  });

  // --- Önizleme ---
  let token = 0;
  let boxes = null;
  let drawer = null;
  let animation = 0;
  let background = null; // { key, bitmap }
  let logo = null; // { url, bitmap }

  async function backgroundBitmap(width, height) {
    const own = v().visuals === 'own' ? studio.own[0] : null;
    const seed = studio.script?.scenes[0]?.visual || studio.topic || 'preview';
    const key = own ? `own|${own.name}|${own.size}` : `${seed}|${width}x${height}`;
    if (background?.key !== key) {
      let bitmap;
      try {
        if (own) bitmap = own.type.startsWith('image/') ? await decodeImage(own) : await stillFrame(own, 1);
      } catch {
        bitmap = null;
      }
      bitmap ||= await generated(seed, width, height);
      background?.bitmap.close?.();
      background = { key, bitmap };
    }
    return background.bitmap;
  }

  async function logoBitmap() {
    const url = brand().logo;
    if (!url) return null;
    if (logo?.url !== url) logo = { url, bitmap: await decodeLogo(url) };
    return logo.bitmap;
  }

  function sampleScene(portrait) {
    const source = studio.script?.scenes[0]?.narration || 'Altyazı bu biçimde görünecek. Rengini, yerini ve boyutunu buradan seçebilirsin.';
    const text = source.split(/\s+/).slice(0, 14).join(' ');
    const cues = makeLines(text, [], 4.5, v().language, portrait, wordsPerLine(v()));
    const translated = studio.prepared?.subs[v().subLanguage]?.[0]?.[0];
    cues.forEach((c, i) => {
      c.sub = v().subLanguage ? (i === 0 && translated) || `(${languageInfo(v().subLanguage)[1]} çevirisi burada görünecek)` : '';
    });
    return { start: 0, voiceEnd: 4.5, end: 5, narration: text, cues };
  }

  async function build() {
    const { width, height } = dimensions(v().format, v().quality);
    const scale = Math.min(1, 640 / Math.max(width, height));
    const size = dimensions(v().format, v().quality, scale);
    const [image, mark] = [await backgroundBitmap(size.width, size.height), await logoBitmap()];
    const scene = sampleScene(size.height > size.width);
    scene.visual = { kind: 'image', open: () => createImageBitmap(image) };
    const style = { ...v(), captionOffset: 0 };
    const draw = createRenderer({
      ...size, scenes: [scene], duration: 20, style, brand: brand(), language: v().language,
      title: studio.script?.thumbnailText || studio.script?.title || studio.topic || 'Başlık', logo: mark,
    });
    await draw.prepare(0);
    return { draw, size, style };
  }

  const frame = (t) => {
    boxes = drawer.draw(canvas.getContext('2d'), t);
  };

  const playToggle = h('button', { type: 'button', class: 'small preview-play', onClick: () => (animation ? stopAnimation() : animate()) }, '▶ Altyazı hareketini oynat');

  function stopAnimation() {
    cancelAnimationFrame(animation);
    animation = 0;
    playToggle.textContent = '▶ Altyazı hareketini oynat';
    if (drawer && canvas.isConnected) frame(1.2);
  }

  async function paintPreview() {
    stopAnimation();
    token += 1;
    const mine = token;
    try {
      const next = await build();
      if (mine !== token) {
        next.draw.close();
        return;
      }
      drawer?.draw.close();
      drawer = next;
      canvas.width = next.size.width;
      canvas.height = next.size.height;
      frame(1.2);
    } catch (err) {
      toast(`Önizleme çizilemedi: ${err.message}`, 'error');
    }
  }

  function animate() {
    if (!drawer) return;
    cancelAnimationFrame(animation);
    playToggle.textContent = '■ Durdur';
    const started = performance.now();
    const step = (now) => {
      const t = (now - started) / 1000;
      if (!canvas.isConnected || t > 4.8) return stopAnimation();
      frame(t);
      animation = requestAnimationFrame(step);
      return undefined;
    };
    animation = requestAnimationFrame(step);
  }

  // --- Sürükleme: altyazı ve filigran ---
  let drag = null;
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };
  const inside = (p, b) => {
    const pad = canvas.width * 0.04;
    return b && p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  };
  canvas.addEventListener('pointerdown', (e) => {
    const p = point(e);
    const kind = inside(p, boxes?.logo) ? 'logo' : inside(p, boxes?.caption) ? 'caption' : null;
    if (!kind) return;
    e.preventDefault();
    stopAnimation();
    canvas.setPointerCapture(e.pointerId);
    const b = boxes[kind];
    drag = { kind, dx: p.x - (b.x + b.w / 2), dy: p.y - (b.y + b.h / 2) };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !drawer) return;
    const p = point(e);
    const x = clamp((p.x - drag.dx) / canvas.width, 0.03, 0.97);
    const y = clamp((p.y - drag.dy) / canvas.height, 0.03, 0.97);
    if (drag.kind === 'caption') {
      // Çizici ayarların kopyasını kullanıyor: ikisini birlikte güncelle.
      Object.assign(v(), { captionX: x, captionY: y });
      Object.assign(drawer.style, { captionX: x, captionY: y });
    } else {
      Object.assign(brand(), { logoPosition: 'custom', logoX: x, logoY: y });
    }
    frame(1.2);
  });
  const drop = () => {
    if (!drag) return;
    const { kind } = drag;
    drag = null;
    save('settings');
    if ((kind === 'logo' && openTab === 'logo') || (kind === 'caption' && openTab === 'captions')) paintTab();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  // --- Sekmeler ---
  function videoTab() {
    return h('div', { class: 'form-grid' },
      field('Video biçimi', pickSetting([['9:16', 'Dikey 9:16 (Shorts, Reels, TikTok)'], ['16:9', 'Yatay 16:9 (YouTube)'], ['1:1', 'Kare 1:1'], ['4:5', 'Dikey 4:5 (Instagram akışı)']], 'format')),
      field('Çözünürlük', pickSetting([['720', '720p (hızlı)'], ['1080', '1080p'], ['2160', '4K (güçlü bilgisayar gerekir)']], 'quality')),
      field('Kare hızı', pickSetting([['24', '24'], ['30', '30']], 'fps')),
      field('Görsel yerleşimi', pickSetting([['cover', 'Ekranı doldur (kırparak)'], ['contain', 'Tamamını göster (bulanık arka plan)']], 'fit')),
      field('Hareket / yakınlaştırma', range(v, 'zoom', 0, 250, 10, percent)),
      toggle('Girişte ve bölüm başlarında büyük başlık yazısı', v().headline !== false, (x) => set('headline', x)),
      toggle('Üstte ilerleme çubuğu', v().progressBar !== false, (x) => set('progressBar', x)));
  }

  function visualsTab() {
    const list = h('div', { class: 'file-list' });
    const paintList = () => fill(list, studio.own.map((f, i) => h('div', { class: 'row' },
      h('div', { class: 'row-main' }, h('b', {}, f.name), h('span', { class: 'meta' }, `${f.type.startsWith('image/') ? 'Resim' : 'Video'} · ${(f.size / 1048576).toFixed(1)} MB`)),
      h('button', { type: 'button', class: 'ghost small', onClick: () => { studio.own.splice(i, 1); paintList(); paintPreview(); } }, 'Kaldır'))));
    paintList();
    const add = h('input', {
      type: 'file', multiple: true, accept: 'image/*,video/*', 'aria-label': 'Kendi resim ve videolarını ekle',
      onChange: (e) => {
        const files = [...e.target.files].filter((f) => /^(image|video)\//.test(f.type));
        studio.own = [...studio.own, ...files].slice(0, MAX_OWN);
        e.target.value = '';
        paintList();
        paintPreview();
      },
    });
    const own = v().visuals === 'own';
    const drawn = v().visuals === 'generated';
    const painters = agentsFor('image').map((x) => [`agent:${x.id}`, `Ajan: ${x.name}`]);
    const sources = h('div', { class: 'source-status' });
    if (!own && !drawn) call('secret.list').then((keys) => fill(sources, h('h3', {}, 'Kullanılacak kaynaklar'), VISUAL_SOURCES.filter(([id]) => id !== 'pollinations' || v().media === 'ai').map(([id, name, key, gives]) => {
      const ready = !key || keys[key];
      const on = state.settings.visualSources[id] !== false;
      return h('div', { class: 'source-line' },
        ready ? toggle(name, on, (x) => { state.settings.visualSources[id] = x; persist(); }) : h('span', { class: 'off-name' }, name),
        h('span', { class: 'meta' }, gives),
        h('span', { class: `tag ${ready ? 'good' : ''}` }, !key ? 'Anahtarsız, hazır' : ready ? 'Anahtarı kayıtlı' : 'Ücretsiz anahtar ister'));
    }))).catch((e) => toast(e.message, 'error'));
    return h('div', { class: 'stack' },
      h('div', { class: 'form-grid' },
        field('Görseller nereden gelsin?', pickSetting([['auto', 'Otomatik: bütün ücretsiz arşivler'], ['own', 'Kendi resim ve videolarım'], ...painters, ['generated', 'İnternetten alma, programda çiz'],
          ...VISUAL_SOURCES.filter(([id]) => id !== 'pollinations').map(([id, name]) => [id, `Yalnız ${name}`])], 'visuals', 'look', paintTab)),
        own ? field('Videolarımdan ne alınsın?', pickSetting([['clip', 'Kısa klipler'], ['frame', 'Kareler (resim olarak)'], ['mixed', 'Karışık']], 'sampleAs')) : null,
        own || drawn || v().visuals.startsWith('agent:') ? null : field('Görsel türü', pickSetting([['variety', 'Zengin karışım (önerilen)'], ['photo', 'Fotoğraf'], ['video', 'Kısa video klip'], ['mixed', 'Klip ve fotoğraf'], ['illustration', 'Çizim ve illüstrasyon'], ['art', 'Tablo ve sanat eseri'], ['ai', 'Yapay zekâ resmi']], 'media', 'look', paintTab), 'Zengin karışımda her sahne farklı türde görüntü alır.')),
      own ? [field('Dosya ekle', add, 'Yalnız kullanma hakkın olan görüntüleri ekle. Dosyalar sahnelere sırayla dağıtılır.'), list] : sources,
      own || drawn ? null : h('p', { class: 'hint' }, 'Bulunamayan görselin yerine başka kaynak denenir. Kaynak ve lisanslar videonun yanındaki metin dosyasına yazılır; CC BY görsellerde bu satırları açıklamaya eklemelisin.'));
  }

  function voiceTab() {
    const engine = v().voiceEngine;
    let voiceField = null;
    const cloud = CLOUD[engine];
    const cloudNote = h('p', { class: 'hint' });
    if (cloud) {
      const holder = h('select', { 'aria-label': `${cloud.short} sesi`, onChange: (e) => set(cloud.voiceKey, e.target.value, 'voice') }, h('option', { value: '' }, 'Yükleniyor…'));
      const say = (text) => fill(holder, h('option', { value: '' }, text));
      const paintNote = (hasKey) => fill(cloudNote, hasKey ? '' : h('b', {}, `Önce Ayarlar → Servisler bölümüne ${cloud.short} anahtarını ekle. `), cloud.note, ' ', cloud.models.some((m) => m[2]) ? costText() : '');
      call('secret.list').then(async (keys) => {
        const hasKey = Boolean(keys[cloud.key]);
        paintNote(hasKey);
        if (!hasKey && engine !== 'gemini') return say('Anahtar gerekiyor');
        const list = await cloudVoices(engine, v());
        if (!list.length) return say('Bu dilde ses yok');
        fill(holder, list.map(([id, name]) => h('option', { value: id }, name)));
        holder.value = list.some(([id]) => id === v()[cloud.voiceKey]) ? v()[cloud.voiceKey] : list[0][0];
        return undefined;
      }).catch((e) => { say('Sesler alınamadı'); toast(e.message, 'error', 9000); });
      voiceField = [
        field('Model', pickSetting(cloud.models.map(([id, name]) => [id, name]), cloud.modelKey, 'voice', paintTab)),
        field(`${cloud.short} sesi`, holder),
        engine === 'azure' ? field('Azure bölgesi', select(AZURE_REGIONS.map((x) => [x, x]), v().azureRegion, async (x) => { forgetVoices(); await set('azureRegion', x, 'voice'); paintTab(); }), 'Azure’da kaynağı hangi bölgede açtıysan onu seç.') : null,
      ];
    }
    if (engine === 'native') {
      const holder = h('select', { 'aria-label': 'Cihaz sesi', onChange: (e) => set('voice', e.target.value, 'voice') }, h('option', { value: '' }, 'Yükleniyor…'));
      deviceVoices().then((voices) => {
        const list = voicesFor(voices, v().language);
        clear(holder).append(...(list.length ? list.map((x) => h('option', { value: x.id }, `${x.name} (${x.lang})`)) : [h('option', { value: '' }, 'Bu dil için yüklü ses yok')]));
        holder.value = list.some((x) => x.id === v().voice) ? v().voice : list[0]?.id || '';
      }).catch((e) => toast(e.message, 'error'));
      voiceField = field('Cihaz sesi', holder);
    }

    // Senaryo varsa bütün video, yoksa bir dakikalık metin için yaklaşık ücret.
    function costText() {
      const chars = studio.script?.scenes.reduce((n, s) => n + s.narration.length, 0) || 0;
      const usd = estimate(v(), chars || 840);
      const amount = usd.toLocaleString('tr-TR', { maximumSignificantDigits: 2 });
      return `Ücretsiz hakkın dışında ${chars ? `bu video (${chars.toLocaleString('tr-TR')} karakter)` : 'bir dakikalık ses'} yaklaşık ${amount} ABD doları.`;
    }

    const SAMPLE = 'Merhaba, bu seslendirmenin kısa bir örneğidir.';
    const sampleText = () => studio.script?.scenes[0]?.narration.slice(0, 200) || SAMPLE;
    const compareBox = h('div', { class: 'row wrap' });
    const paintCompare = async () => {
      const keys = await call('secret.list');
      const ready = Object.entries(CLOUD).filter(([, c]) => keys[c.key]);
      fill(compareBox,
        playButton({ label: 'Cihaz sesi', load: async () => (await narrate([{ narration: sampleText() }], { ...v(), voiceEngine: 'native' }))[0].samples }),
        ready.flatMap(([id, c]) => c.models.map(([model, name]) => playButton({
          label: id === 'gemini' ? name : `${c.short} ${name}`,
          load: async () => (await narrate([{ narration: sampleText() }], { ...v(), voiceEngine: id, [c.modelKey]: model }))[0].samples,
        }))),
        ready.length ? null : h('span', { class: 'hint' }, 'Yapay zekâ modellerini de duymak için Ayarlar → Servisler bölümünden bir ses anahtarı ekle.'));
    };
    const compare = h('details', { onToggle: () => { if (compare.open) paintCompare().catch((e) => toast(e.message, 'error')); } },
      h('summary', {}, 'Ses modellerini karşılaştır'),
      h('p', { class: 'hint' }, 'Aynı cümleyi farklı modellerden dinle. Her dinleme o servisin hakkından küçük bir pay kullanır.'),
      compareBox);

    const listen = playButton({
      label: 'Sesi dinle', className: '',
      load: async () => {
        if (engine === 'record' || engine === 'none') throw new Error('Bu seçenekte örnek ses yok.');
        if (engine === 'clone' && !hasRecordings()) throw new Error('Önce “Kendi sesim” sayfasında iki kaydı yap.');
        const [part] = await narrate([{ narration: sampleText() }], v());
        return part.samples;
      },
    });

    return h('div', { class: 'stack' },
      h('div', { class: 'form-grid' },
        field('Dil', select(LANGUAGES.map(([code, name]) => [code, name]), v().language, async (x) => {
          Object.assign(v(), { language: x, dialect: '', voice: '' });
          if (v().subLanguage === x) v().subLanguage = '';
          v().subExport = (v().subExport || []).filter((l) => l !== x);
          await persist('language');
          paintTab();
        })),
        field('Ağız / üslup', pickSetting((DIALECTS[v().language] || ['']).map((d) => [d, d || 'Standart']), 'dialect', 'voice'), 'Yazım dilini etkiler; cihaz sesleri şiveyi taklit etmez.'),
        field('Seslendirme', select([['native', 'Cihaz sesi (anahtarsız, çevrimdışı)'], ...Object.entries(CLOUD).map(([id, c]) => [id, `${c.label} (anahtar ister)`]), ...agentsFor('voice').map((x) => [`agent:${x.id}`, `Ajan: ${x.name}`]), ['clone', 'Kendi sesimin yapay zekâ kopyası'], ['record', 'Her sahneyi kendim okuyacağım'], ['none', 'Sessiz (yalnız altyazı)']], engine, async (x) => {
          if (x === 'clone' && !(await confirmCloneConsent())) return paintTab();
          await set('voiceEngine', x, 'engine');
          return paintTab();
        })),
        voiceField,
        engine === 'native' || engine === 'clone' || engine.startsWith('agent:') || (cloud && hasSpeed(v())) ? field('Konuşma hızı', range(v, 'rate', 0.7, 1.4, 0.05, (x) => `${Number(x).toFixed(2)}×`, 'voice')) : null,
        engine === 'clone' ? field('Üretim biçimi', pickSetting([['group', 'Dengeli (daha az istek)'], ['scene', 'Sahne sahne (en doğru, daha çok istek)']], 'voiceCare', 'voice'), 'Cümleler karışıyor ya da kesiliyorsa “Sahne sahne” seç.') : null,
        engine === 'native' ? field('Ses perdesi', range(v, 'pitch', 0.7, 1.4, 0.05, (x) => Number(x).toFixed(2), 'voice')) : null),
      cloud ? cloudNote : null,
      h('div', { class: 'row wrap' }, listen,
        h('button', { type: 'button', class: 'open-my-voice', onClick: onMyVoice }, 'Kendi sesim (kaydet ve dene)')),
      compare);
  }

  function captionsTab() {
    const presets = h('div', { class: 'preset-grid' }, CAPTION_STYLES.map(([id, label, preset]) => h('button', {
      type: 'button', class: `preset ${v().captionStyle === id ? 'on' : ''}`, 'aria-pressed': String(v().captionStyle === id),
      onClick: async () => {
        Object.assign(v(), { captionStyle: id, captionUppercase: false }, preset);
        await persist('shape');
        paintTab();
      },
    }, label)));
    const color = (label, key) => group(label, colorPicker(v()[key], (x) => set(key, x)));
    const others = LANGUAGES.filter(([code]) => code !== v().language);
    const boxed = ['box', 'banner', 'bubble'].includes(v().captionStyle);
    return h('div', { class: 'stack' },
      toggle('Altyazıyı videoya yaz', v().captions, (x) => set('captions', x)),
      h('p', { class: 'hint' }, 'Videoya yazılan altyazı izleyen tarafından kapatılamaz. Kapatılabilir altyazı için videoyu altyazısız üret ve yanındaki SRT dosyasını yükle (YouTube’da “Altyazılar” bölümü).'),
      field('Altyazı zamanlaması', pickSetting([['words', 'Sözcük sözcük (Groq anahtarı varsa)'], ['pauses', 'Duraklamalara göre (anahtarsız)']], 'captionTiming', 'shape'), 'Groq anahtarı ücretsizdir. Seçiliyse üretilen ses, zamanları bulmak için Groq’a gönderilir. Anahtar yoksa duraklamalar kullanılır.'),
      h('h3', {}, 'Biçim'),
      presets,
      h('div', { class: 'form-grid' },
        field('Yazı tipi', pickSetting(CAPTION_FONTS.map(([id, label]) => [id, label]), 'captionFont')),
        field('Satırdaki sözcük sayısı', pickSetting([['0', 'Otomatik'], ...[1, 2, 3, 4, 5, 6, 8].map((n) => [String(n), `${n} sözcük`])], 'captionWords', 'shape')),
        field('Boyut', range(v, 'captionScale', 60, 180, 5, percent)),
        field('Yer', select([['bottom', 'Altta'], ['middle', 'Ortada'], ['top', 'Üstte'], ['custom', 'Kendi seçtiğim yer']], v().captionY > 0 ? 'custom' : v().captionPosition, async (x) => {
          if (x === 'custom') {
            v().captionY = v().captionY || 0.6;
          } else {
            Object.assign(v(), { captionPosition: x, captionX: 0.5, captionY: 0 });
          }
          await persist();
        }), 'Önizlemede altyazıyı parmağınla veya farenle sürükleyebilirsin.'),
        toggle('BÜYÜK HARFLERLE', v().captionUppercase, (x) => set('captionUppercase', x)),
        color('Yazı rengi', 'captionColor'),
        color('Vurgu rengi', 'captionHighlight'),
        boxed ? color('Kutu rengi', 'captionBox') : color('Kontur (dış çizgi) rengi', 'captionOutline'),
        boxed ? field('Kutu saydamlığı', range(v, 'captionBoxOpacity', 10, 100, 2, percent)) : null),
      h('h3', {}, 'İkinci dil'),
      h('div', { class: 'form-grid' },
        field('İkinci altyazı dili', select([['', 'Yok'], ...others.map(([code, name]) => [code, name])], v().subLanguage, async (x) => {
          v().subLanguage = x;
          v().subMode = x ? (v().subMode === 'main' ? 'both' : v().subMode) : 'main';
          await persist();
          paintTab();
        }), 'Çeviri, seçtiğin yapay zekâ ile yapılır.'),
        v().subLanguage ? [
          field('Ekranda', pickSetting([['both', 'İki dil birlikte'], ['second', 'Yalnız ikinci dil'], ['main', 'Yalnız konuşma dili']], 'subMode')),
          field('İkinci dil boyutu', range(v, 'subScale', 40, 120, 5, percent)),
          color('İkinci dil rengi', 'subColor'),
        ] : null),
      h('h3', {}, 'Ayrı altyazı dosyaları (SRT)'),
      h('p', { class: 'hint' }, 'Konuşma dilinin dosyası her zaman kaydedilir. İzleyicinin açıp kapatabileceği başka diller de ekleyebilirsin.'),
      h('div', { class: 'row wrap' }, others.map(([code, name]) => toggle(name, (v().subExport || []).includes(code), (x) => {
        const next = new Set(v().subExport || []);
        if (x) next.add(code);
        else next.delete(code);
        set('subExport', [...next]);
      }))));
  }

  function logoTab() {
    const file = h('input', {
      type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Filigran resmi yükle',
      onChange: async (e) => {
        const chosen = e.target.files?.[0];
        if (!chosen) return;
        try {
          brand().logo = await resizeLogo(chosen);
          await persist();
          paintTab();
        } catch (err) {
          toast(err.message, 'error');
        }
      },
    });
    return h('div', { class: 'stack' },
      field('Filigran (logo) yükle', file, 'Saydam arka planlı PNG en iyi sonucu verir.'),
      brand().logo ? [
        h('div', { class: 'row' }, h('img', { class: 'logo-thumb', src: brand().logo, alt: 'Yüklü filigran' }),
          h('button', { type: 'button', class: 'ghost small', onClick: async () => { brand().logo = ''; await persist(); paintTab(); } }, 'Filigranı kaldır')),
        h('div', { class: 'form-grid' },
          field('Yeri', select([['tl', 'Sol üst'], ['tr', 'Sağ üst'], ['bl', 'Sol alt'], ['br', 'Sağ alt'], ['c', 'Orta'], ['custom', 'Kendi seçtiğim yer']], brand().logoPosition, async (x) => { brand().logoPosition = x; await persist(); }), 'Önizlemede sürükleyerek de taşıyabilirsin.'),
          field('Boyut', range(brand, 'logoSize', 4, 60, 1, percent)),
          field('Görünürlük', range(brand, 'logoOpacity', 5, 100, 5, percent))),
      ] : null,
      h('h3', {}, 'Yazı filigranı'),
      h('div', { class: 'form-grid' },
        field('Kanal / marka adı', h('input', { type: 'text', value: brand().name, maxLength: 40, onChange: (e) => { brand().name = e.target.value.trim(); persist(); } })),
        group('Marka rengi (başlık ve ilerleme çubuğu)', colorPicker(brand().color, (x) => { brand().color = x; persist(); }))),
      toggle('Marka adını videonun sol üstüne yaz', brand().watermark, (x) => { brand().watermark = x; persist(); }));
  }

  const BUILDERS = { music: () => musicTab({ range, onChange: () => onChange('music') }), video: videoTab, visuals: visualsTab, voice: voiceTab, captions: captionsTab, logo: logoTab };

  const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([key, label]) => h('button', {
    type: 'button', role: 'tab', dataset: { tab: key },
    onClick: () => { openTab = key; paintTab(); },
  }, label)));

  function paintTab() {
    for (const b of tabs.children) {
      const on = b.dataset.tab === openTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }
    fill(body, BUILDERS[openTab]());
  }

  // --- Şablonlar: sevdiğin ayarları adlandırıp tek seçimle geri getir ---
  const templateBar = h('div', { class: 'template-bar' });
  function paintTemplates(chosen = '') {
    const list = state.settings.templates;
    const name = h('input', { type: 'text', maxLength: 40, placeholder: 'Şablon adı', 'aria-label': 'Şablon adı' });
    const run = (task) => task().catch((e) => toast(e.message, 'error'));
    fill(templateBar,
      list.length ? select([['', 'Şablon uygula…'], ...list.map((t) => [t.id, t.name])], chosen, (id) => id && run(async () => {
        await applyTemplate(id);
        paintTemplates(id);
        paintTab();
        paintPreview();
        onChange('engine');
        toast('Şablon uygulandı.');
      }), { 'aria-label': 'Şablon uygula' }) : null,
      chosen ? h('button', { type: 'button', class: 'ghost small danger', onClick: () => run(async () => { await removeTemplate(chosen); paintTemplates(); }) }, 'Şablonu sil') : null,
      h('details', {}, h('summary', {}, 'Bu ayarları şablon olarak kaydet'), h('form', { class: 'searchbar', onSubmit: (e) => {
        e.preventDefault();
        run(async () => { await saveTemplate(name.value); toast('Şablon kaydedildi.'); paintTemplates(); });
      } }, name, h('button', { type: 'submit' }, 'Kaydet'))));
  }
  paintTemplates();

  panel.append(
    h('h2', {}, '3. Görünüm ve ses'),
    templateBar,
    h('div', { class: 'look' },
      h('div', { class: 'look-options' }, tabs, body),
      h('div', { class: 'look-preview' }, canvas,
        playToggle,
        h('span', { class: 'hint' }, 'Altyazıyı ve filigranı sürükleyerek yerleştir.'))));
  paintTab();
  paintPreview();

  return {
    element: panel,
    // Üretmeden önce tek bakışta seçili ayarlar.
    summary() {
      const x = v();
      const voice = VOICE_NAMES[x.voiceEngine] || CLOUD[x.voiceEngine]?.label || 'Kendi ajanın';
      const music = { none: 'müzik yok', track: `müzik: ${x.musicTrack?.title || ''}`, favorites: 'sık kullandığın müziklerden biri', own: 'kendi müziğin' }[x.music] || `müzik: ${MUSIC_STYLES.find(([id]) => id === x.music)?.[1] || ''}`;
      return `Seçimlerin: ${x.format}, ${String(x.quality) === '2160' ? '4K' : `${x.quality}p`} · ${voice} · ${music} · altyazı ${x.captions ? 'videoda' : 'yalnız dosyada'}.`;
    },
    refresh: paintPreview,
    rebuild() { paintTab(); paintPreview(); },
    close() {
      stopAnimation();
      token += 1;
      drawer?.draw.close();
      drawer = null;
      background?.bitmap.close?.();
      background = null;
      logo?.bitmap?.close?.();
      logo = null;
    },
  };
}
