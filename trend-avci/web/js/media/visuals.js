// Sahne görselleri ve klipleri: kullanıcının kendi dosyaları, anahtarsız arşivler (Openverse, Wikimedia Commons,
// NASA, Art Institute of Chicago), anahtarlı Pexels / Pixabay, yapay zekâ resmi veya uygulamanın çizdiği arka plan.
// Her görsel "gerektiğinde açılır"; böylece uzun videoda bellek dolmaz.
import { getJson, getBytes, plain, webUrl } from '../net.js';
import { probeVideo, stillFrame } from './clips.js';
import { agentImage } from '../ai/agents.js';

const FREE_LICENSE = /^(cc0|public domain|pd\b|cc by(-sa)?( |$))/i;
const MAX_CLIP = 20 * 1024 * 1024; // telefonun yanıt sınırının altında

async function pexels(query, orientation) {
  const res = await getJson(`https://api.pexels.com/v1/search?per_page=12&orientation=${orientation}&query=${encodeURIComponent(query)}`, { auth: 'pexels' });
  return (res.photos || []).map((p) => ({
    url: p.src?.large2x || p.src?.large,
    credit: { text: `Fotoğraf: ${p.photographer} (Pexels)`, license: 'Pexels Lisansı', url: webUrl(p.url) },
  }));
}

async function pixabay(query, orientation, type) {
  const dir = orientation === 'portrait' ? 'vertical' : 'horizontal';
  const res = await getJson(`https://pixabay.com/api/?image_type=${type === 'illustration' ? 'illustration' : 'photo'}&safesearch=true&per_page=12&orientation=${dir}&q=${encodeURIComponent(query.slice(0, 90))}`, { auth: 'pixabay' });
  return (res.hits || []).map((h) => ({
    url: h.largeImageURL || h.webformatURL,
    credit: { text: `Görsel: ${h.user} (Pixabay)`, license: 'Pixabay İçerik Lisansı', url: webUrl(h.pageURL) },
  }));
}

async function commons(query) {
  const res = await getJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15'
    + `&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=1600`);
  return Object.values(res.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((p) => p.imageinfo?.[0])
    .filter((i) => i && /image\/(jpeg|png)/.test(i.mime) && i.width >= 800 && FREE_LICENSE.test(i.extmetadata?.LicenseShortName?.value || ''))
    .map((i) => ({
      url: i.thumburl || i.url,
      credit: {
        text: `Görsel: ${plain(i.extmetadata?.Artist?.value) || 'Wikimedia Commons'}`.slice(0, 160),
        license: i.extmetadata.LicenseShortName.value,
        url: webUrl(i.descriptionurl),
      },
    }));
}

// En yakın 1280 genişlikli (dikeyde yükseklikli) sürümü seçer: kalite yeterli, indirme küçük.
export function pickRendition(files, orientation) {
  const usable = files.filter((f) => f.url && f.width && f.height);
  const score = (f) => {
    const long = Math.max(f.width, f.height);
    return (long < 960 ? 2000 : 0) + Math.abs(long - (orientation === 'portrait' ? 1920 : 1280));
  };
  return usable.filter((f) => !(f.size > MAX_CLIP)).sort((a, b) => score(a) - score(b))[0] || null;
}

async function pexelsVideo(query, orientation) {
  const res = await getJson(`https://api.pexels.com/videos/search?per_page=10&orientation=${orientation}&query=${encodeURIComponent(query)}`, { auth: 'pexels' });
  return (res.videos || []).map((v) => ({
    url: pickRendition((v.video_files || []).filter((f) => f.file_type === 'video/mp4').map((f) => ({ url: f.link, width: f.width, height: f.height, size: f.size })), orientation)?.url,
    credit: { text: `Video: ${v.user?.name || 'Pexels'} (Pexels)`, license: 'Pexels Lisansı', url: webUrl(v.url) },
  }));
}

