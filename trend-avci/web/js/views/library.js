// Kayıtlar: üretilen videolar (ayrıntı, dosyalar, benzer öneriler), kaydedilen konular ve geçmiş.
import { h, fill, ago, clock, toast, select } from '../dom.js';
import { icon } from '../icons.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { similarIdeas } from '../ai/ideas.js';
import { SOURCE_NAMES } from '../sources/index.js';
import { quickProduce } from '../quick.js';
import { itemCard, itemRow, empty, openLink, toQueue } from './common.js';
import { sortItems } from './discover.js';
import { searchTools, rememberSearch } from './searchbox.js';
import { openStudio } from './studio.js';

const memory = { tab: 'videos', needle: '', sort: 'new', source: '', from: '', open: '', shown: 30 };
const FROM = { studio: 'Stüdyo', auto: 'Otomatik', quick: 'Hızlı üretim', workshop: 'Atölye' };
const PAGE = 30;
const lower = (s) => String(s || '').toLocaleLowerCase('tr');

// Öneriden üretime verilecek içerik.
const ideaItem = (idea) => idea.item || {
  id: `idea:${lower(idea.title)}`.slice(0, 300), source: 'idea', kind: 'topic', title: idea.title, url: '', snippet: idea.why || '', author: '', publishedAt: Date.now(), metric: 0, metricLabel: '', score: 60,
};

export function ideasBox({ id, title, tags, app }) {
  const box = h('div', { class: 'ideas' });
  const cache = state.library.ideas;
  const button = h('button', { type: 'button', onClick: load }, 'Benzer konu öner');
  function paint() {
    const list = cache[id] || [];
    button.textContent = list.length ? 'Yeni öneriler getir' : 'Benzer konu öner';
    fill(box, h('div', { class: 'row wrap' }, button, list.length > 1 ? h('button', { type: 'button', class: 'ghost', onClick: () => toQueue(list.map(ideaItem)) }, 'Hepsini sıraya ekle') : null),
      list.map((idea) => h('div', { class: 'idea' },
        h('div', { class: 'row-main' }, h('b', {}, idea.title), idea.why ? h('span', { class: 'meta' }, idea.why) : null),
        h('button', { type: 'button', class: 'primary small', onClick: () => app.produceFrom(ideaItem(idea), 'original') }, 'Stüdyo'),
        h('button', { type: 'button', class: 'small quick', onClick: () => quickProduce([ideaItem(idea)]) }, icon('bolt', 15), 'Hızlı üret'),
        h('button', { type: 'button', class: 'ghost small', onClick: () => toQueue([ideaItem(idea)]) }, 'Sıraya ekle'))));
  }
  async function load() {
    button.disabled = true;
    button.textContent = 'Öneriler hazırlanıyor…';
    try {
      cache[id] = await similarIdeas({ title, tags });
      const ids = Object.keys(cache);
      for (const old of ids.slice(0, Math.max(0, ids.length - 60))) delete cache[old];
      await save('library');
      if (!cache[id].length) toast('Bu konuda öneri bulunamadı.');
    } catch (err) {
      toast(err.message, 'error', 10000);
    } finally {
      button.disabled = false;
      paint();
    }
  }
  paint();
  return box;
}

