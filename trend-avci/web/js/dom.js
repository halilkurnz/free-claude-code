// Küçük DOM yardımcısı. Dışarıdan gelen metin her zaman düz metin olarak eklenir (innerHTML yok).
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') value = v; // alt öğeler eklendikten sonra atanır (select için)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, children);
  if (value !== undefined) el.value = value;
  return el;
}

export function add(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

// Ekrandan kalkan video arkada çalmayı ve dosyayı okumayı sürdürmesin.
export function dropVideos(el) {
  for (const v of el.querySelectorAll('video')) {
    v.pause();
    v.removeAttribute('src');
    v.load();
  }
}

// İçeriği yeniler; dizileri düzleştirir, boş değerleri atlar.
export const fill = (el, ...children) => add(clear(el), children);

export function toast(message, kind = 'info', ms = 4500) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast ${kind}` }, message);
  box.append(t);
  setTimeout(() => t.remove(), ms);
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
}

// Birden fazla düğmeden oluşan alanlar <label> içine konmaz.
export function group(label, control) {
  return h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'field-label' }, label), control);
}

export function select(options, value, onChange, props = {}) {
  return h('select', { ...props, value, onChange: (e) => onChange(e.target.value) },
    options.map(([v, label]) => h('option', { value: v }, label)));
}

export function toggle(label, checked, onChange) {
  return h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }),
    h('span', { class: 'switch-ui', 'aria-hidden': 'true' }),
    h('span', {}, label));
}

const SWATCHES = [['#ffffff', 'Beyaz'], ['#ffd400', 'Sarı'], ['#f4622d', 'Turuncu'], ['#ef3e5c', 'Kırmızı'], ['#45c486', 'Yeşil'], ['#35a7ff', 'Mavi'], ['#b46bff', 'Mor'], ['#111111', 'Siyah']];

// Renk seçimi. Android WebView renk penceresi açamadığı için hazır renkler de sunulur.
export function colorPicker(value, onChange) {
  const box = h('div', { class: 'swatches' });
  let current = value;
  const custom = window.AndroidBridge ? null : h('input', { type: 'color', value, 'aria-label': 'Başka renk', onChange: (e) => choose(e.target.value) });
  const buttons = SWATCHES.map(([color, name]) => h('button', { type: 'button', class: 'swatch', title: name, 'aria-label': name, style: { background: color }, onClick: () => choose(color) }));
  const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SWATCHES[i][0] === current)));
  function choose(color) {
    current = color;
    if (custom) custom.value = color;
    mark();
    onChange(color);
  }
  mark();
  return add(box, [buttons, custom]);
}

const NUMBER = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
export const compact = (n) => (Number.isFinite(n) ? NUMBER.format(n) : '');

export function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} dk önce`;
  if (s < 86400) return `${Math.round(s / 3600)} saat önce`;
  if (s < 86400 * 45) return `${Math.round(s / 86400)} gün önce`;
  return new Date(ts).toLocaleDateString('tr-TR');
}

export function clock(seconds) {
  const s = Math.round(seconds || 0);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
