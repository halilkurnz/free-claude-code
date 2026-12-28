// Keşfet’teki "Video adresinden üret" bölümü.
import { h, fill, toast } from '../dom.js';
import { state, save } from '../store.js';
import { describeLink } from '../sources/link.js';
import { itemCard } from './common.js';
import { roll } from '../quota.js';
import { saveText } from '../media/produce.js';

const memory = { url: '', notes: '', result: null, busy: false };

export function linkPanel(app) {
  const url = h('input', { type: 'url', class: 'link-url', placeholder: 'https://www.youtube.com/watch?v=…', maxLength: 1000, value: memory.url, 'aria-label': 'Video adresi', onInput: (e) => { memory.url = e.target.value; } });
  const notes = h('textarea', { class: 'link-notes', rows: 2, maxLength: 1500, placeholder: 'İstersen: videoda ne anlatılıyor, sen neyi farklı yapmak istiyorsun?', value: memory.notes, onInput: (e) => { memory.notes = e.target.value; } });
  const go = h('button', { type: 'submit', class: 'primary' }, 'Videoyu incele');
  const output = h('div', { class: 'link-result' });

  function paint(status = '') {
    go.disabled = memory.busy;
    if (memory.busy) return fill(output, h('p', { class: 'meta', role: 'status' }, status || 'İnceleniyor…'));
    if (!memory.result) return fill(output);
    const { item, warnings } = memory.result;
    return fill(output,
      warnings.length ? h('div', { class: 'notice warn' }, warnings.map((w) => h('div', {}, w))) : null,
      h('div', { class: 'cards' }, itemCard(item, { onProduce: app.produceFrom })),
      item.analysis ? h('details', {}, h('summary', {}, 'İnceleme notları'), h('pre', { class: 'link-analysis' }, item.analysis)) : null,
      h('button', { type: 'button', class: 'ghost small', onClick: async () => {
        try {
          await saveText(`inceleme ${item.title.slice(0, 80)}.txt`, [item.title, item.url, item.author, '', item.snippet, '', item.analysis].join('\r\n'));
          toast('Metin dosyası kaydedildi.');
        } catch (err) {
          toast(err.message, 'error');
        }
      } }, 'Notları metin dosyası yap'));
  }

  const form = h('form', { class: 'link-form', onSubmit: async (e) => {
    e.preventDefault();
    if (memory.busy || !memory.url.trim()) return;
    memory.busy = true;
    memory.result = null;
    paint();
    try {
      roll(state.usage);
      memory.result = await describeLink({ url: memory.url, notes: memory.notes, settings: state.settings, usage: state.usage, onProgress: paint });
      await save('usage');
    } catch (err) {
      toast(err.message, 'error', 12000);
    } finally {
      memory.busy = false;
      paint();
    }
  } }, h('div', { class: 'searchbar' }, url, go), notes);

  paint();
  return h('details', { class: 'panel link-panel', open: true },
    h('summary', {}, h('b', {}, '🔗 Video adresinden içerik üret')),
    h('p', { class: 'meta' }, 'YouTube, TikTok, Vimeo, Dailymotion ya da başka bir sitedeki videonun adresini yapıştır. Aynı konuda özgün yeni bir video hazırlanır; o videonun görüntüsü, sesi ve cümleleri kopyalanmaz.'),
    form, output);
}
