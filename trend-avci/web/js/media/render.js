// Kareleri çizen kısım: görsel/klip hareketi, geçiş, kapak yazısı, altyazı, ilerleme çubuğu, filigran.
import { makeLines } from './align.js';
import { ClipReader } from './clips.js';

const BASE = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const FACTOR = { 720: 2 / 3, 1080: 1, 2160: 2 };
const SYSTEM_FONT = '"Segoe UI", Roboto, "Noto Sans", system-ui, sans-serif';
const RTL = /^(ar|fa|he|ur)/;
const FADE = 0.35;

// [kimlik, ad, yazı tipi ailesi] — yalnızca cihazda hazır bulunan yazı tipleri.
export const CAPTION_FONTS = [
  ['system', 'Düz (sistem)', SYSTEM_FONT],
  ['impact', 'Kalın başlık', 'Impact, "Arial Black", "Roboto Condensed", sans-serif-condensed, sans-serif'],
  ['condensed', 'Dar', '"Arial Narrow", "Roboto Condensed", sans-serif-condensed, sans-serif'],
  ['rounded', 'Yumuşak', '"Trebuchet MS", "Nunito", "Segoe UI", sans-serif'],
  ['serif', 'Tırnaklı (kitap)', 'Georgia, "Noto Serif", "Times New Roman", serif'],
  ['mono', 'Daktilo', 'Consolas, "Courier New", "Droid Sans Mono", monospace'],
  ['casual', 'El yazısı havası', '"Comic Sans MS", "Segoe Print", casual, cursive'],
];

// [kimlik, ad, seçilince uygulanan ayarlar]
export const CAPTION_STYLES = [
  ['bold', 'Kalın kontur', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionOutline: '#000000', captionFont: 'system' }],
  ['karaoke', 'Karaoke (kutulu vurgu)', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionOutline: '#000000', captionFont: 'system' }],
  ['pop', 'Zıplayan sözcük', { captionColor: '#ffffff', captionHighlight: '#39ff88', captionOutline: '#000000', captionFont: 'impact' }],
  ['single', 'Tek tek büyük sözcük', { captionColor: '#ffffff', captionHighlight: '#ffffff', captionOutline: '#000000', captionFont: 'impact', captionUppercase: true }],
  ['fill', 'Dolan renk', { captionColor: '#ffffff', captionHighlight: '#ff7a3d', captionOutline: '#000000', captionFont: 'system' }],
  ['type', 'Daktilo (söylendikçe yazılır)', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionOutline: '#000000', captionFont: 'mono' }],
  ['neon', 'Neon parlama', { captionColor: '#ffffff', captionHighlight: '#ff2bd6', captionFont: 'rounded' }],
  ['gradient', 'Renk geçişli', { captionColor: '#ffe259', captionHighlight: '#ff4e50', captionOutline: '#1a0b00', captionFont: 'impact' }],
  ['underline', 'Altı çizili vurgu', { captionColor: '#ffffff', captionHighlight: '#38b6ff', captionOutline: '#000000', captionFont: 'system' }],
  ['box', 'Yarı saydam kutu', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionBox: '#080a0e', captionBoxOpacity: 72, captionFont: 'system' }],
  ['banner', 'Haber bandı', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionBox: '#b3121b', captionBoxOpacity: 92, captionFont: 'condensed' }],
  ['bubble', 'Konuşma balonu', { captionColor: '#14171f', captionHighlight: '#ffd400', captionBox: '#ffffff', captionBoxOpacity: 96, captionFont: 'rounded' }],
  ['cinema', 'Sinema altyazısı', { captionColor: '#ffe45c', captionHighlight: '#ffe45c', captionOutline: '#000000', captionFont: 'system' }],
  ['clean', 'Sade gölgeli', { captionColor: '#ffffff', captionHighlight: '#ffd400', captionFont: 'system' }],
];