async function pixabayVideo(query, orientation) {
  const res = await getJson(`https://pixabay.com/api/videos/?safesearch=true&per_page=10&q=${encodeURIComponent(query.slice(0, 90))}`, { auth: 'pixabay' });
  return (res.hits || []).map((h) => ({
    url: pickRendition(Object.values(h.videos || {}), orientation)?.url,
    credit: { text: `Video: ${h.user} (Pixabay)`, license: 'Pixabay İçerik Lisansı', url: webUrl(h.pageURL) },
  }));
}

async function openverse(query, orientation, type) {
  const shape = { portrait: 'tall', landscape: 'wide' }[orientation];
  const params = new URLSearchParams({ q: query.slice(0, 150), license: 'cc0,pdm,by,by-sa', page_size: '20', category: { illustration: 'illustration', art: 'digitized_artwork' }[type] || 'photograph' });
  if (shape && type === 'photo') params.set('aspect_ratio', shape);
  const res = await getJson(`https://api.openverse.org/v1/images/?${params}`);
  return (res.results || []).filter((p) => !p.mature && /^[\w-]{8,60}$/.test(p.id) && (!p.width || p.width >= 700)).map((p) => ({
    url: `https://api.openverse.org/v1/images/${p.id}/thumb/?full_size=true`,
    credit: { text: `Görsel: ${plain(p.creator) || 'Bilinmiyor'} (Openverse)`.slice(0, 160), license: p.license === 'pdm' ? 'Kamu malı' : p.license === 'cc0' ? 'CC0' : `CC ${p.license.toUpperCase()} ${p.license_version || ''}`.trim(), url: webUrl(p.foreign_landing_url) },
  }));
}

