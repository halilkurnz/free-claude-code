// Ekranların ortak parçaları: içerik kartı, küçük resimler, hata listesi.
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

export function itemCard(item, { onProduce }) {
  const saved = Boolean(state.library.items[item.id]?.saved);
  const saveButton = h('button', { class: 'ghost small', onClick: () => toggleSaved(item, saveButton) }, saved ? 'Kaydedildi ✓' : 'Kaydet');
  const metric = item.metric ? `${compact(item.metric)} ${item.metricLabel}` : '';
  return h('article', { class: 'card' },
    thumbnail(item),
    h('div', { class: 'card-body' },
      h('div', { class: 'meta' },
        h('span', { class: `badge ${item.source}` }, SOURCE_NAMES[item.source] || item.source),
        [item.author !== SOURCE_NAMES[item.source] ? item.author : '', metric, ago(item.publishedAt)].filter(Boolean).join(' · ')),
      h('h3', {}, item.title),
      item.snippet ? h('p', { class: 'snippet' }, item.snippet) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'primary small', onClick: () => onProduce(item, 'original') }, 'Özgün video'),
        h('button', { class: 'small', onClick: () => onProduce(item, 'similar') }, 'Benzer video'),
        saveButton,
        item.url ? h('button', { class: 'ghost small', onClick: () => openLink(item.url) }, 'Aç') : null)));
}

export function errorList(errors) {
  if (!errors?.length) return null;
  return h('div', { class: 'notice warn' }, errors.map((e) => h('div', {}, h('b', {}, `${SOURCE_NAMES[e.source] || e.source}: `), e.message)));
}

export function empty(title, text, action) {
  return h('div', { class: 'empty-state' }, h('h3', {}, title), h('p', {}, text), action || null);
}
