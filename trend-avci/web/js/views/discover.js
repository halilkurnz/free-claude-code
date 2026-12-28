// Keşfet: gündem, elle arama ve bağlantıdan konu. Sonuçlar dikkat puanıyla sıralanır.
import { h, clear, fill, select, toast, toggle } from '../dom.js';
import { icon } from '../icons.js';
import { state, save, remember } from '../store.js';
import { searchAll, trendingAll, enabledSources, SOURCE_GROUPS, SOURCE_NAMES, EXTERNAL, COUNTRIES } from '../sources/index.js';
import { isDull, keywords, alike } from '../sources/score.js';
import { roll, LIMITS } from '../quota.js';
import { quickProduce } from '../quick.js';
import { itemCard, itemRow, errorList, empty, openLink, toQueue } from './common.js';
import { searchTools, rememberSearch } from './searchbox.js';
import { linkPanel } from './link-panel.js';

// Ekrandan çıkıp dönünce sonuçlar kaybolmasın.
const memory = { q: '', length: 'any', days: 0, result: null, label: '', tab: 'topics', source: '', kind: '', shown: 24, selected: new Map() };
const LAYOUTS = [['cards', 'Kart'], ['list', 'Ayrıntılı liste'], ['rows', 'Sıkışık liste']];
const SORTS = [['attention', 'Dikkat çekene göre'], ['recent', 'En yeni'], ['views', 'En çok izlenen / okunan'], ['pace', 'En hızlı yükselen'], ['title', 'Ada göre (A–Z)']];
const PAGE = 24;

export function sortItems(items, how, now = Date.now()) {
  const pace = (i) => (i.metric && i.publishedAt ? i.metric / Math.max(2, (now - i.publishedAt) / 3600e3) : 0);
  const by = {
    attention: (a, b) => (b.score || 0) - (a.score || 0), recent: (a, b) => b.publishedAt - a.publishedAt, views: (a, b) => b.metric - a.metric,
    pace: (a, b) => pace(b) - pace(a), title: (a, b) => a.title.localeCompare(b.title, 'tr'),
  }[how];
  return [...items].sort(by || (() => 0));
}