const secure = (url) => String(url || '').replace(/^http:/, 'https:').replace(/ /g, '%20');
const nasaCredit = (d, word) => ({ text: `${word}: ${plain(d.title).slice(0, 100)} (NASA)`, license: 'NASA (genellikle telifsiz)', url: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}` });

// NASA arşivinde başka kurumların çektikleri de var. Telif işareti ya da şirket adı taşıyanlar alınmaz.
const NOT_NASA = /©|copyright|courtesy of|\b(rocket ?lab|space ?x|united launch alliance|\bula\b|blue origin|boeing|northrop|lockheed|virgin galactic|getty|reuters|associated press|roscosmos|esa|jaxa|csa)\b/i;
export function nasaOwned(d) {
  const owner = [d.photographer, d.secondary_creator, d.title, d.nasa_id].join(' ').replace(/_/g, ' ');
  return !NOT_NASA.test(owner) && !/©|copyright|courtesy of/i.test(d.description || '');
}

const nasaItems = async (query, type) => ((await getJson(`https://images-api.nasa.gov/search?media_type=${type}&page_size=40&q=${encodeURIComponent(query)}`)).collection?.items || [])
  .filter((i) => i.data?.[0]?.nasa_id && nasaOwned(i.data[0]))
  .filter((i, n, all) => all.findIndex((x) => x.data[0].title === i.data[0].title) === n); // aynı görüntünün kopyaları

// Yeterince büyük olan en küçük sürüm; yoksa en büyüğü. Çok küçük fotoğraflar alınmaz.
export function nasaRendition(links = []) {
  const long = (l) => Math.max(l.width || 0, l.height || 0);
  const usable = links.filter((l) => /\.(jpe?g|png)$/i.test(l.href) && long(l) >= 900 && !(l.size > 12e6)).sort((a, b) => long(a) - long(b));
  return secure((usable.find((l) => long(l) >= 1600) || usable[usable.length - 1])?.href);
}

async function nasa(query) {
  return (await nasaItems(query, 'image')).map((i) => ({ url: nasaRendition(i.links), credit: nasaCredit(i.data[0], 'Görsel') })).filter((c) => c.url);
}

async function nasaVideo(query) {
  return (await nasaItems(query, 'video')).map(({ data: [d] }) => ({
    url: `nasa:${d.nasa_id}`,
    async resolve() {
      const res = await getJson(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`);
      const files = (res.collection?.items || []).map((x) => secure(x.href));
      return ['~medium.mp4', '~mobile.mp4', '~small.mp4'].map((end) => files.find((f) => f.endsWith(end))).find(Boolean) || '';
    },
    credit: nasaCredit(d, 'Video'),
  }));
}

async function artic(query) {
  const res = await getJson(`https://api.artic.edu/api/v1/artworks/search?limit=15&fields=id,title,image_id,artist_title&query%5Bterm%5D%5Bis_public_domain%5D=true&q=${encodeURIComponent(query)}`);
  return (res.data || []).filter((d) => /^[\w-]{10,60}$/.test(d.image_id || '')).map((d) => ({
    url: `https://www.artic.edu/iiif/2/${d.image_id}/full/843,/0/default.jpg`,
    credit: { text: `Eser: ${plain(d.title)} – ${plain(d.artist_title) || 'Bilinmiyor'} (Art Institute of Chicago)`.slice(0, 180), license: 'CC0', url: `https://www.artic.edu/artworks/${Number(d.id)}` },
  }));
}

async function commonsVideo(query) {
  const res = await getJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15'
    + `&gsrsearch=${encodeURIComponent(`${query} filetype:video`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize`);
  return Object.values(res.query?.pages || {}).sort((a, b) => a.index - b.index).map((p) => p.imageinfo?.[0])
    .filter((i) => i && /webm|mp4/.test(i.mime) && i.size < MAX_CLIP && i.width >= 640 && FREE_LICENSE.test(i.extmetadata?.LicenseShortName?.value || ''))
    .map((i) => ({ url: i.url, credit: { text: `Video: ${plain(i.extmetadata?.Artist?.value) || 'Wikimedia Commons'}`.slice(0, 160), license: i.extmetadata.LicenseShortName.value, url: webUrl(i.descriptionurl) } }));
}

const PHOTOS = { pexels, pixabay, openverse, commons, nasa, artic };
const VIDEOS = { pexels: pexelsVideo, pixabay: pixabayVideo, nasa: nasaVideo, commons: commonsVideo };

// Ekranlarda gösterilen kaynak listesi: [kimlik, ad, anahtar adı, ne verir]
export const VISUAL_SOURCES = [
  ['openverse', 'Openverse', '', 'Fotoğraf, çizim ve sanat eseri'],
  ['commons', 'Wikimedia Commons', '', 'Fotoğraf ve video'],
  ['nasa', 'NASA', '', 'Uzay ve bilim: fotoğraf ve video'],
  ['artic', 'Art Institute of Chicago', '', 'Tablo ve tarihî eserler'],
  ['pexels', 'Pexels', 'pexels', 'Fotoğraf ve kaliteli video klip'],
  ['pixabay', 'Pixabay', 'pixabay', 'Fotoğraf, çizim ve video klip'],
  ['pollinations', 'Pollinations', 'pollinations', 'Yapay zekâyla çizilen resim'],
];

export async function decodeImage(blob) {
  const bitmap = await createImageBitmap(blob);
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= 2600) return bitmap;
  const scale = 2600 / longest;
  const width = Math.round(bitmap.width * scale) || 2600;
  bitmap.close();
  return createImageBitmap(blob, { resizeWidth: width, resizeQuality: 'high' });
}

const imageVisual = (blob, credit) => ({ kind: 'image', credit, open: () => decodeImage(blob) });
const videoVisual = (blob, credit, start = 0, length = 0) => ({ kind: 'video', credit, blob, start, length });

async function loadImage(url, credit) {
  const { bytes, type } = await getBytes(url, { timeoutMs: 45000 });
  const blob = new Blob([bytes], { type: type || 'image/jpeg' });
  (await decodeImage(blob)).close(); // bozuk dosyayı şimdi ele
  return imageVisual(blob, credit);
}

async function loadVideo(url, credit) {
  const { bytes, type } = await getBytes(url, { timeoutMs: 120000 });
  const blob = new Blob([bytes], { type: type || 'video/mp4' });
  await probeVideo(blob);
  return videoVisual(blob, credit);
}

function hash(text) {
  let n = 2166136261;
  for (const ch of String(text)) n = Math.imul(n ^ ch.codePointAt(0), 16777619);
  return n >>> 0;
}

// İnternet veya görsel yoksa: konuya göre renklenen soyut arka plan.
export async function generated(seed, width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  let n = hash(seed);
  const rand = () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
  const hue = Math.floor(rand() * 360);
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, `hsl(${hue} 62% 22%)`);
  g.addColorStop(1, `hsl(${(hue + 55) % 360} 70% 10%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const pattern = Math.floor(rand() * 5);
  const long = Math.max(width, height);
  ctx.lineCap = 'round';
  if (pattern === 1) { // eğik şeritler
    for (let i = -3; i < 12; i += 1) {
      ctx.fillStyle = `hsl(${(hue + i * 9) % 360} 75% 55% / ${0.05 + rand() * 0.12})`;
      ctx.beginPath();
      ctx.moveTo(i * long * 0.14, 0);
      ctx.lineTo((i + 0.8) * long * 0.14, 0);
      ctx.lineTo((i + 2.6) * long * 0.14, height);
      ctx.lineTo((i + 1.8) * long * 0.14, height);
      ctx.fill();
    }
  } else if (pattern === 2) { // dalgalar
    for (let i = 0; i < 7; i += 1) {
      const base = height * (0.3 + i * 0.11);
      const tall = height * (0.03 + rand() * 0.05);
      const shift = rand() * 6;
      ctx.fillStyle = `hsl(${(hue + i * 14) % 360} 70% ${48 - i * 4}% / 0.2)`;
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width + 20; x += 20) ctx.lineTo(x, base + Math.sin((x / width) * 7 + shift) * tall);
      ctx.lineTo(width, height);
      ctx.fill();
    }
  } else if (pattern === 3) { // halkalar
    for (let i = 0; i < 12; i += 1) {
      ctx.strokeStyle = `hsl(${(hue + rand() * 80) % 360} 80% 62% / 0.2)`;
      ctx.lineWidth = long * (0.002 + rand() * 0.012);
      ctx.beginPath();
      ctx.arc(rand() * width, rand() * height, long * (0.05 + rand() * 0.3), 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (pattern === 4) { // yıldız ve bağlantılar
    const dots = Array.from({ length: 46 }, () => [rand() * width, rand() * height, long * (0.001 + rand() * 0.004)]);
    ctx.strokeStyle = `hsl(${(hue + 40) % 360} 80% 72% / 0.16)`;
    ctx.lineWidth = Math.max(1, long * 0.0012);
    dots.forEach(([x, y], i) => dots.slice(i + 1).forEach(([x2, y2]) => {
      if (Math.hypot(x - x2, y - y2) < long * 0.13) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); }
    }));
    ctx.fillStyle = `hsl(${(hue + 40) % 360} 90% 82% / 0.8)`;
    for (const [x, y, r] of dots) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  }
  for (let i = 0; i < (pattern ? 4 : 9); i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const r = (0.12 + rand() * 0.38) * Math.max(width, height);
    const c = ctx.createRadialGradient(x, y, 0, x, y, r);
    c.addColorStop(0, `hsl(${(hue + rand() * 90) % 360} 85% 60% / 0.28)`);
    c.addColorStop(1, 'hsl(0 0% 0% / 0)');
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, width, height);
  }
  return canvas.transferToImageBitmap();
}

const SPACE = /\b(space|planet|moon|mars|star|stars|galaxy|rocket|astronaut|satellite|nasa|comet|asteroid|orbit|nebula|telescope|solar|universe|jupiter|saturn|venus|spacecraft|iss|eclipse|black hole|earth)\b/i;
const PAST = /\b(ancient|medieval|century|king|queen|empire|painting|art|museum|history|historic|war|battle|myth|roman|greek|egypt|ottoman|portrait|sculpture)\b/i;

// Bir sahne için denenecek kaynaklar. Aynı kalitedeki kaynaklar sahneden sahneye yer değiştirir: görüntüler tekdüze olmaz.
export function chain(choice, keys, { type = 'photo', query = '', turn = 0, off = [] } = {}) {
  if (choice === 'generated' || choice === 'own') return [];
  if (choice && choice !== 'auto') return [choice];
  const turned = (list) => (turn % 2 ? [...list].reverse() : list);
  const stock = turned(['pexels', 'pixabay'].filter((k) => keys[k]));
  let list;
  if (type === 'video') list = [...(SPACE.test(query) ? ['nasa'] : []), ...stock, 'commons'];
  else if (type === 'art') list = [...turned(['artic', 'openverse']), 'commons'];
  else if (type === 'illustration') list = [keys.pixabay ? 'pixabay' : null, 'openverse', 'commons'];
  else list = [...(SPACE.test(query) ? ['nasa'] : []), ...stock, ...turned(['openverse', 'commons']), ...(PAST.test(query) ? ['artic'] : [])];
  return list.filter((p) => p && !off.includes(p));
}

// "Zengin karışım" sırası: her sahne farklı türde bir görüntü alır.
const VARIETY = ['video', 'photo', 'illustration', 'video', 'photo', 'art'];
export function sceneType(media, i) {
  if (media === 'variety') return VARIETY[i % VARIETY.length];
  if (media === 'mixed') return i % 2 === 0 ? 'video' : 'photo';
  return media || 'photo';
}

async function drawWithAi(prompt, { choice, width, height, seed, agents }) {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const size = [width, height].map((x) => Math.round((x * scale) / 64) * 64);
  const text = `${prompt}, high quality, detailed, no text, no watermark`;
  if (choice.startsWith('agent:')) {
    const blob = await agentImage(agents, choice, text, size);
    (await decodeImage(blob)).close();
    return imageVisual(blob, { text: 'Görsel: yapay zekâ ile üretildi (kendi ajanın)', license: '', url: '' });
  }
  const { bytes, type } = await getBytes(`https://gen.pollinations.ai/image/${encodeURIComponent(text.slice(0, 400))}?model=flux&width=${size[0]}&height=${size[1]}&seed=${seed}&safe=true`, { auth: 'pollinations', timeoutMs: 150000 });
  const blob = new Blob([bytes], { type: type || 'image/jpeg' });
  (await decodeImage(blob)).close();
  return imageVisual(blob, { text: 'Görsel: yapay zekâ ile üretildi (Pollinations, FLUX)', license: '', url: '' });
}

// Bir videodan k. sahne için alınacak parça. Her sahne farklı bir yerden başlar ve sahne boyunca
// akar; yalnızca videonun tamamı sahneden kısaysa başa döner.
export function clipWindow(duration, count, k, needed) {
  const slot = duration / count;
  const wanted = needed || slot;
  const start = Math.max(0, Math.min(k * slot, duration - wanted));
  return { slot, start, length: Math.max(0.5, Math.min(wanted, duration - start)) };
}

// Kullanıcının dosyaları sahnelere sırayla dağıtılır. Videolardan sahne sayısı kadar farklı an örneklenir.
export async function ownVisuals(files, count, { sampleAs = 'clip', seconds = [] } = {}) {
  const prepared = [];
  for (const f of files) {
    if (f.type.startsWith('image/')) prepared.push({ file: f, image: true });
    else prepared.push({ file: f, image: false, ...(await probeVideo(f)) });
  }
  if (!prepared.length) throw new Error('Kendi görsellerinden hiç dosya eklenmedi.');
  const owner = Array.from({ length: count }, (_, i) => prepared[i % prepared.length]);
  const used = new Map();
  const totals = owner.reduce((m, p) => m.set(p, (m.get(p) || 0) + 1), new Map());
  const credit = null;
  return owner.map((p, i) => {
    if (p.image) return imageVisual(p.file, credit);
    const k = used.get(p) || 0;
    used.set(p, k + 1);
    const { slot, start, length } = clipWindow(p.duration, totals.get(p), k, seconds[i]);
    const asFrame = sampleAs === 'frame' || (sampleAs === 'mixed' && i % 2 === 1);
    if (asFrame) return { kind: 'image', credit, open: () => stillFrame(p.file, k * slot + slot / 2) };
    return videoVisual(p.file, credit, start, length);
  });
}

// Aynı anda birkaç sahne hazırlanır; tek tek beklemeye göre çok daha hızlıdır.
const PARALLEL = 4;

export async function gatherVisuals(scenes, {
  choice = 'auto', media = 'photo', keys = {}, width, height, topic = '', own = [], sampleAs = 'clip', seconds = [], off = [], agents = [], onProgress = () => {}, signal,
}) {
  if (choice === 'own') {
    const visuals = await ownVisuals(own, scenes.length, { sampleAs, seconds });
    onProgress(1);
    return { visuals, errors: [] };
  }
  const orientation = width < height ? 'portrait' : width > height ? 'landscape' : 'square';
  const used = new Set();
  const cache = new Map();
  const down = new Set(); // bu üretimde yanıt vermeyen kaynaklar
  const errors = new Set();
  const out = [];
  const byAi = media === 'ai' || choice === 'pollinations' || choice.startsWith('agent:');
  const painter = choice.startsWith('agent:') ? choice : 'pollinations';
  if (byAi && painter === 'pollinations' && !keys.pollinations) errors.add('Yapay zekâ resmi için Ayarlar’a Pollinations anahtarı ekle; bu kez arşiv görselleri kullanıldı.');

  const find = (type, provider, query) => {
    const key = `${type}|${provider}|${query}`;
    if (!cache.has(key)) cache.set(key, (type === 'video' ? VIDEOS : PHOTOS)[provider](query, orientation, type));
    return cache.get(key);
  };

  const pick = async (type, list, queries) => {
    for (const q of queries) {
      for (const provider of list) {
        if (down.has(provider) || !(type === 'video' ? VIDEOS : PHOTOS)[provider]) continue;
        let tries = 0;
        try {
          for (const candidate of await find(type, provider, q)) {
            signal?.throwIfAborted();
            if (!candidate.url || used.has(candidate.url)) continue;
            used.add(candidate.url);
            tries += 1;
            if (tries > 3) break;
            try {
              if (type !== 'video') return await loadImage(candidate.url, candidate.credit);
              const url = candidate.resolve ? await candidate.resolve() : candidate.url;
              if (url) return await loadVideo(url, candidate.credit);
            } catch (err) {
              errors.add(err.message);
            }
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          errors.add(err.message);
          down.add(provider);
        }
      }
    }
    return null;
  };

  const base = choice === 'auto' || byAi ? 'auto' : choice;
  let done = 0;
  const one = async (i) => {
    signal?.throwIfAborted();
    const wanted = scenes[i].visual || topic;
    const queries = [...new Set([wanted, wanted.split(/\s+/).slice(0, 2).join(' '), wanted.split(/\s+/)[0], topic].filter(Boolean))];
    let found = null;
    if (byAi && !down.has('ai') && (painter !== 'pollinations' || keys.pollinations)) {
      try {
        found = await drawWithAi(wanted, { choice: painter, width, height, seed: (hash(`${wanted}${i}`) % 1e6) + 1, agents });
      } catch (err) {
        errors.add(err.message);
        if ([401, 402, 403, 429].includes(err.status)) down.add('ai');
      }
    }
    const type = byAi ? 'photo' : sceneType(media, i);
    const list = (t) => chain(base, keys, { type: t, query: wanted, turn: i, off });
    if (!found) found = await pick(type, list(type), queries);
    if (!found && type !== 'photo') found = await pick('photo', list('photo'), queries);
    if (!found) {
      const seed = `${wanted}-${i}`;
      found = { kind: 'image', credit: null, open: () => generated(seed, width, height) };
    }
    out[i] = found;
    done += 1;
    onProgress(done / scenes.length);
  };
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, scenes.length) }, async () => {
    while (next < scenes.length) {
      const i = next;
      next += 1;
      await one(i);
    }
  }));
  return { visuals: out, errors: [...errors] };
}
