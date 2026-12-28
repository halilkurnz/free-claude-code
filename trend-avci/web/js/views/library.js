// Kayıtlar: kaydedilenler, otomatik bulunanlar ve üretilen videolar.
import { h, clear, ago, clock, toast } from '../dom.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { itemCard, empty } from './common.js';
import { searchTools, rememberSearch } from './searchbox.js';

let tab = 'saved';
let needle = '';

export function libraryView(app) {
  const body = h('div');

  const items = () => {
    const all = Object.values(state.library.items);
    const list = tab === 'saved' ? all.filter((i) => i.saved) : tab === 'auto' ? all.filter((i) => i.from === 'auto') : all;
    const q = needle.toLocaleLowerCase('tr');
    return list.filter((i) => !q || `${i.title} ${i.snippet}`.toLocaleLowerCase('tr').includes(q))
      .sort((a, b) => b.seenAt - a.seenAt || b.metric - a.metric)
      .slice(0, 120);
  };

  const show = async (p) => {
    try {
      if (app.info.platform === 'android') await call('file.share', { path: p });
      else await call('file.reveal', { path: p });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const produced = () => {
    const list = state.library.produced;
    if (!list.length) return empty('Henüz video üretilmedi', 'Keşfet’te bir içeriğin altındaki “Özgün video” düğmesine bas veya Stüdyo’ya bir konu yaz.');
    return h('div', { class: 'list' }, list.map((v) => h('div', { class: 'row' },
      h('div', { class: 'row-main' }, h('b', {}, v.title), h('span', { class: 'meta' }, [v.name, v.size, clock(v.seconds), ago(v.at)].join(' · '))),
      h('button', { class: 'small', onClick: () => show(v.path) }, app.info.platform === 'android' ? 'Paylaş' : 'Klasörde göster'))));
  };

  const paint = () => {
    clear(body);
    if (tab === 'videos') {
      body.append(produced());
      return;
    }
    const list = items();
    body.append(list.length
      ? h('div', { class: 'grid' }, list.map((item) => itemCard(item, { onProduce: app.produceFrom })))
      : empty('Burada henüz bir şey yok', tab === 'saved' ? 'Beğendiğin içerikleri “Kaydet” ile buraya ekle.' : 'Arama yaptıkça ve otomatik mod çalıştıkça sonuçlar burada birikir.'));
  };

  const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['saved', 'Kaydedilenler'], ['auto', 'Otomatik bulunanlar'], ['all', 'Önbellek'], ['videos', 'Videolarım']]
    .map(([k, label]) => h('button', {
      class: k === tab ? 'on' : '', role: 'tab',
      onClick: (e) => {
        tab = k;
        tabs.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
        e.target.classList.add('on');
        paint();
      },
    }, label)));

  const clearCache = h('button', {
    class: 'ghost small',
    onClick: async () => {
      const { ok } = await call('ui.confirm', { message: 'Kaydetmediğin önbellek silinsin mi?' });
      if (!ok) return;
      for (const [id, item] of Object.entries(state.library.items)) if (!item.saved) delete state.library.items[id];
      await save('library');
      paint();
    },
  }, 'Önbelleği temizle');

  const filter = h('input', {
    type: 'search', placeholder: 'Kayıtlarda süz…', value: needle, maxLength: 200, 'aria-label': 'Kayıtlarda süz',
    onInput: (e) => { needle = e.target.value; paint(); },
    onChange: (e) => { rememberSearch('library', e.target.value).catch(() => {}); },
  });
  const tools = searchTools({ input: filter, key: 'library' });

  paint();
  return h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('h1', {}, 'Kayıtlar'), clearCache),
    tabs,
    h('div', { class: 'search-line' }, filter, tools.buttons),
    tools.panel,
    body);
}