export function dimensions(format, quality, scale = 1) {
  const [w, h] = BASE[format] || BASE['9:16'];
  const f = (FACTOR[quality] || 1) * scale;
  const even = (v) => Math.max(2, Math.round((v * f) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export const wordsPerLine = (style) => (style.captionStyle === 'single' ? 1 : Number(style.captionWords) || 0);

// Altyazı bloğunun merkezi (0..1). Kullanıcı sürüklediyse onun konumu geçerlidir.
export function captionAnchor(style, portrait) {
  const x = style.captionX > 0 ? style.captionX : 0.5;
  if (style.captionY > 0) return { x, y: style.captionY };
  const y = style.captionPosition === 'top' ? 0.2 : style.captionPosition === 'middle' ? 0.5 : portrait ? 0.71 : 0.83;
  return { x, y };
}

export function logoRect(brand, W, H, bitmap) {
  const w = Math.min(W, H) * (Math.min(60, Math.max(4, brand.logoSize)) / 100);
  const h = (w * bitmap.height) / bitmap.width;
  const m = Math.min(W, H) * 0.035;
  const spots = {
    tl: [m, m * 1.4], tr: [W - w - m, m * 1.4], bl: [m, H - h - m], br: [W - w - m, H - h - m],
    c: [(W - w) / 2, (H - h) / 2], custom: [brand.logoX * W - w / 2, brand.logoY * H - h / 2],
  };
  const [x, y] = spots[brand.logoPosition] || spots.tr;
  return { x: Math.min(W - w, Math.max(0, x)), y: Math.min(H - h, Math.max(0, y)), w, h };
}

function cover(ctx, img, W, H, zoom, panX, panY) {
  const s = Math.max(W / img.width, H / img.height) * zoom;
  const w = img.width * s;
  const h = img.height * s;
  ctx.drawImage(img, (W - w) * (0.5 + panX), (H - h) * (0.5 + panY), w, h);
}

function blurredBackdrop(img, W, H) {
  const small = new OffscreenCanvas(Math.max(2, W >> 3), Math.max(2, H >> 3));
  const c = small.getContext('2d');
  c.filter = 'blur(6px) brightness(0.5)';
  cover(c, img, small.width, small.height, 1.15, 0, 0);
  return small;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function wrap(ctx, items, maxWidth, gap) {
  const lines = [[]];
  let width = 0;
  for (const it of items) {
    const w = ctx.measureText(it.label).width;
    if (lines[lines.length - 1].length && width + gap + w > maxWidth) {
      lines.push([]);
      width = 0;
    }
    const line = lines[lines.length - 1];
    width += (line.length ? gap : 0) + w;
    line.push({ ...it, w });
  }
  return lines;
}

const rgba = (hex, opacity) => {
  const n = Number.parseInt(String(hex).slice(1), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(100, Math.max(0, opacity)) / 100})`;
};

const lineWidth = (line, gap) => line.reduce((s, x) => s + x.w, 0) + gap * (line.length - 1);

const SIZE = { single: 1.8, clean: 0.82, cinema: 0.78, banner: 0.88, type: 0.85, box: 0.95 };

// Bir altyazı satırını (ve varsa ikinci dili) çizer; kapladığı alanı döndürür.
function captions(ctx, W, H, t, cue, style, language) {
  const portrait = H > W;
  const second = cue.sub && style.subMode !== 'main' ? cue.sub : '';
  const onlySecond = style.subMode === 'second' && second;
  const kind = style.captionStyle;
  const base = W * (portrait ? 0.066 : W === H ? 0.052 : 0.036) * (style.captionScale / 100);
  const size = Math.round(base * (SIZE[kind] || 1));
  const family = (CAPTION_FONTS.find((f) => f[0] === style.captionFont) || CAPTION_FONTS[0])[2];
  const font = (px) => `800 ${px}px ${family}`;
  const upper = (text, lang) => (style.captionUppercase ? text.toLocaleUpperCase(lang) : text);
  const { x: ax, y: ay } = captionAnchor(style, portrait);
  const mainLanguage = onlySecond ? style.subLanguage : language;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.font = font(size);
  const gap = size * 0.28;
  const items = onlySecond
    ? second.split(/\s+/).map((s) => ({ label: upper(s, mainLanguage) }))
    : cue.words.map((w) => ({ label: upper(w.text, language), word: w }));
  const lines = wrap(ctx, items, W * 0.86, gap);
  const lineH = size * 1.32;

  const subSize = Math.round(size * (Math.min(120, Math.max(40, style.subScale)) / 100) * (kind === 'single' ? 0.6 : 1));
  let subLines = [];
  if (second && !onlySecond) {
    ctx.font = font(subSize);
    subLines = wrap(ctx, second.split(/\s+/).map((s) => ({ label: upper(s, style.subLanguage) })), W * 0.86, subSize * 0.28);
    ctx.font = font(size);
  }
  const subH = subSize * 1.3;

  const mainW = Math.max(...lines.map((l) => lineWidth(l, gap)));
  const subW = subLines.length ? Math.max(...subLines.map((l) => lineWidth(l, subSize * 0.28))) : 0;
  const width = Math.max(mainW, subW);
  const height = lineH * lines.length + (subLines.length ? subH * subLines.length + size * 0.2 : 0);
  const cx = Math.min(W - width / 2 - size * 0.4, Math.max(width / 2 + size * 0.4, ax * W));
  const top = Math.min(H - height - size * 0.3, Math.max(size * 0.3, ay * H - height / 2));

  if (kind === 'box' || kind === 'banner' || kind === 'bubble') {
    ctx.fillStyle = rgba(style.captionBox, style.captionBoxOpacity);
    const padX = size * 0.55;
    const padY = size * 0.14;
    if (kind === 'banner') ctx.fillRect(0, top - padY, W, height + padY * 2);
    else roundRect(ctx, cx - width / 2 - padX, top - padY, width + padX * 2, height + padY * 2, kind === 'bubble' ? size * 0.7 : size * 0.3);
    if (kind === 'bubble') {
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.45, top + height + padY - 1);
      ctx.lineTo(cx, top + height + padY + size * 0.55);
      ctx.lineTo(cx + size * 0.45, top + height + padY - 1);
      ctx.fill();
    }
  }

  let gradient = null;
  if (kind === 'gradient') {
    gradient = ctx.createLinearGradient(0, top, 0, top + lineH * lines.length);
    gradient.addColorStop(0.15, style.captionColor);
    gradient.addColorStop(0.85, style.captionHighlight);
  }
  const outline = (label, x, y, px, weight) => {
    ctx.lineWidth = px * weight;
    ctx.strokeStyle = style.captionOutline;
    ctx.strokeText(label, x, y);
  };

  const rtl = RTL.test(mainLanguage);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  let y = top + lineH / 2;
  for (const line of lines) {
    const total = lineWidth(line, gap);
    let x = rtl ? cx + total / 2 : cx - total / 2;
    for (const item of line) {
      const left = rtl ? x - item.w : x;
      x = rtl ? x - item.w - gap : x + item.w + gap;
      const w = item.word;
      const active = Boolean(w) && t >= w.start && t < w.end;
      const spoken = !w || t >= w.start;
      if (kind === 'type' && !spoken) continue;
      let fill = active ? style.captionHighlight : style.captionColor;
      let scale = 1;
      if (kind === 'fill') fill = w && spoken ? style.captionHighlight : style.captionColor;
      if (kind === 'cinema') fill = style.captionColor;
      if (kind === 'pop' && active) scale = 1.2;
      if (kind === 'single' && w) scale = 1 + 0.25 * Math.max(0, 1 - (t - w.start) / 0.12);
      ctx.save();
      if (scale !== 1) {
        const mid = left + item.w / 2;
        ctx.translate(mid, y);
        ctx.scale(scale, scale);
        ctx.translate(-mid, -y);
      }
      if ((kind === 'karaoke' || kind === 'bubble') && active) {
        ctx.fillStyle = style.captionHighlight;
        roundRect(ctx, left - size * 0.14, y - size * 0.64, item.w + size * 0.28, size * 1.24, size * 0.2);
        fill = '#10131a';
      } else if (kind === 'neon') {
        ctx.shadowColor = active ? style.captionHighlight : style.captionHighlight;
        ctx.shadowBlur = size * (active ? 0.9 : 0.45);
        ctx.lineWidth = size * 0.07;
        ctx.strokeStyle = style.captionHighlight;
        ctx.strokeText(item.label, left, y);
        fill = '#ffffff';
      } else if (kind === 'clean') {
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = size * 0.25;
      } else if (kind === 'cinema') {
        outline(item.label, left, y, size, 0.14);
      } else if (kind !== 'box' && kind !== 'banner' && kind !== 'bubble') {
        outline(item.label, left, y, size, 0.2);
      }
      ctx.fillStyle = gradient && !active ? gradient : fill;
      ctx.fillText(item.label, left, y);
      if (kind === 'underline' && active) {
        ctx.fillStyle = style.captionHighlight;
        ctx.fillRect(left, y + size * 0.56, item.w, size * 0.14);
      }
      ctx.restore();
    }
    y += lineH;
  }

  if (subLines.length) {
    ctx.font = font(subSize);
    const subRtl = RTL.test(style.subLanguage);
    ctx.direction = subRtl ? 'rtl' : 'ltr';
    let sy = top + lineH * lines.length + size * 0.2 + subH / 2;
    for (const line of subLines) {
      const space = subSize * 0.28;
      const total = lineWidth(line, space);
      let x = subRtl ? cx + total / 2 : cx - total / 2;
      for (const item of line) {
        const left = subRtl ? x - item.w : x;
        x = subRtl ? x - item.w - space : x + item.w + space;
        if (kind !== 'box' && kind !== 'banner' && kind !== 'bubble') outline(item.label, left, sy, subSize, 0.18);
        ctx.fillStyle = kind === 'bubble' ? '#3a4157' : style.subColor;
        ctx.fillText(item.label, left, sy);
      }
      sy += subH;
    }
  }
  ctx.restore();
  return { x: cx - width / 2, y: top, w: width, h: height };
}

function banner(ctx, W, H, age, hold, text, color, language) {
  if (!text || age < 0 || age > hold) return;
  const alpha = Math.min(1, age / 0.25, (hold - age) / 0.4);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.direction = RTL.test(language) ? 'rtl' : 'ltr';
  const size = Math.round(Math.min(W, H) * 0.085);
  ctx.font = `900 ${size}px ${SYSTEM_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = text.toLocaleUpperCase(language).split(/\s+/).map((w) => ({ label: w }));
  const lines = wrap(ctx, words, W * 0.8, size * 0.28).slice(0, 4);
  const lineH = size * 1.3;
  let y = H * (H > W ? 0.26 : 0.3) - ((lines.length - 1) * lineH) / 2;
  for (const line of lines) {
    const label = line.map((x) => x.label).join(' ');
    const w = ctx.measureText(label).width + size * 0.6;
    ctx.fillStyle = color;
    roundRect(ctx, (W - w) / 2, y - lineH * 0.46, w, lineH * 0.94, size * 0.18);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, W / 2, y + size * 0.03);
    y += lineH;
  }
  ctx.restore();
}

// Ekranda o an görünecek satır: bir sonraki başlayana (ya da konuşma bitene) kadar kalır.
export function cueAt(scene, t) {
  const cues = scene.cues;
  for (let i = cues.length - 1; i >= 0; i -= 1) {
    if (t >= cues[i].start - 0.05) {
      const next = cues[i + 1];
      // linger: gerçek kayıtta uzun duraklama olabilir; satır konuşma bittikten bu kadar sonra kalkar.
      const until = scene.linger ? Math.min(next?.start ?? Infinity, cues[i].end + scene.linger) : next ? next.start : Math.max(cues[i].end, scene.voiceEnd) + 0.25;
      return t < until ? cues[i] : null;
    }
  }
  return null;
}

// scenes: [{ start, voiceEnd, end, cues?, narration, chapter?, visual }]
export function createRenderer({ width: W, height: H, scenes, duration, style, brand, language, title, logo = null }) {
  const portrait = H > W;
  for (const s of scenes) {
    if (!s.cues) {
      s.cues = makeLines(s.narration, [], s.voiceEnd - s.start, language, portrait, wordsPerLine(style))
        .map((c) => ({ start: c.start + s.start, end: c.end + s.start, words: c.words.map((w) => ({ text: w.text, start: w.start + s.start, end: w.end + s.start })) }));
    }
  }

  const stills = new Map(); // sahne no -> açılmış resim
  const clips = new Map(); // sahne no -> klip okuyucu
  const frames = new Map(); // sahne no -> o anki klip karesi
  const backdrops = new Map();
  const broken = new Set();

  const sceneAt = (t) => {
    let lo = 0;
    let hi = scenes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (t < scenes[mid].end) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };

  const visible = (t) => {
    const i = sceneAt(t);
    return i > 0 && t - scenes[i].start < FADE ? [i - 1, i] : [i];
  };

  async function load(i, t) {
    const s = scenes[i];
    const v = s.visual;
    if (!v) return;
    if (v.kind === 'video' && !broken.has(i)) {
      try {
        if (!clips.has(i)) clips.set(i, new ClipReader(v.blob, { start: v.start, length: v.length }));
        frames.set(i, await clips.get(i).frameAt(t - s.start));
        return;
      } catch {
        broken.add(i);
      }
    }
    if (!stills.has(i)) {
      stills.set(i, v.kind === 'image' ? await v.open() : null);
    }
  }

  function release(current) {
    for (const [i, img] of stills) {
      if (Math.abs(i - current) > 1) {
        img?.close?.();
        stills.delete(i);
        backdrops.delete(i);
      }
    }
    for (const [i, reader] of clips) {
      if (i < current - 1 || i > current + 1) {
        reader.close();
        clips.delete(i);
        frames.delete(i);
      }
    }
  }

  const paint = (ctx, i, t) => {
    const s = scenes[i];
    const clip = frames.get(i);
    const img = clip || stills.get(i);
    if (!img) {
      ctx.fillStyle = '#10131a';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const p = Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start + FADE)));
    // Klipler zaten hareketli: ek yakınlaştırma yalnızca resimlere.
    const amount = clip ? 0 : 0.1 * (style.zoom / 100);
    const zoom = (clip ? 1 : 1.02) + amount * (i % 2 === 0 ? p : 1 - p);
    const pan = clip ? 0 : (p - 0.5) * 0.06 * (style.zoom / 100) * (i % 4 < 2 ? 1 : -1);
    if (style.fit === 'contain') {
      let back = backdrops.get(i);
      if (!back || clip) {
        back = blurredBackdrop(img, W, H);
        backdrops.set(i, back);
      }
      ctx.drawImage(back, 0, 0, W, H);
      const scale = Math.min(W / img.width, H / img.height) * (1 + (zoom - 1) * 0.5);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    } else {
      cover(ctx, img, W, H, zoom, pan, pan / 2);
    }
  };

  function draw(ctx, t) {
    const i = sceneAt(t);
    paint(ctx, i, t);
    const since = t - scenes[i].start;
    if (i > 0 && since < FADE) {
      ctx.globalAlpha = 1 - since / FADE;
      paint(ctx, i - 1, t);
      ctx.globalAlpha = 1;
    }
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(0,0,0,0.38)');
    shade.addColorStop(0.22, 'rgba(0,0,0,0.04)');
    shade.addColorStop(0.55, 'rgba(0,0,0,0.08)');
    shade.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);

    if (style.headline !== false) {
      banner(ctx, W, H, t, 3, title, brand.color, language);
      if (i > 0 && scenes[i].chapter) banner(ctx, W, H, t - scenes[i].start, 2.6, scenes[i].chapter, brand.color, language);
    }
    const boxes = { caption: null, logo: null };
    if (style.captions) {
      const tc = t - (Number(style.captionOffset) || 0);
      const cue = cueAt(scenes[sceneAt(tc)], tc);
      if (cue) boxes.caption = captions(ctx, W, H, tc, cue, style, language);
    }

    if (style.progressBar !== false) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(0, 0, W, Math.max(4, H * 0.005));
      ctx.fillStyle = brand.color;
      ctx.fillRect(0, 0, W * Math.min(1, t / duration), Math.max(4, H * 0.005));
    }

    if (logo) {
      boxes.logo = logoRect(brand, W, H, logo);
      ctx.globalAlpha = Math.min(100, Math.max(5, brand.logoOpacity)) / 100;
      ctx.drawImage(logo, boxes.logo.x, boxes.logo.y, boxes.logo.w, boxes.logo.h);
      ctx.globalAlpha = 1;
    }
    if (brand.watermark && brand.name) {
      const size = Math.round(Math.min(W, H) * 0.028);
      ctx.font = `700 ${size}px ${SYSTEM_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(brand.name).width;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(ctx, size, size * 1.2, w + size * 1.2, size * 1.8, size * 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(brand.name, size * 1.6, size * 2.12);
    }
    return boxes;
  }

  draw.prepare = async (t) => {
    const needed = visible(t);
    release(needed[needed.length - 1]);
    for (const i of needed) await load(i, t);
  };
  draw.close = () => {
    for (const img of stills.values()) img?.close?.();
    for (const reader of clips.values()) reader.close();
    stills.clear();
    clips.clear();
    frames.clear();
  };
  return draw;
}

const stamp = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

// Dışarı yüklenecek altyazı dosyası. text: satırdan yazı seçen işlev (ana dil veya çeviri).
export function toSrt(scenes, { offset = 0, text = (c) => c.words.map((w) => w.text).join(' ') } = {}) {
  const cues = scenes.flatMap((s) => s.cues);
  return cues.map((c, i) => {
    const end = Math.min(c.end + 0.15, cues[i + 1]?.start ?? c.end + 0.15);
    return `${i + 1}\r\n${stamp(c.start + offset)} --> ${stamp(Math.max(c.start + 0.1, end) + offset)}\r\n${text(c)}\r\n`;
  }).join('\r\n');
}