export function libraryView(app) {
  const body = h('div', { class: 'stack' });
  const android = app.info.platform === 'android';
  const run = (task) => Promise.resolve().then(task).catch((e) => toast(e.message, 'error'));
  const show = (path) => run(() => call(android ? 'file.share' : 'file.reveal', { path }));

  const videos = () => {
    const q = lower(memory.needle);
    const by = { new: (a, b) => b.at - a.at, old: (a, b) => a.at - b.at, title: (a, b) => a.title.localeCompare(b.title, 'tr'), long: (a, b) => b.seconds - a.seconds };
    return state.library.produced.filter((v) => (!q || lower(`${v.title} ${(v.tags || []).join(' ')} ${v.name}`).includes(q)) && (!memory.from || (v.from || 'studio') === memory.from)).sort(by[memory.sort] || by.new);
  };

  function details(v) {
    return h('div', { class: 'record-more' },
      h('dl', {}, [
        ['Klasör', v.folder || 'Eski sürümde ortak klasöre kaydedildi'], ['Dosyalar', (v.files || [v.name]).join(' · ')],
        ['Üretim', `${new Date(v.at).toLocaleString('tr-TR')} · ${FROM[v.from] || 'Stüdyo'}`], ['Etiketler', (v.tags || []).join(', ')],
      ].filter(([, x]) => x).map(([k, x]) => [h('dt', {}, k), h('dd', {}, x)])),
      h('div', { class: 'row wrap' },
        v.script ? h('button', { type: 'button', onClick: () => { openStudio({ topic: v.title, script: v.script }); app.go('studio'); } }, 'Senaryoyu stüdyoda aç') : null,
        v.script ? h('button', { type: 'button', class: 'ghost', onClick: () => run(async () => {
          await navigator.clipboard.writeText([v.script.title, '', v.script.description, '', v.script.hashtags.join(' ')].join('\n'));
          toast('Başlık, açıklama ve hashtag’ler kopyalandı.');
        }) }, 'Paylaşım metnini kopyala') : null,
        v.sourceUrl ? h('button', { type: 'button', class: 'ghost', onClick: () => openLink(v.sourceUrl) }, 'Esin kaynağını aç') : null,
        h('button', { type: 'button', class: 'ghost danger', onClick: () => remove(v) }, 'Sil')),
      h('h3', {}, 'Bundan sonra ne yapabilirsin?'),
      ideasBox({ id: v.id || v.path, title: v.title, tags: v.tags || [], app }));
  }

  const remove = (v) => run(async () => {
    const target = v.folder || v.path;
    const { exists } = await call('file.exists', { path: target });
    if (exists ? !(await call('file.trash', { path: target })).ok : !(await call('ui.confirm', { message: 'Dosyası bulunamayan bu kayıt listeden silinsin mi?' })).ok) return;
    state.library.produced = state.library.produced.filter((x) => x !== v);
    await save('library');
    paint();
  });

  function paintVideos() {
    const all = state.library.produced;
    if (!all.length) return fill(body, empty('Henüz video üretilmedi', 'Keşfet’te bir konu seç ya da Stüdyo’ya kendi konunu yaz. Her video burada, kendi klasörüyle listelenir.', h('button', { class: 'primary', onClick: () => app.go('discover') }, 'Konu bul')));
    const list = videos();
    const week = all.filter((v) => Date.now() - v.at < 7 * 86400e3).length;
    return fill(body,
      h('div', { class: 'stats' }, [[all.length, 'video'], [week, 'bu hafta'], [clock(all.reduce((n, v) => n + (v.seconds || 0), 0)), 'toplam süre']].map(([n, t]) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, t)))),
      h('div', { class: 'item-list' }, list.slice(0, memory.shown).map((v) => {
        const id = v.id || v.path;
        const more = h('div', { hidden: memory.open !== id });
        if (memory.open === id) more.append(details(v));
        return h('article', { class: 'record' },
          h('div', { class: 'record-head' },
            h('button', { type: 'button', class: 'play', 'aria-label': `Oynat: ${v.title}`, title: 'Oynat', onClick: () => run(() => call('file.play', { path: v.path })) }, '▶'),
            h('div', { class: 'row-main' }, h('h3', {}, v.title), h('span', { class: 'meta' }, [clock(v.seconds), v.size, FROM[v.from] || 'Stüdyo', ago(v.at)].join(' · '))),
            h('button', { type: 'button', class: 'small', onClick: () => show(v.folder || v.path) }, android ? 'Paylaş' : 'Klasörde göster'),
            h('button', { type: 'button', class: 'ghost small', 'aria-expanded': String(memory.open === id), onClick: () => { memory.open = memory.open === id ? '' : id; paint(); } }, memory.open === id ? 'Kapat' : 'Ayrıntı ve öneriler')),
          more);
      })),
      list.length > memory.shown ? moreButton(list.length) : null,
      list.length ? null : empty('Eşleşen video yok', 'Süzgeci değiştir.'));
  }

  const moreButton = (total) => h('button', { class: 'more', onClick: () => { memory.shown += PAGE; paint(); } }, `Daha fazla göster (${total - memory.shown})`);

  const topics = () => {
    const all = Object.values(state.library.items);
    const q = lower(memory.needle);
    const list = all.filter((i) => (memory.tab === 'saved' ? i.saved : memory.tab === 'auto' ? i.from === 'auto' : true)
      && (!memory.source || i.source === memory.source) && (!q || lower(`${i.title} ${i.snippet}`).includes(q)));
    const how = { new: 'seen', old: 'oldest', title: 'title', long: 'views' }[memory.sort] || memory.sort;
    if (how === 'seen') return list.sort((a, b) => b.seenAt - a.seenAt);
    if (how === 'oldest') return list.sort((a, b) => a.seenAt - b.seenAt);
    return sortItems(list, how);
  };

  function paintTopics() {
    const list = topics();
    const { layout } = state.settings.discover;
    const options = { onProduce: app.produceFrom };
    fill(body, list.length
      ? h('div', { class: layout === 'cards' ? 'grid' : 'item-list' }, list.slice(0, memory.shown).map((i) => (layout === 'cards' ? itemCard(i, options) : itemRow(i, { ...options, layout }))))
      : empty('Burada henüz bir şey yok', memory.tab === 'saved' ? 'Beğendiğin konuları Keşfet’te “Kaydet” ile buraya ekle.' : 'Arama yaptıkça ve otomatik mod çalıştıkça konular burada birikir.'),
    list.length > memory.shown ? moreButton(list.length) : null);
  }

  const controls = h('div', { class: 'toolbar' });
  function paintControls() {
    const isVideo = memory.tab === 'videos';
    const pick = (key) => (x) => { memory[key] = x; memory.shown = PAGE; paint(); };
    const sources = [...new Set(Object.values(state.library.items).map((i) => i.source))];
    fill(controls, h('div', { class: 'toolbar-main search-line' }, filter, tools.buttons),
      select(isVideo ? [['new', 'En yeni'], ['old', 'En eski'], ['title', 'Ada göre'], ['long', 'En uzun']]
        : [['new', 'Son görülen'], ['attention', 'Dikkat puanı'], ['views', 'En çok izlenen'], ['title', 'Ada göre'], ['old', 'En eski']], memory.sort, pick('sort'), { 'aria-label': 'Sıralama' }),
      isVideo ? select([['', 'Hepsi'], ...Object.entries(FROM)], memory.from, pick('from'), { 'aria-label': 'Nasıl üretildi' })
        : select([['', 'Bütün kaynaklar'], ...sources.map((k) => [k, SOURCE_NAMES[k] || (k === 'idea' ? 'Öneri' : k)])], memory.source, pick('source'), { 'aria-label': 'Kaynak' }),
      memory.tab === 'all' ? h('button', { class: 'ghost', onClick: clearCache }, 'Geçmişi temizle') : null,
      isVideo && !android ? h('button', { class: 'ghost', onClick: () => show(app.info.outputDir) }, 'Kayıt klasörünü aç') : null);
  }

  const clearCache = () => run(async () => {
    const { ok } = await call('ui.confirm', { message: 'Kaydetmediğin konular geçmişten silinsin mi?' });
    if (!ok) return;
    for (const [id, item] of Object.entries(state.library.items)) if (!item.saved && !state.auto.queue.includes(id)) delete state.library.items[id];
    await save('library');
    paint();
  });

  const paint = () => (memory.tab === 'videos' ? paintVideos() : paintTopics());
  const filter = h('input', {
    type: 'search', placeholder: 'Kayıtlarda ara…', value: memory.needle, maxLength: 200, 'aria-label': 'Kayıtlarda ara',
    onInput: (e) => { memory.needle = e.target.value; memory.shown = PAGE; paint(); },
    onChange: (e) => { rememberSearch('library', e.target.value).catch(() => {}); },
  });
  const tools = searchTools({ input: filter, key: 'library' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['videos', 'Videolarım'], ['saved', 'Kaydettiğim konular'], ['auto', 'Otomatik bulunanlar'], ['all', 'Geçmiş']]
    .map(([k, label]) => h('button', {
      class: k === memory.tab ? 'on' : '', role: 'tab', 'aria-selected': String(k === memory.tab),
      onClick: (e) => {
        Object.assign(memory, { tab: k, sort: 'new', shown: PAGE });
        for (const b of tabs.children) { b.classList.toggle('on', b === e.target); b.setAttribute('aria-selected', String(b === e.target)); }
        paintControls();
        paint();
      },
    }, label)));
  paintControls();
  paint();
  return h('div', { class: 'view' }, h('header', { class: 'view-head' }, h('h1', {}, 'Kayıtlar')), tabs, controls, tools.panel, body);
}
