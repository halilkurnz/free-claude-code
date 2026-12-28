// Keşfet: elle arama ve trendler.
import { h, clear, fill, select, toast } from '../dom.js';
import { state, save, remember } from '../store.js';
import { searchAll, trendingAll, enabledSources, SOURCE_NAMES, SOURCE_GROUPS, EXTERNAL, COUNTRIES } from '../sources/index.js';
import { roll, LIMITS } from '../quota.js';
import { itemCard, errorList, empty, openLink } from './common.js';
import { searchTools, rememberSearch } from './searchbox.js';
import { linkPanel } from './link-panel.js';

// Ekrandan çıkıp dönünce sonuçlar kaybolmasın.
const memory = { q: '', length: 'any', days: 0, sort: 'mixed', result: null, label: '' };

export function discoverView(app) {
  const results = h('div', { class: 'results' });
  const input = h('input', { type: 'search', class: 'search-input', placeholder: 'Her konuda ara: ekonomi, uzay, yemek tarifi…', value: memory.q, maxLength: 200 });
  const external = h('div', { class: 'external' });
  const quota = h('span', { class: 'quota' });
  const searchButton = h('button', { class: 'primary', type: 'submit' }, 'Ara');
  const trendButton = h('button', { type: 'button', onClick: () => run('trends') }, 'Trendleri getir');

  const showQuota = () => {
    roll(state.usage);
    quota.textContent = state.settings.sources.youtube ? `YouTube bugün: ${state.usage.search}/${LIMITS.search} arama` : '';
  };

  const showExternal = () => {
    clear(external);
    const q = input.value.trim();
    if (!q) return;
    external.append(h('span', {}, 'Tarayıcıda ara:'),
      ...EXTERNAL.map(([name, url]) => h('button', { class: 'chip', type: 'button', onClick: () => openLink(url(encodeURIComponent(q))) }, name)));
  };

  const paint = () => {
    clear(results);
    const res = memory.result;
    if (!res) {
      results.append(empty('Bir konu yaz veya trendleri getir', 'YouTube sonuçları için Ayarlar’dan ücretsiz bir YouTube API anahtarı eklemen gerekir. Diğer kaynaklar anahtarsız çalışır.',
        h('button', { class: 'primary', onClick: () => app.go('settings') }, 'Anahtar ekle')));
      return;
    }
    results.append(h('h2', {}, memory.label), errorList(res.errors) || '');
    if (!res.items.length) results.append(empty('Sonuç yok', 'Başka bir sözcük veya daha geniş bir tarih aralığı dene.'));
    else results.append(h('div', { class: 'grid' }, res.items.map((item) => itemCard(item, { onProduce: app.produceFrom }))));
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
    clear(results).append(h('div', { class: 'loading' }, 'Aranıyor…'));
    try {
      memory.result = kind === 'search'
        ? await searchAll({ q, sources, length: memory.length, days: memory.days, sort: memory.sort })
        : await trendingAll({ sources, length: memory.length, sort: memory.sort });
      memory.label = kind === 'search' ? `“${q}” için ${memory.result.items.length} sonuç` : `${COUNTRIES[state.settings.country]?.name || ''} trendleri`;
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
  const chips = h('details', { class: 'source-box', open: true });
  function paintChips() {
    const selectable = SOURCE_GROUPS.map(([title, list]) => [title, list.filter(([k]) => k !== 'rss' || state.settings.customFeeds.length)]);
    const all = selectable.flatMap(([, list]) => list.map(([k]) => k)).filter((k) => k !== 'rss');
    const setAll = async (on) => {
      for (const k of all) state.settings.sources[k] = on;
      paintChips();
      await save('settings');
    };
    fill(chips,
      h('summary', {}, `Kaynaklar (${enabledSources().length} seçili)`),
      selectable.map(([title, list]) => h('div', { class: 'chips' }, h('span', { class: 'group-name' }, title), list.map(([key, label]) => {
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
  }
  paintChips();

  const filters = h('div', { class: 'filters' },
    select([['any', 'Her uzunluk'], ['short', 'Kısa video (4 dk altı)'], ['medium', 'Orta (4–20 dk)'], ['long', 'Uzun (20 dk üstü)']], memory.length, (v) => { memory.length = v; }, { 'aria-label': 'Uzunluk' }),
    select([['0', 'Tüm zamanlar'], ['1', 'Son 24 saat'], ['7', 'Son 7 gün'], ['30', 'Son 30 gün'], ['365', 'Son 1 yıl']], String(memory.days), (v) => { memory.days = Number(v); }, { 'aria-label': 'Tarih' }),
    select([['mixed', 'Öne çıkanlar'], ['views', 'En çok izlenen / okunan'], ['recent', 'En yeni']], memory.sort, (v) => { memory.sort = v; }, { 'aria-label': 'Sıralama' }),
    select(Object.entries(COUNTRIES).map(([k, c]) => [k, c.name]), state.settings.country, async (v) => { state.settings.country = v; await save('settings'); }, { 'aria-label': 'Ülke' }));

  input.addEventListener('input', showExternal);
  const tools = searchTools({ input, key: 'discover', onPick: () => run('search') });
  const form = h('form', { class: 'searchbar', onSubmit: (e) => { e.preventDefault(); run('search'); } }, input, tools.buttons, searchButton, trendButton);

  showQuota();
  showExternal();
  paint();
  if (app.pendingSearch !== undefined) {
    const { q, trends } = app.pendingSearch;
    app.pendingSearch = undefined;
    input.value = q || '';
    showExternal();
    queueMicrotask(() => run(trends ? 'trends' : 'search'));
  }
  return h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('h1', {}, 'Keşfet'), quota),
    form, tools.panel, linkPanel(app), chips, filters, external, results);
}