export function discoverView(app) {
  const prefs = state.settings.discover;
  const results = h('div', { class: 'results' });
  const batch = h('div', { class: 'batch-bar', hidden: true });
  const input = h('input', { type: 'search', class: 'search-input', placeholder: 'Bir konu yaz: uzay, ekonomi, yemek…', value: memory.q, maxLength: 200, 'aria-label': 'Konu ara' });
  const external = h('div', { class: 'external' });
  const quota = h('span', { class: 'quota' });
  const searchButton = h('button', { class: 'primary', type: 'submit' }, 'Ara');
  const trendButton = h('button', { type: 'button', onClick: () => run('trends') }, 'Bugünün gündemi');

  const showQuota = () => {
    roll(state.usage);
    quota.textContent = state.settings.sources.youtube ? `YouTube bugün: ${state.usage.search}/${LIMITS.search} arama` : '';
  };

  const showExternal = () => {
    const q = input.value.trim();
    fill(external, q ? [h('span', {}, 'Tarayıcıda aç:'), EXTERNAL.map(([name, url]) => h('button', { class: 'chip', type: 'button', onClick: () => openLink(url(encodeURIComponent(q))) }, name))] : null);
  };

  function paintBatch() {
    const n = memory.selected.size;
    batch.hidden = !n;
    const picked = () => [...memory.selected.values()];
    const done = () => { memory.selected.clear(); paint(); };
    fill(batch, h('b', {}, `${n} konu seçildi`),
      h('button', { type: 'button', class: 'primary', onClick: () => { quickProduce(picked()); done(); } }, icon('bolt', 16), `${n} videoyu sırayla üret`),
      h('button', { type: 'button', onClick: async () => { await toQueue(picked()); done(); } }, 'Otomatik sıraya ekle'),
      h('button', { type: 'button', class: 'ghost', onClick: done }, 'Seçimi kaldır'));
  }

  // Seçili süzgeçlerden geçen içerikler.
  function visible() {
    const done = prefs.hideDone ? state.library.produced.slice(0, 150).map((p) => keywords(p.title)) : [];
    return sortItems(memory.result.items.filter((i) => (!memory.source || i.source === memory.source || i.also?.some((a) => a.source === memory.source))
      && (!memory.kind || (memory.kind === 'video') === (i.kind === 'video'))
      && !(prefs.hideDull && isDull(i))
      && !done.some((k) => alike(k, keywords(i.title)))), prefs.sort);
  }

  function toolbar(list) {
    const counts = new Map();
    for (const i of memory.result.items) counts.set(i.source, (counts.get(i.source) || 0) + 1);
    const pick = (key, value) => { memory[key] = value; memory.shown = PAGE; paint(); };
    return h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar-main' }, h('h2', {}, memory.label), h('span', { class: 'meta' }, `${list.length} konu`)),
      select(SORTS, prefs.sort, (x) => { prefs.sort = x; save('settings'); paint(); }, { 'aria-label': 'Sıralama' }),
      select([['', 'Bütün kaynaklar'], ...[...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, `${SOURCE_NAMES[k] || k} (${n})`])], memory.source, (x) => pick('source', x), { 'aria-label': 'Kaynağa göre süz' }),
      select([['', 'Video ve yazı'], ['video', 'Yalnız video'], ['text', 'Yalnız haber ve yazı']], memory.kind, (x) => pick('kind', x), { 'aria-label': 'Türe göre süz' }),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Görünüm' }, LAYOUTS.map(([key, label]) => h('button', {
        type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(prefs.layout === key), class: prefs.layout === key ? 'on' : '',
        onClick: () => { prefs.layout = key; save('settings'); paint(); },
      }, icon(key, 18)))));
  }

  const paint = () => {
    paintBatch();
    const res = memory.result;
    if (!res) {
      fill(results, empty('Ne hakkında video yapalım?', 'Bir konu yazıp ara ya da bugünün gündemini getir. Konular, dikkat çekme olasılığına göre 100 üzerinden puanlanır.',
        h('button', { class: 'primary large', onClick: () => run('trends') }, 'Bugünün gündemini getir')));
      return;
    }
    const list = visible();
    const options = { onProduce: app.produceFrom, selected: memory.selected, onSelect: paintBatch };
    const shown = list.slice(0, memory.shown);
    fill(results, toolbar(list),
      list.length
        ? h('div', { class: prefs.layout === 'cards' ? 'grid' : 'item-list' }, shown.map((i) => (prefs.layout === 'cards' ? itemCard(i, options) : itemRow(i, { ...options, layout: prefs.layout }))))
        : empty('Sonuç yok', 'Başka bir sözcük, daha geniş bir tarih aralığı ya da başka kaynaklar dene.'),
      list.length > shown.length ? h('button', { class: 'more', onClick: () => { memory.shown += PAGE; paint(); } }, `Daha fazla göster (${list.length - shown.length})`) : null,
      res.errors?.length ? h('details', { class: 'quiet' }, h('summary', {}, `${res.errors.length} kaynak yanıt vermedi`), errorList(res.errors)) : null);
  };

  async function run(kind) {
    const q = input.value.trim();
    if (kind === 'search' && !q) return input.focus();
    memory.q = q;
    if (kind === 'search') rememberSearch('discover', q).catch(() => {});
    const sources = enabledSources();
    if (!sources.length) return toast('En az bir kaynak seç.', 'error');
    searchButton.disabled = true;
    trendButton.disabled = true;
    fill(results, h('div', { class: 'loading' }, h('span', { class: 'spinner' }), kind === 'search' ? 'Kaynaklarda aranıyor…' : 'Gündem toplanıyor…'));
    try {
      memory.result = kind === 'search'
        ? await searchAll({ q, sources, length: memory.length, days: memory.days })
        : await trendingAll({ sources, length: memory.length });
      Object.assign(memory, { shown: PAGE, source: '', kind: '' });
      memory.selected.clear();
      memory.label = kind === 'search' ? `“${q}” sonuçları` : `${COUNTRIES[state.settings.country]?.name || ''} gündemi`;
      remember(memory.result.items, 'manual');
      await save('library');
    } catch (err) {
      memory.result = { items: [], errors: [{ source: 'uygulama', message: err.message }] };
    } finally {
      searchButton.disabled = false;
      trendButton.disabled = false;
      showQuota();
      if (results.isConnected) paint();
    }
    return undefined;
  }

  // Kaynak seçimi kalıcıdır; Ayarlar’daki listeyle aynıdır.
  const chips = h('div', { class: 'source-box' });
  function paintChips() {
    const all = SOURCE_GROUPS.flatMap(([, list]) => list.map(([k]) => k)).filter((k) => k !== 'rss');
    const setAll = async (on) => {
      for (const k of all) state.settings.sources[k] = on;
      paintChips();
      await save('settings');
    };
    fill(chips,
      SOURCE_GROUPS.map(([title, list]) => h('div', { class: 'chips' }, h('span', { class: 'group-name' }, title), list.filter(([k]) => k !== 'rss' || state.settings.customFeeds.length).map(([key, label]) => {
        const on = key === 'rss' || Boolean(state.settings.sources[key]);
        return h('button', {
          type: 'button', class: `chip ${on ? 'on' : ''}`, 'aria-pressed': String(on), dataset: { source: key },
          onClick: async () => {
            if (key === 'rss') return toast('Kendi akışlarını Ayarlar’dan kaldırabilirsin.');
            state.settings.sources[key] = !state.settings.sources[key];
            paintChips();
            return save('settings');
          },
        }, label);
      }))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'ghost small', onClick: () => setAll(true) }, 'Hepsini seç'),
        h('button', { type: 'button', class: 'ghost small', onClick: () => setAll(false) }, 'Hiçbirini seçme')));
    count.textContent = `Arama seçenekleri · ${enabledSources().length} kaynak açık`;
  }
  const count = h('span');
  const filters = h('div', { class: 'filters' },
    select([['any', 'Her uzunluk'], ['short', 'Kısa video (4 dk altı)'], ['medium', 'Orta (4–20 dk)'], ['long', 'Uzun (20 dk üstü)']], memory.length, (v) => { memory.length = v; }, { 'aria-label': 'Uzunluk' }),
    select([['0', 'Tüm zamanlar'], ['1', 'Son 24 saat'], ['7', 'Son 7 gün'], ['30', 'Son 30 gün'], ['365', 'Son 1 yıl']], String(memory.days), (v) => { memory.days = Number(v); }, { 'aria-label': 'Tarih' }),
    select(Object.entries(COUNTRIES).map(([k, c]) => [k, c.name]), state.settings.country, async (v) => { state.settings.country = v; await save('settings'); }, { 'aria-label': 'Ülke' }));
  paintChips();
  const advanced = h('details', { class: 'options' }, h('summary', {}, count), filters, chips,
    toggle('Sıkıcı içerikleri gizle (hava durumu, çekiliş, kur, burç…)', prefs.hideDull, (x) => { prefs.hideDull = x; save('settings'); paint(); }),
    toggle('Daha önce videosunu yaptığım konuları gizle', prefs.hideDone, (x) => { prefs.hideDone = x; save('settings'); paint(); }));

  input.addEventListener('input', showExternal);
  const tools = searchTools({ input, key: 'discover', onPick: () => run('search') });
  const form = h('form', { class: 'searchbar', onSubmit: (e) => { e.preventDefault(); run('search'); } }, input, tools.buttons, searchButton, trendButton);
  const topics = h('div', { class: 'stack' }, h('section', { class: 'panel hero' }, form, tools.panel, external, advanced), results);
  const link = h('div', {});
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['topics', 'Konu bul'], ['link', 'Video adresinden']].map(([key, label]) => h('button', { type: 'button', role: 'tab', dataset: { tab: key }, onClick: () => showTab(key) }, label)));
  function showTab(key) {
    memory.tab = key;
    for (const b of tabs.children) { b.classList.toggle('on', b.dataset.tab === key); b.setAttribute('aria-selected', String(b.dataset.tab === key)); }
    topics.hidden = key !== 'topics';
    link.hidden = key !== 'link';
    if (key === 'link' && !link.firstChild) link.append(linkPanel(app));
  }

  showQuota();
  showExternal();
  if (app.pendingSearch !== undefined) {
    const { q, trends } = app.pendingSearch;
    app.pendingSearch = undefined;
    memory.tab = 'topics';
    input.value = q || '';
    showExternal();
    queueMicrotask(() => run(trends ? 'trends' : 'search'));
  }
  showTab(memory.tab);
  paint();
  return h('div', { class: 'view' }, h('header', { class: 'view-head' }, h('h1', {}, 'Keşfet'), quota), tabs, topics, link, batch);
}
