// Otomatik mod ekranı: durum, sıra, plan ve günlük.
import { h, fill, field, select, toggle, toast } from '../dom.js';
import { state, save } from '../store.js';
import { engine, UNLIMITED, today } from '../auto/engine.js';
import { providerLabel } from '../ai/providers.js';
import { SOURCES, SOURCE_NAMES, enabledSources } from '../sources/index.js';
import { scoreBadge, empty } from './common.js';
import { searchTools, rememberSearch } from './searchbox.js';

const when = (ts) => new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
let tab = 'queue';

export function autoView(app) {
  const a = () => state.auto;
  const status = h('div', { class: 'status-card' });
  const body = h('div', { class: 'stack' });
  const topics = h('div', { class: 'chips' });
  const flow = () => (!a().produce ? 'find' : a().approve ? 'ask' : 'auto');

  const update = async () => {
    await save('auto');
    if (engine.running) engine.schedule(1000);
    paintStatus();
  };
  const set = (key, number = false) => (x) => { a()[key] = number ? Number(x) : x; return update(); };

  function paintStatus() {
    const now = Date.now();
    const waiting = engine.waiting().length;
    const notes = [];
    if (a().paused.youtube > now) notes.push(`YouTube hakkı bekleniyor: ${when(a().paused.youtube)}`);
    if (a().paused.ai > now) notes.push(`Yapay zekâ hakkı bekleniyor: ${when(a().paused.ai)}`);
    if (a().produce && !engine.inHours()) notes.push('Üretim, seçtiğin saatlerde başlayacak.');
    const made = a().producedDay === today() ? a().producedCount : 0;
    fill(status,
      h('div', { class: `dot ${engine.running ? 'on' : ''}`, 'aria-hidden': 'true' }),
      h('div', { class: 'row-main' },
        h('b', {}, engine.running ? (engine.working ? 'Çalışıyor' : 'Açık, sıradaki turu bekliyor') : 'Kapalı'),
        h('span', { class: 'meta' }, [
          a().lastRun ? `Son tarama ${when(a().lastRun)}` : 'Henüz tarama yapılmadı',
          engine.running && engine.nextAt && !engine.working ? `Sıradaki ${when(engine.nextAt)}` : '',
          `Sırada ${waiting} konu`, a().produce ? `Bugün ${made}${engine.cap() >= UNLIMITED ? '' : `/${engine.cap()}`} video` : '',
        ].filter(Boolean).join(' · ')),
        notes.map((n) => h('span', { class: 'meta warn-text' }, n))),
      h('button', {
        class: engine.running ? 'large' : 'primary large',
        onClick: async () => { await (engine.running ? engine.stop() : engine.start()); paint(); },
      }, engine.running ? 'Durdur' : 'Başlat'));
  }

  function queuePage() {
    const list = engine.waiting().map((id) => state.library.items[id]);
    if (!list.length) {
      return empty('Sırada konu yok', 'Başlat’a basınca program kaynakları tarar ve ilgi çekici konuları buraya dizer. Keşfet’ten “Sıraya ekle” ile kendin de ekleyebilirsin.');
    }
    const ask = flow() === 'ask';
    return [
      h('p', { class: 'hint' }, ask ? 'Onayladığın konular sırayla üretilir.' : flow() === 'auto' ? 'Üstten başlayarak kendiliğinden üretilir.' : 'Şu an yalnız konu bulunuyor. Video üretmesi için Plan sekmesinden seçim yap.'),
      h('div', { class: 'item-list' }, list.slice(0, 60).map((item) => h('div', { class: 'item-row rows' }, scoreBadge(item),
        h('div', { class: 'row-main' }, h('h3', {}, item.title), h('span', { class: 'meta' }, [SOURCE_NAMES[item.source] || 'Öneri', item.why?.[0]].filter(Boolean).join(' · '))),
        h('div', { class: 'actions' },
          ask ? (a().approved?.[item.id] ? h('span', { class: 'ok' }, 'Onaylandı ✓') : h('button', { class: 'primary small', onClick: () => engine.approve(item.id) }, 'Onayla')) : null,
          h('button', { class: 'small', onClick: () => engine.promote(item.id) }, 'Öne al'),
          h('button', { class: 'ghost small', onClick: () => app.produceFrom(item, 'original') }, 'Stüdyo'),
          h('button', { class: 'ghost small', onClick: () => engine.skip(item.id) }, 'Çıkar'))))),
    ];
  }

  function paintTopics() {
    fill(topics, a().topics.length ? a().topics.map((t, i) => h('button', { type: 'button', class: 'chip on', title: 'Kaldır', onClick: () => { a().topics.splice(i, 1); update(); paintTopics(); } }, `${t} ✕`))
      : h('span', { class: 'hint' }, 'Konu eklemezsen günün gündemi taranır.'));
  }

  function planPage() {
    const topicInput = h('input', { type: 'text', maxLength: 100, placeholder: 'Örneğin: uzay keşifleri', 'aria-label': 'Takip edilecek konu' });
    const tools = searchTools({ input: topicInput, key: 'auto' });
    const addTopic = (e) => {
      e.preventDefault();
      const t = topicInput.value.trim();
      if (!t) return undefined;
      if (a().topics.length >= 10) return toast('En fazla 10 konu eklenebilir.', 'error');
      if (!a().topics.includes(t)) a().topics.push(t);
      rememberSearch('auto', t).catch(() => {});
      topicInput.value = '';
      update();
      return paintTopics();
    };
    paintTopics();
    const choose = (key) => {
      if (key !== 'find' && state.settings.ai.provider === 'offline') return toast('Önce Ayarlar → Servisler bölümünden senaryoyu yazacak bir yapay zekâ seç.', 'error');
      a().produce = key !== 'find';
      a().approve = key === 'ask';
      update();
      return paint();
    };
    const hours = Array.from({ length: 24 }, (_, i) => [String(i), `${String(i).padStart(2, '0')}:00`]);
    const picked = new Set(a().sources || enabledSources());
    return [
      h('section', { class: 'panel' }, h('h2', {}, 'Ne yapsın?'),
        h('div', { class: 'choices' }, [['find', 'Yalnız konu bulsun', 'Videoyu sen seçip yaparsın.'], ['ask', 'Bulsun, bana sorsun', 'Onayladığın konuları üretir.'], ['auto', 'Her şeyi kendi yapsın', 'En yüksek puanlıdan başlayıp üretir.']]
          .map(([key, title, text]) => h('button', { type: 'button', class: `choice ${flow() === key ? 'on' : ''}`, 'aria-pressed': String(flow() === key), onClick: () => choose(key) }, h('b', {}, title), h('span', {}, text))))),
      h('section', { class: 'panel' }, h('h2', {}, 'Hangi konular?'),
        h('form', { class: 'searchbar', onSubmit: addTopic }, topicInput, tools.buttons, h('button', { type: 'submit' }, 'Ekle')), tools.panel, topics,
        h('div', { class: 'form-grid' },
          field('Ne kadar seçici olsun?', select([['0', 'Hepsini al'], ['45', 'Dengeli (45 puan ve üstü)'], ['60', 'Seçici (60 ve üstü)'], ['75', 'Yalnız çok dikkat çekenler (75 ve üstü)']], String(a().minScore), set('minScore', true))),
          field('Ne kadar yeni olsun?', select([['1', 'Son 24 saat'], ['3', 'Son 3 gün'], ['7', 'Son 7 gün'], ['30', 'Son 30 gün'], ['0', 'Fark etmez']], String(a().days), set('days', true)), 'Yazdığın konular aranırken geçerlidir.'),
          field('Üretim sırası', select([['score', 'En yüksek puanlı önce'], ['time', 'İlk bulunan önce']], a().order, set('order'))),
          field('Bu sözcükler geçerse alma', h('input', { type: 'text', value: a().block, maxLength: 300, placeholder: 'maç, seçim, kaza', onChange: (e) => set('block')(e.target.value) }), 'Virgülle ayır.')),
        h('details', {}, h('summary', {}, `Taranacak kaynaklar (${picked.size})`),
          h('div', { class: 'row wrap' }, SOURCES.filter(([k]) => enabledSources().includes(k)).map(([k, label]) => toggle(label, picked.has(k), (on) => {
            if (on) picked.add(k); else picked.delete(k);
            a().sources = [...picked];
            update();
          }))), h('p', { class: 'hint' }, 'Burada yalnız Ayarlar’da açık olan kaynaklar görünür.'))),
      h('section', { class: 'panel' }, h('h2', {}, 'Ne zaman ve ne kadar?'),
        h('div', { class: 'form-grid' },
          field('Tarama aralığı', select([['30', '30 dakikada bir'], ['60', 'Saatte bir'], ['180', '3 saatte bir'], ['360', '6 saatte bir'], ['720', '12 saatte bir']], String(a().intervalMin), set('intervalMin', true))),
          field('Günde en fazla video', select([...['1', '2', '3', '5', '10'].map((n) => [n, n]), [String(UNLIMITED), 'Ücretsiz hak bitene kadar']], String(a().maxPerDay), set('maxPerDay', true)), 'Sınırsız seçenek yalnız ücretsiz yapay zekâlarda geçerlidir.'),
          field('Üretim başlangıcı', select(hours, String(a().hoursFrom % 24), set('hoursFrom', true))),
          field('Üretim bitişi', select(hours, String(a().hoursTo % 24), set('hoursTo', true)), 'İkisi aynıysa günün her saati üretir.'))),
      h('section', { class: 'panel' }, h('h2', {}, 'Nasıl görünsün?'),
        h('div', { class: 'form-grid' },
          field('Görünüm ve ses', select([['', 'Stüdyo’daki geçerli ayarlar'], ...state.settings.templates.map((t) => [t.id, `Şablon: ${t.name}`])], a().template, set('template')), 'Şablonları Stüdyo’da kaydedersin.'),
          field('Senaryo türü', select([['original', 'Özgün anlatım'], ['similar', 'Benzer konu, yeni cümleler']], a().mode, set('mode')))),
        h('p', { class: 'hint' }, `Senaryoyu ${providerLabel(state.settings.ai)} yazar. Videolar yayınlanmaz, yalnız klasörüne kaydedilir; paylaşmadan önce izleyip bilgileri kontrol et. Program açıkken çalışır (simge durumunda olabilir).`)),
    ];
  }

  const logPage = () => (a().log.length ? h('section', { class: 'panel' }, h('ul', { class: 'log' }, a().log.slice(0, 100).map((l) => h('li', {}, h('span', { class: 'meta' }, when(l.at)), ` ${l.message}`)))) : empty('Günlük boş', 'Otomatik mod çalıştıkça yaptıkları burada yazar.'));

  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['queue', 'Sıra'], ['plan', 'Plan'], ['log', 'Günlük']].map(([key, label]) => h('button', { type: 'button', role: 'tab', dataset: { tab: key }, onClick: () => { tab = key; paint(); } }, label)));
  function paint() {
    paintStatus();
    for (const b of tabs.children) { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', String(b.dataset.tab === tab)); }
    fill(body, { queue: queuePage, plan: planPage, log: logPage }[tab]());
  }
  const unsubscribe = engine.subscribe(() => {
    if (!status.isConnected) return unsubscribe();
    // Plan sayfasında yazılanlar yenilenmesin.
    return tab === 'plan' ? paintStatus() : paint();
  });
  paint();
  return h('div', { class: 'view' }, h('header', { class: 'view-head' }, h('h1', {}, 'Otomatik')), status, tabs, body);
}
