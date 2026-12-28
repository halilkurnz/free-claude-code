// Otomatik mod ekranı.
import { h, clear, field, select, toggle, toast, fill } from '../dom.js';
import { state, save } from '../store.js';
import { engine, UNLIMITED } from '../auto/engine.js';
import { PROVIDERS } from '../ai/providers.js';
import { searchTools, rememberSearch } from './searchbox.js';

const when = (ts) => new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function autoView() {
  const a = () => state.auto;
  const status = h('div', { class: 'status-card' });
  const topics = h('div', { class: 'chips' });
  const log = h('ul', { class: 'log' });

  const update = async () => {
    await save('auto');
    if (engine.running) engine.schedule(1000);
    paint();
  };

  function paint() {
    const now = Date.now();
    const waiting = state.auto.queue.filter((id) => !a().processed[id]).length;
    const notes = [];
    if (a().paused.youtube > now) notes.push(`YouTube hakkı bekleniyor: ${when(a().paused.youtube)}`);
    if (a().paused.ai > now) notes.push(`Yapay zekâ hakkı bekleniyor: ${when(a().paused.ai)}`);
    fill(status, 
      h('div', { class: `dot ${engine.running ? 'on' : ''}`, 'aria-hidden': 'true' }),
      h('div', { class: 'row-main' },
        h('b', {}, engine.running ? (engine.working ? 'Çalışıyor' : 'Açık, sıradaki turu bekliyor') : 'Kapalı'),
        h('span', { class: 'meta' }, [
          a().lastRun ? `Son tarama: ${when(a().lastRun)}` : 'Henüz tarama yapılmadı',
          engine.running && engine.nextAt && !engine.working ? `Sıradaki: ${when(engine.nextAt)}` : '',
          `Sırada ${waiting} içerik`,
          a().produce ? `Bugün ${a().producedDay === new Date().toLocaleDateString('sv-SE') ? a().producedCount : 0}${engine.cap() >= UNLIMITED ? '' : `/${engine.cap()}`} video` : '',
        ].filter(Boolean).join(' · ')),
        notes.map((n) => h('span', { class: 'meta warn-text' }, n))),
      h('button', {
        class: engine.running ? '' : 'primary',
        onClick: async () => {
          if (engine.running) await engine.stop();
          else await engine.start();
          paint();
        },
      }, engine.running ? 'Durdur' : 'Başlat'));

    clear(topics).append(...a().topics.map((t, i) => h('button', {
      class: 'chip on', title: 'Kaldır', onClick: () => { a().topics.splice(i, 1); update(); },
    }, `${t} ✕`)));
    if (!a().topics.length) topics.append(h('span', { class: 'hint' }, 'Konu eklemezsen günün trendleri taranır.'));

    clear(log).append(...a().log.slice(0, 60).map((l) => h('li', {}, h('span', { class: 'meta' }, when(l.at)), ` ${l.message}`)));
  }

  const topicInput = h('input', { type: 'text', maxLength: 100, placeholder: 'Örneğin: uzay keşifleri' });
  const addTopic = (e) => {
    e.preventDefault();
    const t = topicInput.value.trim();
    if (!t) return;
    if (a().topics.length >= 10) return toast('En fazla 10 konu eklenebilir.', 'error');
    if (!a().topics.includes(t)) a().topics.push(t);
    rememberSearch('auto', t).catch(() => {});
    topicInput.value = '';
    update();
    return undefined;
  };

  const tools = searchTools({ input: topicInput, key: 'auto' });

  const unsubscribe = engine.subscribe(() => {
    if (status.isConnected) paint();
    else unsubscribe();
  });

  paint();
  return h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('h1', {}, 'Otomatik mod')),
    status,
    h('section', { class: 'panel' },
      h('h2', {}, 'Takip edilecek konular'),
      h('form', { class: 'searchbar', onSubmit: addTopic }, topicInput, tools.buttons, h('button', { type: 'submit' }, 'Ekle')),
      tools.panel,
      topics),
    h('section', { class: 'panel' },
      h('h2', {}, 'Ayarlar'),
      h('div', { class: 'form-grid' },
        field('Tarama aralığı', select([['30', '30 dakikada bir'], ['60', 'Saatte bir'], ['180', '3 saatte bir'], ['360', '6 saatte bir'], ['720', '12 saatte bir']], String(a().intervalMin), (x) => { a().intervalMin = Number(x); update(); })),
        field('Günde en fazla video', select([...['1', '2', '3', '5', '10'].map((n) => [n, n]), [String(UNLIMITED), 'Ücretsiz hak bitene kadar']], String(a().maxPerDay), (x) => { a().maxPerDay = Number(x); update(); }),
          'Sınırsız seçenek yalnızca ücretsiz katmanlarda (Gemini, Groq, OpenRouter ücretsiz) geçerlidir. Her video yaklaşık 30–60 MB yer kaplar.'),
        field('Senaryo türü', select([['original', 'Özgün'], ['similar', 'Benzer konu, yeni cümleler']], a().mode, (x) => { a().mode = x; update(); }))),
      toggle('Bulunan konulardan otomatik video üret', a().produce, (x) => {
        if (x && state.settings.ai.provider === 'offline') {
          toast('Önce Ayarlar’dan bir yapay zekâ sağlayıcısı seç.', 'error');
          a().produce = false;
        } else {
          a().produce = x;
        }
        update();
      }),
      h('p', { class: 'hint' }, `Senaryoyu ${PROVIDERS[state.settings.ai.provider]?.label || 'seçilmeyen sağlayıcı'} yazar. Videolar yayınlanmaz, yalnızca klasörüne kaydedilir: paylaşmadan önce izleyip bilgileri kontrol et.`),
      h('p', { class: 'hint' }, 'Otomatik mod program açık ve kilidi çözülmüşken çalışır (simge durumunda olabilir). Ücretsiz hak bitince bekler, yenilenince kaldığı yerden sürer. Program kapatılırsa bir sonraki açılışta devam eder.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Günlük'), log));
}
