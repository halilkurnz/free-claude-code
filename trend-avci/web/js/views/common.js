// Ekranların ortak parçaları: içerik kartı, küçük resimler, hata listesi.
import { icon } from '../icons.js';
import { quickProduce } from '../quick.js';
import { engine } from '../auto/engine.js';
import { h, ago, compact, clock, toast } from '../dom.js';
import { call } from '../native.js';
import { getBytes } from '../net.js';
import { state, save } from '../store.js';
import { SOURCE_NAMES } from '../sources/index.js';

const thumbs = new Map();

export const openLink = (url) => call('ui.openExternal', { url }).catch((e) => toast(e.message, 'error'));

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    observer.unobserve(e.target);
    loadThumb(e.target);
  }
}, { rootMargin: '300px' });

async function loadThumb(img) {
  const url = img.dataset.src;
  try {
    if (!thumbs.has(url)) {
      thumbs.set(url, getBytes(url).then(({ bytes, type }) => URL.createObjectURL(new Blob([bytes], { type }))));
      if (thumbs.size > 300) {
        const [first, p] = thumbs.entries().next().value;
        thumbs.delete(first);
        p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
      }
    }
    img.src = await thumbs.get(url);
  } catch {
    img.closest('.thumb')?.classList.add('empty');
  }
}

function thumbnail(item) {
  const box = h('div', { class: `thumb ${item.kind}` });
  if (item.thumbnail) {
    const img = h('img', { alt: '', dataset: { src: item.thumbnail } });
    box.append(img);
    observer.observe(img);
  } else {
    box.classList.add('empty');
  }
  if (item.duration) box.append(h('span', { class: 'duration' }, clock(item.duration)));
  return box;
}

export async function toggleSaved(item, button) {
  const lib = state.library.items;
  const entry = lib[item.id] || (lib[item.id] = { ...item, from: 'manual', firstSeen: Date.now(), seenAt: Date.now(), saved: false });
  entry.saved = !entry.saved;
  if (button) button.textContent = entry.saved ? 'Kaydedildi ✓' : 'Kaydet';
  await save('library');
}

// Konu puanı: rengi ve nedeniyle birlikte.
export function scoreBadge(item) {
  if (!item.score) return null;
  const level = item.score >= 70 ? 'high' : item.score >= 45 ? 'mid' : 'low';
  return h('span', { class: `score ${level}`, title: `Dikkat puanı: 100 üzerinden ${item.score}` }, String(item.score));
}

export async function toQueue(items) {
  await engine.enqueue(items);
  toast(state.auto.enabled && state.auto.produce ? 'Otomatik sıraya eklendi.' : 'Sıraya eklendi. Üretilmesi için Otomatik → Plan’da üretimi seçip Başlat’a bas.', 'info', 7000);
}

const quickButton = (item) => h('button', { class: 'small quick', title: 'Stüdyoya girmeden, geçerli ayarlarla üret', onClick: () => quickProduce([item]) }, icon('bolt', 15), 'Hızlı üret');

// layout: cards (kart) · list (ayrıntılı liste) · rows (sıkışık liste). selected: toplu seçim kümesi.
export function itemRow(item, { onProduce, layout, selected = null, onSelect = () => {} }) {
  const saved = Boolean(state.library.items[item.id]?.saved);
  const saveButton = h('button', { class: 'ghost small', onClick: () => toggleSaved(item, saveButton) }, saved ? 'Kaydedildi ✓' : 'Kaydet');
  const facts = [item.author !== SOURCE_NAMES[item.source] ? item.author : '', item.metric ? `${compact(item.metric)} ${item.metricLabel}` : '', ago(item.publishedAt)].filter(Boolean).join(' · ');
  return h('article', { class: `item-row ${layout}` },
    selected ? pickBox(item, selected, onSelect) : null,
    scoreBadge(item),
    layout === 'list' ? thumbnail(item) : null,
    h('div', { class: 'row-main' },
      h('h3', {}, item.title),
      h('div', { class: 'meta' }, h('span', { class: `badge ${item.source}` }, SOURCE_NAMES[item.source] || item.source), facts),
      layout === 'list' ? whyLine(item) : null),
    h('div', { class: 'actions' },
      h('button', { class: 'primary small', onClick: () => onProduce(item, 'original') }, 'Stüdyo'),
      quickButton(item),
      layout === 'list' ? [saveButton, h('button', { class: 'ghost small', onClick: () => toQueue([item]) }, 'Sıraya ekle'), item.url ? h('button', { class: 'ghost small', onClick: () => openLink(item.url) }, 'Aç') : null] : null));
}

const pickBox = (item, selected, onSelect) => h('input', {
  type: 'checkbox', class: 'pick', checked: selected.has(item.id), 'aria-label': `Seç: ${item.title}`,
  onChange: (e) => { if (e.target.checked) selected.set(item.id, item); else selected.delete(item.id); onSelect(); },
});

const whyLine = (item) => (item.why?.length ? h('div', { class: 'why' }, item.why.map((w) => h('span', {}, w))) : null);

export function itemCard(item, { onProduce, selected = null, onSelect = () => {} }) {
  const saved = Boolean(state.library.items[item.id]?.saved);
  const saveButton = h('button', { class: 'ghost small', onClick: () => toggleSaved(item, saveButton) }, saved ? 'Kaydedildi ✓' : 'Kaydet');
  const metric = item.metric ? `${compact(item.metric)} ${item.metricLabel}` : '';
  return h('article', { class: 'card' },
    h('div', { class: 'card-top' }, selected ? pickBox(item, selected, onSelect) : null, scoreBadge(item)),
    thumbnail(item),
    h('div', { class: 'card-body' },
      h('div', { class: 'meta' },
        h('span', { class: `badge ${item.source}` }, SOURCE_NAMES[item.source] || item.source),
        [item.author !== SOURCE_NAMES[item.source] ? item.author : '', metric, ago(item.publishedAt)].filter(Boolean).join(' · ')),
      h('h3', {}, item.title),
      whyLine(item),
      item.snippet ? h('p', { class: 'snippet' }, item.snippet) : null,
      item.also?.length ? h('details', { class: 'also' }, h('summary', {}, `Aynı konuda ${item.also.length} içerik daha`),
        item.also.map((o) => h('button', { type: 'button', class: 'link', onClick: () => openLink(o.url) }, `${SOURCE_NAMES[o.source] || o.source}: ${o.title}`))) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'primary small', onClick: () => onProduce(item, 'original') }, 'Stüdyoda hazırla'),
        quickButton(item),
        saveButton,
        h('button', { class: 'ghost small', onClick: () => toQueue([item]) }, 'Sıraya ekle'),
        item.url ? h('button', { class: 'ghost small', onClick: () => openLink(item.url) }, 'Aç') : null)));
}

export function errorList(errors) {
  if (!errors?.length) return null;
  return h('div', { class: 'notice warn' }, errors.map((e) => h('div', {}, h('b', {}, `${SOURCE_NAMES[e.source] || e.source}: `), e.message)));
}

export function empty(title, text, action) {
  return h('div', { class: 'empty-state' }, h('h3', {}, title), h('p', {}, text), action || null);
}
